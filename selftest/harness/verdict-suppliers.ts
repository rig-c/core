import { A39 } from '../support/mesh-geometry-probes.ts';
import { threeTipsRig, threeTipsMotion } from '../support/rig-fixture-variants.ts';
import { floorProbes } from '../support/floor-probes.ts';
import { firstFew, probeDetail, reportCase } from '../support/report.ts';
import { codeOnly } from '../support/code-only.ts';
import { specifiersOf, srcPopulation } from '../support/core-source-scan.ts';
import { ROOT } from '../support/root.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { STATIC_MOTION, staticMotionIn } from '../support/static-motion.ts';
import { withoutStated } from '../support/emit-hash-helpers.ts';
import {
  UNNAMED_CASE,
  MOVED_CODES,
  linesOfCode,
  declarationReaders,
  modelInputOf,
  familyBuildKey,
  buildPlaceOf,
  SupplierCheck,
  FACT_FAULT,
  SUPPLIERS,
  threadedModel,
  validate,
  type TwinOutcome,
} from '../support/supplier-journal.ts';
import {
  firstPageLine,
  atlasWithPagesOffDisk,
  atlasWithPagesUnreadable,
  cutInsideFirstIdat,
  zeroDimension,
  brokenStream,
  streamInThreeIdats,
  unreadableFirstPartPage,
  firstPartPageAs,
  plantScaleChain,
  notAPng,
  SETUP_FROM_THE_BREAK,
} from './fixture-mutants.ts';
import { OVERLAY, ARTICULATED, CONTAINED, optsForFixture, type Options } from '../support/legacy-fixtures.ts';
import { buildRootIn } from '../support/omission-builds.ts';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { AtlasAttachmentLoader, SkeletonJson, TextureAtlas } from '@esotericsoftware/spine-core';
import {
  compile,
  editorNamesInOrder,
  fileAnimationOrder,
  fileSkinOrder,
  editorSkinOrder,
  keyedOrder,
} from '../../src/compile.ts';
import { MODEL_DOCUMENT_FILE, modelDocument, pagesOfAtlas } from '../../src/model.ts';
import { pngProblem } from '../../src/png.ts';
import {
  runtimeFacts,
  runtimeRigFacts,
  validate as validateOverSpine,
  VALIDATE_PROFILES,
  type ValidateInput,
  type ValidateReport,
} from '../../src/validate.ts';
import { MODEL_SUPPLY, MOVED_ASSERTIONS, validateModel, type ModelReport, type ModelSupply } from '../../src/assertions/model/index.ts';
import { A00_MODEL_READ, A00_MODEL_REGIONS_ON_PAGES } from '../../src/assertions/model/parse.ts';
import { fileOrderedEntries, modelSkinEntries } from '../../src/assertions/model/skin_entries.ts';
import { modelMeshFacts } from '../../src/assertions/model/mesh_attachments.ts';
import { modelPolygonFacts } from '../../src/assertions/model/vertex_polygons.ts';
import { modelLinkFacts } from '../../src/assertions/model/linked_meshes.ts';
import { modelConstraintFacts, type AnimationFileOrder } from '../../src/assertions/model/constraints.ts';
import type { ConstraintFacts } from '../../src/assertions/facts/constraints.ts';
import {
  verdictLines,
  verdictMain,
  verdictRow,
  walkSpelling,
  type VerdictRow,
  compareFactFamilies,
  FACT_CUTS,
  FAMILIES_BY_CUT,
  modelGivenOf,
  wholeFamilyReading,
  type FactCut,
  type FamilyTally,
  compareCut4c5Facts,
  comparePosedFacts,
  CUT_4C5_FAMILIES,
  POSED_FACT_FAMILIES,
  type Cut4c5Family,
  type PosedFactFamily,
  type PosedFactTally,
  compareSteppedPoses,
  documentedCoreRefusal,
  STEPPED_FACT_FAMILIES,
  type SteppedFactFamily,
} from '../../tools/verdict_gate.ts';
import { declaredBesideRefusal } from '../../src/assertions/model/declared.ts';
import { modelRegionJoinsWith, type SlotKeyWalk } from '../../src/assertions/model/region_joins.ts';
import { modelSkeletonRoster } from '../../src/assertions/model/skeleton_roster.ts';
import { modelBoneTimelines } from '../../src/assertions/model/bone_timelines.ts';
import { modelEventKeys } from '../../src/assertions/model/event_keys.ts';
import {
  modelRigFacts,
  RIG_FACT_FAMILIES,
  rigFactsDerivations,
  rigFactsSpelling,
  type DerivationTally,
  type RigFactFamily,
  type RigFacts,
} from '../../tools/rig_facts.ts';
import { decodePng, encodePng } from '../../tools/plate.ts';
import { galleryRecipes, recipesText } from '../../tools/emit_hashes.ts';
import { readModel } from '../../src/core/index.ts';
import { inactiveHistoryProbe } from '../../tools/core_gate.ts';
import { sliderCombinationFixture } from '../suites/core.ts';
import { gateProbe } from '../support/gate-probe.ts';
import { integerNamedBuilds } from '../support/integer-name-probes.ts';
import { PROBE_BLOCK_ONLY_SKIN } from '../support/timeline-pose-probes.ts';
import { turnRow, buildTurnRig } from '../support/weighted-turn-probes.ts';
import { validateSourceWithBodies, assertionsBehindTheRoundTrip, subjectQuantifiedAssertions } from '../support/validator-source-probes.ts';
import { runEntryIn } from '../support/entry-probes.ts';

/** The one walk's faults of one cut, each named with its case. */
function walkFaults(c: SupplierCheck, cut: FactCut): string[] {
  return c.faults.filter((f) => f.fault.startsWith(`${FACT_FAULT} "`) && f.fault.includes(`(cut ${cut}) differ`)).map((f) => `${f.case}: ${f.fault}`);
}

/**
 * The one floor (issue #1054): every family of every cut asked on the walk,
 * with a leaf value in spine-core's answers, and — where its facts answer
 * calls — called at least once. Before it the cuts held five floors of four
 * kinds (builds compared, numbers, posed calls, values); a family nothing asked
 * about is held by nothing whichever cut added it.
 */
function familyFloor(c: SupplierCheck): { probes: string[]; rows: string[] } {
  const probes: string[] = [];
  const rows: string[] = [];
  for (const cut of FACT_CUTS) {
    for (const family of FAMILIES_BY_CUT[cut]) {
      const t = c.families.get(family);
      if (t === undefined || t.questions === 0) {
        probes.push(`the family "${family}" (cut ${cut}) was asked nothing on this run`);
        continue;
      }
      if ((t.leaves ?? 0) === 0) probes.push(`the family "${family}" (cut ${cut}) was asked ${t.questions} question(s) and spine-core's answers held no value`);
      if ((t.methods ?? 0) > 0 && (t.calls ?? 0) === 0) probes.push(`the family "${family}" (cut ${cut}) answers ${t.methods} method(s) and was called 0 times`);
      rows.push(`${family} ${t.equal}/${t.questions} over ${t.leaves ?? 0} value(s), ${t.values} number(s)${(t.methods ?? 0) > 0 ? `, ${t.calls ?? 0} call(s)` : ''}`);
    }
  }
  return { probes, rows };
}

// ---------------------------------------------------------------------------
// verdict suppliers — the validator's bodies, run over spine-core and over the model (issue #1025)
// ---------------------------------------------------------------------------

/**
 * The tree rule for the model side: every file under `src/assertions/` — the
 * bodies, the fact interfaces, the harness and the model's suppliers — and
 * every module those reach by a value import, the two outside `src/` that
 * `src/` reaches included, names no spine-core module; a file under
 * `src/assertions/` does not name it even for a type, so no fact is typed by a
 * runtime class. Comments are not code (`codeOnly`). Returns the problems and
 * the modules reached outside the directory.
 */
function verdictSideProblems(population: ReadonlyMap<string, string>, root: string): { problems: string[]; reached: string[] } {
  const problems: string[] = [];
  const seeds = [...population.keys()].filter((p) => p.startsWith('src/assertions/')).sort();
  const seen = new Set<string>();
  const queue = [...seeds];
  while (queue.length > 0) {
    const rel = queue.shift() as string;
    if (seen.has(rel)) continue;
    seen.add(rel);
    // A module outside src/ that src/ reaches — `tools/plate.ts`, `tools/font5x7.ts` (CLAUDE.md) — is read off the disk and followed too.
    const text = population.get(rel) ?? (existsSync(join(root, rel)) ? readFileSync(join(root, rel), 'utf8') : undefined);
    if (text === undefined) {
      problems.push(`${rel} is reached from src/assertions/ and is not on the disk`);
      continue;
    }
    const inSide = rel.startsWith('src/assertions/');
    for (const { spec, typeOnly } of specifiersOf(codeOnly(text))) {
      if (/^@esotericsoftware\/spine-core(\/|$)/.test(spec) && (inSide || !typeOnly)) problems.push(`${rel} imports "${spec}"${inSide ? '' : ', and src/assertions/ reaches it'}`);
      if (!spec.startsWith('.') || typeOnly) continue;
      queue.push(join(dirname(rel), spec).split('\\').join('/'));
    }
  }
  if (seeds.length === 0) problems.push('no file under src/assertions/ was read, so the rule held nothing');
  return { problems, reached: [...seen].filter((p) => !p.startsWith('src/assertions/')).sort() };
}

/**
 * Cut 4c-5's two builds (issue #1025): `gallery/look` — two sliders at full
 * authority keying one property, the later one's timeline posed by A40 — and
 * three physics constraints, two declaring `strengthGlobal`, under a
 * `strength` timeline naming none, whose reach A34 asks (`threeTipsRig`).
 */
function cut4c5Builds(root: string): Array<{ label: string; result: ReturnType<typeof compile>; outDir: string }> {
  const look = join(root, 'gallery', 'look');
  const lookOut = mkdtempSync(join(harnessTemp(), 'rigc-vf14-look-'));
  const lookResult = compile({ rigPath: join(look, 'rig.json'), motionPath: join(look, 'motion.json'), outDir: lookOut, imagesDir: join(look, 'parts') });
  const tips = writeProbeRig(threeTipsRig(['jiggle', 'jiggle_b']));
  const tipsMotion = join(tips.dir, 'probe.motion.json');
  writeFileSync(tipsMotion, `${JSON.stringify(threeTipsMotion('*'), null, 2)}\n`);
  const tipsResult = compile({ rigPath: tips.rigPath, motionPath: tipsMotion, outDir: tips.outDir, imagesDir: tips.dir });
  return [
    { label: 'gallery/look', result: lookResult, outDir: lookOut },
    { label: 'the three-tips probe under a strength timeline naming no constraint', result: tipsResult, outDir: tips.outDir },
  ];
}

/** The codes `validate()` checks, each where its first `check` call stands in the source — the order its report lists them in. */
function checkCallOrder(source: string): string[] {
  const order: string[] = [];
  for (const m of source.matchAll(/check\('(A\d\d_[A-Z0-9_]+)'/g)) if (!order.includes(m[1])) order.push(m[1]);
  return order;
}

/** The first row of `registry` that stands before a row `order` puts ahead of it, named; `null` when every row follows `order`. */
function rowOutOfOrder(registry: readonly string[], order: readonly string[]): string | null {
  for (let i = 1; i < registry.length; i++) {
    if (order.indexOf(registry[i]) < order.indexOf(registry[i - 1])) return `row ${i} ${registry[i]} stands after ${registry[i - 1]}, which validate() checks later`;
  }
  return null;
}

/** A weighted mesh and a linked mesh drawing it, in the default skin (issue #1054): the suite's one build whose links family holds a value. */
function linkedMeshBuild(): { outDir: string; result: ReturnType<typeof compile> } {
  const corner = (x: number, y: number): Array<{ bone: string; x: number; y: number; weight: number }> => [{ bone: 'block', x, y, weight: 1 }];
  const dirs = writeProbeRig({
    skins: {
      default: {
        block: { block: { type: 'mesh', image: 'block.png', uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 0, 2, 3], weights: [corner(-6, 4), corner(6, 4), corner(6, -4), corner(-6, -4)], hull: 4 } },
        marker: { marker: { type: 'linkedmesh', image: 'marker.png', source: 'block', slot: 'block' } },
      },
    },
  });
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
  return { outDir: dirs.outDir, result: compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir }) };
}

const A53 = 'A53_DECLARED_SLIDER_COMBINATIONS_KEEP_WINDING';

// Issue #1039's controls read the rule the emitter keys an object by.

export function checkVerdictSuppliers(only: ReadonlySet<string> | null): number {
  console.log("\n── verdict suppliers: each moved assertion's lines over spine-core and over the model with the core (issue #1025) ──");
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const root = ROOT;
  const codes = MOVED_ASSERTIONS.map((m) => m.code);

  // This suite's own calls, each made inside the case whose figure it feeds —
  // the supplier check attributes a call to the next case line printed — so no
  // figure below is read off nothing under `--only`: the three fixtures under
  // both profiles (VF02), one after-emit break with its twin (VF03), and a
  // three-skin probe whose skins the editor's comparator reorders (VF05).
  const fixtures = [OVERLAY, ARTICULATED, CONTAINED].map((fixture) => {
    const opts = optsForFixture(fixture);
    return { fixture, opts, result: compile(opts) };
  });
  const overlay = fixtures[0];
  const pageRenamed = firstPageLine(overlay.result.atlasText);
  // Issue #1034's probe: three builds whose names a JSON object lists out of the editor's order, gated in VF02's case so every
  // population after it — the lines (VF02), the skins' walk (VF05), the fact families (VF09, VF10) — reads them; VF11 reads them alone.
  const integerNamed = integerNamedBuilds();
  // Cut 4c-5's two subjects (issue #1025), compiled here so VF04 and VF14 read them under `--only` too: two sliders sharing a
  // property (gallery/look, whose later slider's timeline A40 poses), and a physics timeline naming no constraint (A34's reach).
  const cut4c5 = cut4c5Builds(root);
  // Issue #1054's one floor holds every family to a value in spine-core's answers, and no build above carries a linked mesh
  // (nor does any of the 19 recipes: the derivation "a link's geometry" read 0 of 0 there), so the suite builds one: a
  // weighted mesh and a link to it in the default skin, gated in VF02's case so the walk reads the links family.
  const linked = linkedMeshBuild();

  // --- VF01: the model side reaches nothing from spine-core -----------------
  {
    const population = srcPopulation(root);
    const live = verdictSideProblems(population, root);
    const probes = [...live.problems];
    const sideFiles = [...population.keys()].filter((p) => p.startsWith('src/assertions/'));
    const plants: Array<[string, string, string, boolean]> = [
      ['a body importing the module that owns the round trip', 'src/assertions/bodies/a03.ts', "\nimport { validate } from '../../validate.ts';\n", true],
      ['a fact interface typed by a runtime class', 'src/assertions/facts/skin_entries.ts', "\nimport type { RegionAttachment } from '@esotericsoftware/spine-core';\n", true],
      ['a supplier importing the runtime late', 'src/assertions/model/slot_colour.ts', "\nconst late = import('@esotericsoftware/spine-core');\n", true],
      ['a supplier reaching a module that links the runtime', 'src/assertions/model/atlas_pages.ts', "\nimport { renderBuild } from '../../render.ts';\n", true],
      ['the runtime named in a comment', 'src/assertions/harness.ts', "\n// not '@esotericsoftware/spine-core'\n", false],
    ];
    for (const [label, file, line, fires] of plants) {
      const planted = new Map(population);
      planted.set(file, `${population.get(file) ?? ''}${line}`);
      const raised = verdictSideProblems(planted, root).problems.length - live.problems.length;
      if (fires ? raised < 1 : raised !== 0) probes.push(`${label}: ${raised} problem(s) raised`);
    }
    const held = probes.length === 0;
    say(
      'VF01_THE_MOVED_BODIES_AND_THE_MODEL_SIDE_REACH_NOTHING_FROM_SPINE_CORE',
      held,
      probeDetail(
        held,
        probes,
        `${sideFiles.length} file(s) under src/assertions/, read off the disk, and the ${live.reached.length} module(s) they reach by value ` +
          `[${live.reached.join(', ')}]: no import of the runtime package, and none of them a module that links it; ${plants.length - 1} plants each raise a problem and the runtime named in a comment raises none`,
      ),
      'issue #1025: a body written once against facts is the same body on both sides only while the side that has no runtime ' +
        'can load it. CUR07 counts the files directly in src/ that link spine-core through git, so it sees neither this ' +
        'directory nor an uncommitted file, and CO04 follows the core only; this follows src/assertions/ off the disk',
    );
  }

  {
    const dir = mkdtempSync(join(harnessTemp(), 'rigc-slider-combinations-'));
    const { rig, inputs, declared, motion } = sliderCombinationFixture(dir);
    const probes: string[] = [];
    const row = (stdout: string, code: string): string[] => {
      const pattern = new RegExp(`^  (PASS|SKIP|FAIL|PROF)  ${code}\\b`);
      return stdout.split('\n').filter((line) => pattern.test(line));
    };
    const left = inputs[0];
    const right = inputs[1];
    const cases = [
      { name: 'undeclared', rig, verdict: 'SKIP', exit: 0 },
      { name: 'empty', rig: { ...rig, invariants: { deformSliderCombinations: [] } }, verdict: 'SKIP', exit: 0 },
      { name: 'disjoint', rig: declared(inputs), verdict: 'PASS', exit: 0 },
      { name: 'fold', rig: declared(inputs), verdict: 'FAIL', exit: 1 },
      { name: 'reordered', rig: declared([right, left]), verdict: 'FAIL', exit: 1 },
      {
        name: 'linked',
        rig: {
          ...declared(inputs),
          slots: [{ ...rig.slots[0], attachment: 'follower' }],
          skins: { default: { panel: {
            ...rig.skins.default.panel,
            follower: { type: 'linkedmesh', image: 'panel.png', source: 'panel', timelines: true },
          } } },
        },
        verdict: 'FAIL',
        exit: 1,
      },
      { name: 'spine-profile', rig: declared(inputs), verdict: 'PROF', exit: 0 },
      { name: 'unknown', rig: declared([left, { ...right, slider: 'missing_dial' }]), refusal: 'missing_dial', exit: 1 },
      { name: 'malformed', rig: declared([left, { ...right, value: 'bad_input' }]), refusal: 'bad_input', exit: 1 },
      { name: 'duplicate', rig: declared([left, left]), refusal: 'left', exit: 1 },
      {
        name: 'conflicting',
        rig: {
          ...declared([left, { ...right, value: 0 }]),
          constraints: rig.constraints.map((slider) => ({ ...slider, bone: left.slider })),
        },
        refusal: 'shared input left.x',
        exit: 1,
      },
    ];
    for (const test of cases) {
      const rigPath = join(dir, `${test.name}.rig.json`);
      const motionPath = join(dir, `${test.name}.motion.json`);
      writeFileSync(rigPath, JSON.stringify(test.rig));
      writeFileSync(motionPath, JSON.stringify(motion(test.name === 'disjoint')));
      if (test.name === 'fold') {
        // Feed VF02's measured-assertion roster even in a sharded run.
        const outDir = join(dir, 'verdict-suppliers');
        const result = compile({ rigPath, motionPath, outDir });
        const { skeletonText, atlasText, declaredDurations, rig } = result;
        validate({ skeletonText, atlasText, atlasDir: outDir, declaredDurations, rig, modelText: threadedModel(result, atlasText), profile: 'rig-play' });
      }
      const reports: string[][] = [];
      for (const entry of ['cli.ts', 'cli_core.ts']) {
        const label = `${test.name}/${entry}`;
        const out = join(dir, `${test.name}-${entry}`);
        const run = runEntryIn(root, entry, [
          'build', '--profile', test.verdict === 'PROF' ? 'spine' : 'rig-play',
          '--rig', rigPath, '--motion', motionPath, '--out', out,
        ], root);
        const a53 = row(run.stdout, A53);
        reports.push(a53);
        if (run.status !== test.exit || existsSync(join(out, 'skeleton.json')) !== (test.exit === 0)) {
          probes.push(`${label}: exit ${run.status}, expected ${test.exit}; emitted=${existsSync(join(out, 'skeleton.json'))}; ${run.stderr.trim()}`);
        }
        if (test.refusal !== undefined) {
          const detail = `${run.stderr}\n${a53.join('\n')}`;
          const declaration = test.name === 'conflicting' ? 'combination 1' : 'invariants.deformSliderCombinations[0]';
          if (!detail.includes(declaration) || !detail.includes(test.refusal)) {
            probes.push(`${label}: expected a named declaration refusal, got ${detail.trim()}`);
          }
          continue;
        }
        if (test.verdict !== 'PROF' && !row(run.stdout, A39).some((line) => line.startsWith('  PASS  '))) {
          probes.push(`${label}: A39 did not pass`);
        }
        if (a53.length !== 1 || !a53[0].startsWith(`  ${test.verdict}  `)) {
          probes.push(`${label}: expected one ${test.verdict} row, got [${a53.join(' | ')}]`);
          continue;
        }
        if (test.verdict === 'SKIP' && !a53[0].includes('rig declares no invariants.deformSliderCombinations')) {
          probes.push(`${label}: missing no-declaration reason: ${a53[0]}`);
        }
        if (test.verdict === 'FAIL') {
          const failures = run.stdout.split('\n').filter((line) => line.startsWith('  FAIL  '));
          const detail = a53[0];
          const [first, second] = test.name === 'reordered' ? ['right_pose', 'left_pose'] : ['left_pose', 'right_pose'];
          const attachment = test.name === 'linked' ? 'panel/follower' : 'panel/panel';
          if (failures.length !== 1 || !/1 of 1.*reverse winding/.test(detail) ||
              !['default', attachment, '50.000', '-10.000', 'triangle 0', 'key 1', '"left"=1', '"right"=1'].every((token) => detail.includes(token)) ||
              detail.split('t=1.000000s').length !== 3 ||
              !detail.includes(first) || detail.indexOf(second) <= detail.indexOf(first)) {
            probes.push(`${label}: expected only A53, the folded triangle and the declared dial order: ${failures.join(' | ')}`);
          }
        }
      }
      if (JSON.stringify(reports[0]) !== JSON.stringify(reports[1])) {
        probes.push(`${test.name}: suppliers printed different A53 rows: ${JSON.stringify(reports)}`);
      }
    }
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      for (const [test, files] of [
        ['empty', ['skeleton.json', 'skeleton.atlas', MODEL_DOCUMENT_FILE]],
        ['spine-profile', ['skeleton.json', 'skeleton.atlas']],
      ] as const) {
        for (const file of files) {
          const base = join(dir, `undeclared-${entry}`, file);
          const candidate = join(dir, `${test}-${entry}`, file);
          if (!existsSync(base) || !existsSync(candidate) || !readFileSync(base).equals(readFileSync(candidate))) {
            probes.push(`${test}/${entry}: ${file} missing or differs from the undeclared build`);
          }
        }
      }
    }
    const ok = probes.length === 0;
    say(
      'VF24_BOTH_BUILD_ENTRIES_GATE_DECLARED_SLIDER_COMBINATIONS',
      ok,
      probeDetail(ok, probes, `${cases.length} inputs on each CLI: undeclared and empty SKIP, disjoint PASS, fold, reorder and linked follower FAIL with A39 green, spine PROF, and four named refusals`),
      'issue #1786: two individually safe sliders can reverse winding together while disjoint edits preserve it',
    );
  }

  // --- VF02: population 2 — every call with its model's own pair, both sides compared ---
  {
    for (const { opts, result } of fixtures) {
      for (const profile of VALIDATE_PROFILES) {
        validate({ skeletonText: result.skeletonText, atlasText: result.atlasText, atlasDir: opts.outDir, declaredDurations: result.declaredDurations, rig: result.rig, modelText: threadedModel(result, result.atlasText), profile });
      }
    }
    for (const { outDir, result } of [...(integerNamed?.builds ?? []), linked]) {
      for (const profile of VALIDATE_PROFILES) {
        validate({ skeletonText: result.skeletonText, atlasText: result.atlasText, atlasDir: outDir, declaredDurations: result.declaredDurations, rig: result.rig, modelText: threadedModel(result, result.atlasText), profile });
      }
    }
    const c = SUPPLIERS;
    const probes = [
      ...c.faults.filter((f) => !f.fault.startsWith('the skins walk') && !f.fault.startsWith(`${FACT_FAULT} "`)).map((f) => `${f.case}: ${f.fault}`),
      ...c.unwritable.map((why) => `a compile whose model document the writer refused, so its call carried no model: ${why}`),
      ...floorProbes(
        [
          [c.compared, 1, `${c.compared} call(s) compared`],
          [c.lines, 1, `${c.lines} line(s) compared`],
        ],
        'and a check that compared nothing is no check',
      ),
      // Per moved assertion (cut 4c-1): an assertion whose lines were compared on no call is named, not folded into the total.
      ...codes.filter((code) => (c.linesByCode.get(code) ?? 0) === 0).map((code) => `${code}: compared on 0 calls`),
      // On the full run also measured: a moved assertion that printed PASS or FAIL on both sides on no call is held by nothing in
      // this population (cut 4c-2). A partial run is not a verdict and reaches only some, so there it is the figure alone.
      ...(only === null ? codes.filter((code) => (c.measuredByCode.get(code) ?? 0) === 0).map((code) => `${code}: measured (PASS or FAIL on both sides) on 0 calls`) : []),
    ];
    const perCode = codes.map((code) => `${code.slice(0, 3)} ${c.linesByCode.get(code) ?? 0}/${c.measuredByCode.get(code) ?? 0} measured`).join(', ');
    // The lines the core's refusal by name made differ (cut 4c-5a), grouped by the construct the sentence names.
    const routes = new Map<string, Set<string>>();
    for (const r of c.coreRefused) routes.set(r.route, (routes.get(r.route) ?? new Set<string>()).add(`${r.case} ${r.code.slice(0, 3)}`));
    const refusedText = [...routes].map(([route, where]) => `${where.size} case(s) [${[...where].join(', ')}]: ${route}`).join(' | ');
    const refusedCodes = [...new Set(c.coreRefused.map((r) => r.code))];
    // The rule's own plant: a refusal no class documents is not one VF02 may count apart.
    if (documentedCoreRefusal('a refusal no class documents') !== null) probes.push('a CoreInputError opening as no documented class was counted as a refusal by name');
    const held = probes.length === 0;
    say(
      'VF02_EVERY_CALL_ON_ITS_MODELS_OWN_BUILD_PRINTS_THE_SAME_LINES_ON_BOTH_SIDES',
      held,
      probeDetail(
        held,
        probes,
        `this run: ${c.calls} validate call(s), ${c.withModel} with a model in hand, ${c.own} of them on the model's own pair — ` +
          `${c.compared} compared over ${c.lines} line(s) of [${codes.join(', ')}] and the stats they set, every one identical — lines per assertion [${perCode}]; ` +
          `${c.bothRefused} refused by both parses alike, on ${c.beforeParse} of which the rules that run before the parse were compared over ${c.beforeParseLines} line(s); ` +
          `${c.afterEmit} after an edit (VF03's); ${c.withoutModel} with no model in hand; ` +
          `${c.withheld.length} own call(s) withheld from validate() a declaration every document states (issue #1054), each compared but for the rules read off the model side as reading it — ` +
          `[${c.withheld.map((w) => `${w.case === UNNAMED_CASE ? 'this case' : w.case}: ${w.withheld.join(', ')} → ${w.codes.map((code) => code.slice(0, 3)).join(' ')}`).join('; ')}]` +
          `${c.coreRefused.length > 0 ? `; ${c.coreRefused.length} line set(s) of [${refusedCodes.join(', ')}] the core refused by name on the model side, each in a class the core documents refusing (DOCUMENTED_CORE_REFUSALS in tools/verdict_gate.ts), which cannot be identical — ${refusedText}` : ''}`,
        (count) => `${count} difference(s) between the suppliers, by case:`,
      ),
      'the card\'s second population: each existing mutant and control that has a compile behind it is a test of both ' +
        'suppliers without being rewritten, and a moved assertion whose line differs is named on the case that made the call',
    );
  }

  // --- VF03: population 3 — every after-emit break of a moved assertion has its twin ---
  {
    validate(
      {
        skeletonText: overlay.result.skeletonText,
        atlasText: overlay.result.atlasText.replace(pageRenamed, '../vf_page_not_here.png'),
        atlasDir: overlay.opts.outDir,
        declaredDurations: overlay.result.declaredDurations,
        rig: overlay.result.rig,
        modelText: threadedModel(overlay.result, overlay.result.atlasText),
        profile: 'spine',
      },
      { forge: (doc) => void ((doc.pages as Array<{ name: string }>)[0].name = '../vf_page_not_here.png') },
    );
    const c = SUPPLIERS;
    const by = (o: TwinOutcome['outcome']): TwinOutcome[] => c.twinOutcomes.filter((t) => t.outcome === o);
    const ran = by('identical').length + by('refused by name').length;
    // The convention's own plant: a break of a moved assertion with nothing beside it, through a fresh check.
    const plant = new SupplierCheck();
    plant.observe(
      {
        skeletonText: overlay.result.skeletonText,
        atlasText: overlay.result.atlasText.replace(pageRenamed, '../vf_twinless.png'),
        atlasDir: overlay.opts.outDir,
        modelText: threadedModel(overlay.result, overlay.result.atlasText),
        profile: 'spine',
      },
      validateOverSpine({ skeletonText: overlay.result.skeletonText, atlasText: overlay.result.atlasText.replace(pageRenamed, '../vf_twinless.png'), atlasDir: overlay.opts.outDir, profile: 'spine' }),
      undefined,
    );
    plant.caseLine('VF03_PLANTED_BREAK');
    const planted = plant.twinOutcomes.find((t) => t.case === 'VF03_PLANTED_BREAK' && t.outcome === 'no twin' && t.code === 'A17_ATLAS_PAGE_FILES_EXIST');
    const probes = [
      ...[...by('no twin'), ...by('not reproduced')].map((t) => `${t.case} ${t.code}: ${t.outcome} — ${t.detail}`),
      ...c.unthreaded.map((u) => `${u.case}: [${u.codes.join(', ')}] fired on a file rigc wrote, and no model was threaded to the call`),
      ...c.faults.filter((f) => f.fault.startsWith('a twin was declared')).map((f) => `${f.case}: ${f.fault}`),
      ...(planted === undefined ? ['a break of A17 with no twin, through a fresh check, was not named "no twin"'] : []),
      ...floorProbes([[ran, 1, `${ran} twin(s) ran`]], 'and a convention nothing exercised is not a convention'),
    ];
    const table = c.twinOutcomes.map((t) => `${t.case === UNNAMED_CASE ? 'this case' : t.case} ${t.code.slice(0, 3)}: ${t.outcome}`).join('; ');
    const held = probes.length === 0;
    say(
      'VF03_EVERY_AFTER_EMIT_BREAK_OF_A_MOVED_ASSERTION_HAS_A_TWIN_THE_MODEL_SIDE_ANSWERS',
      held,
      probeDetail(
        held,
        probes,
        `${c.firing} after-emit break(s) fail a moved assertion, ${c.twinOutcomes.length} outcome(s): ${by('identical').length} identical line, ` +
          `${by('refused by name').length} refused by the reader naming the same object, ${by('encoding-only').length} encoding-only — [${table}]; ` +
          'a break with no twin, planted through a fresh check, is named',
        (count) => `${count} break(s) the model side cannot answer for:`,
      ),
      'the card\'s third population: a wrongness forged into the emitted text has no model unless one is forged beside it, ' +
        'and the forged model either prints the same line or is refused by the reader by the same name — recorded by the run, never typed',
    );
  }

  // --- VF04: a model supplier one value off turns a named case red ----------
  {
    const probes: string[] = [];
    // The rig info and the declared durations ride along since cut 4c-3: A39 and A09 skip without them, on both sides alike.
    const input: ValidateInput = {
      skeletonText: overlay.result.skeletonText,
      atlasText: overlay.result.atlasText,
      atlasDir: overlay.opts.outDir,
      modelText: threadedModel(overlay.result, overlay.result.atlasText),
      rig: overlay.result.rig,
      declaredDurations: overlay.result.declaredDurations,
      profile: 'rig-play',
    };
    const spine = validateOverSpine(input);
    const plants: Array<[string, Partial<ModelSupply>, string]> = [
      ['the first region one width below zero', { skinEntries: (read) => {
        const facts = modelSkinEntries(read);
        return { ...facts, regionAttachments: facts.regionAttachments.map((r, i) => (i === 0 ? { ...r, width: -r.width } : r)) };
      } }, 'A03_REGION_WIDTH_HEIGHT_FINITE'],
      ['a page under a neighbouring name', { atlasPages: (read) => ({ atlas: { pages: (read.doc.pages ?? []).map((p, i) => ({ name: i === 0 ? `${p.name}x` : p.name })) } }) }, 'A17_ATLAS_PAGE_FILES_EXIST'],
      // Cut 4c-1's families, one neighbouring value each.
      ['the first mesh\'s first uv half past the unit square', { meshes: (read) => ({ ...modelMeshFacts(read), meshes: modelMeshFacts(read).meshes.map((m, i) => (i === 0 ? { ...m, regionUVs: [1.5, ...m.regionUVs.slice(1)] } : m)) }) }, 'A22_MESH_UVS_IN_UNIT_RANGE'],
      ['no animation of any name', { animatedBones: () => ({ bonesKeyedBy: () => undefined }) }, 'A15_IDLE_NO_MESH_BONE_KEYS'],
      ['the first bone skin-required', { skinMembers: (read) => {
        const facts = MODEL_SUPPLY.skinMembers(read);
        return { ...facts, bones: facts.bones.map((b, i) => (i === 0 ? { ...b, skinRequired: true } : b)) };
      } }, 'A38_SKIN_MEMBERS_ARE_SKIN_REQUIRED'],
      ['the atlas\'s first region under a neighbouring name', { regionJoins: (read) => {
        const facts = MODEL_SUPPLY.regionJoins(read);
        return { ...facts, regionNames: (facts.regionNames ?? []).map((name, i) => (i === 0 ? `${name}x` : name)) };
      } }, 'A08_REGION_NAMES_MATCH_ATTACHMENTS'],
      ['the first page claiming premultiplied alpha', { atlasRegions: (read, given) => {
        const facts = MODEL_SUPPLY.atlasRegions(read, given);
        return facts.atlas === null ? facts : { atlas: { ...facts.atlas, pages: facts.atlas.pages.map((p, i) => (i === 0 ? { ...p, pma: true } : p)) } };
      } }, 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG'],
      ['a one-pixel stage', { stage: () => ({ width: 1, height: 1 }) }, 'A14_NO_FULL_FRAME_MESH'],
      // Cut 4c-2's four families (issue #1025), one neighbouring value each.
      ['the first weighted binding a quarter heavier', { meshes: (read) => {
        const facts = modelMeshFacts(read);
        let done = false;
        const meshes = facts.meshes.map((m) => (m.weights === null || done ? m : ((done = true), { ...m, weights: m.weights.map((v, i) => (i === 0 ? v.map((b, k) => (k === 0 ? { ...b, weight: b.weight + 0.25 } : b)) : v)) })));
        return { ...facts, meshes };
      } }, 'A20_MESH_WEIGHTS_COHERENT'],
      ['a polygon of one vertex the skins do not hold', { polygons: (read) => {
        const facts = modelPolygonFacts(read);
        return { ...facts, polygons: [...facts.polygons, { what: 'bounding box "vf04_box"', worldVerticesLength: 2, path: null, encoding: [] }] };
      } }, 'A33_VERTEX_ATTACHMENT_GEOMETRY'],
      ['a link the skins do not declare', { links: (read) => ({ links: [...modelLinkFacts(read).links, { skin: 'default', slot: 'vf04', placeholder: 'vf04', source: 'vf04', encoding: [] }] }) }, 'A44_LINKED_MESH_STATES_NO_GEOMETRY_OF_ITS_OWN'],
      ['a physics constraint resting at a damping of 2', { constraints: (read) => {
        const facts = modelConstraintFacts(read);
        return { ...facts, constraints: facts.constraints.map((c) => (c.physics === undefined ? c : { ...c, physics: { ...c.physics, setup: { ...c.physics.setup, damping: 2 } } })) };
      } }, 'A23_PHYSICS_CONSTRAINT_EFFECTIVE'],
      // Cut 4c-3's four families (issue #1025), one neighbouring value each.
      ['a survey counting one deform timeline the animations do not carry', { deformSurvey: (read) => {
        const facts = MODEL_SUPPLY.deformSurvey(read);
        return { survey: (exempt) => ({ ...facts.survey(exempt), timelines: facts.survey(exempt).timelines + 1 }) };
      } }, 'A39_DEFORM_KEEPS_TRIANGLE_WINDING'],
      ['the first animation a second longer than its keys', { animationDurations: (read) => ({
        animations: MODEL_SUPPLY.animationDurations(read).animations.map((a, i) => (i === 0 ? { ...a, duration: a.duration + 1 } : a)),
      }) }, 'A09_ANIMATION_DURATION_MATCHES_SPEC'],
      ['a dark colour stated on the first slot that holds none', { twoColour: (read) => ({
        ...MODEL_SUPPLY.twoColour(read),
        slotDarks: [{ slot: read.doc.slots[0].name, dark: '000000' }],
      }) }, 'A43_TWO_COLOR_TINT_LOADS_AND_POSES_AS_WRITTEN'],
      ['every posed frame resolving to a neighbouring region name', { sequences: (read) => {
        const facts = MODEL_SUPPLY.sequences(read);
        return { ...facts, posedFrame: (animation, slot, time) => {
          const posed = facts.posedFrame(animation, slot, time);
          return posed === null || posed.region === null ? posed : { ...posed, region: `${posed.region}x` };
        } };
      } }, 'A46_SEQUENCE_ATTACHMENTS_SHOW_THE_FRAME_THE_FILE_STATES'],
      // Cut 4c-5a's family (issue #1025), one neighbouring value.
      ['the setup pose holding a NaN in the first bone\'s a', { steppedPoses: (read) => {
        const facts = MODEL_SUPPLY.steppedPoses(read);
        return { ...facts, setup: () => {
          const frame = facts.setup();
          return { ...frame, bones: frame.bones.map((b, i) => (i === 0 ? { ...b, a: Number.NaN } : b)) };
        } };
      } }, 'A10_NO_NAN_AFTER_STEPPING'],
    ];
    const named: string[] = [];
    for (const [label, supply, code] of plants) {
      const check = new SupplierCheck(supply);
      check.observe(input, spine, undefined);
      check.caseLine('VF04_PLANTED_CASE');
      const fault = check.faults.find((f) => f.case === 'VF04_PLANTED_CASE' && f.fault.startsWith(`${code} differs`));
      if (fault === undefined) probes.push(`${label}: the check named [${check.faults.map((f) => f.fault).join('; ') || 'nothing'}], not ${code} on the planted case`);
      else named.push(`${label} → ${fault.fault.slice(0, 160)}`);
    }
    // Cut 4c-4's three families (issue #1025), one neighbouring value each — over the articulated probe with its rig
    // info, because the rules over the bone timelines and the slot table are archetype rules and read nothing without it.
    const articulated = fixtures[1];
    const rigInput: ValidateInput = {
      skeletonText: articulated.result.skeletonText,
      atlasText: articulated.result.atlasText,
      atlasDir: articulated.opts.outDir,
      modelText: threadedModel(articulated.result, articulated.result.atlasText),
      rig: articulated.result.rig,
      profile: 'rig-play',
    };
    const rigSpine = validateOverSpine(rigInput);
    const axisBone = articulated.result.rig.axisBone ?? '(the articulated probe declares no axis bone)';
    const rigPlants: Array<[string, Partial<ModelSupply>, string]> = [
      ['the first slot declaring a dark colour', { skeletonRoster: (read) => {
        const facts = modelSkeletonRoster(read);
        return { ...facts, slots: facts.slots.map((s, i) => (i === 0 ? { ...s, dark: true } : s)) };
      } }, 'A12_NO_DARK_COLOR'],
      ['an animation keying the axis bone', { boneTimelines: (read) => ({ boneTimelines: [...modelBoneTimelines(read).boneTimelines, { animation: 'vf04', bone: axisBone, timelines: {} }] }) }, 'A24_AXIS_SPACE_STROKE'],
      ['an event key setting volume on an event with no audio', { eventKeys: (read) => {
        const facts = modelEventKeys(read);
        return { ...facts, timelines: facts.timelines + 1, keys: [...facts.keys, { animation: 'vf04', index: 0, kept: [], stopped: false, name: 'vf04', sets: { volume: true, balance: false }, audio: false }] };
      } }, 'A32_EVENT_KEYS_RESOLVE'],
    ];
    for (const [label, supply, code] of rigPlants) {
      const check = new SupplierCheck(supply);
      check.observe(rigInput, rigSpine, undefined);
      check.caseLine('VF04_PLANTED_CASE');
      const fault = check.faults.find((f) => f.case === 'VF04_PLANTED_CASE' && f.fault.startsWith(`${code} differs`));
      if (fault === undefined) probes.push(`${label}: the check named [${check.faults.map((f) => f.fault).join('; ') || 'nothing'}], not ${code} on the planted case`);
      else named.push(`${label} → ${fault.fault.slice(0, 160)}`);
    }
    // Cut 4c-5's two families (issue #1025), one neighbouring answer each, over the two builds that ask them.
    const cut4c5Plants: Array<[string, Partial<ModelSupply>, string, (typeof cut4c5)[number]]> = [
      ['every additive behaviour answered as the other of accumulates and overwrites', { sliderComposition: (read) => {
        const facts = MODEL_SUPPLY.sliderComposition(read);
        return { ...facts, behaviour: (animation, at) => (facts.behaviour(animation, at) === 'accumulates' ? 'overwrites' : 'accumulates') };
      } }, 'A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET', cut4c5[0]],
      ['a physics timeline naming no constraint reaching none', { constraintTargets: (read) => {
        const facts = MODEL_SUPPLY.constraintTargets(read);
        return { ...facts, reach: (timeline) => {
          const reach = facts.reach(timeline);
          return reach === null ? reach : { ...reach, reached: [] };
        } };
      } }, 'A34_CONSTRAINT_TIMELINE_TARGETS', cut4c5[1]],
    ];
    for (const [label, supply, code, b] of cut4c5Plants) {
      const plantedInput: ValidateInput = { skeletonText: b.result.skeletonText, atlasText: b.result.atlasText, atlasDir: b.outDir, modelText: threadedModel(b.result, b.result.atlasText), rig: b.result.rig, declaredDurations: b.result.declaredDurations, profile: 'rig-play' };
      const check = new SupplierCheck(supply);
      check.observe(plantedInput, validateOverSpine(plantedInput), undefined);
      check.caseLine('VF04_PLANTED_CASE');
      const fault = check.faults.find((f) => f.case === 'VF04_PLANTED_CASE' && f.fault.startsWith(`${code} differs`));
      if (fault === undefined) probes.push(`${label} on ${b.label}: the check named [${check.faults.map((f) => f.fault).join('; ') || 'nothing'}], not ${code} on the planted case`);
      else named.push(`${label} → ${fault.fault.slice(0, 160)}`);
    }
    const rigClean = new SupplierCheck();
    rigClean.observe(rigInput, rigSpine, undefined);
    rigClean.caseLine('VF04_UNPLANTED_CASE');
    if (rigClean.faults.length > 0 || rigClean.compared !== 1) probes.push(`the articulated probe's call unplanted read ${rigClean.compared} comparison(s) and [${rigClean.faults.map((f) => f.fault).join('; ')}]`);
    const clean = new SupplierCheck();
    clean.observe(input, spine, undefined);
    clean.caseLine('VF04_UNPLANTED_CASE');
    if (clean.faults.length > 0 || clean.compared !== 1) probes.push(`the same call unplanted read ${clean.compared} comparison(s) and [${clean.faults.map((f) => f.fault).join('; ')}]`);
    const held = probes.length === 0;
    say(
      'VF04_A_MODEL_SUPPLIER_ONE_VALUE_OFF_IS_NAMED_ON_THE_CASE_THAT_MADE_THE_CALL',
      held,
      probeDetail(held, probes, `the overlay probe's own pair: identical unplanted, and each plant named on the case — ${named.join('; ')}`),
      'VF02 is green on every run where the suppliers agree, which is also what a check that compares nothing would print: these are the ' +
        'neighbouring values it has to see, one per family of facts',
    );
  }

  // --- VF05: the skins are walked in the file's order on both sides ---------
  {
    gateProbe(
      writeProbeRig({
        skins: { default: { ...PROBE_BLOCK_ONLY_SKIN }, zulu: { marker: { marker: { image: 'marker.png' } } }, mike: { marker: { marker: { image: 'block.png' } } } },
      }),
      STATIC_MOTION,
      'spine',
    );
    const w = SUPPLIERS.walks;
    const probes = [
      ...SUPPLIERS.faults.filter((f) => f.fault.startsWith('the skins walk')).map((f) => `${f.case}: ${f.fault}`),
      ...floorProbes(
        [
          [w.compared, 1, `${w.compared} multi-skin build(s) walked`],
          [w.documentOrderDiffers, 1, `${w.documentOrderDiffers} of them walk differently in the document's own order`],
        ],
        'so nothing here shows the emitter\'s order is the one that matters',
      ),
    ];
    const held = probes.length === 0;
    say(
      'VF05_THE_MODEL_SIDE_WALKS_THE_SKINS_IN_THE_FILES_ORDER_BY_THE_EMITTERS_RULE',
      held,
      probeDetail(
        held,
        probes,
        `${w.equal} of ${w.compared} build(s) with more than one skin walk their regions and clippings in spine-core's order on the model side, name and size, ` +
          `with the skins put in the file's order by \`fileSkinOrder\` (the stated order on /3, \`editorSkinOrder\` on /2); walked in the document's own order instead, ${w.documentOrderDiffers} of them would print in another order`,
      ),
      'an order no line has failed on yet is still a fact: two FAIL lines of A03 on a rig whose skins the comparator moves would come out ' +
        'in another order from a supplier that walked the document as it is written',
    );
  }

  // --- VF06: the model side's parse — the reader's refusal and the region rule ---
  {
    const probes: string[] = [];
    const modelText = threadedModel(overlay.result, overlay.result.atlasText) ?? '';
    const base = JSON.parse(modelText) as Record<string, unknown>;
    type DocSkin = { name: string; attachments: Record<string, Record<string, Record<string, unknown>>> };
    const firstRegion = (doc: Record<string, unknown>): { record: Record<string, unknown>; placeholder: string } => {
      for (const skin of doc.skins as DocSkin[]) {
        for (const table of Object.values(skin.attachments)) {
          for (const [placeholder, record] of Object.entries(table)) if (record.kind === 'region' && record.atlas !== undefined) return { record, placeholder };
        }
      }
      throw new Error('the overlay probe holds no region record with an atlas rectangle');
    };
    const run = (edit: (doc: Record<string, unknown>) => void): ModelReport => {
      const doc = JSON.parse(modelText) as Record<string, unknown>;
      edit(doc);
      const text = `${JSON.stringify(doc, null, 2)}\n`;
      return validateModel({ modelText: text, atlasDir: overlay.opts.outDir, profile: 'rig-play', given: modelGivenOf(text, overlay.result.skeletonText, overlay.result.atlasText) });
    };
    const { placeholder } = firstRegion(base);
    const clean = validateModel({ modelText, atlasDir: overlay.opts.outDir, profile: 'rig-play', given: modelGivenOf(modelText, overlay.result.skeletonText, overlay.result.atlasText) });
    if (!clean.passed.includes(A00_MODEL_READ) || !clean.passed.includes(A00_MODEL_REGIONS_ON_PAGES)) probes.push(`the probe's own document did not pass both rules: [${clean.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`);
    const unreadable = run((doc) => void delete firstRegion(doc).record.width);
    const readFail = unreadable.failures.find((f) => f.assertion === A00_MODEL_READ);
    if (readFail === undefined || !readFail.detail.includes(`"${placeholder}"`) || !readFail.detail.includes('width is absent')) probes.push(`a region with no width: ${readFail?.detail ?? 'the reader read it'}`);
    const skippedForNoDoc = codes.filter((code) => !unreadable.skipped.some((s) => s.assertion === code));
    if (skippedForNoDoc.length > 0) probes.push(`with the document refused, [${skippedForNoDoc.join(', ')}] did not skip`);
    const missing = run((doc) => void (firstRegion(doc).record.path = 'vf_no_such_region'));
    const missingFail = missing.failures.find((f) => f.assertion === A00_MODEL_REGIONS_ON_PAGES);
    if (missingFail === undefined || !missingFail.detail.includes('"vf_no_such_region"') || !missingFail.detail.includes(`placeholder "${placeholder}"`)) probes.push(`a path naming no region: ${missingFail?.detail ?? 'the region rule passed it'}`);
    const nulled = run((doc) => void (firstRegion(doc).record.atlas = null));
    const nullFail = nulled.failures.find((f) => f.assertion === A00_MODEL_REGIONS_ON_PAGES);
    if (nullFail === undefined || !nullFail.detail.includes('atlas is null')) probes.push(`a region record whose atlas is null: ${nullFail?.detail ?? 'the region rule passed it'}`);
    const pageless = run((doc) => {
      doc.spec = 'rigc-compiled/1';
      delete doc.pages;
      // Issue #1026: a /1 document has no stage or editor order either.
      delete doc.stage;
      delete doc.editorOrder;
    });
    if (!pageless.failures.some((f) => f.assertion === A00_MODEL_REGIONS_ON_PAGES && f.detail.includes('states no pages'))) probes.push('a rigc-compiled/1 document, which states no pages, was not refused by the region rule');
    // Issue #1054: a page holding no region — which the atlas text cannot state (A07) and which nothing on the model side named — is the reader's to refuse, by the page's name.
    const emptyPage = run((doc) => void (doc.pages as Array<Record<string, unknown>>).push({ ...(doc.pages as Array<Record<string, unknown>>)[0], name: 'vf_empty_page.png', regions: [] }));
    const emptyFail = emptyPage.failures.find((f) => f.assertion === A00_MODEL_READ);
    if (emptyFail === undefined || !emptyFail.detail.includes('"vf_empty_page.png": regions is an empty list')) probes.push(`a page holding no region: ${emptyFail?.detail.slice(0, 200) ?? 'the reader read it'}`);
    const beforeTheParse = MOVED_ASSERTIONS.filter((m) => m.beforeTheParse === true).map((m) => m.code);
    const notSkipped = codes.filter((code) => !beforeTheParse.includes(code) && !missing.skipped.some((s) => s.assertion === code));
    if (notSkipped.length > 0) probes.push(`with the region rule refusing, [${notSkipped.join(', ')}] did not skip`);
    // A rule that runs before the parse (A08, cut 4c-1) runs behind the reader alone, and names the very miss the region rule refuses.
    const a08Named = missing.failures.find((f) => f.assertion === 'A08_REGION_NAMES_MATCH_ATTACHMENTS' && f.detail.includes('"vf_no_such_region"'));
    if (beforeTheParse.length === 0 || a08Named === undefined) probes.push(`with the region rule refusing, A08 did not run and name "vf_no_such_region": [${missing.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 120)}`).join('; ')}]`);
    const skippedBeforeParse = beforeTheParse.filter((code) => !unreadable.skipped.some((s) => s.assertion === code));
    if (skippedBeforeParse.length > 0) probes.push(`with the reader refusing, [${skippedBeforeParse.join(', ')}] — which run behind the reader — did not skip`);
    const held = probes.length === 0;
    say(
      'VF06_THE_MODEL_SIDES_PARSE_IS_THE_READER_AND_THE_REGION_RULE_EACH_NAMED',
      held,
      probeDetail(
        held,
        probes,
        `the overlay probe's document passes both; with a region's width deleted ${A00_MODEL_READ} reads "${readFail?.detail.slice(0, 120)}…"; ` +
          `${A00_MODEL_REGIONS_ON_PAGES} names a path to no region ("${missingFail?.detail.slice(0, 120)}"), a null atlas rectangle and a document with no pages; a page holding no region is ${A00_MODEL_READ}'s ("${emptyFail?.detail.slice(emptyFail.detail.indexOf('pages['), emptyFail.detail.indexOf('pages[') + 90) ?? ''}…"); ` +
          `every moved assertion skips behind either refusal but [${MOVED_ASSERTIONS.filter((m) => m.beforeTheParse === true).map((m) => m.code).join(', ')}], which run before the parse as on the runtime's side: behind the reader alone, naming the miss the region rule refuses`,
      ),
      'the census: 14 of the 23 cases that fail A00 are documents the reader accepts and spine-core refuses at load. The region rule is ' +
        'what makes the model side refuse them where the parse does, rather than when the core poses',
    );
  }

  // --- VF07: the instrument, on the gallery's rows -------------------------
  {
    const probes: string[] = [];
    const work = mkdtempSync(join(harnessTemp(), 'rigc-verdict-gate-'));
    const recipesFile = join(work, 'recipes.json');
    writeFileSync(recipesFile, recipesText(galleryRecipes(root, () => {})));
    const printed: string[] = [];
    const code = verdictMain(['--recipes', recipesFile, '--work', join(work, 'w')], (line) => printed.push(line), () => {});
    const last = printed[printed.length - 1] ?? '';
    const cells = printed.filter((l) => /^ {2}IDENTICAL {2}.+ A\d\d_/.test(l)).length;
    if (code !== 0 || !last.startsWith('IDENTICAL')) probes.push(`exit ${code}, last line ${JSON.stringify(last)}`);
    if (printed.some((l) => l.startsWith('  DIFFERING') || l.startsWith('  REFUSED'))) probes.push(printed.filter((l) => l.startsWith('  DIFFERING') || l.startsWith('  REFUSED')).join('; '));
    // Both other readings, off rows forged from a real one rather than a second run.
    const rows: VerdictRow[] = [{ name: 'vf07', refused: null, cells: [{ code: codes[0], profile: 'spine', spine: ['  PASS  x'], model: ['  PASS  x'], identical: true }], walk: { spine: '[]', model: '[]', identical: true } }];
    const differing = verdictLines([{ ...rows[0], cells: [{ ...rows[0].cells[0], model: ['  FAIL  x: y'], identical: false }] }]);
    if (differing.ok || differing.empty || !differing.lines.some((l) => l.startsWith('  DIFFERING') && l.includes(codes[0]))) probes.push(`a differing cell read ${JSON.stringify(differing.lines)}`);
    const nothing = verdictLines([{ name: 'vf07', refused: 'planted', cells: [], walk: null }]);
    if (!nothing.empty || nothing.ok) probes.push(`a run that compared nothing read ok=${nothing.ok}, empty=${nothing.empty}`);
    rmSync(work, { recursive: true, force: true });
    const held = probes.length === 0;
    say(
      'VF07_THE_INSTRUMENT_READS_EVERY_GALLERY_ROW_IDENTICAL_AND_NAMES_A_DIFFERENCE',
      held,
      probeDetail(held, probes, `\`tools/verdict_gate.ts\` over the gallery's recipes: ${cells} line set(s) identical — ${last}; a differing cell is DIFFERING and exit 1, a run that compared nothing exit 2`),
      'the card\'s first population is every corpus row, and the private rigs are run by naming their recipes; the gallery rows are the ones ' +
        'a fresh clone and CI can build, so they are the rows a control can hold',
    );
  }

  // --- VF08: the roster scans read the moved bodies where their checks call them ---
  {
    const probes: string[] = [];
    const file = readFileSync(join(root, 'src', 'validate', 'checks.ts'), 'utf8');
    const view = validateSourceWithBodies(root);
    const inView = subjectQuantifiedAssertions(view);
    const inFile = subjectQuantifiedAssertions(file);
    const behindView = assertionsBehindTheRoundTrip(view);
    const behindFile = assertionsBehindTheRoundTrip(file);
    const recovered = codes.filter((code) => (inView.includes(code) && !inFile.includes(code)) || (behindView.includes(code) && !behindFile.includes(code)));
    for (const code of ['A17_ATLAS_PAGE_FILES_EXIST', 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG', 'A19_OVERLAY_PNGS_HAVE_ALPHA']) {
      if (!behindView.includes(code)) probes.push(`${code}, whose body opens on \`if (!atlas)\`, is not behind the round trip in the view`);
    }
    for (const code of ['A03_REGION_WIDTH_HEIGHT_FINITE', 'A17_ATLAS_PAGE_FILES_EXIST', 'A45_SEPARABLE_COLOR_TIMELINES_OWN_THEIR_CHANNELS_AND_POSE_AS_WRITTEN', 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG', 'A08_REGION_NAMES_MATCH_ATTACHMENTS', 'A13_MESH_BUDGET', 'A22_MESH_UVS_IN_UNIT_RANGE', 'A38_SKIN_MEMBERS_ARE_SKIN_REQUIRED']) {
      if (!inView.includes(code)) probes.push(`${code} iterates over its subject and is not in the view's quantified roster`);
    }
    const plantRoot = mkdtempSync(join(harnessTemp(), 'rigc-vf08-'));
    mkdirSync(join(plantRoot, 'src', 'assertions', 'bodies'), { recursive: true });
    mkdirSync(join(plantRoot, 'src', 'validate'));
    writeFileSync(join(plantRoot, 'src', 'validate', 'checks.ts'), "  check('A03_REGION_WIDTH_HEIGHT_FINITE', () => vfNoSuchBody(verdicts, facts));\n");
    let refusal = '';
    try {
      validateSourceWithBodies(plantRoot);
    } catch (err) {
      refusal = (err as Error).message;
    }
    rmSync(plantRoot, { recursive: true, force: true });
    if (!refusal.includes('vfNoSuchBody')) probes.push(`a check delegating to a body no file exports read ${refusal === '' ? 'as a body with nothing in it' : JSON.stringify(refusal)}`);
    const held = probes.length === 0;
    say(
      'VF08_THE_ROSTER_SCANS_READ_EACH_MOVED_BODY_WHERE_ITS_CHECK_CALLS_IT',
      held,
      probeDetail(
        held,
        probes,
        `read off src/validate/checks.ts alone the scans lose [${recovered.join(', ')}]; with each body put back where its check calls it, ` +
          `${behindView.length} rule(s) sit behind the round trip and ${inView.length} quantify over a subject, as before the move; a check calling a body no file exports is refused by name`,
      ),
      'S09 and S48 derive their rosters from validate()\'s text, and a body that moved out of the file is still a body of validate(): read ' +
        'without the bodies, both printed different figures and S50 went red on the first cut',
    );
  }

  // --- VF10: cut 4c-2's facts, fact by fact, and each derivation against the runtime ---
  {
    const probes: string[] = [];
    const c = SUPPLIERS;
    // The families are compared on the one walk and held by its one floor (VF09, issue #1054); this cut's faults are named here.
    probes.push(...walkFaults(c, '4c-2'));
    // Every derivation equal to the runtime on every value it produced — except the one row that is a known disagreement no body reads.
    const disagreement = (row: DerivationTally): boolean => row.derivation.startsWith('a bone-less slider');
    for (const row of c.derivations.values()) if (!disagreement(row) && row.equal !== row.values) probes.push(`${row.derivation}: ${row.equal} of ${row.values} equal the runtime's`);
    // The plants: the spelling sees one value off in each family, and the tally sees a derivation skipped.
    const modelText = threadedModel(overlay.result, overlay.result.atlasText) ?? '';
    const runtime = runtimeRigFacts(overlay.result.skeletonText, overlay.result.atlasText);
    const model = modelRigFacts(modelText);
    if (runtime === null || model === null) probes.push('the overlay probe\'s own pair did not read on both sides');
    else {
      const clean = rigFactsSpelling(model.facts);
      const base = rigFactsSpelling(runtime);
      if (RIG_FACT_FAMILIES.some((family) => clean[family] !== base[family])) probes.push('the overlay probe\'s own facts differ unplanted');
      const ulp = (v: number): number => v + Math.abs(v) * 2 ** -23;
      const f = model.facts;
      const plants: Array<[RigFactFamily, string, RigFacts]> = [
        ['meshes', 'a weight one float32 step up', { ...f, meshes: { ...f.meshes, meshes: f.meshes.meshes.map((m, i) => (i === 0 && m.weights !== null ? { ...m, weights: m.weights.map((v, j) => (j === 0 ? v.map((b, k) => (k === 0 ? { ...b, weight: ulp(b.weight) } : b)) : v)) } : m)) } }],
        ['polygons', 'a slot the skeleton does not have', { ...f, polygons: { ...f.polygons, slots: [...f.polygons.slots, 'vf09'] } }],
        ['links', 'a link the file does not declare', { ...f, links: { links: [{ skin: 'default', slot: 'vf09', placeholder: 'vf09', source: 'vf09', encoding: [] }] } }],
        ['constraints', 'a runtime class misspelled', { ...f, constraints: { ...f.constraints, constraints: f.constraints.constraints.map((one) => ({ ...one, runtimeClass: `${one.runtimeClass}Data` })) } }],
        ['timelines', 'a timeline the animations do not key', { ...f, constraints: { ...f.constraints, timelines: [...f.constraints.timelines, { animation: 'vf09', kind: 'ik', word: 'ik', constraint: 0, reach: [0], frames: [], channelValues: () => [] }] } }],
      ];
      for (const [family, label, planted] of plants) {
        const spelled = rigFactsSpelling(planted);
        const moved = RIG_FACT_FAMILIES.filter((one) => spelled[one] !== base[one]);
        if (moved.length !== 1 || moved[0] !== family) probes.push(`${label}: the spelling moved [${moved.join(', ')}], not ${family} alone`);
      }
      // A derivation skipped: the weights as the document states them, with no `Math.fround`.
      const meshEntries = fileOrderedEntries(model.read).filter((e) => e.record.geometry?.kind === 'mesh' || e.record.geometry?.kind === 'linkedmesh');
      const unrounded: RigFacts = { ...f, meshes: { ...f.meshes, meshes: f.meshes.meshes.map((m, i) => {
        const g = meshEntries[i]?.record.geometry;
        return m.weights === null || g?.kind !== 'mesh' || !g.vertices.weighted ? m : { ...m, weights: g.vertices.bindings.map((v, j) => v.map((b, k) => ({ ...(m.weights?.[j]?.[k] ?? { bone: 0, weight: 0 }), weight: b.weight }))) };
      }) } };
      const weightRow = rigFactsDerivations(model.read, runtime, unrounded).find((row) => row.derivation.startsWith('a binding\'s weight'));
      if (weightRow === undefined || weightRow.equal === weightRow.values) probes.push(`the weights read as the document states them, unrounded, still tallied ${weightRow?.equal} of ${weightRow?.values} equal`);
    }
    const rows = [...c.derivations.values()].map((row) => `${row.derivation} — ${row.equal} of ${row.values} equal${row.statedAlone === null ? '' : `, the stated number alone ${row.statedAlone}`}`);
    const held = probes.length === 0;
    say(
      'VF10_CUT_4C2S_FACTS_ARE_THE_SAME_ON_BOTH_SIDES_FACT_BY_FACT_AND_EACH_DERIVATION_IS_THE_RUNTIMES',
      held,
      probeDetail(
        held,
        probes,
        `${c.familyWalk.builds} distinct build(s) over ${c.familyWalk.calls} own call(s) on the one walk, ${c.identicalByCut.get('4c-2') ?? 0} identical in all of [${RIG_FACT_FAMILIES.join(', ')}]; ` +
          `per derivation: ${rows.join('; ')}; a value one step off in each family moves that family's spelling alone, and the weights left unrounded are tallied unequal`,
        (count) => `${count} difference(s) between the suppliers' facts:`,
      ),
      'issue #1025, cut 4c-2: a line hides most of what a supplier could get wrong — a weight one float32 step off still sums to 1 at four ' +
        'decimals — so the facts the bodies read are compared whole, and each derivation the model side makes is counted against the ' +
        'runtime\'s value and against what the document\'s own number would have given',
    );
  }

  // --- VF11: issue #1034 — the file's orders on names an object lists first, read off /3 and derived on /2, and each restated order red ---
  {
    const probes: string[] = [];
    const table: string[] = [];
    const plants: string[] = [];
    let animationsApart = 0;
    let slotKeysApart = 0;
    let skinsOwnApart = 0;
    const list = (names: readonly string[]): string => `[${names.join(', ')}]`;
    const comparatorOrder: AnimationFileOrder = (doc) => editorNamesInOrder(doc.animations.map((a) => a.name), 'animations');
    const comparatorSlotKeys: SlotKeyWalk = (skins) =>
      editorSkinOrder(skins).map((skin) => ({ skin, slots: editorNamesInOrder(typeof skin.attachments === 'object' && skin.attachments !== null ? Object.keys(skin.attachments) : [], 'animations') }));
    if (integerNamed === null) probes.push('gallery/nod or gallery/walk is not in the tree, so the probe was not built');
    else {
      probes.push(...integerNamed.refused.map((why) => `a probe build was refused: ${why}`));
      if (integerNamed.builds.length !== 3) probes.push(`${integerNamed.builds.length} of the probe's 3 builds were built`);
      for (const b of integerNamed.builds) {
        const { skeletonText, atlasText } = b.result;
        const raw = JSON.parse(skeletonText) as { animations?: Record<string, unknown>; skins?: Array<{ name: string; attachments?: Record<string, unknown> }> };
        const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlasText))).readSkeletonData(skeletonText);
        // The file's orders as spine-core reads them, which is the order the facts' runtime side walks.
        const file = {
          animations: data.animations.map((a) => a.name),
          skins: data.skins.map((k) => k.name),
          slotKeys: (raw.skins ?? []).map((k) => Object.keys(k.attachments ?? {})),
        };
        if (Object.keys(raw.animations ?? {}).join('\u0000') !== file.animations.join('\u0000')) probes.push(`${b.name}: skeleton.json keys the animations ${list(Object.keys(raw.animations ?? {}))} and spine-core reads ${list(file.animations)}`);
        const own = readModel(b.v3);
        const comparator = editorNamesInOrder(own.animations.map((a) => a.name), 'animations');
        if (comparator.join('\u0000') !== file.animations.join('\u0000')) animationsApart++;
        if (raw.skins?.some((k, i) => editorNamesInOrder(Object.keys(k.attachments ?? {}), 'animations').join('\u0000') !== file.slotKeys[i].join('\u0000'))) slotKeysApart++;
        if (own.skins.map((k) => k.name).join('\u0000') !== file.skins.join('\u0000')) skinsOwnApart++;
        table.push(
          `${b.name} (${b.carries}): animations file ${list(file.animations)}, comparator ${list(comparator)}, document ${list(own.animations.map((a) => a.name))}; ` +
            `skins file ${list(file.skins)}, document ${list(own.skins.map((k) => k.name))}; first skin's slot keys file ${list(file.slotKeys[0] ?? [])}`,
        );
        for (const [spec, text] of [['/3', b.v3], ['/2', b.v2]] as const) {
          const read = { doc: readModel(text), json: JSON.parse(text) as Record<string, unknown> };
          if ((read.doc.stated === null) !== (spec === '/2')) probes.push(`${b.name} ${spec}: the document read with stated ${read.doc.stated === null ? 'null' : 'present'}`);
          const animations = fileAnimationOrder(read.doc);
          const skins = fileSkinOrder(read.doc);
          if (animations.join('\u0000') !== file.animations.join('\u0000')) probes.push(`${b.name} ${spec}: fileAnimationOrder reads ${list(animations)}, the file ${list(file.animations)}`);
          if (skins.map((k) => k.name).join('\u0000') !== file.skins.join('\u0000')) probes.push(`${b.name} ${spec}: fileSkinOrder reads ${list(skins.map((k) => k.name))}, the file ${list(file.skins)}`);
          skins.forEach((k, i) => {
            if (k.slots.join('\u0000') !== (file.slotKeys[i] ?? []).join('\u0000')) probes.push(`${b.name} ${spec}: skin "${k.name}" reads its slot keys ${list(k.slots)}, the file ${list(file.slotKeys[i] ?? [])}`);
          });
          // The suppliers over this document, fact by fact, against spine-core — /2 included, which no call of the run hands them.
          // Cuts 4c-1's and 4c-2's families on the one walk (issue #1054), read whole.
          for (const t of compareFactFamilies(skeletonText, atlasText, text, {}, {}, ['4c-1', '4c-2']) ?? []) {
            const r = wholeFamilyReading(t);
            if (!r.identical) probes.push(`${b.name} ${spec}: the facts "${t.family}" (cut ${t.cut}) differ — spine-core ${r.spine.slice(0, 160)}; model ${r.model.slice(0, 160)}`);
          }
          const runtime = runtimeFacts(skeletonText, atlasText);
          if (runtime === null) probes.push(`${b.name}: spine-core refused the pair`);
          else if (walkSpelling(modelSkinEntries(read)) !== walkSpelling(runtime.skinEntries)) probes.push(`${b.name} ${spec}: the skins walk in another order than spine-core's`);
        }
        // The stated order is the one source on /3: the same document with its editorOrder reversed — still a permutation, so read —
        // moves the facts the readers walk in that order, where a reader deriving the order beside the document would move nothing.
        // The two halves are planted apart, so a reader deriving one of them beside the document cannot hide behind the other.
        {
          type Stated = { editorOrder: { skins: Array<{ name: string; slots: string[] }>; animations: string[] } };
          const movedBy = (edit: (doc: Stated) => void): string[] => {
            const planted = JSON.parse(b.v3) as Stated;
            edit(planted);
            const text = `${JSON.stringify(planted, null, 2)}\n`;
            return [
              ...(compareFactFamilies(skeletonText, atlasText, text, {}, {}, ['4c-1', '4c-2']) ?? []).filter((t) => !wholeFamilyReading(t).identical).map((t) => t.family),
            ];
          };
          const hasTimelines = (runtimeRigFacts(skeletonText, atlasText)?.constraints.timelines.length ?? 0) > 0;
          if (hasTimelines) {
            const moved = movedBy((doc) => void doc.editorOrder.animations.reverse());
            if (!moved.includes('timelines')) probes.push(`${b.name}: its /3 document with the stated animation order reversed moved [${moved.join(', ')}], not the constraint timelines, so no reader was seen reading the stated animation order`);
            else plants.push(`${b.name}: the stated animation order reversed moves [${moved.join(', ')}]`);
          }
          const moved = movedBy((doc) => {
            doc.editorOrder.skins.reverse();
            for (const skin of doc.editorOrder.skins) skin.slots.reverse();
          });
          if (moved.length === 0) probes.push(`${b.name}: its /3 document with the stated skin and slot-key order reversed moved no fact, so no reader was seen reading the stated skin order`);
          else plants.push(`${b.name}: the stated skin and slot-key order reversed moves [${moved.join(', ')}]`);
        }
        // Plants: a reader restating an order, on this build's /3 document — each must read another order than spine-core's.
        const read3 = { doc: own, json: JSON.parse(b.v3) as Record<string, unknown> };
        const runtimeRig = runtimeRigFacts(skeletonText, atlasText);
        const modelRig = modelConstraintFacts(read3);
        if (runtimeRig !== null && runtimeRig.constraints.timelines.length > 0) {
          const spelled = (constraints: ConstraintFacts): string => rigFactsSpelling({ ...runtimeRig, constraints }).timelines;
          const base = spelled(runtimeRig.constraints);
          const red = (label: string, constraints: ConstraintFacts): void => {
            if (spelled(constraints) === base) probes.push(`${b.name}: ${label} spelled the timelines as spine-core does, so the probe cannot see it`);
            else plants.push(`${b.name}: ${label}`);
          };
          red('the constraint timelines walked in the comparator\'s order on /3', modelConstraintFacts(read3, comparatorOrder));
          red('the constraint timelines walked in the comparator\'s order on /2 (the derivation before #1034)', modelConstraintFacts({ doc: readModel(b.v2), json: JSON.parse(b.v2) as Record<string, unknown> }, comparatorOrder));
          // Each animation's ik group in the document's order rather than keyed: the file lists an integer-like constraint name first.
          const ikOf = (animation: string): string[] => own.animations.find((a) => a.name === animation)?.constraints.ik.map((t) => t.name) ?? [];
          const timelines = [...modelRig.timelines];
          for (const animation of new Set(timelines.map((t) => t.animation))) {
            const at = timelines.flatMap((t, i) => (t.animation === animation && t.kind === 'ik' ? [i] : []));
            const docOrder = ikOf(animation);
            const sorted = at.map((i) => timelines[i]).sort((x, y) => docOrder.indexOf(modelRig.constraints[x.constraint]?.name ?? '') - docOrder.indexOf(modelRig.constraints[y.constraint]?.name ?? ''));
            at.forEach((i, k) => (timelines[i] = sorted[k]));
          }
          red('each animation\'s ik group in the document\'s order rather than the order the file keys it', { ...modelRig, timelines });
        }
        if ((raw.skins ?? []).some((k, i) => editorNamesInOrder(Object.keys(k.attachments ?? {}), 'animations').join('\u0000') !== (file.slotKeys[i] ?? []).join('\u0000'))) {
          const unplanted = JSON.stringify(modelRegionJoinsWith(read3));
          if (JSON.stringify(modelRegionJoinsWith(read3, comparatorSlotKeys)) === unplanted) probes.push(`${b.name}: the region joins with each skin's slot keys in the comparator's order joined as the file's do`);
          else plants.push(`${b.name}: the region joins with each skin's slot keys in the comparator's order`);
        }
        if (file.skins.length > 1 && runtimeFacts(skeletonText, atlasText) !== null) {
          const runtimeWalk = walkSpelling((runtimeFacts(skeletonText, atlasText) as NonNullable<ReturnType<typeof runtimeFacts>>).skinEntries);
          if (walkSpelling(modelSkinEntries(read3, (skins) => [...skins])) === runtimeWalk) probes.push(`${b.name}: the skins walked in the document's own order walked as spine-core does`);
          else plants.push(`${b.name}: the skins walked in the document's own order`);
          if (walkSpelling(modelSkinEntries(read3, editorSkinOrder)) !== runtimeWalk) probes.push(`${b.name}: the skins walked by the comparator alone (editorSkinOrder) walked in another order than spine-core's — the measurement said an array keeps the comparator's order`);
        }
      }
      probes.push(
        ...floorProbes(
          [
            [animationsApart, 1, `${animationsApart} build(s) whose file lists the animations out of the comparator's order`],
            [slotKeysApart, 1, `${slotKeysApart} build(s) keying a skin's slots out of the comparator's order`],
            [skinsOwnApart, 1, `${skinsOwnApart} build(s) whose file lists the skins out of the document's own order`],
            [plants.length, 9, `${plants.length} plant(s) red`],
          ],
          'so the probe cannot tell the file\'s order from the one a reader would restate',
        ),
      );
      for (const d of integerNamed.dirs) rmSync(d, { recursive: true, force: true });
    }
    const held = probes.length === 0;
    say(
      'VF11_THE_FILES_ORDER_OF_NAMES_AN_OBJECT_LISTS_FIRST_IS_READ_OFF_A_V3_DOCUMENT_AND_DERIVED_FOR_A_V2_ONE_AND_A_RESTATED_ORDER_IS_RED',
      held,
      probeDetail(
        held,
        probes,
        `issue #1034's ${integerNamed?.builds.length ?? 0} probe build(s) — ${table.join('; ')} — each read on /3 (the stated order) and on /2 (derived) with the animations, skins and slot keys in spine-core's order and every fact family and rig fact equal to spine-core's; ` +
          `${plants.length} plant(s) of a reader restating an order each read another: ${plants.join('; ')}; the skins, an array, walk alike by the comparator alone`,
      ),
      'issue #1034: a JSON object lists an integer-like key first whatever order it was filled in, so the file keys animations "5, 10, -a, 01, 2b" where the editor\'s comparator says "-a, 01, 2b, 5, 10" — ' +
        'a reader of a /2 document that called the comparator, and a supplier that called it even on /3, walked another order than the file\'s, and no corpus row has such a name',
    );
  }

  // --- VF19, VF20: issue #1039 — an animation's bones and the events, on names an object lists first ------
  // The walk probe keys five bones whose names a JSON object lists out of the document's order, and declares five events in a
  // rig spec text whose order is neither the comparator's nor an object's. VF19 holds the bones, VF20 the events; both read the
  // probe's /3 and /2 documents, which no call of the run hands the model side.
  {
    const probes: string[] = [];
    const rows: string[] = [];
    const plants: string[] = [];
    let apart = 0;
    const list = (names: readonly string[]): string => `[${names.join(', ')}]`;
    type DocAnimation = { name?: unknown; bones?: Array<{ name?: unknown; timelines?: Array<{ name?: unknown; keys?: unknown[] }> }> };
    const docAnimations = (json: Record<string, unknown>): DocAnimation[] => (Array.isArray(json.animations) ? (json.animations as DocAnimation[]) : []);
    // The two readers the measurement rejected, as plants: each walks an animation's bones in the document's list order.
    const documentOrderBones: Partial<ModelSupply> = {
      animatedBones: (read) => ({
        bonesKeyedBy: (name) => {
          const a = docAnimations(read.json).find((x) => x.name === name);
          if (a === undefined) return undefined;
          const bones = a.bones ?? [];
          return bones.length === 0 ? null : bones.map((b) => String(b.name));
        },
      }),
    };
    const documentOrderTimelines: Partial<ModelSupply> = {
      boneTimelines: (read) => {
        const byBone = new Map(modelBoneTimelines(read).boneTimelines.map((t) => [`${t.animation}\u0000${t.bone}`, t]));
        const out: Array<{ animation: string; bone: string; timelines: unknown }> = [];
        for (const t of modelBoneTimelines(read).boneTimelines) {
          if (out.some((o) => o.animation === t.animation)) continue;
          for (const b of docAnimations(read.json).find((x) => x.name === t.animation)?.bones ?? []) {
            const held = byBone.get(`${t.animation}\u0000${String(b.name)}`);
            if (held !== undefined) out.push(held);
          }
        }
        return { boneTimelines: out };
      },
    };
    if (integerNamed === null) probes.push('gallery/nod or gallery/walk is not in the tree, so the probe was not built');
    else {
      for (const b of integerNamed.builds) {
        const { skeletonText, atlasText } = b.result;
        const raw = JSON.parse(skeletonText) as { animations?: Record<string, { bones?: Record<string, unknown> }> };
        const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlasText))).readSkeletonData(skeletonText);
        let buildApart = 0;
        for (const anim of data.animations) {
          // The order spine-core builds the animation's bone timelines in: each loaded timeline that names a bone, its bone once.
          const loaded: string[] = [];
          for (const t of anim.timelines) {
            const index = (t as unknown as { boneIndex?: unknown }).boneIndex;
            if (typeof index === 'number' && !loaded.includes(data.bones[index].name)) loaded.push(data.bones[index].name);
          }
          const file = Object.keys(raw.animations?.[anim.name]?.bones ?? {});
          if (file.join('\u0000') !== loaded.join('\u0000')) probes.push(`${b.name} "${anim.name}": skeleton.json keys the bones ${list(file)} and spine-core builds their timelines ${list(loaded)}`);
          const documentOrder = (docAnimations(JSON.parse(b.v3) as Record<string, unknown>).find((x) => x.name === anim.name)?.bones ?? []).map((x) => String(x.name));
          if (documentOrder.join('\u0000') !== file.join('\u0000')) {
            buildApart++;
            if (buildApart === 1) rows.push(`${b.name} "${anim.name}": document ${list(documentOrder)}, file and spine-core ${list(file)}`);
          }
        }
        apart += buildApart;
        for (const [spec, text] of [['/3', b.v3], ['/2', b.v2]] as const) {
          for (const t of compareFactFamilies(skeletonText, atlasText, text, {}, {}, ['4c-1']) ?? []) {
            if ((t.family === 'animated bones' || t.family === 'bone timelines') && !wholeFamilyReading(t).identical) probes.push(`${b.name} ${spec}: the facts "${t.family}" differ from spine-core's`);
          }
          if (buildApart === 0) continue;
          for (const [label, supply, family] of [
            ['the bones an animation keys in the document\'s order (the reader before #1039)', documentOrderBones, 'animated bones'],
            ['the bone timelines in the document\'s order', documentOrderTimelines, 'bone timelines'],
          ] as const) {
            const red = (compareFactFamilies(skeletonText, atlasText, text, {}, supply, ['4c-1']) ?? []).filter((t) => !wholeFamilyReading(t).identical).map((t) => t.family);
            if (red.length !== 1 || red[0] !== family) probes.push(`${b.name} ${spec}: ${label} moved [${red.join(', ')}], not "${family}" alone`);
            else plants.push(`${b.name} ${spec}: ${label}`);
          }
        }
      }
      probes.push(
        ...floorProbes(
          [
            [apart, 1, `${apart} animation(s) whose document lists the bones out of the file's order`],
            [plants.length, 4, `${plants.length} plant(s) red`],
          ],
          'so the probe cannot tell the file\'s bone order from the document\'s',
        ),
      );
    }
    const held = probes.length === 0;
    say(
      'VF19_AN_ANIMATIONS_BONES_ARE_READ_IN_THE_ORDER_THE_FILE_KEYS_THEM_AND_THE_DOCUMENTS_ORDER_IS_RED',
      held,
      probeDetail(
        held,
        probes,
        `${apart} animation(s) of issue #1034's probe keying bones out of the file's order — ${rows.join('; ')} — and on each build's /3 and /2 document the bones an animation keys and its bone timelines equal to spine-core's; ` +
          `${plants.length} plant(s) of a reader walking the document's order each read another: ${plants.join('; ')}`,
      ),
      'issue #1039: an animation\'s `bones` group is an object keyed by bone name, so the file lists an integer-like bone first whatever order the emitter filled it in — ' +
        'the supplier of the bones an animation keys (A15\'s) returned the document\'s list, and the bone timelines\' supplier read the file\'s order only because it rebuilt the object',
    );
  }
  {
    const probes: string[] = [];
    const rows: string[] = [];
    const plants: string[] = [];
    let written = 0;
    let withAudio = 0;
    const list = (names: readonly string[]): string => `[${names.join(', ')}]`;
    // The plant: each animation's event keys in reverse, which the file holds as an array in the document's order.
    const reversedKeys: Partial<ModelSupply> = {
      eventKeys: (read) => {
        const f = modelEventKeys(read);
        const animations = [...new Set(f.keys.map((k) => k.animation))];
        return { ...f, keys: animations.flatMap((a) => f.keys.filter((k) => k.animation === a).reverse()) };
      },
    };
    if (integerNamed === null) probes.push('gallery/nod or gallery/walk is not in the tree, so the probe was not built');
    else {
      for (const b of integerNamed.builds) {
        const { skeletonText, atlasText } = b.result;
        const raw = JSON.parse(skeletonText) as { events?: Record<string, unknown>; animations?: Record<string, { events?: Array<{ name?: unknown }> }> };
        if (raw.events === undefined) continue;
        const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlasText))).readSkeletonData(skeletonText);
        const spelled = /"events": \{(.*)\}\n\}\n$/.exec(b.rigText)?.[1] ?? '';
        const inSpec = [...spelled.matchAll(/"([^"]+)": \{/g)].map((m) => m[1]);
        const file = Object.keys(raw.events);
        const loaded = data.events.map((e) => e.name);
        const document = ((JSON.parse(b.v3) as { events?: Array<{ name?: unknown }> }).events ?? []).map((e) => String(e.name));
        if (inSpec.join('\u0000') !== file.join('\u0000')) written++;
        if (keyedOrder(inSpec).join('\u0000') !== file.join('\u0000')) probes.push(`${b.name}: the rig spec's text spells the events ${list(inSpec)}, which an object keys ${list(keyedOrder(inSpec))}, and the file keys ${list(file)}`);
        for (const [what, order] of [['spine-core', loaded], ['the document', document]] as const) {
          if (order.join('\u0000') !== file.join('\u0000')) probes.push(`${b.name}: ${what} lists the events ${list(order)}, the file ${list(file)}`);
        }
        for (const [animation, anim] of Object.entries(raw.animations ?? {})) {
          const fileKeys = (anim.events ?? []).map((k) => String(k.name));
          const docKeys = ((JSON.parse(b.v3) as { animations?: Array<{ name?: unknown; events?: Array<{ name?: unknown }> }> }).animations ?? []).find((a) => a.name === animation)?.events?.map((k) => String(k.name)) ?? [];
          if (fileKeys.join('\u0000') !== docKeys.join('\u0000')) probes.push(`${b.name} "${animation}": the file fires ${list(fileKeys)}, the document ${list(docKeys)}`);
        }
        rows.push(`${b.name}: the rig spec's text ${list(inSpec)}, the file, spine-core and the document ${list(file)}`);
        for (const [spec, text] of [['/3', b.v3], ['/2', b.v2]] as const) {
          const read = { doc: readModel(text), json: JSON.parse(text) as Record<string, unknown> };
          withAudio += modelEventKeys(read).keys.filter((k) => k.audio).length;
          for (const t of compareFactFamilies(skeletonText, atlasText, text, {}, {}, ['4c-1']) ?? []) {
            if (t.family === 'event keys' && !wholeFamilyReading(t).identical) probes.push(`${b.name} ${spec}: the event keys differ from spine-core's`);
          }
          const red = (compareFactFamilies(skeletonText, atlasText, text, {}, reversedKeys, ['4c-1']) ?? []).filter((t) => !wholeFamilyReading(t).identical).map((t) => t.family);
          if (red.length !== 1 || red[0] !== 'event keys') probes.push(`${b.name} ${spec}: each animation's event keys in reverse moved [${red.join(', ')}], not "event keys" alone`);
          else plants.push(`${b.name} ${spec}`);
        }
      }
      probes.push(
        ...floorProbes(
          [
            [rows.length, 1, `${rows.length} build(s) declaring events`],
            [written, 1, `${written} build(s) whose rig spec spells the events out of the file's order`],
            [withAudio, 1, `${withAudio} event key(s) firing an event that declares audio`],
            [plants.length, 2, `${plants.length} plant(s) red`],
          ],
          'so the probe cannot tell the file\'s event order from another',
        ),
      );
    }
    const held = probes.length === 0;
    say(
      'VF20_THE_EVENTS_ARE_DECLARED_IN_THE_ORDER_THE_FILE_KEYS_THEM_AND_THEIR_KEYS_IN_THE_ORDER_IT_FIRES_THEM',
      held,
      probeDetail(
        held,
        probes,
        `${rows.join('; ')} — the rig spec's own reading (an object) puts the declarations in the file's order before the compiler sees them, so no reader holds another; ` +
          `every animation's event keys an array in the document's order, the event keys equal to spine-core's on /3 and /2 with ${withAudio} key(s) firing an event with audio; ` +
          `each animation's keys in reverse red on ${plants.length}: ${plants.join('; ')}`,
      ),
      'issue #1039: the card counted event keys among the groups the file keys by name — the declarations are an object, but the rig spec that states them is one too, ' +
        'so its parse already lists an integer-like event first; an animation\'s event keys are an array, fired in the order the document lists them',
    );
  }

  // --- VF12: cut 4c-3's posed facts, question by question, at tolerance 0 ---
  {
    const probes: string[] = [];
    // This suite's own builds, one per family's subject, each gated so the supplier check asks its questions under `--only`
    // too: the overlay probe (durations, a numbered series), a tint probe (a dark slot and an rgba2 key off the key grid)
    // and the turn probe past its fold angle (a deform survey with refusals in it).
    const tintDirs = writeProbeRig({
      slots: [
        { name: 'block', bone: 'block', attachment: 'block', dark: '204060' },
        { name: 'marker', bone: 'block', attachment: 'marker' },
      ],
    });
    const tintMotionPath = join(tintDirs.dir, 'probe.motion.json');
    writeFileSync(
      tintMotionPath,
      `${JSON.stringify({ ...STATIC_MOTION, animations: { flash: { duration: 0.7, loop: false, tracks: [{ slot: 'block', property: 'rgba2', keys: [{ t: 0.1, v: [1, 1, 1, 1, 0, 0, 0] }, { t: 0.7, v: [1, 0.8, 0.6, 1, 1, 0.4, 0.2] }] }] } } }, null, 2)}\n`,
    );
    const tintOpts: Options = { rigPath: tintDirs.rigPath, motionPath: tintMotionPath, outDir: tintDirs.outDir, imagesDir: tintDirs.dir };
    const tint = compile(tintOpts);
    const turn = buildTurnRig(turnRow(40));
    const builds = [
      { label: 'the overlay probe', result: overlay.result, outDir: overlay.opts.outDir },
      { label: 'the tint probe', result: tint, outDir: tintOpts.outDir },
      { label: 'the turn probe at 40°', result: turn.result, outDir: turn.opts.outDir },
    ];
    for (const b of builds) {
      validate({ skeletonText: b.result.skeletonText, atlasText: b.result.atlasText, atlasDir: b.outDir, declaredDurations: b.result.declaredDurations, rig: b.result.rig, modelText: threadedModel(b.result, b.result.atlasText), profile: 'rig-play' });
    }
    const c = SUPPLIERS;
    probes.push(...walkFaults(c, '4c-3'));
    // Issue #1034's probe — names a JSON object lists first (`integerNamedBuilds`) — asked the same questions on each build's /3
    // document (the stated order) and its /2 one (the derived order), which no call of the run hands the model side.
    const probeRows: string[] = [];
    if (integerNamed === null) probes.push('gallery/nod or gallery/walk is not in the tree, so issue #1034\'s probe was not asked');
    else {
      for (const b of integerNamed.builds) {
        for (const [spec, text] of [['/3', b.v3], ['/2', b.v2]] as const) {
          const asked = comparePosedFacts(b.result.skeletonText, b.result.atlasText, text, b.result.rig, b.result.declaredDurations);
          if (asked === null) {
            probes.push(`${b.name} ${spec}: a side refused the build`);
            continue;
          }
          for (const t of asked) {
            for (const d of t.differing) probes.push(`${b.name} ${spec}: the posed facts "${t.family}" differ at ${d.question.slice(0, 120)} — spine-core ${d.spine.slice(0, 160)}; model ${d.model.slice(0, 160)}`);
            for (const r of t.refused) probes.push(`${b.name} ${spec}: the core refused "${t.family}" ${r.question.slice(0, 80)}: ${r.why.slice(0, 160)}`);
          }
          probeRows.push(`${b.name} ${spec} ${asked.map((t) => `${t.family} ${t.equal}/${t.questions} over ${t.values}`).join(', ')}`);
        }
      }
      probes.push(...floorProbes([[probeRows.length, 6, `${probeRows.length} probe document(s) asked`]], "so the file's order on integer-like names was not put to these families"));
    }
    // Every family asked something is the one floor's (VF09, issue #1054), over every cut's families at once.
    // The plants: one value off in each family, on the build that reaches it, moves that family's tally alone.
    const ulp = (v: number): number => (v === 0 ? Number.MIN_VALUE : v + Math.abs(v) * 2 ** -52);
    const plants: Array<[PosedFactFamily, string, (typeof builds)[number], Partial<ModelSupply>]> = [
      ['deform survey', 'a survey one triangle more measured', builds[2], { deformSurvey: (read) => {
        const facts = MODEL_SUPPLY.deformSurvey(read);
        return { survey: (exempt) => ({ ...facts.survey(exempt), trianglesMeasured: facts.survey(exempt).trianglesMeasured + 1 }) };
      } }],
      ['animation durations', 'a timeline\'s duration one ulp later', builds[0], { animationDurations: (read) => ({
        animations: MODEL_SUPPLY.animationDurations(read).animations.map((a, i) => (i === 0 ? { ...a, timelineDurations: a.timelineDurations.map((d, k) => (k === 0 ? ulp(d) : d)) } : a)),
      }) }],
      ['two-colour tint', 'a posed light red one ulp up', builds[1], { twoColour: (read) => {
        const facts = MODEL_SUPPLY.twoColour(read);
        return { ...facts, posedTint: (animation, slot, time) => {
          const posed = facts.posedTint(animation, slot, time);
          return posed === undefined ? posed : { ...posed, light: { ...posed.light, r: ulp(posed.light.r) } };
        } };
      } }],
      ['sequences', 'a posed frame playing as another entry than the one it plays as', builds[0], { sequences: (read) => {
        const facts = MODEL_SUPPLY.sequences(read);
        return { ...facts, posedFrame: (animation, slot, time) => {
          const posed = facts.posedFrame(animation, slot, time);
          return posed === null ? posed : { ...posed, playsAs: `${posed.playsAs}\u0000vf12` };
        } };
      } }],
    ];
    const named: string[] = [];
    for (const [family, label, b, supply] of plants) {
      const planted = comparePosedFacts(b.result.skeletonText, b.result.atlasText, threadedModel(b.result, b.result.atlasText) ?? '', b.result.rig, b.result.declaredDurations, supply);
      const moved = (planted ?? []).filter((t) => t.differing.length > 0).map((t) => t.family);
      if (moved.length !== 1 || moved[0] !== family) probes.push(`${label} on ${b.label}: the comparison moved [${moved.join(', ')}], not "${family}" alone`);
      else named.push(`${label} → "${family}" (${(planted ?? []).find((t) => t.family === family)?.differing.length} question(s))`);
    }
    const tallies = POSED_FACT_FAMILIES.map((family) => {
      const t = c.families.get(family);
      return `${family} ${t?.equal ?? 0} of ${t?.questions ?? 0} question(s) alike over ${t?.values ?? 0} number(s), ${t?.refused.length ?? 0} refused by the core by name`;
    });
    const refusals = [...c.families.values()].filter((t) => t.cut === '4c-3').flatMap((t) => t.refused.map((r) => `${t.family} ${r.question.slice(0, 80)}: ${r.why.slice(0, 160)}`));
    const held = probes.length === 0;
    say(
      'VF12_CUT_4C3S_POSED_FACTS_ARE_THE_SAME_ON_BOTH_SIDES_AT_EVERY_QUESTION_THE_BODIES_ASK',
      held,
      probeDetail(
        held,
        probes,
        `${c.familyWalk.builds} distinct build(s) over ${c.familyWalk.calls} own call(s) on the one walk: ${tallies.join('; ')}; issue #1034's probe at /3 and /2, every answer alike: ${probeRows.join('; ')}` +
          `${refusals.length > 0 ? ` — the refusals: ${refusals.slice(0, 6).join(' | ')}` : ''}; one value off in each family moves that family alone: ${named.join('; ')}`,
        (count) => `${count} difference(s) between the suppliers' answers:`,
      ),
      'issue #1025, cut 4c-3: A43 and A46 pose at times no gate samples — a key\'s own stored time, half a delay into a frame — and A39 reads ' +
        'a survey whose every number a line folds into a count, so each body runs over spine-core\'s facts and every question it asks is put ' +
        'to the model side\'s supplier too, the answers compared exactly',
    );
  }

  // --- VF14: cut 4c-5's facts, question by question -------------------------
  {
    const probes: string[] = [];
    // This suite's own two builds, gated so the supplier check asks their questions under `--only` too.
    for (const b of cut4c5) {
      validate({ skeletonText: b.result.skeletonText, atlasText: b.result.atlasText, atlasDir: b.outDir, declaredDurations: b.result.declaredDurations, rig: b.result.rig, modelText: threadedModel(b.result, b.result.atlasText), profile: 'rig-play' });
    }
    const c = SUPPLIERS;
    probes.push(...walkFaults(c, '4c-5'));
    // A family whose posed half nothing asked about is held by nothing: the one floor's clause (VF09, issue #1054) — called, where its facts answer calls.
    // The plants: one answer off in each family, on the build that asks it, moves that family's tally alone.
    const plants: Array<[Cut4c5Family, string, (typeof cut4c5)[number], Partial<ModelSupply>]> = [
      ['slider composition', 'a timeline\'s additive behaviour answered as the other of accumulates and overwrites', cut4c5[0], { sliderComposition: (read) => {
        const facts = MODEL_SUPPLY.sliderComposition(read);
        return { ...facts, behaviour: (animation, at) => (facts.behaviour(animation, at) === 'accumulates' ? 'overwrites' : 'accumulates') };
      } }],
      ['constraint targets', 'a physics timeline naming no constraint reaching none', cut4c5[1], { constraintTargets: (read) => {
        const facts = MODEL_SUPPLY.constraintTargets(read);
        return { ...facts, reach: (timeline) => {
          const reach = facts.reach(timeline);
          return reach === null ? reach : { ...reach, reached: [] };
        } };
      } }],
    ];
    const named: string[] = [];
    for (const [family, label, b, supply] of plants) {
      const planted = compareCut4c5Facts(b.result.skeletonText, b.result.atlasText, threadedModel(b.result, b.result.atlasText) ?? '', supply);
      const moved = (planted ?? []).filter((t) => t.differing.length > 0).map((t) => t.family);
      if (moved.length !== 1 || moved[0] !== family) probes.push(`${label} on ${b.label}: the comparison moved [${moved.join(', ')}], not "${family}" alone`);
      else named.push(`${label} → "${family}" (${(planted ?? []).find((t) => t.family === family)?.differing.length} question(s))`);
    }
    const tallies = CUT_4C5_FAMILIES.map((family) => {
      const t = c.families.get(family);
      return `${family} ${t?.equal ?? 0} of ${t?.questions ?? 0} question(s) alike, ${t?.calls ?? 0} of them posed, over ${t?.values ?? 0} number(s), ${t?.refused.length ?? 0} refused by the core by name`;
    });
    const refusals = [...c.families.values()].filter((t) => t.cut === '4c-5').flatMap((t) => t.refused.map((r) => `${t.family} ${r.question.slice(0, 80)}: ${r.why.slice(0, 160)}`));
    const held = probes.length === 0;
    say(
      'VF14_CUT_4C5S_FACTS_ARE_THE_SAME_ON_BOTH_SIDES_AT_EVERY_QUESTION_THE_BODIES_ASK',
      held,
      probeDetail(
        held,
        probes,
        `${c.familyWalk.builds} distinct build(s) over ${c.familyWalk.calls} own call(s) on the one walk: ${tallies.join('; ')}` +
          `${refusals.length > 0 ? ` — the refusals: ${refusals.slice(0, 6).join(' | ')}` : ''}; one answer off in each family moves that family alone: ${named.join('; ')}`,
        (count) => `${count} difference(s) between the suppliers' answers:`,
      ),
      'issue #1025, cut 4c-5: what a timeline does when two sliders apply it additively, and whom a physics timeline naming no constraint ' +
        'reaches, are behaviour only the runtime had — A40 poses the first, A34 asks the second — so each body runs over spine-core\'s facts and ' +
        'every question it asks is put to the core\'s answer too, beside the sliders, the constraints and the groups compared whole',
    );
  }

  // --- VF13: cut 4c-5a's stepped poses, question by question, at tolerance 0 ---
  {
    const probes: string[] = [];
    const c = SUPPLIERS;
    probes.push(...walkFaults(c, '4c-5a'));
    const family: SteppedFactFamily = STEPPED_FACT_FAMILIES[0];
    const ask = (label: string, skeletonText: string, atlasText: string, modelText: string, supply: Partial<ModelSupply> = {}): PosedFactTally | null => {
      const asked = compareSteppedPoses(skeletonText, atlasText, modelText, supply);
      if (asked === null) {
        probes.push(`${label}: a side refused the build`);
        return null;
      }
      return asked.find((t) => t.family === family) ?? null;
    };
    const unplanted = (label: string, t: PosedFactTally | null): void => {
      if (t === null) return;
      for (const d of t.differing) probes.push(`${label}: the stepped poses differ at ${d.question.slice(0, 120)} — spine-core ${d.spine.slice(0, 160)}; model ${d.model.slice(0, 160)}`);
      for (const r of t.refused) probes.push(`${label}: the core refused ${r.question.slice(0, 80)}: ${r.why.slice(0, 160)}`);
    };
    // Issue #1034's probe — names a JSON object lists first — asked at each build's /3 document and its /2 one, as VF12 asks them.
    const probeRows: string[] = [];
    if (integerNamed === null) probes.push('gallery/nod or gallery/walk is not in the tree, so issue #1034\'s probe was not asked');
    else {
      for (const b of integerNamed.builds) {
        for (const [spec, text] of [['/3', b.v3], ['/2', b.v2]] as const) {
          const t = ask(`${b.name} ${spec}`, b.result.skeletonText, b.result.atlasText, text);
          unplanted(`${b.name} ${spec}`, t);
          if (t !== null) probeRows.push(`${b.name} ${spec} ${t.equal}/${t.questions} over ${t.values}`);
        }
      }
      probes.push(...floorProbes([[probeRows.length, 6, `${probeRows.length} probe document(s) asked`]], "so the file's order on integer-like names was not put to the walk"));
    }
    // A pose that is not finite, on both sides: the overlay probe with M96's scale chain planted into its Spine file and its
    // document alike (`SETUP_FROM_THE_BREAK`) — every vertex of the leaf's region past the largest double — whose walk wraps
    // (its `shut_once` is shorter than a second) and steps its physics constraint.
    const overlayModel = threadedModel(overlay.result, overlay.result.atlasText) ?? '';
    const brokenSkeleton = plantScaleChain(overlay.result.skeletonText, 0.9 * Math.sqrt(Number.MAX_VALUE));
    const brokenDoc = JSON.parse(overlayModel) as Record<string, unknown>;
    if ('forge' in SETUP_FROM_THE_BREAK) SETUP_FROM_THE_BREAK.forge(brokenDoc, { skeletonText: brokenSkeleton, atlasText: overlay.result.atlasText });
    const brokenModel = `${JSON.stringify(brokenDoc, null, 2)}\n`;
    const nonFinite = ask('the overlay probe with a scale chain past the largest double', brokenSkeleton, overlay.result.atlasText, brokenModel);
    unplanted('the overlay probe with a scale chain past the largest double', nonFinite);
    const brokenInput = { skeletonText: brokenSkeleton, atlasText: overlay.result.atlasText, atlasDir: overlay.opts.outDir, declaredDurations: overlay.result.declaredDurations, rig: overlay.result.rig, profile: 'spine' as const };
    const brokenSpine = linesOfCode(validateOverSpine(brokenInput), 'A10_NO_NAN_AFTER_STEPPING');
    const brokenModelLines = linesOfCode(validateModel(modelInputOf(brokenInput, brokenModel)), 'A10_NO_NAN_AFTER_STEPPING');
    if (!brokenSpine.some((l) => l.startsWith('  FAIL')) || brokenSpine.join('\n') !== brokenModelLines.join('\n')) probes.push(`the non-finite pair's A10 lines — spine-core ${JSON.stringify(brokenSpine)}; model ${JSON.stringify(brokenModelLines)}`);
    const wrapping = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(overlay.result.atlasText))).readSkeletonData(overlay.result.skeletonText).animations.filter((a) => a.duration < 1).map((a) => a.name);
    probes.push(
      ...floorProbes(
        [
          [wrapping.length, 1, `${wrapping.length} animation(s) of the overlay probe shorter than a second`],
        ],
        'and a walk nothing asked about, or one that never wraps, is held by nothing here',
      ),
    );
    // The plants: one value off moves this family's tally — on the overlay probe's own pair, and on the non-finite one.
    const ulp = (v: number): number => (v === 0 ? Number.MIN_VALUE : v + Math.abs(v) * 2 ** -52);
    const lastFrameOff: Partial<ModelSupply> = { steppedPoses: (read) => {
      const facts = MODEL_SUPPLY.steppedPoses(read);
      return { ...facts, walk: (animation, step, frames) => {
        const walked = facts.walk(animation, step, frames);
        return walked.map((f, i) => (i === walked.length - 1 && wrapping.includes(animation) ? { ...f, bones: f.bones.map((b, k) => (k === 0 ? { ...b, worldX: ulp(b.worldX) } : b)) } : f));
      } };
    } };
    const swallowed: Partial<ModelSupply> = { steppedPoses: (read) => {
      const facts = MODEL_SUPPLY.steppedPoses(read);
      const finite = (v: number): number => (Number.isFinite(v) ? v : 0);
      const clean = (f: ReturnType<typeof facts.setup>): ReturnType<typeof facts.setup> => ({ ...f, drawn: f.drawn.map((d) => ({ ...d, vertices: d.vertices.map(finite) })) });
      return { ...facts, setup: () => clean(facts.setup()), walk: (animation, step, frames) => facts.walk(animation, step, frames).map(clean) };
    } };
    const plants: Array<[string, string, string, string, Partial<ModelSupply>]> = [
      ['the last step of a wrapping walk one ulp off in the first bone\'s worldX', overlay.result.skeletonText, overlay.result.atlasText, overlayModel, lastFrameOff],
      ['a non-finite vertex swallowed as 0', brokenSkeleton, overlay.result.atlasText, brokenModel, swallowed],
    ];
    const named: string[] = [];
    for (const [label, skeletonText, atlasText, modelText, supply] of plants) {
      const planted = compareSteppedPoses(skeletonText, atlasText, modelText, supply);
      const moved = (planted ?? []).filter((t) => t.differing.length > 0);
      if (moved.length !== 1 || moved[0].family !== family) probes.push(`${label}: the comparison moved [${moved.map((t) => t.family).join(', ')}], not "${family}" alone`);
      else named.push(`${label} → ${moved[0].differing.length} question(s), the first ${moved[0].differing[0].question.slice(0, 60)}`);
    }
    // The production corpus's sign-of-zero rig, rebuilt in public: four bones the view leaves inactive that a transform constraint
    // writes into hold the runtime's previous step — HISTORY (issue #979) — and their numbers are spelled by name, compared with nothing.
    const inactive = inactiveHistoryProbe(-150, 1, false);
    const inactiveAsked = ask('the inactive-bone probe', inactive.spine, '', inactive.model);
    unplanted('the inactive-bone probe', inactiveAsked);
    // Issue #1051's class through the instrument's own row function: a rig whose skins name no `default`. Until #1051 the model
    // side's A10 was the core's refusal by name, counted apart as a documented class; posed now with no skin set, every cell is compared.
    const noDefaultDirs = writeProbeRig({ skins: { base: { ...PROBE_BLOCK_ONLY_SKIN, marker: { marker: { image: 'marker.png' } } }, alt: { marker: { marker: { image: 'marker.png', x: 2 } } } } });
    const noDefaultMotion = join(noDefaultDirs.dir, 'probe.motion.json');
    writeFileSync(noDefaultMotion, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    const noDefault = compile({ rigPath: noDefaultDirs.rigPath, motionPath: noDefaultMotion, outDir: noDefaultDirs.outDir, imagesDir: noDefaultDirs.dir });
    mkdirSync(noDefaultDirs.outDir, { recursive: true });
    writeFileSync(join(noDefaultDirs.outDir, 'skeleton.json'), noDefault.skeletonText);
    writeFileSync(join(noDefaultDirs.outDir, 'skeleton.atlas'), noDefault.atlasText);
    writeFileSync(join(noDefaultDirs.outDir, MODEL_DOCUMENT_FILE), threadedModel(noDefault, noDefault.atlasText) ?? '');
    const noDefaultRow = verdictRow('the no-default-skin probe', noDefaultDirs.outDir);
    const a10Cells = noDefaultRow.cells.filter((cell) => cell.code === 'A10_NO_NAN_AFTER_STEPPING');
    const otherDiffering = noDefaultRow.cells.filter((cell) => !cell.identical);
    const noDefaultLines = verdictLines([noDefaultRow]);
    const noDefaultLast = noDefaultLines.lines[noDefaultLines.lines.length - 1] ?? '';
    if (a10Cells.length === 0 || a10Cells.some((cell) => !cell.identical || cell.refused !== undefined)) probes.push(`the no-default-skin probe's A10 cells read ${JSON.stringify(a10Cells.map((cell) => ({ identical: cell.identical, refused: cell.refused?.route ?? null, model: cell.model })))}, not compared identical (issue #1051)`);
    if (otherDiffering.length > 0) probes.push(`the no-default-skin probe differs on [${otherDiffering.map((cell) => `${cell.code} [${cell.profile}]`).join(', ')}]`);
    if (!noDefaultLines.ok || noDefaultLines.refusedByCore !== 0 || !noDefaultLast.startsWith('IDENTICAL —')) probes.push(`the no-default-skin probe's verdict line read ${JSON.stringify(noDefaultLast.slice(0, 200))} (ok ${noDefaultLines.ok}, ${noDefaultLines.refusedByCore} refused)`);
    // Its plant: the same row with one A10 cell read as differing is DIFFERING, so the comparison is what holds it.
    const forgotten = verdictLines([{ ...noDefaultRow, cells: noDefaultRow.cells.map((cell, i) => (i === noDefaultRow.cells.indexOf(a10Cells[0]) ? { ...cell, identical: false } : cell)) }]);
    if (forgotten.ok) probes.push('the no-default-skin probe with an A10 cell read as differing still read ok');
    rmSync(noDefaultDirs.dir, { recursive: true, force: true });
    const t = c.families.get(family);
    const held = probes.length === 0;
    say(
      'VF13_CUT_4C5AS_STEPPED_POSES_ARE_THE_SAME_ON_BOTH_SIDES_AT_EVERY_POSE_A10_ASKS_FOR',
      held,
      probeDetail(
        held,
        probes,
        `${c.familyWalk.builds} distinct build(s) over ${c.familyWalk.calls} own call(s) on the one walk: ${family} ${t?.equal ?? 0} of ${t?.questions ?? 0} question(s) alike over ${t?.values ?? 0} number(s), ${t?.refused.length ?? 0} refused by the core by name; ` +
          `issue #1034's probe at /3 and /2, every answer alike: ${probeRows.join('; ')}; the overlay probe with a scale chain past the largest double, its walk wrapping [${wrapping.join(', ')}] and stepping its physics: ${nonFinite?.equal ?? 0} of ${nonFinite?.questions ?? 0} alike over ${nonFinite?.values ?? 0} number(s), A10 ${JSON.stringify(brokenSpine[0] ?? '').slice(0, 140)} on both sides; ` +
          `one value off moves the family: ${named.join('; ')}; the inactive-bone probe (HISTORY bones spelled by name) ${inactiveAsked?.equal ?? 0} of ${inactiveAsked?.questions ?? 0} alike; ` +
          `issue #1051's class through verdictRow, posed with no skin set: ${a10Cells.length} A10 line set(s) compared identical, the verdict ${JSON.stringify(noDefaultLast.split(' — ')[0])}, and with one A10 cell read as differing ${forgotten.ok ? 'ok' : 'DIFFERING'}`,
        (count) => `${count} difference(s) between the suppliers' stepped poses:`,
      ),
      'issue #1025, cut 4c-5a: A10 reads every pose of a looping walk and the first number of one that is not finite, and no other gate held the core\'s walk at the poses A10 asks for — so A10 runs over spine-core\'s poses and every pose it asks for is asked of the model side too, NaN and Infinity spelled as what they are',
    );
  }

  // --- VF09: the one walk — every fact family of every cut, one floor over all of them (issues #1025, #1054) ---
  // Last of the walk's controls, so its floor reads every call this suite makes (VF12's, VF13's and VF14's builds included).
  {
    const c = SUPPLIERS;
    const floor = familyFloor(c);
    const cut1 = FAMILIES_BY_CUT['4c-1'].map((family) => c.families.get(family));
    // The floor's own plants: a check that walked nothing names every family, and this run's tallies with one family emptied, one
    // answering no value and one never called each name that family alone.
    const everyFamily = FACT_CUTS.flatMap((cut) => FAMILIES_BY_CUT[cut]);
    const nothing = familyFloor(new SupplierCheck()).probes.length;
    const plantFloor = (family: string, edit: (t: FamilyTally) => FamilyTally | null): string[] => {
      const planted = new SupplierCheck();
      for (const [name, t] of c.families) {
        const edited = name === family ? edit(t) : t;
        if (edited !== null) planted.families.set(name, edited);
      }
      return familyFloor(planted).probes;
    };
    const floorPlants: Array<[string, string, (t: FamilyTally) => FamilyTally | null]> = [
      ['a family asked nothing', 'links', () => null],
      ['a family whose answers held no value', 'polygons', (t) => ({ ...t, leaves: 0 })],
      ['a family that answers calls never called', 'two-colour tint', (t) => ({ ...t, calls: 0 })],
    ];
    const floorNamed: string[] = [];
    const floorProbesFromPlants: string[] = [];
    for (const [label, family, edit] of floorPlants) {
      const named = plantFloor(family, edit);
      if (named.length !== 1 || !named[0].includes(`"${family}"`)) floorProbesFromPlants.push(`${label}: the floor named [${named.join('; ')}], not "${family}" alone`);
      else floorNamed.push(`${label} → "${family}"`);
    }
    const probes = [
      ...walkFaults(c, '4c-1'),
      ...floor.probes,
      ...floorProbesFromPlants,
      ...(nothing === everyFamily.length ? [] : [`a check that walked nothing was named on ${nothing} of the ${everyFamily.length} families`]),
      ...floorProbes(
        [[c.joinsDocumentOrderDiffers, 1, `${c.joinsDocumentOrderDiffers} of ${c.joinsMultiSkin} multi-skin build(s) join their regions in another order when the document is walked in its own skin and slot-key order`]],
        "so nothing here shows the emitter's order is the one A08 has to walk",
      ),
    ];
    const held = probes.length === 0;
    say(
      'VF09_THE_MODEL_SIDE_STATES_EACH_NEW_FACT_FAMILY_AS_SPINE_CORE_LOADS_IT',
      held,
      probeDetail(
        held,
        probes,
        `one walk over ${c.familyWalk.builds} distinct build(s) and ${c.familyWalk.calls} own call(s) asks all ${floor.rows.length} families of cuts [${FACT_CUTS.join(', ')}] the same way; ` +
          `cut 4c-1's, read whole: ${cut1.map((t, i) => `${FAMILIES_BY_CUT['4c-1'][i]} ${t?.equal ?? 0} of ${t?.questions ?? 0}`).join(', ')} equal, ` +
          `order included and, where a body asks by identity (a skin's constraint, a region's page, \`findRegion\`'s answer), the entry's position; ` +
          `walked in the document's own skin and slot-key order instead, ${c.joinsDocumentOrderDiffers} of ${c.joinsMultiSkin} multi-skin build(s) would join their regions in another order; ` +
          `the one floor — every family asked, a value in spine-core's answers, and called where its facts answer calls — over [${floor.rows.join('; ')}]; ` +
          `a check that walked nothing is named on all ${nothing} families, and each plant names its family alone: ${floorNamed.join('; ')}`,
      ),
      'issue #1025, cut 4c-1: a line is a summary of the facts it read, and a PASS hides every value it did not have to print — ' +
        'the bones idle keys, the skin members, the region joins, the atlas, the stage and the region paths ' +
        "are compared whole on both suppliers, as VF05 compares the skins' walk. Issue #1054: the five cuts that compared families did it five ways with five floors; " +
        'one walk asks every family, and one floor here holds them all, so a family no build asked is named whichever cut added it',
    );
  }

  // --- VF15: the rig info and the declared durations are the document's — one source on every spec (issue #1054) ---
  {
    const probes: string[] = [];
    const articulated = fixtures[1];
    const { skeletonText, atlasText } = articulated.result;
    const dir = articulated.opts.outDir;
    const text = threadedModel(articulated.result, atlasText) ?? '';
    const inputOf = (modelText: string): Parameters<typeof validateModel>[0] => ({ modelText, atlasDir: dir, profile: 'rig-play', given: modelGivenOf(modelText, skeletonText, atlasText) });
    const edited = (edit: (doc: Record<string, unknown>) => void, from = text): string => {
      const doc = JSON.parse(from) as Record<string, unknown>;
      edit(doc);
      return `${JSON.stringify(doc, null, 2)}\n`;
    };
    const base = inputOf(text);
    const clean = validateModel(base);
    // Nothing given: the model side prints what validate() prints handed the build's own declarations.
    const spine = validateOverSpine({ skeletonText, atlasText, atlasDir: dir, profile: 'rig-play', rig: articulated.result.rig, declaredDurations: articulated.result.declaredDurations });
    const unequal = MOVED_CODES.filter((code) => linesOfCode(spine, code).join('\n') !== linesOfCode(clean, code).join('\n'));
    if (unequal.length > 0) probes.push(`the articulated probe's document, nothing given, prints otherwise than validate() handed the build's declarations on [${unequal.join(', ')}]`);
    // Who reads each declaration, read off the run (a sentinel plant), never listed.
    const rigReaders = declarationReaders(base, 'rig');
    const durationReaders = declarationReaders(base, 'declaredDurations');
    if (!durationReaders.includes('A09_ANIMATION_DURATION_MATCHES_SPEC')) probes.push(`A09 was not read off the run as reading the declared durations: [${durationReaders.join(', ')}]`);
    probes.push(...floorProbes([[rigReaders.length, 1, `${rigReaders.length} rule(s) read off the run as reading the rig info`]], 'and a source nobody reads is not shown to be the one'));
    // Given beside the document: each rule that reads it refuses by name, and no other line moves.
    const beside: string[] = [];
    for (const [what, readers, extra] of [
      ['rig', rigReaders, { rig: articulated.result.rig }],
      ['declaredDurations', durationReaders, { declaredDurations: articulated.result.declaredDurations }],
    ] as const) {
      const report = validateModel({ ...base, ...extra });
      const sentence = declaredBesideRefusal(JSON.parse(text).spec as string, what);
      const unrefused = readers.filter((code) => !linesOfCode(report, code).some((line) => line.startsWith(`  FAIL  ${code}: threw: ${sentence}`)));
      const moved = MOVED_CODES.filter((code) => !readers.includes(code) && linesOfCode(report, code).join('\n') !== linesOfCode(clean, code).join('\n'));
      if (unrefused.length > 0) probes.push(`${what} given beside the document: [${unrefused.join(', ')}] did not refuse it by name`);
      if (moved.length > 0) probes.push(`${what} given beside the document moved [${moved.join(', ')}], which do not read it`);
      beside.push(`${what} → ${readers.length} refusal(s)`);
    }
    // The document is the source: an edit of its own declaration moves the lines of the rules that read it, with nothing given.
    // The edit renames the forbidden parentage's bone rather than the archetype: since issue #1196 retired A41 no rule
    // prints the archetype on this probe's report, so a renamed archetype moved nothing for a reason that is not the
    // document's. A25 names the bone it was handed, so the rename has to surface in its line or the document is not the source.
    const renamed = validateModel(inputOf(edited((doc) => void ((doc.rig as { detached: string[][] }).detached[0][0] = 'vf15_renamed'))));
    const namedReaders = rigReaders.filter((code) => linesOfCode(renamed, code).some((line) => line.includes('"vf15_renamed"')));
    if (namedReaders.length === 0) probes.push('the document\'s rig section with its detached bone renamed moved no line of a rule that reads it');
    const longer = validateModel(inputOf(edited((doc) => void ((doc.animations as Array<{ duration: number }>)[0].duration += 1))));
    const a09 = linesOfCode(longer, 'A09_ANIMATION_DURATION_MATCHES_SPEC');
    if (!a09.some((line) => line.startsWith('  FAIL'))) probes.push(`the document's first animation declared a second longer, nothing given, read A09 as ${JSON.stringify(a09)}`);
    // Every spec states both: the same document at /2 reads them as at /3, and at /1 the rules that run behind the reader alone do.
    const v2 = withoutStated(text);
    const v1 = edited((doc) => {
      doc.spec = 'rigc-compiled/1';
      delete doc.pages;
      delete doc.stage;
      delete doc.editorOrder;
    });
    const specs: string[] = [];
    if (v2 === null) probes.push('the probe\'s document could not be taken back to /2');
    else {
      const read2 = validateModel(inputOf(v2));
      const differ = [...rigReaders, ...durationReaders].filter((code) => linesOfCode(read2, code).join('\n') !== linesOfCode(clean, code).join('\n'));
      if (differ.length > 0) probes.push(`at /2 the rules that read the declarations print otherwise than at /3: [${differ.join(', ')}]`);
      else specs.push(`/2: ${rigReaders.length + durationReaders.length} line set(s) as at /3`);
    }
    const read1 = validateModel(inputOf(v1));
    const early = rigReaders.filter((code) => MOVED_ASSERTIONS.some((m) => m.code === code && m.beforeTheParse === true));
    const differ1 = early.filter((code) => linesOfCode(read1, code).join('\n') !== linesOfCode(clean, code).join('\n'));
    if (early.length === 0 || differ1.length > 0) probes.push(`at /1 the rules that read the rig info behind the reader alone [${early.join(', ')}] print otherwise than at /3: [${differ1.join(', ')}]`);
    else specs.push(`/1: the ${early.length} reader(s) that run behind the reader alone as at /3`);
    // A rig section that does not read is the parse's refusal, by its path.
    const malformed: Array<[string, (rig: Record<string, unknown>) => void, string]> = [
      ['a field missing', (rig) => void delete rig.archetype, 'rig.archetype is absent'],
      ['a field the writer does not write', (rig) => void (rig.vf15 = true), 'rig.vf15 is not a field'],
      ['a mesh kind no generator has', (rig) => void (rig.meshKinds = { vf15: 'cube' }), 'rig.meshKinds.vf15 is "cube"'],
      ['a budget that is not a number', (rig) => void (rig.meshSlotBudget = '3'), 'rig.meshSlotBudget is "3"'],
    ];
    const refusals: string[] = [];
    for (const [label, edit, expected] of malformed) {
      const report = validateModel(inputOf(edited((doc) => edit(doc.rig as Record<string, unknown>))));
      const fail = report.failures.find((f) => f.assertion === A00_MODEL_READ);
      if (fail === undefined || !fail.detail.includes(expected)) probes.push(`${label}: ${A00_MODEL_READ} read ${JSON.stringify(fail?.detail.slice(0, 200) ?? 'nothing')}, not "${expected}"`);
      else refusals.push(`${label} → "${expected}"`);
    }
    const held = probes.length === 0;
    say(
      'VF15_THE_RIG_INFO_AND_THE_DECLARED_DURATIONS_ARE_THE_DOCUMENTS_AND_A_SECOND_SOURCE_BESIDE_IT_IS_REFUSED',
      held,
      probeDetail(
        held,
        probes,
        `the articulated probe's document, nothing given, prints what validate() prints handed the build's declarations on all ${MOVED_CODES.length} moved rule(s); ` +
          `read off the run, ${rigReaders.length} rule(s) read the rig info [${rigReaders.map((code) => code.slice(0, 3)).join(' ')}] and ${durationReaders.length} the durations [${durationReaders.map((code) => code.slice(0, 3)).join(' ')}]; ` +
          `given beside it: ${beside.join(', ')}, no other line moved; the section renamed moves ${namedReaders.length} reader's line(s), a duration a second longer fails A09; ${specs.join('; ')}; ` +
          `a section that does not read is ${A00_MODEL_READ}'s by its path: ${refusals.join('; ')}`,
      ),
      'issue #1054: the census measured the model side taking its declarations from the caller — without them A09 skipped on 38 of 38 cells, ten rules read their bare-directory SKIP and A20 failed 7 cells the round trip passes, judging authored meshes as generated rings. Every document states both, so the document is the one source and a value given beside it is refused, as #1026 made the stage and pma',
    );
  }

  // --- VF16: the registry stands in validate()'s report order (issue #1054) ---
  {
    const probes: string[] = [];
    const registry = MOVED_ASSERTIONS.map((m) => m.code);
    const reportOrder = checkCallOrder(readFileSync(join(root, 'src', 'validate', 'checks.ts'), 'utf8'));
    const absent = registry.filter((code) => !reportOrder.includes(code));
    if (absent.length > 0) probes.push(`[${absent.join(', ')}] stand in the registry and in no check call of validate()`);
    const misplaced = rowOutOfOrder(registry, reportOrder);
    if (misplaced !== null) probes.push(misplaced);
    // What a report prints, on both sides: each bucket's moved codes in one order, on the fixtures' own calls under both profiles.
    let buckets = 0;
    for (const { opts, result } of fixtures) {
      const modelText = threadedModel(result, result.atlasText) ?? '';
      for (const profile of VALIDATE_PROFILES) {
        const input: ValidateInput = { skeletonText: result.skeletonText, atlasText: result.atlasText, atlasDir: opts.outDir, declaredDurations: result.declaredDurations, rig: result.rig, profile };
        const spineReport = validateOverSpine(input);
        const modelReport = validateModel(modelInputOf(input, modelText));
        const moved = (codes: readonly string[]): string => [...new Set(codes.filter((code) => registry.includes(code)))].join(' ');
        const pairs: Array<[string, readonly string[], readonly string[]]> = [
          ['PASS', spineReport.passed, modelReport.passed],
          ['SKIP', spineReport.skipped.map((k) => k.assertion), modelReport.skipped.map((k) => k.assertion)],
          ['PROF', spineReport.profileSkipped.map((k) => k.assertion), modelReport.profileSkipped.map((k) => k.assertion)],
          ['FAIL', spineReport.failures.map((f) => f.assertion), modelReport.failures.map((f) => f.assertion)],
        ];
        for (const [bucket, a, b] of pairs) {
          buckets++;
          if (moved(a) !== moved(b)) probes.push(`${opts.rigPath} [${profile}] ${bucket}: validate() prints [${moved(a)}], the model side [${moved(b)}]`);
        }
      }
    }
    // The plant: two neighbouring rows swapped is named by the row that moved.
    const swapped = [...registry];
    const at = Math.floor(swapped.length / 2);
    [swapped[at - 1], swapped[at]] = [swapped[at], swapped[at - 1]];
    const planted = rowOutOfOrder(swapped, reportOrder);
    if (planted === null || !planted.includes(swapped[at])) probes.push(`a registry with rows ${at - 1} and ${at} swapped read ${JSON.stringify(planted)}`);
    const held = probes.length === 0;
    say(
      'VF16_THE_MOVED_ASSERTIONS_STAND_IN_VALIDATES_REPORT_ORDER_AND_A_ROW_OUT_OF_IT_IS_NAMED',
      held,
      probeDetail(
        held,
        probes,
        `the ${registry.length} row(s) stand in the order validate()'s check calls stand in (${reportOrder.length} codes read off src/validate/checks.ts); ` +
          `on the fixtures' own calls under both profiles, ${buckets} report bucket(s) list the moved codes in one order on both sides; two neighbouring rows swapped are named: ${JSON.stringify(planted)}`,
      ),
      'issue #1054: the seven cuts of #1025 appended their rows in landing order, so a model-side report listed its lines in another order than the round trip\'s — invisible to a comparison per code, and the first thing a reader of the two reports side by side sees',
    );
  }

  // --- VF17: a page file not on disk prints the same lines on both sides (issue #1055) ---
  //
  // The twin convention (VF03) compares the lines of the codes a break FAILS,
  // and on this break that is A17 alone: A06 and A19 now SKIP, so their lines
  // are compared here, on every fixture under both profiles, with no page,
  // the first page and every page off the disk. The pages present are the
  // tolerance: there neither side prints a #1055 SKIP.
  {
    const probes: string[] = [];
    const pageCodes = ['A06_ATLAS_PAGE_SIZE_MATCHES_PNG', 'A17_ATLAS_PAGE_FILES_EXIST', 'A19_OVERLAY_PNGS_HAVE_ALPHA'];
    const unreadSkips = (report: ValidateReport | ModelReport): string[] =>
      report.skipped
        .filter((s) => (s.assertion === 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG' || s.assertion === 'A19_OVERLAY_PNGS_HAVE_ALPHA') && s.reason.includes('A17_ATLAS_PAGE_FILES_EXIST'))
        .map((s) => s.assertion.slice(0, 3));
    const counts = { compared: 0, lines: 0, skipsPresent: 0, skipsOff: 0 };
    let plantDiffered = false;
    for (const { opts, result } of fixtures) {
      const modelText = threadedModel(result, result.atlasText) ?? '';
      let first = true;
      const variants: Array<[string, string]> = [
        ['no page off disk', result.atlasText],
        [
          'the first page off disk',
          atlasWithPagesOffDisk(result.atlasText, () => {
            const was = first;
            first = false;
            return was;
          }).atlasText,
        ],
        ['every page off disk', atlasWithPagesOffDisk(result.atlasText, () => true).atlasText],
      ];
      for (const profile of VALIDATE_PROFILES) {
        const reports: Array<{ spine: ValidateReport; model: ModelReport }> = [];
        for (const [label, atlasText] of variants) {
          const input: ValidateInput = { skeletonText: result.skeletonText, atlasText, atlasDir: opts.outDir, declaredDurations: result.declaredDurations, rig: result.rig, profile };
          const doc = JSON.parse(modelText) as Record<string, unknown>;
          doc.pages = pagesOfAtlas(atlasText);
          const spineReport = validateOverSpine(input);
          const modelReport = validateModel(modelInputOf(input, `${JSON.stringify(doc, null, 2)}\n`));
          reports.push({ spine: spineReport, model: modelReport });
          counts.compared++;
          for (const code of pageCodes) {
            const a = linesOfCode(spineReport, code);
            const b = linesOfCode(modelReport, code);
            counts.lines += a.length;
            if (a.join('\n') !== b.join('\n')) probes.push(`${opts.rigPath} [${profile}] ${label} ${code.slice(0, 3)}: validate() ${JSON.stringify(a)}, the model side ${JSON.stringify(b)}`);
          }
          if (atlasText === result.atlasText) counts.skipsPresent += unreadSkips(spineReport).length + unreadSkips(modelReport).length;
          else {
            const said = unreadSkips(spineReport);
            counts.skipsOff += said.length;
            if (!said.includes('A06')) probes.push(`${opts.rigPath} [${profile}] ${label}: A06 printed no SKIP naming the page it did not read`);
          }
        }
        // The plant: the comparison can fail — the present build's model lines against the spine lines with every page off.
        const a06 = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';
        if (linesOfCode(reports[0].model, a06).join('\n') !== linesOfCode(reports[2].spine, a06).join('\n')) plantDiffered = true;
      }
    }
    if (counts.skipsPresent !== 0) probes.push(`${counts.skipsPresent} #1055 SKIP(s) printed on a build whose pages are all on disk`);
    if (!plantDiffered) probes.push("the present build's A06 lines read the same as the build with every page off disk, so the comparison measures nothing");
    probes.push(...floorProbes([[counts.compared, 1, `${counts.compared} report pair(s) compared`], [counts.skipsOff, 1, `${counts.skipsOff} #1055 SKIP(s) read`]], 'and a comparison over nothing is not a comparison'));
    const held = probes.length === 0;
    say(
      'VF17_A_PAGE_FILE_NOT_ON_DISK_PRINTS_THE_SAME_A06_A17_A19_LINES_ON_BOTH_SIDES',
      held,
      probeDetail(
        held,
        probes,
        `${counts.compared} report pair(s) — ${fixtures.length} fixture(s) × ${VALIDATE_PROFILES.length} profile(s) × no page, the first and every page off disk — ` +
          `${counts.lines} line(s) of [A06 A17 A19] identical on both sides; ${counts.skipsOff} SKIP(s) of A06/A19 naming a page not read, 0 on the builds whose pages are present; ` +
          "the present build's A06 lines differ from those of the build with every page off, so the comparison can fail",
      ),
      "issue #1055: A06's size clause and A19 walked past a page file they could not open and printed PASS; they now SKIP naming it, and VF03's twins compare only the lines a break fails",
    );
  }

  // --- VF18: a page file on disk and not a PNG prints the same lines on both sides (issue #1064) ---
  //
  // VF17's comparison over the other way a page goes unread. The twin
  // convention (VF03) compares the lines of the codes a break FAILS, which on
  // this break is A06 alone, so A19's SKIP — the line #1064 moved — is
  // compared here: every fixture under both profiles, with no page made
  // unreadable, the first page carrying a part replaced by text and by a PNG
  // cut inside its pixel data, and every page replaced by text. On each
  // unreadable build, every such page is named by exactly one failure line on
  // each side, A06's. The pages as built are the tolerance: there neither
  // side prints a #1064 SKIP.
  {
    const probes: string[] = [];
    const A06 = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';
    const A19 = 'A19_OVERLAY_PNGS_HAVE_ALPHA';
    const pageCodes = [A06, 'A17_ATLAS_PAGE_FILES_EXIST', A19];
    const unreadableSkips = (report: ValidateReport | ModelReport): number =>
      report.skipped.filter((s) => s.assertion === A19 && s.reason.includes(A06)).length;
    const counts = { compared: 0, lines: 0, skipsPresent: 0, skipsUnreadable: 0, namedOnce: 0 };
    let plantDiffered = false;
    for (const { opts, result } of fixtures) {
      const modelText = threadedModel(result, result.atlasText) ?? '';
      const firstPart = (tag: string, bytes: (png: Uint8Array) => Uint8Array): { atlasText: string; moved: string[] } =>
        unreadableFirstPartPage(result, opts.outDir, tag, bytes);
      const variants: Array<[string, { atlasText: string; moved: string[] }]> = [
        ['no page unreadable', { atlasText: result.atlasText, moved: [] }],
        ['the first page carrying a part as text', firstPart('vf18_text', notAPng)],
        ['the first page carrying a part cut inside its pixel data', firstPart('vf18_cut', cutInsideFirstIdat)],
        ['every page as text', atlasWithPagesUnreadable(result.atlasText, opts.outDir, 'vf18_all', notAPng, () => true)],
      ];
      for (const profile of VALIDATE_PROFILES) {
        const reports: Array<{ spine: ValidateReport; model: ModelReport }> = [];
        for (const [label, { atlasText, moved }] of variants) {
          const input: ValidateInput = { skeletonText: result.skeletonText, atlasText, atlasDir: opts.outDir, declaredDurations: result.declaredDurations, rig: result.rig, profile };
          const doc = JSON.parse(modelText) as Record<string, unknown>;
          doc.pages = pagesOfAtlas(atlasText);
          const spineReport = validateOverSpine(input);
          const modelReport = validateModel(modelInputOf(input, `${JSON.stringify(doc, null, 2)}\n`));
          reports.push({ spine: spineReport, model: modelReport });
          counts.compared++;
          for (const code of pageCodes) {
            const a = linesOfCode(spineReport, code);
            const b = linesOfCode(modelReport, code);
            counts.lines += a.length;
            if (a.join('\n') !== b.join('\n')) probes.push(`${opts.rigPath} [${profile}] ${label} ${code.slice(0, 3)}: validate() ${JSON.stringify(a)}, the model side ${JSON.stringify(b)}`);
          }
          if (moved.length === 0) {
            counts.skipsPresent += unreadableSkips(spineReport) + unreadableSkips(modelReport);
            continue;
          }
          if (profile === 'rig-play') counts.skipsUnreadable += unreadableSkips(spineReport);
          for (const [side, report] of [['validate()', spineReport], ['the model side', modelReport]] as const) {
            for (const name of moved) {
              const naming = report.failures.filter((f) => f.detail.includes(`"${name}"`)).map((f) => f.assertion.slice(0, 3));
              if (naming.length === 1 && naming[0] === 'A06') counts.namedOnce++;
              else probes.push(`${opts.rigPath} [${profile}] ${label}: ${side} names "${name}" by [${naming.join('+') || 'nothing'}], where one unreadable file is A06's one line`);
            }
          }
        }
        // The plant: the comparison can fail — the present build's model lines against the spine lines with every page unreadable.
        if (linesOfCode(reports[0].model, A06).join('\n') !== linesOfCode(reports[3].spine, A06).join('\n')) plantDiffered = true;
      }
    }
    if (counts.skipsPresent !== 0) probes.push(`${counts.skipsPresent} #1064 SKIP(s) printed on a build whose pages are all readable`);
    if (!plantDiffered) probes.push("the present build's A06 lines read the same as the build with every page unreadable, so the comparison measures nothing");
    probes.push(
      ...floorProbes(
        [
          [counts.compared, 1, `${counts.compared} report pair(s) compared`],
          [counts.skipsUnreadable, 1, `${counts.skipsUnreadable} #1064 SKIP(s) read`],
          [counts.namedOnce, 1, `${counts.namedOnce} page naming(s) read`],
        ],
        'and a comparison over nothing is not a comparison',
      ),
    );
    const held = probes.length === 0;
    say(
      'VF18_A_PAGE_FILE_THAT_IS_NOT_A_PNG_PRINTS_THE_SAME_A06_A17_A19_LINES_ON_BOTH_SIDES_AND_A06_ALONE_NAMES_IT',
      held,
      probeDetail(
        held,
        probes,
        `${counts.compared} report pair(s) — ${fixtures.length} fixture(s) × ${VALIDATE_PROFILES.length} profile(s) × no page, the first page carrying a part as text and cut, every page as text — ` +
          `${counts.lines} line(s) of [A06 A17 A19] identical on both sides; ${counts.namedOnce} naming(s) of an unreadable page, each by A06's one line; ` +
          `${counts.skipsUnreadable} A19 SKIP(s) pointing at A06 under rig-play, 0 on the builds whose pages are readable; ` +
          "the present build's A06 lines differ from those of the build with every page unreadable, so the comparison can fail",
      ),
      "issue #1064: a page on disk that is not a PNG was named by A06 and again by A19's \"not measured\" FAIL; A19 now SKIPs pointing at A06, and VF03's twins compare only the lines a break fails",
    );
  }

  // --- VF21 / VF22: the two states #1064 left, on both sides (issues #1073, #1074) ---
  //
  // VF18's comparison over a page whose IHDR states a dimension of 0 (VF21)
  // and one whose compressed stream is broken behind an intact header (VF22).
  // On each broken build every such page is named by exactly one failure
  // line on each side, A06's, carrying the card's own phrase; A19 SKIPs
  // pointing at A06 under rig-play. The tolerance is twofold: the pages as
  // built print no such line on either side, and the nearest legal file —
  // a 1x1 PNG for VF21, the same stream re-cut into three IDATs for VF22 —
  // prints A06's pristine lines on both sides. The plant: the pristine model
  // lines against the broken spine lines, which must differ.
  const twinOfUnreadable = (
    code: string,
    breaks: ReadonlyArray<[string, string, (png: Uint8Array) => Uint8Array]>,
    phrase: string,
    legal: [string, (png: Uint8Array) => Uint8Array],
    origin: string,
  ): void => {
    const probes: string[] = [];
    const A06 = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';
    const A19 = 'A19_OVERLAY_PNGS_HAVE_ALPHA';
    const pageCodes = [A06, 'A17_ATLAS_PAGE_FILES_EXIST', A19];
    const phrased = (report: ValidateReport | ModelReport): number => report.failures.filter((f) => f.assertion === A06 && f.detail.includes(phrase)).length;
    const unreadableSkips = (report: ValidateReport | ModelReport): number =>
      report.skipped.filter((s) => s.assertion === A19 && s.reason.includes(A06)).length;
    const counts = { compared: 0, lines: 0, tolerated: 0, skipsUnreadable: 0, namedOnce: 0 };
    let plantDiffered = false;
    for (const { opts, result } of fixtures) {
      const modelText = threadedModel(result, result.atlasText) ?? '';
      const variants: Array<[string, { atlasText: string; moved: string[] }, boolean]> = [
        ['no page edited', { atlasText: result.atlasText, moved: [] }, false],
        [legal[0], firstPartPageAs(result, opts.outDir, `legal_${code}`, legal[1]), false],
        ...breaks.map(([label, tag, bytes]): [string, { atlasText: string; moved: string[] }, boolean] => [label, unreadableFirstPartPage(result, opts.outDir, tag, bytes), true]),
      ];
      for (const profile of VALIDATE_PROFILES) {
        const reports: Array<{ spine: ValidateReport; model: ModelReport }> = [];
        for (const [label, { atlasText, moved }, broken] of variants) {
          const input: ValidateInput = { skeletonText: result.skeletonText, atlasText, atlasDir: opts.outDir, declaredDurations: result.declaredDurations, rig: result.rig, profile };
          const doc = JSON.parse(modelText) as Record<string, unknown>;
          doc.pages = pagesOfAtlas(atlasText);
          const spineReport = validateOverSpine(input);
          const modelReport = validateModel(modelInputOf(input, `${JSON.stringify(doc, null, 2)}\n`));
          reports.push({ spine: spineReport, model: modelReport });
          counts.compared++;
          for (const pageCode of pageCodes) {
            const a = linesOfCode(spineReport, pageCode);
            const b = linesOfCode(modelReport, pageCode);
            counts.lines += a.length;
            if (a.join('\n') !== b.join('\n')) probes.push(`${opts.rigPath} [${profile}] ${label} ${pageCode.slice(0, 3)}: validate() ${JSON.stringify(a)}, the model side ${JSON.stringify(b)}`);
          }
          if (!broken) {
            // The tolerance: no such line, no #1064 SKIP, and A06 printing what the pristine build prints.
            const said = phrased(spineReport) + phrased(modelReport) + unreadableSkips(spineReport) + unreadableSkips(modelReport);
            const verdictOf = (report: ValidateReport): string => `${report.passed.includes(A06) ? 'PASS' : 'not PASS'} with ${report.failures.filter((f) => f.assertion === A06).length} failure(s)`;
            if (said !== 0) probes.push(`${opts.rigPath} [${profile}] ${label}: ${said} refusal line(s) or SKIP(s) on a page that reads`);
            else if (verdictOf(spineReport) !== verdictOf(reports[0].spine)) probes.push(`${opts.rigPath} [${profile}] ${label}: A06 ${verdictOf(spineReport)} where the pristine build is ${verdictOf(reports[0].spine)}`);
            else counts.tolerated++;
            continue;
          }
          if (profile === 'rig-play') counts.skipsUnreadable += unreadableSkips(spineReport);
          for (const [side, report] of [['validate()', spineReport], ['the model side', modelReport]] as const) {
            for (const name of moved) {
              const naming = report.failures.filter((f) => f.detail.includes(`"${name}"`)).map((f) => f.assertion.slice(0, 3));
              if (naming.length === 1 && naming[0] === 'A06' && phrased(report) === 1) counts.namedOnce++;
              else probes.push(`${opts.rigPath} [${profile}] ${label}: ${side} names "${name}" by [${naming.join('+') || 'nothing'}] with ${phrased(report)} A06 line(s) saying ${JSON.stringify(phrase)}, where one such file is A06's one line`);
            }
          }
        }
        // The plant: the comparison can fail — the pristine build's model lines against the first break's spine lines.
        if (linesOfCode(reports[0].model, A06).join('\n') !== linesOfCode(reports[2].spine, A06).join('\n')) plantDiffered = true;
      }
    }
    if (!plantDiffered) probes.push("the pristine build's A06 lines read the same as the broken build's, so the comparison measures nothing");
    probes.push(
      ...floorProbes(
        [
          [counts.compared, 1, `${counts.compared} report pair(s) compared`],
          [counts.tolerated, 1, `${counts.tolerated} readable build(s) read`],
          [counts.skipsUnreadable, 1, `${counts.skipsUnreadable} A19 SKIP(s) read`],
          [counts.namedOnce, 1, `${counts.namedOnce} page naming(s) read`],
        ],
        'and a comparison over nothing is not a comparison',
      ),
    );
    const held = probes.length === 0;
    say(
      code,
      held,
      probeDetail(
        held,
        probes,
        `${counts.compared} report pair(s) — ${fixtures.length} fixture(s) × ${VALIDATE_PROFILES.length} profile(s) × no page edited, ${legal[0]}, ${breaks.map(([label]) => label).join(', ')} — ` +
          `${counts.lines} line(s) of [A06 A17 A19] identical on both sides; ${counts.namedOnce} naming(s) of a broken page, each by A06's one line saying ${JSON.stringify(phrase)}; ` +
          `${counts.skipsUnreadable} A19 SKIP(s) pointing at A06 under rig-play; ${counts.tolerated} readable build(s) with no such line and no SKIP; ` +
          "the pristine build's A06 lines differ from the broken build's, so the comparison can fail",
      ),
      origin,
    );
  };
  {
    // The boundary the refusal stands on, read off the reader rather than a fixture: 1 is the smallest legal dimension.
    const one = pngProblem(encodePng(1, 1, new Uint8Array(4)), '1x1.png');
    const zero = pngProblem(encodePng(1, 1, new Uint8Array(4)).map((b, i) => (i >= 16 && i < 20 ? 0 : b)), '0x1.png');
    if (one !== null || zero === null) {
      say(
        'VF21_A_PAGE_WHOSE_IHDR_STATES_A_DIMENSION_OF_0_PRINTS_THE_SAME_LINES_ON_BOTH_SIDES_AND_A06_ALONE_NAMES_IT',
        false,
        `the reader's boundary is not at 1: a 1x1 PNG reads ${JSON.stringify(one)}, a 0x1 one ${JSON.stringify(zero)}`,
        'issue #1073',
      );
    } else {
      twinOfUnreadable(
        'VF21_A_PAGE_WHOSE_IHDR_STATES_A_DIMENSION_OF_0_PRINTS_THE_SAME_LINES_ON_BOTH_SIDES_AND_A06_ALONE_NAMES_IT',
        [
          ['the first page carrying a part with width 0', 'vf21_w0', zeroDimension(0)],
          ['the same with height 0', 'vf21_h0', zeroDimension(1)],
        ],
        ', where the format requires each dimension to be at least 1',
        ['the same page re-encoded whole', (png) => { const plate = decodePng(png); return encodePng(plate.width, plate.height, plate.data); }],
        "issue #1073: a page whose IHDR stated a dimension of 0 was read as a PNG of the wrong size, A06's grid sentence at 0.0000 and A19's \"not measured\" per region; the reader now refuses it and A19 SKIPs pointing at A06",
      );
    }
  }
  twinOfUnreadable(
    'VF22_A_PAGE_WHOSE_COMPRESSED_STREAM_IS_BROKEN_PRINTS_THE_SAME_LINES_ON_BOTH_SIDES_AND_A06_ALONE_NAMES_IT',
    [['the first page carrying a part with its stream broken past its first half', 'vf22_zlib', brokenStream]],
    'image data cannot be decoded: the decoder stops with "',
    ['the same stream re-cut into three IDAT chunks', streamInThreeIdats],
    "issue #1074: a page with an intact header over a broken stream passed A06 and was named only by A19's `threw: cannot decode PNG …`; A06 now names it in a sentence carrying the decoder's words, and A19 SKIPs",
  );

  // --- VF23: one set of inputs is one build of VF09's wherever its art was written, once it builds inside its own directory --
  // Two copies of the static probe stand for one probe written by two processes, each into a temp directory of its own —
  // which is what a shard's fixtures are. Built inside their own directories (`buildRootIn`), they are one key of `VF09`'s;
  // built from a temp directory beside the art, as the harness built before issue #1127, the same inputs are two.
  {
    const probes: string[] = [];
    const copies = [writeProbeRig(), writeProbeRig()];
    const keyOf = (outDir: string, rigPath: string, imagesDir: string): { key: string; atlasText: string } => {
      mkdirSync(outDir, { recursive: true });
      const built = compile({ rigPath, motionPath: staticMotionIn(imagesDir), outDir, imagesDir });
      return { key: familyBuildKey({ ...built, rig: built.rig }, modelDocument(built.model, built.skeletonText, built.atlasText)), atlasText: built.atlasText };
    };
    const inside = copies.map((dirs) => keyOf(join(buildRootIn(dirs.dir, 'rigc-vf23-'), 'spine'), dirs.rigPath, dirs.dir));
    const beside = copies.map((dirs) => keyOf(join(mkdtempSync(join(harnessTemp(), 'rigc-vf23-beside-')), 'spine'), dirs.rigPath, dirs.dir));
    const twice = [0, 1].map(() => keyOf(join(buildRootIn(copies[0].dir, 'rigc-vf23-twice-'), 'spine'), copies[0].rigPath, copies[0].dir));
    const distinct = (rows: ReadonlyArray<{ key: string }>): number => new Set(rows.map((row) => row.key)).size;
    const besidePage = firstPageLine(beside[0].atlasText);
    const insidePage = firstPageLine(inside[0].atlasText);
    if (distinct(inside) !== 1) probes.push(`the two copies built inside their own directories are ${distinct(inside)} key(s), not 1`);
    if (inside[0].atlasText !== inside[1].atlasText) probes.push('the two copies built inside their own directories wrote two atlas texts');
    if (distinct(twice) !== 1) probes.push(`one copy built into two directories under its own root is ${distinct(twice)} key(s), not 1`);
    if (distinct(beside) !== 2) probes.push(`the two copies built from a temp directory beside them are ${distinct(beside)} key(s), not 2, so nothing here shows the location moved the key`);
    if (!besidePage.includes(basename(copies[0].dir))) probes.push(`the beside build's page line ${JSON.stringify(besidePage)} does not name its copy's directory "${basename(copies[0].dir)}"`);
    const held = probes.length === 0;
    say(
      'VF23_ONE_SET_OF_INPUTS_IS_ONE_BUILD_OF_VF09S_WHEREVER_ITS_ART_WAS_WRITTEN',
      held,
      probeDetail(
        held,
        probes,
        `two copies of the static probe, each in a temp directory of its own as two processes write it: built inside their own directories, ${distinct(inside)} key and one atlas text (page ${JSON.stringify(insidePage)}); ` +
          `one copy built into two directories under its root, ${distinct(twice)} key; the same copies built from a temp directory beside them, ${distinct(beside)} keys, the page line naming the copy's directory`,
      ),
      "issue #1127: VF09 counts distinct builds by the texts it reads, and a page name is the art's path from the atlas — so a fixture built beside its own temp directory counted once per process that wrote it (407 in one process, 410 and 411 in two merges of the same tree). The key is held over two directories, and the old shape is built beside it to show the key can move",
    );
  }

  // --- TY36: no build this run recorded spells a harness temp directory, or climbs out of its pair's (issue #1127) --
  // Last in the suite, so it reads every build every suite before it fed the supplier check — the record VF09 counts.
  {
    const probes: string[] = [];
    const recorded = SUPPLIERS.recordedPlaces();
    const faulted = recorded.filter((row) => row.place.faults.length > 0);
    const fromCheckout = recorded.filter((row) => row.place.checkout > 0).length;
    probes.push(...firstFew(faulted.flatMap((row) => row.place.faults.map((fault) => `build ${row.key.slice(0, 16)}: ${fault}`)), 'path(s)'));
    // The plant: the static probe built from a sibling temp directory, the way the harness built a fixture before #1127.
    const planted = writeProbeRig();
    const siblingOut = join(mkdtempSync(join(harnessTemp(), 'rigc-ty36-sibling-')), 'spine');
    mkdirSync(siblingOut, { recursive: true });
    const plantedBuild = compile({ rigPath: planted.rigPath, motionPath: staticMotionIn(planted.dir), outDir: siblingOut, imagesDir: planted.dir });
    const plantedPlace = buildPlaceOf({ ...plantedBuild, atlasDir: siblingOut }, modelDocument(plantedBuild.model, plantedBuild.skeletonText, plantedBuild.atlasText));
    const named = plantedPlace.faults.filter((fault) => fault.includes(`"${basename(planted.dir)}"`));
    const climbed = plantedPlace.faults.filter((fault) => fault.includes("climbs out of the pair's temp directory"));
    if (named.length === 0) probes.push(`the plant built from a sibling temp directory was not named by its directory "${basename(planted.dir)}": [${plantedPlace.faults.join('; ') || 'nothing'}]`);
    if (climbed.length === 0) probes.push(`the plant's pages were not read as climbing out of its pair's temp directory: [${plantedPlace.faults.join('; ') || 'nothing'}]`);
    // The tolerance: the same probe built inside its own directory reads clean.
    const ownOut = join(buildRootIn(planted.dir, 'rigc-ty36-own-'), 'spine');
    mkdirSync(ownOut, { recursive: true });
    const ownBuild = compile({ rigPath: planted.rigPath, motionPath: staticMotionIn(planted.dir), outDir: ownOut, imagesDir: planted.dir });
    const ownPlace = buildPlaceOf({ ...ownBuild, atlasDir: ownOut }, modelDocument(ownBuild.model, ownBuild.skeletonText, ownBuild.atlasText));
    if (ownPlace.faults.length > 0) probes.push(`the same probe built inside its own directory was named: ${ownPlace.faults.join('; ')}`);
    probes.push(...floorProbes([[recorded.length - fromCheckout, 1, `${recorded.length - fromCheckout} recorded build(s) read art this run wrote`]], 'so nothing here read a build the harness placed'));
    const held = probes.length === 0;
    say(
      'TY36_NO_RECORDED_BUILD_SPELLS_A_HARNESS_TEMP_DIRECTORY_OR_CLIMBS_OUT_OF_ITS_PAIRS',
      held,
      probeDetail(
        held,
        probes,
        `${recorded.length} distinct build(s) the supplier check recorded — the builds VF09 counts — read for a path component of a harness temp directory in their page names, skeleton and document, ` +
          `and for a page or images path that leaves the pair's temp directory for another: none; ${fromCheckout} of them read art from the checkout (the gallery and the corpus, which no build writes into, so their paths spell the checkout's location — the same in every process on one machine); ` +
          `the probe built from a sibling temp directory is named by its directory and as climbing out (${plantedPlace.faults.length} path(s)), and built inside its own directory reads clean`,
        (count) => `${count} thing(s) the recorded builds' paths did:`,
      ),
      "issue #1127: a build placed beside its art's temp directory wrote that directory's name into its page names, its skeleton.images and its document, so VF09's count of distinct builds moved with the process that counted it; every build site now lands inside its art's directory, and this reads every recorded build for the name",
    );
  }

  return bad;
}
