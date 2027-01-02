#!/usr/bin/env bun
import {
  RunTally,
  selftestSource,
  onlyRefusal,
  partialVerdict,
  shardVerdict,
} from './selftest/harness/run-tally.ts';
import { checkTallyMemory } from './selftest/harness/tally-memory.ts';
import { checkTallyShards } from './selftest/harness/tally-shards.ts';
import { checkTallyTemp } from './selftest/harness/tally-temp.ts';
import { type ParallelUnit, type UnitResult } from './selftest/harness/unit-probe.ts';
import { checkTallyCases } from './selftest/harness/tally-controls.ts';
import { runPackerSuite, type AnchorRow, type AnchorUnitSpec } from './selftest/suites/packer.ts';
import { runMeshCompareSuite } from './selftest/suites/mesh-compare.ts';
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
import { tallyFaults } from './selftest/harness/tally-cases.ts';
import { runUnitProcess } from './selftest/harness/unit-dispatch.ts';
import { installSuiteConsoleHook, prepareMergeRun, prepareShardRun, sweepStaleRunTemp } from './selftest/harness/run-setup.ts';
import { applyMemoryCeilingAndBases, collectFloorFaults, printFailureReport, printRunReport, writeMergedDocument, writeShardDocument } from './selftest/harness/run-outcome.ts';
import { runIngestSuite } from './selftest/suites/ingest.ts';
import { runPoseOracleSuite } from './selftest/suites/pose-oracle.ts';
import { runGenerationSuite } from './selftest/suites/generation.ts';
import { reportCase } from './selftest/support/report.ts';
import { configureHarnessTemp } from './selftest/support/harness-temp.ts';
import { initializeSupplierJournal } from './selftest/support/supplier-journal.ts';
import { initializeSeededDraws } from './selftest/support/seeded-draws.ts';
import { runSeededRandomSuite } from './selftest/suites/seeded-random.ts';
import { initializeLegacyFixtures, OVERLAY, ARTICULATED } from './selftest/support/legacy-fixtures.ts';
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
import { tmpdir } from 'node:os';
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
import { runCurrencySuite } from './selftest/suites/currency.ts';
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
import { runRigSuite } from './selftest/suites/rig-spec.ts';
import { runStaticRigSuite } from './selftest/suites/static-rig.ts';
import { runDrawOrderSuite } from './selftest/suites/draw-order.ts';
import { runKeyTimeSuite } from './selftest/suites/key-time.ts';
import { runEventSuite } from './selftest/suites/event.ts';
import { runConstraintAndDeformSuite } from './selftest/suites/constraint-deform.ts';
import { runHoldCurveSuite } from './selftest/suites/hold-curve.ts';
import { runPathAndSliderSuite } from './selftest/suites/path-slider.ts';
import { runEditorRoundtripSuite } from './selftest/suites/editor-roundtrip.ts';
import { runEmitHashesSuite } from './selftest/suites/emit-hashes.ts';
import { runSuite } from './selftest/support/legacy-fixture-rows.ts';
import { legacySuites, packFixtures } from './selftest/harness/fixture-wiring.ts';
import { printGreenSummary } from './selftest/harness/run-summary.ts';
import { runCutsSuite } from './selftest/suites/registered-cut.ts';
import { runCliSuite } from './selftest/suites/cli.ts';
import { runLauncherSuite } from './selftest/suites/bin-launcher.ts';
import { readHarnessArguments, type HarnessFlag } from './selftest/harness/arguments.ts';
import { checkHarnessFlags } from './selftest/harness/flag-controls.ts';
import {
  inParallel as runParallel, maxRssScale, PROCESS_RESOURCE_USAGE, UNIT_DRIVER, CALIBRATION_BYTES, spawnMaxRssScale,
} from './selftest/harness/parallel.ts';
import {
  selftestUnitWork, inUnits as runAnchorUnits, unitValues,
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
  sweepStaleRunTemp();
}

initializeLegacyFixtures();

const SUITES = legacySuites();
const PACK_FIXTURES = packFixtures();

initializeSupplierJournal();

initializeSeededDraws();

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
    runUnitProcess(UNIT, JOBS);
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
  if (SHARD !== null) prepareShardRun(tally, import.meta.dir, SHARD);
  if (MERGE !== null) prepareMergeRun(tally, MERGE, source);
  const restoreConsole = installSuiteConsoleHook(tally);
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
  restoreConsole();
  if (tally.replay !== null && tally.registered.length !== tally.replay.registered.length) {
    tally.replay.refuse(`this merge registers ${tally.registered.length} suite(s) and the shards registered ${tally.replay.registered.length}`);
  }
  const writeShard = (exit: number, faults: readonly string[], wall: number): void =>
    writeShardDocument(tally, TALLY_OUT, source, JOBS, exit, faults, wall);
  const writeMerged = (exit: number): void => writeMergedDocument(tally, TALLY_OUT, source, exit);

  // A name `--only` gave that no `tally.of` above registers (issue #937). Read
  // off the calls that just ran rather than off a list kept beside them.
  const refused = onlyRefusal(tally);
  if (refused !== null) {
    for (const line of refused.lines) console.error(line);
    process.exit(refused.code);
  }
  console.log('');
  const wallSeconds = performance.now() / 1000;
  const floorFaults = collectFloorFaults(tally, import.meta.dir, SHARD, wallSeconds);
  if (floorFaults.length > 0) {
    console.error('rigc selftest: this run cannot account for itself — that is not a pass, it is an empty gate');
    for (const fault of floorFaults) console.error(`  ${fault}`);
    writeShard(2, floorFaults, wallSeconds);
    writeMerged(2);
    process.exit(2);
  }
  printRunReport(tally, wallSeconds);
  const partial = partialVerdict(tally) ?? shardVerdict(tally);
  if (partial !== null) {
    writeShard(partial.code, [], wallSeconds);
    for (const line of partial.lines) console.error(line);
    process.exit(partial.code);
  }
  const bad = tally.failures;
  if (bad > 0) {
    printFailureReport(tally, bad);
    writeMerged(1);
    process.exit(1);
  }
  applyMemoryCeilingAndBases(tally, {
    runnerDir: import.meta.dir,
    jobs: JOBS,
    writeMemoryBase: WRITE_MEMORY_BASE,
    writeShardsBase: WRITE_SHARDS_BASE,
    writeChildrenBase: WRITE_CHILDREN_BASE,
    resetChildrenBase: RESET_CHILDREN_BASE,
    writeMerged,
  });
  printGreenSummary({
    tally, breaks, tolerances, diffBad, checkBad, boneDistBad, meshRungBad, meshCheckBad,
    launcherBad, motion, docsQuotes, atlasReaderBad, emitHashesBad, renderHashesBad,
    modelBones, modelVertices, modelRecords, modelAnimations, modelDocumentRun, gallery, cuts,
  });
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
