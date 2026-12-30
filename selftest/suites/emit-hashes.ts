import { ROOT } from '../support/root.ts';
import { resolve, join, basename } from 'node:path';
import { existsSync, readdirSync, mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync } from 'node:fs';
import { reportCase, probeDetail } from '../support/report.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { galleryRecipe, recipesText, type HashesDocument, type Recipe, treeRecipes } from '../../tools/emit_hashes.ts';
import { runHashes } from '../support/emit-hash-helpers.ts';
import { workDirInputs, workDirCases, workDirProbes, handShapedRun } from '../support/hash-fixtures.ts';
import { corpusExports } from '../support/corpus-exports.ts';
import { checkHashRuns } from './emit-hashes/comparison.ts';
import { checkTrackedBase } from './emit-hashes/base.ts';
import { checkHulls } from './emit-hashes/hulls.ts';
import { checkRegionNames } from './emit-hashes/regions.ts';
import { checkRotation } from './emit-hashes/rotation.ts';
import { checkRefusedRegions } from './emit-hashes/refused-regions.ts';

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
  const a = checkHashRuns(work, pair, galleryRoot, recipesPath, say);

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

  checkTrackedBase(work, pair, galleryRoot, say);
  // --- HUL01–HUL06: tools/hull_ceiling.ts's arithmetic (issue #1093) ---------
  // The polygon-packing ceiling is a table nobody can check by eye, so its
  // readings are held on parts whose answers are known: an opaque rectangle,
  // a trimmed region, a gallery rig traced by a planted tracer, two region
  // names the runtime resolves past the key, and one drawing at four turns.
  checkHulls(work, recipes, say);
  checkRegionNames(work, say);
  checkRotation(work, say);
  checkRefusedRegions(work, say);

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
