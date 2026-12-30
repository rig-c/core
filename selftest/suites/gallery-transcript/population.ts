import { floorProbes } from '../../support/floor-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  TRANSCRIPT_GUTTER,
  transcriptRecordHeads,
  galleryBlocks,
  type TranscriptRun,
  transcriptRunsFor,
} from '../../support/transcript-readers.ts';
import { type RefusalRecipe, parseRefusalRecipe, type RefusalRun, runRefusalRecipe, refusalVocabulary } from './recipes.ts';
import { type TranscriptScan, type RefusalContext, scanGalleryTranscripts } from './scanner.ts';

type Report = (name: string, ok: boolean, detail: string, why: string) => void;

export function readGallery(galleryRoot: string, say: Report) {
  const examples = readdirSync(galleryRoot)
    .filter(
      (name) =>
        existsSync(join(galleryRoot, name, 'README.md')) &&
        existsSync(join(galleryRoot, name, 'rig.json')) &&
        existsSync(join(galleryRoot, name, 'motion.json')),
    )
    .sort();

  const readmes = new Map<string, string>();
  const pools = new Map<string, TranscriptRun[]>();
  const unstated: string[] = [];
  const broken: string[] = [];
  for (const example of examples) {
    const readme = readFileSync(join(galleryRoot, example, 'README.md'), 'utf8');
    readmes.set(example, readme);
    // Shape 1 is "a command the same README states", so the pool is derived from
    // the README rather than assumed: an example whose README never hands a
    // stranger a `build` line is not one this gate has a command for.
    if (!new RegExp(`bun cli\\.ts build[^\\n]*--rig gallery/${example}/rig\\.json`).test(readme)) {
      unstated.push(example);
      continue;
    }
    const runs = transcriptRunsFor(example, readme, mkdtempSync(join(harnessTemp(), `rigc-transcript-${example}-`)));
    for (const run of runs) {
      if (run.status !== 0 || run.lines.length < 20) {
        broken.push(`gallery/${example}: \`${run.command}\` exited ${run.status} with ${run.lines.length} line(s)`);
      }
    }
    pools.set(example, runs);
  }

  const vocabulary = new Set<string>();
  for (const runs of pools.values()) {
    for (const run of runs) {
      for (const line of run.lines) {
        const tag = TRANSCRIPT_GUTTER.exec(line);
        if (tag !== null) vocabulary.add(tag[1]);
      }
    }
  }

  // 🔒 The gutter vocabulary is one report-wide alphabet, so it is pooled across
  // every example. Record heads are NOT: `default/head/head.deform` is a name out
  // of one rig, and letting one example's names anchor another example's blocks
  // would be a rule looser than the thing it is derived from. Per example.
  const headsBy = new Map<string, Set<string>>();
  for (const [example, runs] of pools) {
    const heads = new Set<string>();
    for (const run of runs) for (const head of transcriptRecordHeads(run.lines)) heads.add(head);
    headsBy.set(example, heads);
  }

  // --- the refusal runs (issue #429) ----------------------------------------
  //
  // One subprocess per DISTINCT recipe, memoised on the recipe's own text: GT03
  // rescans each README once per plant, and re-running a build for every one of
  // those would be seventy builds instead of the four the gallery asks for.
  // ⚠️ The cache is the reason a recipe's identity is its text — two blocks that
  // state the same edit are the same run, and two that differ by one character
  // are not.
  const recipeNames = new Set(examples);
  const recipeRuns = new Map<string, RefusalRun>();
  const runRecipe = (recipe: RefusalRecipe): RefusalRun => {
    const cached = recipeRuns.get(recipe.text);
    if (cached !== undefined) return cached;
    const fresh = runRefusalRecipe(galleryRoot, recipe);
    recipeRuns.set(recipe.text, fresh);
    return fresh;
  };
  // The vocabulary has to exist before the first scan, because the trap that
  // makes the recipe non-optional reads it — so every recipe in the tree is
  // parsed and run here, ahead of any block being looked at. A recipe that does
  // not parse is not skipped: the scan below faults on it by name, and this pass
  // simply has nothing to run for it.
  for (const readme of readmes.values()) {
    for (const block of galleryBlocks(readme)) {
      if (block.info !== '' || block.recipe === null) continue;
      const parsed = parseRefusalRecipe(block.recipe, recipeNames);
      if (typeof parsed !== 'string') runRecipe(parsed);
    }
  }
  const refusalVocab = refusalVocabulary([...recipeRuns.values()], vocabulary);
  const refusal: RefusalContext = { examples: recipeNames, vocabulary: refusalVocab, run: runRecipe };

  const scans = new Map<string, TranscriptScan>();
  for (const [example, runs] of pools) {
    scans.set(
      example,
      scanGalleryTranscripts(
        `gallery/${example}/README.md`,
        readmes.get(example) ?? '',
        runs,
        vocabulary,
        headsBy.get(example) ?? new Set<string>(),
        refusal,
      ),
    );
  }
  const found = [...scans.values()].reduce((n, scan) => n + scan.found, 0);
  const byTag = [...scans.values()].reduce((n, scan) => n + scan.byTag, 0);
  const byHead = [...scans.values()].reduce((n, scan) => n + scan.byHead, 0);
  const byRecipe = [...scans.values()].reduce((n, scan) => n + scan.byRecipe, 0);
  const verified = [...scans.values()].flatMap((scan) => scan.verified);
  const declared = [...scans.values()].flatMap((scan) => scan.declared);
  const faults = [...scans.values()].flatMap((scan) => scan.faults);
  const covered = [...scans].filter(([, scan]) => scan.verified.length > 0).map(([example]) => example);
  const runCount = [...pools.values()].reduce((n, runs) => n + runs.length, 0);

  // --- GT01: the derivation floor, asserted before anything about content ----
  //
  // 🔒 CUR01's argument, and it is the one that matters most here. Every step
  // above can come back empty — a gallery with no example, a README that stops
  // stating its own build line, a command that starts failing, a gutter tag the
  // tool renames, a record head it restructures — and each of those makes GT02
  // below pass while reading nothing. A scanner that silently matched no block
  // would report a clean tree, which is the one failure a gate like this cannot
  // afford. ⭐ The anchor rules are floored SEPARATELY, because a floor on their
  // sum would let one of them go to zero while the others grew — and issue #429
  // added a third population and two more derived sets to keep that way up.
  // ⚠️ `headCount >= 100` below is a SMOKE floor, chosen against an observed 281
  // and not a measured bound. Nobody has established how far it could honestly
  // fall on a smaller gallery; it is there to catch the head derivation returning
  // nothing at all, which is the failure that would make rule 2 silently stop
  // anchoring. Do not read it as a budget.
  const headCount = [...headsBy.values()].reduce((n, heads) => n + heads.size, 0);
  // 🚨 Every floor is a PROBE and not a conjunct — `DQ01`'s clause, applied to
  // its untouched twin (issue #496). Sixteen terms stood in this verdict and
  // the detail's ternary read TWO of them, `unstated` and `broken`.
  //
  // ⭐ What that cost is worth stating precisely, because it is not what `GT03`
  // cost and the two get filed together: the paragraph this used to print on a
  // floor failure is not a false sentence. It interpolates every floored
  // quantity, so a reader of that FAIL got all thirteen VALUES — and not one
  // BOUND, so which of them fell was the one thing the line did not carry. A
  // trace with no bound, rather than a clean sweep reported over a broken one.
  // The repair is the bound, printed on the row whose floor is the one that
  // went, and nothing else about the line changes.
  //
  // 🔸 One line would have done it for a control with ONE floor: `RD02` binds
  // `over ${rows.length} of 12 row(s)` in front of both its branches and its
  // reader is served. That idiom does not scale to thirteen — every green run
  // would carry thirteen bounds nobody reads, and the FAIL would still make the
  // reader compare thirteen pairs by eye to find the one that moved.
  //
  // ⛔ Nothing here is a new assertion or a relaxed one: the rows below are the
  // same sixteen terms, with the same thresholds, in one list the detail reads.
  const derivation = [
    ...unstated.map(
      (example) =>
        `gallery/${example}/README.md no longer states a \`bun cli.ts build --rig gallery/${example}/rig.json\` ` +
        'line, so this gate has no command to hold its blocks to',
    ),
    ...broken.map((one) => `a command a README states did not run: ${one}`),
    ...(pools.size === examples.length
      ? []
      : [
          `${pools.size} pool(s) of runs came back over ${examples.length} example(s), so an example was read and ` +
            'then went missing between the two',
        ]),
    ...floorProbes(
      [
        [examples.length, 5, `${examples.length} gallery example(s) were read`],
        [runCount, 14, `${runCount} run(s) of the commands their READMEs state supplied the vocabulary`],
        [vocabulary.size, 5, `${vocabulary.size} gutter tag(s) came out of those runs`],
        [headCount, 100, `${headCount} record head(s) came out of them`],
        [found, 25, `${found} quoted transcript(s) were anchored`],
        [byTag, 14, `${byTag} of them by a gutter tag`],
        [byHead, 6, `${byHead} of them by a record head`],
        [byRecipe, 4, `${byRecipe} of them by a refusal recipe`],
        [recipeRuns.size, 4, `${recipeRuns.size} distinct refusal recipe(s) ran`],
        [refusalVocab.heads.size, 1, `${refusalVocab.heads.size} name(s) at column 0 came out of those refusal runs`],
        [
          refusalVocab.tags.size,
          1,
          `${refusalVocab.tags.size} gutter tag(s) are left after subtracting the green vocabulary from them`,
        ],
        [verified.length, 18, `${verified.length} block(s) reproduced verbatim`],
        [covered.length, 6, `${covered.length} example(s) hold at least one block that reproduced`],
      ],
      'so one END of this derivation came back thinner than it has ever been, and the scan below would be reading ' +
        'less than it used to while still reporting a clean tree',
    ),
  ];
  const held = derivation.length === 0;
  say(
    'GT01_THE_TRANSCRIPT_SCAN_READ_THE_GALLERY_THE_TOOL_AND_THE_BLOCKS',
    held,
    probeDetail(
      held,
      derivation,
      `${examples.length} example(s), ${runCount} stated command run(s), gutter vocabulary ` +
        `{${[...vocabulary].sort().join(' ')}} and ${headCount} record head(s) the runs print; ` +
        `${recipeRuns.size} refusal recipe run(s), which name themselves ` +
        `{${[...refusalVocab.heads].sort().join(' ')}} at column 0 and ` +
        `{${[...refusalVocab.tags].sort().join(' ')}} at the gutter; ` +
        `${found} quoted transcript(s) found — ${byTag} by a gutter tag, ${byHead} by a record head, ` +
        `${byRecipe} by a refusal recipe — ` +
        `${verified.length} reproduced verbatim across ${covered.length} example(s) (${covered.join(', ')}), ` +
        `${declared.length} declared unreproducible ` +
        `(${declared.map((d) => `${d.where} — ${d.reason}`).join('; ') || 'none'})`,
      (count) => `${count} check(s) over this derivation did not hold:`,
    ),
    'every end of this can come back empty: one anchor is a tag the tool prints, one is a record head it prints ' +
      'and one is an edit to a gallery spec, so a renamed tag, a restructured section or a spec that stops ' +
      'refusing takes every block anchored on it out of the scan at once, and the pool is the commands a README ' +
      'states, so a rewritten quickstart takes the whole example out. The refusal vocabulary is derived from the ' +
      'recipe runs the same way, and it is floored on its two halves separately because the tag half is a ' +
      'SUBTRACTION from the green one — if a green run started printing `FAIL` the subtraction would empty and ' +
      'the trap would stop trapping. The floors are one per rule, never one on their sum — and since issue #496 ' +
      'each one is a ROW in the list this detail prints rather than a conjunct of the verdict, because the ' +
      'paragraph above carries every floored VALUE and not one of the bounds, so the run that breached one ' +
      'printed thirteen numbers and no way to tell which of them had stopped clearing its floor',
  );

  // --- GT02: the blocks themselves ------------------------------------------
  say(
    'GT02_EVERY_QUOTED_TRANSCRIPT_IS_A_RUN_OF_THE_COMMAND_ITS_README_STATES',
    faults.length === 0,
    faults.length === 0
      ? `${verified.filter((v) => v.anchor !== 'recipe').length} block(s) — ` +
        `${verified.filter((v) => v.anchor !== 'recipe').reduce((n, v) => n + v.lines, 0)} line(s) — each a ` +
        'contiguous run of the output of the command it sits beside (' +
        `${[...new Set(verified.filter((v) => v.anchor !== 'recipe').map((v) => `\`${v.command}\``))].join(', ')}); ` +
        `${verified.filter((v) => v.anchor === 'recipe').length} refusal block(s) — ` +
        `${verified.filter((v) => v.anchor === 'recipe').reduce((n, v) => n + v.lines, 0)} wrapped line(s) — each ` +
        'unwrapped to exactly one line its own recipe\'s run prints (' +
        `${verified.filter((v) => v.anchor === 'recipe').map((v) => v.where.replace('gallery/', '')).join(', ')}); ` +
        `and ${declared.length} declared block(s) that none of those runs prints, as declared`
      : `${faults.length} quoted transcript(s) the tool no longer prints:\n          ${faults.join('\n          ')}`,
    'the positive half is load-bearing: a check that only reported failures would pass a tool that had stopped ' +
      'printing anything at all, so the line count and the commands are named. #412 added one line and one ' +
      'suffix to a depth-mesh report and #407 regenerated the same README from a worktree that predated it — ' +
      'twice stale in one night, twice green. #429 added the refusal half and its first run found three more: a ' +
      'FAIL verdict whose triangle indices had drifted, a message abridged at an ellipsis, and one carrying a ' +
      "machine's own temp path",
  );
  return { pools, readmes, headsBy, scans, vocabulary, refusal, verified, say, galleryRoot, runCount, refusalVocab, recipeNames, declared, recipeRuns };
}

export type Gallery = ReturnType<typeof readGallery>;
