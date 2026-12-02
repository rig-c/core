import { ROOT } from '../support/root.ts';
import { resolve, join, basename, dirname } from 'node:path';
import {
  existsSync,
  readdirSync,
  mkdtempSync,
  writeFileSync,
  cpSync,
  readFileSync,
  statSync,
  mkdirSync,
  rmSync,
} from 'node:fs';
import { reportCase, probeDetail } from '../support/report.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import {
  galleryRecipe,
  recipesText,
  type HashesDocument,
  readHashes,
  compareHashes,
  type Recipe,
  treeRecipes,
  BASE_FILE,
  BASE_COMMAND,
} from '../../tools/emit_hashes.ts';
import { runHashes } from '../support/emit-hash-helpers.ts';
import { MODEL_DOCUMENT_FILE } from '../../src/model.ts';
import { editSpecBones, workDirInputs, workDirCases, workDirProbes, handShapedRun } from '../support/hash-fixtures.ts';
import { corpusExports } from '../support/corpus-exports.ts';
import { Plate, readPlate } from '../../tools/plate.ts';
import {
  measureBuild,
  rowOf,
  ceilingTable,
  type ContourReader,
  CeilingInputError,
  type RegionResolver,
  regionWindow,
  type ConversionReading,
} from '../../tools/hull_ceiling.ts';
import { buildRecipes } from '../../tools/core_gate.ts';
import { parseAtlasText, extractRegion } from '../../src/atlas.ts';

/**
 * `tools/emit_hashes.ts` held the way `pose_oracle` is: three rows the card
 * names over two gallery rigs, the tree's own recipes, and the refusals.
 * Returns null — a HOLE — when `gallery/` is absent.
 *
 * 💰 Cost: eight `rigc build` child processes over two gallery rigs (two runs
 * of the pair for EH01, one each for EH02 and EH03), the tree's recipes
 * generated once — which trial-builds the two exports that sit beside two
 * packs when `examples/` is fetched — and seven refusals that each exit before
 * building anything; and EH08's thirteen hand-shaped runs (issue #1140), none
 * building more than one recipe that refuses at once. The whole corpus is never
 * run here; that is PR material.
 */
function runEmitHashesSuite(): number | null {
  console.log('\n── emit-hashes: every build hashed as it lands on disk, and two runs compared (issue #914) ──');
  const galleryRoot = resolve(ROOT, 'gallery');
  const pair = existsSync(galleryRoot)
    ? readdirSync(galleryRoot)
        .sort()
        .filter((name) => existsSync(join(galleryRoot, name, 'rig.json')))
        .slice(0, 2)
    : [];
  if (pair.length < 2) {
    console.log(`  SKIP  EH01–EH05 did not run: fewer than two gallery rigs under ${galleryRoot}.`);
    console.log('          ⚠️ This is a HOLE in this run, not a pass — no build was hashed, so byte identity across runs was not measured.');
    return null;
  }
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const work = mkdtempSync(join(harnessTemp(), 'rigc-emit-hashes-selftest-'));
  const recipes = pair.map((name) => galleryRecipe(ROOT, name).recipe);
  const recipesPath = join(work, 'recipes.json');
  writeFileSync(recipesPath, recipesText(recipes));
  const runAt = (label: string, workDir: string, root?: string): { run: ReturnType<typeof runHashes>; out: string; doc: HashesDocument | null } => {
    const out = join(work, `${label}.json`);
    const run = runHashes(['run', '--recipes', recipesPath, '--out', out, '--work', workDir, ...(root === undefined ? [] : ['--root', root])]);
    let doc: HashesDocument | null = null;
    try {
      doc = existsSync(out) ? readHashes(out) : null;
    } catch {
      doc = null;
    }
    return { run, out, doc };
  };
  /** A copy of the pair's gallery directories, the root a plant is made in. */
  const plantRoot = (label: string): string => {
    const root = join(work, `${label}-root`);
    for (const name of pair) cpSync(join(galleryRoot, name), join(root, 'gallery', name), { recursive: true });
    return root;
  };

  // --- EH01: two runs of one recipe set, at two work depths, are byte-identical --
  const a = runAt('a', join(work, 'wa'));
  const b = runAt('b', join(work, 'w', 'one', 'level', 'deeper', 'wb'));
  {
    const probes: string[] = [];
    for (const [label, r] of [['A', a], ['B', b]] as const) {
      if (r.run.status !== 0) probes.push(`run ${label} exited ${r.run.status}: ${r.run.stderr.trim().slice(0, 200)}`);
      if (r.doc === null) probes.push(`run ${label} wrote no readable hash document`);
      for (const recipe of r.doc?.recipes ?? []) {
        if (recipe.exits.some((e) => e !== 0)) probes.push(`run ${label}: ${recipe.name} exited ${JSON.stringify(recipe.exits)}, not green`);
        if (!recipe.files.some((f) => f.path === 'skeleton.json')) probes.push(`run ${label}: ${recipe.name} hashed no skeleton.json`);
        // The model document is a file `build` writes (issue #922), so the twin
        // runs hold it byte-identical at two depths like the Spine pair.
        if (!recipe.files.some((f) => f.path === MODEL_DOCUMENT_FILE)) probes.push(`run ${label}: ${recipe.name} hashed no ${MODEL_DOCUMENT_FILE}`);
      }
    }
    if (a.doc !== null && b.doc !== null && !readFileSync(a.out).equals(readFileSync(b.out))) probes.push('the two hash documents differ in their bytes');
    const same = runHashes(['compare', a.out, b.out]);
    const last = same.stdout.trim().split('\n').pop() ?? '';
    if (same.status !== 0 || !last.startsWith('IDENTICAL')) probes.push(`compare of the twins exited ${same.status}: ${JSON.stringify(last)}`);
    const files = a.doc?.recipes.reduce((s, r) => s + r.files.length, 0) ?? 0;
    const held = probes.length === 0;
    say(
      'EH01_TWO_RUNS_OF_ONE_RECIPE_SET_AT_TWO_WORK_DEPTHS_HASH_BYTE_IDENTICAL',
      held,
      probeDetail(
        held,
        probes,
        `${pair.map((n) => `gallery/${n}`).join(' and ')} built twice through \`rigc build\`, the second work directory four ` +
          `levels deeper: ${existsSync(a.out) ? statSync(a.out).size : 0}-byte documents equal to the byte over ${files} hashed ` +
          `file(s), and compare reads ${JSON.stringify(last)} with exit 0`,
      ),
      'the brief\'s row EH01, and the one the instrument stands on: a hash document that moved between two runs of one ' +
        'commit would make every cross-commit DIFF a statement about the run. The two depths are the half that is ' +
        'measured rather than assumed — built in place, `build` spells `images` and every atlas page as a path from ' +
        '`--out`, and one level of depth changed the skeleton file; staged inputs are what make it hold',
    );
  }

  // --- EH02: one number edited in a spec copy is the ONE recipe compare names --
  {
    const probes: string[] = [];
    const target = pair[1];
    const root = plantRoot('moved');
    let what = '';
    try {
      what = editSpecBones(join(root, 'gallery', target, 'rig.json'), (bones) => {
        const bone = [...bones].reverse().find((x) => typeof x.x === 'number');
        if (bone === undefined) return '';
        bone.x = (bone.x as number) + 1;
        return `bone "${bone.name}" x ${bone.x - 1} → ${bone.x}`;
      });
    } catch (err) {
      probes.push(`the plant could not be made: ${(err as Error).message}`);
    }
    if (what === '') probes.push(`gallery/${target}/rig.json has no bone with a numeric x to move`);
    const moved = runAt('moved', join(work, 'wm'), root);
    const run = runHashes(['compare', a.out, moved.out]);
    let named: string[] = [];
    if (moved.run.status !== 0) probes.push(`the planted run exited ${moved.run.status}: ${moved.run.stderr.trim().slice(0, 200)}`);
    if (run.status !== 1) probes.push(`compare exited ${run.status} over the plant, not 1`);
    if (a.doc !== null && moved.doc !== null) {
      const c = compareHashes(a.doc, moved.doc);
      named = c.differ.map((d) => d.name);
      if (c.onlyA.length + c.onlyB.length > 0) probes.push(`recipes on one side only: ${[...c.onlyA, ...c.onlyB].join(', ')}`);
      if (named.length !== 1 || named[0] !== `gallery/${target}`) probes.push(`compare named [${named.join(', ')}], not gallery/${target} alone`);
      // Two files and no third: the bone's number is in the Spine skeleton and
      // in the model document written beside it (issue #922), and in no page.
      const findings = c.differ.flatMap((d) => d.findings);
      const changed = findings.map((f) => f.slice(0, f.indexOf(' differs:'))).sort();
      if (findings.length !== 2 || JSON.stringify(changed) !== JSON.stringify(['skeleton.json', MODEL_DOCUMENT_FILE].sort())) {
        probes.push(`the findings are ${JSON.stringify(findings)}, not skeleton.json and ${MODEL_DOCUMENT_FILE} alone — a bone's x moves no part's page`);
      }
      if (!run.stdout.includes(`DIFF  gallery/${target}`)) probes.push('the printed report does not carry the recipe\'s DIFF line');
    } else probes.push('a document to compare is missing');
    const held = probes.length === 0;
    say(
      'EH02_ONE_NUMBER_EDITED_IN_A_SPEC_COPY_IS_THE_ONE_RECIPE_AND_FILE_COMPARE_NAMES',
      held,
      probeDetail(held, probes, `${what} in a copy of gallery/${target}/rig.json, run under --root: compare exits 1 naming ${named.join(', ')} and skeleton.json and ${MODEL_DOCUMENT_FILE} in it, and nothing else`),
      'the brief\'s row EH02: the smallest edit a cut could make by mistake, and the two names an agent needs to act ' +
        'on it. "Nothing else" is the half that keeps it from passing by making everything noisy — the untouched ' +
        'twin recipe and the untouched atlas both stay IDENTICAL',
    );
  }

  // --- EH03: a refused build is recorded as its exit code and named, never dropped --
  {
    const probes: string[] = [];
    const target = pair[0];
    const root = plantRoot('refused');
    const ghost = '__emit_hashes_no_such_bone';
    let what = '';
    try {
      what = editSpecBones(join(root, 'gallery', target, 'rig.json'), (bones) => {
        const bone = [...bones].reverse().find((x) => typeof x.parent === 'string');
        if (bone === undefined) return '';
        bone.parent = ghost;
        return `bone "${bone.name}"'s parent renamed to "${ghost}"`;
      });
    } catch (err) {
      probes.push(`the plant could not be made: ${(err as Error).message}`);
    }
    if (what === '') probes.push(`gallery/${target}/rig.json has no bone with a parent`);
    const refused = runAt('refused', join(work, 'wr'), root);
    const run = runHashes(['compare', a.out, refused.out]);
    let exits = '';
    if (refused.run.status !== 0) probes.push(`the run exited ${refused.run.status} over a refusing recipe; a refusal is data, not a failed run`);
    if (run.status !== 1) probes.push(`compare exited ${run.status}, not 1`);
    const row = refused.doc?.recipes.find((r) => r.name === `gallery/${target}`);
    if (row === undefined) probes.push(`the planted document has no row for gallery/${target} — the refusal was dropped`);
    else {
      exits = JSON.stringify(row.exits);
      if (!row.exits.some((e) => e !== 0)) probes.push(`gallery/${target} recorded exits ${exits}; the build was planted to refuse`);
      if (row.files.length !== 0) probes.push(`a refused build left ${row.files.length} file(s) under --out`);
    }
    if (a.doc !== null && refused.doc !== null) {
      const c = compareHashes(a.doc, refused.doc);
      const named = c.differ.map((d) => d.name);
      if (named.length !== 1 || named[0] !== `gallery/${target}`) probes.push(`compare named [${named.join(', ')}], not gallery/${target} alone`);
      const findings = c.differ.flatMap((d) => d.findings);
      if (!findings.some((f) => f.startsWith('exit codes [0] in A'))) probes.push(`no finding names the exit codes: ${JSON.stringify(findings)}`);
      for (const file of a.doc.recipes.find((r) => r.name === `gallery/${target}`)?.files ?? []) {
        if (!findings.some((f) => f.startsWith(`${file.path} only in A`))) probes.push(`${file.path}, written by the green twin, is not named as only in A`);
      }
    }
    const held = probes.length === 0;
    say(
      'EH03_A_REFUSED_BUILD_IS_ITS_EXIT_CODE_NAMED_AGAINST_ITS_GREEN_TWIN_NEVER_DROPPED',
      held,
      probeDetail(held, probes, `${what} in a copy of gallery/${target}/rig.json: the run exits 0 and records exits ${exits} with no file; compare exits 1 naming that recipe's exit codes and every file only its green twin wrote`),
      'the brief\'s row EH03: a cut that makes a green build refuse is the loudest regression there is, and an ' +
        'instrument that skipped refused recipes would read it as a smaller corpus. Never a partial verdict',
    );
  }

  // --- EH04: the tree's recipes are generated from the tree, with no finding --
  {
    const probes: string[] = [];
    const notes: string[] = [];
    let generated: Recipe[] = [];
    try {
      generated = treeRecipes(ROOT, (line) => notes.push(line));
    } catch (err) {
      probes.push(`generating the recipes threw: ${(err as Error).message}`);
    }
    const gallery = readdirSync(galleryRoot)
      .sort()
      .filter((name) => existsSync(join(galleryRoot, name, 'rig.json')));
    const exports = corpusExports();
    for (const name of gallery) {
      const r = generated.find((x) => x.name === `gallery/${name}`);
      if (r === undefined) probes.push(`gallery/${name} has no recipe`);
      else if (!r.commands[0].includes(`{{work}}/gallery/${name}/rig.json`)) probes.push(`gallery/${name}'s recipe does not build its own staged rig.json: ${JSON.stringify(r.commands[0])}`);
    }
    for (const entry of exports) {
      if (!generated.some((x) => x.name === `examples/${entry.label}` && x.commands.length === 2 && x.commands[0][0] === 'ingest')) {
        probes.push(`examples/${entry.label} has no ingest-then-build recipe`);
      }
    }
    const extra = generated.length - gallery.length - exports.length;
    if (extra !== 0) probes.push(`${generated.length} recipe(s) for ${gallery.length} gallery rig(s) and ${exports.length} export(s)`);
    const findings = notes.filter((n) => n.startsWith('FINDING'));
    if (findings.length > 0) probes.push(...findings);
    const hole = exports.length === 0;
    const held = probes.length === 0;
    say(
      'EH04_THE_TREES_RECIPES_ARE_EVERY_GALLERY_RIG_AND_EVERY_EXPORT_WITH_NO_FINDING',
      held,
      probeDetail(
        held,
        probes,
        `${generated.length} recipe(s): ${gallery.length} gallery rig(s), each with the build its own README states, and ` +
          `${exports.length} export(s) as ingest --art none then build --atlas-in` +
          (hole ? ' — ⚠️ examples/ is not fetched, so the export half is a HOLE in this run' : ''),
      ),
      'the brief\'s third command, held: the base a cut is compared against is only a base for the corpora it covers, ' +
        'and a gallery README that stopped stating its build would otherwise drop a recipe in silence',
    );
    if (hole) console.log('          ⚠️ HOLE: no editor export under examples/ — run `bun run fetch-examples`; this row covered the gallery only.');
  }

  // --- EH05: a bad input exits 2, by name, and writes nothing --
  {
    const probes: string[] = [];
    const out = join(work, 'bad-input-out.json');
    const notHashes = join(work, 'not-hashes.json');
    writeFileSync(notHashes, '{"spec":"pose-oracle/1"}\n');
    const otherSet = join(work, 'other-set.json');
    if (a.doc !== null) {
      const copy = JSON.parse(readFileSync(a.out, 'utf8')) as HashesDocument;
      copy.recipes[0].commands[0] = [...copy.recipes[0].commands[0], '--profile', 'rig-play'];
      writeFileSync(otherSet, `${JSON.stringify(copy, null, 2)}\n`);
    }
    const badOut = join(work, 'bad-out.json');
    writeFileSync(badOut, recipesText([{ ...recipes[0], commands: [recipes[0].commands[0].map((arg) => (arg === '{{out}}' ? '{{work}}/elsewhere' : arg))] }]));
    const badStage = join(work, 'bad-stage.json');
    writeFileSync(badStage, recipesText([{ ...recipes[0], stage: [{ from: 'gallery/__emit_hashes_absent', to: 'gallery/x' }] }]));
    const full = join(work, 'full');
    mkdirSync(full, { recursive: true });
    writeFileSync(join(full, 'left-over'), '');
    const cases: Array<[string, string[], string]> = [
      ['a file that does not exist', ['compare', join(work, 'absent.json'), a.out], 'no such file'],
      ['a document that is not a hash document', ['compare', notHashes, a.out], 'spec is "pose-oracle/1", not "emit-hashes/1"'],
      ['one name standing for two builds', ['compare', a.out, otherSet], 'different recipe sets'],
      ['a last command whose --out is not {{out}}', ['run', '--recipes', badOut, '--out', out, '--work', join(work, 'w1')], 'it must be {{out}}'],
      ['an input that is not there', ['run', '--recipes', badStage, '--out', out, '--work', join(work, 'w2')], 'input(s) missing before anything ran'],
      ['a work directory that is not fresh', ['run', '--recipes', recipesPath, '--out', out, '--work', full], 'is not empty'],
      ['an unknown command', ['hash'], 'unknown command "hash"'],
    ];
    for (const [label, args, expect] of cases) {
      const run = runHashes(args);
      if (run.status !== 2) probes.push(`${label}: exit ${run.status}, not 2`);
      if (!run.stderr.includes(expect)) probes.push(`${label}: stderr ${JSON.stringify(run.stderr.trim().slice(0, 200))} does not say ${JSON.stringify(expect)}`);
      if (existsSync(out)) {
        probes.push(`${label}: ${basename(out)} was written by a refused run`);
        rmSync(out);
      }
    }
    const held = probes.length === 0;
    say(
      'EH05_A_BAD_INPUT_EXITS_2_BY_NAME_AND_WRITES_NOTHING',
      held,
      probeDetail(held, probes, `${cases.length} refusals, each exit 2 with its sentence and no document written: ${cases.map(([l]) => l).join('; ')}`),
      'exit 2 is the third answer — not IDENTICAL, not DIFF, but "these cannot be compared" — and the one that ' +
        'matters most is one recipe name standing for two builds, where every verdict under it would be a statement ' +
        'about the recipes rather than the commits',
    );
  }

  /** A copy of the whole gallery — every rig and the index README — with nothing a README's commands built beside it. */
  const galleryCopy = (label: string): string => {
    const root = join(work, `${label}-root`);
    const built = /[\\/]gallery[\\/][^\\/]+[\\/](build|render|preview\.html)$/;
    cpSync(galleryRoot, join(root, 'gallery'), { recursive: true, filter: (from) => !built.test(from) });
    return root;
  };
  const trackedBase = resolve(ROOT, BASE_FILE);
  const stale = (run: ReturnType<typeof runHashes>): string[] => run.stdout.split('\n').filter((l) => l.startsWith('  DIFF') || l.startsWith('  ONLY') || l.startsWith('STALE') || l.startsWith('          '));

  // --- EH06: the tracked base is exactly what `base` writes on this tree --
  {
    const probes: string[] = [];
    const fresh = join(work, 'fresh-base.json');
    const wrote = runHashes(['base', '--file', fresh, '--work', join(work, 'wf')]);
    if (wrote.status !== 0) probes.push(`\`${BASE_COMMAND} --file …\` exited ${wrote.status}: ${wrote.stderr.trim().slice(0, 300)}`);
    if (!existsSync(trackedBase)) probes.push(`there is no ${BASE_FILE}; write it with \`${BASE_COMMAND}\``);
    else if (existsSync(fresh) && !readFileSync(fresh).equals(readFileSync(trackedBase))) {
      probes.push(`${BASE_FILE} is not byte-identical to a fresh \`${BASE_COMMAND}\` on this tree`);
    }
    const check = runHashes(['base', '--check', '--work', join(work, 'wk')]);
    const verdict = check.stdout.trim().split('\n').pop() ?? '';
    if (check.status !== 0 || !verdict.startsWith('CURRENT')) probes.push(`\`${BASE_COMMAND} --check\` exited ${check.status}: ${stale(check).join(' | ') || JSON.stringify(verdict)}`);
    // The plant: the tracked base with its bytes changed and not one hash — a hand edit — must read STALE and name the command.
    const edited = join(work, 'hand-edited-base.json');
    if (existsSync(trackedBase)) writeFileSync(edited, readFileSync(trackedBase, 'utf8').replace('{\n  "spec"', '{\n "spec"'));
    const hand = runHashes(['base', '--check', '--file', edited, '--work', join(work, 'wh')]);
    const handLines = stale(hand);
    if (hand.status !== 1) probes.push(`a hand-edited copy of the base read exit ${hand.status}, not 1`);
    if (!hand.stdout.includes('but not in its bytes') || !handLines.some((l) => l.startsWith('STALE') && l.includes(`\`${BASE_COMMAND} --file ${edited}\``))) {
      probes.push(`a hand-edited copy of the base printed ${JSON.stringify(handLines)}, not a STALE naming its bytes and the command that rewrites it`);
    }
    const doc = existsSync(fresh) ? readHashes(fresh) : null;
    const held = probes.length === 0;
    say(
      'EH06_THE_TRACKED_BASE_IS_BYTE_IDENTICAL_TO_WHAT_BASE_WRITES_ON_THIS_TREE',
      held,
      probeDetail(
        held,
        probes,
        `${BASE_FILE}, ${existsSync(trackedBase) ? statSync(trackedBase).size : 0} bytes over ${doc?.recipes.length ?? 0} gallery recipe(s) and ` +
          `${doc?.recipes.reduce((n, r) => n + r.files.length, 0) ?? 0} file(s), equals a fresh \`${BASE_COMMAND}\` to the byte and \`--check\` reads ${verdict.split(' ')[0] || 'nothing'}; ` +
          'a copy re-indented by one space, every hash unchanged, reads STALE with exit 1 naming its bytes and the command',
      ),
      'issue #930\'s currency rule: the five step-1 gates read the tracked base when no fuller one is named, so a base ' +
        'that fell behind the tree would turn them into a record of the past. It is written by one command and never ' +
        'by hand, and a file whose hashes agree but whose bytes do not is exactly a hand edit, so bytes are the criterion',
    );
  }

  // --- EH07: a gallery build moved on purpose is named with the file and the command --
  {
    const probes: string[] = [];
    const target = pair[1];
    const root = galleryCopy('base-moved');
    let what = '';
    try {
      what = editSpecBones(join(root, 'gallery', target, 'rig.json'), (bones) => {
        const bone = [...bones].reverse().find((x) => typeof x.x === 'number');
        if (bone === undefined) return '';
        bone.x = (bone.x as number) + 1;
        return `bone "${bone.name}" x ${bone.x - 1} → ${bone.x}`;
      });
    } catch (err) {
      probes.push(`the plant could not be made: ${(err as Error).message}`);
    }
    if (what === '') probes.push(`gallery/${target}/rig.json has no bone with a numeric x to move`);
    const check = runHashes(['base', '--check', '--root', root, '--work', join(work, 'wbm')]);
    const lines = stale(check);
    const rows = lines.filter((l) => l.startsWith('  DIFF') || l.startsWith('  ONLY'));
    if (check.status !== 1) probes.push(`\`--check\` over the moved copy exited ${check.status}, not 1: ${check.stderr.trim().slice(0, 200)}`);
    if (rows.length !== 1 || rows[0] !== `  DIFF  gallery/${target}`) probes.push(`the rows named are ${JSON.stringify(rows)}, not gallery/${target} alone`);
    if (!lines.some((l) => l.trim().startsWith('skeleton.json differs:'))) probes.push('no line names skeleton.json as the file that moved');
    const last = lines[lines.length - 1] ?? '';
    if (!last.startsWith(`STALE — ${BASE_FILE} `) || !last.includes(`\`${BASE_COMMAND}\``)) probes.push(`the verdict ${JSON.stringify(last)} does not name ${BASE_FILE} and \`${BASE_COMMAND}\``);
    const held = probes.length === 0;
    say(
      'EH07_A_GALLERY_BUILD_MOVED_ON_PURPOSE_IS_NAMED_WITH_THE_FILE_AND_THE_REGENERATION_COMMAND',
      held,
      probeDetail(held, probes, `${what} in a copy of the gallery, checked under --root: exit 1, DIFF naming gallery/${target} alone and skeleton.json in it, and a verdict naming ${BASE_FILE} and \`${BASE_COMMAND}\``),
      'issue #930: a change that moves a gallery build on purpose is legitimate and must still go red until the base is ' +
        'regenerated in the same change, and the red has to carry the three things the author acts on — the row, the ' +
        'file and the one command — or it is a refusal nobody can clear',
    );
  }

  // --- HUL01–HUL06: tools/hull_ceiling.ts's arithmetic (issue #1093) ---------
  // The polygon-packing ceiling is a table nobody can check by eye, so its
  // readings are held on parts whose answers are known: an opaque rectangle,
  // a trimmed region, a gallery rig traced by a planted tracer, two region
  // names the runtime resolves past the key, and one drawing at four turns.
  {
    /** A one-page build on disk: `regions` are `[name, x, y, w, h, offsets]` and every texel inside them is opaque. */
    const synthetic = (label: string, regions: Array<{ name: string; x: number; y: number; w: number; h: number; offsets?: [number, number, number, number] }>, attachments: Record<string, Record<string, unknown>>, clear: Array<[number, number]> = [], paint?: Array<[number, number, number, number]>): string => {
      const dir = join(work, label);
      mkdirSync(dir, { recursive: true });
      const page = new Plate(200, 100);
      for (const [x, y, w, h] of paint ?? regions.map((r): [number, number, number, number] => [r.x, r.y, r.w, r.h])) page.rect(x, y, w, h, [200, 120, 40, 255]);
      for (const [x, y] of clear) page.set(x, y, [0, 0, 0, 0]);
      page.writePng(join(dir, 'page.png'));
      const atlas = ['page.png', 'size: 200, 100', 'filter: Linear, Linear', 'pma: false'];
      for (const r of regions) {
        const o = r.offsets ?? [0, 0, r.w, r.h];
        atlas.push(r.name, `bounds: ${r.x}, ${r.y}, ${r.w}, ${r.h}`, `offsets: ${o.join(', ')}`, 'rotate: 0');
      }
      writeFileSync(join(dir, 'skeleton.atlas'), `${atlas.join('\n')}\n`);
      writeFileSync(join(dir, 'skeleton.json'), JSON.stringify({ skeleton: {}, bones: [{ name: 'root' }], skins: [{ name: 'default', attachments }] }));
      return dir;
    };
    const square = [0, 0, 1, 0, 1, 1, 0, 1];
    const pair = [
      { name: 'solid', x: 0, y: 0, w: 40, h: 30 },
      { name: 'quad', x: 50, y: 0, w: 40, h: 30 },
    ];
    const pairAttachments = { a: { solid: {} }, b: { quad: { type: 'mesh', uvs: square, hull: 4, triangles: [0, 1, 2, 0, 2, 3], vertices: square } } };

    // --- HUL01: an opaque rectangle is its own hull, contour and floor ------
    {
      const probes: string[] = [];
      let said = '';
      try {
        const whole = measureBuild(synthetic('hul01', pair, pairAttachments));
        const row = rowOf('hul01', 'synthetic', whole, null);
        const want = { rect: 2400, hullMeshes: 2400, hullTraced: 2400, hullConvex: 2400, opaque: 2400, opaqueDrawn: 2400, checked: 2 };
        for (const [k, v] of Object.entries(want)) if (row[k as keyof typeof want] !== v) probes.push(`${k} is ${String(row[k as keyof typeof want])}, not ${v}`);
        // The three readings must separate on one cleared corner texel: opaque and the contour lose the
        // texel, the convex hull loses only the half of it a diagonal through its far corner cuts off.
        const cut = measureBuild(synthetic('hul01-cut', pair, pairAttachments, [[0, 0]])).measures.find((m) => m.name === 'solid');
        if (cut === undefined) probes.push('the cleared build has no region "solid"');
        else {
          if (cut.opaque !== 1199) probes.push(`one corner cleared: opaque is ${cut.opaque}, not 1199`);
          if (cut.silhouette !== 1199) probes.push(`one corner cleared: the contour encloses ${cut.silhouette}, not 1199`);
          if (cut.convex !== 1199.5) probes.push(`one corner cleared: the convex hull is ${cut.convex}, not 1199.5`);
        }
        // The floor separates from the raw count on one opaque texel outside an authored hull: a 40x40 mesh whose
        // hull is the UV square 0.25..0.75 (texels 10..30) over art that is that square plus the texel at (0, 0).
        const inset = [0.25, 0.25, 0.75, 0.25, 0.75, 0.75, 0.25, 0.75];
        const out = measureBuild(
          synthetic('hul01-out', [{ name: 'inset', x: 100, y: 0, w: 40, h: 40 }], { d: { inset: { type: 'mesh', uvs: inset, hull: 4, triangles: [0, 1, 2, 0, 2, 3], vertices: inset } } }, [], [[110, 10, 20, 20], [100, 0, 1, 1]]),
        ).measures[0];
        if (out?.meshHull !== 400) probes.push(`the inset hull reads ${String(out?.meshHull)}, not 400`);
        if (out?.opaque !== 401) probes.push(`the inset region's opaque count is ${String(out?.opaque)}, not 401`);
        if (out?.opaqueDrawn !== 400) probes.push(`the opaque texels inside its hull are ${String(out?.opaqueDrawn)}, not 400 — the texel outside the hull is never drawn`);
        // A region whose texels are all transparent is legal and must not vanish into a total: the row names it by page.
        const blank = rowOf('hul01-blank', 'synthetic', measureBuild(synthetic('hul01-blank', pair, pairAttachments, [], [[0, 0, 40, 30]])), null);
        const blankLine = ceilingTable([blank]).find((l) => l.startsWith('| hul01-blank '));
        if (blank.emptyRegions['1'] !== 1) probes.push(`a transparent region counted as ${JSON.stringify(blank.emptyRegions)}, not one on page 1`);
        if (blankLine === undefined || !blankLine.includes('1 region(s) with a rectangle read no texel of alpha > 0 (1 on page 1 of 1')) probes.push(`the row does not name the transparent region: ${JSON.stringify(blankLine)}`);
        said = `rect ${row.rect}, mesh hull ${row.hullMeshes}, contour ${row.hullTraced}, convex ${row.hullConvex}, opaque ${row.opaque}, drawn opaque ${row.opaqueDrawn}, tracer agreeing on ${row.checked}; one corner cleared: ${cut?.opaque} / ${cut?.silhouette} / ${cut?.convex}; one opaque texel outside a 400-texel hull: opaque ${String(out?.opaque)}, drawn ${String(out?.opaqueDrawn)}; a transparent mesh region named in the notes as ${JSON.stringify(blank.emptyRegions)} by page`;
      } catch (err) {
        probes.push(`measuring threw: ${(err as Error).message}`);
      }
      const held = probes.length === 0;
      say(
        'HUL01_AN_OPAQUE_RECTANGLE_IS_ITS_OWN_HULL_CONTOUR_AND_FLOOR_AND_ONE_CLEARED_TEXEL_SEPARATES_THE_THREE',
        held,
        probeDetail(held, probes, `a 40x30 opaque region and a 40x30 mesh whose hull is its UV square: ${said}`),
        'issue #1093: every ratio in the ceiling table is one of these readings over a rectangle, and a ratio of 1.000 on ' +
          'a part that is its own rectangle is the identity the arithmetic has to keep; the cleared corner is what shows ' +
          'the three readings are three and not one number printed thrice; and the texel outside the hull is why the ' +
          'floor is the opaque texels that are DRAWN — an authored hull may leave art out, and then the raw count is ' +
          'above the hull (measured on four production rigs) and no floor at all',
      );
    }

    // --- HUL02: a tracer that answers the rectangle is named on a gallery part --
    {
      const probes: string[] = [];
      let said = '';
      const plant: ContourReader = (mask) => ({ area: mask.width * mask.height, islands: 1 });
      try {
        const built = buildRecipes([recipes[0]], join(work, 'hul02'), ROOT);
        const out = built[0].out;
        if (built[0].exits.some((e) => e !== 0)) probes.push(`${recipes[0].name} exited ${JSON.stringify(built[0].exits)}`);
        const honest = measureBuild(out);
        const narrower = honest.measures.filter((m) => m.silhouette < m.rect);
        const checked = honest.measures.filter((m) => 'area' in m.traced && m.traced.islands === 1).length;
        if (narrower.length === 0) probes.push(`no region of ${recipes[0].name} is narrower than its rectangle, so the plant has nothing to be caught on`);
        if (checked === 0) probes.push('the honest tracer agreed with the contour on no region');
        let refusal = '';
        try {
          measureBuild(out, { trace: plant });
          probes.push('the planted tracer measured without a refusal');
        } catch (err) {
          if (!(err instanceof CeilingInputError)) throw err;
          refusal = err.message;
          const named = /^region "([^"]+)": the tracer's outline encloses (\d+) texels and the silhouette counts (\d+)/.exec(refusal);
          if (named === null) probes.push(`the refusal does not name the region and both counts: ${JSON.stringify(refusal)}`);
          else if (!narrower.some((m) => m.name === named[1])) probes.push(`the refusal names "${named[1]}", which is not a region narrower than its rectangle`);
        }
        said = `${recipes[0].name}: the honest tracer agrees with the contour on ${checked} region(s), and ${narrower.length} region(s) are narrower than their rectangle; planted: ${JSON.stringify(refusal.slice(0, 160))}`;
      } catch (err) {
        probes.push(`measuring threw: ${(err as Error).message}`);
      }
      const held = probes.length === 0;
      say(
        'HUL02_A_TRACER_THAT_ANSWERS_THE_RECTANGLE_IS_NAMED_ON_A_GALLERY_PART_NARROWER_THAN_ITS_RECTANGLE',
        held,
        probeDetail(held, probes, said),
        'issue #1093: the traced row is the contour counted over every island, and `traceAlphaOutline` is its witness on ' +
          'every one-island region; a witness that could agree with a wrong count is no witness, so a tracer that returns ' +
          'the rectangle has to refuse the row by the region\'s name on real art',
      );
    }

    // --- HUL03: a trimmed mesh's hull is read in the drawing and clipped to what is on the page --
    {
      const probes: string[] = [];
      let said = '';
      // A 100x100 drawing kept as 50x40, 10 in from its left and 20 up from its bottom: the kept rectangle is
      // x 10..60, y 40..80 (y down). The hull is the drawing's top-left quarter, x 0..50, y 0..50.
      const quarter = [0, 0, 0.5, 0, 0.5, 0.5, 0, 0.5];
      try {
        const m = measureBuild(
          synthetic('hul03', [{ name: 'trim', x: 100, y: 0, w: 50, h: 40, offsets: [10, 20, 100, 100] }], { c: { trim: { type: 'mesh', uvs: quarter, hull: 4, triangles: [0, 1, 2, 0, 2, 3], vertices: quarter } } }),
        ).measures[0];
        const packedReading = 0.5 * 50 * (0.5 * 40);
        if (m?.meshHull !== 400) probes.push(`the hull reads ${String(m?.meshHull)} texels, not 400 (x 10..50 by y 40..50)`);
        if (m?.rect !== 2000) probes.push(`the rectangle reads ${String(m?.rect)}, not 2000`);
        if (packedReading === m?.meshHull) probes.push('the rejected reading — UVs times the packed size — gives the same number, so this probe cannot tell them apart');
        said = `hull ${String(m?.meshHull)} of rectangle ${String(m?.rect)}; UVs times the packed size would read ${packedReading}, unclipped in the drawing 2500`;
      } catch (err) {
        probes.push(`measuring threw: ${(err as Error).message}`);
      }
      const held = probes.length === 0;
      say(
        'HUL03_A_TRIMMED_MESH_HULL_IS_READ_IN_THE_DRAWING_AND_CLIPPED_TO_THE_KEPT_RECTANGLE',
        held,
        probeDetail(held, probes, said),
        'issue #1093: a mesh\'s UVs address the untrimmed drawing, so on a packer that strips whitespace the hull has to be ' +
          'scaled by the original size and cut to the kept rectangle; no region of the fetched corpus is trimmed, so only ' +
          'this probe holds the reading the private rigs need',
      );
    }

    // HUL04/HUL05 read gallery/nod, which carries three meshes: built once, then copied beside its `out` at the
    // same depth (its pages are named `../gallery/nod/parts/…` from there) and edited in the copy.
    const nodRecipe = galleryRecipe(ROOT, 'nod').recipe;
    const nodBuilt = buildRecipes([nodRecipe], join(work, 'hul04'), ROOT)[0];
    const nodCopy = (label: string, edit: (skeleton: { skins: Array<{ name: string; attachments: Record<string, Record<string, Record<string, unknown>>> }> }, atlas: string[]) => void): string => {
      const dir = join(dirname(nodBuilt.out), label);
      cpSync(nodBuilt.out, dir, { recursive: true });
      const skeleton = JSON.parse(readFileSync(join(dir, 'skeleton.json'), 'utf8'));
      const atlas = readFileSync(join(dir, 'skeleton.atlas'), 'utf8').split('\n');
      edit(skeleton, atlas);
      writeFileSync(join(dir, 'skeleton.json'), JSON.stringify(skeleton));
      writeFileSync(join(dir, 'skeleton.atlas'), atlas.join('\n'));
      return dir;
    };
    const keyOnly: RegionResolver = (key) => ({ region: key, by: 'key' });
    /** The refusal a build gives under a reading, or '' when it measures. */
    const refusalOf = (dir: string, resolve: RegionResolver): string => {
      try {
        measureBuild(dir, { resolve });
        return '';
      } catch (err) {
        if (err instanceof CeilingInputError) return err.message;
        throw err;
      }
    };

    // --- HUL04: a mesh whose `name` is its region, past its key -------------
    {
      const probes: string[] = [];
      let said = '';
      try {
        if (nodBuilt.exits.some((e) => e !== 0)) probes.push(`gallery/nod exited ${JSON.stringify(nodBuilt.exits)}`);
        const honest = measureBuild(nodBuilt.out).measures.find((m) => m.kind === 'mesh');
        if (honest === undefined) throw new Error('gallery/nod built no mesh-kind region');
        const key = honest.name;
        const renamed = `dir/${key}`;
        const dir = nodCopy('out-hul04', (skeleton, atlas) => {
          for (const table of Object.values(skeleton.skins[0].attachments)) if (table[key] !== undefined) table[key].name = renamed;
          const at = atlas.indexOf(key);
          if (at < 0) throw new Error(`the atlas has no line "${key}"`);
          atlas[at] = renamed;
        });
        const m = measureBuild(dir).measures.find((x) => x.name === renamed);
        if (m === undefined) probes.push(`no region "${renamed}" was measured`);
        else {
          if (m.resolvedBy.join() !== 'name') probes.push(`"${renamed}" was reached by ${m.resolvedBy.join(', ')}, not by its name`);
          if (m.meshHull !== honest.meshHull || m.opaque !== honest.opaque) probes.push(`"${renamed}" reads hull ${m.meshHull} and opaque ${m.opaque}, not the ${honest.meshHull} and ${honest.opaque} of "${key}" before the rename`);
        }
        const planted = refusalOf(dir, keyOnly);
        if (!planted.includes(`samples region "${key}"`)) probes.push(`the key-only reading did not refuse by the key "${key}": ${JSON.stringify(planted)}`);
        said = `mesh "${key}" named "${renamed}" with the atlas region renamed to match: reached by ${m?.resolvedBy.join(', ')}, hull ${m?.meshHull} as before; the key-only reading: ${JSON.stringify(planted)}`;
      } catch (err) {
        probes.push(`measuring threw: ${(err as Error).message}`);
      }
      const held = probes.length === 0;
      say(
        'HUL04_A_MESH_NAMED_PAST_ITS_KEY_SAMPLES_THE_REGION_ITS_NAME_STATES',
        held,
        probeDetail(held, probes, said),
        'issue #1093: the instrument read a region by `path`, else the key, and refused two gate-green production rigs whose ' +
          'meshes state a `name` in a folder; the runtime reads `path`, else `name`, else the key, and so does ' +
          '`diff`\'s `attachments.refs` since #1094. gallery/nod rather than an editor export, because CI has no ' +
          '`examples/` and a control there would SKIP on every CI run',
      );
    }

    // --- HUL05: a linked mesh in a second skin, its key not its name -------
    {
      const probes: string[] = [];
      let said = '';
      try {
        const honest = measureBuild(nodBuilt.out).measures.find((m) => m.kind === 'mesh');
        if (honest === undefined) throw new Error('gallery/nod built no mesh-kind region');
        const source = honest.name;
        const slot = Object.entries(JSON.parse(readFileSync(join(nodBuilt.out, 'skeleton.json'), 'utf8')).skins[0].attachments as Record<string, Record<string, unknown>>).find(([, t]) => t[source] !== undefined)?.[0];
        if (slot === undefined) throw new Error(`no slot holds "${source}"`);
        const dir = nodCopy('out-hul05', (skeleton, atlas) => {
          skeleton.skins.push({ name: 'alt', attachments: { [slot]: { x: { type: 'linkedmesh', name: 'x_alt', source, skin: 'default' } } } });
          // A second page entry naming the same file, holding one region `x_alt` over the source's rectangle.
          const at = atlas.indexOf(source);
          const pageAt = atlas.lastIndexOf('', at) + 1;
          atlas.push('', ...atlas.slice(pageAt, at), 'x_alt', ...atlas.slice(at + 1, at + 4));
        });
        const measured = measureBuild(dir);
        const m = measured.measures.find((x) => x.name === 'x_alt');
        if (measured.attachments.linked !== 1) probes.push(`${measured.attachments.linked} linked mesh(es) counted, not 1`);
        if (m === undefined) probes.push('no region "x_alt" was measured');
        else {
          if (m.kind !== 'mesh' || m.resolvedBy.join() !== 'name') probes.push(`"x_alt" is ${m.kind}-kind reached by ${m.resolvedBy.join(', ')}, not mesh-kind by its name`);
          if (m.meshHull !== honest.meshHull) probes.push(`"x_alt" reads hull ${m.meshHull}, not its source "${source}"'s ${honest.meshHull}`);
        }
        const planted = refusalOf(dir, keyOnly);
        if (!planted.includes('samples region "x"')) probes.push(`the key-only reading did not refuse by the key "x": ${JSON.stringify(planted)}`);
        said = `a linked mesh keyed "x", named "x_alt", in skin "alt", sourcing "${source}" in skin "default": mesh-kind by ${m?.resolvedBy.join(', ')}, hull ${m?.meshHull} = its source's; the key-only reading: ${JSON.stringify(planted)}`;
      } catch (err) {
        probes.push(`measuring threw: ${(err as Error).message}`);
      }
      const held = probes.length === 0;
      say(
        'HUL05_A_LINKED_MESH_IN_A_SECOND_SKIN_SAMPLES_ITS_NAME_AND_TAKES_ITS_SOURCES_HULL',
        held,
        probeDetail(held, probes, said),
        'issue #1093: the second refused production row was a linked mesh keyed apart from its name in a second skin; the ' +
          'region is its own `name` and the geometry is the `source` in the skin `skin` names — the 4.3 fields, which ' +
          'the first version read as `parent` and would have folded into a "hulls differ" rectangle had the key resolved',
      );
    }

    // --- HUL06: one drawing at four turns reads the same in every column ---
    {
      const probes: string[] = [];
      let said = '';
      // An L of 12x8: the left 4 columns and the bottom 3 rows, so no turn of it is another.
      const W = 12;
      const H = 8;
      const art = (x: number, y: number): boolean => x < 4 || y >= H - 3;
      const turns = [0, 90, 180, 270];
      try {
        const dir = join(work, 'hul06');
        mkdirSync(dir, { recursive: true });
        const page = new Plate(80, 20);
        const atlas = ['page.png', 'size: 80, 20', 'filter: Linear, Linear', 'pma: false'];
        const attachments: Record<string, Record<string, unknown>> = {};
        const tri = [0, 0, 1, 0, 0, 1];
        turns.forEach((d, i) => {
          const rx = i * 20;
          for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
              if (!art(x, y)) continue;
              const px = d === 90 ? rx + y : d === 180 ? rx + W - 1 - x : d === 270 ? rx + H - 1 - y : rx + x;
              const py = d === 90 ? W - 1 - x : d === 180 ? H - 1 - y : d === 270 ? x : y;
              page.set(px, py, [200, 120, 40, 255]);
            }
          }
          atlas.push(`r${d}`, `bounds: ${rx}, 0, ${W}, ${H}`, `offsets: 0, 0, ${W}, ${H}`, `rotate: ${d}`);
          attachments[`s${d}`] = { [`r${d}`]: { type: 'mesh', uvs: tri, hull: 3, triangles: [0, 1, 2], vertices: tri } };
        });
        page.writePng(join(dir, 'page.png'));
        writeFileSync(join(dir, 'skeleton.atlas'), `${atlas.join('\n')}\n`);
        writeFileSync(join(dir, 'skeleton.json'), JSON.stringify({ skeleton: {}, bones: [{ name: 'root' }], skins: [{ name: 'default', attachments }] }));
        // What the drawing holds, counted in the drawing: the art, and the art whose centre is under the
        // triangle (0,0)-(W,0)-(0,H), i.e. x/W + y/H < 1 at the centre.
        let opaque = 0;
        let drawn = 0;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (art(x, y)) {
          opaque++;
          if ((x + 0.5) / W + (y + 0.5) / H < 1) drawn++;
        }
        const measured = measureBuild(dir);
        const parsed = parseAtlasText(readFileSync(join(dir, 'skeleton.atlas'), 'utf8'));
        const plate = readPlate(join(dir, 'page.png'));
        for (const d of turns) {
          const m = measured.measures.find((x) => x.name === `r${d}`);
          if (m === undefined) {
            probes.push(`no region r${d} measured`);
            continue;
          }
          if (m.opaque !== opaque || m.opaqueDrawn !== drawn || m.silhouette !== opaque || m.meshHull !== (W * H) / 2) {
            probes.push(`rotate ${d}: opaque ${m.opaque}, drawn ${m.opaqueDrawn}, silhouette ${m.silhouette}, hull ${m.meshHull} — not ${opaque}, ${drawn}, ${opaque}, ${(W * H) / 2}`);
          }
          const region = parsed.regions.find((r) => r.name === `r${d}`);
          if (region === undefined) continue;
          const lifted = extractRegion(plate, region);
          const mine = regionWindow(plate, region);
          let differ = 0;
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (lifted.data[(y * W + x) * 4 + 3] !== mine.alpha[y * W + x]) differ++;
          if (differ > 0) probes.push(`rotate ${d}: the window differs from extractRegion's lift in ${differ} texel(s)`);
        }
        said = `an L of ${opaque} texels in a ${W}x${H} drawing at rotate 0, 90, 180 and 270 on one page: every turn reads opaque ${opaque}, drawn ${drawn} under the triangle hull, silhouette ${opaque} and hull ${(W * H) / 2}, and its window equals extractRegion's lift texel for texel`;
      } catch (err) {
        probes.push(`measuring threw: ${(err as Error).message}`);
      }
      const held = probes.length === 0;
      say(
        'HUL06_ONE_DRAWING_AT_FOUR_TURNS_READS_THE_SAME_IN_EVERY_COLUMN_AND_LIFTS_AS_EXTRACTREGION_DOES',
        held,
        probeDetail(held, probes, said),
        'issue #1093: three production rigs read 0 opaque texels under nonzero hulls, and they turn many regions; a turned ' +
          'region is read through a hand-written index map, so the map is held to `extractRegion` — the tree\'s one lift — ' +
          'and the counts to the drawing, at every turn',
      );
    }

    // HUL07/HUL08 build pages of their own: a region-kind region the tracer refuses, beside what it is weighed
    // against, read once by the arithmetic the instrument states and once by the one it replaced (issue #1157).
    /** A build whose pages are `[file, painted rectangles, cleared texels, regions]`, every region sampled by a region attachment. */
    const pagesBuild = (label: string, pages: Array<{ file: string; paint: Array<[number, number, number, number]>; clear?: Array<[number, number]>; regions: Array<[string, number, number, number, number]> }>): string => {
      const dir = join(work, label);
      mkdirSync(dir, { recursive: true });
      const atlas: string[] = [];
      const attachments: Record<string, Record<string, unknown>> = {};
      for (const pg of pages) {
        const page = new Plate(200, 100);
        for (const [x, y, w, h] of pg.paint) page.rect(x, y, w, h, [200, 120, 40, 255]);
        for (const [x, y] of pg.clear ?? []) page.set(x, y, [0, 0, 0, 0]);
        page.writePng(join(dir, pg.file));
        if (atlas.length > 0) atlas.push('');
        atlas.push(pg.file, 'size: 200, 100', 'filter: Linear, Linear', 'pma: false');
        for (const [name, x, y, w, h] of pg.regions) {
          atlas.push(name, `bounds: ${x}, ${y}, ${w}, ${h}`, `offsets: 0, 0, ${w}, ${h}`, 'rotate: 0');
          attachments[`s_${name}`] = { [name]: {} };
        }
      }
      writeFileSync(join(dir, 'skeleton.atlas'), `${atlas.join('\n')}\n`);
      writeFileSync(join(dir, 'skeleton.json'), JSON.stringify({ skeleton: {}, bones: [{ name: 'root' }], skins: [{ name: 'default', attachments }] }));
      return dir;
    };
    /** The arithmetic before #1157: a refused region counted by its silhouette, a region with no art by its convex hull (0). */
    const silhouetteForRefused: ConversionReading = (m) => ({ traced: m.silhouette, convex: m.convex });
    /** What a row must read, as probes; empty when it reads it. */
    const judge = (row: ReturnType<typeof rowOf>, want: { hullTraced: number; hullConvex: number; refused: Record<string, number>; refusedRect: number; cell: string }): string[] => {
      const probes: string[] = [];
      if (row.hullTraced !== want.hullTraced) probes.push(`Σ hull, regions traced is ${row.hullTraced}, not ${want.hullTraced}`);
      if (row.hullConvex !== want.hullConvex) probes.push(`Σ hull, regions convex is ${row.hullConvex}, not ${want.hullConvex}`);
      const sorted = (r: Record<string, number>): string => JSON.stringify(Object.entries(r).sort(([x], [y]) => (x < y ? -1 : 1)));
      if (sorted(row.fallbacks.traceRefused) !== sorted(want.refused)) probes.push(`the refusals counted are ${JSON.stringify(row.fallbacks.traceRefused)}, not ${JSON.stringify(want.refused)}`);
      if (row.fallbacks.refusedRect !== want.refusedRect) probes.push(`the refused regions keep ${row.fallbacks.refusedRect} texels of rectangle, not ${want.refusedRect}`);
      const line = ceilingTable([row]).find((l) => l.startsWith(`| ${row.name} `)) ?? '';
      if (!line.includes(want.cell)) probes.push(`the row does not say ${JSON.stringify(want.cell)}: ${JSON.stringify(line.slice(0, 400))}`);
      return probes;
    };

    // --- HUL07: a region on a page with no alpha counts as its rectangle, never as 0 --
    {
      const probes: string[] = [];
      let said = '';
      try {
        // Page 1 carries a 40x30 region whose left 20 columns are art (traced 600); page 2 carries a 40x30
        // region and no texel of alpha > 0 anywhere, which the tracer refuses `empty`.
        const dir = pagesBuild('hul07', [
          { file: 'page.png', paint: [[0, 0, 20, 30]], regions: [['half', 0, 0, 40, 30]] },
          { file: 'dark.png', paint: [], regions: [['dark', 0, 0, 40, 30]] },
        ]);
        const measured = measureBuild(dir);
        const half = measured.measures.find((m) => m.name === 'half');
        const dark = measured.measures.find((m) => m.name === 'dark');
        if (half === undefined || dark === undefined) throw new Error(`the build measured ${JSON.stringify(measured.measures.map((m) => m.name))}, not "half" and "dark"`);
        if (!('refused' in dark.traced) || dark.traced.refused !== 'empty') probes.push(`the tracer read "dark" as ${JSON.stringify(dark.traced)}, not a refusal \`empty\``);
        if (!('area' in half.traced) || half.silhouette !== 600) probes.push(`"half" traced as ${JSON.stringify(half.traced)} with silhouette ${half.silhouette}, not 600`);
        const want = { hullTraced: half.silhouette + dark.rect, hullConvex: half.convex + dark.rect, refused: { empty: 1 }, refusedRect: dark.rect, cell: `refuses 1 empty, kept as ${String(dark.rect).replace(/\B(?=(\d{3})+(?!\d))/g, ',')} texels of rectangle` };
        const honest = rowOf('hul07', 'synthetic', measured, null);
        probes.push(...judge(honest, want));
        if (JSON.stringify(honest.emptyPages) !== '[2]') probes.push(`the empty pages are ${JSON.stringify(honest.emptyPages)}, not [2]`);
        const planted = rowOf('hul07', 'synthetic', measured, null, silhouetteForRefused);
        const caught = judge(planted, want);
        if (!caught.some((c) => c.startsWith(`Σ hull, regions traced is ${half.silhouette},`))) probes.push(`the silhouette-for-refused arithmetic planted back was not read by its figure ${half.silhouette}: ${JSON.stringify(caught)}`);
        if (!caught.some((c) => c.startsWith(`Σ hull, regions convex is ${half.convex},`))) probes.push(`the convex hull of no art planted back as 0 was not read by its figure ${half.convex}: ${JSON.stringify(caught)}`);
        said = `a 40x30 region half art (silhouette ${half.silhouette}) and a 40x30 region on a page with no alpha (refused ${JSON.stringify(dark.traced)}): traced ${honest.hullTraced} = ${half.silhouette} + its rectangle ${dark.rect}, convex ${honest.hullConvex}; planted back the arithmetic before #1157 reads ${JSON.stringify(caught)}`;
      } catch (err) {
        probes.push(`measuring threw: ${(err as Error).message}`);
      }
      const held = probes.length === 0;
      say(
        'HUL07_A_REGION_ON_A_PAGE_WITH_NO_ALPHA_COUNTS_AS_ITS_RECTANGLE_IN_THE_CONVERTED_COLUMNS_AND_ZERO_IS_NAMED',
        held,
        probeDetail(held, probes, said),
        'issue #1157: the converted columns are read as what converting region attachments could reach, and a region a ' +
          'conversion cannot make stays its rectangle in any build — counting the silhouette of a page with no alpha, 0, ' +
          'made most of a corpus\'s gap a saving no conversion reaches, while the same row already named the page empty',
      );
    }

    // --- HUL08: an `islands` or `pinch` refusal on a page with alpha counts as its rectangle --
    {
      const probes: string[] = [];
      let said = '';
      try {
        // "split": two 10x30 bars at the ends of a 40x30 rectangle, two islands of equal size (refused `islands`).
        // "pinch": a 20x20 block in a 40x30 rectangle with its bottom-right texel cleared and the texel diagonally
        // inside that one, so the inner texel meets the outside at a corner and the outline would pass that corner
        // twice (refused `pinch`). Two texels cleared diagonally INSIDE the block are two holes, and since #1209 a
        // corner between holes traces: that was this fixture until then, and it traced the block.
        const dir = pagesBuild('hul08', [
          { file: 'page.png', paint: [[0, 0, 10, 30], [30, 0, 10, 30], [50, 0, 20, 20]], clear: [[68, 18], [69, 19]], regions: [['split', 0, 0, 40, 30], ['pinch', 50, 0, 40, 30]] },
        ]);
        const measured = measureBuild(dir);
        const split = measured.measures.find((m) => m.name === 'split');
        const pinch = measured.measures.find((m) => m.name === 'pinch');
        if (split === undefined || pinch === undefined) throw new Error(`the build measured ${JSON.stringify(measured.measures.map((m) => m.name))}, not "split" and "pinch"`);
        if (!('refused' in split.traced) || split.traced.refused !== 'islands') probes.push(`the tracer read "split" as ${JSON.stringify(split.traced)}, not a refusal \`islands\``);
        if (!('refused' in pinch.traced) || pinch.traced.refused !== 'pinch') probes.push(`the tracer read "pinch" as ${JSON.stringify(pinch.traced)}, not a refusal \`pinch\``);
        if (split.silhouette >= split.rect || pinch.silhouette >= pinch.rect) probes.push(`the silhouettes ${split.silhouette} and ${pinch.silhouette} are not below the rectangles, so the plant has nothing to be caught on`);
        const refusedRect = split.rect + pinch.rect;
        // The convex hull is a conversion that refuses neither, so its column keeps the two convex hulls.
        const want = { hullTraced: refusedRect, hullConvex: split.convex + pinch.convex, refused: { islands: 1, pinch: 1 }, refusedRect, cell: `refuses 1 islands, 1 pinch, kept as ${String(refusedRect).replace(/\B(?=(\d{3})+(?!\d))/g, ',')} texels of rectangle` };
        const honest = rowOf('hul08', 'synthetic', measured, null);
        probes.push(...judge(honest, want));
        const planted = rowOf('hul08', 'synthetic', measured, null, silhouetteForRefused);
        const caught = judge(planted, want);
        const old = split.silhouette + pinch.silhouette;
        if (!caught.some((c) => c.startsWith(`Σ hull, regions traced is ${old},`))) probes.push(`the silhouette-for-refused arithmetic planted back was not read by its figure ${old}: ${JSON.stringify(caught)}`);
        if (caught.some((c) => c.startsWith('Σ hull, regions convex'))) probes.push(`the plant moved the convex column, which neither refusal touches: ${JSON.stringify(caught)}`);
        said = `"split" (${JSON.stringify(split.traced)}, silhouette ${split.silhouette}) and "pinch" (${JSON.stringify(pinch.traced)}, silhouette ${pinch.silhouette}), two 40x30 rectangles on a page with alpha: traced ${honest.hullTraced}, convex ${honest.hullConvex} (${split.convex} + ${pinch.convex}); planted back the arithmetic before #1157 reads ${JSON.stringify(caught)}`;
      } catch (err) {
        probes.push(`measuring threw: ${(err as Error).message}`);
      }
      const held = probes.length === 0;
      say(
        'HUL08_AN_ISLANDS_OR_PINCH_REFUSAL_ON_A_PAGE_WITH_ALPHA_COUNTS_AS_ITS_RECTANGLE_IN_THE_TRACED_COLUMN',
        held,
        probeDetail(held, probes, said),
        'issue #1157: a region the tracer refuses `islands` or `pinch` is kept a rectangle by a conversion exactly as an ' +
          '`empty` one is (tools/trace_footprint.ts, and `pack_anchor --trace-regions`, the realised figure the column is ' +
          'the ceiling of); counted by its silhouette it is area of the gap that no conversion reaches',
      );
    }
  }

  // --- EH08: a tool run by hand removes the work directory it made (issue #1140) --
  // emit_hashes on every exit path, and the four tools that build the tree's
  // recipes the same way — core_gate, verdict_gate, pack_anchor, hull_ceiling —
  // and survey_hashes, each once on the cheapest run that reaches its mkdtemp.
  {
    const parent = join(work, 'eh08');
    const inputs = workDirInputs(join(parent, 'inputs'));
    const { probes, said } = workDirCases('emit_hashes', parent, inputs);
    const others: Array<[string, string[], number, string]> = [
      ['core_gate', ['tools/core_gate.ts', '--recipes', inputs.recipes], 1, 'rigc-core-gate-'],
      ['verdict_gate', ['tools/verdict_gate.ts', '--recipes', inputs.recipes], 2, 'rigc-verdict-gate-'],
      ['pack_anchor', ['tools/pack_anchor.ts', '--recipes', inputs.recipes], 2, 'rigc-pack-anchor-'],
      ['hull_ceiling', ['tools/hull_ceiling.ts', '--recipes', inputs.recipes], 1, 'rigc-hull-ceiling-'],
      ['survey_hashes', ['tools/survey_hashes.ts', 'run', '--recipes', inputs.recipes, '--out', join(parent, 'survey.json')], 0, 'rigc-survey-hashes-'],
    ];
    for (const [tool, argv, status, prefix] of others) probes.push(...workDirProbes(`${tool} over a refused build`, handShapedRun(parent, tool, argv), status, prefix));
    const held = probes.length === 0;
    say(
      'EH08_A_TOOL_RUN_BY_HAND_REMOVES_THE_WORK_DIRECTORY_IT_MADE_ON_EVERY_EXIT_PATH_UNLESS_KEEP_WORK_AND_A_SKIPPED_REMOVAL_IS_NAMED_BY_PREFIX',
      held,
      probeDetail(held, probes, `${said}; ${others.map(([tool, , status]) => `${tool} (exit ${status})`).join(', ')} over a recipe whose build refuses each named its directory and left 0`),
      'issue #1140: run by hand without --work, every tool that builds recipes made its work directory under tmpdir() and ' +
        'none removed it — `base --check`, which CONTRIBUTING directs before a commit, left 3.7 MB for emit_hashes and 19 MB for ' +
        'render_hashes each time — and a temporary directory nobody empties is a cost every later Bun start pays (#1135)',
    );
  }

  rmSync(work, { recursive: true, force: true });
  return bad;
}

export { runEmitHashesSuite };
