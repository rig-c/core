import { MOTION_KEYS } from '../../../src/motion.ts';
import { RIG_KEYS } from '../../../src/rig.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { probeDetail } from '../../support/report.ts';
import { rigSources, trackedFiles, trackedIn, typeSources } from '../../support/tracked-paths.ts';
import { type CurrencyContext } from './context.ts';
import { NUMBER_WORDS } from './gallery.ts';
import { cutBracedBlocks, interfaceFieldsIn } from './spec-fields.ts';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';

/**
 * Every module a file under `src/` imports from outside `src/`, repo-relative.
 *
 * This is the set `CLAUDE.md`'s package bullet states, and the rule it states it
 * for: a module here that is not in `files` installs as a `Cannot find module`
 * on the command that needs it, while the repository itself goes on running.
 */
export function modulesSrcReachesOutsideItself(root: string): string[] {
  const out = new Set<string>();
  for (const file of trackedIn(root, 'src', (name) => name.endsWith('.ts')).map((path) => basename(path))) {
    const text = readFileSync(join(root, 'src', file), 'utf8');
    for (const m of text.matchAll(/(?:from|import)\s*'(\.\.?\/[^']+)'/g)) {
      const resolved = relative(root, resolve(join(root, 'src'), m[1])).split('\\').join('/');
      if (!resolved.startsWith('src/')) out.add(resolved);
    }
  }
  return [...out].sort();
}

export function checkPackageBoundaries({ say, root, allowlist, shipped, shipsToo }: CurrencyContext): void {
  // --- CUR15: what CLAUDE.md says the package is, against what it is (#524) --
  //
  // `CUR07` derives one paragraph of `CLAUDE.md` from the tree. Three bullets
  // below it stood a second sentence naming a set the tree derives, and nothing
  // read it: *"The published package is an allowlist, not the repository:
  // `cli.ts`, `src/`, and the only two modules `src/` reaches outside itself"*.
  // ⚠️ It named FOUR of the nineteen entries `files` then held — `cli.ts`,
  // `src`, `tools/plate.ts`, `tools/font5x7.ts` — and issue #524 says three,
  // which its own arithmetic contradicts fifteen entries later.
  //
  // 🔑 **The verdict is deliberately NOT `CUR07`'s.** `CUR07` compares for
  // equality because the doctrine wants its spine-core exceptions named — "an
  // unnamed exception is how a rule erodes". The package is the opposite case:
  // the outcome this repository wants is a document that names NO entry and
  // cites `npm pack --dry-run`, which is what `RELEASING.md` did with the same
  // drift (#516). Equality is therefore the one verdict that must not be used
  // here — it is satisfied by a bullet that writes all nineteen out, which is
  // the hand-kept copy of a machine-readable list this card exists to refuse.
  //
  // ⇒ So the set compared is not the package. It is **the modules `src/` reaches
  // outside itself**, which is the only set the bullet's RULE is about, and the
  // clause is that the bullet names that set and nothing else in `files`.
  // Naming every path fails it by nineteen rows; naming the package's contents
  // at all fails it; and the two modules stay named, which is what the rule
  // needs to be read at all.
  //
  // 🔒 The clause that had never existed anywhere is the last one: every module
  // in that derived set is actually covered by `files`. The bullet states the
  // consequence of getting this wrong — an installed package throwing `Cannot
  // find module` while the repository goes on running — and until now nothing
  // in the tree checked the fact, only the sentence.
  //
  // ⚠️ What was tried and rejected, because the near miss is the finding. #524
  // asks for a population of *documents that enumerate the package*, faulting
  // none when none does. That population is not recognisable from the text: the
  // one document in this tree that has ALREADY taken the repair — RELEASING.md,
  // rewritten by #516 — names `bin/rigc.cjs`, `.claude-plugin` and `skills` in
  // code spans, in one sentence, in the paragraph explaining what the package
  // holds. Three entries there against four in the defect, so any count-based
  // rule separating the defect from the model repair is a threshold of exactly
  // four with nothing but those two documents holding it up. The scope is
  // therefore `CUR07`'s — one named file, one bullet found by its own rule
  // sentence — and this comment is where that stands instead of a checker.
  {
    const claudeMd = readFileSync(join(root, 'CLAUDE.md'), 'utf8');
    const bullet = claudeMd
      .split(/\n- /)
      .map((text) => text.replace(/\s+/g, ' '))
      .find((text) => /crosses a directory has to be added to/.test(text));
    const derived = modulesSrcReachesOutsideItself(root);

    /** The `files` entry a code span names, or null — `src/` excluded, being the bullet's SUBJECT. */
    const entryNamed = (span: string): string | null => {
      const path = span.replace(/\/+$/, '');
      if (path === 'src' || path.startsWith('src/')) return null;
      for (const entry of allowlist) if (path === entry || path.startsWith(`${entry}/`)) return path;
      return null;
    };
    const claimedIn = (text: string): string[] =>
      [
        ...new Set(
          [...text.matchAll(/`([^`]+)`/g)].map((m) => entryNamed(m[1])).filter((path): path is string => path !== null),
        ),
      ].sort();

    /**
     * What one spelling of the bullet gets wrong, which is the judge the
     * controls below call rather than a second reading that would agree with
     * this one by construction.
     */
    const bulletFaults = (text: string): string[] => {
      const claimed = claimedIn(text);
      const said = text.match(/\*\*(\w+)\*\* modules `src\/` reaches outside itself/)?.[1]?.toLowerCase();
      const out: string[] = [];
      if (said !== NUMBER_WORDS[derived.length]) {
        out.push(
          `the bullet says "${said ?? '(none)'}" and ${derived.length} module(s) outside src/ are imported from it ` +
            `(${NUMBER_WORDS[derived.length] ?? String(derived.length)})`,
        );
      }
      for (const module of derived) {
        if (!claimed.includes(module)) out.push(`src/ imports ${module} from outside itself and the bullet does not name it`);
      }
      for (const named of claimed) {
        if (!derived.includes(named)) {
          out.push(
            `the bullet names \`${named}\` — a \`files\` entry that src/ does not reach — so it is describing the ` +
              "package's contents rather than the rule, which is the enumeration #524 removed",
          );
        }
      }
      return out;
    };

    const claimed = bullet === undefined ? [] : claimedIn(bullet);
    const countWord = bullet?.match(/\*\*(\w+)\*\* modules `src\/` reaches outside itself/)?.[1]?.toLowerCase();
    const faults = [
      ...(bullet === undefined
        ? ['CLAUDE.md has no bullet stating the rule about an import that crosses a directory']
        : bulletFaults(bullet)),
      // 🔒 The fact rather than the sentence, and the clause nothing in this
      // tree had ever checked: a module `src/` reaches that `files` leaves out
      // installs as `Cannot find module` while the repository goes on running.
      ...derived
        .filter((module) => !shipsToo(module))
        .map((module) => `🔒 src/ imports ${module} and \`files\` does not ship it — the installed package throws Cannot find module`),
    ];

    // 🌱 The trap both halves of #524 name, driven through the same judge rather
    // than asserted: a bullet that also writes the WHOLE allowlist out has to
    // fail, or this is a rule that rewards enumerating; a bullet that names none
    // of the derived set has to fail too, or the rule loses the names it is
    // about; and the spelling that states exactly the derived set has to come
    // back clean, or the case is a rule no document can satisfy.
    const RULE = 'A new runtime import that crosses a directory has to be added to `files` in `package.json`.';
    const ideal =
      `${RULE} The only **${NUMBER_WORDS[derived.length]}** modules \`src/\` reaches outside itself are ` +
      `${derived.map((module) => `\`${module}\``).join(' and ')}. \`npm pack --dry-run\` lists what would ship.`;
    const faithful = bulletFaults(ideal);
    const enumerated = raisedBy(bulletFaults(`${ideal} It holds ${allowlist.map((e) => `\`${e}\``).join(', ')}.`), {
      was: faithful,
    });
    const silent = raisedBy(bulletFaults(`${RULE} What is in it is not written out here.`), { was: faithful });
    const controlFaults = [
      ...(enumerated.length === 0 ? ['a bullet that also writes out every `files` entry was not faulted'] : []),
      ...(silent.length === 0 ? ['a bullet naming none of the modules src/ reaches was not faulted'] : []),
      ...faithful.map((fault) => `a bullet stating exactly the derived set was faulted anyway — ${fault}`),
      ...(entryNamed('src/') === null && entryNamed('src/compile.ts') === null
        ? []
        : ["the bullet's own subject `src/` was read as one of the entries it enumerates"]),
      ...(entryNamed('package.json') === null && entryNamed('npm pack --dry-run') === null
        ? []
        : ['a code span that is not a `files` entry was read as one']),
      ...(derived.every((module) => entryNamed(module) === module) ? [] : ['a module src/ reaches was not read as a `files` entry']),
    ];

    const probes = [
      ...floorProbes(
        [
          [derived.length, 1, `${derived.length} module(s) outside src/ are imported from inside it`],
          [claimed.length, 1, `${claimed.length} \`files\` entr(ies) are named in the bullet`],
          [allowlist.length, 2, `\`files\` holds ${allowlist.length} entr(ies)`],
        ],
        'and a derivation that comes back empty lets this compare two empty sets and call the doctrine current',
      ),
      ...faults,
      ...controlFaults,
    ];
    const held = probes.length === 0;
    say(
      'CUR15_THE_MODULES_CLAUDE_MD_SAYS_SRC_REACHES_OUTSIDE_ITSELF_ARE_THE_ONES_IT_DOES',
      held,
      probeDetail(
        held,
        probes,
        `src/ imports ${derived.length} module(s) from outside itself — ${derived.join(', ')} — the doctrine names ` +
          `exactly those as "${countWord}" and no other of the ${allowlist.length} \`files\` entr(ies), and \`files\` ` +
          'ships every one of them',
      ),
      'the same sentence-drift `CUR07` was written for, on the bullet three below it: the doctrine defined the ' +
        'published package by naming four of the entries `files` held and went on doing it while fifteen more ' +
        'arrived. ⚠️ The verdict is NOT `CUR07`\'s equality against that list, and the difference is the whole ' +
        'design — equality is satisfied by a bullet that writes every entry out, and a document enumerating the ' +
        'package is the defect rather than the repair (#516 deleted the identical list from RELEASING.md). The set ' +
        'held here is the one the rule is about, so naming the package at all fails by every entry named. 🔒 And ' +
        'the last clause is a fact nothing had ever checked: that `files` actually ships what `src/` reaches',
    );
  }

  // --- CUR16: the allowlist is closed under relative import (#527) ----------
  //
  // 🔒 `CUR15`'s last clause holds this fact over ONE corner of the graph — the
  // modules `src/` reaches — because that corner is what its bullet's rule is
  // about. The fact is a property of the whole package: a shipped module that
  // imports a module `files` leaves out installs as `Cannot find module` on the
  // command that needs it, and which directory the importer happens to sit in
  // has nothing to do with that.
  //
  // ⚠️ **The residue was measured before this was written**, because "wider" is
  // a claim and not a description. On the tree of 2026-09-13: `src/` reached two
  // modules outside itself, so `CUR15` covered two edges, while the shipped code
  // set carried 79 relative import edges between 37 files. Those figures are a
  // record of that day and the case's own detail line is the live one. `cli.ts`
  // reaching a new `tools/` helper, or `tools/plate.ts` reaching one, is the
  // same defect with the same consequence and `CUR15` is green on it — driven
  // below on an importer outside `src/` rather than asserted here.
  //
  // ⇒ This is a gate on the FACT, deliberately, and not on the sentence that
  // described it. `ROADMAP.md` carried a second copy of the claim `CUR15`
  // falsified — *"nothing in the tree fails when a module is added and not
  // listed"* — and a scanner over that prose cannot be built. Measured, not
  // assumed: `CUR15`'s own bullet finder reports nothing on `ROADMAP.md`, so
  // widening its file set adds a file a scan reads nothing in; and the only
  // finder that reaches the paragraph is one keyed to the defect's own wording,
  // which has one site today and none the moment it is repaired. A scan whose
  // floor can only be zero is what `CUR01`'s floors exist to refuse. So the
  // sentence is deleted rather than re-scoped, and what it described is held
  // here, where it is derived from `package.json` and the import graph.
  //
  // 🚫 The general form was tried and rejected: *no landing document may assert
  // that no gate covers X*. The population is 96 such sentences across 19 of the
  // 22 documents this suite reads, one of which was the defect, and deciding any
  // of them needs X resolved to a control name — a hand-kept map from prose to
  // gate, which is the `✅ applied` antipattern this repository already has a
  // judgment about. Nor does a temporal marker separate them: *"yet"* and
  // *"still"* appear on 2 of the 96, and the defect carried neither.
  {
    const RELATIVE_IMPORT = /(?:from|import|require)\s*\(?\s*['"](\.\.?\/[^'"]+)['"]/g;
    const shippedCode = [...shipped].filter((file) => /\.(ts|tsx|js|mjs|cjs)$/.test(file)).sort();
    const onDisk = (path: string): boolean => existsSync(join(root, path)) && statSync(join(root, path)).isFile();
    const specifiersIn = (text: string): string[] => [...new Set([...text.matchAll(RELATIVE_IMPORT)].map((m) => m[1]))];
    const targetOf = (file: string, spec: string): string =>
      relative(root, resolve(join(root, dirname(file)), spec)).split('\\').join('/');

    /**
     * What one module's relative imports get wrong, given what ships and what
     * is on disk. The controls below call THIS, rather than a second reading
     * that would agree with the verdict by construction.
     */
    const importFaults = (
      file: string,
      text: string,
      ships: (path: string) => boolean,
      isFile: (path: string) => boolean,
    ): string[] => {
      const out: string[] = [];
      for (const spec of specifiersIn(text)) {
        const target = targetOf(file, spec);
        if (!isFile(target)) {
          out.push(
            `${file} imports '${spec}' and ${target} is not a file this resolver can land on — teach it, or the ` +
              'closure it reads is not the one npm installs',
          );
        } else if (!ships(target)) {
          out.push(
            `🔒 ${file} imports '${spec}' and \`files\` does not ship ${target} — the installed package throws ` +
              'Cannot find module on the command that needs it',
          );
        }
      }
      return out;
    };

    let edges = 0;
    let crossing = 0;
    const closureFaults: string[] = [];
    for (const file of shippedCode) {
      const text = readFileSync(join(root, file), 'utf8');
      const specs = specifiersIn(text);
      edges += specs.length;
      crossing += specs.filter((spec) => dirname(targetOf(file, spec)) !== dirname(file)).length;
      closureFaults.push(...importFaults(file, text, shipsToo, onDisk));
    }

    // 🌱 Three plants through the same judge. The first two are the verdict's
    // own two directions; the third is the measurement behind "this is not
    // `CUR15` in another spelling" — the same defect on an importer outside
    // `src/`, which `CUR15`'s derivation never opens.
    const SHIPS_PROBE = 'tools/shipped_probe.ts';
    const shipsProbe = (path: string): boolean => path === SHIPS_PROBE;
    const faithful = importFaults('src/probe.ts', `import { drawText } from '../${SHIPS_PROBE}';`, shipsProbe, () => true);
    const unshipped = raisedBy(
      importFaults('src/probe.ts', "import { drawText } from '../tools/unshipped_probe.ts';", shipsProbe, () => true),
      { was: faithful },
    );
    const absent = raisedBy(
      importFaults('src/probe.ts', `import { drawText } from '../${SHIPS_PROBE}';`, shipsProbe, () => false),
      { was: faithful },
    );
    const outsideSrcClean = importFaults('cli.ts', `import { drawText } from './${SHIPS_PROBE}';`, shipsProbe, () => true);
    const outsideSrc = raisedBy(
      importFaults('cli.ts', "import { drawText } from './tools/unshipped_probe.ts';", shipsProbe, () => true),
      { was: outsideSrcClean },
    );
    const controlFaults = [
      ...(unshipped.length === 0 ? ['a shipped module importing a module `files` does not ship was not faulted'] : []),
      ...(absent.length === 0 ? ['an import landing on no file at all was not faulted'] : []),
      ...(outsideSrc.length === 0
        ? ['the same defect on an importer outside `src/` — the half `CUR15` cannot read — was not faulted']
        : []),
      ...faithful.map((fault) => `a shipped module importing another shipped module was faulted anyway — ${fault}`),
      ...outsideSrcClean.map((fault) => `the same, with the importer outside \`src/\` — ${fault}`),
    ];

    const readOnlyBySrc = modulesSrcReachesOutsideItself(root);
    const importersOutsideSrc = shippedCode.filter((file) => !file.startsWith('src/'));
    const probes = [
      ...floorProbes(
        [
          [shippedCode.length, 2, `${shippedCode.length} shipped file(s) are modules this resolver reads`],
          [edges, 1, `${edges} relative import edge(s) were resolved`],
          [crossing, 1, `${crossing} of those edges cross a directory, which is the rule's own subject`],
        ],
        'and a reader that resolves no import at all pronounces the allowlist closed off nothing',
      ),
      ...closureFaults,
      ...controlFaults,
    ];
    const held = probes.length === 0;
    say(
      'CUR16_EVERY_RELATIVE_IMPORT_A_SHIPPED_MODULE_MAKES_LANDS_ON_A_SHIPPED_MODULE',
      held,
      probeDetail(
        held,
        probes,
        `\`files\` ships ${shippedCode.length} module(s) with ${edges} relative import edge(s) between them ` +
          `(${crossing} of them crossing a directory), and every one lands on a file \`files\` also ships — ` +
          `including the ${importersOutsideSrc.length} importer(s) outside \`src/\`, whose edges are not in the ` +
          `${readOnlyBySrc.length} module(s) \`CUR15\` derives`,
      ),
      'the installed package is an allowlist and a checkout is not, so the two can disagree, and until #527 the ' +
        'only thing holding them together was `CUR15`\'s last clause over the modules `src/` reaches — a corner of ' +
        'the graph, and the detail above prints how small a corner. The rest were held by nobody: `cli.ts` or ' +
        '`tools/plate.ts` reaching a new helper left out of `files` is the same defect with the same consequence, ' +
        'and the tree stayed green on it. ' +
        '⚠️ It is a gate on the FACT rather than on the prose, and that was measured rather than preferred — ' +
        '`ROADMAP.md` stated the hole in words `CUR15`\'s finder does not see, and a finder written from those ' +
        'words would have one site today and none after the repair, which is a scan with no floor it can state. ' +
        '🔒 The resolver reports a target it cannot land on as its own fault rather than as a missing ship, ' +
        'because those are different repairs and a reader who cannot tell them apart fixes the wrong one',
    );
  }

  // CUR17 reads the interfaces wherever the rig defines them. CUR18 must
  // strip declarations from those same files before looking for real reads.
  const specSources = [...rigSources(root), ...typeSources(root), 'src/trackgen.ts', 'src/deformgen.ts'];

  // --- CUR17: the key sets against the interfaces that declare them ---------
  //
  // `RIG_KEYS` and `MOTION_KEYS` are what `parseRigSpec` and `parseMotionSpec`
  // refuse an unknown key against, and they are hand-written, because TypeScript
  // erases the interfaces they shadow. A hand-written list beside a declaration
  // is this repository's own named antipattern, so it is derived from the
  // declaration here instead of trusted: every entry's field list is read out of
  // the source of the interface it is named for and compared set to set.
  //
  // 🔒 Both directions are faults and they are different ones. A key in the
  // interface and not the table is a field an author cannot write — loud, the
  // first time anyone tries. A key in the table and not the interface is the
  // silent half: it is accepted by the parser and read by nothing, which is
  // exactly what `scaleYMode` was (CUR18 is the other half of that one).
  {
    const sources = specSources.map((rel) => ({
      rel,
      text: readFileSync(join(root, rel), 'utf8'),
    }));
    const faults: string[] = [];
    let compared = 0;
    const sets: Array<[string, readonly string[]]> = [...Object.entries(RIG_KEYS), ...Object.entries(MOTION_KEYS)];
    for (const [shape, declared] of sets) {
      const found = sources.map((s) => ({ rel: s.rel, fields: interfaceFieldsIn(s.text, shape) })).filter((s) => s.fields !== null);
      if (found.length !== 1) {
        faults.push(
          `${shape} is declared as an interface in ${found.length === 0 ? 'none' : found.map((f) => f.rel).join(' and ')} of the ${sources.length} module(s) this reads`,
        );
        continue;
      }
      compared += 1;
      const fields = found[0].fields as string[];
      for (const key of fields) if (!declared.includes(key)) faults.push(`${shape}.${key} is declared and the key set omits it`);
      for (const key of declared) if (!fields.includes(key)) faults.push(`the key set for ${shape} carries "${key}" and the interface has no such field`);
    }
    // The plants. Two synthetic sources standing where a real one would, so the
    // comparison is driven both ways over a shape whose answer is known — a
    // check that only ever ran on a tree that agrees has not been seen to fail.
    const agreeing = 'export interface P {\n  a: number;\n  /** b?: number; */\n  b?: string;\n}\n';
    const planted = [
      ...(JSON.stringify(interfaceFieldsIn(agreeing, 'P')) === '["a","b"]'
        ? []
        : [`the field reader does not read a two-field interface: ${JSON.stringify(interfaceFieldsIn(agreeing, 'P'))}`]),
      ...(interfaceFieldsIn(agreeing, 'Q') === null ? [] : ['an interface that is not there was read as one']),
      ...(JSON.stringify(interfaceFieldsIn('export interface P {\n  a: number;\n}\n', 'P')) === '["a"]'
        ? []
        : ['dropping a field from the source did not move what the reader returns']),
    ];
    const held = faults.length === 0 && planted.length === 0 && compared === Object.keys(RIG_KEYS).length + Object.keys(MOTION_KEYS).length;
    say(
      'CUR17_EVERY_DECLARED_SPEC_KEY_SET_IS_ITS_INTERFACE_S_OWN_FIELD_LIST',
      held,
      probeDetail(
        held,
        [...faults, ...planted],
        `${compared} key set(s) — ${Object.keys(RIG_KEYS).length} rig, ${Object.keys(MOTION_KEYS).length} motion — ` +
          `each paired with exactly one interface across ${sources.length} module(s) and equal to its fields set for ` +
          'set, with the reader driven over a planted interface it must read, one it must not find, and one field removed',
      ),
      'the refusal is only as good as the set it refuses against, and the set is the one thing here TypeScript ' +
        'cannot hold: the interfaces are erased at runtime. Issue #545 is what a table nothing derives turns into ' +
        '— `scaleYMode` sat in the interface from the rig spec\'s first commit (c0e9944, 2026-08-22) while the ' +
        'emitter read `scaleY`, and the type system pointed authors at the key that did nothing',
    );
  }

  // --- CUR18: a declared key that occurs nowhere else -----------------------
  //
  // ⭐ The check issue #545 could not have been filed against, because the
  // defect's own signature is the absence of anything: `scaleYMode` occurred
  // **exactly once in the entire tree**, in the declaration, and there was no
  // artifact, no error and no test naming it anywhere. So the measurement is the
  // count itself. A key that no module reads and no shipped document mentions is
  // a key nothing does anything with.
  //
  // ⚠️ It does not claim the emitter reads the key, and must not be read as
  // claiming it: `note` is prose for a reader and `lengths` exists so a refusal
  // can name it, and both are legitimate. What it claims is narrower and is the
  // whole of what was missing — that something outside the declaration knows the
  // name at all.
  {
    /** The modules the interfaces and the key tables live in — where the declaration itself does not count. */
    const DECLARING = new Set([...specSources, 'src/motion.ts']);
    const modules = ['cli.ts']
      .concat(trackedFiles(root).filter((f) => f.startsWith('src/') && f.endsWith('.ts')).sort())
      .concat(trackedFiles(root).filter((f) => f.startsWith('tools/') && (f.endsWith('.ts') || f.endsWith('.mjs'))).sort());
    // ⭐ The declaring modules keep their CODE and lose only their declarations,
    // rather than being excluded whole. Excluding them entirely was the first
    // shape of this and it was measurably weaker in both directions:
    // `DeformWave.wavelength` is read by `deformgen.ts`'s own evaluator and came
    // back an orphan, and a key defended only by a line of prose — a doc
    // example, or this very file's account of why `scaleYMode` was renamed —
    // came back read. Comments go everywhere, because a comment does not read a
    // key.
    const code = modules.map((rel) => {
      const raw = readFileSync(join(root, rel), 'utf8');
      const body = DECLARING.has(rel)
        ? cutBracedBlocks(cutBracedBlocks(raw, /export interface \w+(?: extends \w+)? \{/), /export const (?:RIG|MOTION)_(?:KEYS|TYPES) = \{/)
        : raw;
      return body.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
    });
    const readsIn = (texts: readonly string[], key: string): boolean => {
      const token = new RegExp(`\\b${key}\\b`);
      return texts.some((text) => token.test(text));
    };
    const reads = (key: string): boolean => readsIn(code, key);
    // The compiler's own spec-reading modules — `cli.ts` and `src/` outside the
    // runtime poser (`src/core/`, `src/runtime/`), which carries its own
    // `CorePhysicsRecord.scaleYMode` ('None' | 'Uniform' | 'Volume') just as
    // `tools/pose_oracle.ts` dumps spine-core's `PhysicsConstraintData.scaleYMode`
    // — neither is the rig-spec key issue #545 was about.
    const compilerCode = code.filter(
      (_, i) =>
        !modules[i].startsWith('tools/') &&
        !modules[i].startsWith('src/core/') &&
        !modules[i].startsWith('src/runtime/'),
    );
    const every = [...new Set([...Object.values(RIG_KEYS), ...Object.values(MOTION_KEYS)].flat())].sort();
    const orphans = every.filter((key) => !reads(key));
    // The plants, and the first of them is the defect itself: with the
    // declarations and the prose gone, `scaleYMode` is a name no line of the
    // compiler's code carries — so a run that reported it read there would be a
    // search matching anything, and the clean verdict above would mean nothing.
    const planted = [
      ...(readsIn(compilerCode, 'scaleYMode')
        ? ['`scaleYMode` was reported as read by code, so this search matches prose and the clean run is vacuous']
        : []),
      ...(reads('zzNoSuchSpecKey') ? ['a name no file carries was reported as read'] : []),
      ...(reads('triangles') ? [] : ['a key every emitted mesh carries was reported as unread, so the search matches nothing']),
    ];
    const held = orphans.length === 0 && planted.length === 0;
    say(
      'CUR18_EVERY_DECLARED_SPEC_KEY_IS_NAMED_BY_CODE_THAT_IS_NOT_ITS_DECLARATION',
      held,
      probeDetail(
        held,
        [...orphans.map((key) => `"${key}" is named by no line of code in the ${modules.length} module(s) this reads, only by its own declaration`), ...planted],
        `all ${every.length} distinct key(s) of the two formats are named by code in the ${modules.length} ` +
          `module(s) this reads, with the ${DECLARING.size} declaring ones stripped of their interfaces and their key and type ` +
          'tables and every module stripped of its comments — under which `scaleYMode` reads as unnamed by the ' +
          'compiler\'s modules, an ' +
          'invented key as unnamed, and an emitted one as named',
      ),
      'run over the whole tree before it was written, this named exactly one key — ' +
        '`RigPhysicsConstraint.scaleYMode`, the whole of issue #545 — and nothing else across the 22 rig shapes ' +
        'and 15 motion ones that existed then. A defect whose signature is an absence needs a check that counts',
    );
  }
}
