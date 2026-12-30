#!/usr/bin/env bun
import {
  RunTally,
  SHARDS_BASE_PATH,
  type ShardsBase,
  readShardsBase,
  shardPlan,
  shardsBaseText,
  selftestSource,
  shardDocument,
  mergedTallyDocument,
  shardVerdict,
  readShardDocuments,
  mergeRefusals,
  MergeReplay,
  originDurationFaults,
  replayFaults,
  mergedRunLine,
  mergedCeilingFaults,
  childrenFiguresText,
  writtenChildren,
  childrenFiguresOf,
  mergedChildrenBase,
  onlyRefusal,
  partialVerdict,
} from './selftest/harness/run-tally.ts';
import { checkTallyMemory } from './selftest/harness/tally-memory.ts';
import { checkTallyShards } from './selftest/harness/tally-shards.ts';
import { checkTallyTemp } from './selftest/harness/tally-temp.ts';
import { allocateUnitWork, type ParallelUnit, type UnitResult } from './selftest/harness/unit-probe.ts';
import { checkTallyCases } from './selftest/harness/tally-controls.ts';
import { runPackerSuite, type AnchorRow, type AnchorUnitSpec } from './selftest/suites/packer.ts';
import { meshCompareUnitWork, runMeshCompareSuite } from './selftest/suites/mesh-compare.ts';
import { runDiffSuite } from './selftest/suites/diff.ts';
import { runPartialRunSuite } from './selftest/suites/partial-run.ts';
import { runRenderHashesSuite } from './selftest/suites/render-hashes.ts';
import { runSamplingSuite } from './selftest/suites/bilinear-sampling.ts';
import { runCopyImagesSuite } from './selftest/suites/copy-images.ts';
import { runRepackSuite } from './selftest/suites/repack.ts';
import { runMeshCheckSuite } from './selftest/suites/mesh-check.ts';
import { runMeshQualitySuite } from './selftest/suites/mesh-quality.ts';
import { runMeshSplitSuite } from './selftest/suites/mesh-split.ts';
import { runSetupMesh1538Suite } from './selftest/suites/setup-mesh.ts';
import { runAtlasReaderSuite } from './selftest/suites/atlas-reader.ts';
import { runContourMeshSuite } from './selftest/suites/contour-mesh.ts';
import { runMeshOutlineSuite } from './selftest/suites/mesh-outline.ts';
import { runMeshSuite } from './selftest/suites/mesh-rasteriser.ts';
import { runSegmentsMeshSuite } from './selftest/suites/segments-mesh.ts';
import { checkVerdictSuppliers } from './selftest/harness/verdict-suppliers.ts';
import { VERDICT_GUTTER, gutterWord, caseName, tallyFaults } from './selftest/harness/tally-cases.ts';
import {
  megabytes,
  heaviestLines,
  heaviestHeading,
  rssGrowthLines,
  rssGrowthHeading,
  heapGrowthLines,
  heapGrowthHeading,
  MEMORY_BASE_PATH,
  type MemoryBaseEntry,
  memoryRuntimeName,
  memoryRowOf,
  readMemoryBase,
  memoryBaseText,
  highWaterOf,
  childrenHighWaterOf,
  childrenCeiling,
  memoryCeiling,
} from './selftest/harness/tally-resources.ts';
import { runIngestSuite } from './selftest/suites/ingest.ts';
import { runPoseOracleSuite } from './selftest/suites/pose-oracle.ts';
import { runGenerationSuite } from './selftest/suites/generation.ts';
import { reportCase } from './selftest/support/report.ts';
import { SYSTEM_TEMP, configureHarnessTemp } from './selftest/support/harness-temp.ts';
import { STALE_ROOT_AGE_HOURS, sweepStaleRoots } from './selftest/support/stale-roots.ts';
import { SUPPLIERS, initializeSupplierJournal } from './selftest/support/supplier-journal.ts';
import { initializeSeededDraws } from './selftest/support/seeded-draws.ts';
import { runSeededRandomSuite } from './selftest/suites/seeded-random.ts';
import { MUTANTS, ARTICULATED_MUTANTS, CONTAINED_MUTANTS } from './selftest/harness/fixture-mutants.ts';
import { initializeLegacyFixtures, OVERLAY, ARTICULATED, CONTAINED, optsForFixture } from './selftest/support/legacy-fixtures.ts';
import { runPhysicsOffSuite } from './selftest_physics_off.ts';
import { runSlotSuite } from './selftest/suites/slot-attribution.ts';
import { runMeshRungSuite } from './selftest/suites/mesh-rung.ts';
import { runBuildRefusalSuite } from './selftest/suites/build-refusals.ts';
import { runErrorAttributionSuite } from './selftest/suites/error-attribution.ts';
import { runPhysicsParameters1541Suite } from './selftest/suites/physics-parameters.ts';
import { runLegStopSuite } from './selftest/suites/leg-stop.ts';
import { runInspectSuite } from './selftest/suites/inspect.ts';
import { runFoldsSuite } from './selftest/suites/folds.ts';
import { runPassThroughSuite } from './selftest/suites/pass-through.ts';
import { runRenderViewportSuite } from './selftest/suites/render-viewport.ts';
import { runAngleRangeSuite } from './selftest/suites/angle-range.ts';
import { runRenderNamingSuite } from './selftest/suites/render-naming.ts';
import { runModelBonesSuite } from './selftest/suites/model-bones.ts';
import { runModelVerticesSuite } from './selftest/suites/model-vertices.ts';
import { runModelRecordsSuite } from './selftest/suites/model-records.ts';
import { runModelDocumentSuite } from './selftest/suites/model-document.ts';
import { runModelAtlasSuite } from './selftest/suites/model-atlas.ts';
import { runModelAnimationsSuite } from './selftest/suites/model-animations.ts';
import { runPoseSuite } from './selftest/suites/pose.ts';
import { runRuntimePoserSuite } from './selftest/suites/runtime-poser.ts';
import { runParallaxSuite } from './selftest_parallax.ts';
import { runExtremesSuite } from './selftest_extremes.ts';
import { runTextureScaleSuite } from './selftest_texture_scale.ts';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { selftestPopulationFaults } from './scripts/selftest_population.ts';
import { type Fixture } from './fixtures/public.ts';
import { initializeCoreSuite, runCoreSuite } from './selftest/suites/core.ts';
import { runDeformCoreSuite } from './selftest/suites/deform-core.ts';
import { runDeformReportSuite } from './selftest/suites/deform-report.ts';
import { runDeformTransformSuite } from './selftest/suites/deform-transform.ts';
import { runDeformWindingSuite } from './selftest/suites/deform-winding.ts';
import { runGeometryExportSuite } from './selftest/suites/geometry-export.ts';
import { runLeverSuite } from './selftest/suites/lever.ts';
import { runLoopSeamSuite } from './selftest/suites/loop-seam.ts';
import { runPngDeflateSuite } from './selftest/suites/png-deflate.ts';
import { runPngTransparencySuite } from './selftest/suites/png-transparency.ts';
import { runPolygonSuite } from './selftest/suites/polygon.ts';
import { runRenderEnvironmentSuite } from './selftest/suites/render-environment.ts';
import { runRenderPhysicsSuite } from './selftest/suites/render-physics.ts';
import { runRenderPrerollSuite } from './selftest/suites/render-preroll.ts';
import { runSeamSuite } from './selftest/suites/seam.ts';
import { runSeeItSuite } from './selftest/suites/see-it.ts';
import { runSheetSuite } from './selftest/suites/sheet.ts';
import { runWeightOrderSuite } from './selftest/suites/weight-order.ts';
import { runWhirlSuite } from './selftest/suites/whirl.ts';
import { runBoneDistSuite } from './selftest/suites/bonedist.ts';
import { runCheckSuite } from './selftest/suites/check.ts';
import { runShippedDocSuite } from './selftest/suites/shipped-doc.ts';
import { runGuideSuite } from './selftest/suites/guide.ts';
import { BUN_YAML, runCurrencySuite } from './selftest/suites/currency.ts';
import { runSkillSurfaceSuite } from './selftest/suites/agent-skill.ts';
import { runGalleryTranscriptSuite } from './selftest/suites/gallery-transcript.ts';
import { runSliderReaderSuite } from './selftest/suites/slider-reader.ts';
import { runDocScriptSuite } from './selftest/suites/doc-script.ts';
import { runDocsQuoteSuite } from './selftest/suites/docs-transcript.ts';
import { runBallotSuite } from './selftest/suites/ballot.ts';
import { runChainFitSuite } from './selftest/suites/chainfit.ts';
import { runGallerySuite } from './selftest/suites/gallery-example.ts';
import { runGateHelperSuite } from './selftest/suites/gate-helper.ts';
import { runGroupMemberSuite } from './selftest/suites/group-member.ts';
import { runLocalAdjustContextSuite } from './selftest/suites/local-adjust-context.ts';
import { runMotionParseSuite } from './selftest/suites/motion-parse.ts';
import { RIG_MUTANTS, runRigSuite } from './selftest/suites/rig-spec.ts';
import { runStaticRigSuite } from './selftest/suites/static-rig.ts';
import { runDrawOrderSuite } from './selftest/suites/draw-order.ts';
import { runKeyTimeSuite } from './selftest/suites/key-time.ts';
import { runEventSuite } from './selftest/suites/event.ts';
import { runConstraintAndDeformSuite } from './selftest/suites/constraint-deform.ts';
import { runHoldCurveSuite } from './selftest/suites/hold-curve.ts';
import { runPathAndSliderSuite } from './selftest/suites/path-slider.ts';
import { runEditorRoundtripSuite } from './selftest/suites/editor-roundtrip.ts';
import { runEmitHashesSuite } from './selftest/suites/emit-hashes.ts';
import { runSuite, type Suite } from './selftest/support/legacy-fixture-rows.ts';
import { runCutsSuite } from './selftest/suites/registered-cut.ts';
import { runCliSuite } from './selftest/suites/cli.ts';
import { runLauncherSuite } from './selftest/suites/bin-launcher.ts';
import { readHarnessArguments, type HarnessFlag } from './selftest/harness/arguments.ts';
import { checkHarnessFlags } from './selftest/harness/flag-controls.ts';
import {
  inParallel as runParallel, maxRssScale, PROCESS_RESOURCE_USAGE, UNIT_DRIVER, CALIBRATION_BYTES, spawnMaxRssScale,
} from './selftest/harness/parallel.ts';
import {
  type SelftestUnitSpec, selftestUnitWork, inUnits as runAnchorUnits, unitValues, coreUnitWork, coreUnitWorker,
  findTallySuiteFunction,
  LATER_KINDS,
  LATER_WORDS,
  corpusCaseVerdict,
  corpusHoleLines,
  CORE_CORPUS_CASES,
  CORE_UNITS,
  CORE_UNITS_HEAVIEST_FIRST,
  CORE_UNIT_LISTS,
  coreUnitBatch,
  runStates,
  WALK_MODULES,
  BONE_POSER_MODULE,
  sameLeaves,
  NOSKIN_SEED_ATLAS,
  corpusControlOrder,
  coreSuiteSourcePlant,
  coreCorpusReading,
  ROW_FORMING,
  TRANSCRIPTION_CLAIMS,
  ADDITIVE_SEED_ATLAS,
} from './selftest/harness/core-units.ts';

/**
 * Every argument the harness takes (issue #1174). An argument no row claims is
 * refused by name before anything runs: it used to be ignored, and ignored
 * meant "run everything" — `bun selftest.ts --help` started a full run.
 *
 * 🔒 The table and the readers cannot disagree without the process saying so:
 * a reader names its flag through `readerOf`, which refuses a spelling with no
 * row, and before the claim pass every row must have been named by a reader
 * (`--help` and `-h` by the claim pass, which is theirs). `--help` prints
 * `flagTableText()`, a refusal prints it on stderr, and CONTRIBUTING.md carries
 * the same text; `TY45` holds all three.
 */
const HARNESS_FLAGS: readonly HarnessFlag[] = [
  { spelling: '--only', values: '<suite>[,<suite>…]', arity: 'one', environment: '', passedBy: 'caller', meaning: 'a PARTIAL run of the named suites: exits 2 when green, never a verdict' },
  { spelling: '--cuts', values: '<cuts.json>', arity: 'one', environment: 'RIGC_CUTS', passedBy: 'caller', meaning: 'adds a suite that compiles and gates every cut in that table' },
  { spelling: '--shard', values: '<i>/<n>', arity: 'one', environment: 'RIGC_SHARD', passedBy: 'caller', meaning: 'runs the suites dealt to shard i of n: exits 2 when green, never a verdict' },
  { spelling: '--tally-out', values: '<file>', arity: 'one', environment: 'RIGC_TALLY_OUT', passedBy: 'caller', meaning: "with --shard: the shard's tally document, which --merge reads; with --merge: the merged run's, which a publish reads" },
  { spelling: '--merge', values: '<file>…', arity: 'one or more', environment: '', passedBy: 'caller', meaning: "every shard's tally document merged: the verdict" },
  { spelling: '--shards-base', values: '[<file>]', arity: 'optional', environment: '', passedBy: 'caller', meaning: 'with --merge: a green merge writes the durations base, to <file> or over the tracked one' },
  { spelling: '--memory-base', values: '', arity: 'none', environment: '', passedBy: 'caller', meaning: "a green one-process full run writes its platform and Bun line's row of the memory base" },
  { spelling: '--memory-base-children', values: '[<file>]', arity: 'optional', environment: '', passedBy: 'caller', meaning: "with --merge: a green merge writes the children's half of the memory base" },
  { spelling: '--reset-children-base', values: '', arity: 'none', environment: '', passedBy: 'caller', meaning: "lets a writer of the children's figures move a tracked one, up or down, or replace them read at another --jobs" },
  { spelling: '--jobs', values: '<n>', arity: 'one', environment: 'RIGC_JOBS', passedBy: 'caller', meaning: "how many of a suite's independent units run at once; the machine's cores by default" },
  { spelling: '--keep-temp', values: '', arity: 'none', environment: 'RIGC_KEEP_TEMP', passedBy: 'caller', meaning: "keeps this process's temp root and names it on stderr" },
  { spelling: '--help', values: '', arity: 'none', environment: '', passedBy: 'caller', meaning: 'prints this table on stdout and exits 0, before anything is made or swept' },
  { spelling: '-h', values: '', arity: 'none', environment: '', passedBy: 'caller', meaning: 'the same as --help' },
  { spelling: '--unit', values: '<spec.json> <out.json>', arity: 'two', environment: '', passedBy: 'parent', meaning: 'this process is one unit a suite handed out; runs no suite' },
];

const readers = readHarnessArguments(HARNESS_FLAGS);
const {
  CUTS, ONLY, WRITE_MEMORY_BASE, SHARD, TALLY_OUT, MERGE, WRITE_SHARDS_BASE,
  WRITE_CHILDREN_BASE, RESET_CHILDREN_BASE, JOBS, UNIT, KEEP_TEMP,
  FLAGS_READ, readerOf, flagTableText, unclaimedArguments, unclaimedLine,
  parseShardSpec, parseJobs, parseKeepTemp, HELP_HEADER,
} = readers;

/**
 * The claim pass (issue #1174), after every reader and before the stale-root
 * sweep and the temp root: what the readers accepted is walked by the table,
 * and an argument it does not claim is refused by name, exit 2 — the run
 * measured nothing — with the table on stderr. `--help` or `-h` on a line with
 * nothing unclaimed prints the table on stdout and exits 0, as `rigc --help`
 * prints its usage on stdout and exits 0 while `rigc <unknown>` prints it on
 * stderr and exits 2. An unclaimed argument beside `--help` is still refused:
 * the refusal carries the same table, and its exit says the line was wrong.
 *
 * Readers first so that each keeps its own refusal: `--keep-temps` is
 * `parseKeepTemp`'s to name, `--only` with no value `readOnlyList`'s.
 */
{
  // `--help` and `-h` are the claim pass's own rows; every other row a reader above has named.
  const help = [readerOf('--help').spelling, readerOf('-h').spelling];
  const unread = HARNESS_FLAGS.filter((flag) => !FLAGS_READ.has(flag.spelling)).map((flag) => flag.spelling);
  if (unread.length > 0) {
    console.error(`selftest: HARNESS_FLAGS has a row no reader reads: ${unread.join(', ')}; remove the row, or read the flag through readerOf`);
    process.exit(2);
  }
  const argv = process.argv.slice(2);
  const unclaimed = unclaimedArguments(argv);
  if (unclaimed.length > 0) {
    for (const entry of unclaimed) console.error(unclaimedLine(entry));
    console.error(`selftest: nothing was run. The arguments it takes:\n${flagTableText()}`);
    process.exit(2);
  }
  if (argv.some((arg) => help.includes(arg))) {
    console.log(`${HELP_HEADER}\n${flagTableText()}`);
    process.exit(0);
  }
}

configureHarnessTemp(KEEP_TEMP, tmpdir());

// Issue #1156: the one sweeper per run is a process that is not a `--unit`
// child — a unit is a share of its parent's run, and the parent has swept.
// Before the root exists, so a run never judges its own; on stderr, so stdout
// is the same text whatever `tmpdir()` held (`TY28`, `TY33`); silent when
// nothing was stale.
if (UNIT === null) {
  const swept = sweepStaleRoots(SYSTEM_TEMP, Date.now(), STALE_ROOT_AGE_HOURS * 3600 * 1000);
  if (swept.removed.length > 0) {
    console.error(
      `selftest: removed ${swept.removed.length} rigc-selftest- root(s) untouched for more than ${STALE_ROOT_AGE_HOURS} h from ${SYSTEM_TEMP}, ` +
        `${(swept.bytes / 1048576).toFixed(1)} MB of files, left by runs killed by a signal`,
    );
  }
  for (const failure of swept.failed) console.error(`selftest: could not remove a stale rigc-selftest- root, ${failure}`);
}

initializeLegacyFixtures();

initializeSupplierJournal();

initializeSeededDraws();

const SUITES: Suite[] = [
  { name: OVERLAY.rig, opts: optsForFixture(OVERLAY), mutants: MUTANTS },
  { name: ARTICULATED.rig, opts: optsForFixture(ARTICULATED), mutants: ARTICULATED_MUTANTS },
  { name: `${CONTAINED.rig} (contained cut)`, opts: optsForFixture(CONTAINED), mutants: CONTAINED_MUTANTS },
];

const PACK_FIXTURES: ReadonlyArray<readonly [string, Fixture]> = [
  ['overlay', OVERLAY],
  ['articulated', ARTICULATED],
  ['contained', CONTAINED],
];

function inParallel(units: readonly ParallelUnit[], jobs = JOBS, driverSource = UNIT_DRIVER): UnitResult[] {
  return runParallel(units, jobs, driverSource);
}

function inUnits(specs: readonly AnchorUnitSpec[], jobs = JOBS): AnchorRow[] {
  return runAnchorUnits(specs, jobs);
}

function runRunTallySuite(live: RunTally): number {
  console.log("\n── the run's own tally of itself (issue #439) ──");
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  checkTallyCases(live, import.meta.dir, say, {
    corpusCaseVerdict, corpusHoleLines, CORE_CORPUS_CASES, coreSuiteSourcePlant, coreCorpusReading, findTallySuiteFunction,
  });

  checkTallyMemory(live, say, {
    JOBS, unitValues, maxRssScale, PROCESS_RESOURCE_USAGE, UNIT_DRIVER, inParallel, CALIBRATION_BYTES, spawnMaxRssScale,
  });
  checkTallyShards(say, { JOBS, parseShardSpec, parseJobs, inParallel });
  checkTallyTemp(say, parseKeepTemp);

  checkHarnessFlags(HARNESS_FLAGS, readers, say);

  return bad;
}

function runVerdictSuppliersSuite(): number {
  return checkVerdictSuppliers(ONLY);
}

function main(): void {
  // `--unit` (issue #1128): this process is one of `inUnits`' units — it runs the
  // one unit its spec names, writes the value, and runs no suite.
  if (UNIT !== null) {
    const spec = JSON.parse(readFileSync(UNIT.input, 'utf8')) as SelftestUnitSpec;
    writeFileSync(
      UNIT.output,
      JSON.stringify(
        spec.kind === 'core'
          ? coreUnitWork(spec.input)
          : spec.kind === 'core-worker'
            ? coreUnitWorker(spec)
            : spec.kind === 'mesh-compare'
              ? meshCompareUnitWork(spec.unit, { JOBS, unitValues, runStates })
              : spec.kind === 'ty40-allocate'
                ? allocateUnitWork(spec)
                : selftestUnitWork(spec),
      ),
    );
    return;
  }
  let breaks = 0;
  let tolerances = 0;
  // Every case that actually looked at something, counted off the lines the
  // suites print rather than restated here (issue #439 — see `RunTally` above).
  //
  // ⚠️ This used to be one hand-written number per suite, summed. It was wrong
  // in seventeen places when it was replaced, and one suite had been left out of
  // it altogether. That is invisible by construction: a floor five cases below
  // the truth still fires, so the drift is silent, and silent in the direction
  // of weakening the only thing standing between a vacuous run and a green one.
  // The floor is now one per suite and it is checked by `tallyFaults`.
  const tally = new RunTally(ONLY);
  tally.timed = true;
  tally.collects = true;
  // 🧩 Issue #1116: a shard records each suite's share of the run state; a merge
  // reads the shards' documents, refuses a set that is not one run, and replays.
  const source = SHARD !== null || MERGE !== null ? selftestSource() : '';
  if (SHARD !== null) {
    tally.shard = SHARD;
    tally.states = runStates();
    // Issue #1128: dealt longest-first over the tracked durations base; a suite it lacks, round-robin.
    tally.plan = shardPlan(readShardsBase(import.meta.dir), SHARD.n);
  }
  if (MERGE !== null) {
    const read = readShardDocuments(MERGE);
    const refusals = [...read.refusals, ...(read.refusals.length === 0 ? mergeRefusals(read.given, source) : [])];
    if (refusals.length > 0) {
      console.error(`rigc selftest: --merge refused ${MERGE.length} document(s) — they are not one run's shards:`);
      for (const refusal of refusals) console.error(`  ${refusal}`);
      process.exit(2);
    }
    const replay = new MergeReplay(read.given, true);
    tally.replay = replay;
    tally.states = runStates();
    for (const doc of replay.docs) tally.absorbOutside(doc.outside);
    replay.docs.forEach((doc, from) => {
      const fails = doc.run.reduce((sum, record) => sum + record.block.fails, 0);
      const cases = doc.run.reduce((sum, record) => sum + record.block.controls, 0);
      console.log(
        `merge: ${replay.label(from)} — ${basename(replay.files[from])}: ${doc.run.length} suite(s) run over ${cases} case line(s), ` +
          `${fails} FAIL, wall ${doc.wallSeconds.toFixed(1)} s, final rss ${doc.finalRss} MB, high-water ${doc.highWater} MB, exit ${doc.exit} (${doc.platform}, bun ${doc.bun})`,
      );
    });
  }
  const printLine = console.log;
  console.log = (...args: unknown[]): void => {
    const line = args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' ');
    tally.observe(line);
    // The supplier check attributes what it found to the case the call was made for: the next case line printed.
    const word = gutterWord(line);
    const name = word !== null && VERDICT_GUTTER.includes(word) ? caseName(line) : null;
    if (name !== null) SUPPLIERS.caseLine(name);
    printLine(...args);
  };
  for (const suite of SUITES) {
    tally.of(suite.name, () => runSuite(suite));
    for (const mutant of suite.mutants) {
      if (mutant.expect === null) tolerances++;
      else breaks++;
    }
  }
  tally.of('rig-spec', runRigSuite);
  tally.of('static-rig', runStaticRigSuite);
  tally.of('png-transparency', runPngTransparencySuite);
  tally.of('png-deflate', runPngDeflateSuite);
  tally.of('draw-order', runDrawOrderSuite);
  tally.of('key-time', runKeyTimeSuite);
  tally.of('event', runEventSuite);
  tally.of('constraint-deform', runConstraintAndDeformSuite);
  tally.of('hold-curve', runHoldCurveSuite);
  tally.of('path-slider', runPathAndSliderSuite);
  tally.of('polygon', runPolygonSuite);
  tally.of('contour-mesh', runContourMeshSuite);
  tally.of('segments-mesh', runSegmentsMeshSuite);
  tally.of('deform-winding', runDeformWindingSuite);
  tally.of('deform-transform', runDeformTransformSuite);
  tally.of('weight-order', runWeightOrderSuite);
  tally.of('deform-report', runDeformReportSuite);
  tally.of('group-member', runGroupMemberSuite);
  tally.of('mesh-rasteriser', runMeshSuite);
  tally.of('mesh-outline', runMeshOutlineSuite);
  tally.of('mesh-quality', runMeshQualitySuite);
  tally.of('mesh-compare', () => runMeshCompareSuite({ JOBS, unitValues, runStates }));
  // The corpus-dependent suites hand back `null` when their fixtures are absent,
  // which is how they tell the tally they did not run: the floor then requires
  // that they said so out loud instead of requiring cases they could not take.
  const ranIt = (value: number | null): boolean => value !== null;
  const meshRungBad = tally.of('mesh-rung', runMeshRungSuite, { ran: ranIt });
  const meshCheckBad = tally.of('mesh-check', runMeshCheckSuite, { ran: ranIt });
  tally.of('slot-attribution', runSlotSuite);
  tally.of('error-attribution', runErrorAttributionSuite);
  const motion = tally.of('motion-parse', runMotionParseSuite, { failures: (value) => value.failures });
  tally.of('cli', runCliSuite);
  tally.of('build-refusals', runBuildRefusalSuite);
  const launcherBad = tally.of('bin-launcher', runLauncherSuite, { ran: ranIt });
  tally.of('editor-roundtrip', runEditorRoundtripSuite);
  tally.of('shipped-doc', runShippedDocSuite);
  tally.of('agent-skill', runSkillSurfaceSuite);
  tally.of('guide', runGuideSuite);
  tally.of('currency', runCurrencySuite);
  tally.of('gallery-transcript', runGalleryTranscriptSuite);
  const docsQuotes = tally.of('docs-transcript', runDocsQuoteSuite, { failures: (value) => value.failures });
  tally.of('doc-script', runDocScriptSuite);
  tally.of('see-it', runSeeItSuite);
  tally.of('geometry-export', runGeometryExportSuite);
  tally.of('inspect', runInspectSuite);
  tally.of('folds', runFoldsSuite);
  tally.of('pass-through', runPassThroughSuite);
  tally.of('seam', runSeamSuite);
  tally.of('parallax', () => runParallaxSuite(reportCase));
  tally.of('extremes', () => runExtremesSuite(reportCase));
  tally.of('texture-scale', () => runTextureScaleSuite(reportCase));
  tally.of('whirl', runWhirlSuite);
  tally.of('render-viewport', runRenderViewportSuite);
  tally.of('angle-range', runAngleRangeSuite);
  tally.of('render-naming', runRenderNamingSuite);
  tally.of('leg-stop', runLegStopSuite);
  tally.of('lever', runLeverSuite);
  tally.of('mesh-split', runMeshSplitSuite);
  tally.of('pose', runPoseSuite);
  tally.of('pose-oracle', runPoseOracleSuite);
  tally.of('core', runCoreSuite);
  tally.of('local-adjust-context', runLocalAdjustContextSuite);
  const emitHashesBad = tally.of('emit-hashes', runEmitHashesSuite, { ran: ranIt });
  const renderHashesBad = tally.of('render-hashes', () => runRenderHashesSuite(inParallel, JOBS), { ran: ranIt });
  tally.of('deform-core', runDeformCoreSuite, { ran: ranIt });
  tally.of('seeded-random', runSeededRandomSuite, { whole: true });
  const modelBones = tally.of('model-bones', runModelBonesSuite, { failures: (value) => value.failures });
  const modelVertices = tally.of('model-vertices', runModelVerticesSuite, { failures: (value) => value.failures });
  const modelRecords = tally.of('model-records', runModelRecordsSuite, { failures: (value) => value.failures });
  const modelAnimations = tally.of('model-animations', runModelAnimationsSuite, { failures: (value) => value.failures });
  const modelDocumentRun = tally.of('model-document', runModelDocumentSuite, { failures: (value) => value.failures });
  tally.of('model-atlas', runModelAtlasSuite);
  tally.of('chainfit', runChainFitSuite);
  tally.of('ballot', runBallotSuite);
  tally.of('copy-images', runCopyImagesSuite);
  tally.of('bilinear-sampling', runSamplingSuite);
  tally.of('packer', () => runPackerSuite({ OVERLAY, ARTICULATED, PACK_FIXTURES, inUnits, selftestUnitWork }));
  tally.of('repack', runRepackSuite);
  const atlasReaderBad = tally.of('atlas-reader', runAtlasReaderSuite, { ran: ranIt });
  const diffBad = tally.of('diff', () => runDiffSuite(tally), { ran: ranIt });
  const boneDistBad = tally.of('bonedist', runBoneDistSuite, { ran: ranIt });
  const checkBad = tally.of('check', runCheckSuite, { ran: ranIt });
  tally.of('slider-reader', runSliderReaderSuite);
  tally.of('generation', runGenerationSuite);
  tally.of('ingest', runIngestSuite);
  tally.of('loop-seam', runLoopSeamSuite);
  tally.of('render-environment', runRenderEnvironmentSuite);
  tally.of('render-preroll', runRenderPrerollSuite);
  tally.of('render-physics-off', () => runPhysicsOffSuite(reportCase));
  tally.of('render-physics', runRenderPhysicsSuite);
  tally.of('sheet', runSheetSuite);
  tally.of('run-tally', () => runRunTallySuite(tally), { live: true, whole: true });
  tally.of('partial-run', () => runPartialRunSuite(tally, { RunTally, tallyFaults, onlyRefusal, partialVerdict }));
  tally.of('gate-helper', runGateHelperSuite);
  tally.of('setup-mesh', runSetupMesh1538Suite);
  tally.of('physics-parameters', runPhysicsParameters1541Suite);
  tally.of('runtime-poser', runRuntimePoserSuite);
  const gallery = tally.of('gallery-example', runGallerySuite, {
    ran: (value) => value.examples > 0,
    failures: (value) => value.failures,
  });
  const cuts = tally.of('registered-cut', () => runCutsSuite(CUTS), { ran: (value) => value.cuts > 0, failures: (value) => value.failures });
  // Last, because it reads what the supplier check saw across every suite before it (issue #1025).
  tally.of('verdict-suppliers', runVerdictSuppliersSuite, { whole: true });
  console.log = printLine;
  if (tally.replay !== null && tally.registered.length !== tally.replay.registered.length) {
    tally.replay.refuse(`this merge registers ${tally.registered.length} suite(s) and the shards registered ${tally.replay.registered.length}`);
  }
  // A shard's document, written on every way a shard ends: a merge reads its
  // floor faults and its exit, so a shard that cannot account for itself still
  // says so to the merge rather than leaving a hole the merge would name as missing.
  const writeShard = (exit: number, faults: readonly string[], wall: number): void => {
    if (tally.shard === null || TALLY_OUT === null) return;
    const doc = shardDocument(tally, tally.shard, source, wall, megabytes(process.memoryUsage().rss), faults, exit, JOBS);
    mkdirSync(dirname(TALLY_OUT), { recursive: true });
    writeFileSync(TALLY_OUT, `${JSON.stringify(doc)}\n`);
    console.log(`selftest: wrote ${TALLY_OUT}: shard ${tally.shard.i}/${tally.shard.n}, ${doc.run.length} suite(s) run, exit ${exit}`);
  };
  // The merged run's document (issue #1249), written on every way a merge that
  // read its documents ends, with the exit it ends on: the publish reads the
  // exit, so a red merge says so in the file rather than leaving no file.
  const writeMerged = (exit: number): void => {
    if (tally.replay === null || TALLY_OUT === null) return;
    const doc = mergedTallyDocument(tally, tally.replay, source, exit);
    mkdirSync(dirname(TALLY_OUT), { recursive: true });
    writeFileSync(TALLY_OUT, `${JSON.stringify(doc, null, 1)}\n`);
    console.log(`selftest: wrote ${TALLY_OUT}: the merge of ${doc.shards.length} shard(s) at ${String(doc.commit)}, ${doc.suites.length} suite(s) over ${doc.cases} case line(s), exit ${exit}`);
  };

  // A name `--only` gave that no `tally.of` above registers (issue #937). Read
  // off the calls that just ran rather than off a list kept beside them.
  const refused = onlyRefusal(tally);
  if (refused !== null) {
    for (const line of refused.lines) console.error(line);
    process.exit(refused.code);
  }
  console.log('');
  // 🔒 The derivation before anything read off it. Every clause below is a way
  // this run could stop covering what its summary says it covers while still
  // printing green: a suite that ran and measured nothing, a suite call nobody
  // wrapped, a section opened twice or not at all, a gutter word the scan does
  // not recognise, a scan that matched nothing. `runRunTallySuite` plants each.
  const wallSeconds = performance.now() / 1000;
  const floorFaults = [
    ...tallyFaults(tally.everyBlock, tally.gutter, tally.total, tally.parts),
    // Per process on a merge (issue #1116): each shard's suites against its own wall.
    ...originDurationFaults(tally, wallSeconds),
    ...(tally.replay === null ? [] : replayFaults(tally.replay)),
  ];
  if (SHARD === null && tally.skipped.length === 0) {
    // A full verdict accounts for the runner's actual registration and every
    // harness source it claims. A shard leaves this check to its merge.
    try {
      floorFaults.push(...selftestPopulationFaults(import.meta.dir, tally.registered));
    } catch (error) {
      floorFaults.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (floorFaults.length > 0) {
    console.error('rigc selftest: this run cannot account for itself — that is not a pass, it is an empty gate');
    for (const fault of floorFaults) console.error(`  ${fault}`);
    writeShard(2, floorFaults, wallSeconds);
    writeMerged(2);
    process.exit(2);
  }
  // ⏱️ Where the time went (issue #1116), before the verdict line so a red or
  // partial run carries it too. The overhead is the run's wall time less every
  // suite's own: module load, fixture generation and the harness between calls.
  const timedSum = [...tally.seconds.values()].reduce((sum, s) => sum + s, 0);
  // 🧮 Read once: the figure the run line prints is the figure the ceiling holds.
  const finalRss = megabytes(process.memoryUsage().rss);
  console.log(heaviestHeading(tally.seconds));
  for (const line of heaviestLines(tally.seconds)) console.log(line);
  console.log(rssGrowthHeading(tally.rss));
  for (const line of rssGrowthLines(tally.rss)) console.log(line);
  console.log(heapGrowthHeading(tally.rss));
  for (const line of heapGrowthLines(tally.rss)) console.log(line);
  console.log(
    tally.replay !== null
      ? mergedRunLine(tally, tally.replay, wallSeconds, finalRss)
      : `the run: ${wallSeconds.toFixed(1)} s of wall time, ${timedSum.toFixed(1)} s of it inside the ${tally.seconds.size} ` +
          `suite(s) timed and ${(wallSeconds - timedSum).toFixed(1)} s of harness overhead outside every suite; ` +
          `the process ended at rss ${finalRss} MB`,
  );
  // 🔒 The verdict, off the same blocks the floor above just reconciled against
  // the log (issue #533). There is no second sum to keep in step with this one:
  // a suite is counted where it is wrapped, or it is not counted at all, and
  // the number it is counted for has just been held to the FAIL lines it
  // printed. Before this it was a `bad +=` at every call site — one chance per
  // suite to drop that suite's failures into a green run, none of them
  // checkable, because a sum that is too low is a sum that still adds up.
  // ⚠️ A run with `--only` that skipped anything leaves here, before the summary
  // reads a single value a suite handed back — which is what makes the skipped
  // suites' missing values safe (see `RunTally.of`) — and never with exit 0.
  const partial = partialVerdict(tally) ?? shardVerdict(tally);
  if (partial !== null) {
    writeShard(partial.code, [], wallSeconds);
    for (const line of partial.lines) console.error(line);
    process.exit(partial.code);
  }
  const bad = tally.failures;
  if (bad > 0) {
    // A merge names each red where it was found: the shard and its FAIL lines,
    // which that shard's log carries with their detail (issue #1116).
    const replay = tally.replay;
    if (replay !== null) {
      for (const block of tally.blocks) {
        const from = tally.origin.get(block.key) ?? -1;
        if (from === -1 || block.fails === 0) continue;
        const record = replay.docs[from].run.find((r) => r.block.key === block.key);
        console.error(`rigc selftest: ${replay.label(from)}'s suite "${block.key}" failed:`);
        for (const line of record?.failLines ?? []) console.error(`  ${line.trim()}`);
      }
    }
    console.error(`rigc selftest: ${bad} control(s) failed`);
    writeMerged(1);
    process.exit(1);
  }
  // 🧮 The memory ceiling (issue #1121), on the full run only — a partial run
  // has left above. Held after the tables so a red run has the RSS table that
  // names the suite on screen; written instead of held when `--memory-base`
  // asks for this run to become the base. No base for the platform is `TY26`'s
  // SKIP, printed in the run, and never a pass.
  const memoryBase = readMemoryBase(import.meta.dir);
  if (WRITE_MEMORY_BASE) {
    // Issue #1143: both numbers, off the run's own columns — the children's
    // only when the run measured a child, which `--jobs 1` does not.
    // Issue #1166: the parent's half as measured; the children's figures, one
    // per suite, written against the tracked entry's as `--memory-base-children` does.
    const children = childrenHighWaterOf(tally.rss);
    // Issue #1490: against this runtime's row — the platform's and this Bun line's — and written as that row, every other kept.
    const write = writtenChildren(memoryRowOf(memoryBase, process.platform, Bun.version)?.children, childrenFiguresOf(tally.rss), JOBS, RESET_CHILDREN_BASE);
    if (typeof write === 'string') {
      console.error(`rigc selftest: --memory-base refused: ${write}, so nothing is written`);
      process.exit(2);
    }
    const entry: MemoryBaseEntry = { highWater: highWaterOf(tally.rss), suites: tally.blocks.length, bun: Bun.version };
    if (write.children !== undefined) entry.children = write.children;
    writeFileSync(join(import.meta.dir, MEMORY_BASE_PATH), memoryBaseText(memoryBase, process.platform, entry));
    console.log(
      `selftest: wrote ${MEMORY_BASE_PATH}'s ${memoryRuntimeName(process.platform, Bun.version)} row: high-water rss ${entry.highWater} MB over ${tally.blocks.length} suite(s), bun ${Bun.version}; ` +
        `children's figures ${write.said}` +
        (children === null
          ? write.children === undefined
            ? ', so the entry holds no children\'s figures and TY40 stays a SKIP'
            : ''
          : ` — this run's largest child was "${children.unit}", suite "${children.suite}"`),
    );
  } else if (tally.replay !== null) {
    // Every shard is a process with its own high-water (issue #1116).
    const merged = mergedCeilingFaults(tally, tally.replay, memoryBase);
    if (merged.faults.length > 0) {
      for (const fault of merged.faults) console.error(`rigc selftest: ${fault}`);
      writeMerged(1);
      process.exit(1);
    }
    console.log(`the memory ceiling, per process: ${merged.held.join('; ')}`);
    // Issue #1144: decided before either file is written, so a refused children's write leaves both unwritten.
    const childrenWrite = WRITE_CHILDREN_BASE === null ? null : mergedChildrenBase(tally, tally.replay, memoryBase, process.platform, JOBS, RESET_CHILDREN_BASE);
    if (typeof childrenWrite === 'string') {
      console.error(`rigc selftest: --memory-base-children refused: ${childrenWrite}`);
      writeMerged(2);
      process.exit(2);
    }
    // Issue #1128: the next deal's durations, off this merged run's own seconds — written, never typed.
    if (WRITE_SHARDS_BASE !== null) {
      const text = shardsBaseText(tally);
      const file = WRITE_SHARDS_BASE === '' ? join(import.meta.dir, SHARDS_BASE_PATH) : WRITE_SHARDS_BASE;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
      console.log(`selftest: wrote ${WRITE_SHARDS_BASE === '' ? SHARDS_BASE_PATH : file}: ${(JSON.parse(text) as ShardsBase).suites.length} suite(s) the shards ran, off this merge's ${tally.replay.docs.length} shard document(s)`);
    }
    // Issue #1144: the children's half of this platform's memory base, off the shards' documents — written, never typed.
    if (WRITE_CHILDREN_BASE !== null && childrenWrite !== null) {
      const write = childrenWrite;
      const file = WRITE_CHILDREN_BASE === '' ? join(import.meta.dir, MEMORY_BASE_PATH) : WRITE_CHILDREN_BASE;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, write.text);
      console.log(
        `selftest: wrote ${WRITE_CHILDREN_BASE === '' ? MEMORY_BASE_PATH : file}'s ${memoryRuntimeName(process.platform, Bun.version)} row: children's figures ${write.said} — this run's, ` +
          `${childrenFiguresText(write.run)}, each a suite's largest child over this merge's ${tally.replay.docs.length} shard document(s) and its own suites ` +
          `(the run's largest child: ${write.from}), written against ${MEMORY_BASE_PATH}'s; ` +
          `the parent's high-water, ${write.entry.highWater} MB, is left as the one-process run wrote it`,
      );
    }
  } else {
    // Issue #1490: held to this runtime's row; with none, both read 'no base' and `TY26`/`TY40` printed the HOLE.
    const row = memoryRowOf(memoryBase, process.platform, Bun.version);
    const runtime = memoryRuntimeName(process.platform, Bun.version);
    const ceiling = memoryCeiling(tally.rss, row, runtime);
    const childCeiling = childrenCeiling(tally.rss, row, runtime);
    if (ceiling.verdict === 'over' || childCeiling.verdict === 'over') {
      for (const fault of [...ceiling.faults, ...childCeiling.faults]) console.error(`rigc selftest: ${fault}`);
      process.exit(1);
    }
  }
  /**
   * How many cases a suite took — or one phase of one, as `diff/identity` —
   * asked of the run rather than remembered.
   *
   * ⚠️ This said "four figures below still do NOT go through this" until issue
   * #453 closed the last of them, and it went on saying it after #452 had taken
   * three: the note about hand-written figures was itself a hand-written figure.
   * There are now none, which is the precondition `TY13` needed — a scan for a
   * constant nobody but the summary reads is only green once the tree has no
   * such constant, and until then it would have needed an exception table
   * naming the one it found.
   */
  const n = (key: string): number => tally.countOf(key);
  const corpus =
    diffBad === null || checkBad === null || boneDistBad === null
      ? '\n  ⚠️ The example corpus is absent, so the ' +
        [diffBad === null ? 'diff' : null, boneDistBad === null ? 'bonedist' : null, checkBad === null ? 'check' : null]
          .filter(Boolean)
          .join(', ') +
        ' self-checks did NOT run — this run does not cover them. `bun run fetch-examples` gets them.'
      : `, + ${n('diff/identity')} diff identity controls (name-matched, name-agnostic and reported, over a ` +
        'mesh-free fixture, a mesh-carrying one, a slider probe built from gallery/look and spineboy-pro)' +
        `, + ${n('diff/measure')} diff measure controls, ` +
        '+ ' + n('check') + ' check controls (frames-only reads, a faithful ' +
        'transcription, a time-reversed one, a framing invariant to transparent margins, a scale difference ' +
        "the framing names, the frames' own box used when the candidate lands in it and refused when it does " +
        "not, one offset shot that must not move another shot's numbers, one bloated sprite that must " +
        'lower the union mean, raise the figure over the reference’s own pixels, and be named as overdraw, ' +
        'one offset bone CHAIN that must be blamed while its neighbour and a faithful build stay on the floor, ' +
        'a constant framing pixel that must be taken out of the figure on a displaced silhouette and ' +
        'invented on neither a faithful nor a bodily moved one, a defect between two committed stills that ' +
        'must be loud on the contact sheet holding the frames between them while a sheet that is not a grid of ' +
        "those frames is refused by name, a silhouette spread that must NOT cost the frames' own box while a rig " +
        'at other units and a rig somewhere else still do, a rotated and trimmed repack of the same texels that ' +
        'must leave every world vertex where it was and every graded figure to the decimal — where loading it as ' +
        "the candidate's own atlas moves them by 234 MAE — and the texture resampling attributed under a bound the " +
        "decomposition obeys as arithmetic, with the candidate's own atlas reporting a floor of exactly nothing)" +
        // Not conditional on `boneDistBad`: reaching here already required all
        // three suites to have run, so the empty arm was unreachable (#374).
        `, + ${n('bonedist')} stage-3 bonedist controls (one file against itself at exactly zero, a translated ` +
        'leaf bone that moves position and nothing else, the same bone turned 30° that reads 30° and moves the ' +
        'matrix but not the scale, and a renamed bone that is named as unmatched under `identity` and returns to ' +
        'exactly zero under a supplied correspondence)';
  const generations =
    ', + ' + n('generation') + ' generation controls (issue #706 item 1 — which Spine generation a `skeleton.spine` ' +
    'string names, which is one question asked in two places: `A16` decides whether an emitted file is on the 4.3 ' +
    'line, and `ingest` decides whether it can honestly claim to have read a file somebody else wrote. Two regexes ' +
    'would answer it two ways, so there is one reader and these are its controls: the nine strings shipped data ' +
    'actually carries, each named as the generation whose runtime loads it; ten strings no generation matches, ' +
    'every one of them null rather than the nearest, which is the rule a catalog broke by rounding 19 files ' +
    'labelled 3.8.99 up to the runtime that posed them as NaN; the down-exports read as their LEADING token rather ' +
    'than the editor that wrote them, with the chains that do not descend refused; `A16`\'s verdict and its ' +
    'sentence measured through a real gate rather than through the function that now produces them; and the set ' +
    'that assertion accepted BEFORE any of this, held against the regex it used to be — the last copy of which ' +
    'lives in this file for exactly that comparison, because a control reading the accepted set out of the thing ' +
    'it checks would agree with it whatever it said)';
  const ingestRoundTrips =
    ', + ' + n('ingest') + ' ingest round-trip controls (issue #569 — the only gate here that compares an emitted file ' +
    'against a file rigc did not write: every rig this run builds is decompiled back into a rig spec and a motion ' +
    'spec and rebuilt, and the result has to be the skeleton it was read from, byte for byte. Twice per rig, ' +
    'because the two rebuilds are different code paths — through the pack the first build emitted, where the ' +
    'atlas comes back identical for free and the texture side is never touched; and through loose PNGs found by ' +
    'the name the decompiler derived for each attachment, where the atlas is rebuilt and the `path`/`image` ' +
    'inversion either lands on the right region or quietly does not. The atlas is held to a MULTISET of region ' +
    'blocks rather than to bytes, and the weakening is measured rather than assumed: the page ORDER is in no ' +
    'field of the skeleton, and the rebuilds that come back permuted are the positive control for saying so. ' +
    'Then the coverage question a list kept by hand cannot answer — every construct `src/ingest.ts` has a branch ' +
    'for, against the census of what the run actually built, which is why a coverage probe carries the bounding ' +
    'box, clipping polygon, transform constraint, second skin, drawOrder, events, shear and physics/slider/path-' +
    'mix timelines the tree\'s own rigs reach none of. Two mutants — a bone field dropped, a timeline family ' +
    'dropped — each with its own mutation count beside it, because a plant with nothing to delete passes while ' +
    'checking nothing, and the `inherit` this suite was first asked to drop is exactly that plant on this tree. ' +
    'Then the two values that are not in a skeleton at all: the stage, refused by name without one and recorded ' +
    'as a JUDGEMENT with one, three-sided so that accepting the caller\'s number silently is the state that ' +
    'fails; and the duration, checked against the largest key time in the source, beside the one number rigc ' +
    're-measures on purpose (`lengths`, #560) reported on a path rig and on no other. Then the physics group ' +
    'both ways, because the motion spec gained six of its timelines here (#593): every one the coverage probe ' +
    'keys comes back as a track carrying its own numbers and rebuilds byte for byte, the one public export that ' +
    'keys them ingests with no blocker at all — a HOLE rather than a pass when the corpus is not on disk — and a ' +
    'timeline name the PARSER itself falls through is still refused by name, which is what keeps the branch that ' +
    'is left from being one nobody has seen work. Ten constructs the spec ' +
    'format cannot hold planted into a correct skeleton and each required back as a named blocker, with the ' +
    'unplanted run as the other side. And the note, which is the one statement no gate can check for you — it ' +
    'says DECOMPILED, names its source and version, matches no clock, and two ingests of one skeleton are ' +
    'byte-identical. Last, the images directory a decompiled spec can carry itself (#595): a spec that carries ' +
    'it rebuilds with no --images on the command line and is byte-identical to the rebuild that was given one — ' +
    'an equality rather than a green build, because a path spelled at the wrong directory would build too — with ' +
    'the field-absent trip beside it refused by name at the spec\'s own directory, and the CLI half measured ' +
    'through a real invocation: the directory it was handed is where the written field resolves, `--art none` ' +
    'plus `--images` is refused rather than ignored, and the build hint it prints stops asking for the flag it ' +
    'just made unnecessary)';
  const loopSeam =
    ', + ' + n('loop-seam') + ' loop-seam controls (issue #337 — the four rows of that issue’s own table, two of which land on ' +
    'the duration and two of which do not; the landing rates named as the multiples of the duration’s reduced ' +
    'denominator rather than searched for; every loop-seam invocation the gallery READMEs ship being a ' +
    'measurement the tool will actually take, which is the case that would have caught the defect; and — ' +
    'issue #336 — the long pixel side of a frame set being the `--max` it was rendered at, which is what lets ' +
    'the report name the scale a reading is relative to instead of leaving it out)';
  const runTally =
    ', + ' + n('run-tally') + ' run-tally controls (issue #439 — this summary counting itself, since every number ' +
    'in it used to be written out twice, once as a floor and once as prose, and both spellings of one suite were ' +
    'stale at the same time and disagreed with each other. The counts are now taken off the case lines the suites ' +
    'print, so a suite that gains a case needs no edit here; the scanner is held two-sidedly against the lines ' +
    '`reportCase` actually emits and against every gutter word THIS run printed, because a scan that stops ' +
    'recognising a case line takes the whole count down without going red. Then the floor, one per suite and never ' +
    'on their sum: a suite that ran and measured nothing is named even when the total GREW around it, case lines ' +
    'printed outside every wrapped suite are named, a block over two sections or none is named, a suite that ' +
    'skipped in silence is named, and a summary asking for a suite this run does not have — or for one that ' +
    'measured nothing — is refused rather than answered with whatever the last edit left behind. Then the two ' +
    'issue #453 left standing. A suite may now be stated in PHASES, counted off the same case lines, and the ' +
    'phases of a suite are required to add up to the suite: two derived halves that do not are two hand-written ' +
    'numbers wearing a derivation, which is worse than the number they replaced. And the figure the scan above ' +
    'cannot see at all — one held in a constant, which reaches a clause opening through an interpolation and is ' +
    'therefore shaped exactly like a number the run produced — is refused by reading who else in this file reads ' +
    'that constant, a table and a mention in prose deliberately not counting as readers. Then the assertion issue ' +
    '#533 found underneath all of them: what a suite RETURNED, held to the FAIL lines it printed. The verdict this ' +
    'run exits on is the sum of those numbers and nothing had ever made the two records meet, so a guard handing ' +
    'back a hand-kept count for the controls it was skipping claimed failures the log never named — driven here ' +
    'both ways, over-counting and under-counting, through a real tally rather than over a table of blocks, since a ' +
    'table cannot see whether the wiring fills either number; and beside it the half that bites on a green run, ' +
    'where a suite whose value states no count at all is named rather than read as zero)';
  const gateHelpers =
    ', + ' + n('setup-mesh') + ' named setup mesh read controls (issue #1538)' +
    ', + ' + n('physics-parameters') + ' live named physics parameter override controls (issue #1541)' +
    ', + ' + n('runtime-poser') + ' runtime poser controls (issue #1591 — the in-place poser against the oracle at tolerance 0 on the gallery and a seeded population, a planted perturbation, a wrong-index binding and an omitted deform each caught, no allocation per frame, every refusal named)' +
    ', + ' + n('sheet') + ' sprite-sheet export controls (issue #1560)' +
    ', + ' + n('gate-helper') + ' controls over the helpers the gates themselves call (issue #499 — the guard ' +
    'inside the helper a control hands its verdict and its probe list to: a FALSE verdict over an EMPTY list is ' +
    'the signature of a detail derived from something other than the verdict, and the helper prints that by name ' +
    'instead of the clean sentence. The branch was exercised by two mutants while it was being written and by ' +
    'nothing that ran, which is this repository’s own definition of not a gate. Beside it the two cases that make ' +
    'asserting it mean anything — a non-empty list printing its rows, with the header only when a caller gives ' +
    'one, and an empty list under a TRUE verdict printing the clean sentence unchanged, header or no header — ' +
    'because a guard that fired on everything would be the same emptiness as one that fires on nothing. Then ' +
    'issue #506: what a plant RAISED as against what was already standing, the two marks measured against the ' +
    'four situations the plant clauses in this file present — subtraction exact in place and blind to a fault ' +
    'that only moved, attribution blind to a fault already standing at the same name, both of them satisfied ' +
    'separately over one plant that raised nothing at all — and a sweep of this file\'s own source, read as code, ' +
    'refusing every plant-miss row decided by comparing a fault list against a number)';
  const meshRung =
    meshRungBad === null
      ? '\n  ⚠️ `examples/6-arcs` is absent, so the mesh path was never drawn on real geometry in this run.'
      : `, + ${n('mesh-rung')} rung-6 mesh render${
          meshCheckBad === null ? '' : ', + ' + n('mesh-check') + ' rung-6 fidelity controls (4 mesh, 3 per-frame change)'
        }`;
  const launcher =
    launcherBad === null
      ? '\n  ⚠️ No `node` binary was found on PATH, so the packaged bin/rigc.cjs launcher (issue #220) was not ' +
        'exercised in this run.'
      : ', + ' + n('bin-launcher') + ' bin-launcher controls (`--version` and an unknown command match direct invocation, the exact ' +
        'message printed when Bun is missing from PATH, and a refusal run under Bun — 1.2.0\'s `spawnSync` included — arriving as the CLI\'s own exit 2)';
  const roundtripRefusals =
    ', + ' + n('editor-roundtrip') + ' editor-roundtrip refusal controls (issue #410 — the half of `tools/editor_roundtrip.ts` a machine ' +
    'with no editor can answer for, which is the half that had never run: a missing editor refused by the path ' +
    'it looked at, the Spine TRIAL refused by all three names on disk — its executable, its bundle and the ' +
    "CFBundleName that bundle declares — and by that declaration ALONE when both names are innocent, neither " +
    'stub having been started, because the trial does not fail cleanly but hangs; the trial refused again on a ' +
    'path with nothing in it by the banner it prints about itself, which is the only signal a platform whose ' +
    'trial layout nobody here has seen would have; and — the case the other five are worthless without — an ' +
    'ordinary editor at an unfamiliar path NOT refused, run, and failing on what it actually did wrong, because ' +
    '`--editor` exists for that caller and a suite of nothing but refusals would pass a tool that refuses ' +
    'everything. Then the clause both messages were missing: `--exported`, the measurement that needs no editor, ' +
    'named in the two refusals printed at exactly the moment somebody needs it. And, over that same route, the ' +
    'measuring half itself on a rig with nothing to draw (issue #621): a boundingbox-only build round-tripped ' +
    'whole, where both sides refuse and step 5 quotes each renderer and reports a SKIP by name rather than a bare ' +
    'exit code; the same refusal on ONE side only, which is the loss the trip exists to find and stays red; and ' +
    'a skin the export does not declare, whose two children exit on the same code as the refusal and carry none ' +
    'of its words, so the code alone can never be the signal. And what step 0 keeps of the editor\'s ' +
    '`--version` (issue #1077): the one `Spine <x.y.z>` line, in the report and the log, and none of the lines ' +
    'around it — the measured shape puts the licensee\'s name and e-mail in the tail the tool used to print — ' +
    'with the absence of that line named rather than filled with the tail; and what a failed import or export ' +
    'quotes of the editor (issue #1082): every line it printed, in order, except the licence line — one line on ' +
    'the measured failure, three in `--version`\'s shape, and never the error lines straight after it — whose ' +
    'place is named; and a build whose `skeleton.json` is not one JSON object (issue #1090) — not JSON, empty, ' +
    'a directory, `[]`, `null`, or a field the images check walks of the wrong kind — refused by its path and ' +
    'what was found there before the editor starts and with no stack, held against the bare parse planted back ' +
    'into a copy of the tool, and a skeleton `rigc build` wrote still reaching the editor; and the build\'s atlas ' +
    'and an `--exported` file read before the editor as well (issue #1107) — no atlas, an atlas that is a ' +
    'directory, a page named by path, an `--exported` file that is not one JSON object — each refused by name ' +
    'before the stub starts, held against the late reads planted back, and a readable pair still reaching the ' +
    'editor and, as `--exported`, step 6 on the very bytes it holds)';
  const shippedDocs =
    ", + " + n('shipped-doc') + " shipped-doc link controls (issue #333 — every relative link in every `.md` the `files` allowlist " +
    'ships, plus the README npm forces in beside it, resolving to a path that ALSO ships: the class found three ' +
    'times before anything checked for it, where the repository is the one place a link into `bench/`, `gallery/` ' +
    'or `selftest.ts` still works and `node_modules/rig-c/` is where it does not. Markdown links, reference ' +
    "definitions and inline HTML `src`/`href` all read — the README's images are HTML — with the shipped set " +
    'expanded from `files` rather than guessed, and the whole derivation asserted first, because a link regex ' +
    'that matched nothing would otherwise report a clean tree)';
  const currency =
    ', + ' + n('currency') + ' currency controls (issue #360 — every tally, gate version, `Worked case` cell, assertion name and ' +
    'installed path a SHIPPED or LANDING doc states about the tool, derived from the tool rather than listed ' +
    'beside it: the registry and profile counts off `src/validate.ts`, the renderer / archetype split and the ' +
    'roster BY NAME off a live `validate()` report whose own floor is that it reached every assertion, the ' +
    'current gate off `docs/GATE.md`\'s header, a worked case off the gallery\'s motion specs, and the installed ' +
    'paths off `files`. Fenced and inline code are not prose — with one named exception, the summary line ' +
    '`reportLines` itself formats, which is where a stale roster was quoted back at the reader — a document ' +
    'whose statements are a dated snapshot declares it in its header and drops out, and the scanner is held ' +
    'against the eleven rows this gate was built from, each required to fault in its stale spelling and to come ' +
    'back clean in its repaired one. Then the same defect on two surfaces no gate reached: the files CLAUDE.md ' +
    'ALLOWS to link spine-core against the files that do — a rule whose own sentence says an unnamed exception ' +
    'is how a rule erodes, and which had eroded that way (#379), red-first on a planted value import in ' +
    '`src/compile.ts` (the negative clause nothing had ever asserted), on a name left behind after its file ' +
    'stops linking, and green on a TYPE-only import, which compiles to nothing and cannot pose anything; and ' +
    "the profile counts in the CLI's own help (#373), which said 20 / 36 / 14 while the tool ran 25 / 40 / 15 " +
    'and are now compared against a LIVE report\'s own PROF lines rather than against the counting function the ' +
    'help itself calls, red-first both on the stale literals replanted and on a reworded line the pattern stops ' +
    'matching, because a scan that goes silent is the one failure a tally gate cannot afford. Then the two ' +
    'enumerations of a derived set that no gate reached at all: every index table in the tree against the gallery ' +
    'the run compiles — set equality in both directions plus the count word in the heading over it, after the front ' +
    'page indexed one example short and left the only `slider` rig unnamed (#520) — with the constraint kinds a rig ' +
    'declares held to the `Stars` cell beside it, one direction only and the measurement for why in the case\'s own ' +
    'words; and the modules `src/` reaches outside itself against `CLAUDE.md`\'s bullet, whose verdict is ' +
    'deliberately NOT the equality above, because a doctrine naming every `files` entry is the defect rather than ' +
    'the repair (#524, #516) — carrying the clause nothing had ever checked, that `files` ships every module ' +
    '`src/` reaches. Then the post-publish confirmation (#563), which is the same question about a surface that ' +
    'had none: the wait that used to sit in a `release.yml` `run:` body, where nothing could ever fire it, driven ' +
    'here against fake registries on `PATH` — one serving nothing, one serving the version and unable to hand ' +
    'over its tarball — because a version the registry has not finished processing says nothing about the ' +
    'package and must not leave the red a broken artifact leaves; and the workflow and RELEASING.md held to what ' +
    'those two runs printed, the publish job read structurally rather than by step name, so a dispatched re-run ' +
    'of a confirmation cannot reach it)' +
    // issue #1482: on a Bun with no `Bun.YAML` the workflow-reading controls each printed a SKIP and a HOLE, and the
    // summary repeats it — they are not among the figure above and were not checked.
    (BUN_YAML === null
      ? `\n  ⚠️ Bun.YAML is absent on Bun ${Bun.version}: every currency control that reads the workflows as YAML ` +
        'was reported as a SKIP and a HOLE by name rather than checked. A Bun that has Bun.YAML checks them.'
      : '');
  const skillSurface =
    ', + ' + n('agent-skill') + ' agent-skill controls (issue #366 — the surface an agent discovers rigc through: every `skills/*/SKILL.md` ' +
    'carrying the frontmatter the Agent Skills specification requires (a `name` equal to its directory, a ' +
    '`description` inside its bound, the block opened on line 1 and closed), every relative link in a skill and every ' +
    'path in `.claude-plugin/plugin.json` and `marketplace.json` resolving to something in the repository, and the two ' +
    "manifests naming one plugin whose entry skill exists and whose `version`, if one is ever written, is `package.json`'s; " +
    'the derivation asserted first, and the same reader held against three planted surfaces that have to fault in ' +
    'every way it knows and one clean surface that has to fault in none)';
  const galleryTranscripts =
    ", + " + n('gallery-transcript') + " gallery-transcript controls (issue #415 — the currency gate on the surface this project's audience " +
    'actually reads: every fenced block a `gallery/*/README.md` QUOTES the tool as printing, held to a contiguous ' +
    'run of the output of a command that README states. The blocks are found by the two things a rigc report ' +
    'names a record with — the tag at its own gutter, and, for the sections that are a tree rather than a gutter, ' +
    'the field a record head names itself with, which is an interior node of that tree and never one of its ' +
    'figures (issue #422). Both vocabularies are collected from the runs rather than listed here; the pool is the ' +
    'commands each README names, one subprocess each, because those lines come out of `cli.ts` and reading them ' +
    'out of the library instead would be the report agreeing with the report — which is exactly what #412 changed ' +
    'and nothing noticed, twice in one night. The derivation is asserted first, since a renamed tag would take ' +
    'every block anchored on it out of the scan at once and leave a clean tree; a block no run can reproduce ' +
    'declares itself with a reason and is reported so the declared set cannot grow quietly; and the scanner is ' +
    'planted on every block it verifies — a figure bumped, an interior line dropped, a suffix appended, a ' +
    'reproducing block declared away, a declaration with no reason — each required to fault. And the last ' +
    'control is that gate turned on its own documentation: the paragraph in `gallery/README.md` that names ' +
    'the tag vocabulary is compared against the vocabulary the runs actually print, red-first in both ' +
    'directions and on the reworded sentence that would take its locator silently to zero. Issue #429 added ' +
    'the half none of that reached — a quoted REFUSAL, which has no gutter tag to anchor on and is printed by ' +
    'no command a README states, because making one needs a spec authored to be refused. Such a block states ' +
    'the edit instead, in a grammar with no path and no shell in it: one gallery example, one of its two spec ' +
    'files, one literal replace-all, `build`. The comparison is UNWRAPPED, because rigc prints a refusal on ' +
    'one line and every README wraps it differently, and it is equality rather than prefix so that an ' +
    'abridged quote faults. The vocabulary a refusal announces itself with is derived from those runs too — ' +
    'the error head at column 0, and the gutter tags a refusal run prints that no green run does — so a block ' +
    'that opens on one and carries no recipe is a fault rather than an escape)';
  const docsTranscripts =
    ', + ' + n('docs-transcript') + ' docs-transcript controls (issue #468 — the same question one surface over, on ' +
    'the pages an agent is sent to before it has seen a rig. The population is every plain fenced block of a ' +
    'tracked markdown file outside `gallery/`, anchored by the same two rules and through the same functions, ' +
    'plus the two structures that carry no data — a section rule and a report header — and a block that opens ' +
    'the way only rigc\'s output opens is COUNTED by that shape even where nothing anchors it, so no transcript ' +
    'leaves the population in silence (issue #887); the pool is every rigc invocation each page states in a ' +
    'fence that carries an info string, with `--out` redirected into the round and nothing else touched — except ' +
    'on a page with a `setup` fence, whose four permitted statements the runner executes itself, in an overlay ' +
    'of the round\'s own that its invocations then run in, and whose printed paths compare under one ' +
    'token-leading `…/`. What each block gets is one of four things that never ' +
    'share a bucket — verified, declared, a HOLE, or unreachable WITH ITS REASON PRINTED — because the ruling ' +
    'this card was reopened to reverse was a classification that read "currently failing" as "not reachable". ' +
    'The coverage is the finding and it is published rather than implied: a fraction of what `docs/` fences is ' +
    'reachable, and the floor states how big that fraction is. Issue #482 then closed the rule this gate had to ' +
    'open without: the four blocks that opened on a line a real run prints and then diverged — an abridged ' +
    '`MEMBER` record, an abridged `deform` rollup, four verdict lines assembled from two runs and an invented ' +
    'FAIL, and the same `MEMBER` record with its derivation cut — now declare it in a line that RENDERS, so ' +
    "GT02's rule crosses: anchored, COMPARED and diverging with nothing declared is a fault. The scope is the " +
    'measurement, not the wording — a block whose own first line no run prints was never compared against ' +
    'anything, and a rule reaching those would open by demanding a repair of every illustration in the guide, ' +
    'so one value decides both the printed reason and the fault and a plant that sends a first line adrift has ' +
    'to stay silent. ⚠️ What the counted floor is still the only witness of is that silence: a block whose ' +
    'anchor drifts leaves the verified set with nothing laid against it. Every verified block is planted on ' +
    'three ways to make it stale — each of which must also FAULT where it left the first line alone — plus two ' +
    'that would turn the declaration marker into a bypass, and every declared block has its declaration taken ' +
    'off and must go red by name. The landed run records under `bench/runs/` are excluded by one rendered ' +
    'marker line in that directory\'s own README, in the family the tree already has three of, and it is held ' +
    'two-sidedly: a marker with no reason, one below its header, and one over a subtree holding no anchored ' +
    'block each fault, while taking it off has to bring back exactly what it sealed and fault nothing)' +
    (docsQuotes.holes === 0
      ? ''
      : `\n  ⚠️ ${docsQuotes.holes} anchored block(s) in the tracked docs were reported as a HOLE rather than ` +
        'checked, because the commands their pages state read material this repository fetches rather than ' +
        'tracking. `bun run fetch-examples` gets it.');
  const docScripts =
    ', + ' + n('doc-script') + ' doc-script controls (issue #477 — the two gates above read what a page QUOTES and ' +
    'what a page SAYS ABOUT the tool; this one RUNS what a page states. `docs/FACE.md` §9.2 ships two `bun -e` ' +
    'scripts that write a variant motion spec, and one of them stopped writing an inverted band the day #375 ' +
    'renumbered the mesh, staying green for a week because a `vertices` run is positional and scattered shifts ' +
    'are a legal deform. The population is derived from `git ls-files` down to a script whose fence also states ' +
    'the rigc command that reads its product, and every script that falls out of that carries the reason — ' +
    'material the repository does not have, no product under a name the page spells, no command beside it — ' +
    'because a population this thin, with only a few of its scripts runnable, has to be visible rather than ' +
    'implied — the counts are the run\'s own and are printed beside it (issue #634). ' +
    'The claim is a VERDICT and never a figure: a fence labels a script `(a)`, a table on the page opens a ' +
    "column on `(a)`, and a row naming one assertion states that assertion's verdict in it, which is compared " +
    "against the run's own gutter line — with the tool's emit rule under it, read off the exit status and the " +
    '`--out` together so "refused, and nothing written" is measured rather than repeated. The derivation is ' +
    'asserted first, since five separate steps stand between a document and a claim and any one of them ' +
    'emptying would leave a clean tree; and the runner is planted on every script it verifies — each verdict ' +
    "flipped, each script's write dropped, and the products rotated so each build reads what its neighbour " +
    "wrote — while taking a script's LABEL off must fault NOTHING and drop it silently, which is the one the " +
    'floor exists for. Issue #479 adds the half that comparison cannot reach: a verdict claim is falsifiable only ' +
    "where a page's verdict differs from the build a script would produce doing nothing, so a script that goes " +
    'QUIET is caught and one that stays GREEN while doing something else is not. Every script whose PRODUCT is a ' +
    '`vertices` run — a property of the artifact, so the population is derived rather than picked out of the ' +
    'comment that states it — is run again against a rig renumbered every way `checkHullOrder` leaves open, which ' +
    'is the dihedral maps of the outline walk times any permutation of the interior that rule says nothing about, ' +
    'each one re-asked of that rule and rebuilt green through the command its own page states. The two sides are ' +
    'measured together: the script must write the same geometry after un-permuting while the run it wrote has ' +
    'visibly moved at its own positions, and a product replayed at fixed positions whatever the rig says must ' +
    'fault under every one of them)';
  // Not one figure below is written out any more (issue #451). The four that
  // were are settled by the ruling *a suite's figure counts every case it
  // prints, its own positive control included*, which is the only reading that
  // reproduces the four clauses already derived — key-time, event, constraint
  // and polygon each count theirs — so static-rig went 4 → 5, draw-order 6 → 7
  // and path / slider 45 → 47, and all three now ask the tally.
  //
  // The fourth had no derivation to go to. `SUITES.length + 3` stood for the
  // run's positive controls, and there is no such quantity to count: "positive
  // control" is a ROLE, not a token on a line. Measured on the run this file
  // makes, 20 case names carry the word CONTROL and two of those — `M16` and
  // `M19` — are mutants that carry it because a *control bone* is a rig
  // concept, while `PT04_GREYSCALE_ALPHA_STILL_PASSES` and `PS25` are genuine
  // positive controls whose names say nothing at all. A derived-looking number
  // over that set would be worse than the hand-written one, so the clause is
  // gone and the last line of the summary points at where the controls are
  // actually named instead. A pointer cannot go stale.
  //
  // 🔒 `TY10` now refuses the whole class: a figure typed into this text rather
  // than read off the run faults, and `TY11` plants one to prove it.
  console.log(
    `rigc selftest: green — ${breaks} deliberate breaks, each caught by its ` +
      `named assertion, + ${RIG_MUTANTS.length} broken rig specs the compiler refused by name, ` +
      `+ ${tolerances} legal edits the gate had to accept, + ${n('static-rig')} static-rig controls, ` +
      '+ ' + n('png-transparency') + ' PNG transparency controls (indexed, greyscale and truecolour art whose transparency lives in a tRNS ' +
      'chunk, a greyscale+alpha file, a genuinely opaque part the gate still refuses, and the wording of that ' +
      'refusal), + ' + n('png-deflate') + ' PNG-deflate controls (the carried module held to its recorded hash and its output to a named ' +
      "runtime's, input by input, with a moved byte and another level both refused, and no other deflate on a path that writes a PNG), " +
      '+ ' + n('slot-attribution') + ' slot-attribution ' +
      'controls (a blob one part dominates, and two parts that are two blobs), + ' + n('draw-order') + ' draw-order controls, ' +
      '+ ' + n('key-time') + ' key-time controls, + ' + n('event') + ' event controls (2 of them a spine-core round trip of the firings), ' +
      '+ ' + n('constraint-deform') + ' constraint- and deform-timeline controls (12 of them a spine-core round trip that reads the ik and ' +
      'transform mixes off the posed constraints, the world position of a deformed vertex, a weighted ' +
      "attachment's per-influence deform array, and every keyable property of a physics constraint — that last one " +
      'including the number the parser reads where a key omits its value, measured by deleting it rather than by ' +
      'reading a table — with the two sides of a TRIMMED deform run measured on the gate and ' +
      'on the compiler alike — a run that starts and ends mid-pair accepted and posed, the same run one float ' +
      'longer still refused by extent — and 2 of them the knee an ik ' +
      "timeline reverted: the rig's own `bendPositive` reaching a timeline that states none, and a timeline that " +
      'states one still overriding it, and 3 of them a keyed physics value the runtime cannot use: the bound '  +
      'refused at compile where a spec somebody wrote is the thing to change, the same bound named by A23 on a ' +
      'file rigc did not write — with its animation, constraint, key time, value and bound — and the compiler\'s ' +
      'reading of a keyed `mass` measured against what the runtime\'s own `set` writes into a pose, because the ' +
      'compiler links no runtime and a second reading of one number is what the shared table exists to remove. ' +
      'The ACCEPTED column is the load-bearing half: `mix` keyed to 0, an over-mix of 1.5, a negative wind and a ' +
      'zero inertia all still build, which is the corpus\'s own vocabulary — `sack-pro` keys mix to 0 on 24 of ' +
      'its 36 mix keys and wind negative on all 48 of its), ' +
      '+ ' + n('hold-curve') + ' hold-curve controls (a named easing on a hold emitted stepped with the same easing on the moving segment ' +
      'beside it still a bezier, a two-channel key holding on one channel only kept as a bezier and one holding on ' +
      'both rewritten, the hold read off the emitted six decimals, an rgba hold read off the emitted hex, an ik hold ' +
      'on the effective channels, a deform hold read off the expanded run so two spellings of one run are one ' +
      'geometry, a raw curve over a hold left verbatim, the named easing and an explicit stepped emitting one file, ' +
      'and the hold posed through spine-core identically whether stepped or linear), ' +
      '+ ' + n('path-slider') + ' path / slider / per-skin controls, with a spine-core round trip under them that reads the world position a ' +
      'path constraint puts a bone at, the arc lengths `PathConstraint` measures for ITSELF — its own four-sample ' +
      'forward difference per curve, reproduced bit for bit on the runtime\'s own chain and then required of the ' +
      'emitted file on an open path and a closed one, against a fixture large enough that a 4-chord sum rounds ' +
      'somewhere else in the emitted six decimals — the animation a slider applies, ' +
      'which bones a skin switches on, and what TWO sliders on one bone do to it: 7.50 or 18.75 or their sum ' +
      '26.25 degrees, decided only by which of them is later in the constraints array and whether that one is ' +
      'additive — the arithmetic A40 refuses on, with the three shapes it has to stay silent about beside it (a ' +
      'pair below full mix, a pair a skin switch keeps apart, and a pair on different properties) and the 360 ' +
      'wrap at BOTH ends, where a rotate slider reading a WORLD rotation can neither dip below 0 degrees nor run ' +
      'PAST 360 — one refusal each, with the frame each would otherwise pin to, asserted to stay two messages and ' +
      'not one, each ending on a consequence this repository COMPUTES rather than asserts (which interval of the ' +
      'animation the dial can reach at all, and what percentage of the circle is held on one frame, both read off ' +
      '[0, 360) met with the driving window the same message prints) — the two extremes of that clause required ' +
      "to print their own figures and none of the other's, and a LOOPING slider told about the wrap instead, " +
      'because `Math.max(0, time)` is what the other flag runs and asserting a clamp there would be the same ' +
      'defect one field over, plus the two edges that arithmetic has and an assertion did not — a circle wholly ' +
      'inside the window, where nothing is held and a 0.0% clause would be a vacuous number, and a window that ' +
      'misses the circle, where there is no reachable interval to print at all, plus a range further out than ONE ' +
      'TURN at each end, where the reading is the MODULO and a single subtraction names a value the reader cannot ' +
      'return — -140 degrees on the low side and 540, not even inside the circle, on the high one — measured ' +
      'against the times a dial at 220 and at 180 degrees actually drives the slider to, ' +
      'and beside them the shapes that must NOT be refused: the FULL TURN ending exactly on 360, whose ' +
      'only unreachable value is a supremum measured here to pose the skeleton within 4e-7 degrees of 0, and the ' +
      'same past-360 range under `local: true`, which is the repair the refusal names — with the line between them ' +
      'pinned by two rigs a thousandth of a degree apart, 360.000 green and 360.001 refused), ' +
      '+ ' + n('polygon') + ' bounding-box / clipping controls (2 of them a spine-core round trip of the polygon and its end slot), ' +
      '+ ' + n('contour-mesh') + ' contour-mesh and rig-spec-generator controls (a mesh traced off a part\'s own alpha that gates green, a ' +
      'triangulation with area, one winding and no over-shared edge — with a folded triangle the same check must ' +
      'reject, the emitted triangles rasterised back over the very PNG they were traced from to cover 99.5% of the ' +
      'art without reaching past the margin while a mesh that would clip it is refused by name, a spine-core round ' +
      'trip of the indices, the hull and the pin to the slot bone, the undeformed mesh drawn beside the plain ' +
      'region of the same part with the same part moved two pixels as the instrument\'s control, the no-manifest ' +
      'placement convention measured on a ring and a ribbon and on a moved slot bone, six ways to ask for an ' +
      'impossible mesh each refused by name, a DEPTH MAP put on the same mesh — a flat sheet landing its stated z on '
      + 'every vertex to 1e-4, a ramped one giving each vertex its own in the direction the sheet rises, `near: black` '
      + 'reading that same sheet as zScale minus the white reading, and eight ways a map can be silently wrong refused '
      + 'by name (the loudest being a sheet cut to the art, which covers NONE of a contour mesh vertices because they '
      + 'all sit on the silhouette and outside it) — every one of those readings RECOVERED from the emitted skeleton '
      + 'by inverting the turn rather than read off the report, a GRID generator for the lattice that was being written by '
      + 'hand — required to reproduce the shipped 5x5 portrait head EXACTLY (25 vertex pairs, 32 triangles, hull 16) from '
      + 'its five column positions alone, to load with its perimeter as the hull and its faces the right way out (an '
      + 'absolute winding check, because a uniformly inverted lattice is self-consistent and passed the well-formedness '
      + 'one), and eight ways to ask for a lattice that cannot exist refused by name; then the cross-check the depth map '
      + 'was built for — a mesh displacing VERTICES and interpolating against a model displacing every PIXEL by its own '
      + 'depth, over a dome at 18 degrees, converging 6.4141 -> 0.0926 px as the lattice goes 3x3 -> 33x33, while the '
      + 'SAME lattices reading a cylinder instead settle at 3.4 px and never move — and the reading that forces that '
      + 'framing, where at 3x3 the WRONG surface scores better than the right one, so no single density can tell them '
      + 'apart; and the SOFT REGION a physics constraint answers an impact over, carried to its own bone by a PAINTED '
      + 'mask — which it is because it was a depth threshold for one day and that conflated two properties of a '
      + 'drawing: the most prominent thing on a face is the nose, and a nose does not wobble. The weights are read back '
      + 'off the ARTIFACT, every vertex closing at 1 across at most the two declared bones with both ends measured (a '
      + 'mask that carried everything, or nothing, would still load and gate), six ways a soft region can move nothing '
      + 'refused by name, and the combination that used to be the limitation recorded here as a control (issue #389): '
      + 'ONE attachment carrying both a depth-driven turn key and a mask that hands its region to a physics-wobbled '
      + 'bone, where SF03 reads the blended vertices, the physics on the carrying bone and the turn run measured in '
      + 'INFLUENCES rather than in vertices off the artifact, so what it asserts is the combination rather than the '
      + 'absence of a refusal; and the TURN CEILING the compiler now reports BEFORE a key is '
      + 'written — the angle `tan t = A0/A_axis` at which this geometry on this sheet first reverses a triangle, per '
      + 'axis and per direction, held to 0.01 degrees against the angle A39 actually refuses at AND against the '
      + 'triangle A39 actually names, on all four ceilings because a y flip in the bind mapping leaves the yaw pair '
      + 'alone and swaps the pitch pair (2/4 red, and 0/4 for a position-scale error that had to be written specially '
      + 'because the first two mutants hid behind that one channel); a sheet with no gradient reporting NO ceiling '
      + 'rather than a large one; and the exact zero the arithmetic forces — a depth varying linearly along one axis '
      + 'cannot fold the other at ANY angle — with a dome beside it as the control that the null is the sheet and not '
      + 'the reader; then what that minimum alone CANNOT say (issue #412) — two sheets differing in one texel of '
      + '6,144, where the form-limited one puts its 1st percentile within 6% of its own ceiling and the '
      + 'texel-limited one puts it 10 to 15 times above a ceiling that collapsed, separated by a factor this '
      + 'asserts rather than eyeballs, while the SAME bad texel under a lattice whose bilinear taps never reach it '
      + 'moves nothing at all — identical degrees, percentile, population, triangle and depth step, bit for bit, '
      + 'with the dense pair beside it as the control that "identical" is not just a diagnostic ignoring its input; '
      + 'and the depth step in LEVELS, on a staircase placed at a stated number of levels per mesh cell, where the '
      + 'ceiling is atan(255·h/zScale) by arithmetic and not by measurement — two rungs rather than one, because at '
      + 'exactly one level the world step equals zScale/255 and a reader dividing them the wrong way round would '
      + 'still print 1.00, two traces of one PNG emitting the same bytes, an AUTHORED fan over a ' +
      'round part measured against the same art — 90% with its rim on the silhouette against 100% with the rim an ' +
      "octagon's apothem outside it, and nothing at all reported for a mesh that names no image — and a generator " +
      'under a rig that declares no budget refused by the field that fixes it), ' +
      '+ ' + n('segments-mesh') + ' segments-mesh controls (a plate of two islands under two bone chains, meshed by a ' +
      'lattice over its alpha and weighted by distance to the named segments, gating green under both profiles with ' +
      'A21 SKIPPING by name rather than passing; every weight read back off the artifact closing at one within the ' +
      "spec's maxBones on named bones only; the islands joined into one outline and the mesh posed through spine-core " +
      'onto its own art; each island owned by the chain it hangs under; two compiles byte-identical; `explain` printing ' +
      'the influence and lattice lines; and every way to ask for a segments mesh that cannot exist refused by name), ' +
      '+ ' + n('deform-winding') + ' deform-winding controls (a 5x5 grid turned by the closed form of docs/FACE.md §4.2 — inside its own fold ' +
      'angle it gates green, past that angle A39 names the animation, the key, the time and every reversed triangle ' +
      'with both its areas, and the eight it names span only the outermost column pair the formula picks out; the ' +
      'angle A39 first fires at, bisected, agrees with that formula to 0.0001°; a band INVERTED rather than folded ' +
      'must leave it silent, because a wrong projection with intact winding is only visible to `check`; the ' +
      'escape hatch both ways — a declared fold SKIPs rather than passes, while an exemption naming an undeclared ' +
      'slot, a slot with no mesh, or carrying no reason is refused by name; and the same fold with the mesh OFF ' +
      'THE SCREEN at the key that folds, which is how a face gets past its own turn ceiling — the slot faded to ' +
      'alpha exactly 0 or showing another attachment is measured, reported by name on the stats line and in the ' +
      'DEFORM block, and not gated, while the SAME fold at alpha 0.5 is still refused with the alpha in the ' +
      'message, and a slot exempt in one animation is still refused in another, because the exemption is a ' +
      'property of one key at one time and never of a slot, while a rig whose every key draws nothing SKIPs rather ' +
      'than reporting a pass over an empty measurement; then the times NO key lands on (issue #403), where the ' +
      'runtime interpolates and the survey used to look at nothing — the same fade landing ON the folding key ' +
      'instead of before it, which left 8 triangles reversed at alpha 0.20 and gated green, now refused at a time ' +
      'the closed form solved for rather than sampled, with DW06\'s own rig beside it still green AND saying on ' +
      'the stats line that the scan looked, because a green that could equally mean "nothing was checked" is the ' +
      'failure this whole file is built against; the fold that has no fade in it at all — a mirror with a POSITIVE ' +
      'determinant, so both keys keep their winding while the straight line the runtime takes to get there is ' +
      'inside out for a third of the way — refused at `det((1−p)·I + p·M)`\'s own root to six decimals; the reason ' +
      'that case is a mirror and not a turn, which is that a yaw leaves y alone and so cannot fold between two ' +
      'unfolded keys at ANY pair of angles; a STEPPED segment, which interpolates nothing and holds its key\'s ' +
      'geometry — no new geometry, and yet the hole again, because what it holds that geometry across is a ' +
      'stretch of time whose alpha is the next key\'s business; a BEZIER segment, where the fraction the refusal ' +
      'prints is checked against spine-core\'s own `getCurvePercent` at the time the refusal names, because the ' +
      'scan reads the runtime\'s protected curve storage to invert it; the cost, as a structural figure rather ' +
      'than a stopwatch — a span nothing folds in costs no posed measurement at all, and one that does costs one ' +
      'per predicted window; and the claim that makes an unweighted mesh cheap, that one bone matrix cancels out ' +
      'of the sign comparison, checked by swinging the slot bone 140° and scaling it 2.5x0.4 across the same spans ' +
      'and reading the same fold time back to the last bit; and the case found by reading the arithmetic rather ' +
      'than by a rig failing — a quadratic opens either way, so the wrong-signed set is BETWEEN its roots or ' +
      'OUTSIDE them, and a span that is inside out at both ends and correct in the middle is two windows whose ' +
      'merge would have put the probe in the one part of it that is fine; and then the FRAME all of that is posed ' +
      'in (issue #407), because an animation a SLIDER applies is never played on a track and posing it as though ' +
      'it were is a frame no playthrough contains — the dial picks the time, so a slider sitting at its neutral ' +
      "overwrote the very alpha-0 key the exemption above reads and refused a correct rig. The slider's mapping is " +
      'inverted from a non-degenerate `from`/`to`/`scale` — degenerate in any of the three and a dropped or ' +
      'mis-signed term would still land — and the two frames are then built out of spine-core BY THIS FILE and ' +
      'their slot alpha read off each, drawn in the old one and not in the new; the inversion is load-bearing ' +
      'rather than a hint, because a solve aimed at the TIME absorbs a wrong sign and poses the right frame off ' +
      'the wrong arithmetic (measured, it does), so it aims at the value and a bad inversion reports the key ' +
      'unreachable instead; the wrap that makes a key unreachable for real — `local: false` on rotate, whose ' +
      "reader's whole range is [0, 360), over a range that runs past 360, refused now in the rig spec (issue #417 " +
      'closed the end #405 left open) and reached here through the ARTIFACT, which is where one can still arrive ' +
      'from — named on the stats line with the time the runtime lands on and the spans it bounds left unscanned, ' +
      'while the rig as it is actually spelled carries no such line at all; the red the frame does NOT relieve, ' +
      'where a slider applying ' +
      'ANOTHER animation holds the slot opaque while this one really is on a track; and two sliders on one ' +
      'animation, which are two frames, where a fold only one dial can reach is still refused by name; and then ' +
      'WHICH dial that frame is on (issue #419), because the search for it stopped at the first field whose probe ' +
      'moved the reading and a world scale is `sqrt(a² + c²)`, which `rotation` moves by 4e-10 of float noise — so ' +
      'every world scaleX / scaleY / shearY slider was named `rotate` and then solved through a field it can ' +
      'barely move, out to 4.9e9. Three such sliders, one per captured reader, with mappings unlike each other in ' +
      'every term so no two of the nine dial values can be confused, each now named as the rig declares it; the ' +
      'six existing rotate reaches unchanged as the negative control, since a fix that traded one wrong answer ' +
      'for another would look identical from here; the bound that replaces the runaway, asserted with its number ' +
      'on a rig whose dial crosses ±2^24 mid-animation, so keys inside it are still measured and the one outside ' +
      'is named rather than printed; and the two shapes an ambiguous discovery has, both reached by turning the ' +
      "dial bone's parent in the emitted skeleton — at 45° local x and local y move a world x EXACTLY equally and " +
      "the artifact breaks the tie, at 90° local x does not move it at all and the two answers are printed side " +
      'by side, with the figures of each asserted absent from the other; and then the same finding reaching a ' +
      'BUILD (issue #427), which is the loop anybody actually runs and which saw none of it, as the span of the ' +
      'animation each answer can select and the key times only one of them reaches — reported and never refused, ' +
      'because the driven field is the largest response the probe found and its reach therefore contains the ' +
      "artifact's, so a disagreement cannot cost the survey a frame, while every frame it does pose was checked " +
      'against `SliderPose.time` by the runtime itself; both branches held apart, the 90° rig naming two key ' +
      "times no settable `knob.x` reaches and a rig at tan θ = twice the tool's own margin still disagreeing " +
      'while both answers select the whole animation, its printed response checked against cos θ; and the two ' +
      'silences that make those readings mean anything — an AGREED dial adding not one reading to a stats line ' +
      'that does carry its slider frame, and a TIE printed as a tie with no second reach, since the probe named ' +
      'no field there and the artifact broke it), ' +
      '+ ' + n('deform-transform') + ' deform-transform controls (a yaw STATED on the key emitting the same grid table this file transcribes ' +
      'from docs/FACE.md §1 byte for byte, the same model past the fold angle still firing A39, the other three ' +
      'closed forms — affine, wave and bend — evaluated against arithmetic derived here, and the five refusals that ' +
      'keep a model from becoming a second answer: a run beside it, a start index, a parameter that would evaluate ' +
      'a DIFFERENT model — a radius inside the part, a mirroring determinant, a bend that reads and displaces one ' +
      "axis — a weighted attachment whose weights do not close at 1, which is the one weighting the arithmetic " +
      'cannot place, whose array is measured in influences on both ' +
      'sides of the encoding: the compiler refuses a 12-number run on it and A35 fires on the same run reached ' +
      'through the artifact; and a model the GEOMETRY sampled to nothing — a wave whose every vertex lands on a ' +
      'zero crossing and a bend over a span the part barely enters, both of which stated a deformation, emitted a ' +
      'run of zeros and gated green, since A35 is right that the run fits and A39 is right that no triangle moved ' +
      '(issue #350) — held apart from the identity a key MEANS by the control beside it, where `degrees: 0`, a ' +
      'whole revolution, `amplitude: 0`, `amount: 0` and `scale: [1, 1]` each still compile to that same all-zero ' +
      'run; then the weighting that used to be refused outright and is not (issue #389) — a quad shared between a ' +
      'bone at the origin and one turned 60° off it, whose every vertex spine-core puts at its own setup WORLD ' +
      'position plus the displacement the affine states THERE, and whose displacement is then CARRIED by the same ' +
      'blend the vertex is when one of the two bones turns: unturned on the corner off it, turned by the measured ' +
      "angle on the corner fully on it, and the weighted mix of both on the two shared corners — with the gate's " +
      'own generosity shown red-first on the two mistakes the expansion invites, the displacement written into one ' +
      'influence instead of all and the displacement written with no bone inverse at all, neither of which any ' +
      'validator assertion can see because both are well-formed runs of the right length), ' +
      "+ " + n('weight-order') + " weight-order controls (issue #1407: a mesh whose vertices list two bones heaviest-first, the shape the " +
      'Spine editor refuses and spine-core reads, building every vertex in one ascending order in the file and the model ' +
      'document alike and the same bytes as the spec written ascending, its authored deform runs moved with their influences; ' +
      'a mesh already in one descending order written as stated; the spec\'s order written back into the artifact firing ' +
      'A52 by mesh, vertices and bones in the same words on both suppliers, and so do three vertices in a cycle with no pair ' +
      'reversed, which the editor refuses too; and a skeleton with nothing weighted a SKIP), ' +
      "+ " + n('deform-report') + " deform-report controls (`explain`'s DEFORM block read as a subprocess prints the area and stretch " +
      'extremes the closed form predicts — the column-spacing ratios of docs/FACE.md §4.2 for a yaw and `sx·sy` with ' +
      'its two scale factors for an affine, whose product is the area ratio — while its reversal and collapse counts ' +
      "and its per-animation sample totals are A39's own, on a folded build and again on the same fold DECLARED, " +
      'where the gate SKIPs and the report goes on printing; the one quantity #296 asked for that cannot exist, ' +
      'measured as a differential against a mesh turned inside out reporting the same coverage to six decimals; one ' +
      'block for a model and its transcription, which emit identical skeletons and must differ only on the line ' +
      'naming the model; and the band INVERTED rather than folded, which A39 is right to pass and the block prints ' +
      'as a ratio on the wrong side of the model, with no reference render), ' +
      "+ " + n('group-member') + " per-member group-value controls (five separate bone tracks, one group track carrying a `v` map and one " +
      'carrying a `derive` model all emitting ONE skeleton — the transcribed spellings holding a table this file ' +
      "derived from docs/FACE.md §3 and §5 — the foreshortening's on-axis pair coming out equal from the arithmetic " +
      'rather than from a group entry, `pitch` reading the other setup coordinate, `stagger` moving every key time ' +
      'and no value, and the refusals that keep a per-member value from being a silent wrong answer: a member the ' +
      'group names twice, a stranger and an omission in both the value map and the depth table, an empty group, a ' +
      'model and a map on one key, a map on a bone track, one depth for five members, a projection the kind has not ' +
      'got, members under two parents, a foreshortening behind the axis, a `carried` the closed form never reads, ' +
      "and a member turned edge-on — plus `explain`'s MEMBER block read as a subprocess, whose rows quote the " +
      'emitted values and the depths that produced them), ' +
      `+ ${n('mesh-rasteriser')} mesh-rasteriser controls${meshRung.startsWith(',') ? meshRung : ''}` +
      ', + ' + n('mesh-outline') + ' mesh-outline controls (issue #368 — the two fields an editor import reported LOST on every ' +
      'mesh rigc wrote: `hull`, which used to go out as 0, and `edges`, which used to not go out at all. The hull ' +
      "is derived from the triangles rather than stated — a 5x5 grid's is its perimeter, 2·(5+5)−4 of 25 vertices — " +
      'and Spine reads it as the FIRST `hull` entries in order, so the four ways a vertex list cannot supply one ' +
      'are each refused by name with the walk to write instead: a row-major grid that interleaves perimeter and ' +
      'interior, a two-column strip whose every vertex is on the outline and whose hull polygon would still ' +
      "self-intersect (the shape the editor's own repair produced), a stated hull the triangles contradict, and " +
      "triangles that do not tile ONE outline in both its spellings — a doubled interior triangle, which breaks " +
      "Euler's count while the boundary still closes, and a doubled boundary one, which leaves the count intact " +
      'and opens the loop. The edges are written in the export encoding, index times two, outline loop first and ' +
      "then every interior triangle edge, on the authored grid and on the generated ring, ribbon and contour " +
      'meshes against the hull each fixture states; a mesh with no size takes its PNG’s, a stated size wins, no ' +
      'size at all is refused, and an edge list somebody authored passes through verbatim rather than being ' +
      "rewritten, because a transcription of an export carries only the edges its author drew)" +
      ', + ' + n('mesh-quality') + ' mesh-quality controls (issue #1224 — the geometry rows of `mesh-quality-report/1` on ' +
      'generated PLACEHOLDER plates, every expected figure derived from the plate built: a mesh against its own hull ' +
      'deviating zero with its raster rows equal to the legacy fit, a vertex moved in failing coverage and undercut at a ' +
      'named pixel, one pushed out reading its displacement within one cell, a spanned hole counted and not overshoot, a ' +
      'diagonal pinch exposing both labelled fills with the legacy fit unchanged, a flipped triangle and a sliver held at ' +
      'the A39 band from both sides, an edge crossing a region and one in its graded band held to the smallest bound on ' +
      'them, the five states kept apart — undeclared out of every pass count, a domain under its sample floor not ' +
      'measurable, a source that is not one loop reporting no counts rather than zeros — each refusal reached by one ' +
      'input and named, the raster increment in the row\'s own unit, and the document byte-identical across key orders; ' +
      'and stage B2\'s reduceMesh — a reduction that removes vertices only while every declared bound holds and names the ' +
      'bound that stopped it, a refinement that inserts only inside a region and its band until L(R) holds, each passing ' +
      'with the other idle, a weight-jump edge kept through retriangulation, a deform run remapped across removal and ' +
      'reorder and refused under an insertion, shares under the weight grid dropped and counted, evidence at one ' +
      'threshold never read at another, and each termination reached by one input)' +
      ', + ' + n('mesh-compare') + ' mesh-compare controls (issue #1230 — stages C1 and C2, `compareMeshesInMotion` through rigc\'s ' +
      'core poser on strip rigs compiled here: a mesh against itself reading 0 at every frame and a hull vertex moved k px ' +
      'reading k, no motion leaving motion null and a required motion unaccepted, a verdict that differs between phases ' +
      'naming both frames, a changed bone field and a changed physics setting refused naming the path and both values, ' +
      'one reset for every candidate with a changed dt moving the rows only where physics drives them, a sample on a shared ' +
      'UV edge carried to one point and one under overlapping UV triangles refused, a scaled setup reported as two ' +
      'singular scales, a nonzero warm-up refused, a selection frame never held out; and since C2 two candidates dropping the same art ' +
      'agreeing yet failing coverage, a rigid single-bone motion reading 0 with no interior vertex and a multi-bone bend without one ' +
      'failing at the bend frame, a reference failing its own coverage refused as a reference, a domain under its sample floor ' +
      'not measurable with hull samples not raising it, a duplicate candidate id refused naming both, the sample domain and ' +
      'count stated and lowered by a removed sample, and an allowlisted difference compared with a permitted fold listed, not zeroed)' +
      ', + ' + n('error-attribution') + ' error-attribution controls (a motion-spec fault names the motion file, a JSON parse failure ' +
      'reports a line number, and a `setup` entry that is not an object refused by name in both its spellings — ' +
      'the `null` that used to crash and the bare attachment name that used to compile green and hide the slot — ' +
      'with the documented `{ "attachment": null }` still hiding it), ' +
      `+ ${motion.cases} motion-spec parse controls (issue #307 — the motion spec reached the compiler as a CAST, so 24 ` +
      'malformed shapes compiled GREEN and 9 more crashed with a raw TypeError that named neither input file; ' +
      "each is now refused by a message naming the file, the key path, what the value actually is and the " +
      'spelling that works, and the two the issue named are #293\'s own — the attachment name written where ' +
      'its wrapper belongs, on a slot with no attachments and on a slot the rig does not declare, which the ' +
      'emit-path guard could not reach. Plus the three controls that keep the gate honest: an animation ' +
      `with no \`loop\` hint still accepted, every one of the ${motion.specs} motion specs in this repository parsing ` +
      'clean, and the walk that finds them skipping the local-only `scratch/` area, dot-directories and a dangling ' +
      'symlink rather than dying on one), ' +
      '+ ' + n('cli') + ' cli ergonomics controls (a scale key reporting its own x·y area factor beside the caveat that it is a reading and never a rule — the volume an animator asks about, which `explain` printed for the DEFORM spelling of squash and stretch and not for the scale spelling the guide recommends first — plus unknown command, bare invocation, `build --help`, `help <command>` as `<command> --help` on both entries, ' +
      '`--version`, `-v`, and the profile default in both directions — art only renderer policy objects to ' +
      'builds green with no flag and is refused by every rule under `--profile rig-play`, and the MESH report line ' +
      "quoting the rig's own triangle budget with the hole its outline encloses, or saying no budget is declared " +
      'while still reporting an authored coverage; plus the two halves of what the help says about a flag, held ' +
      'together by reading it rather than by naming one — every switch printed with no `<value>` column accepted ' +
      'bare, and every flag printed with one still refused when it is given none, which is the refusal that keeps ' +
      'the first from being satisfied by inferring switches from the next argument)' +
      `${launcher.startsWith(',') ? launcher : ''}` +
      roundtripRefusals +
      shippedDocs +
      skillSurface +
      currency +
      galleryTranscripts +
      docsTranscripts +
      docScripts +
      ', + ' + n('see-it') + ' see-it controls (a rig built from indexed+tRNS art and then RENDERED — issue #226 — its frame series, ' +
      'sidecar-declared frame size, motion between two of the frames, the decoder expanding palettes and greyscale ' +
      'to RGBA while still refusing a colour type that is not one, a preview embedding the skeleton, the atlas and ' +
      'one data URI per page under the names the player asks for, the player referenced rather than vendored, both ' +
      'commands in the help, and a misspelled --animation refused by name)' +
      ', + ' + n('geometry-export') + ' geometry-export controls (issue #864 — `render --geometry`, the numbers a frame ' +
      'set was drawn from: at a deform key\'s own time the export holds the vertices the deform survey posed, to two ' +
      'float32 half-ulps; the setup entry is the rest table bit for bit and every bone composes its parent\'s world ' +
      'with its own setup local; a region on a rotating bone is still in that bone\'s frame; two exports are byte-' +
      'identical and leave every other file a plain render writes unchanged; an unknown animation and a slot subset ' +
      'are refused by name with nothing written; the stretch formula AUTHORING §8 states, run off the parsed file ' +
      'alone, finds the triangle a closed form predicts and reads exactly 1 where nothing deforms; and a pose that is ' +
      'not finite is refused rather than written as null — and, since #873, refused by the framing as well, so plain ' +
      '`render`, `render --geometry`, `check` and the library export name one planted setup bone, one leaf beside ' +
      'finite bones and one key in the same sentence with nothing written, while a skeleton that draws nothing still ' +
      'says "posed no drawable attachment")' +
      ', + ' + n('parallax') + ' parallax geometry controls (issue #1662), + ' + n('extremes') + ' extremes controls (issue #1632: original vertex pairs, independent local channel extrema, alpha-aware diffs and native panels on both posers)' +
      ', + ' + n('pose') + ' pose controls (a rig rendered at a chosen scale and its placements read back out of the picture ' +
      'within a pixel, a degree and 8% — one PNG posed twice reported as TWO placements rather than picked ' +
      "between, a round part's rotation reported as free where nothing else is, a foreign part / a part the " +
      'canvas cannot hold / an all-transparent part each refused by their own reason, an occluded part whose ' +
      'residual rises while its placement does not move, a knocked-out ground read the same as a flat one, the ' +
      'declared scale window honoured in both directions, the command writing its JSON while a mistyped ' +
      'directory is refused by name, the same picture read twice reporting the same numbers rather than ' +
      'nearly the same ones — the objective divides since #306 — no polish ending on a worse residual than it ' +
      'started from, read through a trace that changes nothing it reports and whose coarse row is the field each seed was picked from, and the four floor-grid trials #865\'s ' +
      'finer grid lost to the refinement each placed at its truth — three polishes let out of a scale–position ' +
      'valley by a half-rung escape up, and a shin whose truth ranked past the old twelve read off its trace as ' +
      'carried to the answer — with the escaping trial read twice to the same bytes — and MOTION.md §6\'s ' +
      'stationary post, rebuilt from the page\'s own bytes, placed where the old search found it by the quarter-rung ' +
      'escape a half rung stepped over, read twice to the same bytes as well)' +
      ', + ' + n('pose-oracle') + ' pose-oracle controls (issue #909 — `tools/pose_oracle.ts`, the exam\'s pose oracle ' +
      'promoted into the tree as the document a second dumper has to be able to write: two dumps of one build equal to ' +
      'the byte under both physics modes, over every field the dump added; a dump against its twin IDENTICAL with exit ' +
      '0; one bone turned a degree in a copy of the build named first in every row by bone, animation and sample; a ' +
      'plant in each added field — a mesh vertex, the draw order, an event, a clip polygon and its end slot, a dark ' +
      'colour — named alone; the ill-conditioned rule reaching exactly the collapsed bone\'s subtree; six bad inputs ' +
      'refused with exit 2 and nothing written; stepped physics moving only what a physics constraint carries; and ' +
      'every public example\'s rigc rebuild posed against its export at the reading measured, with what the corpus ' +
      'cannot grade printed as a HOLE — or all of that last half a HOLE when the corpus is not fetched)' +
      ', + ' + n('local-adjust-context') + ' local-adjust context controls (issue #1540: current-entry time and identity after composition, unary compatibility and identical-history replay)' +
      ', + ' + n('core') + ' core controls (issue #925 — rigc\'s own core in `src/core/`, the second dumper of the pose ' +
      'oracle: `readModel` reading a built `rigc-compiled/1` document and refusing each plant by its path, two at ' +
      'once in one refusal; `dump --core` writing the setup bones twice to the byte, every block the core has not ' +
      'admitted `null` and named with its construct, a rig with a constraint left without setup bones naming its ' +
      'kinds, and bad inputs refused with exit 2; `compare` skipping by name a block one side leaves out, ' +
      'comparing nothing inside it and still naming a bone moved in a carried one, and refusing a block neither ' +
      'carries; the core importing nothing from the runtime and nothing impure, off the disk and through its value ' +
      'imports; and the gate\'s SKIP and REFUSED rows and the census held to a document counted by hand; then the ' +
      'equivalence, with the core\'s own evaluator: every recipe without a constraint posing its setup bones ' +
      'exactly as spine-core does, the rows with one skipped by construct, and what no row reaches printed as a ' +
      'HOLE; a hand-written probe posing all five inherit modes under turned, scaled, sheared and reflecting ' +
      'parents and the skin-required rule exactly as the runtime does; and one mode\'s sign flipped in a copy of ' +
      'the evaluator turning exactly the rows using it red; then the slots at the setup pose, issue #928: the reader ' +
      'holding colours, skins\' tables and sliders\' animations to what the writer writes and refusing every colour ' +
      'spelling whose reading is not a colour; every recipe posing its setup slots exactly as spine-core does, the ' +
      'ones with an ik, transform, path or physics constraint included, and a recipe whose slider keys a slot left ' +
      'out by name; a hand-written probe holding the skin rule, the names, the region paths and every byte of ' +
      'every channel to the runtime at tolerance zero; several skins on one placeholder shown to be the Spine ' +
      'file\'s order, which the model does not hold, and a disagreement left out by name; a slider shown to pose ' +
      'the slots its animation keys; and a channel misread and a wrong skin, each in a copy, turning exactly the ' +
      'rows using them red; then every drawn attachment\'s world vertices at the setup pose, issue #931: the reader ' +
      'holding every binding, link, clip end and region rectangle to what the writer writes; every recipe without ' +
      'a constraint posing its regions\' corners, its meshes\' vertices and its clipping polygons exactly as ' +
      'spine-core does, in its draw order, the skipped rows shown to move when posed off their hierarchy; a ' +
      'hand-written probe holding a mesh weighted over three sheared and reflecting bones, a trimmed region on a ' +
      'turned rectangle and a scaled page, a mirrored region, a sequence\'s setup frame, a linked mesh and both ' +
      'kinds of clip to the runtime at tolerance zero, with the double reading, the ignored trim and the first ' +
      'frame each named red and a null rectangle left out by name; and a scaled weight and rotated corners, each ' +
      'in a copy, turning exactly the rows using them red; then construct four, issue #936, every animation\'s bone and slot timelines at the ' +
      'oracle\'s sample times: the reader holding every key to the writer\'s channels and spellings and refusing ' +
      'what the runtime cannot apply; the Bézier shown to be the runtime\'s ten-piece polyline by forward ' +
      'differences over the numbers as stated, with every rejected reading held missing; the key search and each ' +
      'bone kind\'s rule, and each colour rule, read off spine-core\'s own dump and posed exactly; every bone and ' +
      'slot timeline kind on a hand-written probe at tolerance zero; every recipe\'s every animation posed exactly ' +
      'as spine-core does, on the grid and densely, the constrained rows\' bones skipped by construct and one of ' +
      'them shown to move; a handle moved, a sign flipped and the key search off by one each turning exactly the ' +
      'rows they move red; the sample blocks absent by name, matched by animation and timed by every timeline; ' +
      'the census held to a document counted by hand; and every kind and curve no row reaches a HOLE the probe ' +
      'covers; then construct five\'s first cut, issue #938, the update order and the ik and transform constraints: ' +
      'the reader holding each record and timeline to what the writer writes; the one- and two-bone solvers, the ' +
      'transform over every mapping and mode, the order over random rigs of several constraints and a world-space ' +
      'edit read back into local values each posed exactly as spine-core does at a ten-thousand-unit amplifier; the ' +
      'degenerate cases measured and an ik on the root refused where spine-core throws; the timelines at a sample ' +
      'time; every row declaring only ik and transform posed exactly on every block, the rest skipped naming the ' +
      'later kinds; a mix scaled, a bend flipped and two constraints swapped turning only rows using them red; ' +
      'every field no row reaches a HOLE a probe covers; and the census counted by hand)' +
      (emitHashesBad === null
        ? ''
        : ', + ' + n('emit-hashes') + ' emit-hashes controls (issue #914 — `tools/emit_hashes.ts`, the byte-identity ' +
          'instrument step 1 of #380 is gated by: two gallery rigs built twice through the CLI, at two work depths, ' +
          'hashing equal to the byte; one number moved in a spec copy named as the one recipe and the one file it ' +
          'changed; a refused build recorded as its exit code and named against its green twin; the tree\'s recipes ' +
          'covering every gallery rig and every fetched export with no finding; bad inputs refused with exit 2 ' +
          'and nothing written; and — issue #930 — the tracked gallery base byte-identical to what `base` writes on ' +
          'this tree, a hand-edited copy reading STALE, and a gallery build moved on purpose named by row, file and ' +
          'the one command that refreshes the base; and — issue #1093 — `tools/hull_ceiling.ts`, the polygon-packing ' +
          'ceiling: an opaque rectangle its own hull, contour and floor with one cleared texel separating the three, one ' +
          'opaque texel outside a hull separating the drawn floor from the raw count, and a transparent region named by ' +
          'page; a trimmed mesh hull read in the drawing and cut to the kept rectangle; a tracer that answers the ' +
          'rectangle named by region on a gallery rig; a mesh named past its key and a linked mesh in a second skin each ' +
          'reaching the region the runtime reaches, the key-only reading refused by name; one drawing at four turns ' +
          'reading the same in every column, its window equal to extractRegion\'s lift; and — issue #1157 — a region ' +
          'on a page with no alpha, and an `islands` and a `pinch` refusal on a page with alpha, each counted as its ' +
          'rectangle in the converted columns, the silhouette-for-refused arithmetic planted back read by its figure; ' +
          'and — issue #1140 — every tool that builds recipes, run by hand, removing the work directory it made on ' +
          'every exit path unless --keep-work)') +
      (renderHashesBad === null
        ? ''
        : ', + ' + n('render-hashes') + ' render-hashes controls (issue #965 — `tools/render_hashes.ts`, the render-identity ' +
          'instrument step 3 of #380 is gated by: two gallery rigs built and rendered twice, at two work depths, hashing ' +
          'equal to the byte over frames, sheets, geometry, the sidecar, the setup pose and the bone snapshots; one bone ' +
          'moved in a spec copy named as the one row; a refused build recorded unrendered and named against its green ' +
          'twin; bad inputs refused with exit 2 and nothing written; the tracked gallery base byte-identical to what ' +
          '`base` writes and holding PNG pixel hashes only; a gallery render moved on purpose named by row and the one ' +
          'command; a PNG re-encoded at another deflate level read as the same render while one moved channel is not; ' +
          'and — issue #1140 — a hand run removing the work directory it made on every exit path unless --keep-work)') +
      ', + ' + n('model-bones') + ' model-bones controls (issue #915 — the compiled model\'s first record: `emitBones` ' +
      'restating a bone with every key in the constructor\'s order, which the key-order pass cannot restore for a key its ' +
      'row does not list; a name alone emitting the name alone; the mode and the skin flag under the Spine spellings; a ' +
      'model chain and its emitted twin posing to the bit through every inherit mode; every compiled rig\'s bones being ' +
      'its model through the emitter, with its setup pose to the bit; `compile.ts` emitting the bones once and naming no ' +
      'Spine bone; and, against the tracked gallery base or a fuller one `RIGC_EMIT_HASHES_BASE` names, two gallery rigs hashing identical to its rows)' +
      ', + ' + n('model-vertices') + ' model-vertices controls (issue #917 — mesh, path, bounding-box and clipping ' +
      'attachments as model records whose weighted vertices name their bone: the by-name binder through the emitter ' +
      'writing the removed index encoder\'s run number for number; a reversed bone order moving every emitted index and ' +
      'no binding; an unweighted run emitted verbatim at the uv count; an authored raw run decoded to names once and ' +
      'emitted as stated, with the runs the model cannot hold refused by name; each kind\'s keys in its builder\'s ' +
      'order, which the key-order pass cannot restore; the deform geometry and a path\'s measured lengths read off the ' +
      'model equal to the old decode of the file, to the bit; every compiled rig\'s attachments being its model through ' +
      'the emitter, with `compile.ts` binding by name; and, against the tracked gallery base or a fuller one `RIGC_EMIT_HASHES_BASE` names, every gallery rig hashing ' +
      'identical to its rows)' +
      ', + ' + n('model-records') + ' model-records controls (issue #919 — slots, region and linked-mesh attachments, skins, ' +
      'constraints and events as model records, the Spine emitter their one writer: each record kind\'s keys in its ' +
      'constructor\'s order, which the key-order pass cannot restore; a null setup attachment, a zero region placement, a ' +
      'link at the parser\'s defaults and a physics component at 0 or parameter at its default each held in the model ' +
      'and left out of the file by the emitter; the physics table and the rig writing two orders; `default` first and ' +
      'the editor\'s order over three named skins; every compiled rig\'s records being its model through the emitter, ' +
      'untouched by the passes; a draw-order offset and an `rgba2` key refused off the model in the words they were; ' +
      '`compile.ts` naming no Spine record type; and, against the tracked gallery base or a fuller one `RIGC_EMIT_HASHES_BASE` names, every recipe with its inputs ' +
      'here hashing identical to its rows)' +
      ', + ' + n('model-animations') + ' model-animations controls (issue #921 — the animations as model records, the Spine emitter ' +
      'their writer: the groups in `readAnimation`\'s order, each only when non-empty; a name set the editor could key two ' +
      'ways refused by the emitter in the words `compile` raises; the physics timeline that names no constraint written ' +
      'under the empty name where its track stands; an ik key holding the flags in effect and the file carrying the ' +
      'constraint\'s where the key is silent; a named easing over a hold held and written `stepped`; every key a fresh copy ' +
      'in its own order; every compiled rig\'s animations being its model through the emitter, untouched by the passes; ' +
      'draw-order moves held as stated and written in setup order; `compile.ts` naming no Spine animation type; the ' +
      'model in the spec\'s order and the file in the editor\'s; and, against the tracked gallery base or a fuller one `RIGC_EMIT_HASHES_BASE` names, every recipe with ' +
      'its inputs here hashing identical to its rows)' +
      ', + ' + n('chainfit') + ' chainfit controls (one skeleton rendered at two setups so every hinge is a subtraction: the chain ' +
      'composition reproducing the renderer to 0.001 px with one anchor and the hinge window shut, three parts ' +
      '`pose` declines — an arm across the trunk and one plate at two mirrored pivots — recovered inside a pixel ' +
      'and 3° with a fourth arriving two links out under a trunk-only anchor, every one of their residuals lower ' +
      'over the visible pixels than `pose`\'s over all of them, a part the trunk covers ranking the truth first or ' +
      'refusing by the visibility floor with the measured share in the message, `--hinge 12,12` pinning every ' +
      'chain answer to 12° and every scale to the anchor\'s — which no four-degree search could be — the same ' +
      'floor lifted by `--min-visible 0`, a frame with nothing in it refusing every part `no-anchor` by bone, a ' +
      'sheared bone / a mesh attachment / an unresolvable image each refused by their own reason and object, and ' +
      'the command writing its JSON while --anchor with --scale is refused as the contradiction it is; then the ' +
      'INWARD step on a THIRD frame of the same rig with the whole figure turned on `trunk` — because a bone at ' +
      'world rotation 0 cannot see a rotation-sign error in what places it — where two anchored children of a ' +
      'bone with no placed ancestor determine it to 0.00 px of the renderer\'s own answer and the outward walk ' +
      'then resumes through it, each part below saying truthfully whether its trunk was read or determined; a ' +
      'THIRD anchored child agreeing to 0 px and the same three with one displaced 4 px reporting 1.95 px of ' +
      'self-disagreement over a placement that moved 3.20 px, which is the field refusing to absorb an error big ' +
      'enough to move the answer; one anchor below a bone refused `no-bracket` while a limb with nothing anywhere ' +
      'keeps `no-anchor` in the same report, because the repair is different; an art-less bone between the two ' +
      'composed through and NAMED as carried, and the same bone with its scale left free rejecting that ' +
      'determinant by name instead; the lever floor refusing the same two anchors at `--inward-lever 1000` with ' +
      'the measured 27.3 px span in the message; and the whole step inert on the untilted frame, where the ' +
      'outward walk already answers)' +
      ', + ' + n('ballot') + ' ballot controls (two candidates embedded whole in one page, neutral A/B panes with both source paths ' +
      'in the manifest and nowhere else, a ballot id that derives from the candidate digests and changes when the ' +
      'panes swap, a winner and a tie each landing as a ledger line carrying the winning DIGEST and its coverage, ' +
      'four tampered results — a forged digest, a choice that is not on the ballot, a reason code contradicting the ' +
      'choice, and a duplicate — each refused by its own rule name with nothing appended, --again recording a ' +
      'deliberate re-vote as attempt 2, the candidate count bounded at both ends with a repeated --candidate ' +
      'elsewhere refused as the typo it is, an animation no candidate has refused by name, `vote` in the help, and ' +
      'the player referenced rather than vendored)' +
      ', + ' + n('copy-images') + ' copy-images controls (self-contained out dir, unchanged default, deterministic basename collision, ' +
      'skeleton.images pointing at --out itself under the flag and at the parts directory without it, the whole emit ' +
      'byte-identical from a second checkout location, a declared images path carried through and overridden only ' +
      'by the flag, an --atlas-in build naming the same parts directory as its loose twin, and parts in two ' +
      'directories writing no single path)' +
      ', + ' + n('bilinear-sampling') + ' bilinear-sampling controls (a transparent texel getting no vote in the colour with the straight ' +
      'average beside it as the red-first control, the alpha channel bit-identical over 4900 ragged taps and an ' +
      'opaque tap unchanged to the last bit, the #292 overlap rendered and re-rendered byte for byte, the same ' +
      'tap across a SILHOUETTE charging `pose`’s objective for coverage and no colour — #306, where the straight ' +
      'arithmetic charges 0.68 for a placement that disagrees with nothing — and the scan that keeps the straight ' +
      'tap a control by having no caller in `src/` at all)' +
      ', + ' + n('packer') + ' packer/importer controls (shared pages on power-of-two edges, or under --page-edges free on a smaller page ' +
        'within PK05\'s bound and refused by name when misspelled, every region a lossless copy, two ' +
      'packs byte-identical from shuffled input, the padding respected on every pair, a packed render that never ' +
      'reads a wrong texel with the gutterless case three orders of magnitude louder, an oversized part and a ' +
      'spill both named — each spilled page only as big as what is on it, cross-checked against the single-page ' +
      'path — where PK05\'s last bit is and is not (a packed REGION\'s sampling coordinate recovers exactly and ' +
      'a MESH\'s cannot, because spine-core stores mesh page UVs in float32), a packed atlas gating green under ' +
      'the RENDERER profile with the two ways a foreign tiling is refused by name and the opaque part on a ' +
      'shared page that A19 still has to name, ' +
      'the unpacked emit asserted as literal text, three refused flag pairs, and an importer ' +
      'that round-trips rigc\'s own pack, lands the runtime\'s UVs on the drawing, refuses a missing region, a ' +
      'size conflict, an absent page and a rectangle off its page, names the ATLAS rather than a file when an ' +
      "optional state is not in the pack, and divides an imported size by the page's `scale:` while leaving a pack " +
      'that declares none byte-identical to the loose build, ' +
      'plus the three that read a pack which TURNS a region — every rotation the runtime distinguishes lifting the ' +
      'drawing back byte for byte off a synthetic turned page, with no fixture part its own rotation; the authored ' +
      'mesh of issue #570 printing the loose build\'s fit figure at each of them while three packs whose `rotate:` ' +
      'line contradicts their own pixels print a different one; and a contour generator emitting a byte-identical ' +
      'skeleton whether it traced the loose PNG or the turned pack — and beside them the page RECTANGLE such a ' +
      'region occupies, which A06 has to print and A19 has to open: the same reading at both quarter turns, and ' +
      'every one of a page of solid parts still named at each rotation, where the transposition applied at 90 ' +
      'alone had A19 measuring two opaque rectangles green at 270; and — issue #1099 — `--pack-shape polygon`: two ' +
      'polygon packs byte-identical and none larger than the rect pack, every texel within a tap of what a region ' +
      'draws its own with a later-wins drawing named, a neighbour inside an understated hull and a padding-free ' +
      'footprint test each named by the geometric check the gate will make, a pack with no mesh footprint the rect ' +
      'pack byte for byte, the pack line ending in the shape under both, the flag refused by name, and the ' +
      'footprint set equal to the closed polygon on dyadic shapes and only ever grown elsewhere, and a polygon pack ' +
      'that spills writing no more pages than rect where a cell-area bound refused every width of its first page)' +
      ', + ' + n('repack') + ' repack controls (issue #1169 — `rigc repack`, a packed build repacked from its own output: a gallery ' +
      'rig repacked under its own settings comes back byte for byte, and under `--page-edges free --pack-shape polygon` keeps ' +
      'every texel each region owns and the skeleton\'s bytes, read back here off both page sets — with the whole-rectangle ' +
      'comparison shown to fail there, which is why the footprint is the comparison; a region moved one texel against the ' +
      'build\'s own document, a missing page, a region named twice, a page scale and premultiplied alpha each refused by name ' +
      'before a work directory exists; one texel flipped in a lifted part refused by check (a) on a green gate, and a ' +
      'skeleton the rebuild does not write byte for byte refused by check (b), neither writing anything; a build whose header ' +
      'is its stage — the shape written before 2.2.0 — refused naming every moved path and the flag, written under ' +
      '`--accept-skeleton-differences` with every path printed and the setup-pose box in its header, a region difference still ' +
      'refused under the flag, and the flag beside a skeleton that needs none saying it accepted nothing; regions laid turned ' +
      'and trimmed accepted and exact; the flags build --pack takes and no other; the second entry writing the same files; ' +
      'a build carrying a stage box repacked with `--stage-box` keeping its declared stage, without it keeping its skeleton while ' +
      'the stage line names the header box and the flag, and `--stage-box` on a slot that is not a box refused in ingest\'s words; ' +
      'issue #1339 — `--keep-pages`, the model document alone for the pages already in place: on two gallery rigs every input ' +
      'file the same bytes after and the document stating the atlas as it stands beside the skeleton on disk, its poses equal ' +
      'to build\'s document at tolerance 0 and render drawing build\'s pixels from the untouched pages; a renamed region, a ' +
      'skeleton the rebuild differs from, a line the document has no field for and an existing document refused by name; a ' +
      'turned region stated while a trim moves only the header box, which check (b) names; and a texel edited after the pack ' +
      'not seen, the limit the help states; ' +
      'and no rigc-* directory left in tmpdir() by any run, a red gate exiting from inside runBuild included)' +
      ', + ' + n('slider-reader') + ' slider-reader controls (the twelve-cell table in AUTHORING §3.5.2.1 re-measured through spine-core ' +
      'and compared to what the doc states, two-sided — nothing left a stated bound AND every stated end is ' +
      'reached, so neither a loosened nor a tightened cell survives — with the parse itself asserted first, the ' +
      'reader classes cross-checked by `instanceof` against what rigc\'s own `property` strings produced, the ' +
      'all-zero offsets array read off a live Slider, the eighteen unbounded ends made to run past ±1e6, the ' +
      'wrap shown to REACH 360 from a threshold bisected on `v + 360 === 360` and compared to the one the guide ' +
      'prints, the 5.3e-6° hole at 180 measured from both branches, the scale floor attained exactly by a ' +
      'degenerate bone with a negative scale reading positive, the same range compiling under `local: true` for ' +
      'all six properties while its `rotate` world twin is refused, and a constrained bone shown to read a ' +
      'decomposition rather than the number it was given)' +
      (atlasReaderBad === null
        ? '\n  ⚠️ The example corpus is absent, so the atlas READER was never compared against spine-core in this ' +
          'run — `src/atlas.ts` holds a second parser for the format and this run does not cover it.'
        : ', + ' + n('atlas-reader') + ' atlas-reader controls (every field of every corpus region against the runtime\'s own parse, ' +
          "every corpus region LIFTED to the texels `MeshAttachment.computeUVs` samples for it — the turned ones " +
          'included, each of which lifts differently when the turn is ignored — page-name rewriting that touches ' +
          'only the name lines, the two readers of `scale:` held to one answer, every descaled corpus region ' +
          'measured against the loose drawing beside it, and the page rectangle each region occupies read back ' +
          'off the extent the runtime samples for it — with the count of corpus regions this population is BLIND ' +
          'to, the ones packed at 270 whose drawing is square, printed beside it)') +
      generations +
      ingestRoundTrips +
      loopSeam +
      runTally +
      gateHelpers +
      corpus +
      (meshRung.startsWith(',') ? '' : meshRung) +
      (emitHashesBad === null ? '\n  ⚠️ Fewer than two gallery rigs, so no build was hashed across two runs (issue #914) in this run.' : '') +
      (renderHashesBad === null ? '\n  ⚠️ Fewer than two gallery rigs, so no render was hashed across two runs (issue #965) in this run.' : '') +
      (modelBones.gateHole ? '\n  ⚠️ Neither RIGC_EMIT_HASHES_BASE nor the tracked tools/emit_hashes.base.json gave a base hash document, so byte identity against a base commit (issue #915) was not measured in this run.' : '') +
      (modelVertices.gateHole ? '\n  ⚠️ Neither RIGC_EMIT_HASHES_BASE nor the tracked tools/emit_hashes.base.json gave a base hash document, so the vertex attachments\' byte identity against a base commit (issue #917) was not measured in this run.' : '') +
      (modelRecords.gateHole ? '\n  ⚠️ Neither RIGC_EMIT_HASHES_BASE nor the tracked tools/emit_hashes.base.json gave a base hash document, so the structural records\' byte identity against a base commit (issue #919) was not measured in this run.' : '') +
      (modelAnimations.gateHole ? '\n  ⚠️ Neither RIGC_EMIT_HASHES_BASE nor the tracked tools/emit_hashes.base.json gave a base hash document, so the animations\' byte identity against a base commit (issue #921) was not measured in this run.' : '') +
      (modelDocumentRun.gateHole ? '\n  ⚠️ Neither RIGC_EMIT_HASHES_BASE nor the tracked tools/emit_hashes.base.json gave a base hash document, so that the model document is the only difference from a base commit (issue #922) was not measured in this run.' : '') +
      (launcher.startsWith(',') ? '' : launcher) +
      (gallery.examples > 0
        ? `\n  + every one of the ${gallery.examples} gallery example(s) compiled twice — once, and once more for the determinism check over every file build writes — and gated green under BOTH profiles`
        : '\n  ⚠️ No gallery/ directory, so no complete rig over real art was compiled in this run.') +
      (cuts.cuts > 0 ? `\n  + the extra suite gated ${cuts.cuts} registered cut(s) green` : '') +
      "\n  Each suite's own positive control is printed by name in its section above.",
  );
  // After the summary, so nothing the summary reads can throw past a document that says 0.
  writeMerged(0);
}

initializeCoreSuite({
  LATER_KINDS,
  LATER_WORDS,
  corpusCaseVerdict,
  corpusHoleLines,
  CORE_CORPUS_CASES,
  JOBS,
  CORE_UNITS,
  CORE_UNITS_HEAVIEST_FIRST,
  CORE_UNIT_LISTS,
  coreUnitBatch,
  runStates,
  WALK_MODULES,
  BONE_POSER_MODULE,
  sameLeaves,
  NOSKIN_SEED_ATLAS,
  corpusControlOrder,
  coreSuiteSourcePlant,
  coreCorpusReading,
  ROW_FORMING,
  TRANSCRIPTION_CLAIMS,
  ADDITIVE_SEED_ATLAS,
});

main();
