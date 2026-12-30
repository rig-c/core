import { probeDetail, reportCase } from '../../support/report.ts';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  TRANSCRIPT_DECLARATION,
  RECIPE_LEAD,
  REFUSAL_RECIPE,
  galleryBlocks,
  transcriptBody,
} from '../../support/transcript-readers.ts';
import { TRANSCRIPT_REASON_MIN } from '../../support/doc-text.ts';
import {
  type RecipeField,
  recipeSentence,
  type RefusalRecipe,
  parseRefusalRecipe,
  refusalMatch,
  refusalAnchored,
} from './recipes.ts';
import { type TranscriptScan, scanGalleryTranscripts } from './scanner.ts';
import { refusalRecipeBoundFaults } from './bounds.ts';
import { type Gallery } from './population.ts';

export function checkRefusals(gallery: Gallery): void {
  const { verified, readmes, refusalVocab, recipeNames, vocabulary, refusal, galleryRoot, declared, recipeRuns, say } = gallery;

  // --- GT05: the refusal recipe's own bounds (issue #429) --------------------
  //
  // GT02 says the refusal blocks reproduce and GT03 says every way of breaking
  // one faults. This is the other half of #429's bar: that the new path did not
  // reach anything it has no business reaching, and that each of the ways the
  // grammar refuses a recipe actually fires. Four probes, every one of them
  // two-sided, because a refusal-only check passes a parser that refuses
  // everything — which is the shape `ERT05` was written for.
  {
    const recipeBlocks = verified.filter((v) => v.anchor === 'recipe');
    const statedAt = new Set(verified.filter((v) => v.anchor !== 'recipe').map((v) => v.where));

    // ① Not dragged in. No block a STATED command already reproduces may look
    // like a refusal to the trap, and none may carry a recipe: the refusal path
    // is a second population, not a wider net over the first one.
    const dragged: string[] = [];
    let notDragged = 0;
    for (const [example, readme] of readmes) {
      for (const block of galleryBlocks(readme)) {
        if (block.info !== '') continue;
        const body = transcriptBody(block.lines);
        if (body.length === 0) continue;
        const at = `gallery/${example}/README.md:${block.line}`;
        if (!statedAt.has(at)) continue;
        notDragged++;
        if (refusalAnchored(body, refusalVocab)) dragged.push(`${at} reads as a refusal to the trap`);
        if (block.recipe !== null) dragged.push(`${at} reproduces from a stated command and carries a recipe too`);
      }
    }

    // ② The grammar. One well-formed recipe has to parse — otherwise every
    // rejection below is satisfied by a parser that rejects everything — and
    // each way of stepping outside the bound has to come back as a sentence.
    const anExample = [...recipeNames].sort()[0] ?? '';
    // Every probe below is the grammar filled in, never a sentence typed out
    // beside it: a change to the sentence has to reach these or they would go on
    // testing a spelling no README carries.
    const aRecipe = (over: Partial<Record<RecipeField['name'], string>>): string =>
      recipeSentence({ from: 'a', to: 'b', example: anExample, spec: 'rig', command: 'build', ...over });
    const wellFormed = parseRefusalRecipe(aRecipe({ command: 'build --profile rig-play' }), recipeNames);
    const malformed: Array<[string, string]> = [
      ['a line that is not the sentence at all', `${anExample} rig build | a | b`],
      ['an example this run never found', aRecipe({ example: 'no-such-example' })],
      ['a file that is neither spec', aRecipe({ spec: 'atlas' })],
      ['a verb that is not build', aRecipe({ command: 'explain' })],
      ['an argument the bound does not allow', aRecipe({ command: 'build --out /tmp/anywhere' })],
      ['nothing to replace', aRecipe({ from: '' })],
      ['nothing to replace it with', aRecipe({ to: '' })],
    ];
    const grammar = [
      ...(typeof wellFormed === 'string'
        ? [`a well-formed recipe did not parse: it ${wellFormed}`]
        : []),
      ...malformed
        .filter(([, text]) => typeof parseRefusalRecipe(text, recipeNames) !== 'string')
        .map(([why]) => `a recipe naming ${why} parsed anyway`),
    ];

    // ③ The two ways a recipe can be well-formed and still say nothing. Both go
    // through the whole scan rather than through the parser, because both are
    // properties of the RUN: an edit that is not in the file, and an edit that
    // leaves the build green. The second costs one green build and there is no
    // way to see the clause fire without paying it.
    const probeScan = (recipeText: string): TranscriptScan =>
      scanGalleryTranscripts(
        'probe',
        `${RECIPE_LEAD} ${recipeText}\n\`\`\`\nrigc compile error: a line no run prints\n\`\`\``,
        [],
        vocabulary,
        new Set<string>(),
        refusal,
      );
    const absent = probeScan(aRecipe({ from: 'a string no rig spec in this gallery contains', to: 'x' }));
    const green = probeScan(aRecipe({ from: '"name"', to: '"name"' }));
    const runs = [
      ...(absent.faults.some((f) => f.includes('is not in the file'))
        ? []
        : ['a recipe whose `from` is not in the spec was not faulted']),
      ...(green.faults.some((f) => f.includes('exited 0'))
        ? []
        : ['a recipe whose edit leaves the build green was not faulted']),
    ];

    // ④ The one normalisation is not a wildcard. The gate takes the patched
    // file's own path off a message; it must not take any other path off, or the
    // comparison would quietly stop reading the part of a message that names
    // what was wrong.
    const foreign: string[] = [];
    let elisionProbes = 0;
    for (const [example, readme] of readmes) {
      for (const block of galleryBlocks(readme)) {
        if (block.info !== '' || block.recipe === null) continue;
        const at = `gallery/${example}/README.md:${block.line}`;
        if (!recipeBlocks.some((v) => v.where === at)) continue;
        const parsed = parseRefusalRecipe(block.recipe, recipeNames);
        if (typeof parsed === 'string') continue;
        const run = refusal.run(parsed);
        const body = transcriptBody(block.lines);
        elisionProbes++;
        if (refusalMatch(body, run)?.equal !== true) foreign.push(`${at} stopped matching its own run`);
        const withForeignPath = [`/somewhere/else/${parsed.spec}.json: ${body[0].trim()}`, ...body.slice(1)];
        if (refusalMatch(withForeignPath, run)?.equal === true) {
          foreign.push(`${at} still matched with a path the recipe never wrote in front of it`);
        }
      }
    }

    // ⑤ GT04's rule, one surface further in — and the answer to "what does this
    // change make stale next?". `gallery/README.md` now explains the recipe, and
    // explaining it means writing down what announces a refusal while the code
    // COLLECTS it from the runs. So the prose is derived too: the paragraph that
    // names them is located by the phrase it exists to define, its count is
    // reported so a locator that matched nothing cannot compare empty against
    // empty, and the documented example recipe has to be one this tree really
    // carries rather than an invented one that no longer parses.
    //
    // ⭐ **Both markers are shown there, so both examples are checked here.** The
    // declaration's was not, and that was the gap this card walked into: the
    // index carried a hand-typed `transcript:` comment that nothing compared to
    // anything, so the day the marker changed shape the paragraph teaching it
    // would have gone on teaching the old one. It is held to exactly the recipe's
    // bar — the example parses as a declaration, and it is one a README really
    // carries.
    const index = existsSync(join(galleryRoot, 'README.md'))
      ? readFileSync(join(galleryRoot, 'README.md'), 'utf8')
      : '';
    const announces = index.split(/\n[ \t]*\n/).filter((para) => /announces a refusal/i.test(para));
    const namedHeads = new Set(announces.flatMap((p) => [...p.matchAll(/`(rigc [a-z]+ error):?`/g)].map((m) => m[1])));
    const namedTags = new Set(announces.flatMap((p) => [...p.matchAll(/`([A-Z][A-Z\d_]{1,9})`/g)].map((m) => m[1])));
    const disagree = (prose: Set<string>, derived: Set<string>, what: string): string[] => [
      ...[...derived].filter((x) => !prose.has(x)).map((x) => `the runs print \`${x}\` as ${what} and gallery/README.md does not name it`),
      ...[...prose].filter((x) => !derived.has(x)).map((x) => `gallery/README.md names \`${x}\` as ${what} and no refusal run prints one`),
    ];
    // The two names nothing in this tree can print, which the red-first pair at
    // the end of this list injects and then looks for by name.
    const NOHEAD = 'rigc nosuch error';
    const NOVERDICT = 'NOSUCHTAG';
    // Both markers are one anchored line, so the index is read line by line for them.
    const documented = [...index.matchAll(new RegExp(REFUSAL_RECIPE.source, 'gm'))].map((m) => m[1]);
    const shownDeclarations = [...index.matchAll(new RegExp(TRANSCRIPT_DECLARATION.source, 'gm'))].map((m) => m[1]);
    const carriedDeclarations = new Set(declared.map((d) => d.reason));
    const prose = [
      ...(announces.length === 1
        ? []
        : [`${announces.length} paragraph(s) of gallery/README.md say what "announces a refusal"; the locator needs exactly one`]),
      ...disagree(namedHeads, refusalVocab.heads, 'an error head'),
      ...disagree(namedTags, refusalVocab.tags, 'a refusal verdict'),
      ...(documented.length === 1 ? [] : [`gallery/README.md shows ${documented.length} example recipe(s); it should show exactly one`]),
      ...documented
        .filter((text) => typeof parseRefusalRecipe(text, recipeNames) === 'string')
        .map((text) => `the recipe gallery/README.md shows does not parse: "${text}"`),
      ...documented
        .filter((text) => ![...recipeRuns.keys()].includes(text))
        .map((text) => `the recipe gallery/README.md shows is not one any README carries: "${text}"`),
      ...(shownDeclarations.length === 1
        ? []
        : [`gallery/README.md shows ${shownDeclarations.length} example declaration(s); it should show exactly one`]),
      ...shownDeclarations
        .filter((reason) => reason.length < TRANSCRIPT_REASON_MIN)
        .map((reason) => `the declaration gallery/README.md shows gives no reason: "${reason}"`),
      ...shownDeclarations
        .filter((reason) => !carriedDeclarations.has(reason))
        .map((reason) => `the declaration gallery/README.md shows is not one any README carries: "${reason}"`),
      // Red-first both ways, on a name nothing in the tree can print — and
      // each probe asks whether THAT name was faulted rather than whether
      // anything was, for the reason `GT04`'s pair states (issue #491).
      ...(disagree(namedHeads, new Set([...refusalVocab.heads, NOHEAD]), 'an error head').some((f) => f.includes(NOHEAD))
        ? []
        : ['an error head the runs print and the prose omits was not faulted']),
      ...(disagree(new Set([...namedTags, NOVERDICT]), refusalVocab.tags, 'a refusal verdict').some((f) => f.includes(NOVERDICT))
        ? []
        : ['a verdict the prose names and no refusal run prints was not faulted']),
      ...(index.replace(/announces a refusal/gi, 'introduces a refusal').split(/\n[ \t]*\n/).filter((p) => /announces a refusal/i.test(p)).length === 0
        ? []
        : ['the locator still found its paragraph after the phrase it keys on was reworded away']),
    ];

    const trouble = [...dragged, ...grammar, ...runs, ...foreign, ...prose,
      ...refusalRecipeBoundFaults({ recipeBlocks: recipeBlocks.length, notDragged, elisionProbes, namedHeads: namedHeads.size, namedTags: namedTags.size }),
    ];
    const held = trouble.length === 0;
    say(
      'GT05_THE_REFUSAL_RECIPE_REACHES_REFUSALS_AND_NOTHING_ELSE',
      held,
      probeDetail(held, trouble,
          `${notDragged} block(s) a stated command already reproduces: none reads as a refusal to the trap and ` +
          `none carries a recipe; ${malformed.length} way(s) of stepping outside the recipe grammar each refused ` +
          'by name with a well-formed one parsing beside them; a recipe whose `from` is absent and one whose edit ' +
          `leaves the build green each faulted; on all ${elisionProbes} refusal block(s) the path elision ` +
          'matched the run it came from and refused a path the recipe never wrote; and the one paragraph of ' +
          'gallery/README.md that says what announces a refusal names ' +
          `{${[...namedHeads].sort().join(' ')}} and {${[...namedTags].sort().join(' ')}}, which is exactly what ` +
          `the recipe runs print, with the ${documented.length} recipe and the ${shownDeclarations.length} ` +
          'declaration it shows as examples each being one a README really carries'),
      'the recipe widens what may be RUN, so the thing to prove is that it did not widen what COUNTS. Every ' +
        'clause here is two-sided on purpose: a parser that refused every recipe would satisfy the grammar half, ' +
        'a matcher that equalled nothing would satisfy the elision half, and both would leave the gate reading ' +
        'nothing while printing a clean line. The last clause is GT04 one surface further in and it is the answer ' +
        'to what this change makes stale next — documenting the recipe means writing down what announces a ' +
        'refusal, so the paragraph that does is derived from the same runs the code reads',
    );
  }

  // GT07 — the actual FAIL line names only missing bounds, even when the former trouble list was empty.
  {
    const base = { recipeBlocks: 4, notDragged: 14, elisionProbes: 4, namedHeads: 1, namedTags: 1 };
    const probes = refusalRecipeBoundFaults(base);
    const plants = [
      { read: { ...base, recipeBlocks: 3 }, names: ['3 verified refusal recipe block(s)', 'floor is 4'] },
      { read: { ...base, notDragged: 13 }, names: ['13 stated-command block(s)', 'floor is 14'] },
      { read: { ...base, elisionProbes: 3 }, names: ['3 path-elision probe(s)', 'floor is 4'] },
      { read: { ...base, namedHeads: 0 }, names: ['0 error head(s)', 'floor is 1'] },
      { read: { ...base, namedTags: 0 }, names: ['0 refusal verdict(s)', 'floor is 1'] },
      { read: { ...base, recipeBlocks: 5 }, names: ['4 path-elision probe(s) for 5 verified refusal recipe block(s)', 'required one per block'] },
    ];
    const cases: string[] = [];
    for (const plant of plants) {
      const faults = refusalRecipeBoundFaults(plant.read);
      if (!plant.names.every((name) => faults.some((fault) => fault.includes(name)))) probes.push(`bound plant ${JSON.stringify(plant.read)} did not name ${plant.names.join(' and ')}: ${faults.join('; ')}`);
      else cases.push(faults.join('; '));
      const held = faults.length === 0;
      const lines: string[] = [];
      const print = console.log;
      let result = 0;
      console.log = (...args: unknown[]): void => { lines.push(args.map(String).join(' ')); };
      try { result = reportCase('GT05_PLANTED_BOUND', held, probeDetail(held, faults, 'POSITIVE_FORM_PLANTED_BY_GT07'), 'ORIGIN_PLANTED_BY_GT07'); }
      finally { console.log = print; }
      const out = lines.join('\n');
      if (result !== 1 || !out.startsWith('  FAIL  GT05_PLANTED_BOUND: ') || !plant.names.every((name) => out.includes(name)) || out.includes('POSITIVE_FORM_PLANTED_BY_GT07') || out.includes('ORIGIN_PLANTED_BY_GT07')) {
        probes.push(`bound plant printed ${JSON.stringify(out)}, required FAIL naming only its missing bounds`);
      }
    }
    say('GT07_A_REFUSAL_RECIPE_BOUND_FAILURE_PRINTS_ONLY_THE_BOUND_THAT_FAILED', probes.length === 0,
      probeDetail(probes.length === 0, probes, `positive bounds clean; ${cases.length} bound plants captured the actual FAIL line: ${cases.join('; ')}`),
      'issue #1447: the verdict and explanation formerly read different predicates; each unchanged floor and the coverage equality must enter the same fault list');
  }

  // --- GT06: the edit a recipe states is spelled once (issue #443) ----------
  //
  // 🚨 The defect this closes was in the tree while #442 was written, one
  // directory over: `gallery/nod/README.md` carried the recipe's own
  // replace-all a second time, as a `sed` one-liner in a ```sh fence directly
  // above the block. Both copies were real — measured rather than assumed, the
  // `sed` lines ran and produced exactly the quoted refusals — and only one of
  // them was checked, because the scan skips a fence with an info string. Two
  // copies of one fact with a gate on one of them is #415, #422 and #429 in
  // turn, and this is the fourth.
  //
  // ⛔ The remedy is removal and not a second checker. A gate over the copy
  // would keep both spellings alive and make the tree agree with itself; what
  // this case asserts is that the copy is GONE and cannot come back, which is
  // why it reads the fences the transcript scan cannot see and nothing else.
  //
  // ⭐ What it deliberately does NOT refuse: a command that mentions a recipe's
  // `from`. `gallery/nod` keeps the green half of its own bracket, which the
  // recipe grammar structurally cannot express — a recipe whose edit leaves the
  // build green is a fault one case up — and the sweeps
  // beside it patch the same fields to other values. A rule that refused those
  // would be refusing every command in the gallery that touches a spec, which
  // is the `ERT05` shape: a check that refuses everything tells nothing from
  // nothing. The line is both halves of one edit on one line.
  //
  // ⚠️ **`gallery/README.md` is outside this scan, and the reason is a
  // measurement rather than an oversight.** The index shows one filled-in recipe
  // inside a ```markdown fence, so it carries both halves of an edit on one line
  // and this rule would read it as a copy. It is not one: `GT05` already requires
  // that example to parse AND to be a recipe some README really carries, so it is
  // DERIVED from this population rather than a second unchecked spelling of it.
  // Widening the scan here would fault the one copy in the gallery already gated.
  {
    const recipes: RefusalRecipe[] = [];
    for (const readme of readmes.values()) {
      for (const block of galleryBlocks(readme)) {
        if (block.info !== '' || block.recipe === null) continue;
        const parsed = parseRefusalRecipe(block.recipe, recipeNames);
        if (typeof parsed !== 'string') recipes.push(parsed);
      }
    }
    const restates = (line: string, recipe: RefusalRecipe): boolean =>
      line.includes(recipe.from) && line.includes(recipe.to);

    const copies: string[] = [];
    const infoStrings = new Set<string>();
    let skippedFences = 0;
    let mentions = 0;
    for (const [example, readme] of readmes) {
      for (const block of galleryBlocks(readme)) {
        if (block.info === '') continue;
        skippedFences++;
        infoStrings.add(block.info);
        block.lines.forEach((line, k) => {
          for (const recipe of recipes) {
            if (restates(line, recipe)) {
              copies.push(
                `gallery/${example}/README.md:${block.line + 1 + k} spells a recipe's whole edit a second time, ` +
                  `in a \`${block.info}\` fence this scan skips — the recipe is "${recipe.text}"`,
              );
            } else if (line.includes(recipe.from)) mentions++;
          }
        });
      }
    }

    // Red-first, on a command GENERATED from a recipe rather than typed here:
    // the one that was deleted is the one the rule has to catch, and generating
    // it is the only way this probe cannot drift away from the grammar.
    const one = recipes[0];
    const probes =
      one === undefined
        ? ['no recipe was parsed, so the rule was probed against nothing']
        : [
            ...(restates(`sed 's/${one.from}/${one.to}/g' gallery/${one.example}/${one.spec}.json > /tmp/x.json`, one)
              ? []
              : ['a command spelling a whole recipe edit was not caught']),
            ...(restates(`sed 's/${one.from}/whatever else/g' gallery/${one.example}/${one.spec}.json`, one)
              ? ['a command naming only the recipe\'s `from` was caught, so the rule refuses commands that copy nothing']
              : []),
            ...(restates(`bun cli.ts build --rig gallery/${one.example}/rig.json --out /tmp/x`, one)
              ? ['a command naming neither half of the edit was caught']
              : []),
          ];

    say(
      'GT06_THE_EDIT_A_REFUSAL_RECIPE_STATES_IS_SPELLED_ONCE',
      copies.length === 0 && probes.length === 0 && recipes.length >= 4 && skippedFences >= 10,
      copies.length === 0 && probes.length === 0
        ? `${skippedFences} fence(s) this scan skips — {${[...infoStrings].sort().join(' ')}} — read against the ` +
          `${recipes.length} recipe(s) the gallery carries: none spells one of their edits a second time, while ` +
          `${mentions} line(s) name a recipe's \`from\` and patch it to something else, which is the half the ` +
          'rule has to leave alone'
        : [...copies, ...probes].join('\n          '),
      'a refusal recipe is checked to the character and a shell line beside it is checked not at all, so the two ' +
        'spellings of one edit drift apart and the ungated one is the one a reader copies. #442 made both of them ' +
        'visible and that is how this became legible at all: before it, the recipe was an HTML comment and only ' +
        'the `sed` line was on the page, so there was nothing for a reader to compare',
    );
  }
}
