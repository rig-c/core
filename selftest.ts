#!/usr/bin/env bun
import { anchorRowOf, runPackerSuite, type AnchorRow, type AnchorUnitSpec } from './selftest/suites/packer.ts';
import { meshCompareUnitWork, runMeshCompareSuite, type MeshCompareUnitSpec } from './selftest/suites/mesh-compare.ts';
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
import { ATLAS_EDIT_TWIN } from './selftest/support/atlas-fixture-probes.ts';
import { weightRuns, A39 } from './selftest/support/mesh-geometry-probes.ts';
import { tempCensus, tempGrowth } from './selftest/support/temp-observation.ts';
import { EVAL_ARGV_SLOT } from './selftest/support/unit-eval-source.ts';
import { runIngestSuite } from './selftest/suites/ingest.ts';
import { LINK_GEOMETRY_IS_ENCODING } from './selftest/support/build-probes.ts';
import { type TallyHarnessSources, readTallyHarnessSources } from './selftest/support/harness-sources.ts';
import { PATH_TRACK, threeTipsRig, threeTipsMotion } from './selftest/support/rig-fixture-variants.ts';
import { withoutStageBox } from './selftest/support/skeleton-probes.ts';
import { runPoseOracleSuite } from './selftest/suites/pose-oracle.ts';
import { runGenerationSuite } from './selftest/suites/generation.ts';
import { floorProbes } from './selftest/support/floor-probes.ts';
import { firstFew, probeDetail, reportCase } from './selftest/support/report.ts';
import { checkSelftestStateSplit } from './selftest/support/state-split-evidence.ts';
import { codeOnly } from './selftest/support/code-only.ts';
import { specifiersOf, srcPopulation } from './selftest/support/core-source-scan.ts';
import { ROOT } from './selftest/support/root.ts';
import { SYSTEM_TEMP, configureHarnessTemp, harnessTemp } from './selftest/support/harness-temp.ts';
import { STALE_ROOT_AGE_HOURS, STALE_ROOT_NAME, sweepStaleRoots } from './selftest/support/stale-roots.ts';
import { writeProbeRig } from './selftest/support/probe-rig.ts';
import { STATIC_MOTION, staticMotionIn } from './selftest/support/static-motion.ts';
import { withoutStated } from './selftest/support/emit-hash-helpers.ts';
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
  initializeSupplierJournal,
  type SingleTwin,
  type ModelTwin,
  type TwinOutcome,
  type SupplierMark,
  type SupplierDelta,
} from './selftest/support/supplier-journal.ts';
import { initializeSeededDraws, SEEDED_DRAWS, unrecordedRandom, XORSHIFT32_PERIOD } from './selftest/support/seeded-draws.ts';
import { initializeLegacyFixtures, OVERLAY, ARTICULATED, CONTAINED, optsForFixture, type Options } from './selftest/support/legacy-fixtures.ts';
import { buildRootIn } from './selftest/support/omission-builds.ts';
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
import { RIG_BONE_INHERIT } from './src/rig.ts';
/**
 * rigc selftest — proof that the validator can go RED.
 *
 * A gate nobody has seen fail is not a gate. There are at least six ways to write
 * a wrong skeleton that Spine's own parser accepts without a murmur, so this file
 * takes real compiled artifacts, breaks them one way at a time, and asserts that
 * the named assertion fires for each break.
 *
 * There is a positive control for every suite too (the pristine artifacts must
 * come back with zero failures) — without it a validator that failed everything
 * would look like a validator that worked. A check with no positive control
 * manufactures false greens.
 *
 *   bun selftest.ts                      the public suite: everything below
 *   bun selftest.ts --help               every argument it takes, from the one
 *                                        table its readers answer to
 *                                        (`HARNESS_FLAGS`); any other is refused
 *                                        by name before anything runs
 *   RIGC_EMIT_HASHES_BASE=<hashes.json> bun selftest.ts
 *                                        the step-1 gates (MB07, MV09, MS12, MA12,
 *                                        MD07) held to that fuller base document
 *                                        instead of the tracked gallery base,
 *                                        tools/emit_hashes.base.json (issue #930)
 *
 * ## The public suite runs on fixtures this file generates
 *
 * ⭐ A break has to be aimed at something real to be a break at all: a mutant
 * names an attachment, a bone, an animation, and edits it. That used to make this
 * suite fixture-bound to one private project's art — a gate a fresh clone could
 * not run, which is the tool's central claim left undemonstrable by anybody who
 * did not already have the fixtures.
 *
 * So the fixtures are written fresh into a temp directory on every run, by
 * [`fixtures/public.ts`](fixtures/public.ts). Nine of them, one per shape the
 * assertions care about: `overlay_probe`, `articulated_probe`,
 * `contained_probe`, `segments_probe` (with no manifest), `skirt_probe`,
 * `pass_through_probe`, `leg_stop_probe`, `overlap_probe` and `preroll_probe`. Two further suites build their own even smaller rigs inline
 * (static rigs, draw-order timelines).
 *
 * Other suites measure against the official Spine example corpus that
 * `bun run fetch-examples` downloads. How many is deliberately not stated here.
 * The count that used to close this sentence said `two`; when it was finally
 * measured the corpus-absent run printed a HOLE under seven suite headers, and
 * an EIGHTH suite turned out to read the corpus without printing one at all
 * (issue #617) — so the figure was wrong, and the thing it was wrong about was
 * not the one anybody was counting. The run prints the list itself now, because
 * a suite that reads the corpus reports its absence BY NAME — a HOLE, never a
 * pass — and `TY20` holds those two readings of the tree against each other.
 *
 * ## What `--cuts` adds
 *
 * A cuts table is a project's own registry of cuts with measured art behind them.
 * When one is supplied, an EXTRA suite compiles every cut in it and holds the
 * result to the same gate — a regression test for the owning project, run against
 * the real geometry the fixtures only stand in for. Without one, that suite says
 * it was skipped and the run still passes on the public suite alone.
 *
 * ## What `--only` does, and why it always exits non-zero
 *
 * The whole run is long, and anyone iterating on one suite needs one section.
 * `--only core,run-tally` runs the named suites exactly as the full run does,
 * in the full run's order. A name is the key `main` registers the suite under
 * (`tally.of('core', …)`), not its section's title; a name that matches none is
 * refused with every key listed. Every other suite opens its section and prints one
 * `SKIP  <suite>: not run — --only` line, so the floor holds it like any suite
 * that did not run. The run then ends WITHOUT the summary: its last line says
 * it was partial and names every suite it skipped, and it exits 2 even when
 * every named suite is green. A partial green is a true statement about the
 * suites named and none about the tree, and the summary's shape is a statement
 * about the tree. A named suite that fails exits 1 as it would in the full run:
 * a red found in part is a red in the whole. `--only` naming every suite is the
 * full run and ends like one. `run-tally` measures the run it is part of, so it
 * is skipped with that reason unless a suite before it printed a case — name
 * one beside it, as above. It is a development aid — the full run, with no
 * `--only`, is the verdict, and it is what a pull request is checked by.
 *
 * ## What every suite prints at its end
 *
 * One line under the suite's last case — `suite <key>: <n> case line(s), <t> s,
 * rss <MB> MB (<±MB> MB), heap <MB> MB (<±MB> MB), ext <MB> MB` — its seconds
 * off a clock around its call and the process's resident set after it with the
 * suite's own change to it (issue #1116), then the JS heap and the external
 * buffers after a forced collection (issue #1121) — an upper bound on what the
 * suite RETAINED, which is what tells retention from pages the allocator holds.
 * Before the verdict line the run prints the heaviest suites by time, by RSS
 * growth and by heap growth, and its wall time less every suite's own as the
 * harness's overhead. `TY23` holds every suite the run called to a printed
 * line of the time and the RSS, and `TY24` to the heap and external figures.
 * The run's high-water RSS is then held under its runtime's tracked base
 * (`tools/selftest_memory.base.json`, one row per platform and Bun release
 * line, written by `--memory-base`) times a stated margin; `TY25` plants a
 * retaining suite against it and `TY26` holds the live run, as a SKIP and a
 * HOLE naming the runtime and the command where it has no row (issue #1490;
 * `TY47`–`TY49` hold the row's selection, the HOLE and the major.minor key).
 * A suite that ran units through `inParallel` ends its line with `children
 * high-water <MB> MB (<unit>)` — the largest peak of any child it started, as
 * the driver read it of the child (issue #1143) — and each suite's is held
 * under that suite's own children's figure in the same base, × a margin sized
 * on CI's spread (issue #1166): `TY40` holds the live run, and its plant, a
 * unit holding one MB over the heaviest suite's bound, is named by label — or,
 * when the driver read the plant's peak below what it held (macOS under memory
 * pressure, issue #1185), `TY40` is a SKIP stating both figures, never a FAIL.
 *
 * ## What `--shard` and `--merge` do
 *
 * `--shard i/n` runs the suites dealt to shard `i` — longest-first over the
 * per-suite seconds in `tools/selftest_shards.base.json` (written by `--merge …
 * --shards-base`), and round-robin by registration index for a suite the base
 * has no entry for (issue #1128) — exactly as the full run runs them, prints one
 * `SKIP … — --shard` line for each of the rest, and ends like `--only`: exit 2
 * when green, 1 when red, never the summary. With `--tally-out` it writes a
 * document of every suite it ran — the block the floor holds, the gutter, the
 * printed time and memory, the value the suite handed back, its FAIL lines and
 * its share of the run state later suites read. `--merge` refuses by name a set
 * of documents that is not one run's shards each once, then replays the run:
 * each registration reads its block off the shard that ran it, and the three
 * suites that read the whole run (`whole: true` where they are registered —
 * `seeded-random`, `run-tally`, `verdict-suppliers`) are called by the merge
 * after every earlier suite's share has been applied. The floor, the tables,
 * the verdict and the summary are then this file's one-process code over the
 * replayed numbers; each shard's high-water is held to the memory ceiling as
 * its own process. `TY27`–`TY31` hold the shard, the merge's equality with one
 * process at n = 1 and n = 3, its refusals, a red shard and an unrun suite;
 * `TY34`–`TY35` the deal and shards dealt two ways. `--tally-out <file>` beside
 * `--merge` writes the merged run's document — the commit, every shard's exit,
 * the merge's exit and the census — on every way a merge that read its
 * documents ends (issue #1249); `scripts/prepublish_gate.ts` reads it, and
 * `TY46` holds that reader to the writer's own document. `--memory-base-children
 * [<file>]` has a green merge write the children's half of its platform's
 * memory-base entry off the shards' documents, leaving the parent's (issue
 * #1144); `TY41` holds that write to the documents and a red merge to none.
 * Both writers keep every tracked children's figure whatever the run read and
 * say so beside the run's, add one only for a suite the base lacks, and only
 * `--reset-children-base` moves one, up or down (issue #1166); `TY43` holds
 * every case.
 *
 * ## What `--jobs` does
 *
 * A suite's independent units — `render-hashes`' `render_hashes.ts` runs and
 * CLI batches, `packer`'s packs by set, `core`'s posing-heavy controls,
 * `mesh-compare`'s runs of controls — run up to `--jobs` at once through
 * `inParallel` (issues #1128, #1133, #1300), and the suite prints its case lines
 * after every unit has finished, in the sequential order, so the log is one text
 * at any `--jobs`. `TY32` holds the flag's refusals, `TY33` the order and a
 * plant that interleaves units' lines, `RH08`, `PK105`, `CO41`–`CO42` and
 * `MQ143` the four suites' units.
 */
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  lutimesSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, relative, resolve } from 'node:path';
// Imported for the gates that read this file as CODE rather than as text, and
// the reason each is worth a parser: one has to find the condition GOVERNING a
// row, and that condition reaches the row through an `if`, through the branch of
// a ternary spread into a probe list, and through an early return above it; the
// other has to find a path this file BUILDS and a sentence it PRINTS, in a file
// whose comments discuss both far more often than any line emits either. A
// window of lines cannot tell those apart, and a gate that guesses at its own
// population is the shape this repository refuses everywhere else.
// ⚠️ This sentence opened with `The one gate` while there were two. The count is
// removed rather than raised, for the same reason #617 took one out of the header
// above: nothing derived it, and the next one to arrive would find it stale too.
// Dev-only — `selftest.ts` ships in no package, and `bunx tsc` already makes
// this a first-class dependency of the tree.
import ts from 'typescript';
import { AtlasAttachmentLoader, SkeletonJson, TextureAtlas } from '@esotericsoftware/spine-core';
import { compile, editorNamesInOrder, fileAnimationOrder, fileSkinOrder, editorSkinOrder, editorSlotKeyOrder, keyedOrder } from './src/compile.ts';
import { MODEL_DOCUMENT_FILE, modelDocument, pagesOfAtlas } from './src/model.ts';
import {
  physicsRuleFor,
  physicsStepStability,
} from './src/timelines.ts';
import { pngProblem } from './src/png.ts';
import {
  runtimeFacts,
  runtimeRigFacts,
  validate as validateOverSpine,
  VALIDATE_PROFILES,
  type ValidateInput,
  type ValidateReport,
} from './src/validate.ts';
import { MODEL_SUPPLY, MOVED_ASSERTIONS, validateModel, type ModelReport, type ModelSupply } from './src/assertions/model/index.ts';
import { A00_MODEL_READ, A00_MODEL_REGIONS_ON_PAGES } from './src/assertions/model/parse.ts';
import { fileOrderedEntries, modelSkinEntries } from './src/assertions/model/skin_entries.ts';
import { modelMeshFacts } from './src/assertions/model/mesh_attachments.ts';
import { modelPolygonFacts } from './src/assertions/model/vertex_polygons.ts';
import { modelLinkFacts } from './src/assertions/model/linked_meshes.ts';
import { modelConstraintFacts, type AnimationFileOrder } from './src/assertions/model/constraints.ts';
import type { ConstraintFacts } from './src/assertions/facts/constraints.ts';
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
} from './tools/verdict_gate.ts';
import { declaredBesideRefusal } from './src/assertions/model/declared.ts';
import { modelRegionJoinsWith, type SlotKeyWalk } from './src/assertions/model/region_joins.ts';
import { modelSkeletonRoster } from './src/assertions/model/skeleton_roster.ts';
import { modelBoneTimelines } from './src/assertions/model/bone_timelines.ts';
import { modelEventKeys } from './src/assertions/model/event_keys.ts';
import { MERGED_TALLY_SPEC, PREPUBLISH_TALLY_VARIABLE, tallyDecision, treeHead, selftestSourceDigest, treeOf, type MergedTally, type TallyTree, type TallyDecision } from './scripts/prepublish_gate.ts';
import { selftestPopulationFaults } from './scripts/selftest_population.ts';
import { modelRigFacts, RIG_FACT_FAMILIES, rigFactsDerivations, rigFactsSpelling, type DerivationTally, type RigFactFamily, type RigFacts } from './tools/rig_facts.ts';
import { type Fixture } from './fixtures/public.ts';
import { decodePng, PNG_SIGNATURE, pngChunk, encodePng } from './tools/plate.ts';
import { galleryRecipes, recipesText } from './tools/emit_hashes.ts';



/** Find the unique declaration and its source, including a suite moved out of the runner. */
function findTallySuiteFunction(sources: TallyHarnessSources, name: string): ts.FunctionDeclaration | undefined {
  let found: ts.FunctionDeclaration | undefined;
  for (const [path, text] of sources) {
    if (!text.includes(name)) continue;
    const tree = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    for (const statement of tree.statements) {
      if (!ts.isFunctionDeclaration(statement) || statement.name?.text !== name || statement.body === undefined) continue;
      if (found !== undefined) return undefined;
      found = statement;
    }
  }
  return found;
}


/** How many arguments follow a flag on the command line, as its reader takes them (issue #1174). */
type FlagArity = 'none' | 'one' | 'optional' | 'two' | 'one or more';

/** One argument the harness takes: a row of `HARNESS_FLAGS`. */
interface HarnessFlag {
  /** The one spelling a reader reads. */
  spelling: string;
  /** What follows it, as the table prints it; '' when nothing does. */
  values: string;
  /**
   * What the claim pass takes after the flag: `one` the next argument whatever
   * it is, `two` the next two, `optional` the next unless it starts with `--`,
   * `one or more` every following argument up to the next that starts with
   * `--`. The readers refuse a missing or `--` value before the claim pass runs,
   * so this is the reading they make of a line they accepted.
   */
  arity: FlagArity;
  /** The environment variable its reader also reads, or ''. */
  environment: string;
  /** `caller` for a person or CI; `parent` for a flag a run passes a process it starts. */
  passedBy: 'caller' | 'parent';
  meaning: string;
}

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

/** The line `--help` prints above `flagTableText()`. */
const HELP_HEADER = 'bun selftest.ts [argument…] takes these arguments, and refuses any other by name before it runs anything:';

/** The spellings the readers have named, in the order they named them (`readerOf`). */
const FLAGS_READ = new Set<string>();

/**
 * The row a reader reads, by its spelling — refused, exit 2, when the table has
 * none, because a reader of a flag the table does not list is one whose flag
 * the claim pass would refuse (issue #1174).
 */
function readerOf(spelling: string): HarnessFlag {
  const row = HARNESS_FLAGS.find((flag) => flag.spelling === spelling);
  if (row === undefined) {
    console.error(`selftest: a reader reads ${spelling}, which HARNESS_FLAGS has no row for; add its row, or the claim pass refuses every line that gives it`);
    process.exit(2);
  }
  FLAGS_READ.add(spelling);
  return row;
}

/** The table as `--help`, a refusal and CONTRIBUTING.md print it: one line per row, in the table's order. */
function flagTableText(flags: readonly HarnessFlag[] = HARNESS_FLAGS): string {
  const left = flags.map((flag) => (flag.values === '' ? flag.spelling : `${flag.spelling} ${flag.values}`));
  const width = Math.max(...left.map((text) => text.length));
  return flags
    .map((flag, k) => {
      // A flag that takes no value has a switch for a variable, and its reader takes 1 (`parseKeepTemp`).
      const variable = flag.environment === '' ? [] : [`or ${flag.environment}=${flag.arity === 'none' ? '1' : flag.values}`];
      const notes = [...variable, ...(flag.passedBy === 'parent' ? ['passed by a run to a process it starts'] : [])];
      return `  ${left[k].padEnd(width)}  ${flag.meaning}${notes.length === 0 ? '' : ` (${notes.join('; ')})`}`;
    })
    .join('\n');
}

/** One argument the claim pass did not claim: its 1-based position, the argument as given, and why. */
interface UnclaimedArgument {
  at: number;
  argument: string;
  repeated: boolean;
}

/**
 * Walk `argv` by the table (issue #1174): a row's spelling claims itself and
 * the values its arity takes, and everything else is unclaimed — an unknown
 * argument, a stray positional, or a flag given again (every reader reads the
 * first; a repeat, and its values, are read by none). Pure, so `TY45` holds the
 * arities without starting a process.
 */
function unclaimedArguments(argv: readonly string[], flags: readonly HarnessFlag[] = HARNESS_FLAGS): UnclaimedArgument[] {
  const unclaimed: UnclaimedArgument[] = [];
  const seen = new Set<string>();
  for (let k = 0; k < argv.length; k++) {
    const row = flags.find((flag) => flag.spelling === argv[k]);
    if (row === undefined) {
      unclaimed.push({ at: k + 1, argument: argv[k], repeated: false });
      continue;
    }
    if (seen.has(row.spelling)) unclaimed.push({ at: k + 1, argument: argv[k], repeated: true });
    seen.add(row.spelling);
    const isValue = (j: number): boolean => j < argv.length && !argv[j].startsWith('--');
    if (row.arity === 'one') k = Math.min(k + 1, argv.length - 1);
    else if (row.arity === 'two') k = Math.min(k + 2, argv.length - 1);
    else if (row.arity === 'optional' && isValue(k + 1)) k++;
    else if (row.arity === 'one or more') while (isValue(k + 1)) k++;
  }
  return unclaimed;
}

/** The optimal-string-alignment distance between `a` and `b` capped at 2: one insertion, deletion, substitution or swap of neighbours is 1. */
function editDistanceUpTo2(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 2;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return Math.min(d[a.length][b.length], 2);
}

/**
 * The refusal line for one unclaimed argument. It names a flag only when the
 * rule leaves no choice: `<flag>=<value>` where `<flag>` is a row, or one edit
 * (`editDistanceUpTo2`) from exactly one row's spelling — two as near, and it
 * names neither.
 */
function unclaimedLine(entry: UnclaimedArgument, flags: readonly HarnessFlag[] = HARNESS_FLAGS): string {
  const given = `argument ${entry.at}, ${JSON.stringify(entry.argument)},`;
  if (entry.repeated) return `selftest: ${given} gives ${entry.argument} a second time; every reader reads the first, so give it once`;
  const equals = /^(-[^=]*)=/.exec(entry.argument);
  const joined = equals === null ? undefined : flags.find((flag) => flag.spelling === equals[1]);
  if (joined !== undefined) {
    const how = joined.arity === 'none' ? 'takes no value' : 'takes its value as the next argument, not after =';
    return `selftest: ${given} is not an argument this harness takes; ${joined.spelling} ${how}`;
  }
  const near = flags.filter((flag) => editDistanceUpTo2(entry.argument, flag.spelling) === 1);
  return `selftest: ${given} is not an argument this harness takes${near.length === 1 ? `; one edit from ${near[0].spelling}` : ''}`;
}

/**
 * The cuts table, if one was named. `null` is a normal outcome, not a failure:
 * the public suite does not need it and the extra suite says so out loud.
 *
 * ⚠️ A path that was NAMED and is not there is a different thing entirely, and it
 * exits 2. Treating a typo as "no cuts file" would mean the one caller who asked
 * for the extra suite is the one caller who silently does not get it.
 */
function readCutTable(): { file: string; dir: string; table: CutTable } | null {
  const argv = process.argv.slice(2);
  const cuts = readerOf('--cuts');
  const flag = argv.indexOf(cuts.spelling);
  let named: string | null = null;
  if (flag !== -1) {
    const value = argv[flag + 1];
    if (!value) {
      console.error('selftest: --cuts needs a path');
      process.exit(2);
    }
    named = resolve(value);
  } else if (process.env[cuts.environment]) {
    named = resolve(process.env[cuts.environment] ?? '');
  }
  if (named === null) return null;
  if (!existsSync(named)) {
    console.error(`selftest: --cuts named ${named}, which does not exist`);
    process.exit(2);
  }
  return { file: named, dir: dirname(named), table: JSON.parse(readFileSync(named, 'utf8')) as CutTable };
}

const CUTS = readCutTable();

/**
 * The suites `--only` names, or `null` when the flag is absent and this is the
 * full run (issue #937).
 *
 * ⚠️ Every malformed spelling exits 2 here rather than being read generously: a
 * flag with no value, an empty name between commas, a name given twice, the flag
 * given twice. Each is a run whose caller meant something this parser would
 * otherwise have to guess, and the guess would decide which suites a verdict
 * covers. Whether a name is one this file registers is NOT decided here: the
 * registry is the sequence of `tally.of` calls in `main`, and a second list of
 * suite names kept beside it is the hand-kept table this file refuses. So an
 * unknown name is refused once the registry has been walked (`onlyRefusal`).
 */
function readOnlyList(argv: readonly string[]): ReadonlySet<string> | null {
  const { spelling } = readerOf('--only');
  const at = argv.indexOf(spelling);
  if (at === -1) return null;
  if (argv.indexOf(spelling, at + 1) !== -1) {
    console.error('selftest: --only was given twice; name every suite in one comma-separated list');
    process.exit(2);
  }
  const value = argv[at + 1];
  if (value === undefined || value.startsWith('--')) {
    console.error('selftest: --only needs a comma-separated list of suite names, e.g. --only core,run-tally');
    process.exit(2);
  }
  const refusals: string[] = [];
  const seen = new Set<string>();
  for (const name of value.split(',')) {
    if (name === '') refusals.push(`--only ${value} holds an empty name between its commas`);
    else if (seen.has(name)) refusals.push(`--only ${value} names the suite "${name}" twice`);
    seen.add(name);
  }
  if (refusals.length > 0) {
    for (const refusal of refusals) console.error(`selftest: ${refusal}`);
    process.exit(2);
  }
  return seen;
}

const ONLY = readOnlyList(process.argv.slice(2));

/**
 * Whether this run writes its platform's entry of the memory base when it ends
 * green (issue #1121, `TY26`). Refused beside `--only`: a partial run's final
 * RSS is the high-water of the suites it ran, not of the run the base stands for.
 */
const WRITE_MEMORY_BASE = ((): boolean => {
  const argv = process.argv.slice(2);
  if (!argv.includes(readerOf('--memory-base').spelling)) return false;
  if (ONLY !== null) {
    console.error('selftest: --memory-base writes the high-water RSS of the FULL run; it cannot be given with --only');
    process.exit(2);
  }
  return true;
})();

/** One shard of a sharded run (issue #1116): the `i`th of `n`, 1-based, as `--shard i/n` names it. */
interface ShardSpec {
  i: number;
  n: number;
}

/**
 * `--shard`'s value read as `i/n`, or the refusal naming what is wrong with it.
 * Pure, so `TY27` can hold every refusal by name without starting a process.
 *
 * ⚠️ Read strictly, for `readOnlyList`'s reason: `0/3`, `4/3`, `1/0`, `1.5/3`,
 * `+1/3`, `1/3/2` and ` 1/3` are each a caller who meant something, and a
 * generous reading would decide which suites a shard covers by guessing.
 */
function parseShardSpec(value: string): ShardSpec | string {
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(value);
  if (match === null) {
    return `--shard ${JSON.stringify(value)} is not <i>/<n> with i and n whole numbers from 1, e.g. --shard 2/3`;
  }
  const i = Number(match[1]);
  const n = Number(match[2]);
  if (i > n) return `--shard ${value} names shard ${i} of ${n}; a shard's i runs from 1 to n`;
  return { i, n };
}

/**
 * The value a flag names, from the command line or else from its environment
 * variable — `RIGC_CUTS`'s precedent, and the reason CI's step can stay
 * `bun run selftest` (`CUR112` holds that exact line) while each matrix job
 * names its own shard. `null` when neither names one; a flag with no value
 * exits 2.
 */
function flagOrEnvironment(argv: readonly string[], row: HarnessFlag): string | null {
  const { spelling: flag, environment: variable } = row;
  const at = argv.indexOf(flag);
  if (at !== -1) {
    if (argv.indexOf(flag, at + 1) !== -1) {
      console.error(`selftest: ${flag} was given twice`);
      process.exit(2);
    }
    const value = argv[at + 1];
    if (value === undefined || value.startsWith('--')) {
      console.error(`selftest: ${flag} needs a value`);
      process.exit(2);
    }
    return value;
  }
  const fromEnvironment = process.env[variable];
  return fromEnvironment === undefined || fromEnvironment === '' ? null : fromEnvironment;
}

/**
 * `--shard <i>/<n>` (or `RIGC_SHARD`): this process runs the suites dealt to
 * shard `i` — longest-first over `SHARDS_BASE_PATH`, round-robin by
 * registration index where the base has no entry (issue #1128) — exactly as
 * the full run runs them, and none of the rest (issue #1116). Refused beside `--only` (two
 * ways of choosing suites, and a run choosing by both would be choosing by
 * neither) and beside `--memory-base` (a shard's high-water is not the run's).
 */
const SHARD = ((): ShardSpec | null => {
  const value = flagOrEnvironment(process.argv.slice(2), readerOf('--shard'));
  if (value === null) return null;
  const read = parseShardSpec(value);
  if (typeof read === 'string') {
    console.error(`selftest: ${read}`);
    process.exit(2);
  }
  if (ONLY !== null) {
    console.error('selftest: --shard and --only both choose which suites run; give one of them');
    process.exit(2);
  }
  if (WRITE_MEMORY_BASE) {
    console.error("selftest: --memory-base writes the high-water RSS of the FULL run; a shard's is the high-water of the suites it ran");
    process.exit(2);
  }
  return read;
})();

/**
 * `--tally-out <file>` (or `RIGC_TALLY_OUT`): where this process writes its
 * tally document. Under `--shard`, the shard's — the one thing `--merge` reads.
 * Under `--merge` (issue #1249), the merged run's: the commit, the shards'
 * exits and the census `scripts/prepublish_gate.ts` holds before it accepts a
 * sharded run in place of the one-process selftest a publish would otherwise
 * run. Refused with neither: a one-process run's tally is its summary.
 */
const TALLY_OUT = ((): string | null => {
  const value = flagOrEnvironment(process.argv.slice(2), readerOf('--tally-out'));
  if (value === null) return null;
  if (SHARD === null && !process.argv.slice(2).includes('--merge')) {
    console.error("selftest: --tally-out writes a shard's or a merge's tally document; it needs --shard <i>/<n> (or RIGC_SHARD) or --merge <file>…");
    process.exit(2);
  }
  return resolve(value);
})();

/**
 * `--merge <file>…`: the shard documents whose merge is the verdict (issue
 * #1116) — every argument after the flag up to the next `--` flag. Refused
 * beside any flag that chooses or measures suites in this process: the merge
 * reads what the shards ran, and runs only the suites that read the whole run.
 */
const MERGE = ((): string[] | null => {
  const argv = process.argv.slice(2);
  const at = argv.indexOf(readerOf('--merge').spelling);
  if (at === -1) return null;
  const files: string[] = [];
  for (let k = at + 1; k < argv.length && !argv[k].startsWith('--'); k++) files.push(resolve(argv[k]));
  if (files.length === 0) {
    console.error('selftest: --merge needs the shard documents, e.g. --merge shard-1.json shard-2.json shard-3.json');
    process.exit(2);
  }
  for (const [flag, given] of [['--only', ONLY !== null], ['--shard', SHARD !== null], ['--memory-base', WRITE_MEMORY_BASE]] as const) {
    if (given) {
      // Issue #1144: the children's half is a merge's to write, under its own flag; the parent's is not.
      const children = flag === '--memory-base' ? " — a merge writes only the children's half of the memory base, with --memory-base-children [<file>]" : '';
      console.error(`selftest: --merge reads the shards' documents and cannot be given with ${flag}${children}`);
      process.exit(2);
    }
  }
  return files;
})();
/**
 * `--shards-base [<file>]` (issue #1128): a green merge writes the durations
 * base off its own per-suite seconds — the durations the next `--shard` deals
 * from — to `<file>`, or to `SHARDS_BASE_PATH` when no file follows the flag
 * (CI names a file under its temp directory and uploads it, so the tracked base
 * can be rewritten from CI's own seconds). Refused without `--merge`: one
 * process's or one shard's seconds are not the run's. It changes nothing else:
 * the file is written after the verdict and the memory ceiling, so a red merge
 * exits red before it and writes nothing.
 */
const WRITE_SHARDS_BASE = ((): string | null => {
  const argv = process.argv.slice(2);
  const at = argv.indexOf(readerOf('--shards-base').spelling);
  if (at === -1) return null;
  if (MERGE === null) {
    console.error("selftest: --shards-base writes the durations base off a merged run's per-suite seconds; it needs --merge <file>…");
    process.exit(2);
  }
  if (argv.indexOf('--shards-base', at + 1) !== -1) {
    console.error('selftest: --shards-base was given twice');
    process.exit(2);
  }
  const named = argv[at + 1];
  // '' stands for the tracked path, resolved where it is written (`SHARDS_BASE_PATH` is declared further down).
  return named === undefined || named.startsWith('--') ? '' : resolve(named);
})();
/**
 * `--memory-base-children [<file>]` (issue #1144): a green merge writes the
 * CHILDREN'S half of its platform's memory-base entry — `children: {highWater,
 * jobs}`, the largest child any suite of the merged run measured and the
 * `--jobs` the processes that measured it ran at — to `<file>`, or over
 * `MEMORY_BASE_PATH` when no file follows the flag (CI names a file under its
 * temp directory and uploads it). The entry's parent half — `highWater`,
 * `suites`, `bun` — is kept as the one-process run wrote it, because a shard's
 * high-water is not the run's; a child's peak is the same whichever process
 * started it, so the largest over the shards' documents is the run's.
 *
 * Its own flag rather than `--memory-base` under `--merge`, because that
 * refusal stays true: `--memory-base` writes both halves off ONE process, and
 * a merge has no one process whose high-water is the run's. Refused without
 * `--merge`: a one-process run writes both halves with `--memory-base`, and a
 * shard's children are a share of the run. It changes nothing else: the file
 * is written after the verdict and the memory ceiling, so a red merge exits red
 * before it and writes nothing, and `mergedChildrenBase` refuses a red tally
 * itself as well (`TY41`).
 */
const WRITE_CHILDREN_BASE = ((): string | null => {
  const argv = process.argv.slice(2);
  const at = argv.indexOf(readerOf('--memory-base-children').spelling);
  if (at === -1) return null;
  if (MERGE === null) {
    console.error(
      "selftest: --memory-base-children writes the children's half of the memory base off a merged run's shard documents; it needs --merge <file>… " +
        '(a one-process full run writes both halves with --memory-base)',
    );
    process.exit(2);
  }
  if (argv.indexOf('--memory-base-children', at + 1) !== -1) {
    console.error('selftest: --memory-base-children was given twice');
    process.exit(2);
  }
  const named = argv[at + 1];
  // '' stands for the tracked path, resolved where it is written (`MEMORY_BASE_PATH` is declared further down).
  return named === undefined || named.startsWith('--') ? '' : resolve(named);
})();
/**
 * `--reset-children-base` (issues #1151, #1166): the one spelling under which
 * a writer of the children's figures — `--memory-base` or
 * `--memory-base-children` — moves a tracked figure, up or down, or replaces
 * figures read at another `--jobs`. Without it both writers keep every tracked
 * figure whatever the run read (`writtenChildren`), add one only for a suite
 * the base holds none for, and their line says which they kept beside this
 * run's. A companion rather than a value of either flag:
 * `--memory-base` takes no value, `--memory-base-children`'s value is a path,
 * and the shards base's writer has no such rule, so a bare `--reset` would read
 * as resetting something it does not. Refused without either writer, since it
 * would then change nothing — a caller who typed it expected a write.
 */
const RESET_CHILDREN_BASE = ((): boolean => {
  const argv = process.argv.slice(2);
  const at = argv.indexOf(readerOf('--reset-children-base').spelling);
  if (at === -1) return false;
  if (argv.indexOf('--reset-children-base', at + 1) !== -1) {
    console.error('selftest: --reset-children-base was given twice');
    process.exit(2);
  }
  if (!WRITE_MEMORY_BASE && WRITE_CHILDREN_BASE === null) {
    console.error(
      "selftest: --reset-children-base lets a writer of the children's memory base move a tracked figure, up or down, or replace figures read at another --jobs; " +
        'it needs --memory-base (a green one-process full run) or --merge <file>… --memory-base-children [<file>], and without either it writes nothing',
    );
    process.exit(2);
  }
  return true;
})();
// Read once, above; a child this run starts is not a shard of it.
delete process.env.RIGC_SHARD;
delete process.env.RIGC_TALLY_OUT;

/**
 * `--jobs`'s value read as a whole number from 1, or the refusal naming what is
 * wrong with it (issue #1128). Pure, so `TY32` holds every refusal by name.
 * Read strictly for `parseShardSpec`'s reason: `0`, `-1`, `x`, `1.5`, `+2` and
 * ` 2` are each a caller who meant something a generous reading would guess.
 */
function parseJobs(value: string): number | string {
  if (!/^[1-9]\d*$/.test(value)) return `--jobs ${JSON.stringify(value)} is not a whole number of concurrent units from 1, e.g. --jobs 2`;
  return Number(value);
}

/**
 * `--jobs <n>` (or `RIGC_JOBS`): how many of a suite's independent units run
 * at once (issue #1128) — the units `inParallel` is handed, today the heavy
 * subprocesses of `render-hashes`, the packs by set of `packer` and the
 * posing-heavy controls of `core` (issue #1133). Absent, the
 * machine's cores as Bun reports them, never under 1. `--jobs 1` is the run as
 * it was before the flag existed: every unit in order, in this process's turn.
 *
 * 🔒 Whatever `n`, the printed log is the same text (`TY33`, `RH08`, `PK105`, `CO41`):
 * a unit prints nothing, the suite prints its case lines after every unit it
 * reads has finished, in the order the sequential run prints them.
 */
const JOBS = ((): number => {
  const value = flagOrEnvironment(process.argv.slice(2), readerOf('--jobs'));
  if (value === null) return Math.max(1, Math.floor(navigator.hardwareConcurrency || 1));
  const read = parseJobs(value);
  if (typeof read === 'string') {
    console.error(`selftest: ${read}`);
    process.exit(2);
  }
  return read;
})();

/**
 * `--unit <spec.json> <out.json>`: this process is one unit `inUnits` handed
 * out (issue #1128) — it runs that unit's work and writes its value, and runs
 * no suite. Not a flag for a person; it is how a pack in another process is
 * the same code as a pack in this one.
 */
const UNIT = ((): { input: string; output: string } | null => {
  const argv = process.argv.slice(2);
  const at = argv.indexOf(readerOf('--unit').spelling);
  if (at === -1) return null;
  const input = argv[at + 1];
  const output = argv[at + 2];
  if (input === undefined || output === undefined || input.startsWith('--') || output.startsWith('--')) {
    console.error('selftest: --unit needs <spec.json> <out.json>; it is how a suite hands one of its units to another process');
    process.exit(2);
  }
  return { input, output };
})();

/**
 * `--keep-temp` (or `RIGC_KEEP_TEMP=1`) read strictly (issue #1137): `true` to
 * keep this process's temp root, `false` for the default, or the refusal naming
 * the spelling — `parseJobs`' reason: `--keep-temp=1`, `--keep-temps`,
 * `RIGC_KEEP_TEMP=yes` are each a caller who meant something, and a generous
 * reading would decide by guessing whether the run cleans up. Pure, so `TY39`
 * holds every refusal by name without starting a process.
 */
function parseKeepTemp(argv: readonly string[], fromEnvironment: string | undefined): boolean | string {
  const spelled = argv.filter((arg) => /^--keep[-_]?temp/i.test(arg));
  for (const arg of spelled) if (arg !== '--keep-temp') return `${JSON.stringify(arg)} is not --keep-temp, which is spelled exactly so and takes no value`;
  if (spelled.length > 1) return '--keep-temp was given twice';
  if (fromEnvironment !== undefined && fromEnvironment !== '' && fromEnvironment !== '1') {
    return `RIGC_KEEP_TEMP=${JSON.stringify(fromEnvironment)} is not 1; set it to 1 to keep this run's temp root, or leave it unset`;
  }
  return spelled.length === 1 || fromEnvironment === '1';
}

/**
 * Whether this process keeps its temp root when it ends (issue #1137). Read
 * once and taken out of the environment: a child this run starts — a `--unit`
 * process, a selftest a control starts — removes its own root unless it is
 * asked by its own command line.
 */
const KEEP_TEMP = ((): boolean => {
  const read = parseKeepTemp(process.argv.slice(2), process.env[readerOf('--keep-temp').environment]);
  if (typeof read === 'string') {
    console.error(`selftest: ${read}`);
    process.exit(2);
  }
  return read;
})();
delete process.env.RIGC_KEEP_TEMP;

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



/** One independent unit of a suite: a command, the directory it runs from, and the output its sequential call could hold. */
interface ParallelUnit {
  argv: readonly string[];
  cwd: string;
  /** The `maxBuffer` the unit's sequential `spawnSync` was given; past it the two paths would differ, so it is refused. */
  maxBuffer?: number;
  /**
   * What the suite line calls this unit when it is the heaviest (issue #1143).
   * Deterministic text: absent, it is the script's file name, the word after
   * it and the unit's place in its batch (`unitLabel`), which no temp
   * directory's name can reach.
   */
  label?: string;
}

/**
 * What one unit left: what `spawnSync` would have handed back, and what the
 * driver read of the child (issue #1143) — its peak resident set in BYTES,
 * normalised by the factor its driver's calibration child read through the
 * same call (`spawnMaxRssScale`, carried as `scale`), and its seconds.
 * `peakBytes` and `scale` are `null` on the sequential path (`--jobs 1`, or a
 * batch of one): `spawnSync` hands back no resource usage, so that child's
 * peak is not read rather than guessed — and `null` too when the calibration
 * read neither unit.
 */
interface UnitResult {
  status: number | null;
  stdout: string;
  stderr: string;
  peakBytes: number | null;
  scale: 1 | 1024 | null;
  /** What the driver's calibration child read, or `null` on the sequential path and from a driver that wrote none. */
  calibration: UnitCalibration | null;
  seconds: number;
}

/**
 * One measured child of the run (issue #1143): its label and its peak, as
 * `inParallel` took them. `UNIT_PEAKS_TAKEN` holds every one in the order the
 * run took them, and `RunTally.of` reads the ones a suite's call added — which
 * is how the suite line names its heaviest unit with no call site having to
 * remember to report one.
 */
interface UnitPeak {
  label: string;
  peakBytes: number;
  /** The factor the raw `maxRSS` was multiplied by, as the driver's calibration read it. */
  scale: 1 | 1024;
  seconds: number;
}

/** Every child this process measured, in the order it measured them — appended by `inParallel`, read by `RunTally.of` (issue #1143). */
const UNIT_PEAKS_TAKEN: UnitPeak[] = [];

/**
 * The factor that turns a process's OWN `process.resourceUsage().maxRSS` into
 * bytes, read off that same process (issue #1143): `1` when the reading is
 * bytes, `1024` when it is KiB, `null` when it is neither. It is for a process
 * reading itself and for nothing else — a `--unit` child's peak, which the
 * driver reads through another API, is scaled by `spawnMaxRssScale`.
 *
 * ⚠️ There are two APIs and they do not agree on every platform:
 * - `process.resourceUsage().maxRSS` (the Node API, a process reading itself):
 *   bytes on darwin, measured (a `bun -e` child that touched 64 MiB read
 *   92,864,512 beside an `rss` of 92,880,896; Bun 1.3.11) — and KiB on Linux,
 *   as Node documents it and CI showed (below).
 * - `Bun.spawn(...).resourceUsage().maxRSS` (Bun's API, a parent reading a
 *   child that exited): bytes on darwin, measured (the same child read
 *   93,175,808 — 300-odd KiB above its own last reading, the exit's tail) —
 *   and bytes on Linux, which CI showed.
 *
 * On darwin both are bytes, so nothing measured there could tell them apart.
 * PR #1145 scaled every child by the DRIVER's own Node reading, and on Linux
 * CI the suite lines printed `core` children high-water 736924 MB: a ~720 MB
 * worker read in bytes and multiplied by the 1024 the driver's KiB reading
 * asked for. The rule since: a figure's unit is read through the call that
 * produced the figure, never through a neighbour.
 *
 * Here the unit is decided by the reading itself, a process's own `maxRSS`
 * beside its own `process.memoryUsage().rss`, which is bytes on every
 * platform. A peak is never below the resident set it peaked over, and the two
 * candidate units are 1024 apart, so the ratio's distance from 1 decides it at
 * the geometric middle, 32. (Not exactly 1: on darwin a fresh process read
 * `maxRSS` 21,725,184 beside an `rss` of 21,741,568 — the peak is refreshed
 * lazily — so the reading is a ratio, never an inequality.)
 */
function maxRssScale(rawMaxRss: number, rssBytes: number): 1 | 1024 | null {
  if (!(rawMaxRss > 0) || !(rssBytes > 0)) return null;
  const ratio = rssBytes / rawMaxRss;
  if (ratio < 32 && ratio > 1 / 32) return 1;
  if (ratio / 1024 < 32 && ratio / 1024 > 1 / 32) return 1024;
  return null;
}

/**
 * What the unit driver's calibration child allocates and touches before the
 * driver's first unit (issue #1143): 64 MiB, enough that a `bun -e` process's
 * own load (22 MB on darwin, measured) cannot carry the reading out of its
 * window, and small enough to cost the driver ~11 ms (darwin, measured).
 */
const CALIBRATION_BYTES = 64 * 1024 * 1024;

/**
 * What the driver read of its calibration child: the bytes it was asked to
 * hold, the `maxRSS` `Bun.spawn`'s `resourceUsage()` reported for it (`null`
 * when the child failed or no usage came back), its exit, and what it cost.
 */
interface UnitCalibration {
  bytes: number;
  maxRss: number | null;
  exit: number | null;
  ms: number;
}

/**
 * The factor that turns `Bun.spawn(...).resourceUsage().maxRSS` into bytes,
 * read through that same call (issue #1143): the driver's calibration child
 * held `bytes` and reported `maxRss`, and a peak is never below what the
 * process touched, so in bytes the ratio `maxRss / bytes` is at least 1, in
 * KiB at least 1/1024 — the two windows 1,024 apart and split at their
 * geometric middle, 1/32: `[1, 32)` is bytes, `[1/1024, 1/32)` is KiB, and
 * anything else (a ratio under 1/1024, one in `[1/32, 1)` — a peak below the
 * allocation, which no unit reads — or one 32 times the allocation) is
 * neither, `null` with the reason, never a guess. Measured on darwin: 64 MiB
 * read 93,126,656–93,208,576 (ratio 1.388–1.389), 256 MiB 294,518,784–
 * 294,535,168 (1.097). The driver's own `process.resourceUsage()` is not
 * consulted: that is the Node API, and it is the one that differs (see
 * `maxRssScale`).
 */
function spawnMaxRssScale(calibration: UnitCalibration | undefined): { scale: 1 | 1024 | null; why: string } {
  if (calibration === undefined) return { scale: null, why: 'the driver wrote no calibration, so no child of it has a unit' };
  const { bytes, maxRss, exit } = calibration;
  if (maxRss === null || !(maxRss > 0) || !(bytes > 0)) {
    return { scale: null, why: `the calibration child holding ${bytes} bytes exited ${String(exit)} and reported maxRSS ${String(maxRss)}, so its unit is not read` };
  }
  const ratio = maxRss / bytes;
  if (ratio >= 1 && ratio < 32) return { scale: 1, why: `the calibration child holding ${bytes} bytes reported maxRSS ${maxRss}: bytes (ratio ${ratio.toFixed(4)})` };
  if (ratio >= 1 / 1024 && ratio < 1 / 32) return { scale: 1024, why: `the calibration child holding ${bytes} bytes reported maxRSS ${maxRss}: KiB (ratio ${ratio.toFixed(6)})` };
  return { scale: null, why: `the calibration child holding ${bytes} bytes reported maxRSS ${maxRss} (ratio ${ratio.toFixed(6)}), inside neither bytes' window [1, 32) nor KiB's [1/1024, 1/32)` };
}

/**
 * What a unit is called with no `label` of its own: its script, the command
 * word after it, and its place in the batch — `render_hashes.ts base, unit 1
 * of 8` — all read off the command and none off a path, so no temp directory's
 * name reaches the line. Inline code (`bun -e …`) is called `bun -e`, never by
 * its text.
 */
function unitLabel(unit: ParallelUnit, k: number, of: number): string {
  if (unit.label !== undefined) return unit.label;
  const inline = unit.argv[1] === '-e';
  const script = inline ? 'bun -e' : unit.argv[1] === undefined ? basename(unit.argv[0] ?? '?') : basename(unit.argv[1]);
  const after = unit.argv[2];
  const word = !inline && after !== undefined && /^[A-Za-z][\w-]*$/.test(after) ? ` ${after}` : '';
  return `${script}${word}, unit ${k + 1} of ${of}`;
}

/** `spawnSync`'s own default `maxBuffer`, which every sequential call here that names none was held to. */
const SPAWN_MAX_BUFFER = 1024 * 1024;


/**
 * `process.resourceUsage`, or `null` on a Bun that has none (issue #1482):
 * measured absent on Bun 1.2.0 (then the declared minimum), where a child's
 * `resourceUsage()` from `Bun.spawn` is there. A process that cannot read its
 * own peak reports none (`null`) rather than a figure, and a control that has
 * to read it says it did not (`TY40`).
 */
const PROCESS_RESOURCE_USAGE: (() => { maxRSS: number }) | null = ((): (() => { maxRSS: number }) | null => {
  const runtime: { resourceUsage?: () => { maxRSS: number } } = process;
  const read = runtime.resourceUsage;
  return read === undefined ? null : () => read.call(process);
})();

/**
 * The child that runs a batch of units concurrently (issue #1128). This file is
 * synchronous from `main` down — every suite returns its count, and `tally.of`
 * brackets a call — so the one way to wait on several processes from inside a
 * suite is to wait on ONE process that waits on them: `inParallel` starts this
 * with `spawnSync`, it starts up to `jobs` units with `Bun.spawn`, takes each
 * unit's stdout, stderr, exit and peak RSS, and writes them in the units' order
 * to the file its spec names. Plain JavaScript, because `bun -e` reads it.
 */
const UNIT_DRIVER = [
  'const spec = JSON.parse(await Bun.file(process.argv[process.argv.length - 1]).text());',
  // Issue #1143: the unit of a child's `maxRSS` is read through the call that
  // reads the children — `Bun.spawn`'s `resourceUsage()` — off one child that
  // holds a stated amount, once per driver and before its first unit, and
  // handed back beside every unit's figure (`spawnMaxRssScale` decides it).
  // A spec with no `calibrationBytes` gets no calibration, and then the parent
  // reads no child's peak rather than assuming a unit.
  'let calibration;',
  "if (typeof spec.calibrationBytes === 'number') {",
  '  const began = performance.now();',
  "  const hold = 'const b = Buffer.alloc(' + spec.calibrationBytes + '); let t = 0; for (let i = 0; i < b.length; i += 4096) { b[i] = 1; t += b[i]; } if (t !== Math.ceil(b.length / 4096)) process.exit(3);';",
  "  const child = Bun.spawn([process.execPath, '-e', hold], { stdin: 'ignore', stdout: 'ignore', stderr: 'pipe' });",
  '  await new Response(child.stderr).text();',
  '  await child.exited;',
  '  const usage = child.resourceUsage();',
  '  calibration = { bytes: spec.calibrationBytes, maxRss: child.exitCode === 0 && usage !== undefined ? Number(usage.maxRSS) : null, exit: child.exitCode, ms: performance.now() - began };',
  '}',
  'const results = new Array(spec.units.length);',
  'let next = 0;',
  'const lane = async () => {',
  '  while (next < spec.units.length) {',
  '    const k = next++;',
  '    const unit = spec.units[k];',
  '    const began = performance.now();',
  "    const child = Bun.spawn(unit.argv, { cwd: unit.cwd, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });",
  '    const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);',
  '    await child.exited;',
  '    const usage = child.resourceUsage();',
  '    const ended = performance.now();',
  '    results[k] = { status: child.exitCode, stdout, stderr, maxRss: usage === undefined ? null : Number(usage.maxRSS), calibration, seconds: (ended - began) / 1000, began: began / 1000, ended: ended / 1000 };',
  '  }',
  '};',
  'await Promise.all(Array.from({ length: Math.min(spec.jobs, spec.units.length) }, lane));',
  'await Bun.write(spec.out, JSON.stringify(results));',
].join('\n');

/**
 * Run a suite's independent units, up to `jobs` at once, and hand back what
 * each left in the units' own order (issue #1128).
 *
 * 🔒 Why the log cannot interleave: a unit prints nothing to this process — its
 * stdout and stderr come back as values — and the caller prints its case lines
 * only after this returns, which is after EVERY unit has finished, in the order
 * its sequential code already prints them. So `jobs` decides when a unit ran and
 * never what anybody printed. ⚠️ The caller's half of that is to hand over only
 * units whose result does not depend on another unit having run first — each in
 * its own work directory, none reading what another writes — which is the
 * condition `inParallel` cannot check and the call sites state.
 *
 * `jobs` 1, or one unit, is the sequential path: `spawnSync` per unit, in
 * order, exactly the call each site made before. Above that one driver child
 * runs them (`UNIT_DRIVER`), and every unit's peak RSS, as the driver read it of
 * the child, comes back in its result and is appended to `UNIT_PEAKS_TAKEN`
 * (issue #1143) — the reading the parent's own column cannot take (`TY26`
 * reads this process), which the suite's line states as its children's
 * high-water and `TY40` holds under the platform's base. No flag asks for it.
 *
 * `RIGC_UNIT_PEAKS=<file>` stays as the per-unit JOURNAL: one line per unit
 * with its command, peak, seconds and when in the batch it started and ended.
 * The log carries one figure per suite — the largest child and its name —
 * because a line per unit would print 100-odd figures that differ run to run;
 * the journal is where the overlap of a batch's children is read from
 * (the sum alive at once, which the log does not state — see `TY40`).
 */
// `driverSource` is `UNIT_DRIVER` everywhere but `TY33`, which hands in the
// plant — a driver that interleaves its units' lines — to see it read.
function inParallel(units: readonly ParallelUnit[], jobs: number = JOBS, driverSource: string = UNIT_DRIVER): UnitResult[] {
  if (jobs < 1 || !Number.isInteger(jobs)) throw new Error(`inParallel: jobs ${jobs} is not a whole number from 1`);
  if (jobs === 1 || units.length <= 1) {
    return units.map((unit) => {
      const began = performance.now();
      const result = spawnSync(unit.argv[0], unit.argv.slice(1), { cwd: unit.cwd, encoding: 'utf8', maxBuffer: unit.maxBuffer ?? SPAWN_MAX_BUFFER });
      return { status: result.status, stdout: result.stdout, stderr: result.stderr, peakBytes: null, scale: null, calibration: null, seconds: (performance.now() - began) / 1000 };
    });
  }
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-selftest-units-'));
  try {
    const specPath = join(dir, 'units.json');
    const out = join(dir, 'results.json');
    writeFileSync(specPath, JSON.stringify({ jobs, out, calibrationBytes: CALIBRATION_BYTES, units: units.map((unit) => ({ argv: unit.argv, cwd: unit.cwd })) }));
    const driver = spawnSync(process.execPath, ['-e', driverSource, EVAL_ARGV_SLOT, specPath], { encoding: 'utf8' });
    if (driver.status !== 0 || !existsSync(out)) {
      throw new Error(`inParallel: the unit driver exited ${String(driver.status)} over ${units.length} unit(s) and wrote ${existsSync(out) ? 'its results' : 'nothing'}: ${driver.stderr.trim().slice(0, 300)}`);
    }
    // What the driver wrote per unit. Every field past the three `spawnSync`
    // would hand back is optional: `TY33`'s planted driver writes none of them,
    // and a unit with no reading is a unit whose peak is not known, never 0.
    const results = JSON.parse(readFileSync(out, 'utf8')) as Array<{
      status: number | null;
      stdout: string;
      stderr: string;
      maxRss?: number | null;
      calibration?: UnitCalibration;
      seconds?: number;
      began?: number;
      ended?: number;
    }>;
    const peaks = process.env.RIGC_UNIT_PEAKS;
    return results.map((result, k) => {
      const unit = units[k];
      const limit = unit.maxBuffer ?? SPAWN_MAX_BUFFER;
      for (const [stream, text] of [['stdout', result.stdout], ['stderr', result.stderr]] as const) {
        const bytes = Buffer.byteLength(text, 'utf8');
        if (bytes > limit) {
          throw new Error(
            `inParallel: unit ${k} (${unit.argv.slice(1, 4).join(' ')} …) wrote ${bytes} byte(s) to ${stream}, past the ${limit} its sequential spawnSync allowed — ` +
              '--jobs 1 would have cut it off and this path would not, so the two runs would differ',
          );
        }
      }
      // The scale comes from the calibration this driver read through the
      // call that read the unit; a calibration that read neither unit leaves
      // the peak unread (the journal says why) rather than guessed.
      const { scale, why } = spawnMaxRssScale(result.calibration);
      const peakBytes = typeof result.maxRss === 'number' && scale !== null ? result.maxRss * scale : null;
      const seconds = result.seconds ?? 0;
      const label = unitLabel(unit, k, units.length);
      if (peakBytes !== null && scale !== null) UNIT_PEAKS_TAKEN.push({ label, peakBytes, scale, seconds });
      if (peaks !== undefined && peaks !== '') {
        appendFileSync(
          peaks,
          `${JSON.stringify({ jobs, unit: k, of: units.length, label, argv: unit.argv.slice(1).map((a) => basename(a)).join(' '), maxRss: result.maxRss ?? null, calibration: result.calibration ?? null, scale, why, peakBytes, seconds, began: result.began ?? null, ended: result.ended ?? null })}\n`,
        );
      }
      return { status: result.status, stdout: result.stdout, stderr: result.stderr, peakBytes, scale, calibration: result.calibration ?? null, seconds };
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}







initializeLegacyFixtures();

// ---------------------------------------------------------------------------
// locating things inside an artifact, so no mutant hardcodes a measured number
// ---------------------------------------------------------------------------


/** Index of the first vertex bound to more than one bone — the first one that moves. */
function firstBlendedRun(vertices: number[]): number {
  const runs = weightRuns(vertices);
  const at = runs.find((start) => vertices[start] > 1);
  if (at === undefined) throw new Error('the fixture mesh has no multi-bone vertex to re-weight');
  return at;
}

/** The first page line of an atlas: a path on a line of its own. */
function firstPageLine(atlasText: string): string {
  const line = atlasText.split('\n').find((l) => l.endsWith('.png'));
  if (!line) throw new Error('the fixture atlas declares no page');
  return line;
}

/**
 * The atlas with the pages `pick` chooses moved off the disk, and the names
 * they were moved to (issue #1055). A page line is the first line of a page
 * block; it is moved into a directory that is not there with its basename
 * kept, so the file is not on disk while its basename is untouched. `pick` sees
 * the block's lines, so a caller chooses a page by what the block states rather
 * than by position.
 */
function atlasWithPagesOffDisk(atlasText: string, pick: (block: readonly string[]) => boolean): { atlasText: string; moved: string[] } {
  const moved: string[] = [];
  const blocks = atlasText.split('\n\n').map((block) => {
    const lines = block.split('\n');
    if (lines[0] === '' || !pick(lines)) return block;
    lines[0] = lines[0].replace(/[^/]*$/, (base) => `not_on_disk/${base}`);
    moved.push(lines[0]);
    return lines.join('\n');
  });
  if (moved.length === 0) throw new Error('the fixture atlas has no page block the mutant picks');
  return { atlasText: blocks.join('\n\n'), moved };
}

/**
 * The atlas with the pages `pick` chooses replaced, on disk, by bytes rigc
 * cannot read as a PNG (issue #1064) — `atlasWithPagesOffDisk`'s other half.
 * Each chosen page is moved into a directory `unreadable_<tag>/` beside its
 * file, with its basename kept, and the file
 * written there is `bytes` of the real page: the page is on disk (`A17` has
 * nothing to say) and is not a PNG this tree can read.
 */
function atlasWithPagesUnreadable(
  atlasText: string,
  atlasDir: string,
  tag: string,
  bytes: (png: Uint8Array) => Uint8Array,
  pick: (block: readonly string[]) => boolean,
): { atlasText: string; moved: string[] } {
  return atlasWithPageBytes(atlasText, atlasDir, `unreadable_${tag}`, bytes, pick);
}

/**
 * `atlasWithPagesUnreadable` with the directory named by the caller — for an
 * edit that leaves the page readable (issue #1074's tolerance), which a
 * directory called `unreadable_` would misdescribe.
 */
function atlasWithPageBytes(
  atlasText: string,
  atlasDir: string,
  dir: string,
  bytes: (png: Uint8Array) => Uint8Array,
  pick: (block: readonly string[]) => boolean,
): { atlasText: string; moved: string[] } {
  const moved: string[] = [];
  const blocks = atlasText.split('\n\n').map((block) => {
    const lines = block.split('\n');
    if (lines[0] === '' || !pick(lines)) return block;
    const was = lines[0];
    lines[0] = was.replace(/[^/]*$/, (base) => `${dir}/${base}`);
    const target = resolve(atlasDir, lines[0]);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes(readFileSync(resolve(atlasDir, was))));
    moved.push(lines[0]);
    return lines.join('\n');
  });
  if (moved.length === 0) throw new Error('the fixture atlas has no page block the mutant picks');
  return { atlasText: blocks.join('\n\n'), moved };
}

/** Text where a PNG should be: no signature at all (issue #1064's first state). */
const notAPng = (): Uint8Array => new TextEncoder().encode('this page is text, not an image\n');

/**
 * The page cut halfway through its first IDAT chunk's data (issue #1064's
 * second state): the signature and IHDR intact, the pixel data short. The cut
 * is placed by the file's own chunk walk, not at a byte count typed here.
 */
function cutInsideFirstIdat(png: Uint8Array): Uint8Array {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  for (let at = PNG_SIGNATURE.length; at + 8 <= png.length; ) {
    const length = view.getUint32(at);
    if (String.fromCharCode(png[at + 4], png[at + 5], png[at + 6], png[at + 7]) === 'IDAT') return png.slice(0, at + 8 + Math.floor(length / 2));
    at += 12 + length;
  }
  throw new Error('the fixture page has no IDAT chunk to cut');
}

/** A PNG's chunks as the file's own walk finds them: type and data. */
function pngChunks(png: Uint8Array): Array<{ type: string; body: Uint8Array }> {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const out: Array<{ type: string; body: Uint8Array }> = [];
  for (let at = PNG_SIGNATURE.length; at + 8 <= png.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(png[at + 4], png[at + 5], png[at + 6], png[at + 7]);
    // A copy, not `slice`: on a `Buffer` that is a view into a shared pool, and an edit would land outside the chunk.
    out.push({ type, body: new Uint8Array(png.subarray(at + 8, at + 8 + length)) });
    if (type === 'IEND') break;
    at += 12 + length;
  }
  return out;
}

/** The PNG rebuilt from `chunks`, every CRC computed — so the only thing wrong with an edited file is the edit. */
function pngOfChunks(chunks: ReadonlyArray<{ type: string; body: Uint8Array }>): Uint8Array {
  const parts = [PNG_SIGNATURE, ...chunks.map((c) => pngChunk(c.type, c.body))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/**
 * The page with its IHDR width (`axis` 0) or height (`axis` 1) stated as 0
 * and the CRC recomputed (issue #1073): every chunk intact, and the file a PNG
 * of no texels, which the format forbids.
 */
function zeroDimension(axis: 0 | 1): (png: Uint8Array) => Uint8Array {
  return (png) =>
    pngOfChunks(
      pngChunks(png).map((c) => {
        if (c.type !== 'IHDR') return c;
        const body = c.body.slice();
        new DataView(body.buffer).setUint32(axis * 4, 0);
        return { ...c, body };
      }),
    );
}

/**
 * The page with the second half of its first IDAT's data inverted and the
 * chunk's CRC recomputed (issue #1074): the signature, IHDR, the chunk walk
 * and the zlib header intact, the compressed stream past them broken. The
 * half is found by the file's own walk, not typed here.
 */
function brokenStream(png: Uint8Array): Uint8Array {
  let first = true;
  return pngOfChunks(
    pngChunks(png).map((c) => {
      if (c.type !== 'IDAT' || !first) return c;
      first = false;
      const body = c.body.slice();
      for (let i = body.length >> 1; i < body.length; i++) body[i] ^= 0xff;
      return { ...c, body };
    }),
  );
}

/**
 * The page with its compressed stream re-cut into three IDAT chunks, every
 * CRC computed (issue #1074's tolerance): a legal file holding the same image
 * — the format makes the stream the concatenation of every IDAT — which a
 * stream check that inflated one chunk alone would refuse.
 */
function streamInThreeIdats(png: Uint8Array): Uint8Array {
  const chunks = pngChunks(png);
  const data = chunks.filter((c) => c.type === 'IDAT').map((c) => c.body);
  const stream = new Uint8Array(data.reduce((n, d) => n + d.length, 0));
  let at = 0;
  for (const d of data) {
    stream.set(d, at);
    at += d.length;
  }
  const firstIdat = chunks.findIndex((c) => c.type === 'IDAT');
  if (firstIdat < 0 || stream.length < 3) throw new Error('the fixture page has no stream to re-cut');
  const third = Math.ceil(stream.length / 3);
  const idats = [0, 1, 2].map((i) => ({ type: 'IDAT', body: stream.slice(i * third, (i + 1) * third) }));
  return pngOfChunks([...chunks.slice(0, firstIdat), ...idats, ...chunks.filter((c, i) => i > firstIdat && c.type !== 'IDAT')]);
}

/**
 * What the report must print on a build whose pages in `moved` are on disk and
 * cannot be read as PNG (issue #1064): A06 FAILs once per page naming it, A17
 * PASSes (every file is there), A19 raises no failure and SKIPs with a reason
 * carrying `a19` and pointing at A06 — and each moved page is named by exactly
 * one failure line of the whole report, A06's, whose subject the file is.
 */
function pagesUnreadableHold(report: ValidateReport, moved: readonly string[], a19: string): { held: boolean; read: string } {
  const A06 = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';
  const A19 = 'A19_OVERLAY_PNGS_HAVE_ALPHA';
  const reasonOf = (code: string): string => report.skipped.find((s) => s.assertion === code)?.reason ?? '';
  const verdictOf = (code: string): string =>
    report.passed.includes(code) ? 'PASS' : report.failures.some((f) => f.assertion === code) ? 'FAIL' : reasonOf(code) !== '' ? 'SKIP' : 'nothing';
  const namings = moved.map((name) => report.failures.filter((f) => f.detail.includes(`"${name}"`)));
  const a06 = report.failures.filter((f) => f.assertion === A06);
  const held =
    verdictOf(A19) === 'SKIP' &&
    reasonOf(A19).includes(a19) &&
    reasonOf(A19).includes(A06) &&
    verdictOf('A17_ATLAS_PAGE_FILES_EXIST') === 'PASS' &&
    a06.length === moved.length &&
    a06.every((f) => f.detail.includes('cannot be read as PNG')) &&
    namings.every((lines) => lines.length === 1 && lines[0].assertion === A06);
  return {
    held,
    read:
      `${moved.length} page(s) unreadable on disk; A06 failed ${a06.length} time(s); A17 ${verdictOf('A17_ATLAS_PAGE_FILES_EXIST')}; ` +
      `each page named by [${namings.map((lines) => lines.map((f) => f.assertion.slice(0, 3)).join('+') || 'nothing').join(', ')}]; ` +
      `A19 ${verdictOf(A19)}: ${reasonOf(A19)}`,
  };
}

/** M12d/M12e's break: the first page block that is not the base plate's, made unreadable on disk. */
function unreadableFirstPartPage(a: Artifacts, atlasDir: string, tag: string, bytes: (png: Uint8Array) => Uint8Array): { atlasText: string; moved: string[] } {
  return firstPartPageAs(a, atlasDir, `unreadable_${tag}`, bytes);
}

/** The first page block that is not the base plate's, rewritten as `bytes` of itself under `dir/`. */
function firstPartPageAs(a: Artifacts, atlasDir: string, dir: string, bytes: (png: Uint8Array) => Uint8Array): { atlasText: string; moved: string[] } {
  const base = coversTheStage(a.atlasText);
  let first = true;
  return atlasWithPageBytes(a.atlasText, atlasDir, dir, bytes, (block) => {
    if (!first || base(block)) return false;
    first = false;
    return true;
  });
}

/** M12d/M12e's reading: the moved page named once, by A06, and A19's SKIP counted off the broken atlas. */
function unreadableFirstPartPageHold(report: ValidateReport, broken: Artifacts, tag: string): { held: boolean; read: string } {
  const blocks = broken.atlasText.split('\n\n');
  const withParts = blocks.filter((block) => !coversTheStage(broken.atlasText)(block.split('\n'))).length;
  const moved = broken.atlasText.split('\n').filter((line) => line.includes(`/unreadable_${tag}/`));
  return pagesUnreadableHold(
    report,
    moved,
    `1 of the ${withParts} page(s) carrying a part were not read — "${moved[0]}" — because the file cannot be read as PNG`,
  );
}

/**
 * A #1064 reading, and that A06's one line about the page says `phrase` —
 * what M12f–M12h add to it: the route is #1064's, the sentence is the card's.
 */
function saidByA06(hold: { held: boolean; read: string }, report: ValidateReport, phrase: string): { held: boolean; read: string } {
  const said = report.failures.filter((f) => f.assertion === 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG' && f.detail.includes(phrase)).length;
  return { held: hold.held && said === 1, read: `${hold.read}; A06 lines saying ${JSON.stringify(phrase)}: ${said}` };
}

/** Where M12i wrote its re-cut page, for its reading to open (a reading sees the report and the atlas, not the directory). */
const M12I_WRITTEN: string[] = [];

/**
 * Whether a page block holds the region that covers the skeleton's whole stage — the base plate's page (`M77`'s reading).
 *
 * ⚠️ Read off the atlas, not the header: since issue #907 the header carries the setup-pose bounding box, which on a
 * fixture whose base plate covers its crop is the stage give or take a float32 step and need not equal it. The
 * fixtures emit one part per page, and the base plate is the part as large as the crop — no part is larger — so the
 * stage-covering page is the one whose `bounds` state the largest extent of any page.
 */
function coversTheStage(atlasText: string): (block: readonly string[]) => boolean {
  const { width, height } = stageOfAtlas(atlasText);
  return (block) => block.includes(`bounds: 0, 0, ${width}, ${height}`);
}

/** A fixture's stage read off its atlas (`coversTheStage`'s reading): the largest extent any page's region states at the page origin. */
function stageOfAtlas(atlasText: string): { width: number; height: number } {
  const extents = [...atlasText.matchAll(/^\s*bounds:\s*0,\s*0,\s*(\d+),\s*(\d+)\s*$/gm)].map((m) => [Number(m[1]), Number(m[2])]);
  const [width, height] = extents.reduce((best, e) => (e[0] * e[1] > best[0] * best[1] ? e : best), [0, 0]);
  return { width, height };
}

/**
 * What `A06` and `A19` must print on a build whose pages in `moved` are not on
 * disk (issue #1055): no PASS and no FAIL of either, a SKIP whose reason
 * carries `a06`/`a19` and points at A17, and each moved page named by exactly
 * one failure line of the whole report — A17's, whose subject it is.
 */
function pagesOffDiskHold(report: ValidateReport, moved: readonly string[], a06: string, a19: string): { held: boolean; read: string } {
  const reasonOf = (code: string): string => report.skipped.find((s) => s.assertion === code)?.reason ?? '';
  const verdictOf = (code: string): string =>
    report.passed.includes(code) ? 'PASS' : report.failures.some((f) => f.assertion === code) ? 'FAIL' : reasonOf(code) !== '' ? 'SKIP' : 'nothing';
  const namings = moved.map((name) => report.failures.filter((f) => f.detail.includes(`"${name}"`)));
  const a17 = report.failures.filter((f) => f.assertion === 'A17_ATLAS_PAGE_FILES_EXIST');
  const said = (code: string, want: string): boolean =>
    verdictOf(code) === 'SKIP' && reasonOf(code).includes(want) && reasonOf(code).includes('A17_ATLAS_PAGE_FILES_EXIST');
  const held =
    said('A06_ATLAS_PAGE_SIZE_MATCHES_PNG', a06) &&
    said('A19_OVERLAY_PNGS_HAVE_ALPHA', a19) &&
    a17.length === moved.length &&
    namings.every((lines) => lines.length === 1 && lines[0].assertion === 'A17_ATLAS_PAGE_FILES_EXIST');
  return {
    held,
    read:
      `${moved.length} page(s) off disk; A17 failed ${a17.length} time(s); each page named by [${namings.map((lines) => lines.map((f) => f.assertion.slice(0, 3)).join('+') || 'nothing').join(', ')}]; ` +
      `A06 ${verdictOf('A06_ATLAS_PAGE_SIZE_MATCHES_PNG')}: ${reasonOf('A06_ATLAS_PAGE_SIZE_MATCHES_PNG')}; ` +
      `A19 ${verdictOf('A19_OVERLAY_PNGS_HAVE_ALPHA')}: ${reasonOf('A19_OVERLAY_PNGS_HAVE_ALPHA')}`,
  };
}

/** The first region name in an atlas: the line right after its page's `pma:`. */
function firstRegionName(atlasText: string): string {
  const lines = atlasText.split('\n');
  const at = lines.findIndex((l) => l.startsWith('pma: '));
  if (at < 0 || !lines[at + 1]) throw new Error('the fixture atlas declares no region');
  return lines[at + 1];
}






/** A Spine animation's `bones` group as the document lists it: `{ bone: { timeline: keys } }` → `[{ name, timelines: [{ name, keys }] }]`, in the group's order. */
function docBoneTimelines(group: Record<string, Record<string, unknown[]>>): Array<{ name: string; timelines: Array<{ name: string; keys: unknown[] }> }> {
  return Object.entries(group).map(([name, timelines]) => ({ name, timelines: Object.entries(timelines).map(([timeline, keys]) => ({ name: timeline, keys })) }));
}

/** A twin that replaces what `idle` keys on bones with `group`, a Spine `bones` group — the document's spelling of the same keys. */
function idleBonesTwin(group: Record<string, Record<string, unknown[]>>): ModelTwin {
  return {
    forge: (doc) => {
      const idle = (doc.animations as Array<{ name: string; bones: unknown[] }>).find((a) => a.name === 'idle');
      if (idle === undefined) throw new Error('the document has no "idle" animation');
      idle.bones = docBoneTimelines(group);
    },
  };
}



/** The first constraint of `kind` the document declares. */
function docConstraint(doc: Record<string, unknown>, kind: string): DocRecord {
  const found = (doc.constraints as DocRecord[]).find((c) => c.kind === kind);
  if (found === undefined) throw new Error(`the document declares no ${kind} constraint`);
  return found;
}


/**
 * A twin's way into a document's bone timelines (issue #1025, cut 4c-4): one
 * animation's timelines on one bone, as the document lists them (`[{ name,
 * keys }]`, in order). `add` puts an entry for the bone at the end of the
 * animation's list where it keys none, which is where a Spine break that
 * assigns `animations.<a>.bones.<bone>` puts the key in the file's object.
 */
function docBoneTimelineList(doc: Record<string, unknown>, animation: string, bone: string, add = false): DocTimeline[] {
  const found = (doc.animations as Array<{ name: string; bones: Array<{ name: string; timelines: DocTimeline[] }> }>).find((a) => a.name === animation);
  if (found === undefined) throw new Error(`the document has no animation "${animation}"`);
  let entry = found.bones.find((b) => b.name === bone);
  if (entry === undefined) {
    if (!add) throw new Error(`the document's animation "${animation}" keys no bone "${bone}"`);
    entry = { name: bone, timelines: [] };
    found.bones.push(entry);
  }
  return entry.timelines;
}

/** One timeline of `docBoneTimelineList` replaced by `keys`, or added after the others where the bone keys no such timeline — what a Spine break assigning `…bones.<bone>.<timeline>` does to the file's object. */
function docSetTimeline(timelines: DocTimeline[], name: string, keys: Array<Record<string, unknown>>): void {
  const found = timelines.find((t) => t.name === name);
  if (found !== undefined) found.keys = keys;
  else timelines.push({ name, keys });
}

/**
 * A slot renamed everywhere the document names it as a slot (issue #1025, cut
 * 4c-4): the slot record, each skin's table key, the editor order's slot
 * lists, and each animation's slot entries — the twin of a Spine break that
 * renames the slot and its skin table (`M35`). The rig section is the build's
 * declaration and is left alone, as the break leaves the rig info alone.
 */
function docRenameSlot(doc: Record<string, unknown>, from: string, to: string): void {
  const slot = (doc.slots as Array<{ name: string }>).find((s) => s.name === from);
  if (slot === undefined) throw new Error(`the document has no slot "${from}"`);
  slot.name = to;
  for (const skin of doc.skins as Array<{ attachments: Record<string, unknown> }>) {
    if (!(from in skin.attachments)) continue;
    skin.attachments = Object.fromEntries(Object.entries(skin.attachments).map(([k, v]) => [k === from ? to : k, v]));
  }
  const order = doc.editorOrder as { skins: Array<{ slots: string[] }> } | undefined;
  for (const skin of order?.skins ?? []) skin.slots = skin.slots.map((s) => (s === from ? to : s));
  for (const animation of doc.animations as Array<{ slots: Array<{ name: string }> }>) for (const entry of animation.slots) if (entry.name === from) entry.name = to;
}


/**
 * The twin of a Spine break that declares `events` as `{ <name>: {} }` and
 * keys the file's FIRST animation with `keys` (`M45b`–`M45d`, issue #1025,
 * cut 4c-4): the document's `events` section declaring the same names, and
 * the same keys on the animation the file lists first — read off the broken
 * skeleton, since the file's order is the emitter's (`editorAnimationOrder`)
 * and not the document's.
 */
function docEventsTwin(declared: string[], keys: Array<Record<string, unknown>>): ModelTwin {
  return {
    forge: (doc, call) => {
      const first = Object.keys((JSON.parse(call.skeletonText) as { animations: Record<string, unknown> }).animations)[0];
      const animation = (doc.animations as Array<{ name: string; events: unknown[] }>).find((a) => a.name === first);
      if (animation === undefined) throw new Error(`the document has no animation "${first}"`);
      doc.events = declared.map((name) => ({ name }));
      animation.events = keys.map((key) => ({ ...key }));
    },
  };
}




/** The setup numbers a bone states in the Spine file, under the document's field names — `inherit` is the document's `inheritMode`. */
const BREAK_BONE_FIELDS: ReadonlyArray<readonly [string, string]> = [['x', 'x'], ['y', 'y'], ['rotation', 'rotation'], ['scaleX', 'scaleX'], ['scaleY', 'scaleY'], ['shearX', 'shearX'], ['shearY', 'shearY'], ['inherit', 'inheritMode']];

/**
 * The twin of a break that edits the SETUP pose (issue #1025, cut 4c-5a): every
 * bone's setup number and every slot's colour as the broken Spine file states
 * it, where it differs from the document's, written into the document — read
 * off the break itself rather than restated beside it. A value JSON cannot
 * carry (`rotation: 1e309`, read back as Infinity) goes into the document as
 * the writer would write it, `null`, and the reader refuses it by the bone's
 * name; a finite one the reader admits (a scale chain past the largest double
 * in its product) is posed by the core, whose walk returns the non-finite
 * value in place.
 */
const SETUP_FROM_THE_BREAK: SingleTwin = {
  forge: (doc, call) => {
    const broken = JSON.parse(call.skeletonText) as { bones?: Array<Record<string, unknown>>; slots?: Array<Record<string, unknown>> };
    for (const bone of broken.bones ?? []) {
      const target = (doc.bones as Array<Record<string, unknown>>).find((b) => b.name === bone.name);
      if (target === undefined) continue;
      for (const [spineField, docField] of BREAK_BONE_FIELDS) if (bone[spineField] !== undefined && bone[spineField] !== target[docField]) target[docField] = bone[spineField];
    }
    for (const slot of broken.slots ?? []) {
      const target = (doc.slots as Array<Record<string, unknown>>).find((x) => x.name === slot.name);
      if (target !== undefined && slot.color !== undefined && slot.color !== target.color) target.color = slot.color;
    }
  },
};

/**
 * The twin of a break that sets one bone timeline of the Spine file's first
 * animation (issue #1025, cut 4c-5a: `M70`'s `inherit`, `M95`'s `rotate`): that
 * timeline's keys as the broken file states them, set on the same bone of the
 * same animation in the document, whose bone keys are spelled as the file's.
 */
function boneTimelineFromTheBreak(timeline: string): ModelTwin {
  return {
    forge: (doc, call) => {
      const animations = (JSON.parse(call.skeletonText) as { animations: Record<string, { bones?: Record<string, Record<string, Array<Record<string, unknown>>>> }> }).animations;
      const animation = Object.keys(animations)[0];
      const keyed = Object.entries(animations[animation].bones ?? {}).find(([, tls]) => tls[timeline] !== undefined);
      if (keyed === undefined) throw new Error(`the break keys no "${timeline}" in animation "${animation}"`);
      docSetTimeline(docBoneTimelineList(doc, animation, keyed[0], true), timeline, keyed[1][timeline].map((key) => ({ ...key })));
    },
  };
}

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

initializeSupplierJournal();




/**
 * What A15 should report a declared idle as costing, read off the skeleton TEXT
 * rather than the loaded data A15 reads (issue #855): which of `keyed` drive a
 * mesh, how many mesh attachments they drive, and how many vertices those hold.
 *
 * A mesh's drivers are its slot's bone and every bone its weights name; its
 * vertex count is `uvs.length / 2`, which the file states whatever the vertex
 * encoding. The weight walk is the file's own: when `vertices` is longer than
 * `uvs` each vertex is `count` followed by `count` runs of (bone, x, y, weight).
 */
function idleMeshCost(skeletonText: string, keyed: string[]): { bones: string[]; meshes: number; vertices: number } {
  const j = JSON.parse(skeletonText) as {
    bones: Array<{ name: string }>;
    slots: Array<{ name: string; bone: string }>;
    skins: Array<{ attachments?: Record<string, Record<string, { type?: string; uvs?: number[]; vertices?: number[] }>> }>;
  };
  const slotBone = new Map(j.slots.map((slot) => [slot.name, slot.bone]));
  const want = new Set(keyed);
  const driving = new Set<string>();
  let meshes = 0;
  let vertices = 0;
  for (const skin of j.skins) {
    for (const [slot, table] of Object.entries(skin.attachments ?? {})) {
      for (const att of Object.values(table)) {
        if (att.type !== 'mesh' || !att.uvs || !att.vertices) continue;
        const drivers = new Set<string>([slotBone.get(slot) ?? '']);
        if (att.vertices.length > att.uvs.length) {
          for (let i = 0; i < att.vertices.length; ) {
            const count = att.vertices[i++];
            for (let n = 0; n < count; n++, i += 4) drivers.add(j.bones[att.vertices[i]].name);
          }
        }
        const hit = [...drivers].filter((name) => want.has(name));
        if (hit.length === 0) continue;
        for (const name of hit) driving.add(name);
        meshes++;
        vertices += att.uvs.length / 2;
      }
    }
  }
  return { bones: keyed.filter((name) => driving.has(name)), meshes, vertices };
}

/** The why every A15 declaration row below declares. */
const IDLE_DRIVES_WHY = 'a painting rig: the idle sways every layer on purpose';

/** The overlay probe's idle keying its iris mesh's slot bone AND its control bone — two bones that drive a mesh. */
/** The `bones` group `keyIrisInIdle` gives `idle` — one value, so M91's twin keys what its break keys (issue #1025, cut 4c-1). */
const IRIS_IDLE_BONES: Record<string, Record<string, unknown[]>> = {
  iris: { rotate: [{ time: 0, value: 0 }, { time: 1, value: 4 }] },
  iris_aperture: { scale: [{ time: 0, x: 1, y: 1 }] },
};
const keyIrisInIdle = (a: Artifacts): Artifacts => ({
  ...a,
  skeletonText: editJson(a.skeletonText, (j) => {
    const idle = (j.animations as Record<string, Record<string, unknown>>).idle;
    idle.bones = structuredClone(IRIS_IDLE_BONES);
  }),
});

/** A string no emitted file carries, swapped for a literal JSON reads as Infinity (`1e309`). */
const OVERFLOW_TOKEN = '__rigc_overflow__';

type EmittedBone = { name: string; parent?: string } & Record<string, unknown>;

/**
 * The first bone with a parent that no bone hangs from — or, with `chained`,
 * the first such bone whose parent has a parent of its own, so a scale set on
 * both is a chain below the root.
 */
function leafBoneOf(bones: EmittedBone[], chained = false): EmittedBone {
  const leaf = bones.find(
    (b) =>
      b.parent !== undefined &&
      !bones.some((c) => c.parent === b.name) &&
      (!chained || bones.some((p) => p.name === b.parent && p.parent !== undefined)),
  );
  if (leaf === undefined) throw new Error(`the fixture has no leaf bone${chained ? ' under a non-root parent' : ''} to plant on`);
  return leaf;
}

/** The leaf a plant below edits, read back off the broken text. */
const leafOf = (a: Artifacts, chained = false): string =>
  leafBoneOf((JSON.parse(a.skeletonText) as { bones: EmittedBone[] }).bones, chained).name;

/** The first animation the emitted file declares. */
const firstAnimationOf = (a: Artifacts): string =>
  Object.keys((JSON.parse(a.skeletonText) as { animations: Record<string, unknown> }).animations)[0];

/** The emitted skeleton with `edit` applied to its first leaf bone, and every `OVERFLOW_TOKEN` written as `1e309`. */
function plantOverflow(text: string, edit: (j: Record<string, unknown>, leaf: EmittedBone) => void): string {
  return editJson(text, (j) => edit(j, leafBoneOf(j.bones as EmittedBone[]))).replaceAll(`"${OVERFLOW_TOKEN}"`, '1e309');
}

/** The emitted skeleton with `scaleX: factor` on a leaf bone and on its non-root parent. */
function plantScaleChain(text: string, factor: number): string {
  return editJson(text, (j) => {
    const bones = j.bones as EmittedBone[];
    const leaf = leafBoneOf(bones, true);
    leaf.scaleX = factor;
    const parent = bones.find((b) => b.name === leaf.parent);
    if (parent !== undefined) parent.scaleX = factor;
  });
}

/** Does an A10 failure carry every one of `parts`? The detail is the reading either way. */
function a10Names(report: ReturnType<typeof validate>, ...parts: string[]): { held: boolean; read: string } {
  const details = report.failures.filter((f) => f.assertion === 'A10_NO_NAN_AFTER_STEPPING').map((f) => f.detail);
  const held = details.some((d) => parts.every((p) => d.includes(p)));
  return { held, read: held ? `A10 names ${JSON.stringify(parts)}` : `A10 said ${JSON.stringify(details)}, not ${JSON.stringify(parts)}` };
}

/**
 * Is A10's one detail exactly `sentence` — or, with `whole: false`, does it open
 * with it? The prefix form is only for a sentence that goes on to quote the
 * runtime's own mode table, which is not a row's to restate. Issue #902 is why
 * M94 and M95b read this way rather than through `a10Names`: #902 moved where
 * the setup pose is posed, and "the sentence on an animated rig did not move"
 * is a claim only a whole-sentence comparison can hold.
 */
function a10Is(report: ReturnType<typeof validate>, sentence: string, whole = true): { held: boolean; read: string } {
  const details = report.failures.filter((f) => f.assertion === 'A10_NO_NAN_AFTER_STEPPING').map((f) => f.detail);
  const held = details.length === 1 && (whole ? details[0] === sentence : details[0].startsWith(sentence));
  return {
    held,
    read: held
      ? `A10 says ${JSON.stringify(sentence)}${whole ? ', whole' : ' …'}`
      : `A10 said ${JSON.stringify(details)}, not one detail ${whole ? 'reading' : 'opening'} ${JSON.stringify(sentence)}`,
  };
}

/**
 * `a10Is` on a static rig, and the stats line saying the stepping clause had
 * nothing to step (issue #902) — the half of the reading a PASS row, which
 * carries no detail, can only give there.
 */
function a10SaysOnAStaticRig(report: ReturnType<typeof validate>, sentence: string, whole = true): { held: boolean; read: string } {
  const said = a10Is(report, sentence, whole);
  const stepping = report.stats.nanStepping;
  return {
    held: said.held && stepping === 'skipped',
    read: `${said.read}; the stats line has nanStepping=${String(stepping)}${stepping === 'skipped' ? '' : ', not skipped'}`,
  };
}

/**
 * Issue #1205's probe chain: the first three bones `[a, b, c]` where `c` is a
 * child of `b`, `b` of `a`, and `a` is not the root — spine-core throws posing
 * an ik whose first bone is the root, which would be a different refusal.
 * Found structurally, so a fixture edit moves the probe rather than breaking it.
 */
function ikProbeChain(bones: ReadonlyArray<{ name: string; parent?: string }>): [string, string, string] {
  for (const c of bones) {
    const b = bones.find((x) => x.name === c.parent);
    const a = bones.find((x) => x.name === b?.parent);
    if (b !== undefined && a !== undefined && a.parent !== undefined) return [a.name, b.name, c.name];
  }
  throw new Error('the fixture holds no chain of three bones below its root');
}

/**
 * One break of issue #1205: ik constraints over `pick(chain)` reaching for the
 * root at mix 1 — live, so the mute clause has nothing to say — forged into
 * the Spine file and, as the twin, into the model document.
 */
function ikShapeBreak(constraints: ReadonlyArray<{ name: string; pick: (chain: [string, string, string]) => string[] }>): Pick<Mutant, 'twin' | 'mutate'> {
  const forged = (bones: ReadonlyArray<{ name: string; parent?: string }>): Array<{ name: string; bones: string[]; target: string }> =>
    constraints.map((c) => ({ name: c.name, bones: c.pick(ikProbeChain(bones)), target: bones[0].name }));
  return {
    twin: {
      forge: (doc) => {
        for (const c of forged(doc.bones as Array<{ name: string; parent?: string }>)) (doc.constraints as DocRecord[]).push({ kind: 'ik', declaredIn: 'rig', ...c, mix: 1 });
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const list = (Array.isArray(j.constraints) ? j.constraints : []) as unknown[];
        j.constraints = [...list, ...forged(j.bones as Array<{ name: string; parent?: string }>).map((c) => ({ type: 'ik', ...c, mix: 1 }))];
      }),
    }),
  };
}

/** A47's lines on a report, and whether exactly one of them opens with `head` and carries `tail`. */
function oneA47Line(report: ReturnType<typeof validate>, head: string, tail: string): { held: boolean; read: string } {
  const lines = report.failures.filter((f) => f.assertion === 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT').map((f) => f.detail);
  return {
    held: lines.length === 1 && lines[0].startsWith(head) && lines[0].includes(tail),
    read: `${lines.length} A47 line(s)${lines.length ? `: ${lines.join(' | ')}` : ''}`,
  };
}




/**
 * Exactly as many A23 lines as `opens` names, the i-th opening with `opens[i]`
 * and every one carrying each of `carries` (issue #1422) — the reading for a
 * break whose verdict is a sentence about one value, where `oneStabilityLine`
 * reads `k` and the bound.
 */
function a23LinesSay(report: ReturnType<typeof validate>, opens: readonly string[], carries: readonly string[]): { held: boolean; read: string } {
  const lines = report.failures.filter((f) => f.assertion === 'A23_PHYSICS_CONSTRAINT_EFFECTIVE').map((f) => f.detail);
  const held = lines.length === opens.length && lines.every((line, i) => line.startsWith(opens[i]) && carries.every((c) => line.includes(c)));
  return { held, read: `${lines.length} A23 line(s), ${opens.length} wanted${lines.length ? `: ${lines.join(' | ')}` : ''}` };
}

/** The damping row's reason at 1, as the row states it — read off the row rather than retyped, so the mutants hold the sentence to the table. */
function dampingAt1Says(): string {
  const arm = physicsRuleFor('damping')?.basis.find((one) => one.when(1));
  return arm === undefined ? 'no damping arm holds for 1' : arm.kind === 'arithmetic' ? arm.expression : arm.does;
}

/**
 * The largest double below 1, and the first rate at which the runtime's own
 * `damping ** (60 * step)` rounds it to exactly 1 (issue #1422) — the rate is
 * found, not typed: the walk stops at the first fps from 60 where the decay is 1.
 */
const DAMPING_JUST_BELOW_1 = 1 - Number.EPSILON / 2;
const FPS_WHERE_THE_DECAY_ROUNDS_TO_1 = ((): number => {
  for (let fps = 60; fps < 100000; fps++) if (DAMPING_JUST_BELOW_1 ** (60 * (1 / fps)) === 1) return fps;
  return Number.NaN;
})();

/* eslint-disable @typescript-eslint/no-explicit-any */
const MUTANTS: Mutant[] = [
  {
    name: 'M01_legacy_toplevel_physics_array',
    origin: 'the constraint vanishes and the load is clean',
    expect: 'A01_NO_LEGACY_TOPLEVEL_CONSTRAINT_ARRAYS',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).physics = [{ name: 'stray_phys', bone: 'panel', inertia: 0.6 }];
      }),
    }),
  },
  {
    name: 'M02_bone_transform_key',
    origin: 'inheritance silently falls back to Normal',
    expect: 'A02_NO_BONE_TRANSFORM_KEY',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).bones[2].transform = 'noRotationOrReflection';
      }),
    }),
  },
  {
    name: 'M03_region_missing_width',
    origin: 'width/height load as NaN, with no error',
    expect: 'A03_REGION_WIDTH_HEIGHT_FINITE',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        delete (j as any).skins[0].attachments.lens_l.lens_l_shut.width;
      }),
    }),
    // The same record without its width, in the document: the reader refuses
    // it by the record's address, which names the region (issue #1025).
    twin: {
      forge: (doc) => {
        const skin = (doc as any).skins.find((k: any) => k.attachments.lens_l?.lens_l_shut !== undefined);
        delete skin.attachments.lens_l.lens_l_shut.width;
      },
    },
  },
  {
    name: 'M04_short_curve_array',
    origin: '4 numbers where 16 are needed; a NaN curve, with no error',
    expect: 'A05_CURVE_ARRAY_LENGTH',
    // The same short curve on the document's key, spelled as the file's (issue #1025, cut 4c-5a: A10 fires on it too).
    twin: { forge: (doc) => {
      const key = docKeys(docSlotTimelines(doc, 'shut_once', 'lens_l'), 'rgba')[0];
      key.curve = (key.curve as number[]).slice(0, 4);
    } },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const keys = (j as any).animations.shut_once.slots.lens_l.rgba;
        keys[0].curve = keys[0].curve.slice(0, 4);
      }),
    }),
  },
  {
    name: 'M05_curve_on_attachment_timeline',
    origin: 'attachment timelines take no curve',
    expect: 'A05_CURVE_ARRAY_LENGTH',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).animations.cycle.slots.iris.attachment[0].curve = 'stepped';
      }),
    }),
  },
  {
    name: 'M06_atlas_size_disagrees_with_png',
    origin: 'the UVs collapse; rigid attachments look fine and meshes do not',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a) => ({ ...a, atlasText: a.atlasText.replace(/^size: .*$/m, 'size: 2048, 2048') }),
    // The atlas edit, as the document's `pages` spell it (issue #1025, cut 4c-1).
    twin: ATLAS_EDIT_TWIN,
  },
  {
    name: 'M07_atlas_region_name_indented',
    origin: 'page names are trimmed and region names are not, so an indent renames the region',
    expect: 'A07_ATLAS_TEXT_SHAPE',
    mutate: (a) => {
      const region = firstRegionName(a.atlasText);
      return { ...a, atlasText: a.atlasText.replace(`\n${region}\n`, `\n  ${region}\n`) };
    },
    // The atlas edit, as the document's `pages` spell it (issue #1025, cut 4c-1).
    twin: ATLAS_EDIT_TWIN,
  },
  {
    name: 'M08_atlas_blank_line_inside_page_block',
    origin: 'a blank line closes the page block, so every region after it becomes a page',
    expect: 'A07_ATLAS_TEXT_SHAPE',
    mutate: (a) => ({ ...a, atlasText: a.atlasText.replace(/^(pma: .*)$/m, '$1\n') }),
    twin: BLANK_LINE_LAYOUT_ONLY,
  },
  {
    name: 'M09_dark_two_colour_tint',
    origin: 'parsed, then silently ignored by the renderer',
    expect: 'A12_NO_DARK_COLOR',
    // The document states a slot's dark colour where the file does (`emitSlots`), slot for slot (issue #1025, cut 4c-4).
    twin: { forge: (doc) => void ((doc.slots as Array<Record<string, unknown>>)[1].dark = '404040') },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).slots[1].dark = '404040';
      }),
    }),
  },
  {
    name: 'M10_loop_truncated_by_a_missing_last_key',
    origin: 'skeleton JSON has no duration field; the last key IS the duration',
    expect: 'A09_ANIMATION_DURATION_MATCHES_SPEC',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        for (const slot of ['lens_l', 'lens_r']) (j as any).animations.shut_auto.slots[slot].rgba.pop();
      }),
    }),
    // The same last keys, off the document's two timelines (issue #1025, cut 4c-3).
    twin: {
      forge: (doc) => {
        for (const slot of ['lens_l', 'lens_r']) docKeys(docSlotTimelines(doc, 'shut_auto', slot), 'rgba').pop();
      },
    },
  },
  {
    name: 'M11_attachment_points_at_a_missing_region',
    origin: 'one of the two things that DOES throw loudly',
    expect: 'A00_ROUNDTRIP_PARSE',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skins[0].attachments.iris.iris_wide.path = '99_typo';
      }),
    }),
    // The same record's `path`, in the document (issue #1025, cut 4c-1).
    twin: docRepathTwin('default', 'iris', 'iris_wide', '99_typo'),
  },
  {
    name: 'M12_page_png_not_on_disk',
    origin: 'a shipped skeleton.atlas once declared a page that never existed on disk',
    expect: 'A17_ATLAS_PAGE_FILES_EXIST',
    mutate: (a) => ({ ...a, atlasText: a.atlasText.replace(firstPageLine(a.atlasText), '../nope_not_here.png') }),
    // The document's first page under the same name (issue #1025).
    twin: {
      forge: (doc) => {
        (doc as any).pages[0].name = '../nope_not_here.png';
      },
    },
  },
  // ─── a page file not on disk is named once, and read by nobody (issue #1055) ───
  //
  // M12's break, asked of the two rules that read a page's FILE beside the one
  // whose subject the file is. Until #1055 both walked past a page they could
  // not open and printed PASS. Now A17 names the file and is the report's
  // only red line about it; A06 and A19 SKIP, naming what they did not read.
  // The page is chosen structurally — the first block that does not hold the
  // stage-covering base plate, so A19 has a part on it to have not read.
  {
    name: 'M12b_one_page_file_not_on_disk_is_named_by_A17_alone_and_A06_A19_skip',
    origin:
      'issue #1055: with a page file missing, A06\'s size clause and A19 walked past it and printed PASS over a page ' +
      'neither had opened',
    expect: 'A17_ATLAS_PAGE_FILES_EXIST',
    mutate: (a) => {
      const base = coversTheStage(a.atlasText);
      let first = true;
      const off = atlasWithPagesOffDisk(a.atlasText, (block) => {
        if (!first || base(block)) return false;
        first = false;
        return true;
      });
      return { ...a, atlasText: off.atlasText };
    },
    holds: (report, broken) => {
      const blocks = broken.atlasText.split('\n\n');
      const pages = blocks.length;
      const withParts = blocks.filter((block) => !coversTheStage(broken.atlasText)(block.split('\n'))).length;
      const moved = broken.atlasText.split('\n').filter((line) => line.includes('/not_on_disk/'));
      return pagesOffDiskHold(
        report,
        moved,
        `the size of 1 of the ${pages} page(s) the atlas declares was not measured — "${moved[0]}"`,
        `1 of the ${withParts} page(s) carrying a part were not read — "${moved[0]}"`,
      );
    },
    // The atlas edit, as the document's `pages` spell it (issue #1025, cut 4c-1).
    twin: ATLAS_EDIT_TWIN,
  },
  {
    name: 'M12c_every_page_file_not_on_disk_is_named_by_A17_alone_and_A06_A19_skip',
    origin: 'issue #1055: with every page file missing, A19 printed PASS having read nothing at all',
    expect: 'A17_ATLAS_PAGE_FILES_EXIST',
    mutate: (a) => ({ ...a, atlasText: atlasWithPagesOffDisk(a.atlasText, () => true).atlasText }),
    holds: (report, broken) => {
      const blocks = broken.atlasText.split('\n\n');
      const pages = blocks.length;
      const withParts = blocks.filter((block) => !coversTheStage(broken.atlasText)(block.split('\n'))).length;
      const moved = broken.atlasText.split('\n').filter((line) => line.includes('/not_on_disk/'));
      return pagesOffDiskHold(
        report,
        moved,
        `none of the ${pages} page file(s) the atlas declares is on disk`,
        `none of the ${withParts} page file(s) carrying a part is on disk`,
      );
    },
    twin: ATLAS_EDIT_TWIN,
  },
  // ─── a page file on disk and not a PNG is named once, by A06 (issue #1064) ───
  //
  // #1055's rule, asked of the other way a page goes unread. The file is
  // there, so A17 passes; A06, whose subject the file's readability is, FAILs
  // naming it; and A19, which used to add a second FAIL about the same file
  // (#732's `not measured … belongs to A06`), SKIPs naming the page and
  // pointing at A06. The page is chosen as M12b's is — the first block that
  // does not hold the stage-covering base plate — so A19 has a part on it.
  {
    name: 'M12d_one_page_file_that_is_not_a_png_is_named_by_A06_alone_and_A19_skips',
    origin:
      'issue #1064: a page whose file is text was named by A06\'s refusal and again by A19\'s "not measured" FAIL — ' +
      'two red lines about one file',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a, atlasDir) => ({ ...a, atlasText: unreadableFirstPartPage(a, atlasDir, 'text', notAPng).atlasText }),
    holds: (report, broken) => unreadableFirstPartPageHold(report, broken, 'text'),
    // The atlas edit, as the document's `pages` spell it (issue #1025, cut 4c-1).
    twin: ATLAS_EDIT_TWIN,
  },
  {
    name: 'M12e_one_page_file_that_is_a_truncated_png_is_named_by_A06_alone_and_A19_skips',
    origin:
      'issue #1064: a PNG cut inside its pixel data was named by A06 ("is a truncated PNG") and again by A19 — the ' +
      'header intact, so the cut is the one the old length floor passed (#732)',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a, atlasDir) => ({ ...a, atlasText: unreadableFirstPartPage(a, atlasDir, 'cut', cutInsideFirstIdat).atlasText }),
    holds: (report, broken) => unreadableFirstPartPageHold(report, broken, 'cut'),
    twin: ATLAS_EDIT_TWIN,
  },
  // ─── a page whose IHDR states a dimension of 0 is unreadable, and A06's (issue #1073) ───
  //
  // `pngProblem` accepted it, so A06 printed its grid sentence over a ratio of
  // 0.0000 and A19 a "not measured" line once per region on the page. The
  // reader refuses it now, and the page takes #1064's route: one A06 line
  // naming the file and the dimension, A19 SKIPping over it.
  {
    name: 'M12f_one_page_file_whose_ihdr_width_is_0_is_named_by_A06_alone_and_A19_skips',
    origin:
      'issue #1073: a page whose IHDR stated a width of 0 was read as a PNG of the wrong size — A06\'s grid sentence ' +
      'at 0.0000 and A19\'s "not measured" once per region',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a, atlasDir) => ({ ...a, atlasText: unreadableFirstPartPage(a, atlasDir, 'w0', zeroDimension(0)).atlasText }),
    holds: (report, broken) => saidByA06(unreadableFirstPartPageHold(report, broken, 'w0'), report, ': its width is 0, where the format requires'),
    twin: ATLAS_EDIT_TWIN,
  },
  {
    name: 'M12g_one_page_file_whose_ihdr_height_is_0_is_named_by_A06_alone_and_A19_skips',
    origin: 'issue #1073: the same with the height, the other field the format requires to be at least 1',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a, atlasDir) => ({ ...a, atlasText: unreadableFirstPartPage(a, atlasDir, 'h0', zeroDimension(1)).atlasText }),
    holds: (report, broken) => saidByA06(unreadableFirstPartPageHold(report, broken, 'h0'), report, ': its height is 0, where the format requires'),
    twin: ATLAS_EDIT_TWIN,
  },
  // ─── a page whose image data does not decode is A06's too (issue #1074) ───
  //
  // The chunk walk intact, the compressed stream broken past its first half.
  // A06 read the header only and PASSED; A19 alone named the file, as
  // `threw: cannot decode PNG …`. A06 now asks the decoder's refusing half and
  // names it in a sentence carrying the decoder's own words; A19 SKIPs.
  {
    name: 'M12h_one_page_file_whose_compressed_stream_is_broken_is_named_by_A06_alone_and_A19_skips',
    origin:
      'issue #1074: a page with an intact header over a broken zlib stream passed A06 and was named only by A19\'s ' +
      'thrown decode error — a stack message as the detail',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a, atlasDir) => ({ ...a, atlasText: unreadableFirstPartPage(a, atlasDir, 'zlib', brokenStream).atlasText }),
    holds: (report, broken) =>
      saidByA06(unreadableFirstPartPageHold(report, broken, 'zlib'), report, 'image data cannot be decoded: the decoder stops with "'),
    twin: ATLAS_EDIT_TWIN,
  },
  {
    name: 'M12i_a_page_whose_compressed_stream_is_cut_into_three_idat_chunks_is_accepted',
    origin:
      'issue #1074\'s tolerance: the stream is the concatenation of every IDAT, so the same image re-cut into three ' +
      'chunks is a legal file, and a stream check that inflated one chunk alone would refuse it',
    expect: null,
    mutate: (a, atlasDir) => {
      const { atlasText, moved } = firstPartPageAs(a, atlasDir, 'three_idats', streamInThreeIdats);
      M12I_WRITTEN.splice(0, M12I_WRITTEN.length, ...moved.map((name) => resolve(atlasDir, name)));
      return { ...a, atlasText };
    },
    holds: (report) => {
      const verdicts = ['A06_ATLAS_PAGE_SIZE_MATCHES_PNG', 'A19_OVERLAY_PNGS_HAVE_ALPHA'].map((code) => [code.slice(0, 3), report.passed.includes(code)] as const);
      const idats = M12I_WRITTEN.map((path) => pngChunks(readFileSync(path)).filter((c) => c.type === 'IDAT').length);
      return {
        held: M12I_WRITTEN.length === 1 && idats.every((n) => n === 3) && verdicts.every(([, passed]) => passed),
        read: `${M12I_WRITTEN.length} page(s) re-cut, into [${idats.join(', ')}] IDAT chunk(s); ${verdicts.map(([code, passed]) => `${code} ${passed ? 'PASS' : 'not PASS'}`).join(', ')}`,
      };
    },
  },
  {
    name: 'M13_version_label_from_the_4_2_era',
    origin: 'the label is never checked by the parser',
    expect: 'A16_SKELETON_VERSION_4_3',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skeleton.spine = '4.2.43';
      }),
    }),
  },
  {
    name: 'M13a_version_label_from_the_next_major',
    origin: 'the assertion is about the MAJOR.MINOR pair, and widening it for pre-releases must not widen it past 4.3',
    expect: 'A16_SKELETON_VERSION_4_3',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skeleton.spine = '5.0.13';
      }),
    }),
  },
  {
    name: 'M13b_editor_pre_release_label_is_accepted',
    origin: 'SURVEY_2026-08-22 part 3-0 — all twelve official example exports declare "4.3.75-beta", which the old regex rejected (blocker B2)',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skeleton.spine = '4.3.75-beta';
      }),
    }),
  },
  {
    // This pair was the profile split's own control until issue #1404: the
    // SAME edit caught by `A11_NO_CLIPPING_ATTACHMENTS` under the opt-in
    // profile and waved through by `spine`. A11 is retired — the player
    // `rig-play` names draws a clipping attachment in both modes (rig-c/play
    // #120: dom / canvas parity on its figure mask, 0.515 % against a 1.5 %
    // limit on chromium, where a mutant that never applies the clip scores
    // 16.0 %) — so both halves are now tolerances, and this one is the
    // retirement's control: a rule re-registered to refuse a clip goes red
    // here by name. The split itself keeps its control in `S70` (A12, a
    // renderer rule refused under `rig-play` and PROF under `spine`).
    name: 'M36a_clipping_attachment_draws_under_rig_play',
    origin: 'issue #1404 — the player rig-play names draws clipping attachments in both modes, so the opt-in profile refuses none; spineboy-pro ships one',
    expect: null,
    profile: 'rig-play',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skins[0].attachments.stage.stage_clip = {
          type: 'clipping',
          vertexCount: 4,
          vertices: [0, 0, 64, 0, 64, 64, 0, 64],
        };
      }),
    }),
    // No twin: a twin is the model side's copy of a break that fails a moved
    // assertion (VF03), and this edit now fails none.
  },
  {
    name: 'M36b_clipping_attachment_is_valid_spine',

    origin: 'the same edit under --profile spine: a clipping attachment is legal Spine 4.3 and no runtime but ours objects',
    expect: null,
    profile: 'spine',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skins[0].attachments.stage.stage_clip = {
          type: 'clipping',
          vertexCount: 4,
          vertices: [0, 0, 64, 0, 64, 64, 0, 64],
        };
      }),
    }),
  },
  {
    // The three event mutants are one claim in three parts, and they need each
    // other: the accepted one proves the assertion is not simply refusing every
    // event timeline, and the two breaks are the only failure modes of an event
    // timeline that a runtime does not shout about.
    name: 'M45a_event_timeline_is_accepted_when_it_resolves',
    origin: 'the positive control for A32 — a declared event fired once in order is ordinary, correct Spine 4.3',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).events = { probe_step: { int: 2 } };
        const anim = Object.values((j as any).animations)[0] as any;
        anim.events = [{ time: 0, name: 'probe_step' }];
      }),
    }),
  },
  {
    name: 'M45b_event_key_fires_an_undeclared_event',
    origin: 'SkeletonJson.ts:1244 — findEvent returns null and readAnimation throws, in the CONSUMER’s process',
    expect: 'A32_EVENT_KEYS_RESOLVE',
    // A kept clause (issue #1025, cut 4c-4): the reader refuses an undeclared event by the animation's name.
    twin: docEventsTwin(['probe_step'], [{ time: 0, name: 'probe_stpe' }]),
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).events = { probe_step: {} };
        const anim = Object.values((j as any).animations)[0] as any;
        anim.events = [{ time: 0, name: 'probe_stpe' }];
      }),
    }),
  },
  {
    name: 'M45c_event_key_times_go_backwards',
    origin:
      'SkeletonJson.ts:1241 — frames are filled in ARRAY order and never sorted, so a decreasing time builds ' +
      'an EventTimeline whose earlier firing is unreachable, with a perfectly clean load',
    expect: 'A32_EVENT_KEYS_RESOLVE',
    // A kept clause (issue #1025, cut 4c-4): the reader refuses event times that go backwards, by the animation's name.
    twin: docEventsTwin(['probe_step'], [{ time: 0.5, name: 'probe_step' }, { time: 0.25, name: 'probe_step' }]),
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).events = { probe_step: {} };
        const anim = Object.values((j as any).animations)[0] as any;
        anim.events = [
          { time: 0.5, name: 'probe_step' },
          { time: 0.25, name: 'probe_step' },
        ];
      }),
    }),
  },
  {
    name: 'M45d_event_key_sets_volume_on_a_silent_event',
    origin:
      'SkeletonJson.ts:1254-1257 — volume and balance are read only inside `if (event.data.audioPath)`, ' +
      'so on an event with no audio path they are two numbers nothing will ever read',
    expect: 'A32_EVENT_KEYS_RESOLVE',
    // The moved clause (issue #1025, cut 4c-4): the document holds a key's volume and the event's audio.
    twin: docEventsTwin(['probe_step'], [{ time: 0, name: 'probe_step', volume: 0.5 }]),
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).events = { probe_step: {} };
        const anim = Object.values((j as any).animations)[0] as any;
        anim.events = [{ time: 0, name: 'probe_step', volume: 0.5 }];
      }),
    }),
  },
  {
    name: 'M46a_a_well_formed_bounding_box_is_accepted',
    origin: 'the positive control for A33 — spineboy-ess ships exactly this shape, a 6-vertex box on a head slot',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skins[0].attachments.stage.stage_bb = {
          type: 'boundingbox',
          vertexCount: 4,
          vertices: [0, 0, 64, 0, 64, 64, 0, 64],
        };
      }),
    }),
  },
  {
    name: 'M46b_bounding_box_without_a_vertex_count',
    origin:
      'SkeletonJson.ts:552 — `undefined << 1` is 0, so readVertices takes the weighted branch, decodes the ' +
      'coordinates as a weight run, and hands back a box with nothing in it. A bounding box draws no pixel, ' +
      'so nothing downstream ever notices',
    expect: 'A33_VERTEX_ATTACHMENT_GEOMETRY',
    // The twin states the count the runtime reads for the missing key — 0 — on a
    // box whose vertices the document keeps: a document missing the key is one the
    // writer never writes, and reading its absence would restate the parser's `<< 1`.
    twin: { forge: (doc) => void (docSkinTable(doc).stage.stage_bb = { kind: 'boundingbox', vertexCount: 0, vertices: { weighted: false, xy: [0, 0, 64, 0, 64, 64, 0, 64] } }) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skins[0].attachments.stage.stage_bb = {
          type: 'boundingbox',
          vertices: [0, 0, 64, 0, 64, 64, 0, 64],
        };
      }),
    }),
  },
  {
    name: 'M46c_bounding_box_vertex_count_disagrees_with_its_vertices',
    origin: 'a count one short reads the coordinate array as a weighted run — the mesh trap of A04 without the uvs',
    expect: 'A33_VERTEX_ATTACHMENT_GEOMETRY',
    twin: {
      encodingOnly:
        'a count one short of the array beside it: the parser decides weighted by that length comparison alone and decodes the ' +
        "coordinates as a weight run, and what fires is the run's decode (`polygonRunFindings`) — a document states the weighted form " +
        'outright, so no record of it can be read as the other encoding',
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skins[0].attachments.stage.stage_bb = {
          type: 'boundingbox',
          vertexCount: 3,
          vertices: [0, 0, 64, 0, 64, 64, 0, 64],
        };
      }),
    }),
  },
  {
    name: 'M46d_clipping_ends_at_a_slot_that_is_not_there',
    origin:
      'SkeletonJson.ts:626-627 — findSlot returns null on a miss and the null is assigned, so the clip runs ' +
      'to the bottom of the draw order. Checked on the raw JSON: a null endSlot and an absent `end` load alike',
    expect: 'A33_VERTEX_ATTACHMENT_GEOMETRY',
    twin: { forge: (doc) => void (docSkinTable(doc).stage.stage_clip = { kind: 'clipping', end: 'no_such_slot', vertexCount: 4, vertices: { weighted: false, xy: [0, 0, 64, 0, 64, 64, 0, 64] } }) },
    profile: 'spine',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skins[0].attachments.stage.stage_clip = {
          type: 'clipping',
          end: 'no_such_slot',
          vertexCount: 4,
          vertices: [0, 0, 64, 0, 64, 64, 0, 64],
        };
      }),
    }),
  },
  {
    // Issue #1025, cut 4c-2: the clauses A33 keeps with the round trip because
    // their subject is the encoding — a weighted run's decode — each with the
    // break that fires it, so "kept" is read off a mutant and not asserted.
    name: 'M46e_bounding_box_weighted_run_indexes_past_the_bones',
    origin: 'a binding index past the bone array loads in silence and is only found when a pose reads `bones[index]`',
    expect: 'A33_VERTEX_ATTACHMENT_GEOMETRY',
    profile: 'spine',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const past = (j as any).bones.length;
        (j as any).skins[0].attachments.stage.stage_bb = {
          type: 'boundingbox',
          vertexCount: 3,
          vertices: [1, past, 0, 0, 1, 1, past, 64, 0, 1, 1, past, 64, 64, 1],
        };
      }),
    }),
    twin: {
      encodingOnly:
        'a binding index past the bone array: the document names a binding\'s bone (`ModelBinding.bone`, refused by name by the ' +
        'reader when it is not a bone) and the index is the emitter\'s to write (`emitVertices`), so the index run has no model-side subject',
    },
  },
  {
    name: 'M46f_bounding_box_weighted_run_decodes_to_another_vertex_count',
    origin: 'a weighted run of four vertices under a count of three loads, and the polygon the runtime holds is not the one the count states',
    expect: 'A33_VERTEX_ATTACHMENT_GEOMETRY',
    profile: 'spine',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skins[0].attachments.stage.stage_bb = {
          type: 'boundingbox',
          vertexCount: 3,
          vertices: [1, 0, 0, 0, 1, 1, 0, 64, 0, 1, 1, 0, 64, 64, 1, 1, 0, 0, 64, 1],
        };
      }),
    }),
    twin: {
      encodingOnly:
        'a weighted run decoding to another count than the one beside it: the document states a weighted polygon as one list of ' +
        'bindings per vertex, so the count of a run and the count stated beside it are one number there',
    },
  },
  {
    // Re-aimed by issue #266. It used to shift AND shrink the region — `bounds:
    // 4, 4, 12, 12` — on the argument that "one part per page means u2=v2=1,
    // always". Since A06's profile clause became "one part per page OR a tiling
    // page", a region that merely fails to cover its page is what a pack looks
    // like and is no longer a defect; a region outside the page it names still
    // is, under either alternative, because it samples texels that are not
    // there. So the break keeps the region's own SIZE — which the unpacked emit
    // set to the page's — and only moves it, which puts its far edge 4 texels
    // past the page. Derived from the atlas text rather than written down, so
    // the mutant carries no measured number (see CLAUDE.md).
    name: 'M14_region_runs_off_its_page',
    origin:
      'a rectangle outside the page loads clean and samples texels that are not there; under the unpacked ' +
      'convention the region IS the page, so any offset at all runs off it',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a) => ({
      ...a,
      atlasText: a.atlasText.replace(/^bounds: \d+, \d+, (\d+), (\d+)$/m, (_line, w, h) => `bounds: 4, 4, ${w}, ${h}`),
    }),
    // The atlas edit, as the document's `pages` spell it (issue #1025, cut 4c-1).
    twin: ATLAS_EDIT_TWIN,
  },
  {
    name: 'M16_rim_vertex_pinned_to_the_control_bone',
    origin: 'if the rim can move, the seam can move',
    expect: 'A21_MESH_RIM_PINNED',
    twin: { forge: (doc) => void (docBindings(docRecord(doc, 'iris', 'iris_wide'))[0][0].bone = 'iris_aperture') },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        // Vertex 0 is a rim vertex: [boneCount=1, boneIndex, bindX, bindY, 1].
        // Repoint it at the control bone and the weight stays valid — the sum is
        // still 1, nothing throws, and the seam quietly gains a hinge.
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        mesh.vertices[weightRuns(mesh.vertices)[0] + 1] = (j as any).bones.findIndex(
          (b: any) => b.name === 'iris_aperture',
        );
      }),
    }),
  },
  {
    name: 'M17_weights_do_not_sum_to_one',
    origin: 'weights are read, never checked',
    expect: 'A20_MESH_WEIGHTS_COHERENT',
    twin: {
      forge: (doc) => {
        const blended = docBindings(docRecord(doc, 'iris', 'iris_wide')).find((vertex) => vertex.length > 1);
        if (blended === undefined) throw new Error('the document\'s iris_wide binds no vertex to two bones');
        blended[0].weight = 0.9;
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        // The first vertex that blends two bones: [2, b0, x, y, w0, b1, x, y, w1].
        // Knock its first weight down and the pair no longer sums to 1.
        mesh.vertices[firstBlendedRun(mesh.vertices) + 4] = 0.9;
      }),
    }),
  },
  {
    // Issue #1025, cut 4c-2: the clause A20 keeps with the round trip, with the break that fires it.
    name: 'M17b_weighted_run_indexes_past_the_bones',
    origin: 'a binding index past the bone array loads in silence; the weights still sum and nothing but a pose reading `bones[index]` notices',
    expect: 'A20_MESH_WEIGHTS_COHERENT',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        mesh.vertices[weightRuns(mesh.vertices)[0] + 1] = (j as any).bones.length;
      }),
    }),
    twin: {
      encodingOnly:
        'a binding index past the bone array: the document names a binding\'s bone (`ModelBinding.bone`, refused by name by the ' +
        'reader when it is not a bone) and the index is the emitter\'s to write (`emitVertices`), so the index run has no model-side subject',
    },
  },
  {
    // Issue #1407: the order the Spine editor refuses and spine-core reads.
    name: 'M17c_one_vertex_lists_its_two_bones_in_the_other_order',
    origin:
      'issue #1407 — rig-parts writes a vertex\'s weights heaviest-first, so two vertices of one mesh list the same two bones in ' +
      'opposite orders; spine-core and the whole gate read that green, and the Spine editor refuses the import ("Index -2 out of bounds")',
    expect: 'A52_WEIGHTED_VERTICES_SHARE_ONE_BONE_ORDER',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        // The first vertex that blends two bones, its two (bone, x, y, weight) tuples swapped: the same vertex, listed backwards.
        const at = firstBlendedRun(mesh.vertices);
        const tuples = [mesh.vertices.slice(at + 1, at + 5), mesh.vertices.slice(at + 5, at + 9)];
        mesh.vertices.splice(at + 1, 8, ...tuples[1], ...tuples[0]);
      }),
    }),
    holds: (report, broken) => {
      const mesh = (JSON.parse(broken.skeletonText) as any).skins[0].attachments.iris.iris_wide;
      const at = firstBlendedRun(mesh.vertices);
      const vertex = weightRuns(mesh.vertices).indexOf(at);
      const [b0, b1] = [mesh.vertices[at + 1], mesh.vertices[at + 5]];
      const lines = report.failures.filter((f) => f.assertion === 'A52_WEIGHTED_VERTICES_SHARE_ONE_BONE_ORDER');
      const named = lines.length === 1 && lines[0].detail.startsWith('mesh "default/iris/iris_wide": ') && lines[0].detail.includes(`vertex ${vertex} lists bone ${b0} before ${b1} (its bones: ${b0}, ${b1})`);
      return { held: named, read: `${lines.length} A52 line(s); the swapped vertex is ${vertex}, bones ${b0}, ${b1}${named ? ', named in the line' : `: ${lines.map((l) => l.detail).join(' | ')}`}` };
    },
  },
  {
    name: 'M17d_one_vertex_lists_one_bone_twice',
    origin: 'issue #1407 — measured: the editor refuses a vertex that binds one bone twice, as it refuses two vertices in opposite orders; spine-core sums the two',
    expect: 'A52_WEIGHTED_VERTICES_SHARE_ONE_BONE_ORDER',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        const at = firstBlendedRun(mesh.vertices);
        mesh.vertices[at + 5] = mesh.vertices[at + 1];
      }),
    }),
  },
  {
    name: 'M17e_every_vertex_in_one_descending_order_is_accepted',
    origin:
      'issue #1407 — measured: the editor imports a rig whose every vertex lists its bones in DESCENDING order, and four of the twelve ' +
      'editor exports in the example corpus list bones out of ascending order, one order per attachment; "ascending" would refuse Esoteric\'s own files',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        for (const at of weightRuns(mesh.vertices)) {
          const n = mesh.vertices[at];
          const tuples: number[][] = [];
          for (let k = 0; k < n; k++) tuples.push(mesh.vertices.slice(at + 1 + k * 4, at + 5 + k * 4));
          tuples.sort((p, q) => q[0] - p[0]);
          mesh.vertices.splice(at + 1, n * 4, ...tuples.flat());
        }
      }),
    }),
    holds: (report, broken) => {
      const mesh = (JSON.parse(broken.skeletonText) as any).skins[0].attachments.iris.iris_wide;
      const descending = weightRuns(mesh.vertices).filter((at) => mesh.vertices[at] > 1 && mesh.vertices[at + 1] > mesh.vertices[at + 5]).length;
      const ran = report.passed.includes('A52_WEIGHTED_VERTICES_SHARE_ONE_BONE_ORDER');
      return { held: descending > 0 && ran, read: `${descending} multi-bone vertex(es) listed in descending order; A52 ${ran ? 'ran and passed' : 'did not pass'}` };
    },
  },
  {
    name: 'M18_uv_outside_the_region',
    origin: 'uvs decide worldVerticesLength, not their own sanity',
    expect: 'A22_MESH_UVS_IN_UNIT_RANGE',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skins[0].attachments.iris.iris_wide.uvs[0] = 1.4;
      }),
    }),
    // The same UV, in the document's record (issue #1025, cut 4c-1).
    twin: {
      forge: (doc) => {
        (docSkin(doc, 'default').attachments.iris.iris_wide.uvs as number[])[0] = 1.4;
      },
    },
  },
  {
    name: 'M19_idle_keys_the_mesh_control_bone',
    origin: 'a mesh keyed in idle dirties its canvas forever',
    expect: 'A15_IDLE_NO_MESH_BONE_KEYS',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        // The pre-mesh check looked at the slot's own bone only, so this exact
        // break used to pass: the control bone is a different bone.
        (j as any).animations.idle.bones = {
          iris_aperture: { scale: [{ time: 0, x: 1, y: 1 }] },
        };
      }),
    }),
    // The same keys, in the document's spelling (issue #1025, cut 4c-1).
    twin: idleBonesTwin({ iris_aperture: { scale: [{ time: 0, x: 1, y: 1 }] } }),
  },
  {
    // 🔑 The positive control for issue #855: the same kind of break as M19,
    // on a rig that says its idle deforms meshes on purpose. What must hold is
    // not "accepted" alone — it is that A15 SKIPs rather than passes (the rule
    // was switched off, not satisfied) and that the SKIP's three figures are the
    // ones this file computes from the skeleton text by its own walk.
    name: 'M90_a_declared_painting_idle_skips_with_its_cost',
    origin: 'issue #855: 42 refusals on a rig whose idle was meant to deform every mesh, and 42 extra bones to get past them',
    expect: null,
    mutate: keyIrisInIdle,
    rig: (rig) => ({ ...rig, idleDrivesMeshes: IDLE_DRIVES_WHY }),
    holds: (report, broken) => {
      const said = report.skipped.find((s) => s.assertion === 'A15_IDLE_NO_MESH_BONE_KEYS')?.reason ?? '';
      const cost = idleMeshCost(broken.skeletonText, ['iris', 'iris_aperture']);
      const figures =
        `idle keys ${cost.bones.length} bone(s) that drive ${cost.meshes} mesh attachment(s) totalling ${cost.vertices} vertices`;
      const held =
        cost.bones.length === 2 &&
        cost.meshes > 0 &&
        said.includes(`("${IDLE_DRIVES_WHY}")`) &&
        said.includes(figures) &&
        cost.bones.every((name) => said.includes(`"${name}"`)) &&
        !report.passed.includes('A15_IDLE_NO_MESH_BONE_KEYS');
      return {
        held,
        read:
          `this file's own walk reads "${figures}"; A15 ` +
          (said === ''
            ? `did not skip — it is in ${report.passed.includes('A15_IDLE_NO_MESH_BONE_KEYS') ? '`passed`' : 'neither list'}`
            : `skipped: ${said}`),
      };
    },
  },
  {
    // The same break without the declaration: refused per bone as it always was,
    // and the genre named ONCE — on the first line, not after every bone.
    name: 'M91_idle_keys_two_mesh_bones_and_the_case_is_named_once',
    origin: 'issue #855: the first painting rig read as 42 separate mistakes because nothing said they were one case',
    expect: 'A15_IDLE_NO_MESH_BONE_KEYS',
    mutate: keyIrisInIdle,
    holds: (report) => {
      const lines = report.failures.filter((f) => f.assertion === 'A15_IDLE_NO_MESH_BONE_KEYS');
      const hinted = lines.filter((f) => f.detail.includes('invariants.idleDrivesMeshes'));
      const held =
        lines.length === 2 &&
        hinted.length === 1 &&
        lines[0] === hinted[0] &&
        hinted[0].detail.includes('2 bone(s) keyed by idle drive meshes') &&
        hinted[0].detail.includes('FACE.md §3');
      return {
        held,
        read: `${lines.length} A15 line(s) for 2 keyed mesh bones, ${hinted.length} of them naming the declaration` +
          (hinted.length ? `, first: ${hinted[0].detail}` : ''),
      };
    },
    // The same keys, in the document's spelling (issue #1025, cut 4c-1).
    twin: idleBonesTwin(IRIS_IDLE_BONES),
  },
  {
    // A declaration nothing exercises is refused, not skipped: the pristine
    // overlay's idle keys only a slot's rgba, so no bone at all.
    name: 'M92_a_declaration_on_an_idle_that_keys_no_bone',
    origin: 'an opt-out that switches off nothing reads exactly like one that worked — the "applied" antipattern',
    expect: 'A15_IDLE_NO_MESH_BONE_KEYS',
    mutate: (a) => a,
    rig: (rig) => ({ ...rig, idleDrivesMeshes: IDLE_DRIVES_WHY }),
    holds: (report) => {
      const said = report.failures.find((f) => f.assertion === 'A15_IDLE_NO_MESH_BONE_KEYS')?.detail ?? '';
      return {
        held: said.includes('carries no bone timeline') && said.includes('switches off nothing'),
        read: said || 'A15 did not fail',
      };
    },
  },
  {
    // The sharper half of the stale case: idle keys a bone, just not one that
    // drives a mesh — `root` is no slot's bone and no weight names it.
    name: 'M93_a_declaration_on_an_idle_that_keys_only_bones_that_drive_no_mesh',
    origin: 'a declaration copied onto a rig that has since moved its keys off every mesh bone',
    expect: 'A15_IDLE_NO_MESH_BONE_KEYS',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).animations.idle.bones = { root: { rotate: [{ time: 0, value: 0 }, { time: 1, value: 2 }] } };
      }),
    }),
    rig: (rig) => ({ ...rig, idleDrivesMeshes: IDLE_DRIVES_WHY }),
    holds: (report) => {
      const said = report.failures.find((f) => f.assertion === 'A15_IDLE_NO_MESH_BONE_KEYS')?.detail ?? '';
      return {
        held: said.includes('"idle" keys no bone that drives a mesh') && said.includes('switches off nothing'),
        read: said || 'A15 did not fail',
      };
    },
    // The same keys, in the document's spelling (issue #1025, cut 4c-1).
    twin: idleBonesTwin({ root: { rotate: [{ time: 0, value: 0 }, { time: 1, value: 2 }] } }),
  },
  {
    name: 'M20_mesh_falls_back_to_unweighted',
    origin: 'the encoding is chosen by a length comparison alone',
    expect: 'A20_MESH_WEIGHTS_COHERENT',
    twin: {
      forge: (doc) => {
        const mesh = docRecord(doc, 'iris', 'iris_wide');
        mesh.vertices = { weighted: false, xy: new Array((mesh.uvs as number[]).length).fill(0) };
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        // Exactly uvs.length numbers => the loader reads them as raw positions
        // and the bone weights are gone. No error, and the mesh stops moving.
        mesh.vertices = new Array(mesh.uvs.length).fill(0);
      }),
    }),
  },
  {
    name: 'M21_physics_drives_no_component',
    origin: 'the five component fields all default to 0',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const c = docConstraint(doc, 'physics');
        delete c.x;
        delete c.y;
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        delete c.x;
        delete c.y;
      }),
    }),
  },
  {
    name: 'M22_physics_damping_never_settles',
    // It stood ON the top end until issue #794 closed the bound, and moved past it;
    // #1422 opened the bound at 1 again, and `M104` stands on that end now.
    origin: 'damping above 1 multiplies every velocity up on every step, so it never settles and a mesh canvas stays alive forever',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: { forge: (doc) => void (docConstraint(doc, 'physics').damping = 1.5) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.find((x: any) => x.type === 'physics').damping = 1.5;
      }),
    }),
  },
  {
    name: 'M23_physics_zero_mass',
    origin: 'mass is stored as 1/mass, so 0 becomes Infinity',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: { forge: (doc) => void (docConstraint(doc, 'physics').mass = 0) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.find((x: any) => x.type === 'physics').mass = 0;
      }),
    }),
  },
  {
    name: 'M15_premultiplied_alpha_flag',
    origin: 'the renderer does not un-premultiply, so every part gains a black rim',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a) => ({ ...a, atlasText: a.atlasText.replace('pma: false', 'pma: true') }),
    // Since issue #1026 `pma` is in the document's `pages`, so this pair is no longer the model's own and is an after-emit
    // break: its twin rewrites the document's pages from the edited atlas, which then states `pma: true` itself.
    twin: ATLAS_EDIT_TWIN,
  },

  // ─── the timeline groups the walker used to skip ─────────────────────────
  //
  // ⚠️ Seven of the eleven 4.3 timeline groups were never visited by
  // `walkTimelines`, so A05 could not see a curve array in any of them. That is
  // the format's nastiest silent failure (a short bezier multiplies `undefined`
  // into the cubic and yields NaN with no error) going completely unguarded on
  // every group rigc does not itself emit yet — which is every group the
  // benchmark ladder needs. These seven mutants are the proof that the walker
  // now reaches them, one per group, and they are deliberately written against
  // constraints and events the fixture does not have: a rig cannot be broken in
  // a group it has no data in, so each mutant forges the minimum real structure
  // (a constraint the parser will accept) and then breaks its timeline.
  //
  // Each key stays inside the animation's declared duration, so A09 does not
  // fire alongside and the mutant proves exactly one thing.
  {
    name: 'M37_ik_timeline_short_curve',
    origin: 'SPEC_COVERAGE part 1-8 — an ik timeline is 2 channels (mix, softness), so its bezier is 8 numbers',
    expect: 'A05_CURVE_ARRAY_LENGTH',
    // The constraint and its short curve, in the document (issue #1025, cut 4c-5a: A10 fires on it too).
    twin: { forge: (doc) => {
      (doc.constraints as Array<Record<string, unknown>>).push({ kind: 'ik', name: 'probe_ik', declaredIn: 'rig', bones: ['panel'], target: 'root' });
      docAnimationConstraints(doc, 'shut_once').ik = [{ name: 'probe_ik', keys: [{ time: 0, mix: 1, curve: [0, 1, 0.1] }, { time: 0.1, mix: 0 }] }];
    } },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.push({ type: 'ik', name: 'probe_ik', bones: ['panel'], target: 'root' });
        (j as any).animations.shut_once.ik = {
          probe_ik: [{ time: 0, mix: 1, curve: [0, 1, 0.1] }, { time: 0.1, mix: 0 }],
        };
      }),
    }),
  },
  {
    name: 'M38_transform_timeline_short_curve_is_a_nan_curve',
    origin:
      'SPEC_COVERAGE part 1-8 — 6 channels, 24 numbers. ⭐ A10 does NOT catch this one: the NaN never reaches a bone world transform, so A05 is the only guard the format has here',
    expect: 'A05_CURVE_ARRAY_LENGTH',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.push({
          type: 'transform',
          name: 'probe_tf',
          bones: ['panel'],
          source: 'root',
          properties: { rotate: { to: { rotate: {} } } },
        });
        (j as any).animations.shut_once.transform = {
          probe_tf: [{ time: 0, mixRotate: 1, curve: [0, 1, 0.1, 1] }, { time: 0.1, mixRotate: 0 }],
        };
      }),
    }),
  },
  {
    name: 'M39_path_timeline_short_curve',
    origin: 'SPEC_COVERAGE part 1-8 — path position is 1 channel, 4 numbers',
    expect: 'A05_CURVE_ARRAY_LENGTH',
    // The twin is A36's half of the break — the constraint on a slot no skin gives a
    // path — with a well-formed position key: the short curve is A05's, which has
    // not moved, and the reader refuses it by the timeline's index, not a name.
    twin: {
      forge: (doc) => {
        (doc.constraints as DocRecord[]).push({ kind: 'path', name: 'probe_path', declaredIn: 'rig', bones: ['panel'], slot: 'stage' });
        docAnimationConstraints(doc, 'shut_once').path.push({ name: 'probe_path', timelines: [{ name: 'position', keys: [{ time: 0, value: 0 }, { time: 0.1, value: 1 }] }] });
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.push({ type: 'path', name: 'probe_path', bones: ['panel'], slot: 'stage' });
        (j as any).animations.shut_once.path = {
          probe_path: { position: [{ time: 0, value: 0, curve: [0, 1] }, { time: 0.1, value: 1 }] },
        };
      }),
    }),
  },
  {
    name: 'M40_slider_timeline_short_curve',
    origin: 'SPEC_COVERAGE part 1-8 — the slider constraint is 4.3-only; its time timeline is 1 channel',
    expect: 'A05_CURVE_ARRAY_LENGTH',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.push({ type: 'slider', name: 'probe_slider', animation: 'idle' });
        (j as any).animations.shut_once.slider = {
          probe_slider: { time: [{ time: 0, value: 0, curve: [0, 1] }, { time: 0.1, value: 1 }] },
        };
      }),
    }),
  },
  {
    name: 'M41_draw_order_key_carries_a_curve',
    origin:
      'a drawOrder timeline takes no curve and the parser ignores a stray one. ⚠️ The obvious break — an offset naming a slot that does not exist — is NOT this mutant: the parser throws "Draw order slot not found" on that, so it was never the blind spot',
    expect: 'A05_CURVE_ARRAY_LENGTH',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).animations.shut_once.drawOrder = [
          { time: 0, offsets: [{ slot: 'lens_l', offset: 1 }], curve: 'stepped' },
        ];
      }),
    }),
  },
  {
    name: 'M42_draw_order_folder_key_carries_a_curve',
    origin: 'SPEC_COVERAGE part 1-8 — drawOrderFolder is 4.3-only and nests its keys one level deeper than drawOrder',
    expect: 'A05_CURVE_ARRAY_LENGTH',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).animations.shut_once.drawOrderFolder = [
          { slots: ['lens_l', 'lens_r'], keys: [{ time: 0, curve: 'stepped' }] },
        ];
      }),
    }),
  },
  // ─── a physics TIMELINE key the runtime cannot use (issue #610) ──────────
  //
  // A23's second arm. `iris_settle` drives `iris_aperture`, which is the mesh
  // control bone, so this is the shape the assertion was written for: the
  // constraint's setup pose is correct and an animation keys it into a state the
  // integrator cannot use. The pair is two-sided on purpose — widening A23 to
  // read timeline keys moves the risk from "it never fires" to "it fires on
  // correct data", and the editor's own corpus keys the accepted value.
  {
    name: 'M47_physics_timeline_keys_zero_mass',
    origin:
      'the pose holds 1/mass, so a keyed 0 is an infinite massInverse and every velocity goes NaN. Before this ' +
      'arm the only thing that said anything was A10, from the BONE, naming no animation, constraint or key (issue #610)',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const name = docConstraint(doc, 'physics').name;
        docAnimationConstraints(doc, 'shut_once').physics = [{ name, timelines: [{ name: 'mass', keys: [{ time: 0, value: 0 }] }] }];
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = { [name]: { mass: [{ time: 0, value: 0 }] } };
      }),
    }),
  },
  {
    name: 'M48_physics_timeline_mutes_the_constraint_and_is_accepted',
    origin:
      'the runtime opens `update` with `if (mix === 0) return;` and the editor\'s `sack-pro` export keys mix to 0 on ' +
      '24 of its 36 mix keys — carrying the setup pose\'s `mix > 0` onto keys would refuse correct data 24 times (issue #610)',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = { [name]: { mix: [{ time: 0, value: 0 }] } };
      }),
    }),
  },
  // ─── the step itself has to settle (issue #1416, part B) ──────────────────
  //
  // Every value below is inside its own `PHYSICS_POSE_RULES` row, which is why
  // each of these built green before: the fault is the joint condition
  // `strength·massInverse·step² < 2·(1 + damping^(60·step))`. [measured] on the
  // issue's grid, a rig past it runs past 10⁶ units under a unit gust — most of
  // them with no gust at all — identically on spine-core.
  {
    name: 'M100_physics_at_5_fps_runs_away_on_the_runtimes_own_defaults',
    origin:
      'strength 100, mass 1 and damping 0.85 are the parser\'s defaults and each is inside its own bound; at fps 5 the ' +
      'step is 0.2 s and k is 4 against a bound of 2.28, so one push grows without bound — and A23 and A10 passed it (#1416)',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const c = docConstraint(doc, 'physics');
        Object.assign(c, { fps: 5, strength: PHYSICS_DEFAULTS.strength, mass: PHYSICS_DEFAULTS.mass, damping: PHYSICS_DEFAULTS.damping });
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        c.fps = 5;
        delete c.strength;
        delete c.mass;
        delete c.damping;
      }),
    }),
    holds: (report, broken) => oneStabilityLine(report, broken, (name) => `physics "${name}" has strength `),
  },
  {
    name: 'M101_physics_light_mass_and_stiff_spring_run_away_at_60_fps',
    origin:
      'the light-mass route needs no low fps: mass 0.01 is massInverse 100, and strength 400 makes k 11.1 against 3.70 ' +
      'at 60 fps — 4.9e231 units in 6 s under a gust of [0, 1], every gate green (#1416)',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: { forge: (doc) => void Object.assign(docConstraint(doc, 'physics'), { mass: 0.01, strength: 400 }) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        Object.assign((j as any).constraints.find((x: any) => x.type === 'physics'), { mass: 0.01, strength: 400 });
      }),
    }),
    holds: (report, broken) => oneStabilityLine(report, broken, (name) => `physics "${name}" has strength `),
  },
  {
    name: 'M102_physics_strength_just_past_the_stability_bound',
    origin:
      'the near miss from above: the fixture\'s own fps, mass and damping, and the strength that puts k on the bound ' +
      'nudged up by one part in 10⁹ — a margin tuned into the clause would let this through',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const c = docConstraint(doc, 'physics');
        c.strength = strengthOnTheStabilityBound(c) * (1 + 1e-9);
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        c.strength = strengthOnTheStabilityBound(c) * (1 + 1e-9);
      }),
    }),
    holds: (report, broken) => oneStabilityLine(report, broken, (name) => `physics "${name}" has strength `),
  },
  {
    name: 'M102b_physics_strength_just_inside_the_stability_bound_is_accepted',
    origin:
      'the near miss from below, the same edge nudged down by one part in 10⁹: a stable step, if barely, and a clause ' +
      'that refused it would be refusing a number that settles',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        c.strength = strengthOnTheStabilityBound(c) * (1 - 1e-9);
      }),
    }),
  },
  {
    // ⚠️ It stood at damping 1 and k exactly 4 until issue #1422, when the damping
    // row stopped admitting 1 and that rig became the row's to refuse rather than
    // this clause's. d = 0 is the other end the row admits, and puts the edge at
    // k = 2, where the step map is [[−1, 1], [0, 0]].
    name: 'M102c_physics_exactly_on_the_bound_at_damping_0_is_refused',
    origin:
      'the bound is strict: at damping 0 and k exactly 2 the step map has trace −1 and determinant 0, so its eigenvalues ' +
      'are −1 and 0 and the offset flips sign every step without settling. fps 4 makes the step 0.25 and every product ' +
      'exact, so k is 2 to the bit',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const c = docConstraint(doc, 'physics');
        Object.assign(c, { fps: 4, damping: 0, mass: 1 });
        c.strength = strengthOnTheStabilityBound(c);
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        Object.assign(c, { fps: 4, damping: 0, mass: 1 });
        c.strength = strengthOnTheStabilityBound(c);
      }),
    }),
    holds: (report, broken) => {
      const said = oneStabilityLine(report, broken, (name) => `physics "${name}" has strength `);
      const c = (JSON.parse(broken.skeletonText) as { constraints: Array<Record<string, unknown>> }).constraints.find((x) => x.type === 'physics');
      const at =
        c === undefined
          ? undefined
          : physicsStepStability(physicsValue(c, 'strength'), 1 / physicsValue(c, 'mass'), physicsValue(c, 'damping'), 1 / physicsValue(c, 'fps'));
      const onIt = at !== undefined && at.k === at.bound;
      return { held: said.held && onIt, read: `${said.read}; k ${onIt ? 'equals' : 'does NOT equal'} the bound` };
    },
  },
  {
    name: 'M103_physics_strength_key_past_the_stability_bound',
    origin:
      'the setup pose settles and an animation keys strength past the bound: each key is inside the strength row ' +
      '(>= 0), so only the joint reading of the key against the setup mass, damping and fps can name it (#1416)',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const c = docConstraint(doc, 'physics');
        docAnimationConstraints(doc, 'shut_once').physics = [
          { name: c.name, timelines: [{ name: 'strength', keys: [{ time: 0.25, value: strengthOnTheStabilityBound(c) * (1 + 1e-6) }] }] },
        ];
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        (j as any).animations.shut_once.physics = { [c.name]: { strength: [{ time: 0.25, value: strengthOnTheStabilityBound(c) * (1 + 1e-6) }] } };
      }),
    }),
    holds: (report, broken) => {
      const c = (JSON.parse(broken.skeletonText) as { constraints: Array<Record<string, unknown>> }).constraints.find((x) => x.type === 'physics');
      if (c === undefined) return { held: false, read: 'the broken skeleton declares no physics constraint' };
      return oneStabilityLine(report, broken, (name) => `animation "shut_once" can pose physics "${name}" at strength `, {
        strength: strengthOnTheStabilityBound(c) * (1 + 1e-6),
        time: '0.250000',
      });
    },
  },
  {
    name: 'M103b_physics_strength_key_just_inside_the_stability_bound_is_accepted',
    origin:
      'the keyed near miss from below — one part in 10⁶, wider than the edge mutants\' because a key is stored as a ' +
      'float32 — so the keyed arm is shown to read the bound and not "any key above setup"',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        (j as any).animations.shut_once.physics = { [c.name]: { strength: [{ time: 0.25, value: strengthOnTheStabilityBound(c) * (1 - 1e-6) }] } };
      }),
    }),
  },
  // ─── damping 1, and strength held at 0 for a whole animation (issue #1422) ───
  //
  // Both were accepted before: 1 sat inside the damping row from #794, and a
  // strength key of 0 is accepted from #727 because a later key pulls the offset
  // back. [measured on the issue] two identical damping-1 links on one chain grow
  // linearly without limit, and an animation that keys strength 0 and nothing
  // else grows the offset linearly for as long as it plays.
  {
    name: 'M104_physics_damping_1_at_rest_is_refused',
    origin:
      'at 1 the decay damping^(60·step) is 1 at every rate, so the step\'s eigenvalues lie on the unit circle and nothing ' +
      'a push puts in ever dies out — inside the row from #794 until #1422',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: { forge: (doc) => void (docConstraint(doc, 'physics').damping = 1) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.find((x: any) => x.type === 'physics').damping = 1;
      }),
    }),
    holds: (report) => a23LinesSay(report, ['physics "iris_settle" has damping 1; must be inside [0, 1)'], [dampingAt1Says()]),
  },
  {
    name: 'M104b_physics_damping_key_of_1_is_refused',
    origin: 'the same value keyed: a span at damping 1 never decays either, and the key arm reads the same row',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const name = docConstraint(doc, 'physics').name;
        docAnimationConstraints(doc, 'shut_once').physics = [{ name, timelines: [{ name: 'damping', keys: [{ time: 0, value: 1 }] }] }];
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = { [name]: { damping: [{ time: 0, value: 1 }] } };
      }),
    }),
    holds: (report) =>
      a23LinesSay(report, ['animation "shut_once" physics "iris_settle" damping key at t=0.000000s is 1; must be inside [0, 1)'], [dampingAt1Says()]),
  },
  {
    name: 'M104c_physics_coupled_pair_at_damping_1_is_refused_once_per_link',
    origin:
      'the measured victim of #1422: two links on one chain, both at damping 1 and stepping alike, the parent\'s ' +
      'undamped swing driving the child at its own frequency — the offset grew 6.03e3 at 60 s to 6.09e4 at 600 s. ' +
      'Each link states the value, so each is named once, by its own name',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const child = docConstraint(doc, 'physics');
        child.damping = 1;
        (doc.constraints as DocRecord[]).unshift({ ...child, name: 'iris_swing', bone: 'iris', damping: 1 });
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const child = (j as any).constraints.find((x: any) => x.type === 'physics');
        child.damping = 1;
        (j as any).constraints.unshift({ ...child, name: 'iris_swing', bone: 'iris', damping: 1 });
      }),
    }),
    holds: (report) =>
      a23LinesSay(
        report,
        ['physics "iris_swing" has damping 1; must be inside [0, 1)', 'physics "iris_settle" has damping 1; must be inside [0, 1)'],
        [dampingAt1Says()],
      ),
  },
  {
    name: 'M104d_physics_damping_just_below_1_is_accepted',
    origin:
      'the near miss under the new end: 0.999999 decays, if slowly — its eigenvalues are inside the circle — and a ' +
      'clause that refused it would be refusing a number that settles',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.find((x: any) => x.type === 'physics').damping = 0.999999;
      }),
    }),
  },
  {
    name: 'M104e_physics_damping_below_1_whose_decay_rounds_to_1_is_refused',
    origin:
      'the row reads the value and the step reads the decay: the largest double below 1 passes the row, and at a high ' +
      'enough rate the runtime\'s own damping ** (60 * step) is exactly 1 — the fault 1 is refused for, reached by rounding',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: { forge: (doc) => void Object.assign(docConstraint(doc, 'physics'), { damping: DAMPING_JUST_BELOW_1, fps: FPS_WHERE_THE_DECAY_ROUNDS_TO_1 }) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        Object.assign((j as any).constraints.find((x: any) => x.type === 'physics'), { damping: DAMPING_JUST_BELOW_1, fps: FPS_WHERE_THE_DECAY_ROUNDS_TO_1 });
      }),
    }),
    holds: (report) =>
      a23LinesSay(
        report,
        [`physics "iris_settle" has damping ${DAMPING_JUST_BELOW_1} at fps ${FPS_WHERE_THE_DECAY_ROUNDS_TO_1} — damping^(60·step) = 1 as the runtime forms it`],
        ['reached here by rounding'],
      ),
  },
  {
    name: 'M104f_physics_the_same_damping_one_fps_lower_is_accepted',
    origin: 'the rounding mutant\'s control: the same damping one rate lower, where the decay is still below 1',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        Object.assign((j as any).constraints.find((x: any) => x.type === 'physics'), { damping: DAMPING_JUST_BELOW_1, fps: FPS_WHERE_THE_DECAY_ROUNDS_TO_1 - 1 });
      }),
    }),
  },
  {
    name: 'M105_physics_strength_held_at_0_for_the_whole_animation',
    origin:
      'every key 0 from t=0 and nothing after to pull the offset back: [measured on #1422] the offset grew exactly ' +
      'linearly for the 600 s walk, and A10\'s walk of the animation\'s own length saw a finite number',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const name = docConstraint(doc, 'physics').name;
        docAnimationConstraints(doc, 'shut_once').physics = [
          { name, timelines: [{ name: 'strength', keys: [{ time: 0, value: 0 }, { time: 0.4, value: 0 }] }] },
        ];
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = { [name]: { strength: [{ time: 0, value: 0 }, { time: 0.4, value: 0 }] } };
      }),
    }),
    holds: (report) =>
      a23LinesSay(report, ['animation "shut_once" poses physics "iris_settle" strength 0 at every time it plays'], ['nothing pulls it back', 'this animation has none']),
  },
  {
    name: 'M105b_physics_strength_key_of_0_with_a_later_key_above_0_is_accepted',
    origin: '#727\'s release, kept: a span at 0 and a later key that pulls the offset back',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = { [name]: { strength: [{ time: 0, value: 0 }, { time: 0.3, value: 100 }] } };
      }),
    }),
  },
  {
    name: 'M105c_physics_strength_keys_of_0_after_t_0_are_accepted',
    origin: 'before its first key a timeline poses the setup strength, which pulls the offset back on every play',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = { [name]: { strength: [{ time: 0.1, value: 0 }, { time: 0.4, value: 0 }] } };
      }),
    }),
  },
  {
    name: 'M105d_physics_strength_keys_of_0_joined_by_a_lifting_curve_are_accepted',
    origin: 'two keys of 0 whose Bézier rises above 0 between them pose a strength above 0 there, so the clause reads samples, not keys',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = {
          [name]: { strength: [{ time: 0, value: 0, curve: [0.1, 50, 0.3, 50] }, { time: 0.4, value: 0 }] },
        };
      }),
    }),
  },
  {
    name: 'M43_event_key_carries_a_curve',
    origin: 'SPEC_COVERAGE part 1-8 — an event timeline is a list of firings, and a curve on one is meaningless data the parser drops',
    expect: 'A05_CURVE_ARRAY_LENGTH',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).events = { probe_event: {} };
        (j as any).animations.shut_once.events = [{ time: 0, name: 'probe_event', curve: 'stepped' }];
      }),
    }),
  },
  {
    // M14's edit under the OTHER profile, and it is a statement about the SPLIT
    // rather than about the assertion — M36a/M36b's precedent. Until issue #694
    // "a region inside the page it names" was a clause of the renderer's policy,
    // so this exact break was green under the profile the CLI defaults to: the
    // two production atlases that found it declare a 2048x256 page and place
    // regions at x = 2274 and at y = 252, and `rigc validate` called them valid
    // Spine. Both edges, because the clause compares two sums and one of them
    // held while the other did not on the corpus that reported it.
    name: 'M56_two_regions_outside_the_pages_they_name',
    origin:
      'a rectangle outside its page loads clean and samples whatever the wrap mode returns — and under `spine`, ' +
      'the default, no assertion asked (issue #694)',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    profile: 'spine',
    mutate: (a) => {
      // The unpacked convention: one region per page, covering it exactly. So
      // shifting a region by one texel in either direction puts that edge past
      // the page, and the sizes are read off the text rather than written down.
      let moved = 0;
      return {
        ...a,
        atlasText: a.atlasText.replace(/^bounds: \d+, \d+, (\d+), (\d+)$/gm, (line, w, h) => {
          moved++;
          if (moved === 1) return `bounds: 1, 0, ${w}, ${h}`;
          if (moved === 2) return `bounds: 0, 1, ${w}, ${h}`;
          return line;
        }),
      };
    },
    // The atlas edit, as the document's `pages` spell it (issue #1025, cut 4c-1).
    twin: ATLAS_EDIT_TWIN,
  },
  {
    // 🔗 The one shape the parser reads in silence (issue #710): a link declaring
    // the geometry it borrows. `readAttachment` returns from the `source` branch
    // at `:586`, before `map.uvs` is touched, so every array below is dead and
    // `setSourceMesh` fills the attachment with the source's instead.
    //
    // The edit copies the SOURCE's own arrays rather than inventing smaller ones,
    // which is the harder half: the file is then internally consistent — the
    // numbers it states are the numbers it draws — and it is still a file whose
    // geometry keys no runtime reads. A rule that compared the two shapes instead
    // of reading the keys would be green here.
    name: 'M63_a_linked_mesh_declaring_the_geometry_it_borrows',
    origin: 'the parser returns before `readVertices`, so the arrays load as the source\'s and nothing says so',
    expect: 'A44_LINKED_MESH_STATES_NO_GEOMETRY_OF_ITS_OWN',
    twin: LINK_GEOMETRY_IS_ENCODING,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        // The first mesh the file declares, found structurally: an entry with a
        // `uvs` array is a mesh whatever its slot happens to be called.
        for (const skin of (j as any).skins as any[]) {
          for (const entries of Object.values(skin.attachments as Record<string, any>)) {
            for (const [placeholder, entry] of Object.entries(entries as Record<string, any>)) {
              if (!Array.isArray((entry as any).uvs)) continue;
              (entries as any).borrowed = {
                ...(entry as any),
                type: 'linkedmesh',
                source: placeholder,
                path: (entry as any).path ?? placeholder,
              };
              return;
            }
          }
        }
        throw new Error('the fixture declares no mesh for a link to borrow');
      }),
    }),
  },
  // ─── a constraint muted at rest, with and without the key that ──────────
  // ─── switches it on (issue #743) ────────────────────────────────────────
  //
  // The pair is two-sided for the reason M47/M48 are: this arm of A23 was
  // WIDENED, so the risk moved from "it never fires" to "it fires on correct
  // data", and a suite made only of breaks cannot see the second end. The
  // fixture keys no `mix` at all, which is what makes the first of these a
  // break rather than a design.
  {
    name: 'M64_physics_rests_muted_and_no_animation_switches_it_on',
    origin: 'the runtime returns at `mix` 0 (`PhysicsConstraint.js:109-111`), so the constraint parses, loads, and is never once applied',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: { forge: (doc) => void (docConstraint(doc, 'physics').mix = 0) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.find((x: any) => x.type === 'physics').mix = 0;
      }),
    }),
  },
  {
    name: 'M65_physics_rests_muted_and_an_animation_keys_its_mix_up',
    origin:
      'a rig whose physics is off at rest and switched on by the animation that needs it — [measured] its bone poses ' +
      'identically to one that rests live, and A23 refused it for resting at the same number (issue #743)',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const constraint = (j as any).constraints.find((x: any) => x.type === 'physics');
        constraint.mix = 0;
        // 1 is full mix rather than a measurement — the state the constraint
        // would have rested in had it not been muted.
        (j as any).animations.shut_once.physics = { [constraint.name]: { mix: [{ time: 0, value: 1 }] } };
      }),
    }),
  },
  {
    // The case the card behind issue #715 proposed to exempt, and the mutant is
    // here because the answer is that it is not exempt. Doubling both edges of
    // the first page's `size:` line makes the declared page a UNIFORM 2x of the
    // file under it — the shape a production pack ships when its pages were
    // halved after packing — and the factor comes off the line rather than out
    // of this table. A runtime draws such a page (`pageGridReading` in
    // `src/atlas.ts` has the routines and the figures); every reader that
    // addresses it in texels does not.
    name: 'M66_page_declares_a_uniform_double_of_its_own_file',
    origin: 'the picture still draws, and every reader that cuts the page by texel coordinates cuts the wrong rectangle',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a) => ({ ...a, atlasText: doubleFirstAtlasPageSize(a.atlasText) }),
    // The atlas edit, as the document's `pages` spell it (issue #1025, cut 4c-1).
    twin: ATLAS_EDIT_TWIN,
  },
  {
    // The converter defect behind issue #730, on the probe's own fade: a slot
    // keying `rgba` AND an `alpha`, which is what writing a separable `rgb` back
    // as `rgba` beside the `alpha` it kept produces. The alpha keys copy the
    // fade's own alpha channel at the fade's own times, so the POSE at every key
    // is unchanged — the only thing wrong is that one channel has two
    // timelines, and the one the file states first is read by nothing. The
    // slot is found structurally (the first one keying an `rgba`) rather than
    // named, and the values come off its hex.
    name: 'M67_a_fade_keyed_as_rgba_beside_an_alpha_that_keys_the_same_channel',
    origin:
      'both timelines apply and the later overwrites the other at every time, setup value included, so the file ' +
      'loads, poses, and carries keys nothing reads (issue #730)',
    expect: 'A45_SEPARABLE_COLOR_TIMELINES_OWN_THEIR_CHANNELS_AND_POSE_AS_WRITTEN',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const animation = Object.values((j as any).animations).find((anim: any) =>
          Object.values(anim.slots ?? {}).some((timelines: any) => Array.isArray(timelines.rgba)),
        ) as any;
        const timelines = Object.values(animation.slots).find((t: any) => Array.isArray(t.rgba)) as any;
        timelines.alpha = timelines.rgba.map((key: any) => ({
          time: key.time ?? 0,
          value: Number.parseInt(String(key.color).slice(6, 8), 16) / 255,
        }));
      }),
    }),
    // The same `alpha` beside the same `rgba`, in the document — after it, as
    // the file states it (issue #1025).
    twin: {
      forge: (doc) => {
        const animation = (doc as any).animations.find((anim: any) => anim.slots.some((slot: any) => slot.timelines.some((t: any) => t.name === 'rgba')));
        const slot = animation.slots.find((x: any) => x.timelines.some((t: any) => t.name === 'rgba'));
        const rgba = slot.timelines.find((t: any) => t.name === 'rgba');
        slot.timelines.push({
          name: 'alpha',
          keys: rgba.keys.map((key: any) => ({ time: key.time, value: Number.parseInt(String(key.color).slice(6, 8), 16) / 255 })),
        });
      },
    },
  },
  // ─── a bone `inherit` key the runtime resolves to no mode (issue #733) ──
  //
  // Every letter capitalised is a spelling the setup check's old
  // case-insensitive rule accepted and `Utils.enumValue` — which folds the
  // first letter and nothing else — does not resolve. The timeline's frame
  // stores NaN, the pose holds no mode, and the world POSITION stays finite,
  // which is why A10's stepping loop never saw it. The spelling is derived off
  // the table rather than typed, and the bone is the first one with a parent.
  {
    name: 'M70_bone_inherit_key_spelled_so_the_runtime_resolves_no_mode',
    origin:
      'the file loads, `InheritTimeline` sets `pose.inherit` to NaN, `updateWorldTransform` matches no mode and the bone ' +
      'keeps the rotation and scale it had — measured on a two-bone chain, bit for bit the setup pose (issue #733)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    twin: boneTimelineFromTheBreak('inherit'),
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const bone = (j as any).bones.find((b: any) => b.parent !== undefined).name;
        const animation = (j as any).animations[Object.keys((j as any).animations)[0]];
        animation.bones = animation.bones ?? {};
        animation.bones[bone] = { ...(animation.bones[bone] ?? {}), inherit: [{ time: 0, inherit: RIG_BONE_INHERIT[3].toUpperCase() }] };
      }),
    }),
  },
  {
    // The probe's numbered series (issue #729): the first `sequence` key that
    // advances, found structurally, with its mode's case changed. The runtime
    // reads `SequenceMode[mode]`, finds nothing, and stores mode bits 0 — so the
    // key holds its first frame, and every other byte of the file is correct.
    name: 'M73_a_sequence_key_whose_mode_is_spelt_in_the_wrong_case',
    origin: 'the key loads without a word and plays as "hold" — the series stops on its first frame (issue #729)',
    expect: 'A46_SEQUENCE_ATTACHMENTS_SHOW_THE_FRAME_THE_FILE_STATES',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        for (const anim of Object.values((j as any).animations ?? {}) as any[]) {
          for (const perSkin of Object.values(anim.attachments ?? {}) as any[]) {
            for (const perSlot of Object.values(perSkin) as any[]) {
              for (const timelines of Object.values(perSlot) as any[]) {
                const key = (timelines.sequence ?? []).find((k: any) => typeof k.mode === 'string' && k.mode !== 'hold');
                if (key === undefined) continue;
                key.mode = key.mode.toUpperCase();
                return;
              }
            }
          }
        }
        throw new Error('the fixture keys no advancing sequence for the mutant to misspell');
      }),
    }),
    // The same key's mode, misspelt in the document (issue #1025, cut 4c-3): its first advancing sequence key.
    twin: {
      forge: (doc) => {
        for (const anim of doc.animations as Array<{ attachments: Array<{ slots: Array<{ attachments: Array<{ sequence?: Array<Record<string, unknown>> }> }> }> }>) {
          for (const skin of anim.attachments) {
            for (const slot of skin.slots) {
              for (const attachment of slot.attachments) {
                const key = (attachment.sequence ?? []).find((k) => typeof k.mode === 'string' && k.mode !== 'hold');
                if (key === undefined) continue;
                key.mode = String(key.mode).toUpperCase();
                return;
              }
            }
          }
        }
        throw new Error('the document keys no advancing sequence for the twin to misspell');
      },
    },
  },
  // ─── the stage box taken off: the shape of a production export (issue #714) ─
  //
  // An edit the gate has to ACCEPT. A skeleton that declares no stage is valid
  // Spine data — the runtime copies the four fields across unconditionally and
  // reads none of them — and it is what 48 of 48 production exports look like.
  // `A14` has nothing to measure on it and SKIPs by name; a rule that refused it
  // would be refusing correct data, and one that passed it would be certifying
  // a full frame nobody declared.
  {
    name: 'M74_the_stage_box_taken_off_is_a_skeleton_the_gate_accepts',
    origin:
      'every production export issue #714 counts carries no `skeleton.x`/`y`/`width`/`height`, and none of the ' +
      'runtime\'s own readers needs them — so a gate that refused the shape would refuse the corpus it exists to read',
    expect: null,
    mutate: (a) => ({ ...a, skeletonText: withoutStageBox(a.skeletonText) }),
  },
  // ─── an ik constraint muted at rest that nothing switches on (issue #765) ──
  //
  // The overlay fixture declares no ik constraint, so one is forged onto it:
  // the first bone hanging off the root reaches for the root, at `mix` 0, and
  // no animation keys it. It loads clean and `IkConstraint.update` returns on
  // its first line every frame.
  {
    name: 'M75_an_ik_constraint_forged_at_mix_0_that_no_animation_keys',
    origin:
      'the constraint parses, sits in the update cache and moves nothing — and before issue #765 no assertion asked the ' +
      'muted-at-rest question of an ik constraint at all',
    expect: 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT',
    twin: {
      forge: (doc) => {
        const bones = doc.bones as Array<{ name: string; parent?: string }>;
        const bone = bones.find((b) => b.parent === bones[0].name);
        if (bone === undefined) throw new Error('the document hangs no bone off its root');
        (doc.constraints as DocRecord[]).push({ kind: 'ik', name: 'forged_reach', declaredIn: 'rig', bones: [bone.name], target: bones[0].name, mix: 0 });
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const bones = (j as any).bones;
        const bone = bones.find((b: any) => b.parent === bones[0].name);
        if (bone === undefined) throw new Error('the fixture hangs no bone off its root for the mutant to constrain');
        (j as any).constraints = [
          ...((j as any).constraints ?? []),
          { type: 'ik', name: 'forged_reach', bones: [bone.name], target: bones[0].name, mix: 0 },
        ];
      }),
    }),
  },
  // ─── an ik whose `bones` the solver cannot apply as drawn (issue #1205) ────
  //
  // Three breaks on one chain of the fixture, `[a, b, c]` (`ikProbeChain`), each
  // live at mix 1 so the mute clause stays silent and the shape clause is the
  // only A47 line: the three bones, which the runtime's update applies none of;
  // the pair `a, c`, whose solve leaves `b` out; and the pair `c, b`, whose
  // first bone is not above the second at all. The model side's reader refuses
  // each forged document by the constraint's name.
  {
    name: 'M99_an_ik_over_three_bones_moves_nothing',
    origin:
      'issue #1205: the runtime\'s ik update has a case for one bone and one for two, so a constraint over three is in the ' +
      'update cache and applies nothing — measured, every bone where the rig with no constraint has it, and green on both profiles',
    expect: 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT',
    ...ikShapeBreak([{ name: 'forged_shape', pick: (chain) => [...chain] }]),
    holds: (report, broken) => {
      const chain = ikProbeChain((JSON.parse(broken.skeletonText) as { bones: Array<{ name: string; parent?: string }> }).bones);
      return oneA47Line(report, `ik constraint "forged_shape" names 3 bones ("${chain.join('", "')}"); the solver applies one or two`, 'moves nothing');
    },
  },
  {
    name: 'M99b_an_ik_pair_with_a_bone_between_solves_another_triangle',
    origin:
      'issue #1205: the two-bone solve places the second bone through the first\'s matrix from its own local offset, so a bone ' +
      'standing between them is left out — measured 18.95–22.25 off the target in every frame, green on both profiles',
    expect: 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT',
    ...ikShapeBreak([{ name: 'forged_shape', pick: ([a, , c]) => [a, c] }]),
    holds: (report, broken) => {
      const [a, b, c] = ikProbeChain((JSON.parse(broken.skeletonText) as { bones: Array<{ name: string; parent?: string }> }).bones);
      return oneA47Line(report, `ik constraint "forged_shape": "${c}" is not a child of "${a}" ("${b}" stands between)`, 'so the two-bone solve is not of the chain drawn');
    },
  },
  {
    name: 'M99c_an_ik_pair_whose_first_bone_is_not_above_the_second_is_named_with_its_parent',
    origin: 'issue #1205: the same solve, over a pair whose first bone is the second\'s descendant rather than its ancestor',
    expect: 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT',
    ...ikShapeBreak([{ name: 'forged_shape', pick: ([, b, c]) => [c, b] }]),
    holds: (report, broken) => {
      const [a, b, c] = ikProbeChain((JSON.parse(broken.skeletonText) as { bones: Array<{ name: string; parent?: string }> }).bones);
      return oneA47Line(report, `ik constraint "forged_shape": "${b}" is not a child of "${c}" ("${c}" is not above it; its parent is "${a}")`, 'so the two-bone solve is not of the chain drawn');
    },
  },
  {
    name: 'M99d_an_ik_over_one_bone_and_one_over_a_parent_and_its_child_are_accepted',
    origin:
      'issue #1205\'s positive control: the two shapes the solver applies as drawn, on the same chain the three breaks above use, ' +
      'live at mix 1 — a shape rule that refused them would refuse every ik in every corpus measured',
    expect: null,
    // The break only: it fails no moved assertion, so a twin would be one nothing runs (`VF03`).
    mutate: ikShapeBreak([
      { name: 'forged_one', pick: ([a]) => [a] },
      { name: 'forged_pair', pick: ([, b, c]) => [b, c] },
    ]).mutate,
    holds: (report) => {
      const passed = report.passed.includes('A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT');
      return { held: passed, read: `A47 ${passed ? 'PASS' : 'did not pass'} over "forged_one" and "forged_pair"` };
    },
  },
  // ─── an overlay region moved onto the base plate's own page (issue #770) ───
  //
  // The base plate is exempt as a REGION, not as a page. Found structurally: the
  // base's page block is the one whose region's bounds are the skeleton's stage,
  // and the first other block's region is moved onto it at the page's origin —
  // over the plate's opaque texels. An exemption widened from "the plate the
  // rig names" to "whatever sits where the plate is" would pass it.
  {
    name: 'M77_an_overlay_region_moved_onto_the_base_plates_page_is_judged_by_its_own_texels',
    origin:
      'issue #770 carries the rig\'s own base plate to A19 by name; a name that exempted its page, or every opaque ' +
      'region, would certify an overlay that paints a solid rectangle over the plate',
    expect: 'A19_OVERLAY_PNGS_HAVE_ALPHA',
    mutate: (a) => {
      // The stage off the atlas (`stageOfAtlas`): since issue #907 the header carries the setup-pose bounding box.
      const stage = stageOfAtlas(a.atlasText);
      const blocks = a.atlasText.trimEnd().split('\n\n');
      const at = blocks.findIndex((block) => block.split('\n').includes(`bounds: 0, 0, ${stage.width}, ${stage.height}`));
      const other = blocks.findIndex((_, i) => i !== at);
      if (at < 0 || other < 0) throw new Error('the fixture atlas has no page holding a stage-sized region beside another page');
      // A page block is four header lines (path, size, filter, pma) and then its regions.
      const moved = blocks[other].split('\n').slice(4).join('\n');
      const rewritten = blocks
        .map((block, i) => (i === at ? `${block}\n${moved}` : block))
        .filter((_, i) => i !== other);
      return { ...a, atlasText: `${rewritten.join('\n\n')}\n` };
    },
    // The atlas edit, as the document's `pages` spell it (issue #1025, cut 4c-1).
    twin: ATLAS_EDIT_TWIN,
  },
  // The two ends of `damping`'s bound were inside it from issue #794 — 1 never
  // decays and 0 zeroes the velocity, both finite at every rate — so the two
  // breaks are the values just past them, and `M22` above stands past the top
  // by a margin rather than on it. #1422 moved 1 back out (`M104` stands on it);
  // these two still hold the values beyond either end.
  {
    name: 'M78_a_setup_damping_just_below_0_the_power_that_is_NaN_at_a_fractional_rate',
    origin:
      'a negative damping is a negative base under `60 * step`, NaN wherever `60 / fps` is not whole and a sign ' +
      'flip at 60 fps that can look like a jiggle settling (#748); widening the bound to take 0 must not take this',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: { forge: (doc) => void (docConstraint(doc, 'physics').damping = -0.0001) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.find((x: any) => x.type === 'physics').damping = -0.0001;
      }),
    }),
  },
  {
    name: 'M79_a_setup_damping_just_above_1_multiplies_every_velocity_up',
    origin:
      'above 1 every velocity grows on every step at every rate; widening the bound to take 1 must not take a ' +
      'number just past it',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: { forge: (doc) => void (docConstraint(doc, 'physics').damping = 1.0001) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.find((x: any) => x.type === 'physics').damping = 1.0001;
      }),
    }),
  },
  // ─── one frame of the series made larger than the attachment (issue #795) ──
  //
  // An edit the gate has to ACCEPT. The fixture's series is found structurally
  // — the first attachment carrying a `sequence` — and its second frame's
  // region has its original size doubled (the `offsets` line the atlas states,
  // or the bounds where it states none), so that frame no longer measures what
  // the attachment does. The runtime scales
  // it into the attachment's one size (`computeUVs`), which is the shape an
  // editor exports for a series that mixes image sizes.
  {
    name: 'M80_a_series_frame_whose_original_size_differs_from_the_attachment_is_a_skeleton_the_gate_accepts',
    origin:
      'issue #795: the compiler refused this shape as "a packed frame\'s rectangle is fixed" while the runtime draws it ' +
      'correctly — so no gate may refuse it either',
    expect: null,
    mutate: (a) => {
      let frame: string | null = null;
      for (const skin of (JSON.parse(a.skeletonText) as any).skins ?? []) {
        for (const entries of Object.values(skin.attachments ?? {}) as any[]) {
          for (const [placeholder, entry] of Object.entries(entries) as Array<[string, any]>) {
            if (frame !== null || entry.sequence === undefined || entry.sequence.count < 2) continue;
            const number = String((entry.sequence.start ?? 1) + 1);
            frame = `${entry.path ?? entry.name ?? placeholder}${'0'.repeat(Math.max(0, (entry.sequence.digits ?? 0) - number.length))}${number}`;
          }
        }
      }
      if (frame === null) throw new Error('the fixture carries no series of two or more frames for the mutant to resize');
      // The region's field lines are the ones after its name that carry a colon;
      // `offsets` is rewritten where the atlas states it and added where it does not.
      const lines = a.atlasText.split('\n');
      const at = lines.indexOf(frame);
      let end = at + 1;
      while (at >= 0 && end < lines.length && /^\s*\w+:/.test(lines[end])) end++;
      const fields = at < 0 ? [] : lines.slice(at + 1, end);
      const numbers = (key: string): number[] | null => {
        const line = fields.find((field) => new RegExp(`^\\s*${key}:`).test(field));
        return line === undefined ? null : line.slice(line.indexOf(':') + 1).split(',').map((v) => Number(v.trim()));
      };
      const bounds = numbers('bounds');
      if (bounds === null) throw new Error(`the fixture atlas carries no bounds line under region "${frame}"`);
      const [offsetX, offsetY, originalWidth, originalHeight] = numbers('offsets') ?? [0, 0, bounds[2], bounds[3]];
      const doubled = `offsets: ${offsetX}, ${offsetY}, ${originalWidth * 2}, ${originalHeight * 2}`;
      const kept = fields.filter((field) => !/^\s*offsets:/.test(field));
      const atlasText = [...lines.slice(0, at + 1), ...kept, doubled, ...lines.slice(end)].join('\n');
      // An accepted edit that edited nothing would pass for one the gate accepted.
      if (atlasText === a.atlasText) throw new Error(`resizing region "${frame}" left the atlas unchanged`);
      return { ...a, atlasText };
    },
  },
  // ─── an attachment filed under another key, its `name` carrying the region (issue #796) ───
  //
  // The pair is one edit with and without the `name`. A region whose key IS its
  // region name is moved to a new key: stating the old key as `name` is how a
  // rebuild writes an export whose attachment answers to a name that is not its
  // key, and `path` then defaults to that name, so the art is found (M82).
  // Dropping the `name` — what `ingest` + `compile` did to such an export before
  // #796 wrote the field — leaves `path` defaulting to the new KEY, which no
  // atlas has (M83). Found structurally: the first region with no `path` whose
  // key no animation mentions, so moving it repoints nothing but its slot.
  {
    name: 'M82_a_region_filed_under_another_key_with_its_name_stating_the_region_is_accepted',
    origin:
      'issue #796: `name` is the runtime\'s `Attachment.name` and what `path` defaults to, so a file stating it is ' +
      'one the gate must take — a gate that refused it would refuse every editor export whose names are not its keys',
    expect: null,
    mutate: (a) => ({ ...a, skeletonText: editJson(a.skeletonText, (j) => rekeyFirstRegion(j, true)) }),
  },
  {
    name: 'M83_the_same_region_with_its_name_dropped_asks_the_atlas_for_the_key',
    origin:
      'the branch point of issue #796: a stated name had no rig-spec field, so the rebuild wrote none, and with no ' +
      '`path` the parser asks the atlas for the placeholder — a region nobody packed',
    expect: 'A08_REGION_NAMES_MATCH_ATTACHMENTS',
    mutate: (a) => ({ ...a, skeletonText: editJson(a.skeletonText, (j) => rekeyFirstRegion(j, false)) }),
    // The same re-filing, in the document — its records and its slots' setup (issue #1025, cut 4c-1).
    twin: { forge: docRekeyFiledRegion },
  },
  // ─── a skeleton with no default skin, and the same with an empty one (issue #801) ───
  //
  // The editor's export of a rig whose art is all in named skins declares no
  // `default` skin (4.3.26, `skins` 3 → 2), and spine-core loads it with
  // `defaultSkin` null. So a file whose default skin is re-filed under a named
  // one is a file the gate must take (M84) — the whole rulebook then runs on a
  // skeleton with no default skin, which is the check that nothing in it reads
  // one positionally. M85 forges the empty `default` the branch point's
  // compiler wrote beside it: the runtime takes that spelling too, so the gate
  // must as well, and what tells the two apart is `diff`, not the gate.
  {
    name: 'M84_the_default_skin_refiled_under_a_named_skin_leaving_none_is_accepted',
    origin:
      'issue #801: the editor exports a multi-skin rig with no default skin, and `SkeletonData.defaultSkin` is then ' +
      'null — a rule that needed one would refuse every such export',
    expect: null,
    mutate: (a) => ({ ...a, skeletonText: editJson(a.skeletonText, (j) => refileDefaultSkinAsNamed(j, false)) }),
  },
  {
    name: 'M85_the_same_skeleton_with_an_empty_default_skin_forged_back_is_accepted',
    origin:
      'the branch point of issue #801 wrote an empty default skin into such a file on its own; the runtime loads ' +
      'both spellings alike, so the gate cannot be what refuses the extra skin',
    expect: null,
    mutate: (a) => ({ ...a, skeletonText: editJson(a.skeletonText, (j) => refileDefaultSkinAsNamed(j, true)) }),
  },
  // ─── a path's `lengths` against what the constraint reads (issue #804) ──────
  //
  // The overlay fixture carries no path, so one is forged onto it: a second
  // attachment under its first slot holding `PATH_TRACK`'s geometry, with `lengths` measured by the
  // transcription over the closed chain — derived, not typed — and then cut
  // back. The parser sizes the array `vertexCount / 3` and fills what the file
  // leaves out with 0, so the two cuts land on either side of the one entry
  // nothing reads.
  {
    name: 'M86_a_path_lengths_one_entry_short_of_what_the_constraint_reads',
    origin:
      'the parser fills a short array with zeros and the constraint then divides a position by a curve of length 0 — ' +
      'NaN in the pose and nothing at load; issue #804 moved the count rigc writes, and the floor under it must not move',
    expect: 'A33_VERTEX_ATTACHMENT_GEOMETRY',
    twin: {
      forge: (doc) => {
        const table = docSkinTable(doc);
        const slot = Object.keys(editorSlotKeyOrder(table))[0];
        const measured = runtimeCurveLengths(pathChainOf(PATH_TRACK.vertices, true)).map((n) => Math.fround(n));
        table[slot].forged_track = { kind: 'path', vertexCount: PATH_TRACK.vertexCount, vertices: { weighted: false, xy: PATH_TRACK.vertices }, lengths: measured.slice(0, measured.length - 2) };
      },
    },
    mutate: (a) => ({ ...a, skeletonText: editJson(a.skeletonText, (j) => forgeMeasuredPath(j, 2)) }),
  },
  {
    name: 'M87_an_open_paths_lengths_without_its_unread_wrap_around_entry_is_a_skeleton_the_gate_accepts',
    origin:
      'every rigc build before issue #804 wrote an open path this way, and the runtime reads nothing past the last ' +
      'curve — so a gate that refused it would refuse correct data the editor\'s count merely extends',
    expect: null,
    mutate: (a) => ({ ...a, skeletonText: editJson(a.skeletonText, (j) => forgeMeasuredPath(j, 1)) }),
  },
  // Issue #803 moved a leading blank line out of what `--atlas-in` emits and
  // renamed what A07 calls it; neither is licence for A07 to stop refusing one.
  // The runtime reads it as nothing, which is exactly why rigc's own text must
  // not carry it silently: these two keep the verdict while the sentences move.
  {
    name: 'M88_an_atlas_that_begins_with_a_blank_line',
    origin:
      'issue #803: a 3.8-era packer opens every atlas with one; rigc writes none, so a file that has one was written by ' +
      'something else — it is refused as a leading blank, not as a doubled one',
    expect: 'A07_ATLAS_TEXT_SHAPE',
    mutate: (a) => ({ ...a, atlasText: `\n${a.atlasText}` }),
  },
  {
    name: 'M89_an_atlas_with_two_blank_lines_between_two_page_blocks',
    origin:
      'issue #803: `--atlas-in` now collapses such a run into the one blank rigc writes, so a file that still has it ' +
      'was written by something else — and the runtime reading it the same is no reason for the gate to stop saying so',
    expect: 'A07_ATLAS_TEXT_SHAPE',
    mutate: (a) => {
      if (!a.atlasText.includes('\n\n')) throw new Error('the fixture atlas has one page block, and two are needed');
      return { ...a, atlasText: a.atlasText.replace('\n\n', '\n\n\n') };
    },
  },
  // ─── a world transform that is not finite at a finite position (issue #882) ─
  //
  // A10 read `worldX` and `worldY` alone, and each row below poses a bone whose
  // position stays finite while a term of its world matrix does not — so every
  // one was gated green on main, and `render` then refused the same file by the
  // bone. Each is planted in the EMITTED skeleton, after compile, because the
  // compiler now refuses a rig-spec number that is not finite by name (#881):
  // through the spec these would be the compiler's catch, and what is under
  // test is the gate on a file rigc did not write. The bone is found
  // structurally — a LEAF, the first bone with a parent that no bone hangs
  // from, because a child offset from a NaN matrix would take its own
  // position to NaN and the old loop would have caught the plant through it.
  {
    name: 'M94_a_leaf_bone_whose_setup_rotation_is_past_the_largest_double',
    origin:
      'rotation 1e309 in the setup pose: cos and sin of Infinity are NaN, so a, b, c and d are NaN while worldX and ' +
      'worldY stay the parent\'s finite numbers — the file loads, the old A10 passed it, render refused it (issue #882)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    twin: SETUP_FROM_THE_BREAK,
    mutate: (a) => ({ ...a, skeletonText: plantOverflow(a.skeletonText, (_j, leaf) => { leaf.rotation = OVERFLOW_TOKEN; }) }),
    holds: (report, broken) => a10Is(report, `the setup pose: bone "${leafOf(broken)}" has a NaN; a world transform is finite`),
  },
  {
    name: 'M95_a_rotate_key_past_the_largest_double_on_a_leaf_bone',
    origin:
      'the same NaN matrix posed by a `rotate` key rather than the setup pose, which is a separate surface: a frame is ' +
      'posed after `state.apply`, so it is the key the frame shows (issue #882)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    twin: boneTimelineFromTheBreak('rotate'),
    mutate: (a) => ({
      ...a,
      skeletonText: plantOverflow(a.skeletonText, (j, leaf) => {
        const animation = (j as any).animations[Object.keys((j as any).animations)[0]];
        animation.bones = animation.bones ?? {};
        animation.bones[leaf.name] = { ...(animation.bones[leaf.name] ?? {}), rotate: [{ time: 0, value: OVERFLOW_TOKEN }] };
      }),
    }),
    holds: (report, broken) => a10Names(report, `animation ${JSON.stringify(firstAnimationOf(broken))} frame 1 of `, `bone "${leafOf(broken)}" has a NaN`),
  },
  {
    // The smallest chain that does it is two bones: one bone's `a` is
    // cos · scaleX, which is finite for any finite scaleX, and a child's is the
    // product of the two. The factor is DERIVED — twice the square root of the
    // largest double, so the product is four times it — rather than a measured
    // literal; measured, 1e154 on both (the card's figure) leaves `a` at 1e308,
    // finite, and that is M96's case, not this one.
    name: 'M95b_a_scale_x_chain_whose_product_overflows_at_the_child',
    origin:
      'a parent and its leaf child each at a finite scaleX whose product passes the largest double: the child\'s a is ' +
      'Infinity and both positions stay finite, so the old A10 passed it (issue #882)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    twin: SETUP_FROM_THE_BREAK,
    mutate: (a) => ({ ...a, skeletonText: plantScaleChain(a.skeletonText, 2 * Math.sqrt(Number.MAX_VALUE)) }),
    holds: (report, broken) =>
      a10Is(report, `the setup pose: bone "${leafOf(broken, true)}" has a Infinity; a world transform is finite`),
  },
  {
    // ⭐ Why A10 reads vertices at all: this bone is finite in all six terms and
    // its region is not. The factor is nine tenths of the square root of the
    // largest double, so the child's a is 0.81 of it — finite — and any corner
    // offset past 1/0.81 ≈ 1.23 px from the bone takes a vertex past it.
    name: 'M96_a_scale_x_chain_finite_at_the_bone_whose_vertices_overflow',
    origin:
      'the chain one step short of M95b: every bone term is finite, every corner of the leaf\'s region is not, and a ' +
      'bone-only read would pass the file the renderer refuses by its vertex (issue #882)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    twin: SETUP_FROM_THE_BREAK,
    mutate: (a) => ({ ...a, skeletonText: plantScaleChain(a.skeletonText, 0.9 * Math.sqrt(Number.MAX_VALUE)) }),
    holds: (report) => a10Names(report, 'the setup pose: slot ', ' vertex ', 'Infinity; a posed vertex is finite'),
  },
  {
    // The positive control for M94–M96: large and finite is not refused.
    name: 'M96b_a_leaf_bone_at_rotation_359_999_and_scale_x_1e100_is_accepted',
    origin: 'every number here is finite and so is every posed term and vertex — A10 must not read big as broken (issue #882)',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: plantOverflow(a.skeletonText, (_j, leaf) => {
        leaf.rotation = 359.999;
        leaf.scaleX = 1e100;
      }),
    }),
    holds: (report) => ({
      held: report.passed.includes('A10_NO_NAN_AFTER_STEPPING'),
      read: report.passed.includes('A10_NO_NAN_AFTER_STEPPING') ? 'A10 ran and held' : 'A10 did not run and hold',
    }),
  },
  // ─── the same plants on a skeleton with nothing to step (issue #902) ────────
  //
  // A10 skipped a skeleton with no animation outright, so each row below was
  // gated green on main and `render` was the first thing to refuse it. The
  // fixture is made static the way a foreign file is: the emitted `animations`
  // key is taken out, after compile, beside the plant. The spec still declares
  // its animations, so A09 fails as well on these — which is A09 measuring
  // what it is for, and not what these rows are about.
  //
  // 🔒 M97's sentence is compared WHOLE and is M94's, because the setup pose is
  // one surface whether or not anything is stepped after it — the two may not
  // say different things about the same bone. The stats line is the other half
  // of the reading: it is where a PASS row, which carries no detail, says that
  // the stepping clause had nothing to step.
  {
    name: 'M97_a_static_rigs_leaf_bone_whose_setup_rotation_is_past_the_largest_double',
    origin:
      'M94 on a skeleton with no animation: A10 skipped such a skeleton whole, so the gate printed SKIP and green under ' +
      'both profiles while `render` refused the file by the bone (issue #902)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    mutate: (a) => ({
      ...a,
      skeletonText: plantOverflow(a.skeletonText, (j, leaf) => {
        delete j.animations;
        leaf.rotation = OVERFLOW_TOKEN;
      }),
    }),
    // A twin per code (issue #1025, cut 4c-5a): A09's, the animations gone; A10's, the setup value as the break states it.
    twin: { byCode: { A09_ANIMATION_DURATION_MATCHES_SPEC: ANIMATION_ROSTER_ONLY, A10_NO_NAN_AFTER_STEPPING: SETUP_FROM_THE_BREAK } },
    holds: (report, broken) =>
      a10SaysOnAStaticRig(report, `the setup pose: bone "${leafOf(broken)}" has a NaN; a world transform is finite`),
  },
  {
    // The two readings a stepped frame gets beyond the world-transform scan,
    // made on the setup pose when it is the only frame there is.
    name: 'M97b_a_static_rigs_leaf_bone_whose_setup_inherit_the_lookup_does_not_resolve',
    origin:
      'a setup `inherit` spelled "NOSCALE" loads as no mode, the bone\'s matrix stays 0 and finite, and on an animated ' +
      'rig A10 names it from the first stepped frame — on a static rig nothing did (issue #902)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    mutate: (a) => ({
      ...a,
      skeletonText: plantOverflow(a.skeletonText, (j, leaf) => {
        delete j.animations;
        leaf.inherit = 'NOSCALE';
      }),
    }),
    // A twin per code (issue #1025, cut 4c-5a): A09's, the animations gone; A10's, the setup value as the break states it.
    twin: { byCode: { A09_ANIMATION_DURATION_MATCHES_SPEC: ANIMATION_ROSTER_ONLY, A10_NO_NAN_AFTER_STEPPING: SETUP_FROM_THE_BREAK } },
    holds: (report, broken) =>
      a10SaysOnAStaticRig(
        report,
        `the setup pose: bone "${leafOf(broken)}" poses inheritance mode undefined — its setup spells inherit "NOSCALE", `,
        false,
      ),
  },
  {
    name: 'M97c_a_static_rigs_slot_whose_setup_colour_is_not_hex',
    origin:
      '`Color.setFromString` stores whatever `parseInt` returns, so a colour of "zzzzzzzz" loads as NaN; on an animated ' +
      'rig A10 names the slot from the first stepped frame — on a static rig nothing did (issue #902)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        delete j.animations;
        (j.slots as Array<Record<string, unknown>>)[0].color = 'zzzzzzzz';
      }),
    }),
    // A twin per code (issue #1025, cut 4c-5a): A09's, the animations gone; A10's, the setup value as the break states it.
    twin: { byCode: { A09_ANIMATION_DURATION_MATCHES_SPEC: ANIMATION_ROSTER_ONLY, A10_NO_NAN_AFTER_STEPPING: SETUP_FROM_THE_BREAK } },
    holds: (report, broken) =>
      a10SaysOnAStaticRig(
        report,
        `the setup pose: slot "${(JSON.parse(broken.skeletonText) as { slots: Array<{ name: string }> }).slots[0].name}" colour is non-finite`,
      ),
  },
];
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * Re-file the default skin under the named skin `worn` — its attachments and
 * every animation's attachment timelines keyed on it — leaving no default skin,
 * or an empty one first when `emptyDefault` (M84, M85). Throws when there is no
 * default skin to move, so an edit that moved nothing cannot pass for accepted.
 */
function refileDefaultSkinAsNamed(j: Record<string, unknown>, emptyDefault: boolean): void {
  const skins = (Array.isArray(j.skins) ? j.skins : []) as Array<{ name: string }>;
  const held = skins.find((skin) => skin.name === 'default');
  if (held === undefined) throw new Error('the fixture declares no default skin to re-file');
  held.name = 'worn';
  const rest = skins.filter((skin) => skin !== held);
  j.skins = [...(emptyDefault ? [{ name: 'default', attachments: {} }] : []), ...rest, held];
  for (const animation of Object.values((j.animations ?? {}) as Record<string, { attachments?: Record<string, unknown> }>)) {
    if (animation.attachments?.default === undefined) continue;
    animation.attachments.worn = animation.attachments.default;
    delete animation.attachments.default;
  }
}

/**
 * Move the first region attachment that states no `path` — and whose key no
 * animation mentions — to the key `<key>_filed`, re-pointing its slot's setup
 * attachment, and state the old key as its `name` or not (M82, M83).
 */
function rekeyFirstRegion(j: Record<string, unknown>, keepName: boolean): void {
  const skins = (Array.isArray(j.skins) ? j.skins : []) as Array<{ attachments?: Record<string, Record<string, Record<string, unknown>>> }>;
  const animations = JSON.stringify(j.animations ?? {});
  const slots = (Array.isArray(j.slots) ? j.slots : []) as Array<{ name: string; attachment?: string }>;
  for (const skin of skins) {
    for (const [slotName, table] of Object.entries(skin.attachments ?? {})) {
      for (const [key, att] of Object.entries(table)) {
        if ((att.type ?? 'region') !== 'region' || att.path !== undefined || att.name !== undefined) continue;
        if (animations.includes(JSON.stringify(key))) continue;
        const filed = `${key}_filed`;
        delete table[key];
        table[filed] = keepName ? { name: key, ...att } : att;
        for (const slot of slots) if (slot.name === slotName && slot.attachment === key) slot.attachment = filed;
        return;
      }
    }
  }
  throw new Error('the fixture has no region with no `path` that no animation names — the mutant would prove nothing');
}

/**
 * `rekeyFirstRegion(j, false)`'s re-filing, carried into the model document
 * (issue #1025, cut 4c-1): the record the break re-filed — read off the broken
 * skeleton, where it now stands under `<key>_filed` — moved to the same key in
 * the document's skin, and every slot whose setup showed it pointed at the new
 * key. Read off the break rather than re-chosen, because the choice walks the
 * Spine file's animation text, which names placeholders the document spells
 * elsewhere (measured: the two walks pick different records on the overlay
 * probe).
 */
function docRekeyFiledRegion(doc: Record<string, unknown>, call: { skeletonText: string }): void {
  const broken = JSON.parse(call.skeletonText) as { skins: Array<{ name: string; attachments: Record<string, Record<string, unknown>> }> };
  const slots = doc.slots as Array<{ name: string; setup: string | null }>;
  for (const skin of broken.skins) {
    for (const [slotName, table] of Object.entries(skin.attachments)) {
      for (const filed of Object.keys(table)) {
        if (!filed.endsWith('_filed')) continue;
        const key = filed.slice(0, -'_filed'.length);
        const own = docSkin(doc, skin.name).attachments[slotName];
        if (own?.[key] === undefined) continue;
        own[filed] = own[key];
        delete own[key];
        for (const slot of slots) if (slot.name === slotName && slot.setup === key) slot.setup = filed;
        return;
      }
    }
  }
  throw new Error('the broken skeleton holds no re-filed record the document has under its old key');
}

/**
 * Forge an open path onto the skeleton — a second attachment `forged_track`
 * under the first skin's first slot, `PATH_TRACK`'s geometry, so no slot table
 * or setup pose changes — whose `lengths` is the transcription's own
 * measurement over the closed chain with its last `drop` entries cut (M86, M87).
 */
function forgeMeasuredPath(j: Record<string, unknown>, drop: number): void {
  const skins = (Array.isArray(j.skins) ? j.skins : []) as Array<{ attachments?: Record<string, Record<string, unknown>> }>;
  const slot = Object.keys(skins[0]?.attachments ?? {})[0];
  if (slot === undefined) throw new Error('the fixture has no skinned slot to forge a path under');
  const measured = runtimeCurveLengths(pathChainOf(PATH_TRACK.vertices, true)).map((n) => Math.fround(n));
  if (measured.length !== PATH_TRACK.vertexCount / 3 || drop >= measured.length) {
    throw new Error(`the transcription measured ${measured.length} entries for a ${PATH_TRACK.vertexCount}-vertex path — the cut would prove nothing`);
  }
  skins[0].attachments![slot].forged_track = {
    type: 'path',
    vertexCount: PATH_TRACK.vertexCount,
    vertices: PATH_TRACK.vertices,
    lengths: measured.slice(0, measured.length - drop),
  };
}


/* eslint-disable @typescript-eslint/no-explicit-any */
const ARTICULATED_MUTANTS: Mutant[] = [
  {
    name: 'M24_base_plate_promoted_to_a_mesh',
    origin: 'a full-frame mesh is a full-frame canvas that can never dirty-skip',
    expect: 'A14_NO_FULL_FRAME_MESH',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        // Already covered: A14 recognises the base plate structurally (its mesh
        // spans the stage), so "base is never a mesh" needed a MUTANT, not a new
        // assertion. The compiler refuses it too, which is why this has to be
        // forged in the artifact to be tested at all.
        const stage = (j as any).bones.findIndex((b: any) => b.name === 'stage');
        // The stage off the atlas (`stageOfAtlas`): since issue #907 the header carries the setup-pose bounding box.
        const box = stageOfAtlas(a.atlasText);
        const halfW = box.width / 2;
        const halfH = box.height / 2;
        (j as any).skins[0].attachments.stage['00_stage'] = {
          type: 'mesh',
          uvs: [0, 0, 1, 0, 1, 1, 0, 1],
          triangles: [0, 1, 2, 0, 2, 3],
          vertices: [
            1, stage, -halfW, halfH, 1,
            1, stage, halfW, halfH, 1,
            1, stage, halfW, -halfH, 1,
            1, stage, -halfW, -halfH, 1,
          ],
          hull: 4,
          width: box.width,
          height: box.height,
        };
      }),
    }),
    // The same mesh, in the document's spelling: bound by bone NAME, sized by the stage — read off the atlas, as
    // the mutant above reads it (issue #1025, cut 4c-1; issue #907).
    twin: {
      forge: (doc, call) => {
        const stage = stageOfAtlas(call.atlasText);
        const halfW = stage.width / 2;
        const halfH = stage.height / 2;
        const corner = (x: number, y: number): unknown[] => [{ bone: 'stage', x, y, weight: 1 }];
        docSkin(doc, 'default').attachments.stage['00_stage'] = {
          kind: 'mesh',
          uvs: [0, 0, 1, 0, 1, 1, 0, 1],
          triangles: [0, 1, 2, 0, 2, 3],
          vertices: { weighted: true, bindings: [corner(-halfW, halfH), corner(halfW, halfH), corner(halfW, -halfH), corner(-halfW, -halfH)] },
          hull: 4,
          edges: [],
          width: stage.width,
          height: stage.height,
        };
      },
    },
  },
  {
    name: 'M25_travel_key_carries_a_screen_space_y',
    origin: "a generator's `x: 30, y: 8` pairs, which is why its animation could not move to another cut",
    expect: 'A24_AXIS_SPACE_STROKE',
    twin: { forge: (doc) => void (docKeys(docBoneTimelineList(doc, 'advance_slow', 'plunger'), 'translate')[1].y = 8) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        // Loads clean, animates, and looks right on THIS cut. It is wrong only in
        // the sense that the direction is now half in the keys and half in the
        // axis bone, so the next cut inherits a lie.
        (j as any).animations.advance_slow.bones.plunger.translate[1].y = 8;
      }),
    }),
  },
  {
    name: 'M26_axis_bone_is_animated',
    origin: 'the axis angle is the one per-cut SETUP value; animating it swings the whole formation',
    expect: 'A24_AXIS_SPACE_STROKE',
    twin: { forge: (doc) => {
      const timelines = docBoneTimelineList(doc, 'idle', 'axis', true);
      timelines.splice(0, timelines.length, { name: 'rotate', keys: [{ time: 0, value: 3 }] });
    } },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).animations.idle.bones.axis = { rotate: [{ time: 0, value: 3 }] };
      }),
    }),
  },
  {
    name: 'M27_emitter_reparented_under_the_moving_part',
    origin: 'what the emitter released gets dragged left and right with every stroke',
    expect: 'A25_DETACHED_BONE_PARENTAGE',
    twin: { forge: (doc) => void ((doc.bones as Array<Record<string, unknown>>).find((b) => b.name === 'emitter')!.parent = 'plunger') },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).bones.find((b: any) => b.name === 'emitter').parent = 'plunger';
      }),
    }),
  },
  {
    name: 'M28_occluder_drawn_before_the_moving_part',
    origin: 'the entry point only reads as covered while the occluder is drawn in front of it',
    expect: 'A26_SLOT_DRAW_ORDER',
    // The document's slots are the file's draw order, slot for slot (`emitSlots` never re-sorts them).
    twin: { forge: (doc) => {
      const slots = doc.slots as Array<{ name: string }>;
      const collar = slots.findIndex((s) => s.name === 'collar');
      const plunger = slots.findIndex((s) => s.name === 'plunger');
      slots.splice(plunger, 0, slots.splice(collar, 1)[0]);
    } },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const slots = (j as any).slots;
        const collar = slots.findIndex((s: any) => s.name === 'collar');
        const plunger = slots.findIndex((s: any) => s.name === 'plunger');
        slots.splice(plunger, 0, slots.splice(collar, 1)[0]);
      }),
    }),
  },
  {
    // A27_REGION_NAME_MATCHES_PAGE_FILENAME's mutant until issue #1404 retired
    // the rule, and now the retirement's control: a region alone on a page
    // named for something else is accepted under the opt-in profile, so a rule
    // re-registered to refuse it goes red here by name. No reader joins a
    // region to its page's basename — spine-core and the player `rig-play`
    // names both take the region off the page record the atlas states it
    // under, and the player draws this case in both modes (rig-c/play #120,
    // the `named` rig).
    name: 'M29_region_name_diverges_from_its_page_filename_and_is_accepted',
    origin: 'issue #1404 — the join is attachment -> region -> page record, never the page file basename, in spine-core and in the player rig-play names',
    expect: null,
    mutate: (a) => ({
      // Renamed on BOTH sides, so the attachment still resolves and A08 stays
      // green: the attachment and the region agree, and the page is called
      // something else, which no reader looks at.
      atlasText: a.atlasText.replace('\n05_pool\n', '\n05_pool_typo\n'),
      skeletonText: editJson(a.skeletonText, (j) => {
        const atts = (j as any).skins[0].attachments.pool;
        atts['05_pool_typo'] = atts['05_pool'];
        delete atts['05_pool'];
      }),
    }),
    // No twin: a twin is the model side's copy of a break that fails a moved
    // assertion (VF03), and this edit now fails none.
  },
  {
    name: 'M30_ribbon_row_weights_diverge',
    origin: 'a strip changes length without changing width',
    expect: 'A28_RIBBON_ROWS_SHARE_WEIGHTS',
    twin: {
      forge: (doc) => {
        const blended = docBindings(docRecord(doc, 'trail', '03_trail')).find((vertex) => vertex.length > 1);
        if (blended === undefined) throw new Error('the document\'s ribbon binds no vertex to two bones');
        blended[0].weight = 0.5;
        blended[1].weight = 0.5;
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        // The first blended vertex is one side of row 1: [2, b0, x, y, w0, b1, x,
        // y, w1]. Re-splitting it 50/50 keeps the sum at 1, so A20 has nothing to
        // say and the strip quietly develops a taper that grows with its travel.
        const mesh = (j as any).skins[0].attachments.trail['03_trail'];
        const run = firstBlendedRun(mesh.vertices);
        mesh.vertices[run + 4] = 0.5;
        mesh.vertices[run + 8] = 0.5;
      }),
    }),
  },
  {
    name: 'M31_ribbon_entry_row_rides_the_chain',
    origin: 'a ribbon may move its tip, never its entry: that row is where the strip joins what it comes out of',
    expect: 'A21_MESH_RIM_PINNED',
    twin: { forge: (doc) => void (docBindings(docRecord(doc, 'trail', '03_trail'))[0][0].bone = 'trail_c') },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const mesh = (j as any).skins[0].attachments.trail['03_trail'];
        mesh.vertices[weightRuns(mesh.vertices)[0] + 1] = (j as any).bones.findIndex((b: any) => b.name === 'trail_c');
      }),
    }),
  },
  {
    name: 'M44_one_mesh_slot_past_the_declared_budget',
    origin:
      'the budget is the RIG\'s (`invariants.meshTriangles` / `meshSlots`), not the validator\'s — so this mutant is what keeps the reading of it honest after the numbers stopped being constants',
    expect: 'A13_MESH_BUDGET',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        // A fourth mesh slot, small enough that A14 has nothing to say and
        // weighted correctly so A20 has nothing to say either. The only thing
        // wrong with it is that the rig budgeted three.
        const rim = (j as any).bones.findIndex((b: any) => b.name === 'rim');
        (j as any).skins[0].attachments.pool['05_pool'] = {
          type: 'mesh',
          uvs: [0, 0, 1, 0, 1, 1, 0, 1],
          triangles: [0, 1, 2, 0, 2, 3],
          vertices: [1, rim, -20, 10, 1, 1, rim, 20, 10, 1, 1, rim, 20, -10, 1, 1, rim, -20, -10, 1],
          hull: 4,
          width: 40,
          height: 20,
        };
      }),
    }),
    // The same fourth mesh slot, in the document's spelling (issue #1025, cut 4c-1).
    twin: {
      forge: (doc) => {
        const corner = (x: number, y: number): unknown[] => [{ bone: 'rim', x, y, weight: 1 }];
        docSkin(doc, 'default').attachments.pool['05_pool'] = {
          kind: 'mesh',
          uvs: [0, 0, 1, 0, 1, 1, 0, 1],
          triangles: [0, 1, 2, 0, 2, 3],
          vertices: { weighted: true, bindings: [corner(-20, 10), corner(20, 10), corner(20, -10), corner(-20, -10)] },
          hull: 4,
          edges: [],
          width: 40,
          height: 20,
        };
      },
    },
  },
  {
    name: 'M32_travel_drives_past_the_contact_point',
    origin: 'inward travel goes at most until the moving mass touches the part that occludes it',
    expect: 'A29_STROKE_WITHIN_CONTACT_DEPTH',
    twin: { forge: (doc) => void ((docKeys(docBoneTimelineList(doc, 'advance_fast', 'plunger'), 'translate')[1].x as number) += 10) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        // +10px on the deepest key. Loads, plays, and renders two plates passing
        // through each other; nothing in the file has an opinion about it. The
        // fixture's deepest key is 57 against a contact depth of 66, so +10 is the
        // smallest whole-pixel edit that crosses the line and +9 is not.
        const keys = (j as any).animations.advance_fast.bones.plunger.translate;
        keys[1].x += 10;
      }),
    }),
  },
  {
    name: 'M51_a_control_bone_the_ring_declares_and_no_vertex_binds',
    origin:
      'the one thing about a mesh no vertex can answer: the bone is in no weight, no sum and no index, so every per-vertex rule passes over it and the ring quietly deforms with one grip fewer (issue #684)',
    expect: 'A20_MESH_WEIGHTS_COHERENT',
    twin: {
      forge: (doc) => {
        const table = docSkinTable(doc).collar;
        for (const vertex of docBindings(table[Object.keys(table)[0]])) for (const binding of vertex) if (binding.bone === 'rim_grip_d') binding.bone = 'rim_grip_c';
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const names = (j as any).bones.map((b: any) => b.name);
        // Rebound onto the grip beside it rather than deleted: the run keeps its
        // length, every vertex still sums to 1 and no weight becomes 0, so the
        // clauses above this one have nothing to say. What is gone is a NAME the
        // rig declared, which is exactly the class this mutant is for.
        const orphaned = names.indexOf('rim_grip_d');
        const takesOver = names.indexOf('rim_grip_c');
        const attachments = (j as any).skins[0].attachments.collar;
        const mesh = attachments[Object.keys(attachments)[0]];
        for (let i = 0; i < mesh.vertices.length; ) {
          const influences = mesh.vertices[i++];
          for (let n = 0; n < influences; n++, i += 4) {
            if (mesh.vertices[i] === orphaned) mesh.vertices[i] = takesOver;
          }
        }
      }),
    }),
  },
  // ─── a lever drive on a bone with no lever (issue #1195) ──────────────────
  //
  // The fixture's first physics constraint (`mass_a_settle`) drives `x` and `y`
  // on `mass_a`, which states no `length` — the case that must stay accepted
  // (`M98e`). Each break switches one lever component on and leaves the bone at
  // 0; `M98d` gives the same bone a length and switches all three on, which the
  // clause must let past. The sentence is the product, so each break holds the
  // whole of it rather than the code alone.
  leverMutant('M98_rotate_physics_on_a_zero_length_bone_is_aimed_at_world_0', 'rotate'),
  leverMutant('M98b_shearx_physics_on_a_zero_length_bone_is_aimed_at_world_0', 'shearX'),
  leverMutant('M98c_scalex_physics_on_a_zero_length_bone_drives_nothing', 'scaleX'),
  {
    name: 'M98d_the_same_three_drives_on_a_bone_with_a_length_are_accepted',
    origin: 'the positive control of issue #1195: any tip at all makes the rotation chase the bone\'s own direction and gives scaleX a radius',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        c.rotate = 1;
        c.shearX = 1;
        c.scaleX = 1;
        (j as any).bones.find((b: any) => b.name === c.bone).length = 20;
      }),
    }),
    holds: (report, broken) => {
      const { name, bone, length } = firstPhysicsLever(broken.skeletonText);
      return {
        held: report.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE') && length === 20,
        read: `physics "${name}" drives rotate, shearX and scaleX on bone "${bone}" of length ${length}; A23 ${report.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE') ? 'PASS' : 'not PASS'}`,
      };
    },
  },
  {
    name: 'M98e_x_and_y_on_a_zero_length_bone_are_accepted',
    origin:
      'x and y read the origin and never the tip: the editor\'s example exports and rigc\'s public builds carry them on ' +
      'bones of length 0 and they step as authored, so the clause of issue #1195 must not reach them',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        delete (j as any).bones.find((b: any) => b.name === c.bone).length;
      }),
    }),
    holds: (report, broken) => {
      const { name, bone, length, drives } = firstPhysicsLever(broken.skeletonText);
      const xyOnly = drives.length > 0 && drives.every((k) => k === 'x' || k === 'y');
      return {
        held: report.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE') && length === 0 && xyOnly,
        read: `physics "${name}" drives [${drives.join(', ')}] on bone "${bone}" of length ${length}; A23 ${report.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE') ? 'PASS' : 'not PASS'}`,
      };
    },
  },
];

/** The first physics constraint of a skeleton text: its name, its bone, the bone's length (0 where the file states none) and what it drives. */
function firstPhysicsLever(skeletonText: string): { name: string; bone: string; length: number; drives: string[] } {
  const j = JSON.parse(skeletonText) as any;
  const c = j.constraints.find((x: any) => x.type === 'physics');
  const length = j.bones.find((b: any) => b.name === c.bone).length ?? 0;
  return { name: c.name, bone: c.bone, length, drives: ['x', 'y', 'rotate', 'scaleX', 'shearX'].filter((k) => (c[k] ?? 0) > 0) };
}

/**
 * A break of issue #1195: the first physics constraint switched to `component`
 * alone, on a bone that states no length — and the model-side twin of it,
 * which the document carries in the same two fields.
 */
function leverMutant(name: string, component: 'rotate' | 'shearX' | 'scaleX'): Mutant {
  const lever = (c: any): void => {
    c.x = 0;
    c.y = 0;
    c[component] = 1;
  };
  return {
    name,
    origin:
      component === 'scaleX'
        ? 'scaleX divides the along-bone motion by length·|x column| and adds nothing when that is 0, so the drive parses and does nothing'
        : `${component} chases atan2 of the bone's tip, and with no tip that is a world direction: a length-0 bone held still turns 53.204° from a 90° rest`,
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const c = docConstraint(doc, 'physics');
        lever(c);
        delete (doc.bones as DocRecord[]).find((b) => b.name === c.bone)?.length;
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        lever(c);
        delete (j as any).bones.find((b: any) => b.name === c.bone).length;
      }),
    }),
    holds: (report, broken) => {
      const { name: constraint, bone } = firstPhysicsLever(broken.skeletonText);
      const want =
        component === 'scaleX'
          ? `physics "${constraint}" drives scaleX on bone "${bone}" whose length is 0, which the solver divides the motion by, so it drives nothing; give "${bone}" a length`
          : `physics "${constraint}" drives ${component} on bone "${bone}" whose length is 0 — with no tip the solver aims the bone at world angle 0 and holds it there; give "${bone}" a length or drive x/y instead`;
      const lines = report.failures.filter((f) => f.assertion === 'A23_PHYSICS_CONSTRAINT_EFFECTIVE').map((f) => f.detail);
      return { held: lines.length === 1 && lines[0] === want, read: `A23 printed ${lines.length} line(s): ${JSON.stringify(lines)}` };
    },
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/* eslint-disable @typescript-eslint/no-explicit-any */
const CONTAINED_MUTANTS: Mutant[] = [
  {
    name: 'M33_travel_drives_past_the_containment_ceiling',
    origin: 'past the containment window the leading contour is drawn where the art says it is covered',
    expect: 'A30_STROKE_WITHIN_CAP_CONTAINMENT',
    twin: { forge: (doc) => void ((docKeys(docBoneTimelineList(doc, 'advance_fast', 'plunger'), 'translate')[1].x as number) += 43) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        // The fixture's deepest key is 54 against a ceiling of 96, so +43 is the
        // smallest whole-pixel edit that crosses it and +42 is not. Loads, plays,
        // and renders the part outside the cover that should have hidden it.
        const keys = (j as any).animations.advance_fast.bones.plunger.translate;
        keys[1].x += 43;
      }),
    }),
  },
  {
    name: 'M34_squash_key_invalidates_the_measured_ceiling',
    origin:
      'the ceiling was measured by TRANSLATING the plate; a scaled plate changes the contour the measurement was about',
    expect: 'A30_STROKE_WITHIN_CAP_CONTAINMENT',
    twin: { forge: (doc) => docSetTimeline(docBoneTimelineList(doc, 'advance_slow', 'plunger'), 'scale', [{ time: 0, x: 1, y: 1 }, { time: 0.2, x: 1.04, y: 0.97 }, { time: 0.8, x: 1, y: 1 }]) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        // Copied verbatim from the articulated fixture's own advance_slow, where
        // it is correct. That is the point: this is the tempting edit, not an
        // absurd one, and it silently takes the rig outside the evidence for its
        // only ceiling.
        (j as any).animations.advance_slow.bones.plunger.scale = [
          { time: 0, x: 1, y: 1 },
          { time: 0.2, x: 1.04, y: 0.97 },
          { time: 0.8, x: 1, y: 1 },
        ];
      }),
    }),
  },
  {
    name: 'M35_slot_keeps_the_manifest_name',
    origin:
      'the manifest calls it `shroud` and the rig calls it `collar`; the emitted name is the join key and a mismatch makes the slot vanish with no error',
    expect: 'A26_SLOT_DRAW_ORDER',
    twin: { forge: (doc) => docRenameSlot(doc, 'collar', 'shroud') },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const slots = (j as any).slots;
        slots.find((s: any) => s.name === 'collar').name = 'shroud';
        const atts = (j as any).skins[0].attachments;
        atts.shroud = atts.collar;
        delete atts.collar;
      }),
    }),
  },
];
/* eslint-enable @typescript-eslint/no-explicit-any */



























// ---------------------------------------------------------------------------
// the rig spec — negative controls for the COMPILER, not for the validator
// ---------------------------------------------------------------------------
//
// The three suites above break an ARTIFACT and assert that a named assertion
// fires. These break an INPUT and assert that the compile is refused by name,
// which is a different gate with the same job: a rig spec is now the skeleton's
// structure, and every one of the edits below produces a file that Spine's own
// parser would accept while quietly meaning something else.
//
//   * a bone naming a parent declared after it loads as a SECOND ROOT — the
//     parser resolves `parent` against the bones it has already read;
//   * two bones with one name make every join by that name ambiguous, and the
//     loser is whichever the runtime indexed second;
//   * a slot naming a bone that does not exist is one of the format's few loud
//     failures, but it throws in the CONSUMER's process, which is late;
//   * an ik constraint pointing at an unknown bone likewise;
//   * an attachment naming a PNG that is not there used to arrive as a raw
//     ENOENT — the tool talking about its own internals instead of the rig;
//   * a wrong `spec` field is how a v2 format would get read as a v1 one.
//
// ⚠️ There is a positive control first, and it is not symmetry: these cases
// compile a COPY of the rig from a temp directory, so a harness bug (a bad copy,
// a path that no longer resolves) would make every case "pass" by refusing a rig
// for reasons that have nothing to do with the edit.




// ---------------------------------------------------------------------------
// static rigs — a skeleton with no animation at all
// ---------------------------------------------------------------------------
//
// ⭐ This suite builds its own art and its own specs in a temp directory, so it
// is the one suite here that is NOT aimed at the owning project's fixtures. It
// exists because the ladder's first rung ships a **static rig** — an export
// whose entire content is the setup pose — and rigc had no coverage of that
// shape at all. What it found: `A09_ANIMATION_DURATION_MATCHES_SPEC` reported
// PASS on it. Both of A09's loops iterate over animations, a static rig has
// none, so the assertion ran, looked at nothing, and counted itself green. That
// is the exact false green the SKIP channel was built for.
//
// Three of the cases below are one assertion's three states, because a skip that
// swallows a real mismatch would be a worse bug than the vacuous pass it fixed:
// nothing to compare (SKIP), something to compare (PASS), a disagreement (FAIL).
// The fourth is a second assertion's skip, and it is here for the same reason —
// this is the only rig in the file that declares no invariants at all.









// Named setup reads (issue #1538), through the promised entry.

























// ---------------------------------------------------------------------------
// what the 4.3 parser loads, whole — the oracle of issue #716's third tranche
// ---------------------------------------------------------------------------










// ---------------------------------------------------------------------------
// PNG transparency — the colour types rigc's own writer never produces
// ---------------------------------------------------------------------------
//
// ⭐ Every PNG in every other suite is written by `tools/plate.ts`, which emits
// colour type 6 and nothing else. So for as long as A19 judged a part by its
// colour type alone, the suite could not have caught the error it made: no
// fixture here was ever an indexed or greyscale file.
//
// A stranger's files are. Indexed-with-`tRNS` is the default or ordinary output
// of ImageMagick, Photoshop's "Export as PNG-8", GIMP's indexed mode, aseprite,
// pngquant and optipng, and #215 is what that cost — seven of nine hand-drawn
// parts refused on a first build, told they carried "no alpha channel" when the
// art was genuinely transparent and rendered correctly.
//
// The cases below are the two sides of the corrected rule (transparency present
// versus genuinely absent) across the three colour types that can carry a `tRNS`
// chunk, plus the greyscale+alpha file that always passed — that one is here
// because it is the OTHER half of the audit: two of those nine parts came out
// type 4 from the same tool in the same command and sailed through, which is why
// the author could not see any property of their own that explained the split.


















































// ---------------------------------------------------------------------------
// what `lengths` actually is, and the fixture that can tell two answers apart
// ---------------------------------------------------------------------------
//
// ⭐ `lengths` is **not** a fact about the Bezier. It is the number the field's
// own consumer computes for itself when it is not given one, and that consumer
// is `PathConstraint.computeWorldPositions`: on a `constantSpeed` path it
// measures each curve with a cubic forward difference at `t = 1/4`
// (`PathConstraint.js:301-320`, the constants `0.1875 = 3t²`, `0.09375 = 6t³`,
// `0.75 = 3t` and `0.16666667` for 1/6), accumulating four `Math.sqrt` terms into
// a running total it writes into `curves[i]`. The Spine editor's exported
// `lengths` are that same computation — which is how issue #560 was found: rigc
// measured a 64-chord sum instead, came back from the editor 0.70 % apart and
// drifted 4.96 px.
//
// 🔒 **The fixture is large on purpose.** A 4-chord sum and the forward
// difference agree to about nine significant digits, which is below what float32
// can hold — so no editor export can tell them apart — and *above* the six
// decimals rigc emits, so a big enough curve can. `PS67` and `PS68` require at
// least one curve to separate the two in the emitted file, because a fixture on
// which every spelling rounds alike would let these controls pass while checking
// nothing. That is also why the vertices below are four times the size a probe
// path would otherwise be.
//
// ⚠️ And the oracle has a floor the fixture cannot lift: the runtime's own posed
// world vertices carry a shear of ~2e-8 on a bone with no rotation at all, so
// `PathConstraint.curves` sits about 1e-8 relative away from what the compiler's
// exact arithmetic sees. That is LARGER than the gap between the two spellings,
// which is why the runtime is used to anchor the **form** — the transcription is
// required to reproduce `curves` bit for bit on the runtime's own chain — while
// the **values** are compared on the chain the compiler actually measured.














// ---------------------------------------------------------------------------
// bounding boxes and clipping attachments
// ---------------------------------------------------------------------------
//
// ⭐ These two are the only attachment types whose purpose is entirely outside
// the renderer: a bounding box is a polygon the game hit-tests, a clipping
// attachment is a mask over the slots behind it. Neither draws a pixel, which is
// exactly why they need a suite — every downstream check this repository has
// (the rasteriser, `check`, the diff's region measures) is blind to both, so a
// bounding box that loaded with zero vertices would sail through all of them.
//
// The round-trip cases are the point. `A33` reads the loaded objects, but a
// validator and a compiler that agree with each other prove nothing; these read
// the geometry and the end slot back off spine-core and compare them with the
// numbers the spec wrote.







// ---------------------------------------------------------------------------
// AX01..AX06: bones declared to share an axis are held to it (issue #1351)
// ---------------------------------------------------------------------------
//
// An inline probe rather than a generated fixture: none of the four generated
// rigs has a face, and the rule is about one — two eyes drawing a line, a brow
// and a mouth that belong on it. Every number the cases assert is derived from
// the two constants below, which are choices, not measurements: the tilt the
// face is painted at and the declared tolerance.






// ---------------------------------------------------------------------------
// contour meshes, and the rig-spec generator path (issues #6 and #1)
// ---------------------------------------------------------------------------
//
// Two gaps, one suite, because they are the same missing fixture. `generator` on
// a rig-spec mesh attachment — the path a skeleton with NO manifest takes — had
// no coverage at all (#1): every ring and ribbon in this repository reaches
// `src/mesh.ts` through a manifest's `mesh` block, so the placement convention
// that path documents ("no crop to flip against, so the part window is centred
// on its own slot bone") was a comment nothing measured. `contour` is a third
// generator that only exists on that path, because the shape it builds is
// measured off the attachment's own PNG rather than declared anywhere.
//
// ⭐ What makes this suite different from the ones above it: a contour mesh's
// geometry is a CLAIM ABOUT THE ART — "these triangles are that silhouette" —
// and no assertion over a skeleton file can check it, because the file does not
// carry the art. So the cases below rasterise the emitted triangles back against
// the very PNG they were traced from, and render the mesh beside the plain region
// attachment of the same part. Everything they read comes back out of the
// artifact through spine-core; nothing here asks the compiler what it built.
//
// ⚠️ What they do NOT claim: that a contour mesh looks better than a region, or
// that this outline is the outline an artist would draw. The blob below is a
// generated checkerboard. What they claim is that the mesh covers the art, does
// not reach past it, is a well-formed triangulation, and draws the SAME PICTURE
// as the region does at rest — which is the honesty check, since a mesh that
// distorted the art at rest would be a defect no other number here would show.
























// ---------------------------------------------------------------------------
// the segments generator — a lattice over the alpha, weights by distance (#856)
// ---------------------------------------------------------------------------
//
// The generator whose output IS its weights, so the controls read the weights
// off the artifact rather than off the compiler's report: a report that agreed
// with itself would be the compiler checking its own assumption. The probe is
// `fixtures/public.ts`'s `segments_probe` — one plate of two islands under two
// bone chains — so the island join runs on every control that builds it.







// ---------------------------------------------------------------------------
// the mesh rasteriser — the path `check` had no way to draw before #27
// ---------------------------------------------------------------------------
//
// `src/render.ts` used to refuse a mesh attachment by name, which stopped the
// whole frame-fidelity lane at rung 5: no reference frames for rungs 6, 7 or 8,
// and therefore no `check` on them either. The controls below are the ones that
// would have caught that refusal coming back, and the ones that say the
// replacement actually draws something.
//
// Three of them run on a fixture this file generates and need no corpus. The
// fourth needs `examples/6-arcs`, and reports a HOLE rather than a pass when it
// is absent — an assertion with nothing to measure has measured nothing.
//
// The `MR` prefix keeps them apart from the overlay fixture's `M##` mutants,
// which are numbered from an unrelated table and print in the same run.
//
// ⚠️ What these do NOT claim: that a mesh looks right. A checkerboard plate
// cannot support a claim about appearance and none is made. They claim that a
// mesh is posed at all, that its pixels reach the coverage mask `frameGeometry`
// hands to `check`, that a deform moves them, and that two triangles sharing an
// edge do not both draw it.





// ---------------------------------------------------------------------------
// A39_DEFORM_KEEPS_TRIANGLE_WINDING — the fold, and the three things that are
// not one (issue #296)
// ---------------------------------------------------------------------------





























// ---------------------------------------------------------------------------
// the `DEFORM` report block — issue #316, the reporting half of #296
// ---------------------------------------------------------------------------
//
// ⭐ The controls that matter here are DR00 and DR01, and they matter for the
// same reason DT00 does: a report compared against its own arithmetic proves
// nothing. Both derive the expected figure from a CLOSED FORM this file writes
// out — FACE §4.2's column projection for the turn, and `sx·sy` for an affine —
// so the block's `x0.637107` has something to be right or wrong against.
//
// The other four are about not drifting: DR02 and DR03 say the block's counts are
// A39's counts on the same build (they share one survey and this is what says
// so), DR04 is the evidence for the one quantity #296 asked for that is
// deliberately absent, and DR05 says the block reads the artifact while the model
// line reads the spec.






// ---------------------------------------------------------------------------
// A group track's per-member values (#295) — one track, a value per member,
// either stated as a map or derived from a model.
// ---------------------------------------------------------------------------
















// ---------------------------------------------------------------------------
// mesh outline — `hull`, `edges`, `width`/`height` (issue #368)
// ---------------------------------------------------------------------------
//
// The first editor round-trip (#285 stage 4) imported every authored mesh with
// two WARNING lines — `computed new hull length` and `mesh internal edges lost`
// — because rigc wrote `hull: 0`, no `edges`, and `width`/`height` 0 whenever the
// spec omitted them. The editor's repair is to make EVERY vertex a hull vertex in
// list order, which is a wrong outline the person refining the draft then works
// on. `hull` is now derived from the triangles, `edges` is always written, and
// the two sizes come off the PNG; the derivation refuses a vertex list Spine's
// hull rule cannot describe, with the walk to renumber along.
//
// The probes are grids built from geometry THIS FILE knows: a `cols`x`rows`
// lattice has exactly `2·(cols + rows) − 4` perimeter vertices, and its
// outline-first order is written down here by walking its four sides — so the
// number the compiler derives is compared against a number it did not produce.
// Generated meshes are checked against the fixture manifest's own polygon.


















// ---------------------------------------------------------------------------
// mesh quality — the geometry rows of mesh-quality-report/1 (issue #1224)
// ---------------------------------------------------------------------------
//
// Stage B of #1221: `measureMeshQuality` and its report (B1), and `reduceMesh`
// — refinement and reduction, two composed operations (B2) — held to the
// contract in docs/MESH_REDUCTION.md. Every plate is generated here, in a temp directory
// of this run, in the `fixtures/public.ts` convention — a checkerboard with
// PLACEHOLDER burned in, whose alpha channel is the only thing measured — and
// every expected figure is derived from the fixture that was built (its
// rectangle, its planted displacement, its own area band), never typed in.
//
// The two operations each have a control that runs with the other idle (MQ46:
// no region; MQ47: every source vertex protected), because the consumer asked
// for them to pass independently (rig-parts#126, comment 6042150608). The
// last control's line carries reduceMesh's wall time and candidates tried on
// these fixtures — outside the report document, which a time would break.
//
// ⚠️ Not built here, and named so nobody reads the suite as Stage A complete:
// every motion control is stage C's.






















// ---------------------------------------------------------------------------
// allocation fixtures — §8's six, rebuilt for the allocation rows (issue #1280)
// ---------------------------------------------------------------------------
//
// docs/MESH_REDUCTION.md §8, *Measured — spatial measurements of allocation*:
// one 160 × 52 px strip, two bones `a` → `b`, art the pixels whose centre the
// hull holds, δ = 1, a declared amplitude θ = 5° in radians and ε = 0.035 px
// (chosen by the fixtures, so the deformation need on the uniform ramp, slope
// 1/160, is √(4ε / (θ · slope)) = 16 px, the positive control's spacing), and
// gradation 0.75 (the one `grade` any fixture declares, the region's). Each is
// built to be accepted or flagged by a row, and every figure the controls
// compare is read off the build — the separations §8 prints are then checked
// to be what this build reads. The construction is the stage-A record's for
// #1271, re-derived: boundary walks, a row-major greedy interior placement under
// a size field, Bowyer–Watson Delaunay in insertion order, triangles kept by
// centroid, turned counter-clockwise in Spine world through `cropToSpineY`.















const SUITES: Suite[] = [
  { name: OVERLAY.rig, opts: optsForFixture(OVERLAY), mutants: MUTANTS },
  { name: ARTICULATED.rig, opts: optsForFixture(ARTICULATED), mutants: ARTICULATED_MUTANTS },
  { name: `${CONTAINED.rig} (contained cut)`, opts: optsForFixture(CONTAINED), mutants: CONTAINED_MUTANTS },
];


// ---------------------------------------------------------------------------
// --copy-images — issue #217: `--out` was not self-contained
// ---------------------------------------------------------------------------
//
// `compile()` never writes a page's bytes anywhere, and a page's NAME is
// relative to the atlas file — by default that name is wherever the source art
// already sits, which is very often outside `--out` (`../parts/torso.png`).
// `copyAtlasPages` (`src/emit.ts`) is the opt-in that copies every page the
// atlas names into the output directory and rewrites the atlas to match. Three
// things have to hold:
//
//   * left alone, nothing changed — a page still points outside `outDir`;
//   * asked for, every page lands inside `outDir` and the REWRITTEN atlas
//     resolves there — read back and stat-ed, not merely asserted from memory;
//   * two different source files that happen to share a basename are
//     disambiguated the same way on every run, not silently overwritten.




const PACK_FIXTURES: ReadonlyArray<readonly [string, Fixture]> = [
  ['overlay', OVERLAY],
  ['articulated', ARTICULATED],
  ['contained', CONTAINED],
];


// ---------------------------------------------------------------------------
// sampling: what a bilinear tap does where art meets transparency (issue #292)
// ---------------------------------------------------------------------------






/** The work a unit process can be handed (issues #1128, #1133): its kind and its input, both values. */
/**
 * `TY40`'s scratch unit (issue #1143): a `--unit` process that touches
 * `megabytes` MiB and holds them to its end, so its peak is the unit's
 * load plus a stated amount. Not a suite's work — `TY40` runs a pair of them,
 * one holding nothing, to see the run's own path carry a child's peak to the
 * parent and the ceiling name the unit that went over.
 */
type AllocateUnitSpec = { kind: 'ty40-allocate'; megabytes: number; label: string };
type SelftestUnitSpec =
  | AnchorUnitSpec
  | AllocateUnitSpec
  | { kind: 'core'; input: CoreUnitInput }
  | { kind: 'core-worker'; dir: string; shared: CoreUnitInput; units: CoreUnitName[] }
  | MeshCompareUnitSpec;

/**
 * What `TY40`'s scratch unit hands back: how many MiB it held and the first
 * byte of each, so the pages cannot be skipped — or, when the allocation was
 * refused, `refused` with what refused it, so the parent names the plant's
 * fault rather than dying of it.
 */
interface AllocateUnitValue {
  megabytes: number;
  touched: number;
  refused?: string;
  /**
   * Present only when the unit's own resident set, read after its last write,
   * was below what it wrote (issue #1185) — the one case in which the
   * driver's `maxRSS` can read below the plant, since that figure is never
   * below this one. It carries a reading that counts the pages the resident
   * set does not, where the platform has one (`unitFootprint`).
   */
  unresident?: UnitFootprint;
}

/**
 * What `TY40`'s scratch unit read of itself when its resident set came out
 * below what it wrote (issue #1185): its `rss` in bytes, and darwin's
 * `phys_footprint` and its peak as `/usr/bin/footprint` printed them — the
 * figure that counts compressed and swapped pages, which a resident-set
 * high-water does not — or `null` with the reason. The driver's reading is
 * not enough for this: it is the resident-set high-water, which is exactly
 * the figure that went under, and the unit's own `maxRSS` read the same
 * figure as the driver's on every under-read measured (954 and 954, 1,217
 * and 1,217 MB holding 1,397), so neither can say whether the pages were
 * still held.
 */
interface UnitFootprint {
  rssBytes: number;
  footprintBytes: number | null;
  peakBytes: number | null;
  why: string;
}

/**
 * The two figures `/usr/bin/footprint <pid>` prints under "Auxiliary data" —
 * `phys_footprint: 1410 MB` and `phys_footprint_peak: 1410 MB` — in bytes, or
 * `null` for a line it did not print. Units B, KB, MB, GB, each 1,024 of the
 * one before (the tool's own header reads `1328 KB (16384 bytes per page)`).
 */
function footprintOf(text: string): { footprintBytes: number | null; peakBytes: number | null } {
  const read = (name: string): number | null => {
    const m = new RegExp(`^\\s*${name}:\\s+([\\d.]+)\\s+(B|KB|MB|GB)\\s*$`, 'm').exec(text);
    if (m === null) return null;
    const scale = { B: 1, KB: 1024, MB: 1024 * 1024, GB: 1024 * 1024 * 1024 }[m[2] as 'B' | 'KB' | 'MB' | 'GB'];
    return Math.round(Number(m[1]) * scale);
  };
  return { footprintBytes: read('phys_footprint'), peakBytes: read('phys_footprint_peak') };
}

/** This process's `UnitFootprint`: darwin's `/usr/bin/footprint` over its own pid (about 10 ms, measured), nothing elsewhere. */
function unitFootprint(rssBytes: number): UnitFootprint {
  if (process.platform !== 'darwin') {
    return { rssBytes, footprintBytes: null, peakBytes: null, why: `no reading that counts compressed or swapped pages is taken on ${process.platform}` };
  }
  const run = spawnSync('/usr/bin/footprint', [String(process.pid)], { encoding: 'utf8' });
  if (run.status !== 0) {
    return { rssBytes, footprintBytes: null, peakBytes: null, why: `/usr/bin/footprint exited ${String(run.status)}${run.error === undefined ? '' : ` (${run.error.message})`}` };
  }
  const read = footprintOf(run.stdout);
  return { rssBytes, ...read, why: read.footprintBytes === null ? '/usr/bin/footprint printed no phys_footprint line' : '' };
}

/** `TY40`'s scratch unit's work: `megabytes` MiB allocated and every page written, held until the value is returned. */
function allocateUnitWork(spec: AllocateUnitSpec): AllocateUnitValue {
  let held: Buffer;
  try {
    // Issue #1143: on main a plant sized 1,024x too large threw `RangeError`
    // here and the merge job died of it. A refused allocation is the plant's
    // fault and comes back as a value naming it.
    held = Buffer.alloc(spec.megabytes * 1024 * 1024);
  } catch (err) {
    return { megabytes: spec.megabytes, touched: 0, refused: `${(err as Error).name}: ${(err as Error).message}` };
  }
  let touched = 0;
  for (let at = 0; at < held.length; at += 4096) {
    held[at] = 1;
    touched += held[at];
  }
  // Issue #1185: under memory pressure macOS compresses the plant's pages out
  // of its resident set as it writes them, so the driver's peak can read below
  // the plant. `rss` is bytes on every platform and never above the peak the
  // driver reads, so a resident set at what was written rules that out here.
  const rssBytes = process.memoryUsage().rss;
  if (rssBytes < touched * 4096) return { megabytes: spec.megabytes, touched, unresident: unitFootprint(rssBytes) };
  return { megabytes: spec.megabytes, touched };
}

/** A unit's work, run in whichever process holds it — the one function both paths call. */
function selftestUnitWork(spec: AnchorUnitSpec): AnchorRow {
  if (spec.kind === 'anchor-row') return anchorRowOf(spec.set, spec.pageEdges);
  throw new Error(`selftest --unit: unknown unit kind ${JSON.stringify((spec as { kind?: unknown }).kind)}`);
}

/**
 * Run in-process JS units through `inParallel` (issue #1128): each spec is
 * written as JSON, a `bun selftest.ts --unit <spec> <out>` process runs
 * `selftestUnitWork` over it and writes its value as JSON, and the values come
 * back in the specs' order. `--jobs 1` runs every unit in this process instead
 * — the run as it was before the flag.
 *
 * ⚠️ A process rather than a `Worker`: a worker would load this file to reach
 * the runner's unit dispatch, and loading it runs `main`; a process is told by
 * `--unit` to run one unit instead. What crosses is JSON both ways, so the
 * input has to be values: no `-0`, `NaN` or `Infinity` (JSON spells them `0`,
 * `null`, `null`) — `PK105` holds a unit's answer equal to this process's on
 * the same rows, which is where such a value would show.
 */
function inUnits(specs: readonly AnchorUnitSpec[], jobs: number = JOBS): AnchorRow[] {
  if (jobs === 1) return specs.map((spec) => selftestUnitWork(spec));
  return unitValues(specs, jobs) as AnchorRow[];
}

/** What the suite line calls a `--unit` process when it is the heaviest (issue #1143): the work it was handed, never the spec file's temp path. */
function unitSpecLabel(spec: SelftestUnitSpec, k: number, of: number): string {
  if (spec.kind === 'anchor-row') return `anchor row ${spec.set.name}/${spec.pageEdges}`;
  if (spec.kind === 'core') return `core unit ${spec.input.unit}`;
  if (spec.kind === 'core-worker') return `core worker ${k + 1} of ${of}`;
  if (spec.kind === 'mesh-compare') return `mesh-compare unit ${spec.unit}`;
  return spec.label;
}

/**
 * The process half of `inUnits` (issues #1128, #1133): each spec run by a
 * `bun selftest.ts --unit` process through `inParallel`, up to `jobs` at once
 * — one after another at `jobs` 1 — and the values they wrote, in the specs'
 * order, as JSON read them.
 */
function unitValues(specs: readonly SelftestUnitSpec[], jobs: number): unknown[] {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-selftest-unit-specs-'));
  try {
    const files = specs.map((spec, k) => {
      const input = join(dir, `unit-${k}.json`);
      writeFileSync(input, JSON.stringify(spec));
      return { input, output: join(dir, `unit-${k}.out.json`) };
    });
    const runs = inParallel(
      files.map((f, k) => ({ argv: [process.execPath, 'selftest.ts', '--unit', f.input, f.output], cwd: import.meta.dir, label: unitSpecLabel(specs[k], k, specs.length) })),
      jobs,
    );
    return runs.map((run, k) => {
      if (run.status !== 0 || !existsSync(files[k].output)) {
        throw new Error(`selftest --unit: unit ${k} (${specs[k].kind}) exited ${String(run.status)} and wrote ${existsSync(files[k].output) ? 'its value' : 'nothing'}: ${run.stderr.trim().slice(0, 400)}`);
      }
      return JSON.parse(readFileSync(files[k].output, 'utf8')) as unknown;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}






// ---------------------------------------------------------------------------
// the extra suite — a project's own cuts, when it points the run at them
// ---------------------------------------------------------------------------
//
// ⭐ This suite is a POSITIVE control and deliberately nothing else. The mutant
// tables above are aimed at generated fixtures because a break has to name
// something, and hand-aiming a second set at somebody's real art is how this file
// became unrunnable outside one repository in the first place. What real art adds
// that a fixture cannot is the geometry itself: measured offsets, a measured
// axis, a measured ceiling, a mesh built over a mask contour nobody drew by hand.
// So the question this suite asks is the one only the real cuts can answer —
// **does the whole gate still come back green on them, and does it still emit the
// same bytes twice?**
//
// A cuts table names cuts; it does not have to name any particular ones. Every
// entry in it is compiled and gated, so a project that adds a cut gets it covered
// without editing this file.

// ---------------------------------------------------------------------------
// the motion spec's own parse — issue #307
//
// The rig spec has had `parseRigSpec` since it stopped being three hard-coded
// tables. The motion spec reached `compile` as `readJson<MotionSpec>(path)`, a
// CAST, and the compiler said so in a comment beside the one field that had
// grown a guard of its own: `setup: { "lid_l": "plate" }` compiled GREEN and
// hid the slot (#293/#303).
//
// ⭐ Every case below was run against the pre-parse compiler first, and the
// `why` line records what that run did — `compiled green`, `crashed with a raw
// TypeError`, or `refused, but for the wrong reason`. That third answer is the
// one a crash-only parser leaves behind, and it is why the two controls at the
// top of this suite are the ones the issue named: they are #293's exact shape,
// in the two corners the emit loop never reached.
// ---------------------------------------------------------------------------




// ---------------------------------------------------------------------------
// cli ergonomics — issues #218 and #221, exercised as the installed command sees
// it: a real `bun cli.ts …` subprocess, not the functions cli.ts happens to
// export. A default is a claim about what happens when the caller says nothing,
// so the only honest way to test one is to say nothing.
// ---------------------------------------------------------------------------









// ---------------------------------------------------------------------------
// build --report / repack --report: the build report document (issue #1213)
// ---------------------------------------------------------------------------


















// ---------------------------------------------------------------------------
// bin launcher — issue #220: npm's `bin` field is bin/rigc.cjs, a plain Node
// script, not cli.ts. It has to be invisible when Bun is on PATH (same argv,
// same stdout/stderr, same exit code as `bun cli.ts …`) and it has to explain
// itself — once, to stderr, non-zero — when Bun is not, instead of the bare
// `env: bun: No such file or directory` a Bun-less machine used to get.
// ---------------------------------------------------------------------------



































































































// ---------------------------------------------------------------------------
// seeing the result — `rigc render` and `rigc preview` (issues #216, #226)
// ---------------------------------------------------------------------------
//
// ⭐ Why this suite exists and what it is aimed at. Every other control in this
// file asks whether the artifact is RIGHT; these ask whether anybody can LOOK at
// it. A rig whose head sits visibly off its torso passes the whole gate, loads in
// `spine-core` and steps numerically clean — the offsets are the ones the spec
// asked for — so looking is the only remedy there is, and until #216 the package
// had no command that looked.
//
// 🚨 The load-bearing case is R04, and it is a REGRESSION control rather than a
// feature one. `A19` learned in #215 that indexed and greyscale art carrying a
// `tRNS` chunk is ordinary transparent art (PT01–PT07 above), so such a part builds
// and validates green — while `decodePng` still refused colour types 0 and 3, and
// `src/render.ts` reads its pages through exactly that decoder. Shipping a "see
// what you built" command on top of it would have rebuilt #215's wall one step
// further along: green from `build`, refused by the picture. R04 walks the whole
// path a stranger walks, on the art the tools they own actually write.
//
// The rig deliberately mixes colour types — an indexed+tRNS `block.png` beside a
// truecolour+alpha `marker.png` — because one page of each is what proves the
// expansion happens per page rather than per file format.






// ---------------------------------------------------------------------------
// render --geometry (issue #864)
// ---------------------------------------------------------------------------












// ---------------------------------------------------------------------------
// the pose oracle: tools/pose_oracle.ts, held the way pose_floor is (issue #909)
// ---------------------------------------------------------------------------




// ---------------------------------------------------------------------------
// rigc's own core: src/core/, the second dumper (issue #925, step 2a of #380)
// ---------------------------------------------------------------------------

// Its own statement, so the suite lands as one hunk (the convention the
// slider-reader suite states at its imports).
import { CORE_CONSTRAINT_KINDS, readModel } from './src/core/index.ts';
import {
  inactiveHistoryProbe,
} from './tools/core_gate.ts';
// The core entry's Bézier evaluation (issue #1417), its own statement so CA12 lands as one hunk.
import { PHYSICS_DEFAULTS } from './src/core/constraints_physics.ts';
import {
  ADMITTED_CONSTRAINT_KINDS,
} from './src/core/constraints.ts';
// The per-skin view (issue #932), its own statements so the CN controls land as one hunk.
// The page UVs (issue #967), its own statements so the CU controls land as one hunk.
// The raw entry (issue #966), its own statements so the CR controls land as one hunk.
// Unposed bones and collapsed frames (issue #979), its own statements so the CC13, CC14, CC15 and CO20 controls land as one hunk.
// Cut 4c-5a of issue #1025: A10's looping walk on both sides (CO25, CO26).
// Issue #1049: a slider's physics keys under the step (CO31, CO32), its own statement so the controls land as one hunk.
// The routines that said they transcribed a runtime routine (issue #1015), its own statements so the CO21, CO22 and CO23 controls land as one hunk.

/** The constraint kinds no cut of construct 5 poses yet — what a skipped row names. */
const LATER_KINDS: readonly string[] = CORE_CONSTRAINT_KINDS.filter((k) => !ADMITTED_CONSTRAINT_KINDS.includes(k));
/** How a detail names what a skipped row declares: the later kinds, or that none is left (since issue #938's path cut, every kind is posed). */
const LATER_WORDS = LATER_KINDS.length === 0 ? 'a constraint of a later kind (none is left)' : `a ${LATER_KINDS.join(', ')} constraint`;

/**
 * What a core-suite control holding a corpus floor prints (issue #1004).
 *
 * Two states used to print the same FAIL: a corpus that is on the machine and
 * reaches nothing — a fault of the tree, since a construct no row uses is never
 * a pass — and a corpus that is not on the machine at all, which is the run's
 * state and which every other corpus suite reports as a HOLE by name. So the
 * verdict reads WHO is absent: a HOLE only when the corpus is (`hole` is the
 * note `treeRecipes` wrote) and every unmet probe is a floor only a corpus row
 * can clear. A floor unmet with the corpus present is a FAIL, and so is any
 * other probe whatever the corpus — a gallery row that reads DIFF is a fault on
 * every machine.
 */
function corpusCaseVerdict(probes: readonly string[], floors: ReadonlySet<string>, hole: string | null): CorpusCaseVerdict {
  if (probes.length === 0) return 'PASS';
  return hole !== null && probes.every((probe) => floors.has(probe)) ? 'HOLE' : 'FAIL';
}

/** The lines a core control prints for a HOLE: a `SKIP` gutter, never PASS or FAIL, then each floor and the sentence every corpus suite prints. */
function corpusHoleLines(name: string, probes: readonly string[]): string[] {
  return [
    `  SKIP  ${name}: not measured — every probe it left unmet needs a corpus row, and the example corpus is not on this machine`,
    ...probes.map((probe) => `          ${probe}`),
    '          run `bun run fetch-examples` and re-run this suite.',
    '          ⚠️ This is a HOLE in this run, not a pass — the gallery rows alone cannot reach what this control holds a corpus row to.',
  ];
}

/**
 * Every core control that went through `sayCorpus` in this run, with its verdict and whether the core suite found
 * the corpus absent — what `TY22` reads of the run it is part of. Recorded rather than re-read off the disk, so
 * `TY22` builds no path under `examples/` and does not enrol its own suite as a corpus reader in `TY20`.
 */
const CORE_CORPUS_CASES: Array<{ name: string; verdict: CorpusCaseVerdict; absent: boolean }> = [];

/** The functions that form the oracle's bone rows (`CO62`): `stepRows` rounds them, the two exports hand them out. */
const ROW_FORMING = new Set(['stepRows', 'posedBoneWorld', 'posedBoneRows']);
/** The modules a walk — batch, scan or live — steps through past its timelines (`CO62`). */
const WALK_MODULES = new Set(['src/core/raw.ts', 'src/core/track.ts', 'src/core/tracks.ts']);
/** The module the walk's bone poser lives in, and the sample's (`CO62`). */
const BONE_POSER_MODULE = 'src/core/animation.ts';

/**
 * The phrasings issue #1015's sixteen used to say a routine here copies a
 * runtime routine. A participle after an article ("a transcribed name") is an
 * adjective on a noun, not a claim about code, and is left out.
 */
const TRANSCRIPTION_CLAIMS: ReadonlyArray<RegExp> = [
  /(?<!\b(?:[Aa]n?|[Tt]he) )\b(?:[Tt]ranscrib(?:e|es|ed|ing)|TRANSCRIB(?:E|ES|ED|ING))\b/,
  /\b[Aa] transcription of\b/,
  /\bwritten (?:straight )?off\b/i,
  /\bline for line\b/i,
  /\bterm for term\b/i,
  /\bmirrors\b[^.]*\bexactly\b/i,
  /\bthe runtime's own predicate\b/i,
];

initializeSeededDraws();

/** The generator this one replaced, kept as `RG03`'s plant: the float64 product rounds past 2^53. */
function replacedLcg(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

/** The first draw (1-based) equal to an earlier one within `length` draws, or null — the probe `RG01` passes and `RG03` fails. */
function firstRepeatedDraw(draw: () => number, length: number): number | null {
  const seen = new Set<number>();
  for (let i = 1; i <= length; i++) {
    const v = draw();
    if (seen.has(v)) return i;
    seen.add(v);
  }
  return null;
}

/** The replaced map's first repeated draw from a seed (1-based), by Brent's cycle search on its states — no bound assumed. */
function replacedFirstRepeat(seed: number): { tail: number; period: number } {
  const step = (s: number): number => (s * 1103515245 + 12345) % 2147483648;
  let power = 1;
  let lambda = 1;
  let tortoise = step(seed);
  let hare = step(tortoise);
  while (tortoise !== hare) {
    if (power === lambda) {
      tortoise = hare;
      power *= 2;
      lambda = 0;
    }
    hare = step(hare);
    lambda += 1;
  }
  let t = step(seed);
  let h = step(seed);
  for (let i = 0; i < lambda; i++) h = step(h);
  let tail = 0;
  while (t !== h) {
    t = step(t);
    h = step(h);
    tail += 1;
  }
  return { tail, period: lambda };
}

/** xorshift32 from its definition in BigInt arithmetic — a second implementation sharing no code with the one above. */
function bigintXorshift(seed: number, shifts: readonly [bigint, bigint, bigint] = [13n, 17n, 5n]): () => number {
  const M = 0xffffffffn;
  let h = BigInt(seed) & M;
  h ^= h >> 16n;
  h = (h * 0x85ebca6bn) & M;
  h ^= h >> 13n;
  h = (h * 0xc2b2ae35n) & M;
  h ^= h >> 16n;
  let x = h;
  return () => {
    x = (x ^ (x << shifts[0])) & M;
    x = x ^ (x >> shifts[1]);
    x = (x ^ (x << shifts[2])) & M;
    return Number(x) / 4294967296;
  };
}

/** `n` draws as their float64 bytes. */
function drawBytes(draw: () => number, n: number): Buffer {
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = draw();
  return Buffer.from(out.buffer);
}

/**
 * The generator's own suite (issue #952). Registered after every suite that
 * draws, so `RG01` reads the draws the run actually took; a partial run that
 * ran none of them prints `RG01` as a SKIP and a HOLE.
 */
function runSeededRandomSuite(): number {
  console.log('\n── seeded-random: every random population draws from xorshift32, whose period exceeds every population (issue #952) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const bySeed = new Map<number, { instances: number; draws: number; most: number }>();
  for (const r of SEEDED_DRAWS) {
    const was = bySeed.get(r.seed) ?? { instances: 0, draws: 0, most: 0 };
    bySeed.set(r.seed, { instances: was.instances + 1, draws: was.draws + r.draws, most: Math.max(was.most, r.draws) });
  }
  const seeds = [...bySeed.keys()].sort((a, b) => a - b);
  // Each seed in use is drawn past both what the run took from it and the replaced map's first repeat from it.
  const reach = new Map(seeds.map((s) => {
    const old = replacedFirstRepeat(s);
    return [s, { length: Math.max(bySeed.get(s)?.most ?? 0, old.tail + old.period + 1), old }] as const;
  }));

  // --- RG01: every seed the run drew from, drawn past the old period and past its use, repeats nothing --
  if (seeds.length === 0) {
    console.log('  SKIP  RG01 did not run: no suite in this run drew from seededRandom (name core or deform-core beside seeded-random in --only).');
    console.log('          ⚠️ This is a HOLE in this run, not a pass — that no population re-drew its own sequence was not measured here.');
  } else {
    const probes: string[] = [];
    let longest = { seed: 0, draws: 0 };
    let total = 0;
    let probed = 0;
    for (const s of seeds) {
      const use = bySeed.get(s);
      const r = reach.get(s);
      if (use === undefined || r === undefined) continue;
      total += use.draws;
      if (use.most > longest.draws) longest = { seed: s, draws: use.most };
      if (use.most >= XORSHIFT32_PERIOD) probes.push(`seed ${s}: one generator drew ${use.most} times, not below the period ${XORSHIFT32_PERIOD}`);
      const at = firstRepeatedDraw(unrecordedRandom(s), r.length);
      probed += r.length;
      if (at !== null) probes.push(`seed ${s}: draw ${at} of ${r.length} repeats an earlier one`);
    }
    const ok = probes.length === 0;
    say(
      'RG01_EVERY_SEED_THE_RUN_DREW_FROM_REPEATS_NOTHING_PAST_THE_OLD_PERIOD_AND_ITS_OWN_USE',
      ok,
      probeDetail(ok, probes, `${SEEDED_DRAWS.length} generator(s) over ${seeds.length} seed(s) took ${total} draws this run, the most from one generator ${longest.draws} (seed ${longest.seed}); each seed drawn afresh to the larger of its own use and the replaced map's first repeat from it — ${probed} draws in all — and not one draw equals an earlier one of its seed; the period is ${XORSHIFT32_PERIOD}`),
      'issue #952: the replaced generator fell into one cycle of 10,466 states from every seed, so a population drawing more re-drew itself and counted the same rig more than once. Read off the generators the run made, not off a list of seeds kept beside them',
    );
  }

  // --- RG02: one seed is one sequence — two generators, and a second implementation, byte for byte --
  {
    const probes: string[] = [];
    const REFERENCE_DRAWS = 4096;
    // A seed's reach by the rule `reach` applies: the run's own use of it, else the replaced map's first repeat from it.
    const reachOf = (s: number): number => {
      const known = reach.get(s)?.length;
      if (known !== undefined) return known;
      const old = replacedFirstRepeat(s);
      return old.tail + old.period + 1;
    };
    // Issue #998: a seed whose reach is below the reference length was drawn over fewer draws than the reference
    // and read as a disagreement that did not exist. The first such seed from 1 is found here rather than typed,
    // and compared like every other seed — it has to read green.
    let short = 1;
    while (reachOf(short) >= REFERENCE_DRAWS) short += 1;
    const fixed = [1, short, XORSHIFT32_PERIOD];
    const all = [...new Set([...fixed, ...seeds])].sort((a, b) => a - b);
    // Every seed is drawn over the larger of its reach and the reference length, and its BigInt twin over the same
    // count: the first REFERENCE_DRAWS of every seed are compared however short its reach, and so is every draw
    // its reach carries past them.
    const drawn = (s: number): number => Math.max(reachOf(s), REFERENCE_DRAWS);
    const differs = (bytes: Buffer, twin: () => number): boolean => !bytes.equals(drawBytes(twin, bytes.length / 8));
    let compared = 0;
    let longest = { seed: 0, n: 0 };
    for (const s of all) {
      const n = drawn(s);
      const a = drawBytes(unrecordedRandom(s), n);
      const b = drawBytes(unrecordedRandom(s), n);
      if (!a.equals(b)) probes.push(`seed ${s}: two generators differ within ${n} draws`);
      if (differs(a, bigintXorshift(s))) probes.push(`seed ${s}: the BigInt implementation differs within ${n} draws`);
      compared += n;
      if (n > longest.n) longest = { seed: s, n };
    }
    // The plants: each must disagree, or the comparison measures nothing where it claims to.
    // The reference with one shift changed.
    const plantedShift = drawBytes(bigintXorshift(1, [12n, 17n, 5n]), REFERENCE_DRAWS);
    const planted = plantedShift.equals(drawBytes(unrecordedRandom(1), REFERENCE_DRAWS));
    if (planted) probes.push('the BigInt reference with shift 13 made 12 still agrees with the generator');
    // The twin wrong at one draw alone, halved there.
    const wrongAt = (twin: () => number, at: number): (() => number) => {
      let i = 0;
      return () => {
        i += 1;
        const v = twin();
        return i === at ? v / 2 : v;
      };
    };
    // Past the short seed's own reach, at the last reference draw — what comparing over the reach alone would miss.
    const shortReach = reachOf(short);
    if (!differs(drawBytes(unrecordedRandom(short), drawn(short)), wrongAt(bigintXorshift(short), REFERENCE_DRAWS))) {
      probes.push(`seed ${short} (reach ${shortReach}): the BigInt twin wrong at draw ${REFERENCE_DRAWS} alone still agrees`);
    }
    // Past the reference length, at the last draw of the longest reach — what comparing over the reference alone would miss.
    if (longest.n <= REFERENCE_DRAWS) {
      probes.push(`no seed reaches past ${REFERENCE_DRAWS} draws, so a disagreement beyond them could not be planted`);
    } else if (!differs(drawBytes(unrecordedRandom(longest.seed), longest.n), wrongAt(bigintXorshift(longest.seed), longest.n))) {
      probes.push(`seed ${longest.seed}: the BigInt twin wrong at draw ${longest.n} alone, its last, still agrees`);
    }
    const ok = probes.length === 0;
    say(
      'RG02_ONE_SEED_IS_ONE_SEQUENCE_BYTE_FOR_BYTE_AND_A_SECOND_IMPLEMENTATION_AGREES',
      ok,
      probeDetail(ok, probes, `${all.length} seed(s) — 1, ${short} (the first whose reach, ${shortReach} draws, is below ${REFERENCE_DRAWS}), ${XORSHIFT32_PERIOD} and every seed this run drew from — each drawn twice to the same float64 bytes over the larger of its reach and ${REFERENCE_DRAWS}, ${compared} draws in all, and every one of them equal to a BigInt implementation written from the definition; that implementation disagrees with its first shift 12 instead of 13, wrong at draw ${REFERENCE_DRAWS} of seed ${short} alone, and wrong at draw ${longest.n} of seed ${longest.seed} alone`),
      'determinism is a contract (A18\'s rule for the selftest\'s own inputs): the same seed has to be the same population on every machine, and a 32-bit integer step whose draw is exact in a double is what makes that true; the BigInt twin shares no operator with it',
    );
  }

  // --- RG03: the plant — the replaced map, under RG01's probe, repeats on every seed --
  {
    const probes: string[] = [];
    const checked = seeds.length > 0 ? seeds : [1, 7, 9381, 12345];
    const cycles = new Set<number>();
    let earliest = { seed: 0, at: Number.POSITIVE_INFINITY };
    let latest = { seed: 0, at: 0 };
    for (const s of checked) {
      const old = reach.get(s)?.old ?? replacedFirstRepeat(s);
      const length = reach.get(s)?.length ?? old.tail + old.period + 1;
      const at = firstRepeatedDraw(replacedLcg(s), length);
      cycles.add(old.period);
      if (at === null) probes.push(`seed ${s}: the replaced map repeated nothing within ${length} draws`);
      else {
        if (at !== old.tail + old.period + 1) probes.push(`seed ${s}: the probe found the repeat at draw ${at}, the cycle search at ${old.tail + old.period + 1}`);
        if (at < earliest.at) earliest = { seed: s, at };
        if (at > latest.at) latest = { seed: s, at };
      }
    }
    const ok = probes.length === 0;
    say(
      'RG03_THE_REPLACED_GENERATOR_REPEATS_UNDER_THE_SAME_PROBE_ON_EVERY_SEED',
      ok,
      probeDetail(ok, probes, `the replaced \`(s * 1103515245 + 12345) % 2^31\` in doubles, over ${checked.length} seed(s): each repeats at the draw the cycle search predicts, from draw ${earliest.at} (seed ${earliest.seed}) to draw ${latest.at} (seed ${latest.seed}), onto cycle length(s) ${[...cycles].sort((a, b) => a - b).join(', ')} — the probe RG01 passes is red on it`),
      'a gate nobody has seen fail is not a gate: RG01\'s probe is only worth its green if it goes red on the generator the card measured, at the draw a second method (Brent\'s cycle search) predicts',
    );
  }

  // --- RG04: a seed that is not a 32-bit nonzero integer is refused by name --
  {
    const probes: string[] = [];
    const refusals: string[] = [];
    for (const s of [0, -1, 1.5, 2 ** 32, Number.NaN]) {
      try {
        unrecordedRandom(s);
        probes.push(`seed ${s} was accepted`);
      } catch (err) {
        const message = (err as Error).message;
        if (!message.startsWith(`seededRandom: seed ${s} is not an integer from 1 to ${XORSHIFT32_PERIOD}`)) probes.push(`seed ${s} refused as "${message}"`);
        else refusals.push(String(s));
      }
    }
    for (const s of [1, XORSHIFT32_PERIOD]) {
      try {
        const v = unrecordedRandom(s)();
        if (!(v > 0 && v < 1)) probes.push(`seed ${s}'s first draw is ${v}, not in (0, 1)`);
      } catch (err) {
        probes.push(`seed ${s} was refused: ${(err as Error).message}`);
      }
    }
    const ok = probes.length === 0;
    say(
      'RG04_A_SEED_THAT_IS_NOT_A_NONZERO_32_BIT_INTEGER_IS_REFUSED_BY_NAME',
      ok,
      probeDetail(ok, probes, `seeds ${refusals.join(', ')} each refused naming the seed and the range; 1 and ${XORSHIFT32_PERIOD}, the range's ends, accepted with a first draw inside (0, 1)`),
      'never invent a value: seed 0 would be a generator drawing 0 for ever, and a seed past 32 bits would silently be another seed — both are refused by name rather than mapped to something nearby',
    );
  }
  return bad;
}

/** The core suite: `src/core/`'s reader and setup pose, the second dumper in `tools/pose_oracle.ts`, compare's absences, the gate's instrument and the tree rule. */
// ---------------------------------------------------------------------------
// the additive probe's seeded population (issue #1025, cut 4c-5) — CO27, CO28
// ---------------------------------------------------------------------------

// Its own statements, so the section lands as one hunk.

/** The seeded skeleton's one atlas page: a region per attachment, a frame per step of the series. */
const ADDITIVE_SEED_ATLAS = ['seed.png', 'size: 256, 256', 'filter: Linear, Linear', ...['ra', 'rb', 'mm', 'mw', 'rn', 'rc', 'sq_0', 'sq_1', 'sq_2', 'mm2', 'mk'].flatMap((name, i) => [name, `bounds: ${20 * i}, 0, 20, 20`]), ''].join('\n');

// ---------------------------------------------------------------------------
// no skin set (issue #1051) — CO29, CO30
// ---------------------------------------------------------------------------

// Its own statements, so the section lands as one hunk.

/** The seeded no-skin skeletons' one atlas page: ten 20-pixel regions. */
const NOSKIN_SEED_ATLAS = ['noskin.png', 'size: 200, 20', 'filter: Linear, Linear', ...Array.from({ length: 10 }, (_v, i) => [`r${i}`, `bounds: ${20 * i}, 0, 20, 20`]).flat(), ''].join('\n');

import { initializeCoreSuite, runCoreSuite, sliderCombinationFixture, type CorpusCaseVerdict } from './selftest/suites/core.ts';
import { coreUnitLists, coreUnitNames, type CoreUnitChild, type CoreUnitInput, type CoreUnitName, type CoreUnitResult } from './selftest/support/core-unit.ts';

// ---------------------------------------------------------------------------
// core's units (issue #1133) — the posing-heavy controls run up to --jobs at once
// ---------------------------------------------------------------------------

/**
 * The `core` controls that run as units at `--jobs` above 1 (issue #1133), in
 * the order the suite prints them. A name joined by `+` is a group: controls
 * that read the same suite-level objects — a population built once above the
 * first, its clean walks, its spine-core dumps — so they run in one process,
 * the objects built there and nowhere else.
 *
 * ⚡ Chosen by measurement, not by family: each holds at least half a second
 * of the suite on its own (or as its group) and reads nothing a control kept
 * in the parent writes. Kept in the parent, and why:
 * - every control that READS one of `CORE_UNIT_LISTS` (CC11, CQ11, CK11, CP11,
 *   CD12, CR10, CR11, CR13, CR14, CR15, CR16) — the list at its position is
 *   what every control above it pushed, which no unit can know when the batch
 *   starts;
 * - every control above the corpus build (CO01–CO05, CO21–CO24): the batch
 *   starts once the build its units read exists;
 * - the rest, which are cheaper than a unit process's own load.
 *
 * 🔒 Whatever `--jobs`, the suite prints the same text and leaves the same run
 * state: a unit prints nothing to this process, and the parent prints each
 * unit's lines and applies its shares at that control's own position, in the
 * sequential order (`unit` in `runCoreSuite`). `CO41` holds the lines, `CO42`
 * the corpus cases' order.
 */
const CORE_UNITS = coreUnitNames();
/**
 * The order a batch's workers claim units in (`coreUnitBatch`): heaviest first,
 * by each unit's seconds in the suite's own process, measured 2026-10-04 on
 * one machine. Scheduling only — a stale order moves when a unit finishes and
 * never what the suite prints (`CO41`) — and `CO41` holds it to be `CORE_UNITS`
 * exactly, each once.
 */
const CORE_UNITS_HEAVIEST_FIRST: CoreUnitName[] = [
  'CO31+CO32', 'CO25+CO26', 'CO27', 'CD11', 'CO08', 'CO29+CO30', 'CA08', 'CU04', 'CR06', 'CD06', 'CK09', 'CO14',
  'CO18', 'CL04', 'CA06', 'CP10', 'CY01', 'CC10', 'CK15', 'CO19', 'CC13', 'CR12', 'CC09', 'CK07', 'CQ10', 'CO53+CO54+CO55', 'CO56+CO57', 'CO64',
];

/**
 * The suite-local lists of probe documents controls push onto and later
 * controls read (`drewTheSame`, the HOLE coverage). A unit's pushes are one of
 * its shares: handed back as strings and appended at its position.
 */
const CORE_UNIT_LISTS = coreUnitLists();
/** One core unit's work, in whichever process holds it: the suite run for that unit alone. */
function coreUnitWork(input: CoreUnitInput): CoreUnitResult {
  const child: CoreUnitChild = { input, result: null };
  runCoreSuite(child);
  if (child.result === null) throw new Error(`selftest --unit: the core suite reached no unit named ${JSON.stringify(input.unit)}`);
  return child.result;
}

/**
 * Every leaf where `x` and `y` differ by `Object.is`, by path — PK105's
 * comparison, at module level so a batch can hold its input to the trip: a
 * value JSON flattens (`-0`, `NaN`, `±Infinity`, `undefined` in an array)
 * would reach the unit as another value and the unit would print a verdict
 * about another input.
 */
function sameLeaves(x: unknown, y: unknown, at: string, out: string[] = []): string[] {
  if (typeof x === 'object' && x !== null && typeof y === 'object' && y !== null) {
    const keys = [...new Set([...Object.keys(x), ...Object.keys(y)])].sort();
    for (const key of keys) sameLeaves((x as Record<string, unknown>)[key], (y as Record<string, unknown>)[key], `${at}.${key}`, out);
  } else if (!Object.is(x, y)) {
    const spell = (v: unknown): string => (Object.is(v, -0) ? '-0' : String(v));
    out.push(`${at}: ${spell(x)} against ${spell(y)}`);
  }
  return out;
}

/**
 * The core units `inputs` names, run in `--unit` processes, and their results
 * in the inputs' order (issue #1133). Refuses by name an input JSON would not
 * carry back as itself.
 *
 * `jobs` 1 is one process per unit, one after another — what `CO41` holds a
 * unit's lines against. Above it, `min(jobs, units)` workers run at once
 * through `inParallel`, each claiming the next unclaimed unit, heaviest first
 * (`CORE_UNITS_HEAVIEST_FIRST`), until none is left — so a lane is busy until
 * the batch is done, whichever units are heavy on the machine that runs it.
 *
 * ⚡ Why a worker takes several units rather than a process per unit, measured
 * on one shared machine: a unit is slower out of the suite's process than in
 * it — CO08 alone in a fresh process took 6.4–6.9 s, the same control in place
 * 4.1 s — so a process per unit pays that on every unit, and a worker pays it
 * on fewer. Even in a worker a unit ran 1.3–2.4 times its seconds in place
 * (116 s of units against 70 s, the same 25 units, adjacent runs).
 *
 * 🔒 Which worker ran a unit decides nothing it hands back: each unit is the
 * suite run anew for that unit alone (`coreUnitWork`), its shares taken as the
 * difference across it, so a unit sharing a process with another reads what
 * it reads alone — `CO41` compares a unit run alone to the batch's, to every
 * leaf. With `RIGC_UNIT_PEAKS` each unit's seconds and its worker's peak RSS
 * after it are appended to that file, beside the workers' own lines.
 *
 * 🧹 Nor its memory (issue #1394): a worker collects its heap after every
 * unit (`coreUnitWorker`), so the garbage one unit leaves is reused by the
 * next rather than stacked under it. Without that a worker's peak — the figure
 * `TY40` holds — was the sum of whatever its claims happened to leave
 * uncollected, and the claims follow the clock: on one linux machine at
 * `--jobs 4`, the same tree read 705–981 MB over five runs with nothing else
 * on it and 765–877 over five run five at once, the top set each time by
 * whichever worker drew `CD06` beside a run of lighter units (the reading
 * after `CC09` alone moved +10 MB in one run and +126 in another). Collected,
 * the same ten read 674–797 and 688–732: the figure is the heaviest unit's
 * own (`CO25+CO26`, a worker to itself, or `CD06`). What a unit RETAINS is not
 * garbage and still stacks — that is the growth the ceiling is for: 250 MiB
 * held past `CD06`, planted by hand, read 1,111 MB alone and 1,096 and 1,228
 * beside four other runs, red each time against the same bound.
 */
function coreUnitBatch(inputs: readonly CoreUnitInput[], jobs: number): CoreUnitResult[] {
  for (const input of inputs.slice(0, 1)) {
    const faults = sameLeaves(input, JSON.parse(JSON.stringify(input)) as unknown, 'input');
    if (faults.length > 0) throw new Error(`a core unit's input does not survive JSON, so a unit would read another value: ${faults.slice(0, 5).join('; ')}`);
  }
  if (jobs === 1 || inputs.length <= 1) return unitValues(inputs.map((input): SelftestUnitSpec => ({ kind: 'core', input })), 1) as CoreUnitResult[];
  const names = inputs.map((input) => input.unit);
  const claimOrder = CORE_UNITS_HEAVIEST_FIRST.filter((name) => names.includes(name));
  for (const name of names) if (!claimOrder.includes(name)) claimOrder.push(name);
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-selftest-core-units-'));
  try {
    const worker: SelftestUnitSpec = { kind: 'core-worker', dir, shared: inputs[0], units: claimOrder };
    const taken = UNIT_PEAKS_TAKEN.length;
    const workers = unitValues(Array.from({ length: Math.min(jobs, inputs.length) }, () => worker), jobs) as CoreWorkerRun[][];
    // Issue #1143: a worker is the child the driver measured, and what the
    // suite line should name is the core unit, so each worker's peak is
    // renamed for the unit it was running when its own peak was first reached
    // — the reading after which it never rose again. That names where the
    // mark was SET; the units before it contributed what the worker kept.
    workers.forEach((runs, w) => {
      const label = `core worker ${w + 1} of ${workers.length}`;
      const peak = UNIT_PEAKS_TAKEN.slice(taken).find((p) => p.label === label);
      const read = runs.filter((run): run is CoreWorkerRun & { maxRss: number } => run.maxRss !== null);
      const top = Math.max(0, ...read.map((run) => run.maxRss));
      const setter = read.find((run) => run.maxRss === top);
      if (peak !== undefined && setter !== undefined) peak.label = `${setter.unit} in ${label}`;
    });
    const peaks = process.env.RIGC_UNIT_PEAKS;
    if (peaks !== undefined && peaks !== '') {
      workers.forEach((runs, w) => {
        for (const run of runs) appendFileSync(peaks, `${JSON.stringify({ jobs, worker: w, of: workers.length, unit: run.unit, maxRss: run.maxRss, seconds: run.seconds })}\n`);
      });
    }
    return names.map((name) => {
      const path = join(dir, `result-${name}.json`);
      if (!existsSync(path)) throw new Error(`selftest --unit: no core worker handed back unit ${name}`);
      return JSON.parse(readFileSync(path, 'utf8')) as CoreUnitResult;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** What a core worker ran: each unit it claimed, its seconds, and the worker's peak RSS after it, in bytes (`null` where `maxRssScale` could not read the unit). */
interface CoreWorkerRun {
  unit: CoreUnitName;
  seconds: number;
  maxRss: number | null;
}

/** One worker of a core batch (issue #1133): it claims units in `units`' order until none is left, and writes each one's result beside the claims. */
function coreUnitWorker(spec: { dir: string; shared: CoreUnitInput; units: CoreUnitName[] }): CoreWorkerRun[] {
  const ran: CoreWorkerRun[] = [];
  for (const name of spec.units) {
    try {
      // The claim: created only if absent, so exactly one worker runs each unit.
      writeFileSync(join(spec.dir, `claim-${name}`), '', { flag: 'wx' });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') continue;
      throw err;
    }
    const began = performance.now();
    const result = coreUnitWork({ ...spec.shared, unit: name });
    writeFileSync(join(spec.dir, `result-${name}.json`), JSON.stringify(result));
    // Issue #1394: the next unit starts on a collected heap, so this worker's peak is a unit's and not its claims' (see `coreUnitBatch`).
    Bun.gc(true);
    const raw = PROCESS_RESOURCE_USAGE === null ? null : PROCESS_RESOURCE_USAGE().maxRSS;
    const scale = raw === null ? null : maxRssScale(raw, process.memoryUsage().rss);
    ran.push({ unit: name, seconds: (performance.now() - began) / 1000, maxRss: raw === null || scale === null ? null : raw * scale });
  }
  return ran;
}

/** The order the corpus controls print in, read off `runCoreSuite`'s `sayCorpus` calls in source order (`CO42`). */
function corpusControlOrder(sources: TallyHarnessSources): string[] {
  const fn = findTallySuiteFunction(sources, 'runCoreSuite');
  const names: string[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'sayCorpus' && n.arguments.length > 0 && ts.isStringLiteral(n.arguments[0])) names.push(n.arguments[0].text);
    ts.forEachChild(n, visit);
  };
  if (fn?.body !== undefined) visit(fn.body);
  return names;
}

/** Keep the runner fixed and vary only the module that owns the core suite. */
function coreSuiteSourcePlant(body: string): TallyHarnessSources {
  return new Map([
    ['selftest.ts', "import { runCoreSuite } from './selftest/suites/core.ts';\nfunction main() { tally.of('core', runCoreSuite); }\n"],
    ['selftest/suites/core.ts', `export function runCoreSuite() {\n  {\n${body}\n  }\n}\n`],
  ]);
}

/** What `TY22`'s live half reads of the core's corpus cases: how many, and each verdict's count with the HOLEs named. */
function coreCorpusReading(cases: ReadonlyArray<{ name: string; verdict: CorpusCaseVerdict }>): string {
  const holes = cases.filter((c) => c.verdict === 'HOLE').map((c) => c.name.split('_')[0]);
  return (
    `${cases.length} core control(s) hold a corpus floor, ` +
    `${cases.filter((c) => c.verdict === 'PASS').length} PASS, ${cases.filter((c) => c.verdict === 'FAIL').length} FAIL, ` +
    `${holes.length} HOLE${holes.length > 0 ? ` [${holes.join(', ')}]` : ''}`
  );
}

// ---------------------------------------------------------------------------
// the deform survey through rigc's own core (issue #969, step 3e of #380) — band DM
// ---------------------------------------------------------------------------

// Its own statements, so the suite lands as one hunk.






// ---------------------------------------------------------------------------
// the byte-identity instrument: tools/emit_hashes.ts (issue #914, step 1a of #380)
// ---------------------------------------------------------------------------














// ---------------------------------------------------------------------------
// render --preroll (issue #1684)
// ---------------------------------------------------------------------------




// ---------------------------------------------------------------------------
// render's physics line (issue #1467)
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// sheet — deterministic sprite sheets from core render (issue #1560)
// ---------------------------------------------------------------------------






// ---------------------------------------------------------------------------
// ingest — build(ingest(build(spec))) is the file it was read from (issue #569)
// ---------------------------------------------------------------------------
//
// ⭐ **A different instrument from every other suite in this file.** Everything
// else here compares rigc to rigc: the compiler against the validator, one
// compile against a second (`A18`), an emitted number against an assertion
// somebody wrote. This compares an emitted file against **the file it was read
// from**, which is the only reference of that kind the tree has — and the memo
// behind #569 is decisive that the contract finds things nothing else does: two
// `build` defects that 42 assertions, this suite and an editor round trip had
// all passed over.
//
// The claim, stated so it can be wrong: for every rig this repository builds,
// `build(ingest(A))` writes a `skeleton.json` **byte for byte identical** to `A`,
// and a `skeleton.atlas` equal to `A`'s **as a multiset of region blocks**. The
// second half is weaker than the first on purpose and the reason is measured
// below: the ORDER the pages come out in is not in the skeleton.
//
// 🚨 Both halves are run, because they are two different code paths and the
// weaker-looking one covers what the stronger one cannot. `--atlas-in` re-emits
// the pack it was handed, so the atlas comes back identical for free and the
// texture side of `ingest` is never exercised; the loose rebuild resolves every
// attachment against a PNG by the name `ingest` derived for it, which is where
// the `path`/`image` inversion either works or quietly points somewhere else.
































// ---------------------------------------------------------------------------
// the run's own tally of itself (issue #439)
// ---------------------------------------------------------------------------
//
// The summary at the end of this file used to restate every suite's size by
// hand, twice: once as `substantive += 24`, the floor, and once as "29
// deform-winding controls", the prose beside it. Both were stale at once and
// disagreed with each other and with the suite, which had printed 34 lines.
// That was the third count in this summary found stale, and it is the defect
// `CUR07`, `CUR08` and `GT01`–`GT05` closed on every other surface this
// repository has: **the repository states something about itself and nothing
// derives it.**
//
// ⭐ And the `DW` pair was not the extent of it. Wrapping the calls and reading
// the counts back put a number on the drift for the first time: **18 of the 47
// hand-written floor increments were wrong**, the summed floor stood at 435
// against a run of 551, and one suite — `runLoopSeamSuite` — had no increment at
// all, so its four cases had never counted toward the floor in any run.
//
// So nothing below is stated. Every suite call is wrapped, the case lines it
// prints are counted as it prints them, and the summary asks the tally for the
// number instead of carrying one. Adding a case to a wrapped suite needs no
// edit here at all — 34 of the summary's figures are now read off the run. The
// four that are not are marked `#439` where they sit, because each disagrees
// with what its suite printed and deciding them is a ruling, not a refactor.
//
// ⚠️ The floor is the sharper half, and it is one floor per suite, never one on
// their sum. It exists so a run where nothing substantive executed exits 2
// rather than printing green — and a total that still clears its floor hides a
// suite that went to zero, which is the exact failure it is there for. `GT01`
// splits its floors per rule for the same reason. A floor five cases below the
// truth still fires, so the old drift was silent, but silent in the direction
// of weakening the only thing standing between a vacuous run and a green one.
//
// 🔒 And the derivation is asserted before any number is read off it. A scanner
// that stops matching goes quiet, not red: if a suite began printing its cases
// under a gutter word this file does not know, every one of them would fall out
// of the count and the run would still be green. `tallyFaults` refuses an
// unrecognised gutter word, a run whose scan matched nothing at all, a suite
// whose section printed no verdict, a suite that opened a section and said
// nothing, and case lines printed outside every tallied suite — which is what a
// suite call nobody wrapped looks like.

/**
 * The gutter words a case line reports under, and what each means to the tally.
 *
 * Measured rather than assumed: these are the only words this file prints at a
 * two-space indent, and `TY07` refuses any other rather than counting past it.
 * `PASS` and `FAIL` are a case that looked at something; `SKIP` and `INFO` are a
 * suite saying it did not run, which is a HOLE and never a pass, so they are
 * seen and deliberately not counted. (`HOLE` itself is only ever printed in the
 * detail gutter, ten spaces in, so it is not listed here — a branch nothing
 * reaches is not a control.)
 */
const VERDICT_GUTTER: readonly string[] = ['PASS', 'FAIL'];
const QUIET_GUTTER: readonly string[] = ['SKIP', 'INFO'];
/**
 * The verdict word a FAILING case prints under, of the two in `VERDICT_GUTTER`.
 *
 * Named rather than spelled at the one place that needs the distinction, and
 * `TY01` holds it to the line `reportCase` actually emits — the same two-sided
 * reason the gutter scan itself is held there: a case line that moved to a
 * different word would take this count down without going red.
 */
const FAIL_GUTTER = 'FAIL';

/** The gutter word a printed line reports under, or null when it is not a case line. */
function gutterWord(line: string): string | null {
  const match = /^ {2}([A-Z]+)(?: |$)/.exec(line);
  return match === null ? null : match[1];
}

/**
 * The control a case line names, or null where the line names none — a `SKIP`
 * whose gutter is followed by a sentence rather than a name.
 *
 * Read off the same line `gutterWord` reads, and for the same reason: the name
 * a reader greps for is the one the run PRINTED, so anything holding codes to
 * each other has to take them from there rather than from a table of them.
 */
function caseName(line: string): string | null {
  const match = /^ {2}[A-Z]+ {2}(\S+)/.exec(line);
  return match === null ? null : match[1].replace(/:$/, '');
}

/**
 * The CODE at the head of a control's name — its leading letters and the digits
 * after them — or null for a name that carries none.
 *
 * `CONTROL_PRISTINE_IS_GREEN` and `GALLERY_EXAMPLE_IS_GREEN` carry none on
 * purpose: they are roles rather than codes, several suites print them, and a
 * reader chasing one of those reads the suite heading above it. A code is the
 * thing a reader greps for ON ITS OWN, which is why it is the thing that has to
 * be unique.
 */
function codeOf(name: string): string | null {
  const match = /^([A-Za-z]+\d[A-Za-z0-9]*)_/.exec(name);
  return match === null ? null : match[1];
}

/**
 * One control's name, with the SUBJECT a parameterised suite appends removed.
 *
 * `IG00_THE_REBUILT_SKELETON_IS_THE_FILE_IT_WAS_READ_FROM[flex]` is ONE control
 * measured on one of twelve data, not twelve controls sharing a code, and the
 * bracket is how this file already says so. Reading it as part of the name would
 * make `IG00` a collision with itself, which is the shape a checker that agrees
 * with its own convention has: it would then need a list of suites to except,
 * and the list is the defect.
 */
function controlOf(name: string): string {
  return name.replace(/\[[^\]]*\]$/, '');
}

/** The letters a code opens with, folded, and the number after them. */
function splitCode(code: string): { prefix: string; number: number } | null {
  const match = /^([A-Za-z]+)(\d+)/.exec(code);
  return match === null ? null : { prefix: match[1].toLowerCase(), number: Number(match[2]) };
}

/**
 * Codes that more than one control answers to, each named with both controls
 * and the suites that print them (issue #584).
 *
 * The join is on the code because that is what a red line gives a reader and
 * what every document that cites one of these writes down. Nothing in this file
 * asserted it until #584: the tally counts case lines per suite and never looks
 * at what they are called, so `R01`, `P01`, `B01`, `PS01`, `T01`, `M24` and
 * thirty-two more named two controls each through a green run and an unmoved
 * summary.
 */
function codeCollisions(blocks: readonly SuiteBlock[]): string[] {
  const byCode = new Map<string, Map<string, Set<string>>>();
  for (const block of blocks) {
    for (const name of block.names) {
      const code = codeOf(name);
      if (code === null) continue;
      if (!byCode.has(code)) byCode.set(code, new Map());
      const controls = byCode.get(code)!;
      const control = controlOf(name);
      if (!controls.has(control)) controls.set(control, new Set());
      controls.get(control)!.add(block.key);
    }
  }
  const faults: string[] = [];
  for (const [code, controls] of [...byCode].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (controls.size < 2) continue;
    faults.push(
      `${code} is the code of ${controls.size} controls: ` +
        [...controls].map(([control, keys]) => `"${control}" in ${[...keys].sort().join('/')}`).join(' and '),
    );
  }
  return faults;
}

/**
 * Prefixes whose LOWEST number is minted by more than one suite (issue #584).
 *
 * ⭐ This is deliberately not *"one prefix, one suite"*, which the card asked
 * for and which this tree refuses for a correct reason: `M` spans three fixture
 * profiles and `MR` three mesh suites as ONE numbering authority, with the
 * numbers running on across the brackets rather than restarting. Splitting those
 * would be renaming a namespace that is not broken, and the rule would need a
 * table of exceptions to leave them alone — the table this file exists to refuse.
 *
 * 🔒 What separates the two shapes is where the numbering STARTS. One authority
 * opens a prefix once and everything after it continues; two authorities each
 * open at 01, which is why every collision #584 found is a pair of suites that
 * both minted the first number. So this asks the precondition rather than the
 * symptom: it fires the moment a second suite opens a prefix somebody already
 * opened, which is BEFORE the two namespaces have grown far enough to clash and
 * before any document has cited the ambiguous code.
 *
 * ⚠️ It is not a weaker `codeCollisions` and neither implies the other. A second
 * authority starting at 20 under a prefix that opens at 01 passes here and is
 * caught there as soon as it overlaps; two suites opening at 01 and staying
 * disjoint — 01-05 against 01 alone — is caught here and nowhere else.
 */
function prefixOpeningCollisions(blocks: readonly SuiteBlock[]): string[] {
  const byPrefix = new Map<string, Map<number, Set<string>>>();
  for (const block of blocks) {
    for (const name of block.names) {
      const code = codeOf(name);
      const split = code === null ? null : splitCode(code);
      if (split === null) continue;
      if (!byPrefix.has(split.prefix)) byPrefix.set(split.prefix, new Map());
      const numbers = byPrefix.get(split.prefix)!;
      if (!numbers.has(split.number)) numbers.set(split.number, new Set());
      numbers.get(split.number)!.add(block.key);
    }
  }
  const faults: string[] = [];
  for (const [prefix, numbers] of [...byPrefix].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const opening = Math.min(...numbers.keys());
    const keys = [...numbers.get(opening)!].sort();
    if (keys.length < 2) continue;
    faults.push(
      `prefix "${prefix.toUpperCase()}" is opened at ${String(opening).padStart(2, '0')} by ${keys.length} suites ` +
        `(${keys.join(', ')}), so each is numbering it from the start and they collide as soon as both grow`,
    );
  }
  return faults;
}

/**
 * The line a timed tally prints after each suite it called (issue #1116), and
 * the pattern `observe` reads it back with.
 *
 * Lower-case `suite` at the two-space indent on purpose: `gutterWord` reads an
 * upper-case word there as a case line, so this line can never be counted as
 * one, and `TY23` holds that it is not.
 */
const DURATION_LINE =
  /^ {2}suite (.+): (\d+) case line\(s\), (\d+\.\d) s(?:, rss (\d+) MB \(([+-]\d+) MB\)(?:, heap (\d+) MB \(([+-]\d+) MB\), ext (\d+) MB)?(?:, children high-water (\d+) MB \((.+)\))?)?$/;

/**
 * What the process held after one suite and how far the suite moved it, in
 * whole megabytes: the resident set (issue #1116), and the JS heap and the
 * external buffers after a forced collection (issue #1121). The heap figures
 * are absent on a line that does not carry them, which `durationFaults` names.
 *
 * ⚠️ Why the heap beside the RSS: the RSS is what the machine pays, but it
 * cannot tell an object the suite still references from a page the allocator
 * kept after the object died — and measured on Bun 1.3.11, freed JS-heap pages
 * are not handed back at all (a dropped 384 MB churn left RSS at 636 MB with a
 * heap of 0 after ten seconds), so the RSS is the run's high-water mark rather
 * than what it holds. `heap` is read after `Bun.gc(true)`, and it is an UPPER
 * bound on what is reachable, not an exact count: in a synchronous stretch the
 * collection leaves dead objects counted until the event loop has turned for
 * about a second and a half (a dropped 2-million-object churn read 374 MB
 * through three forced collections and 0 after 1.5 s), and this run never
 * yields. So a heap figure that falls back is proof the memory was not
 * retained; one that stays high is a suspect, not a verdict.
 */
interface SuiteRss {
  after: number;
  delta: number;
  heap?: number;
  heapDelta?: number;
  ext?: number;
  /**
   * The largest peak of any child process the suite's call measured through
   * `inParallel`, in whole MB, and that child's label (issue #1143). Absent
   * when the suite measured none — it ran no units, or ran them on the
   * sequential path, which reads no child's peak.
   */
  children?: SuiteChildren;
}

/** A suite's children's high-water: the largest child it measured, in whole MB, and what that child was. */
interface SuiteChildren {
  highWater: number;
  unit: string;
}

/** The heaviest of the children a suite's call measured, or `undefined` with none (issue #1143). The first measured wins a tie, so one run names one unit. */
function suiteChildren(peaks: readonly UnitPeak[]): SuiteChildren | undefined {
  let top: UnitPeak | undefined;
  for (const peak of peaks) if (top === undefined || peak.peakBytes > top.peakBytes) top = peak;
  return top === undefined ? undefined : { highWater: megabytes(top.peakBytes), unit: top.label };
}

/** One reading of the process's memory, in bytes: what a suite boundary reads, once. */
interface MemoryReading {
  rss: number;
  heapUsed: number;
  external: number;
}

/**
 * The process's memory at a suite boundary, read once. The live run collects
 * first, so the heap figure is bounded by what is still reachable plus what
 * the collection has not yet released (see `SuiteRss`); the miniatures this file drives
 * a tally over do not, because a forced collection per probe suite would cost
 * the run seconds for figures nobody reads.
 */
function readMemory(collect: boolean): MemoryReading {
  if (collect) Bun.gc(true);
  const usage = process.memoryUsage();
  return { rss: usage.rss, heapUsed: usage.heapUsed, external: usage.external };
}

/** The figures one suite's line prints, off the two readings around its call. */
function suiteMemory(before: MemoryReading, after: MemoryReading): SuiteRss {
  return {
    after: megabytes(after.rss),
    delta: megabytes(after.rss) - megabytes(before.rss),
    heap: megabytes(after.heapUsed),
    heapDelta: megabytes(after.heapUsed) - megabytes(before.heapUsed),
    ext: megabytes(after.external),
  };
}

/** A signed whole-MB figure as the duration line prints it: `+3`, `-12`. */
function signedMegabytes(value: number): string {
  return `${value < 0 ? '-' : '+'}${Math.abs(value)}`;
}

/** Bytes as whole megabytes — the unit a duration line prints its RSS in. */
function megabytes(bytes: number): number {
  return Math.round(bytes / (1024 * 1024));
}

/**
 * One suite's duration line, in the shape `DURATION_LINE` reads: its cases,
 * its seconds, and the process's RSS after it with the suite's own change to
 * it (issue #1116 — the run's memory grows, and this is where it is read).
 */
function durationLine(key: string, controls: number, seconds: number, rss: SuiteRss): string {
  const heap =
    rss.heap === undefined || rss.heapDelta === undefined || rss.ext === undefined
      ? ''
      : `, heap ${rss.heap} MB (${signedMegabytes(rss.heapDelta)} MB), ext ${rss.ext} MB`;
  const children = rss.children === undefined ? '' : `, children high-water ${rss.children.highWater} MB (${rss.children.unit})`;
  return `  suite ${key}: ${controls} case line(s), ${seconds.toFixed(1)} s, rss ${rss.after} MB (${signedMegabytes(rss.delta)} MB)${heap}${children}`;
}

/** The figures a duration line printed, read back off `DURATION_LINE`'s groups; `null` when it printed no RSS. */
function printedMemory(match: RegExpExecArray): SuiteRss | null {
  if (match[4] === undefined || match[5] === undefined) return null;
  const read: SuiteRss = { after: Number(match[4]), delta: Number(match[5]) };
  if (match[6] !== undefined && match[7] !== undefined && match[8] !== undefined) {
    read.heap = Number(match[6]);
    read.heapDelta = Number(match[7]);
    read.ext = Number(match[8]);
  }
  if (match[9] !== undefined && match[10] !== undefined) read.children = { highWater: Number(match[9]), unit: match[10] };
  return read;
}

/** How many suites the heaviest-suites table names. */
const HEAVIEST_SHOWN = 10;

/**
 * The heaviest suites by time, heaviest first, one line each — the table the
 * run ends with (issue #1116). Ties break on the key so two runs with equal
 * figures print one order.
 */
function heaviestLines(seconds: ReadonlyMap<string, number>): string[] {
  const ranked = [...seconds].sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : a[0] < b[0] ? -1 : 1));
  const total = ranked.reduce((sum, [, s]) => sum + s, 0);
  return ranked
    .slice(0, HEAVIEST_SHOWN)
    .map(([key, s]) => `  ${s.toFixed(1).padStart(8)} s  ${(total > 0 ? (100 * s) / total : 0).toFixed(1).padStart(5)} %  ${key}`);
}

/** The heading over `heaviestLines`, naming how many it shows of how many were timed. */
function heaviestHeading(seconds: ReadonlyMap<string, number>): string {
  return `the ${Math.min(HEAVIEST_SHOWN, seconds.size)} heaviest of the ${seconds.size} suite(s) timed, by seconds and share of their sum:`;
}

/**
 * The suites that grew the process most, largest growth first, each with the
 * RSS it left behind — the second table the run ends with. Ties break on the
 * key, as `heaviestLines`'s do.
 */
function rssGrowthLines(rss: ReadonlyMap<string, SuiteRss>): string[] {
  const ranked = [...rss].sort((a, b) => (b[1].delta !== a[1].delta ? b[1].delta - a[1].delta : a[0] < b[0] ? -1 : 1));
  return ranked
    .slice(0, HEAVIEST_SHOWN)
    .map(([key, r]) => `  ${`${r.delta < 0 ? '-' : '+'}${Math.abs(r.delta)}`.padStart(8)} MB  ${String(r.after).padStart(6)} MB after  ${key}`);
}

/** The heading over `rssGrowthLines`. */
function rssGrowthHeading(rss: ReadonlyMap<string, SuiteRss>): string {
  return `the ${Math.min(HEAVIEST_SHOWN, rss.size)} heaviest of the ${rss.size} suite(s) by RSS growth — the change across the suite, and the RSS it left:`;
}

/**
 * The suites that grew the live heap most, largest growth first, each with the
 * heap and the RSS it left (issue #1121) — the third table, and the one that
 * says what a suite KEPT: a suite high here and in the RSS table retains, one
 * high in the RSS table alone left pages with the allocator. Ties break on the
 * key, as the other two tables' do.
 */
function heapGrowthLines(rss: ReadonlyMap<string, SuiteRss>): string[] {
  const ranked = [...rss].filter(([, r]) => r.heapDelta !== undefined && r.heap !== undefined);
  ranked.sort((a, b) => {
    const da = a[1].heapDelta ?? 0;
    const db = b[1].heapDelta ?? 0;
    return db !== da ? db - da : a[0] < b[0] ? -1 : 1;
  });
  return ranked
    .slice(0, HEAVIEST_SHOWN)
    .map(([key, r]) => `  ${signedMegabytes(r.heapDelta ?? 0).padStart(8)} MB  ${String(r.heap ?? 0).padStart(6)} MB heap  ${String(r.after).padStart(6)} MB rss after  ${key}`);
}

/** The heading over `heapGrowthLines`. */
function heapGrowthHeading(rss: ReadonlyMap<string, SuiteRss>): string {
  const read = [...rss.values()].filter((r) => r.heapDelta !== undefined).length;
  return `the ${Math.min(HEAVIEST_SHOWN, read)} heaviest of the ${read} suite(s) by heap growth — the heap after a forced collection, and the RSS beside it:`;
}

/**
 * Everything wrong with the durations a run recorded and printed (issue
 * #1116). Empty means every suite the tally called printed a duration, every
 * duration printed belongs to a suite it called and says what the clock read,
 * and the durations fit inside the run's own wall time.
 *
 * ⚠️ The last clause is the one that makes a sum meaningful: suites are timed
 * one after another inside one process, so their seconds are disjoint slices of
 * its life and cannot add up to more than it. A sum above the wall is a suite
 * counted twice — a `tally.of` nested inside another — and the difference below
 * it is the harness's own overhead (module load, fixture generation, the
 * bookkeeping between calls), which the run prints rather than bounds.
 */
function durationFaults(
  blocks: readonly SuiteBlock[],
  seconds: ReadonlyMap<string, number>,
  printed: ReadonlyMap<string, number>,
  wallSeconds: number,
  rss: ReadonlyMap<string, SuiteRss> = new Map(),
  printedRss: ReadonlyMap<string, SuiteRss> = new Map(),
): string[] {
  const faults: string[] = [];
  for (const block of blocks) {
    const clock = seconds.get(block.key);
    const said = printed.get(block.key);
    if (clock === undefined) faults.push(`the suite "${block.key}" was tallied with no clock read around its call`);
    if (said === undefined) {
      faults.push(`the suite "${block.key}" ran and printed no duration line, so the log does not say what it took`);
    } else if (clock !== undefined && said.toFixed(1) !== clock.toFixed(1)) {
      faults.push(`the suite "${block.key}" printed ${said.toFixed(1)} s while the clock around it read ${clock.toFixed(1)} s`);
    }
    // The RSS is read the same way: off the line, held to what was measured.
    const measured = rss.get(block.key);
    const stated = printedRss.get(block.key);
    if (said !== undefined && stated === undefined) {
      faults.push(`the suite "${block.key}" printed its duration and no RSS, so the log does not say what it left in memory`);
    } else if (stated !== undefined && (measured === undefined || stated.after !== measured.after || stated.delta !== measured.delta)) {
      faults.push(
        `the suite "${block.key}" printed rss ${stated.after} MB (${stated.delta} MB) while the process read ` +
          (measured === undefined ? 'nothing' : `${measured.after} MB (${measured.delta} MB)`),
      );
    } else if (stated !== undefined && measured?.heap !== undefined) {
      // Issue #1121: the heap and external figures are read the same way, and a
      // line that stops at its RSS says nothing about what the suite retained.
      if (stated.heap === undefined || stated.heapDelta === undefined || stated.ext === undefined) {
        faults.push(`the suite "${block.key}" printed its RSS and no heap, so the log does not say what it retained`);
      } else if (stated.heap !== measured.heap || stated.heapDelta !== measured.heapDelta || stated.ext !== measured.ext) {
        faults.push(
          `the suite "${block.key}" printed heap ${stated.heap} MB (${stated.heapDelta} MB), ext ${stated.ext} MB while the ` +
            `process read heap ${measured.heap} MB (${measured.heapDelta ?? '?'} MB), ext ${measured.ext ?? '?'} MB`,
        );
      }
    }
    // Issue #1143: the children's figure is read back the same way — a line
    // that drops it, or names another unit or figure, says nothing true about
    // the processes the suite started.
    if (stated !== undefined && measured !== undefined && (stated.children?.highWater !== measured.children?.highWater || stated.children?.unit !== measured.children?.unit)) {
      const spell = (c: SuiteChildren | undefined): string => (c === undefined ? 'no children' : `children high-water ${c.highWater} MB (${c.unit})`);
      faults.push(`the suite "${block.key}" printed ${spell(stated.children)} while its call measured ${spell(measured.children)}`);
    }
  }
  for (const key of printed.keys()) {
    if (!blocks.some((block) => block.key === key)) {
      faults.push(`a duration line names the suite "${key}", which this run never called`);
    }
  }
  const summed = [...seconds.values()].reduce((sum, s) => sum + s, 0);
  if (summed > wallSeconds) {
    faults.push(
      `the suites' durations sum to ${summed.toFixed(1)} s, more than the run's own ${wallSeconds.toFixed(1)} s: ` +
        'a suite was timed twice, which is a tally.of nested inside another',
    );
  }
  return faults;
}

// ---------------------------------------------------------------------------
// the run's memory ceiling (issue #1121)
// ---------------------------------------------------------------------------
//
// What is bounded is the run's HIGH-WATER — the largest RSS any suite line of
// the run printed — and only that, for two measured reasons. A suite's own
// growth is zero whenever an earlier suite already raised the mark higher, so
// a bound per suite would be a bound on the order the suites run in; the mark
// itself is the same whichever suite sets it. And the FINAL RSS, which this
// first held, is the allocator's word rather than the run's: on macOS Bun keeps
// freed pages and the final sits near the mark, but on Linux they are handed
// back and three CI runs of one tree ended at 599–604 MB under marks of 1,209,
// 1,241 and 1,324 MB — a base of final figures held a live high-water to the
// wrong quantity and went red on a correct run. The base is per platform (and,
// since issue #1490, per Bun release line) and tracked, written by the run itself (`--memory-base`), never typed — the
// pattern `tools/emit_hashes.base.json` and `EH06` set.

/**
 * The tracked base, relative to this file — one row per platform and Bun
 * release line (issue #1490; one per platform before it), because the figure
 * is the allocator's as much as the run's: on the same tree the macOS
 * full run's high-water was 3,454 MB (it ended at 3,211) and Linux CI's
 * 1,209–1,324 MB (it ended at 599–604) — Linux's allocator hands pages back
 * where macOS's does not. One shared figure would be either useless on one
 * platform or red on the other. The darwin entry was written by
 * `--memory-base`'s reading of a full run's own column; the linux entry,
 * 1,324 MB, was written by the commander from CI's logs — the largest of three
 * runs' high-waters (1,324, 1,241, 1,209 MB: a spread of 1.10, inside the
 * margin), Bun 1.4.2, 69 suites.
 *
 * The children's half is one figure per SUITE (issue #1166), and the linux
 * one was written from CI run 37340730277 (main at f657d83, `--jobs 4`): each
 * suite's children's high-water as its shard document and the merge's own
 * line state it — exactly what `--merge … --memory-base-children
 * --reset-children-base` writes over that run's documents.
 *
 * The runtime is the allocator too (issue #1490): on linux the same tree
 * peaked at 1,870 MB on Bun 1.2.0 against 1,451–1,699 MB over nine runs on
 * 1.4.2, so a row is a runtime's — `MemoryBaseRow` — and a run is held to the
 * row of its own platform and Bun line or, with none, to nothing, by name.
 */
const MEMORY_BASE_PATH = 'tools/selftest_memory.base.json';
/**
 * The base document's format word. `/3` since issue #1490: `rows`, one per
 * platform and Bun release line (`MemoryBaseRow`), where `/2` was keyed by
 * platform alone. `/2` since issue #1166: an entry's `children` is one figure
 * per suite (`ChildrenFigures`), where `/1` held one per platform. A `/2`
 * document reads as one row per entry, of that entry's own Bun's line, and is
 * written back as `/3`; a `/1` document's parent half reads as before, its
 * children's figure is not read, and `TY40` names it (`MEMORY_BASE_SPEC_V1`).
 */
const MEMORY_BASE_SPEC = 'selftest-memory/3';
/** The format word from issue #1166 to #1490: one entry per platform, whatever Bun wrote it. Read as one row per entry, of its own Bun's line. */
const MEMORY_BASE_SPEC_V2 = 'selftest-memory/2';
/** The format word before issue #1166: one children's figure per platform. Read for its parent half only. */
const MEMORY_BASE_SPEC_V1 = 'selftest-memory/1';
/**
 * How far above its platform's base a run's high-water may reach before the run
 * is red. Not a figure anybody chose: the same high-water — the `currency` suite's
 * growth from a fresh process, the one quantity measured six times on one
 * machine before this landed — read 2,252, 2,288, 2,570, 2,723, 2,997 and
 * 3,094 MB on unchanged code, a spread of 3,094 / 2,252 = 1.37 between its
 * lowest and highest reading. The margin is that spread rounded up to the next
 * tenth, so a run as far above its base as the noisiest reading was above the
 * quietest stays green, and a retention that adds four tenths of the whole
 * run's memory does not.
 */
const MEMORY_MARGIN = 1.4;

/**
 * How far above a suite's tracked children's figure that suite's heaviest
 * child may reach before the run is red (issue #1166, `TY40`). Not a figure
 * anybody chose, and not `MEMORY_MARGIN`: over 48 CI runs on linux at
 * `--jobs 4` (2026-10-04 04:51 to 2026-10-05 16:25 UTC, 23 on main and 25 pull
 * request heads, every one green) the three suites that measure a child read
 * `core` 495–728 MB, `packer` 330–420 and `render-hashes` 154–183 — spreads
 * of 1.471, 1.273 and 1.188 between a suite's lowest and highest reading. The
 * same twelve units in the same order read 826 and 988 MiB on two darwin runs
 * (issue #1151), so the spread is the allocator's rather than the code's.
 *
 * ⚖️ A figure is written from ONE run (`--reset-children-base`, or the first
 * write of a suite), and nothing says which: the margin has to keep green
 * every run of that history whichever of them wrote the figure, so it is the
 * largest spread, 1.471, rounded up to the next tenth. 1.4 — today's
 * `MEMORY_MARGIN` — fails 9 of the 48 runs when the figure comes from the
 * lowest one (495 × 1.4 = 693, under 700–728), and 1.5 fails none from any
 * (the closest is 728 under 742). What it buys, from the linux figures as
 * tracked: a child is named at `core` +56 % over its median reading, `packer`
 * +53 % and `render-hashes` +57 % — where one figure per platform at the
 * ratchet's 726 MB × 1.4 named none under 1,016 MB, +80 %, +167 % and +510 %.
 */
const CHILDREN_MARGIN = 1.5;

/** A suite's children's bound: its tracked figure × `CHILDREN_MARGIN`, in whole MB. */
function childrenBound(figure: number): number {
  return Math.floor(figure * CHILDREN_MARGIN);
}

/**
 * How far above the bound `TY40`'s plant is sized, in MB (issues #1143,
 * #1166): one — the smallest whole figure the rule claims to name, so the plant
 * is the growth the bound says it detects and not a tenth past it. The planted
 * unit's own allocation crosses the bound with no help from the load it runs
 * over; the unit's own load (a `--unit` process holding nothing peaks near
 * 110 MB on linux and 141 MB on darwin) only takes it further over.
 */
const TY40_PLANT_OVER_MB = 1;

/**
 * The most `TY40`'s plant may ask for, in MB (issue #1143). A plant runs on a
 * CI runner beside the unit next to it and the parent (whose own high-water
 * `TY26` holds, per platform, in the same base), and a runner's memory is finite:
 * GitHub documents its hosted Linux runners at 16 GB for a public repository
 * and 7 GB for a private one [their documentation, not measured here], so
 * 4,096 MB leaves the smaller room for the rest. Over it the plant does not
 * run and `TY40` names why — a plant must never be the thing that kills the
 * job, which is what a plant sized 1,024x too large did to main's merge job.
 */
const TY40_PLANT_LIMIT_MB = 4096;

/**
 * A platform's children's figures (issue #1166): for each suite that measured
 * a child, its children's high-water in whole MB — the largest peak of any
 * child that suite started — and the one `--jobs` they were all read at,
 * because a `core` worker's share of the units is the batch over `jobs`.
 */
interface ChildrenFigures {
  jobs: number;
  suites: Record<string, number>;
}

/**
 * One row's base: the high-water a green full run on its platform and its
 * Bun's release line reached (issue #1490 — one row per platform AND Bun
 * major.minor, where #1121 held one per platform).
 */
interface MemoryBaseEntry {
  /** The largest RSS any suite line of that run printed, in whole MB. */
  highWater: number;
  /** How many suites that run called — a base from a run with fewer suites is a different run. */
  suites: number;
  /**
   * The Bun that ran it, in full. The allocator is the runtime's, so the row
   * is keyed by this version's release line (`bunLineOf`), and a run on
   * another line is held to that line's row or to nothing (issue #1490).
   */
  bun: string;
  /**
   * Each suite's children's figure (issue #1166, `TY40`). Absent from an entry
   * no writer gave children to, or whose `selftest-memory/1` figure was not
   * read; then `TY40` is a SKIP that names the command, never a pass.
   */
  children?: ChildrenFigures;
}

/**
 * One row of the base (issue #1490): a platform, a Bun release line, and the
 * figures a run of that runtime wrote. `bunLine` is never typed — the writer
 * derives it from `entry.bun`, and the reader refuses a row whose `bunLine` is
 * not its own Bun's.
 *
 * ⚖️ Keyed by major.minor, not the full version and not the platform alone,
 * because both of those were measured wrong. The platform alone: Bun 1.2.0
 * (then the declared minimum) peaked at 1,870 MB on linux against the 1,853 MB bound
 * of a base written on 1.4.2, where nine 1.4.2 runs of one day read
 * 1,451–1,699 MB — red on the runtime alone. The full version: every patch
 * release would be a row nobody has written, and the control a SKIP on it.
 */
interface MemoryBaseRow {
  platform: string;
  /** `bunLineOf(entry.bun)`: the major.minor every Bun of that line is held to. */
  bunLine: string;
  entry: MemoryBaseEntry;
}

/** The base document: one row per platform and Bun release line (issue #1490). */
interface MemoryBase {
  spec: string;
  rows: MemoryBaseRow[];
  /** The rows (`memoryRowName`) whose entry carried a `selftest-memory/1` children's figure, which is not read (issue #1166); never written. */
  unreadV1?: string[];
}

/**
 * A Bun version's release line, `major.minor` (issue #1490) — `1.4.2` and
 * `1.4.9` are one line, `1.40.0` another, a canary `1.4.0-canary.1+abc` is
 * `1.4` — or `null` for a version that does not open with two whole numbers.
 */
function bunLineOf(version: string): string | null {
  const m = /^(\d+)\.(\d+)(?=[.+-]|$)/.exec(version);
  return m === null ? null : `${Number(m[1])}.${Number(m[2])}`;
}

/** `linux on bun 1.4` — the name a row goes by in every line that reads one. */
function memoryRowName(platform: string, bunLine: string): string {
  return `${platform} on bun ${bunLine}`;
}

/** The name of the row a runtime is held to: its platform and its Bun's line, or the version as given when it has none. */
function memoryRuntimeName(platform: string, bunVersion: string): string {
  return memoryRowName(platform, bunLineOf(bunVersion) ?? bunVersion);
}

/**
 * The row a run on `platform` under Bun `bunVersion` is held to (issue
 * #1490): the one of that platform and that version's release line, or
 * `undefined` — never another line's row, and never another platform's.
 */
function memoryRowOf(base: MemoryBase | null, platform: string, bunVersion: string): MemoryBaseEntry | undefined {
  const line = bunLineOf(bunVersion);
  if (line === null || base === null) return undefined;
  return base.rows.find((row) => row.platform === platform && row.bunLine === line)?.entry;
}

/** The command that writes a runtime's row (issue #1490): both halves off one process, on that platform and that Bun. */
const MEMORY_ROW_COMMAND =
  '`bun selftest.ts --memory-base` on a green one-process full run at --jobs 2 or more on that platform under that Bun writes both halves of its row ' +
  '(`--merge <file>… --memory-base-children [<file>]` writes only the children\'s half of a row that exists)';

/**
 * Why a run on `platform` under Bun `bunVersion` is held to nothing (issue
 * #1490), or `null` when the base holds its row. The sentence of `TY26`'s and
 * `TY40`'s HOLE: it names the runtime, the rows the base does hold and the
 * command that writes the missing one.
 */
function memoryRowHole(base: MemoryBase | null, platform: string, bunVersion: string): string | null {
  if (memoryRowOf(base, platform, bunVersion) !== undefined) return null;
  const line = bunLineOf(bunVersion);
  const held =
    base === null
      ? `there is no ${MEMORY_BASE_PATH}`
      : base.rows.length === 0
        ? `${MEMORY_BASE_PATH} holds no row`
        : `${MEMORY_BASE_PATH} holds rows for ${base.rows.map((row) => memoryRowName(row.platform, row.bunLine)).join(', ')}`;
  const wanted = line === null ? `${platform} under bun ${bunVersion}, a version with no major.minor` : memoryRowName(platform, line);
  return (
    `${held} and none for ${wanted} (this run's Bun is ${bunVersion}) — a memory figure is the allocator's and the allocator is the runtime's, ` +
    `so this run's memory is held to nothing; ${MEMORY_ROW_COMMAND}`
  );
}

/** The lines a memory control prints for a runtime with no row (issue #1490): one SKIP gutter, then the HOLE sentence — never a PASS or a FAIL. */
function memoryHoleLines(name: string, hole: string, rest = ''): [string, string] {
  return [`  SKIP  ${name}: no memory base for this runtime — a HOLE in this run, not a pass${rest === '' ? '' : `; ${rest}`}`, `          ⚠️ HOLE: ${hole}`];
}

/** The base as it is on disk, or `null` with no file; a file that is not a base throws, by name. */
function readMemoryBase(root: string): MemoryBase | null {
  const path = join(root, MEMORY_BASE_PATH);
  if (!existsSync(path)) return null;
  return parseMemoryBase(readFileSync(path, 'utf8'));
}

/**
 * A base document's text read as rows (issue #1490). A `selftest-memory/2`
 * or `/1` document, keyed by platform alone, reads as one row per entry, of
 * that entry's own Bun's line — the row its run would have written — so the
 * writer, rewriting it, writes the `/3` document a fresh run would.
 */
function parseMemoryBase(text: string): MemoryBase {
  const parsed = JSON.parse(text) as { spec?: unknown; rows?: unknown; platforms?: unknown };
  const again = 'write it again with `bun selftest.ts --memory-base`';
  let raw: Array<{ where: string; platform: unknown; bunLine: unknown; entry: Record<string, unknown> }>;
  if (parsed.spec === MEMORY_BASE_SPEC && Array.isArray(parsed.rows)) {
    raw = (parsed.rows as unknown[]).map((row, i) => {
      const { platform, bunLine, ...entry } = (typeof row === 'object' && row !== null ? row : {}) as Record<string, unknown>;
      return { where: `row ${i + 1}`, platform, bunLine, entry };
    });
  } else if ((parsed.spec === MEMORY_BASE_SPEC_V2 || parsed.spec === MEMORY_BASE_SPEC_V1) && typeof parsed.platforms === 'object' && parsed.platforms !== null && !Array.isArray(parsed.platforms)) {
    raw = Object.entries(parsed.platforms as Record<string, unknown>).map(([platform, entry]) => ({
      where: `the ${platform} entry`,
      platform,
      bunLine: undefined,
      entry: (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>,
    }));
  } else {
    throw new Error(`${MEMORY_BASE_PATH} is not a "${MEMORY_BASE_SPEC}" document; ${again}`);
  }
  const v1 = parsed.spec === MEMORY_BASE_SPEC_V1;
  const rows: MemoryBaseRow[] = [];
  const unreadV1: string[] = [];
  for (const { where, platform, bunLine, entry } of raw) {
    if (typeof platform !== 'string' || platform === '') throw new Error(`${MEMORY_BASE_PATH}: ${where} states no "platform"; ${again}`);
    if (typeof entry.highWater !== 'number') throw new Error(`${MEMORY_BASE_PATH}: ${where} states no "highWater"; ${again}`);
    const line = typeof entry.bun === 'string' ? bunLineOf(entry.bun) : null;
    if (line === null) {
      throw new Error(`${MEMORY_BASE_PATH}: ${where} states no Bun version with a major.minor ("bun": ${JSON.stringify(entry.bun)}), which its row is keyed by (issue #1490); ${again}`);
    }
    if (bunLine !== undefined && bunLine !== line) {
      throw new Error(`${MEMORY_BASE_PATH}: ${where}'s "bunLine" is ${JSON.stringify(bunLine)} where its own Bun ${String(entry.bun)} is ${line} — the writer derives it, so this row was typed; ${again}`);
    }
    const name = memoryRowName(platform, line);
    if (rows.some((row) => row.platform === platform && row.bunLine === line)) throw new Error(`${MEMORY_BASE_PATH} holds two rows for ${name}; ${again}`);
    const { children, ...parent } = entry as unknown as MemoryBaseEntry & { children?: Partial<ChildrenFigures> };
    const row: MemoryBaseRow = { platform, bunLine: line, entry: parent };
    rows.push(row);
    if (children === undefined) continue;
    // Issue #1166: a `/1` figure is one per platform — not a figure of any suite — so it is left unread and named, never mapped.
    if (v1) {
      unreadV1.push(name);
      continue;
    }
    const figures = children.suites as unknown;
    if (typeof children.jobs !== 'number' || typeof figures !== 'object' || figures === null) {
      throw new Error(`${MEMORY_BASE_PATH}: ${where}'s "children" states no "jobs" and "suites"; ${again}`);
    }
    const suites: Record<string, number> = {};
    for (const [suite, figure] of Object.entries(figures as Record<string, unknown>)) {
      if (typeof figure !== 'number' || !Number.isInteger(figure) || figure < 1) {
        throw new Error(`${MEMORY_BASE_PATH}: ${where}'s children's figure for "${suite}" is ${JSON.stringify(figure)}, not a whole number of MB from 1; ${again}`);
      }
      suites[suite] = figure;
    }
    row.entry = { ...parent, children: { jobs: children.jobs, suites } };
  }
  const spec = typeof parsed.spec === 'string' ? parsed.spec : MEMORY_BASE_SPEC;
  return unreadV1.length > 0 ? { spec, rows, unreadV1 } : { spec, rows };
}

/** Rows in the order the writer writes them: by platform, then by Bun line as numbers (`1.4` before `1.40`). */
function compareMemoryRows(a: MemoryBaseRow, b: MemoryBaseRow): number {
  if (a.platform !== b.platform) return a.platform < b.platform ? -1 : 1;
  const [am, an] = a.bunLine.split('.').map(Number);
  const [bm, bn] = b.bunLine.split('.').map(Number);
  return am !== bm ? am - bm : an - bn;
}

/**
 * The base document with the row of `platform` and `entry.bun`'s release line
 * replaced (or added), every other row kept, in order (issue #1490). The one
 * writer of the file's shape: `--memory-base` and `--memory-base-children`
 * both write through it, and it writes `selftest-memory/3` whatever it read.
 */
function memoryBaseText(base: MemoryBase | null, platform: string, entry: MemoryBaseEntry): string {
  const line = bunLineOf(entry.bun);
  if (line === null) throw new Error(`the ${platform} row to write states no Bun version with a major.minor ("bun": ${JSON.stringify(entry.bun)}), which a row is keyed by (issue #1490)`);
  const rows = [...(base?.rows ?? []).filter((row) => !(row.platform === platform && row.bunLine === line)), { platform, bunLine: line, entry }].sort(compareMemoryRows);
  return `${JSON.stringify({ spec: MEMORY_BASE_SPEC, rows: rows.map((row) => ({ platform: row.platform, bunLine: row.bunLine, ...row.entry })) }, null, 2)}\n`;
}

/** What the ceiling says about one run: held, over, or nothing to hold it to. */
interface MemoryCeiling {
  verdict: 'held' | 'over' | 'no base';
  bound: number | null;
  faults: string[];
}

/** The run's high-water: the largest RSS any suite line printed, in whole MB (0 with none). */
function highWaterOf(rss: ReadonlyMap<string, SuiteRss>): number {
  return Math.max(0, ...[...rss.values()].map((r) => r.after));
}

/** The run's children's high-water (issue #1143): the largest child any suite line stated, with its suite and unit, or `null` with none. Ties go to the first suite. */
function childrenHighWaterOf(rss: ReadonlyMap<string, SuiteRss>): { highWater: number; suite: string; unit: string } | null {
  let top: { highWater: number; suite: string; unit: string } | null = null;
  for (const [suite, r] of rss) {
    if (r.children !== undefined && (top === null || r.children.highWater > top.highWater)) top = { highWater: r.children.highWater, suite, unit: r.children.unit };
  }
  return top;
}

/** One suite's children against its own figure (issue #1166): its heaviest child, and its bound — `null` when the base holds no figure for the suite. */
interface SuiteChildrenHeld {
  suite: string;
  highWater: number;
  unit: string;
  figure: number | null;
  bound: number | null;
}

/** What the children's ceiling says about one run (issues #1143, #1166): held, over, nothing to hold it to, or no child measured — and every suite that measured one. */
interface ChildrenCeiling {
  verdict: 'held' | 'over' | 'no base' | 'no children';
  /** Every suite that measured a child, in the run's order; a suite with no figure is listed with `bound: null`, never dropped. */
  suites: SuiteChildrenHeld[];
  faults: string[];
}

/** Every suite whose line stated a children's figure, in the run's order (issue #1166). */
function childrenBySuite(rss: ReadonlyMap<string, SuiteRss>): Array<{ suite: string; highWater: number; unit: string }> {
  return [...rss].flatMap(([suite, r]) => (r.children === undefined ? [] : [{ suite, highWater: r.children.highWater, unit: r.children.unit }]));
}

/** The command that moves a tracked children's figure (issue #1166) — the one spelling, on either writer. */
const CHILDREN_RESET_COMMAND =
  '`bun selftest.ts --merge <file>… --memory-base-children [<file>] --reset-children-base` over a green run\'s shard documents, ' +
  'or `bun selftest.ts --memory-base --reset-children-base` on a green one-process full run';

/** `suite N MB ≤ bound` for each suite, or `(no <platform> figure)` where the base holds none — the held line's words. */
function childrenHeldText(suites: readonly SuiteChildrenHeld[], platform: string): string {
  return suites.map((s) => `${s.suite} ${s.highWater} MB${s.bound === null ? ` (no ${platform} figure)` : ` ≤ ${s.bound}`}`).join(', ');
}

/**
 * Each suite's children's high-water against that suite's own tracked figure
 * × `CHILDREN_MARGIN` (issue #1166, `TY40`). Over its bound, the fault names
 * the suite, the unit and both figures, because "a child is too big" with no
 * child named is a search through 100-odd processes rather than a fix.
 *
 * ⚖️ Per suite, not one figure per run: the run's largest child is `core`'s
 * on every one of 48 CI runs, so one figure held `packer` (median 380 MB) and
 * `render-hashes` (median 166 MB) to `core`'s bound — a `packer` child had to
 * grow 167 % before anything named it. Per suite it is the same margin over
 * each suite's own figure. A suite the base holds no figure for is listed
 * with no bound and is not a fault — `TY40` names it as held to nothing, and a
 * writer adds its figure — because a red run writes no figure, so a fault
 * there would leave a new suite no way to get one.
 *
 * It holds each suite's LARGEST child, not the sum alive at once. The sum is
 * what a runner dies of, but it is a reading of a schedule: which units
 * overlap depends on `--jobs`, on the cores and on how long each unit took
 * that run, so a base of sums written at one `jobs` bounds no other — and the
 * sum alive at once is at most `jobs` × the largest child. What it cannot see:
 * a run whose units all grew a little, under the bound each, while their sum
 * at the runner's `jobs` crossed the runner's memory — the per-unit journal
 * (`RIGC_UNIT_PEAKS`) is where that sum is read.
 */
function childrenCeiling(rss: ReadonlyMap<string, SuiteRss>, entry: MemoryBaseEntry | undefined, platform: string): ChildrenCeiling {
  const measured = childrenBySuite(rss);
  const figures = entry?.children;
  if (figures === undefined) return { verdict: 'no base', suites: measured.map((m) => ({ ...m, figure: null, bound: null })), faults: [] };
  if (measured.length === 0) return { verdict: 'no children', suites: [], faults: [] };
  const suites = measured.map((m): SuiteChildrenHeld => {
    const figure = Object.hasOwn(figures.suites, m.suite) ? figures.suites[m.suite] : null;
    return { ...m, figure, bound: figure === null ? null : childrenBound(figure) };
  });
  const faults = suites
    .filter((s) => s.bound !== null && s.highWater > s.bound)
    .map(
      (s) =>
        `the suite "${s.suite}"'s children's high-water was ${s.highWater} MB — "${s.unit}" — over its ${platform} bound of ${s.bound} MB ` +
        `(its children's figure ${s.figure} MB at --jobs ${figures.jobs} × ${CHILDREN_MARGIN}, ${MEMORY_BASE_PATH}); ` +
        `every suite line names its own heaviest child. If the growth is intended, write the figures again with ${CHILDREN_RESET_COMMAND}`,
    );
  return { verdict: faults.length > 0 ? 'over' : 'held', suites, faults };
}

/**
 * The run's high-water against its platform's base × `MEMORY_MARGIN`. Over the
 * bound, the fault names the suite that raised the high-water most — the same
 * reading the RSS table prints above it — because "the run is too big" with no
 * suite named is a search rather than a fix.
 */
function memoryCeiling(rss: ReadonlyMap<string, SuiteRss>, entry: MemoryBaseEntry | undefined, platform: string): MemoryCeiling {
  if (entry === undefined) return { verdict: 'no base', bound: null, faults: [] };
  const bound = Math.floor(entry.highWater * MEMORY_MARGIN);
  const highWater = highWaterOf(rss);
  if (highWater <= bound) return { verdict: 'held', bound, faults: [] };
  const heaviest = [...rss].sort((a, b) => (b[1].delta !== a[1].delta ? b[1].delta - a[1].delta : a[0] < b[0] ? -1 : 1))[0];
  return {
    verdict: 'over',
    bound,
    faults: [
      `the run's high-water was rss ${highWater} MB, over the ${platform} bound of ${bound} MB (base high-water ${entry.highWater} MB × ${MEMORY_MARGIN}, ${MEMORY_BASE_PATH}); ` +
        (heaviest === undefined
          ? 'no suite was measured'
          : `the suite that raised the high-water most is "${heaviest[0]}" (${signedMegabytes(heaviest[1].delta)} MB, ${heaviest[1].after} MB after)`) +
        ' — the RSS table above names the rest. If the growth is intended, write the base again with `bun selftest.ts --memory-base`',
    ],
  };
}

/**
 * `TY26`'s verdict on the high-water every suite so far printed (issue
 * #1490): held to the row of the runtime it ran on — its platform and its
 * Bun's line — or, with no such row, the HOLE sentence, which is neither a
 * pass nor a FAIL whatever the figure. Pure, so `TY47`–`TY49` drive it under
 * planted runtimes and figures.
 */
function ty26Verdict(base: MemoryBase | null, platform: string, bunVersion: string, sofar: number): { hole: string } | { hole: null; entry: MemoryBaseEntry; bound: number; probes: string[] } {
  const entry = memoryRowOf(base, platform, bunVersion);
  if (entry === undefined) return { hole: memoryRowHole(base, platform, bunVersion) ?? `no ${memoryRuntimeName(platform, bunVersion)} row` };
  const bound = Math.floor(entry.highWater * MEMORY_MARGIN);
  const probes =
    sofar <= bound
      ? []
      : [`the high-water so far is ${sofar} MB, over the ${memoryRuntimeName(platform, bunVersion)} bound of ${bound} MB (base high-water ${entry.highWater} MB on bun ${entry.bun} × ${MEMORY_MARGIN})`];
  return { hole: null, entry, bound, probes };
}

/** True for the section header every suite opens with. */
function isSectionHeader(line: string): boolean {
  return /^\n?── .+ ──$/.test(line);
}

/** What one suite printed, counted off its own output rather than declared. */
interface SuiteBlock {
  /** The name the summary asks for this suite's count by. */
  key: string;
  /** Whether the suite reported it had something to measure. */
  ran: boolean;
  /** PASS and FAIL lines: cases that actually looked at something. */
  controls: number;
  /** SKIP and INFO lines: the suite saying out loud that it did not run. */
  quiet: number;
  /** Section headers the suite opened. Exactly one is a suite. */
  headers: number;
  /** FAIL lines, of the `controls` above: the failures this suite actually named. */
  fails: number;
  /**
   * The failure count the suite HANDED BACK, or `null` when its return value
   * states none and no reader was given for one (issue #533).
   *
   * The run's verdict is the sum of these, and until #533 nothing compared any
   * of them to the log.
   */
  returned: number | null;
  /**
   * The control names this suite printed, read off its own case lines (#584).
   *
   * Held rather than counted because a count cannot answer the question `TY17`
   * asks: not *how many* cases ran, but whether the CODE at the head of each
   * name points at one control. Everything else on this block is a number, and
   * that is exactly why no number here could have seen `R10` name a refusal in
   * one suite and a skin comparison in another.
   */
  names: readonly string[];
}

/**
 * How the run reads what a suite handed back: whether it ran, and how many
 * failures it is claiming.
 *
 * Both live at the CALL SITE, beside the suite they read, rather than in a
 * table of suite names somewhere else — a table of names to numbers is the
 * hand-kept map this whole file exists to refuse.
 */
interface SuiteReads<T> {
  /** Whether the suite had something to measure. Absent means it did. */
  ran?: (value: T) => boolean;
  /** The failure count the value carries, when the value is not itself one. */
  failures?: (value: T) => number;
  /**
   * The suite measures the run it is part of — `run-tally` reads the blocks and
   * the gutter tallied before it — so a partial run in which no earlier suite
   * printed a case gives it nothing to read (issue #937). Named alone by
   * `--only`, it went red at `TY02` and then threw out of `TY08` with a stack
   * trace; with this set it is skipped by name, with the reason, instead.
   */
  live?: boolean;
  /**
   * The suite reads what EVERY suite before it left in the process — the whole
   * run's blocks (`run-tally`), its seeded draws (`seeded-random`), its supplier
   * check (`verdict-suppliers`) — so a shard, which ran only some of them,
   * would hand it part of what it reads and get a verdict about part of the run
   * (issue #1116). No shard runs it; the merge does, after applying every
   * earlier suite's share off the shards' documents. Unchanged everywhere else:
   * the full run and `--only` call it where it is registered.
   */
  whole?: boolean;
}

/**
 * The failure count a suite's return value states on its own.
 *
 * A number IS the count. `null` is how the corpus-dependent suites say they did
 * not run, and a suite that did not run failed nothing. Anything else — the four
 * suites here that hand back a record — states no count this can read, and
 * saying so is the point: `returnedFaults` refuses a block whose count is
 * unreadable rather than assuming zero. Assuming zero is the silence issue #533
 * is about, one layer further in.
 */
function statedFailures(value: unknown): number | null {
  if (value === null || value === undefined) return 0;
  return typeof value === 'number' ? value : null;
}

/**
 * One phase of a suite, counted on its own so the summary can state a HALF of a
 * suite off the run rather than out of the source (issue #453).
 *
 * A phase is not a suite: it opens no section of its own and it is not a place
 * a case line may hide. What makes it honest is `partFaults` below — the halves
 * of a suite have to add up to the suite — so a decomposition is checkable in a
 * way two hand-written halves are not.
 */
interface SuitePart {
  /** The suite this phase is a part of. */
  suite: string;
  /** The key the summary asks for it by, always `<suite>/<phase>`. */
  key: string;
  /** PASS and FAIL lines this phase printed. */
  controls: number;
}

/**
 * Everything wrong with the way a suite's phases add up.
 *
 * ⭐ The whole reason a phase may be stated at all. Two derived halves that do
 * not sum to the whole are two hand-written numbers wearing a derivation, which
 * is worse than the hand-written number they replaced: a derived-looking figure
 * carries the derivation's credibility. So the sum is the gate, and everything
 * a phase cannot account for shows up in it — a case line printed inside the
 * suite and inside no phase, a phase bracketed twice, a phase whose suite
 * nobody wrapped.
 *
 * Split out of `tallyFaults` so the live run can be asked this one question
 * halfway through itself, when the block-level clauses would fault on suites
 * that simply have not run yet.
 */
function partFaults(blocks: readonly SuiteBlock[], parts: readonly SuitePart[]): string[] {
  const faults: string[] = [];
  const seen = new Set<string>();
  const summedBySuite = new Map<string, number>();
  for (const part of parts) {
    if (seen.has(part.key)) {
      faults.push(`two phases were tallied under the key "${part.key}", so the summary cannot ask for either of them`);
    }
    seen.add(part.key);
    summedBySuite.set(part.suite, (summedBySuite.get(part.suite) ?? 0) + part.controls);
  }
  for (const [suite, summed] of summedBySuite) {
    const block = blocks.find((candidate) => candidate.key === suite);
    if (block === undefined) {
      faults.push(
        `the phases of "${suite}" were tallied under a suite this run never wrapped, so nothing says what they are ` +
          'a part of',
      );
      continue;
    }
    if (summed !== block.controls) {
      faults.push(
        `the phases of the suite "${suite}" count ${summed} case line(s) between them while the suite itself ` +
          `printed ${block.controls}: a summary stating the halves would be ${Math.abs(block.controls - summed)} ` +
          'case line(s) out, in a figure that looks derived',
      );
    }
  }
  return faults;
}

/**
 * Everything wrong with what a suite HANDED BACK, against the FAIL lines it
 * printed (issue #533).
 *
 * ⭐ A suite's returned failure count is an assertion about its own output, and
 * it was the one assertion in this file nothing checked. The run's verdict is
 * the sum of those numbers; the log is the other record of the same fact. Both
 * were true statements about different things and nothing made them meet.
 * Planting `runMeshSuite`'s guard on the tree of #532 printed ONE `FAIL` line
 * under the summary `rigc selftest: 4 control(s) failed`, with the three names
 * the `+ 3` stood for absent from the output entirely.
 *
 * 🔒 Two-sided, and the two sides are different defects:
 *   - returned ABOVE the lines is a run claiming failures it never named. That
 *     is the `bad + N` shape — a count that BYPASSES the lines, which is what
 *     #451 established a tally may never do.
 *   - returned BELOW them is the worse one, because it is green: an early
 *     return that forgets to count at all prints its FAIL and exits 0.
 * ⚠️ And a suite that returned nothing and printed nothing must fault in
 * NEITHER direction, or every green suite in this file goes red — which is
 * most of what this function is ever asked about.
 */
function returnedFaults(blocks: readonly SuiteBlock[]): string[] {
  const faults: string[] = [];
  for (const block of blocks) {
    if (block.returned === null) {
      faults.push(
        `the suite "${block.key}" handed back a value that states no failure count, so nothing can hold it to the ` +
          `${block.fails} FAIL line(s) it printed — the run adds that value to its verdict either way`,
      );
      continue;
    }
    if (block.returned !== block.fails) {
      faults.push(
        `the suite "${block.key}" handed back ${block.returned} failure(s) and printed ${block.fails} FAIL line(s): ` +
          (block.returned > block.fails
            ? `${block.returned - block.fails} failure(s) this run counts and never named`
            : `${block.fails - block.returned} FAIL line(s) this run printed and never counted`),
      );
    }
  }
  return faults;
}

/**
 * Everything wrong with a run's own tally of itself. An empty list means
 * nothing is — this is the derivation floor, and it is checked before the
 * summary reads a single number off the tally.
 */
function tallyFaults(
  blocks: readonly SuiteBlock[],
  gutter: ReadonlyMap<string, number>,
  controls: number,
  parts: readonly SuitePart[] = [],
): string[] {
  const faults: string[] = [];
  if (blocks.length === 0) faults.push('not one suite was tallied, so this run counted nothing about itself');
  const seen = new Set<string>();
  for (const block of blocks) {
    if (seen.has(block.key)) {
      faults.push(`two suites were tallied under the key "${block.key}", so the summary cannot ask for either of them`);
    }
    seen.add(block.key);
    if (block.ran) {
      // ⭐ The floor, one suite at a time. Never on the sum: a total that still
      // clears its floor is exactly how a suite that went to zero stays hidden.
      if (block.controls === 0) {
        faults.push(`the suite "${block.key}" reported that it ran and then printed no PASS or FAIL line at all`);
      }
      if (block.headers !== 1) {
        faults.push(`the suite "${block.key}" opened ${block.headers} section header(s); a suite opens exactly one`);
      }
    } else {
      if (block.controls > 0) {
        faults.push(`the suite "${block.key}" reported that it did not run and then printed ${block.controls} case line(s)`);
      }
      if (block.headers > 1) {
        faults.push(`the suite "${block.key}" did not run and opened ${block.headers} section headers`);
      }
      // ⭐ The quietest hole of the lot, and the one the floor could not see
      // until issue #451: a suite that returns before it prints anything leaves
      // the reader a BLANK where the other five print a header and a SKIP, and
      // nothing above fires, because every other clause here is about what a
      // section said. `runAtlasReaderSuite` was exactly that for a year.
      if (block.headers === 0) {
        faults.push(`the suite "${block.key}" did not run and opened no section at all, so nothing this run printed says it was skipped`);
      }
      if (block.headers === 1 && block.quiet === 0) {
        faults.push(`the suite "${block.key}" opened a section, did not run, and printed no line saying so`);
      }
    }
  }
  for (const [word, count] of gutter) {
    if (!VERDICT_GUTTER.includes(word) && !QUIET_GUTTER.includes(word)) {
      faults.push(
        `${count} line(s) reported under the gutter word "${word}", which this tally does not know — a scan that ` +
          'does not recognise a case line counts past it instead of failing',
      );
    }
  }
  if (controls === 0) faults.push('not one PASS or FAIL line was recognised in this whole run, so the scan matched nothing');
  const summed = blocks.reduce((total, block) => total + block.controls, 0);
  if (summed !== controls) {
    faults.push(
      `${controls - summed} case line(s) were printed outside every tallied suite, which is what a suite call ` +
        'nobody wrapped looks like',
    );
  }
  faults.push(...returnedFaults(blocks));
  faults.push(...partFaults(blocks, parts));
  return faults;
}

/** The run counting its own suites, off the lines they print. */
class RunTally {
  readonly blocks: SuiteBlock[] = [];
  /** The phases of a suite the summary states separately. Held to `partFaults`. */
  readonly parts: SuitePart[] = [];
  /** Every gutter word this run has printed, and how often. Read by the floor. */
  readonly gutter = new Map<string, number>();
  /** Every control name this run has printed, in order. Sliced into each block. */
  private readonly named: string[] = [];
  private controlLines = 0;
  private failLines = 0;
  private quietLines = 0;
  private headerLines = 0;
  /**
   * The suites `--only` did not name, each with the header and the one `SKIP`
   * line it printed instead of running (issue #937). Empty on the full run.
   *
   * Held apart from `blocks` rather than mixed into it because suites READ
   * `blocks` while the run is in flight — `TY08` asks the first block for its
   * count and `TY02` asks whether any case has been recognised yet — and a
   * skipped suite at the head of that list would answer for a suite that never
   * ran. The floor reads both lists together (`everyBlock`), so a skipped suite
   * is held to the same rule as a corpus suite that did not run: one section,
   * one line saying so, no case line.
   */
  readonly skipped: SuiteBlock[] = [];
  /** Every key `of` was called with, in call order: the registry `--only` is checked against. */
  readonly registered: string[] = [];
  /** The suites a shard left to the merge because they read the whole run (issue #1116), in registration order. */
  readonly leftToMerge: string[] = [];
  /**
   * What each suite this tally CALLED took, in seconds, off the clock around
   * the call (issue #1116). Held apart from `blocks` for `RT04`'s reason: two
   * runs of one miniature must tally the same blocks, and a time never repeats.
   */
  readonly seconds = new Map<string, number>();
  /**
   * The duration each suite PRINTED, read back off its `suite <key>: …` line by
   * `observe` — the record the floor holds `seconds` to, because a duration
   * nobody printed is one a reader of the log never saw (`durationFaults`).
   */
  readonly printedSeconds = new Map<string, number>();
  /**
   * The process's RSS after each suite this tally called and the suite's own
   * change to it, in MB (issue #1116), and what each duration line PRINTED of
   * that — held to each other by `durationFaults`, as the seconds are.
   */
  readonly rss = new Map<string, SuiteRss>();
  readonly printedRss = new Map<string, SuiteRss>();
  /**
   * Whether `of` prints a suite's duration line after it. `main` turns it on;
   * the miniatures this file drives a tally over leave it off, so the lines
   * they compare are the lines their suites printed.
   */
  timed = false;
  /**
   * Whether `of` forces a collection before each memory reading, so the heap
   * it prints bounds what is still reachable (issue #1121). `main` turns it on; the
   * timed miniatures leave it off, because a full collection of a heap the run
   * has grown costs seconds per call and their figures are read for shape only.
   */
  collects = false;

  /**
   * `--shard`: which shard of the registration list this tally runs, or `null`
   * (issue #1116). A suite not dealt to shard `i` (`ownerOf`, issue #1128)
   * prints its header and one `SKIP … — --shard` line, as `--only`'s
   * skipped suites do, and so does every suite that reads the whole run — the
   * merge runs those.
   */
  shard: ShardSpec | null = null;
  /**
   * `--shard`'s deal (issue #1128): the shard each suite in the durations base
   * belongs to, by longest-first bin packing (`shardPlan`). A suite with no
   * entry is dealt round-robin by its registration index, as every suite was
   * before the base existed — so an empty plan is #1116's deal exactly.
   */
  plan: ReadonlyMap<string, number> = new Map();
  /**
   * `--merge`: the shard documents this tally replays, or `null` (issue #1116).
   * A suite a shard ran is not called: its block, its counts, its printed
   * figures and the value it handed back are read off that shard's document in
   * registration order, so everything after it — a suite that reads the whole
   * run, the floor, the summary — reads exactly what one process would have.
   */
  replay: MergeReplay | null = null;
  /**
   * What suites leave in this process for later suites to read (issue #1116):
   * the seeded draws `RG01` reads, the core's corpus cases `TY22` reads and the
   * supplier check `verdict-suppliers` reads. Empty in a one-process run. A
   * shard marks each around every suite it runs and writes the suite's share
   * into its document; the merge applies the shares in registration order, so
   * a suite that reads the whole run reads the share of every suite before it.
   */
  states: RunState[] = [];
  /** Per suite this tally called (a shard's), what its document carries beyond the block (issue #1116). */
  readonly records: ShardRecord[] = [];
  /** Per suite a shard skipped, the gutter words its SKIP section printed — subtracted from the shard's outside lines. */
  private readonly skippedGutter = new Map<string, number>();
  /** Where each block of a merged tally came from: a shard document's index, or -1 for a suite the merge ran itself. */
  readonly origin = new Map<string, number>();
  /** Every FAIL line this tally observed, in order — what a shard's document names a red by. */
  private readonly failText: string[] = [];

  /**
   * `only` is the set `--only` named, or `null` for the full run — which is the
   * default, so every tally this file builds for a miniature is a full run
   * unless it says otherwise.
   */
  constructor(readonly only: ReadonlySet<string> | null = null) {}

  /** The 1-based shard a suite belongs to under `--shard`: its entry in the plan, or round-robin by registration index. */
  ownerOf(index: number, key: string): number {
    if (this.shard === null) throw new Error(`ownerOf("${key}") asked of a tally that is not a shard`);
    return shardOwner(this.plan, index, key, this.shard.n);
  }

  /** Every FAIL line observed so far. */
  get fails(): readonly string[] {
    return this.failText;
  }

  /**
   * The lines this tally observed outside every suite — header, case and quiet
   * lines and their gutter words — which a merge has to add back exactly once
   * per shard (issue #1116). On a correct tree every figure here is 0.
   */
  outside(): ShardOutside {
    const all = this.everyBlock;
    const sum = (field: 'controls' | 'fails' | 'quiet' | 'headers'): number => all.reduce((total, block) => total + block[field], 0);
    const gutter = new Map(this.gutter);
    const take = (word: string, count: number): void => {
      const left = (gutter.get(word) ?? 0) - count;
      if (left === 0) gutter.delete(word);
      else gutter.set(word, left);
    };
    for (const record of this.records) for (const [word, count] of Object.entries(record.gutter)) take(word, count);
    for (const [word, count] of this.skippedGutter) take(word, count);
    return {
      controls: this.controlLines - sum('controls'),
      fails: this.failLines - sum('fails'),
      quiet: this.quietLines - sum('quiet'),
      headers: this.headerLines - sum('headers'),
      gutter: Object.fromEntries([...gutter].sort(([a], [b]) => (a < b ? -1 : 1))),
    };
  }

  /** A shard's lines outside every suite, added once as that shard printed them (issue #1116). */
  absorbOutside(outside: ShardOutside): void {
    this.controlLines += outside.controls;
    this.failLines += outside.fails;
    this.quietLines += outside.quiet;
    this.headerLines += outside.headers;
    for (const [word, count] of Object.entries(outside.gutter)) this.gutter.set(word, (this.gutter.get(word) ?? 0) + count);
  }

  /**
   * The block a shard ran, read off its document instead of called (issue
   * #1116): every count the floor and the summary read is added as if the
   * suite had printed its lines here, and the value it handed back is returned
   * for the summary to read. Its share of each run state is applied after it,
   * in registration order.
   */
  private replayed(record: ShardRecord, from: number): unknown {
    const block: SuiteBlock = { ...record.block, names: [...record.block.names] };
    this.controlLines += block.controls;
    this.quietLines += block.quiet;
    this.headerLines += block.headers;
    this.failLines += block.fails;
    this.named.push(...block.names);
    this.failText.push(...record.failLines);
    for (const [word, count] of Object.entries(record.gutter)) this.gutter.set(word, (this.gutter.get(word) ?? 0) + count);
    this.parts.push(...record.parts);
    this.blocks.push(block);
    this.seconds.set(block.key, record.seconds);
    this.rss.set(block.key, record.rss);
    if (record.printedSeconds !== null) this.printedSeconds.set(block.key, record.printedSeconds);
    if (record.printedRss !== null) this.printedRss.set(block.key, record.printedRss);
    this.origin.set(block.key, from);
    for (const state of this.states) state.apply(record.state[state.name]);
    return record.value;
  }

  /** The run's suites and the ones `--only` skipped, which is what the floor holds. */
  get everyBlock(): SuiteBlock[] {
    return [...this.blocks, ...this.skipped];
  }

  /** Count one line the run printed. */
  observe(line: string): void {
    if (isSectionHeader(line)) {
      this.headerLines++;
      return;
    }
    const timed = DURATION_LINE.exec(line);
    if (timed !== null) {
      this.printedSeconds.set(timed[1], Number(timed[3]));
      const memory = printedMemory(timed);
      if (memory !== null) this.printedRss.set(timed[1], memory);
      return;
    }
    const word = gutterWord(line);
    if (word === null) return;
    this.gutter.set(word, (this.gutter.get(word) ?? 0) + 1);
    if (VERDICT_GUTTER.includes(word)) {
      this.controlLines++;
      const name = caseName(line);
      if (name !== null) this.named.push(name);
      if (word === FAIL_GUTTER) {
        this.failLines++;
        this.failText.push(line);
      }
    } else if (QUIET_GUTTER.includes(word)) this.quietLines++;
  }

  /**
   * Run one suite, record what it printed, and take the failure count it hands
   * back — which is what the run's verdict is made of.
   *
   * `reads.ran` is how a suite says it had something to measure; the default is
   * that it did. The corpus-dependent suites hand back `null` when their
   * fixtures are absent and the two registry suites report how many entries they
   * found, so their callers pass the predicate that reads that rather than
   * declaring it.
   *
   * 🔒 `reads.failures` is the other half, and the reason there is no `bad +=`
   * at any call site any more (issue #533): a suite the run wraps is a suite the
   * run counts, so forgetting to add one in is no longer a thing that can be
   * written. What a caller may still get wrong is the READER — and a reader
   * that answers the wrong number is exactly what `returnedFaults` holds to the
   * FAIL lines the suite printed.
   */
  of<T>(key: string, suite: () => T, reads: SuiteReads<T> = {}): T {
    const controls = this.controlLines;
    const quiet = this.quietLines;
    const headers = this.headerLines;
    const fails = this.failLines;
    const named = this.named.length;
    const index = this.registered.length;
    this.registered.push(key);
    // ⚠️ The suite is not called in either branch below, so there is no value of
    // its type to hand back except the one its shard recorded — see the cast's
    // comment further down, which holds for the same reason.
    if (this.replay !== null) {
      const recorded = this.replay.expect(index, key, reads.whole === true);
      if (recorded !== null) return this.replayed(recorded.record, recorded.from) as T;
    }
    if (this.shard !== null && (reads.whole === true || this.ownerOf(index, key) !== this.shard.i)) {
      const gutterBefore = new Map(this.gutter);
      console.log(`\n── ${key} ──`);
      console.log(
        reads.whole === true
          ? `  SKIP  ${key}: not run — --shard; it reads what every suite before it left in the run, so the merge runs it over every shard's record`
          : `  SKIP  ${key}: not run — --shard ${this.shard.i}/${this.shard.n} (registration index ${index} is shard ${this.ownerOf(index, key)}'s, ` +
              `${this.plan.has(key) ? `dealt longest-first by ${SHARDS_BASE_PATH}` : `round-robin: ${SHARDS_BASE_PATH} has no entry for it`})`,
      );
      for (const [word, count] of this.gutter) {
        const added = count - (gutterBefore.get(word) ?? 0);
        if (added > 0) this.skippedGutter.set(word, (this.skippedGutter.get(word) ?? 0) + added);
      }
      if (reads.whole === true) this.leftToMerge.push(key);
      this.skipped.push({
        key,
        ran: false,
        controls: this.controlLines - controls,
        quiet: this.quietLines - quiet,
        headers: this.headerLines - headers,
        fails: this.failLines - fails,
        returned: 0,
        names: this.named.slice(named),
      });
      return undefined as unknown as T;
    }
    const blind = this.only !== null && reads.live === true && !this.blocks.some((block) => block.controls > 0);
    if (this.only !== null && (!this.only.has(key) || blind)) {
      // ⚠️ The suite is not called, so there is no value of its type to hand
      // back, and the cast below says so rather than inventing one. It is sound
      // for one reason, which `main` holds: a run with `--only` leaves through
      // `partialVerdict` before the summary reads a single returned value, and
      // `reads` is not consulted here either — a skipped suite did not run and
      // failed nothing, which is written down rather than asked of a value.
      console.log(`\n── ${key} ──`);
      console.log(
        this.only.has(key)
          ? `  SKIP  ${key}: not run — it measures the run it is part of, and no suite before it printed a case; ` +
              'name one registered earlier beside it in --only'
          : `  SKIP  ${key}: not run — --only`,
      );
      this.skipped.push({
        key,
        ran: false,
        controls: this.controlLines - controls,
        quiet: this.quietLines - quiet,
        headers: this.headerLines - headers,
        fails: this.failLines - fails,
        returned: 0,
        names: this.named.slice(named),
      });
      return undefined as unknown as T;
    }
    // ⏱️ The one clock in this file (issue #1116), around the suite's call and
    // nothing else. `src/` stays clock-free and `CO04` holds that over the core;
    // this file is a harness, and what it times is a suite, never an artifact.
    // 🧮 The memory is read once at each boundary, outside the clock, so the
    // collection a timed tally forces there is harness overhead and not the
    // suite's seconds (issue #1121).
    // 🧭 A shard's record of the suite (issue #1116), taken outside the clock
    // like the memory: the gutter words and FAIL lines it printed, its phases,
    // and each run state's mark before it.
    const keeping = this.shard !== null;
    const gutterBefore = keeping ? new Map(this.gutter) : null;
    const partsBefore = this.parts.length;
    const failsBefore = this.failText.length;
    const marks = keeping ? this.states.map((state) => state.mark()) : [];
    const memoryBefore = readMemory(this.collects);
    // Issue #1143: the children this suite's call measured are the ones
    // `inParallel` added to `UNIT_PEAKS_TAKEN` across it.
    const unitsBefore = UNIT_PEAKS_TAKEN.length;
    const began = performance.now();
    const value = suite();
    const seconds = (performance.now() - began) / 1000;
    const rss = suiteMemory(memoryBefore, readMemory(this.collects));
    const children = suiteChildren(UNIT_PEAKS_TAKEN.slice(unitsBefore));
    if (children !== undefined) rss.children = children;
    const block: SuiteBlock = {
      key,
      ran: reads.ran === undefined ? true : reads.ran(value),
      controls: this.controlLines - controls,
      quiet: this.quietLines - quiet,
      headers: this.headerLines - headers,
      fails: this.failLines - fails,
      returned: reads.failures === undefined ? statedFailures(value) : reads.failures(value),
      names: this.named.slice(named),
    };
    this.blocks.push(block);
    this.seconds.set(key, seconds);
    this.rss.set(key, rss);
    if (this.replay !== null) this.origin.set(key, -1);
    if (this.timed) console.log(durationLine(key, block.controls, seconds, rss));
    if (gutterBefore !== null) {
      const gutter: Record<string, number> = {};
      for (const [word, count] of this.gutter) {
        const added = count - (gutterBefore.get(word) ?? 0);
        if (added > 0) gutter[word] = added;
      }
      this.records.push({
        index,
        block,
        gutter,
        parts: this.parts.slice(partsBefore),
        seconds,
        printedSeconds: null,
        rss,
        printedRss: null,
        value,
        failLines: this.failText.slice(failsBefore),
        state: Object.fromEntries(this.states.map((state, at) => [state.name, state.since(marks[at])])),
      });
    }
    return value;
  }

  /**
   * Run one PHASE of a suite and record what it printed, so the summary can
   * state a half of a suite without typing the half out (issue #453).
   *
   * Called from inside a suite that `of` has already bracketed, so the phase's
   * lines are counted twice on purpose: once for the suite and once for the
   * phase. That double count is what `partFaults` reads — a phase that does not
   * add up to its share of the suite is the only way this can be wrong, and it
   * is checkable, which a number somebody typed one hop away is not.
   */
  partOf<T>(suite: string, phase: string, run: () => T): T {
    const controls = this.controlLines;
    const value = run();
    this.parts.push({ suite, key: `${suite}/${phase}`, controls: this.controlLines - controls });
    return value;
  }

  /** Every case in this run that looked at something. */
  get total(): number {
    return this.controlLines;
  }

  /**
   * The run's own verdict: every failure its suites handed back.
   *
   * 🔒 Off the same blocks `returnedFaults` reconciles against the log, so the
   * number this run exits on and the number that gets checked are one number.
   * A block whose value states no count contributes nothing and faults instead.
   */
  get failures(): number {
    return this.blocks.reduce((total, block) => total + (block.returned ?? 0), 0);
  }

  /**
   * What the summary is allowed to say about one suite, or about one phase of
   * one — `diff` and `diff/identity` are both asked for here.
   *
   * 🔒 Throws rather than printing a number nobody produced. An unknown key is
   * the summary describing a suite this run does not have, and a key whose suite
   * printed nothing is the summary counting a hole as coverage.
   */
  countOf(key: string): number {
    const counted: { controls: number } | undefined =
      this.blocks.find((candidate) => candidate.key === key) ?? this.parts.find((candidate) => candidate.key === key);
    if (counted === undefined) {
      throw new Error(`selftest summary: no suite or phase ran under the key "${key}", so there is no count for it to state`);
    }
    if (counted.controls === 0) {
      throw new Error(`selftest summary: the suite "${key}" printed no case line, so the summary has nothing to count`);
    }
    return counted.controls;
  }
}

// ---------------------------------------------------------------------------
// the run as n shards whose merge is the verdict (#1116)
// ---------------------------------------------------------------------------
//
// `--shard i/n` runs the suites dealt to shard `i` (the deal, below: issue
// #1128) over the order `main` calls `tally.of` in, which is the same in every
// process because it is code — prints every case line and one `SKIP` per suite
// it leaves, and exits like `--only`: 2 when green, never 0, because a shard is
// a true statement about its suites and none about the tree. `--tally-out`
// writes what it ran as a document. `--merge` reads every shard's document,
// refuses by name a set that is not the registration list exactly once, and
// then REPLAYS the run: `main` registers every suite as it always does, and
// each `tally.of` either reads the block off the shard that ran it or, for a
// suite that reads the whole run, calls it — after every earlier suite's share
// of the run state has been applied. So the floor, the tables, the verdict and
// the summary are the one-process run's own code over the same numbers, and
// there is no second summary to keep in step with the first.
//
// ⚠️ Why three suites are the merge's rather than a shard's, measured off the
// code rather than assumed: `run-tally` reads the blocks of every suite before
// it, `seeded-random`'s RG01 reads the draws every earlier population took
// (`SEEDED_DRAWS`), and `verdict-suppliers` reads the supplier check every
// earlier `validate` call fed (`SUPPLIERS`). Run in a shard, each would read
// that shard's share and print a verdict about part of the run — `RG01` a
// SKIP, the supplier check blind to every other shard's calls — so each says
// `whole: true` where it is registered and the merge runs it.

/** What suites leave in their process for later suites to read, and one suite's share of it as a shard carries it to the merge. */
interface RunState {
  /** The key a shard's record stores this state's share under. */
  name: string;
  /** Where the state stands now, in memory only. */
  mark(): unknown;
  /** What it gained since `mark`, as JSON can carry it. */
  since(mark: unknown): unknown;
  /** One suite's share, added back in registration order. */
  apply(share: unknown): void;
}

/**
 * The run states, each with the suite that reads it — read off the module's
 * own state rather than listed by suite, because the writers are every
 * population that draws, every core corpus control and every `validate` call.
 */
function runStates(): RunState[] {
  const listShare = <T>(name: string, list: T[]): RunState => ({
    name,
    mark: () => list.length,
    since: (mark) => list.slice(mark as number),
    apply: (share) => {
      if (!Array.isArray(share)) throw new Error(`a shard record carries no "${name}" share`);
      list.push(...(share as T[]));
    },
  });
  return [
    // RG01 (`seeded-random`) reads every generator the run made and the draws it took.
    listShare('seeded-draws', SEEDED_DRAWS),
    // TY22's live half (`run-tally`) reads every core control's corpus verdict.
    listShare('core-corpus-cases', CORE_CORPUS_CASES),
    // `verdict-suppliers` reads what every `validate` call before it compared.
    {
      name: 'suppliers',
      mark: () => SUPPLIERS.journalMark(),
      since: (mark) => SUPPLIERS.journalSince(mark as SupplierMark),
      apply: (share) => {
        if (share === null || typeof share !== 'object') throw new Error('a shard record carries no "suppliers" share');
        SUPPLIERS.journalApply(share as SupplierDelta);
      },
    },
  ];
}

// ---------------------------------------------------------------------------
// the deal: which shard runs which suite (#1128)
// ---------------------------------------------------------------------------
//
// #1116 dealt suites by registration index modulo n, which put CI's two
// heaviest suites' shards at 344 and 364 s beside one of 45 s (n = 4). The deal
// is now longest-first bin packing over a tracked durations base — each suite,
// heaviest first, to the shard holding the least so far; ties by the base's
// order, which is registration order; equal loads to the lowest shard — and a
// suite the base has no entry for is dealt round-robin as before. The base is
// WRITTEN, by `--merge … --shards-base` off a merged run's own per-suite
// seconds, never typed: a typed duration is a guess wearing a measurement. The
// merge does not re-derive the deal — each shard's document carries the owner
// it dealt every suite to, the merge refuses documents that disagree, and it
// reads "every suite exactly once" off those owners and the records.

/** The durations base `--shard` deals from, relative to this file. */
const SHARDS_BASE_PATH = 'tools/selftest_shards.base.json';
/** The base document's format word. */
const SHARDS_BASE_SPEC = 'selftest-shards/1';

/** Per suite a shard ran in the merged run that wrote it, its seconds — in registration order. */
interface ShardsBase {
  spec: string;
  suites: Array<{ suite: string; seconds: number }>;
}

/** The base as it is on disk, or `null` with no file; a file that is not a base throws, by name. */
function readShardsBase(root: string): ShardsBase | null {
  const path = join(root, SHARDS_BASE_PATH);
  if (!existsSync(path)) return null;
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<ShardsBase>;
  const again = 'write it again with `bun selftest.ts --merge <file>… --shards-base`';
  if (parsed.spec !== SHARDS_BASE_SPEC || !Array.isArray(parsed.suites)) throw new Error(`${SHARDS_BASE_PATH} is not a "${SHARDS_BASE_SPEC}" document; ${again}`);
  const seen = new Set<string>();
  for (const entry of parsed.suites) {
    if (typeof entry?.suite !== 'string' || typeof entry.seconds !== 'number' || !Number.isFinite(entry.seconds) || entry.seconds < 0) {
      throw new Error(`${SHARDS_BASE_PATH}: the entry ${JSON.stringify(entry)} is not a suite name with a duration of 0 seconds or more; ${again}`);
    }
    if (seen.has(entry.suite)) throw new Error(`${SHARDS_BASE_PATH} names the suite "${entry.suite}" twice; ${again}`);
    seen.add(entry.suite);
  }
  return { spec: parsed.spec, suites: parsed.suites };
}

/**
 * The deal over a base, for `n` shards: longest-first bin packing. Pure, so
 * `TY34` holds a stated base to a stated packing. Every entry of the base is
 * dealt — the caller never asks it of a suite the merge runs, because the base
 * is written without them.
 */
function shardPlan(base: ShardsBase | null, n: number): Map<string, number> {
  const plan = new Map<string, number>();
  if (base === null) return plan;
  const load = new Array<number>(n).fill(0);
  const order = base.suites.map((entry, k) => ({ ...entry, k })).sort((a, b) => b.seconds - a.seconds || a.k - b.k);
  for (const entry of order) {
    let lightest = 0;
    for (let s = 1; s < n; s++) if (load[s] < load[lightest]) lightest = s;
    load[lightest] += entry.seconds;
    plan.set(entry.suite, lightest + 1);
  }
  return plan;
}

/** The 1-based shard a suite is dealt to: its entry in the plan, or round-robin by its 0-based registration index. */
function shardOwner(plan: ReadonlyMap<string, number>, index: number, key: string, n: number): number {
  return plan.get(key) ?? (index % n) + 1;
}

/** The base a merged run writes: every suite a shard ran, in registration order, its seconds to the tenth. */
function shardsBaseText(t: RunTally): string {
  const suites = t.blocks.filter((block) => (t.origin.get(block.key) ?? -1) !== -1).map((block) => ({ suite: block.key, seconds: Math.round((t.seconds.get(block.key) ?? 0) * 10) / 10 }));
  return `${JSON.stringify({ spec: SHARDS_BASE_SPEC, suites }, null, 2)}\n`;
}

/** One suite a shard ran, as its document carries it: the block the floor holds, and everything else the merge reads. */
interface ShardRecord {
  /** Its 0-based registration index. */
  index: number;
  block: SuiteBlock;
  /** The gutter words its lines reported under, and how often. */
  gutter: Record<string, number>;
  /** Its phases (`diff/identity` …), which the summary states. */
  parts: SuitePart[];
  /** Off the clock around its call, and as its duration line printed it. */
  seconds: number;
  printedSeconds: number | null;
  rss: SuiteRss;
  printedRss: SuiteRss | null;
  /** What it handed back — the value the summary reads (`motion.cases`, `docsQuotes.holes`, a corpus suite's `null` …). */
  value: unknown;
  /** Its FAIL lines, verbatim: what a red merge names. */
  failLines: string[];
  /** Its share of each run state, by `RunState.name`. */
  state: Record<string, unknown>;
}

/** What a process printed outside every suite. 0 everywhere on a correct tree. */
interface ShardOutside {
  controls: number;
  fails: number;
  quiet: number;
  headers: number;
  gutter: Record<string, number>;
}

/**
 * The format word of a shard's document. `/3` since issue #1143: a record's
 * `rss` may carry `children` — the suite's heaviest child — which the merge
 * holds per shard. `/4` since issue #1144: the document states the `--jobs`
 * its process ran at, which a children's figure is a reading at and which
 * `--memory-base-children` writes beside it. Nothing older reads a newer
 * document anyway (the merge refuses any document whose `source` is another
 * `selftest.ts`), so the word moved because a field was added, not to keep an
 * old reader out. `/5` since issue #1249: the document states the commit its
 * checkout was at, which the merge holds equal across the shards and writes
 * into the merged document a publish reads.
 */
const SHARD_DOCUMENT_SPEC = 'selftest-shard/5';

/** A shard's tally document (`--tally-out`), the one thing `--merge` reads. */
interface ShardDocument {
  spec: string;
  shard: ShardSpec;
  /** Digest of the selftest sources that wrote it: a merge of two trees' shards is two runs, not one. */
  source: string;
  /** The commit its checkout was at, `git rev-parse HEAD`, or `null` where that could not be read (issue #1249). */
  commit: string | null;
  /** The registration list it saw, in order — the shard key. */
  registered: string[];
  /**
   * The shard it dealt each registration to, by index — 0 for a suite the merge
   * runs (issue #1128). Every shard of one run deals alike or the merge refuses
   * them; the merge reads who owns a suite here, never off a rule of its own.
   */
  owners: number[];
  /** The suites it ran, in order. */
  run: ShardRecord[];
  /** The suites it left to other shards, and those it left to the merge. */
  others: string[];
  merge: string[];
  outside: ShardOutside;
  /** The process's wall, its final RSS, and the largest RSS any suite line of it printed. */
  wallSeconds: number;
  finalRss: number;
  highWater: number;
  /** Its own floor's faults; a shard that cannot account for itself is no part of a verdict. */
  floorFaults: string[];
  exit: number;
  platform: string;
  bun: string;
  /** The `--jobs` it ran at (issue #1144): a `core` worker's share of the units is the batch over it, so its children's figure is a reading AT it. */
  jobs: number;
}

/** This checkout's commit, asked of git once and only by a process that writes a tally document (issue #1249). */
let treeCommitRead: { sha: string | null } | null = null;
function treeCommit(): string | null {
  treeCommitRead ??= { sha: treeHead(import.meta.dir) };
  return treeCommitRead.sha;
}

/** Digest of the harness as it is on disk, compared by every shard and its merge. */
function selftestSource(): string {
  return selftestSourceDigest(import.meta.dir);
}

/** A shard's document, off the tally that ran it. */
function shardDocument(
  tally: RunTally,
  shard: ShardSpec,
  source: string,
  wallSeconds: number,
  finalRss: number,
  floorFaults: readonly string[],
  exit: number,
): ShardDocument {
  const merge = new Set(tally.leftToMerge);
  return {
    spec: SHARD_DOCUMENT_SPEC,
    shard,
    source,
    commit: treeCommit(),
    registered: [...tally.registered],
    owners: tally.registered.map((key, index) => (merge.has(key) ? 0 : tally.ownerOf(index, key))),
    run: tally.records.map((record) => ({
      ...record,
      printedSeconds: tally.printedSeconds.get(record.block.key) ?? null,
      printedRss: tally.printedRss.get(record.block.key) ?? null,
    })),
    others: tally.skipped.map((block) => block.key).filter((key) => !merge.has(key)),
    merge: [...tally.leftToMerge],
    outside: tally.outside(),
    wallSeconds,
    finalRss,
    highWater: highWaterOf(tally.rss),
    floorFaults: [...floorFaults],
    exit,
    platform: process.platform,
    bun: Bun.version,
    jobs: JOBS,
  };
}

/**
 * The merged run's document (`--merge … --tally-out`, issue #1249): what
 * `scripts/prepublish_gate.ts` holds before a publish accepts this run in place
 * of a one-process selftest. Every figure is read off the replay the merge just
 * made — each suite's block from the shard that ran it, each shard's exit from
 * its own document — and `exit` is the code this process is about to end with,
 * so a red merge writes a red document rather than none.
 */
function mergedTallyDocument(tally: RunTally, replay: MergeReplay, source: string, exit: number): MergedTally {
  const suites = tally.blocks.map((block) => {
    const from = tally.origin.get(block.key) ?? -1;
    return { suite: block.key, shard: from === -1 ? 0 : replay.docs[from].shard.i, cases: block.controls, fails: block.fails };
  });
  return {
    spec: MERGED_TALLY_SPEC,
    commit: treeCommit(),
    source,
    n: replay.docs[0]?.shard.n ?? 0,
    registered: [...tally.registered],
    shards: replay.docs.map((doc) => ({
      i: doc.shard.i,
      n: doc.shard.n,
      commit: doc.commit ?? null,
      source: doc.source,
      exit: doc.exit,
      suites: doc.run.length,
      cases: doc.run.reduce((sum, record) => sum + record.block.controls, 0),
      fails: doc.run.reduce((sum, record) => sum + record.block.fails, 0),
    })),
    suites,
    cases: suites.reduce((sum, suite) => sum + suite.cases, 0),
    fails: suites.reduce((sum, suite) => sum + suite.fails, 0),
    exit,
    platform: process.platform,
    bun: Bun.version,
  };
}

/** How a shard's suites were dealt (issue #1128): how many off the durations base, how many round-robin. */
function shardDealSentence(tally: RunTally): string {
  const merge = new Set(tally.leftToMerge);
  const dealt = tally.registered.filter((key) => !merge.has(key));
  const based = dealt.filter((key) => tally.plan.has(key)).length;
  return `Of the ${dealt.length} suite(s) the shards run, ${based} were dealt longest-first by ${SHARDS_BASE_PATH} and ${dealt.length - based} round-robin.`;
}

/** How a shard ends: its last line says it is one shard and is not a verdict, and it exits 2 when green, 1 when red. */
function shardVerdict(tally: RunTally): RunVerdict | null {
  if (tally.shard === null) return null;
  const { i, n } = tally.shard;
  const ran = tally.blocks.map((block) => block.key);
  const merge = new Set(tally.leftToMerge);
  const others = tally.skipped.filter((block) => !merge.has(block.key)).length;
  const line =
    `rigc selftest: SHARD ${i}/${n} — not a verdict on the tree. ${ran.length} suite(s) ran [${ran.join(', ')}] over ` +
    `${tally.total} case line(s); ${others} suite(s) are other shards' and ${merge.size} read the whole run, so the merge ` +
    `runs them [${tally.leftToMerge.join(', ')}]. ${shardDealSentence(tally)} The verdict is \`bun selftest.ts --merge <file>…\` over every shard's --tally-out document.`;
  const bad = tally.failures;
  return bad > 0 ? { code: 1, lines: [`rigc selftest: ${bad} control(s) failed`, line] } : { code: 2, lines: [line] };
}

/** A document as given to `--merge`: the file it came from, and the document or why it is not one. */
interface GivenDocument {
  file: string;
  doc: ShardDocument;
}

/** Each file read as a shard document, and a refusal by name for every one that is not. */
function readShardDocuments(files: readonly string[]): { given: GivenDocument[]; refusals: string[] } {
  const given: GivenDocument[] = [];
  const refusals: string[] = [];
  for (const file of files) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8'));
    } catch (err) {
      refusals.push(`${file} is not a readable JSON document: ${(err as Error).message}`);
      continue;
    }
    const doc = parsed as Partial<ShardDocument>;
    if (doc === null || typeof doc !== 'object' || doc.spec !== SHARD_DOCUMENT_SPEC) {
      refusals.push(`${file} is not a "${SHARD_DOCUMENT_SPEC}" document — write one with \`bun selftest.ts --shard <i>/<n> --tally-out ${basename(file)}\``);
      continue;
    }
    given.push({ file, doc: doc as ShardDocument });
  }
  return { given, refusals };
}

/**
 * Everything that keeps a set of shard documents from being ONE run, each by
 * name (issue #1116). Empty means: one document per shard of one `n`, written
 * by this `selftest.ts` over one registration list, together running every
 * suite exactly once — its own shard's — and leaving the whole-run readers to
 * the merge. Pure, so `TY29`–`TY31` drive it over miniature documents.
 */
function mergeRefusals(given: readonly GivenDocument[], source: string): string[] {
  const refusals: string[] = [];
  if (given.length === 0) return ['no shard document was given, so there is nothing to merge'];
  const label = (g: GivenDocument): string => `${basename(g.file)} (shard ${g.doc.shard?.i}/${g.doc.shard?.n})`;
  const ns = [...new Set(given.map((g) => g.doc.shard?.n))];
  if (ns.length !== 1) {
    refusals.push(`the documents are shards of runs cut into different counts: ${given.map(label).join(', ')} — every shard of one run has the same n`);
    return refusals;
  }
  const n = ns[0];
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) return [`${label(given[0])} states no shard count`];
  const byShard = new Map<number, GivenDocument[]>();
  for (const g of given) byShard.set(g.doc.shard.i, [...(byShard.get(g.doc.shard.i) ?? []), g]);
  for (const [i, docs] of [...byShard].sort(([a], [b]) => a - b)) {
    if (i < 1 || i > n) refusals.push(`${label(docs[0])} names a shard outside 1..${n}`);
    if (docs.length > 1) refusals.push(`shard ${i}/${n} was given ${docs.length} times: ${docs.map((g) => basename(g.file)).join(', ')} — a suite it ran would be counted once per copy`);
  }
  for (let i = 1; i <= n; i++) {
    if (!byShard.has(i)) refusals.push(`shard ${i}/${n} is missing: no document was given for it, so the suites it runs were measured by nothing`);
  }
  // Issue #1249: one commit as well as one selftest.ts — a tree is more than its selftest, and the merged document states the commit.
  const commits = [...new Set(given.map((g) => g.doc.commit ?? null))];
  if (commits.length > 1) {
    refusals.push(
      `the documents were written at ${commits.length} commits: ${given.map((g) => `${label(g)} at ${String(g.doc.commit ?? null).slice(0, 12)}`).join(', ')} — shards of two commits are two runs`,
    );
  }
  for (const g of given) {
    if (g.doc.source !== source) {
      refusals.push(`${label(g)} was written with selftest sources whose sha256 digest is ${String(g.doc.source).slice(0, 12)}…, and this one's is ${source.slice(0, 12)}… — shards of two trees are two runs`);
    }
  }
  const first = given[0];
  for (const g of given.slice(1)) {
    const a = first.doc.registered;
    const b = g.doc.registered;
    if (a.join('\n') !== b.join('\n')) {
      const at = a.findIndex((key, k) => key !== b[k]);
      const k = at === -1 ? Math.min(a.length, b.length) : at;
      refusals.push(
        `${label(first)} registers ${a.length} suite(s) and ${label(g)} ${b.length}; they first differ at registration index ${k}: ` +
          `${JSON.stringify(a[k] ?? null)} against ${JSON.stringify(b[k] ?? null)}`,
      );
    }
    if (first.doc.merge.join('\n') !== g.doc.merge.join('\n')) {
      refusals.push(`${label(first)} leaves [${first.doc.merge.join(', ')}] to the merge and ${label(g)} [${g.doc.merge.join(', ')}]`);
    }
  }
  // The deal (issue #1128): read off the documents, held equal across them.
  for (const g of given) {
    const owners = g.doc.owners;
    if (!Array.isArray(owners) || owners.length !== g.doc.registered.length || owners.some((o) => !Number.isInteger(o) || o < 0 || o > n)) {
      refusals.push(`${label(g)} states no deal of its ${g.doc.registered.length} registration(s) to shards 1..${n} — write it again with this selftest.ts`);
    }
  }
  if (refusals.length > 0) return refusals;
  for (const g of given.slice(1)) {
    const k = first.doc.owners.findIndex((owner, at) => owner !== g.doc.owners[at]);
    if (k !== -1) {
      refusals.push(
        `${label(first)} deals "${first.doc.registered[k]}" (registration index ${k}) to shard ${first.doc.owners[k]} and ${label(g)} to shard ${g.doc.owners[k]} — ` +
          `shards dealt from two durations bases can run a suite twice or not at all`,
      );
    }
  }
  if (refusals.length > 0) return refusals;
  const registered = first.doc.registered;
  const toMerge = new Set(first.doc.merge);
  for (const g of given) {
    const accounted = new Map<string, number>();
    for (const key of [...g.doc.run.map((r) => r.block.key), ...g.doc.others, ...g.doc.merge]) accounted.set(key, (accounted.get(key) ?? 0) + 1);
    for (const key of registered) {
      const times = accounted.get(key) ?? 0;
      if (times !== 1) refusals.push(`${label(g)} accounts for the suite "${key}" ${times} time(s) — as run, as another shard's, or as the merge's — where a shard accounts for each suite once`);
    }
    for (const record of g.doc.run) {
      if (registered[record.index] !== record.block.key) {
        refusals.push(`${label(g)} ran "${record.block.key}" under registration index ${record.index}, which is "${registered[record.index] ?? 'nothing'}"`);
      }
    }
  }
  registered.forEach((key, index) => {
    const runners = given.filter((g) => g.doc.run.some((r) => r.index === index));
    if (toMerge.has(key)) {
      for (const g of runners) refusals.push(`${label(g)} ran "${key}", which reads the whole run and is the merge's to run`);
      return;
    }
    const owner = first.doc.owners[index];
    if (runners.length === 0) {
      refusals.push(`the suite "${key}" (registration index ${index}) was run by no shard — it is shard ${owner}/${n}'s, and that document does not carry it`);
    } else if (runners.length > 1) {
      refusals.push(`the suite "${key}" (registration index ${index}) was run by ${runners.length} shards: ${runners.map(label).join(', ')} — it is shard ${owner}/${n}'s alone`);
    } else if (runners[0].doc.shard.i !== owner) {
      refusals.push(`the suite "${key}" (registration index ${index}) was run by ${label(runners[0])}; it is shard ${owner}/${n}'s`);
    }
  });
  return refusals;
}

/** What `--merge` refuses mid-replay — a registration this merge makes that the documents did not see. */
class MergeRefusal extends Error {}

/**
 * The shard documents a merged tally replays (issue #1116), checked by
 * `mergeRefusals` first. `expect` is asked once per `tally.of`, in order, and
 * answers with the record of the shard that ran the suite — or `null` for a
 * suite that reads the whole run, which the merge calls itself.
 */
class MergeReplay {
  readonly docs: ShardDocument[];
  readonly files: string[];
  private readonly toMerge: Set<string>;

  /** `exit`: refuse by printing and exiting 2, as `main` does; otherwise throw `MergeRefusal`, which the miniatures read. */
  constructor(given: readonly GivenDocument[], private readonly exit = false) {
    const ordered = [...given].sort((a, b) => a.doc.shard.i - b.doc.shard.i);
    this.docs = ordered.map((g) => g.doc);
    this.files = ordered.map((g) => g.file);
    this.toMerge = new Set(this.docs[0]?.merge ?? []);
  }

  /** A refusal, the way this replay was asked to make one. */
  refuse(message: string): never {
    if (this.exit) {
      console.error(`rigc selftest: --merge refused: ${message}`);
      process.exit(2);
    }
    throw new MergeRefusal(message);
  }

  get registered(): readonly string[] {
    return this.docs[0]?.registered ?? [];
  }

  /** The record of registration `index`, or `null` when the merge runs it; a registration the shards did not see is refused. */
  expect(index: number, key: string, whole: boolean): { record: ShardRecord; from: number } | null {
    const seen = this.registered[index];
    if (seen !== key) {
      this.refuse(
        `this merge registers "${key}" at registration index ${index}, where the shards registered ${JSON.stringify(seen ?? null)} — the documents were written by another registration list`,
      );
    }
    if (whole !== this.toMerge.has(key)) {
      this.refuse(
        whole
          ? `"${key}" reads the whole run here, and the shards ran it as one of theirs`
          : `"${key}" was left to the merge by the shards, and this merge registers it as a shard's`,
      );
    }
    if (whole) return null;
    // The shard the documents dealt it to (issue #1128); `docs` is ordered by shard, one each.
    const owner = this.docs[0]?.owners?.[index];
    if (owner === undefined || owner < 1 || owner > this.docs.length) this.refuse(`the suite "${key}" (registration index ${index}) is dealt to no shard by the documents`);
    const from = owner - 1;
    const record = this.docs[from].run.find((r) => r.index === index);
    if (record === undefined) this.refuse(`the suite "${key}" (registration index ${index}) is in no shard's record`);
    return { record, from };
  }

  /** `shard i/n` for document `from`. */
  label(from: number): string {
    const doc = this.docs[from];
    return `shard ${doc.shard.i}/${doc.shard.n}`;
  }
}

/**
 * `durationFaults`, per process (issue #1116). A merged tally's suites ran in
 * several processes, each with its own wall, so the sum is held to each
 * shard's wall over that shard's suites and to the merge's over the suites it
 * ran itself; a one-process tally is held exactly as before.
 */
function originDurationFaults(t: RunTally, wallNow: number): string[] {
  if (t.replay === null) return durationFaults(t.blocks, t.seconds, t.printedSeconds, wallNow, t.rss, t.printedRss);
  const replay = t.replay;
  const faults: string[] = [];
  for (let from = -1; from < replay.docs.length; from++) {
    const blocks = t.blocks.filter((block) => (t.origin.get(block.key) ?? -1) === from);
    const keys = new Set(blocks.map((block) => block.key));
    const only = <V>(map: ReadonlyMap<string, V>): Map<string, V> => new Map([...map].filter(([key]) => keys.has(key)));
    const wall = from === -1 ? wallNow : replay.docs[from].wallSeconds;
    const where = from === -1 ? 'the merge' : replay.label(from);
    faults.push(...durationFaults(blocks, only(t.seconds), only(t.printedSeconds), wall, only(t.rss), only(t.printedRss)).map((f) => `${where}: ${f}`));
  }
  const unknown = [...t.printedSeconds.keys()].filter((key) => !t.blocks.some((block) => block.key === key));
  for (const key of unknown) faults.push(`a duration line names the suite "${key}", which this run never called`);
  return faults;
}

/**
 * What a merge holds of each shard beyond its suites (issue #1116): a shard
 * whose own floor faulted is no part of a verdict, and a shard whose exit
 * disagrees with its own record — red with no failure in it, or green over one
 * — is a document that does not describe the run that wrote it.
 */
function replayFaults(replay: MergeReplay): string[] {
  const faults: string[] = [];
  replay.docs.forEach((doc, from) => {
    for (const fault of doc.floorFaults) faults.push(`${replay.label(from)} could not account for itself: ${fault}`);
    const failed = doc.run.reduce((sum, record) => sum + (record.block.returned ?? 0), 0);
    const expected = doc.floorFaults.length > 0 ? 2 : failed > 0 ? 1 : 2;
    if (doc.exit !== expected) {
      faults.push(`${replay.label(from)} exited ${doc.exit}, and its own record — ${failed} failure(s), ${doc.floorFaults.length} floor fault(s) — says ${expected}`);
    }
  });
  return faults;
}

/** The wall a tally's suites could have spent: every shard process's and the merge's own so far, or the one process's. */
function wallSoFar(t: RunTally, wallNow: number): number {
  return (t.replay?.docs ?? []).reduce((sum, doc) => sum + doc.wallSeconds, wallNow);
}

/**
 * The merged run's line in place of `the run: …` (issue #1116): the longest
 * shard's wall — what the run took, with the shards side by side — the walls
 * summed over every process, and the memory as each shard's own process held
 * it, since there is no one process to have ended anywhere.
 */
function mergedRunLine(t: RunTally, replay: MergeReplay, mergeWall: number, mergeRss: number): string {
  const docs = replay.docs;
  const at = (pick: (doc: ShardDocument) => number): { value: number; from: number } =>
    docs.reduce((best, doc, from) => (pick(doc) > best.value ? { value: pick(doc), from } : best), { value: -Infinity, from: 0 });
  const longest = at((doc) => doc.wallSeconds);
  const final = at((doc) => doc.finalRss);
  const high = at((doc) => doc.highWater);
  const summed = docs.reduce((sum, doc) => sum + doc.wallSeconds, 0);
  const timed = [...t.seconds.values()].reduce((sum, s) => sum + s, 0);
  const live = t.blocks.filter((block) => t.origin.get(block.key) === -1).map((block) => block.key);
  return (
    `the run: ${docs.length} shard(s) and the merge — the longest shard ${longest.value.toFixed(1)} s of wall time ` +
    `(${replay.label(longest.from)}), ${summed.toFixed(1)} s summed over the shards' processes and ${mergeWall.toFixed(1)} s in the merge's, ` +
    `${timed.toFixed(1)} s of it inside the ${t.seconds.size} suite(s) timed and ${(summed + mergeWall - timed).toFixed(1)} s of harness ` +
    `overhead outside every suite; the merge ran [${live.join(', ')}] itself; the shards ended at rss up to ${final.value} MB ` +
    `(${replay.label(final.from)}) with a high-water up to ${high.value} MB (${replay.label(high.from)}), and the merge at rss ${mergeRss} MB`
  );
}

/**
 * The memory ceiling over a merged run (issue #1116): every shard is a process,
 * so each shard's high-water is held to the bound of the platform it ran on,
 * and so is the merge's own. The one-process base bounds a shard because a
 * shard runs a subset of the same suites in a fresh process; a base per shard
 * count would be tighter, and is a later card's if the shards' marks fall so
 * far under the bound that a retention could hide beneath it.
 */
function mergedCeilingFaults(t: RunTally, replay: MergeReplay, base: MemoryBase | null): { faults: string[]; held: string[] } {
  const faults: string[] = [];
  const held: string[] = [];
  for (let from = -1; from < replay.docs.length; from++) {
    const keys = t.blocks.filter((block) => (t.origin.get(block.key) ?? -1) === from).map((block) => block.key);
    const rss = new Map([...t.rss].filter(([key]) => keys.includes(key)));
    if (rss.size === 0) continue;
    const platform = from === -1 ? process.platform : replay.docs[from].platform;
    // Issue #1490: each process is held to the row of the Bun it ran under, as it states it.
    const bunVersion = from === -1 ? Bun.version : replay.docs[from].bun;
    const runtime = memoryRuntimeName(platform, bunVersion);
    const row = memoryRowOf(base, platform, bunVersion);
    const where = from === -1 ? 'the merge' : replay.label(from);
    const ceiling = memoryCeiling(rss, row, runtime);
    // Issue #1143: each shard's children are held as its own; issue #1166:
    // each suite's under that suite's own figure, whichever shard ran it.
    const children = childrenCeiling(rss, row, runtime);
    if (ceiling.verdict === 'over' || children.verdict === 'over') {
      faults.push(...[...ceiling.faults, ...children.faults].map((fault) => `${where}: ${fault}`));
    } else {
      const childText =
        children.suites.length === 0
          ? ', no child measured'
          : children.verdict === 'no base'
            ? `, children ${children.suites.map((s) => `${s.suite} ${s.highWater} MB`).join(', ')} (no ${runtime} children's figures)`
            : `, children ${childrenHeldText(children.suites, runtime)}`;
      held.push(`${where} ${highWaterOf(rss)} MB${ceiling.bound === null ? ` (no ${runtime} base)` : ` ≤ ${ceiling.bound}`}${childText}`);
    }
  }
  return { faults, held };
}

/** What a writer of the children's figures writes (issues #1151, #1166): the figures, or none, and the words its line carries. */
interface ChildrenWrite {
  children: ChildrenFigures | undefined;
  /** Which figures were kept, added or moved, with this run's beside each — `kept core 587 MB (this run 650 MB), … at --jobs 4`. */
  said: string;
}

/** `core 587 MB, packer 389 MB` — figures in suite order, which is the order every writer writes them in. */
function childrenFiguresText(suites: Readonly<Record<string, number>>): string {
  return Object.keys(suites)
    .sort()
    .map((suite) => `${suite} ${suites[suite]} MB`)
    .join(', ');
}

/** The same figures with their keys in order, so a written document does not depend on the order a run measured its suites in. */
function sortedFigures(suites: Readonly<Record<string, number>>): Record<string, number> {
  return Object.fromEntries(Object.keys(suites).sort().map((suite) => [suite, suites[suite]]));
}

/**
 * The children's figures a writer puts in its platform's entry, given the
 * TRACKED entry's and this run's — each suite's children's high-water — or
 * the refusal naming why it cannot (issue #1166). Pure, so `TY43` drives every
 * case over forged figures; both writers — `--memory-base` and
 * `--memory-base-children` — call it, so they cannot disagree about what a
 * write does.
 *
 * ⚖️ A tracked figure is KEPT, whatever this run read, up or down. One run's
 * reading of a suite is not its figure: on the same code CI read `core`
 * 495–728 MB over 48 runs, and the bound is the figure × `CHILDREN_MARGIN`,
 * which is sized so that a figure from any one of those runs keeps every other
 * green. A writer that raised on a higher reading (the ratchet of issue #1151)
 * moved a tracked figure on noise — three times in a day on linux, each a
 * hand commit of CI's artifact — and walked the bound to the noise's top and
 * then a margin past it. Under this rule noise never moves a tracked figure,
 * so there is nothing to commit after a run.
 *
 * A suite the base holds no figure for is ADDED with this run's reading —
 * that is a new suite, not noise, and its figure is written once. Every move
 * of a tracked figure is a deliberate act with one spelling, `reset`
 * (`--reset-children-base`): the run's figures replace the tracked ones, up
 * or down, and a tracked suite this run did not measure is dropped. A figure
 * read at another `--jobs` is a different quantity — the batch each worker
 * runs is the units over `jobs` — so without `reset` that write is refused by
 * name. A run that measured no child (`--jobs 1`) keeps the tracked figures,
 * since no reading is not a lower one; under `reset` it drops them.
 */
function writtenChildren(tracked: ChildrenFigures | undefined, run: Readonly<Record<string, number>>, jobs: number, reset: boolean): ChildrenWrite | string {
  const spelling = '--reset-children-base';
  const ran = Object.keys(run);
  if (ran.length === 0) {
    if (tracked === undefined) return { children: undefined, said: `none — no child's peak was measured at --jobs ${jobs}, and the base held none` };
    if (reset) return { children: undefined, said: `dropped ${childrenFiguresText(tracked.suites)} at --jobs ${tracked.jobs} (${spelling}; this run measured no child at --jobs ${jobs})` };
    return { children: tracked, said: `kept ${childrenFiguresText(tracked.suites)} at --jobs ${tracked.jobs} (this run measured no child at --jobs ${jobs})` };
  }
  const measured: ChildrenFigures = { jobs, suites: sortedFigures(run) };
  if (tracked === undefined) return { children: measured, said: `wrote ${childrenFiguresText(run)} at --jobs ${jobs} (the base held no children's figures)` };
  if (tracked.jobs !== jobs) {
    if (!reset) {
      return (
        `the base's children's figures, ${childrenFiguresText(tracked.suites)}, were read at --jobs ${tracked.jobs} and this run's, ${childrenFiguresText(run)}, at --jobs ${jobs} — ` +
        `a figure is a reading at one --jobs, so neither holds the other; give ${spelling} to replace them with this run's`
      );
    }
    return { children: measured, said: `replaced ${childrenFiguresText(tracked.suites)} at --jobs ${tracked.jobs} → ${childrenFiguresText(run)} at --jobs ${jobs} (${spelling})` };
  }
  const names = [...new Set([...Object.keys(tracked.suites), ...ran])].sort();
  if (reset) {
    const moves = names.map((suite) => {
      const was = Object.hasOwn(tracked.suites, suite) ? `${tracked.suites[suite]}` : 'none';
      const now = Object.hasOwn(run, suite) ? `${run[suite]}` : 'none';
      return `${suite} ${was} → ${now} MB`;
    });
    return { children: measured, said: `reset ${moves.join(', ')} at --jobs ${jobs} (${spelling})` };
  }
  const added = ran.filter((suite) => !Object.hasOwn(tracked.suites, suite)).sort();
  const suites: Record<string, number> = { ...tracked.suites };
  for (const suite of added) suites[suite] = run[suite];
  const kept = Object.keys(tracked.suites)
    .sort()
    .map((suite) => `${suite} ${tracked.suites[suite]} MB (this run ${Object.hasOwn(run, suite) ? `${run[suite]} MB` : 'none'})`);
  return {
    children: { jobs, suites: sortedFigures(suites) },
    said:
      `kept ${kept.join(', ')} at --jobs ${jobs}` +
      (added.length === 0 ? '' : `; added ${added.map((suite) => `${suite} ${run[suite]} MB`).join(', ')} (the base held no figure for ${added.length === 1 ? 'it' : 'them'})`) +
      ` — a tracked figure moves only with ${spelling}`,
  };
}

/** Each suite's children's high-water in a run, keyed by suite (issue #1166): what a writer writes. */
function childrenFiguresOf(rss: ReadonlyMap<string, SuiteRss>): Record<string, number> {
  return Object.fromEntries(childrenBySuite(rss).map((c) => [c.suite, c.highWater]));
}

/** What `--memory-base-children` writes: the whole base document, and the line that says what was written. */
interface ChildrenBaseWrite {
  text: string;
  /** The entry written for the platform, which `TY41` and `TY43` read against the documents and the tracked figures. */
  entry: MemoryBaseEntry;
  /** The suite, unit and process whose child is the run's largest. */
  from: string;
  /** This run's figures: each suite's largest child, over the documents and the merge's own suites. */
  run: Record<string, number>;
  /** Which figures the write kept, added or moved (`writtenChildren`). */
  said: string;
  /** The `--jobs` every process that measured a child ran at. */
  jobs: number;
}

/**
 * The base `--memory-base-children` writes over a merged run (issue #1144), or
 * the refusal naming why it cannot be written. Pure, so `TY41` drives it over
 * the miniature's documents.
 *
 * The run's figures are `childrenFiguresOf` the merged tally's replayed `rss`
 * — each shard record's `children` and the merge's own suites' — one per
 * suite, each that suite's heaviest child, because a child's peak is its own
 * process's reading, whichever process started it. Measured, not assumed: on
 * Linux CI (run 37179080837) the merge's `run-tally` read a `bun -e` child at
 * 23 MB while the merge itself stood at 739 MB, and `TY42`'s 256 MiB child at
 * 278.3 MiB, so a child's figure carries nothing of its parent's memory. What
 * it does depend on is `--jobs`, which deals a `core` worker its batch — so
 * every process whose child entered a figure must have run at one `--jobs`,
 * and that is the figures' `jobs`.
 *
 * Only the children's half moves: the entry's `highWater`, `suites` and `bun`
 * stay as the one-process run wrote them, and an entry that does not exist is
 * refused rather than made, since a merge has no parent's figure to put in it.
 * A red tally is refused here too, beside `main` exiting before the write.
 *
 * The run's figures are then written against the `base` entry's
 * (`writtenChildren`: every tracked figure kept, a new suite's added, a move
 * only under `reset`, which is `--reset-children-base`): `base` is the TRACKED
 * document, the one `main` reads for the ceiling, never the file named after
 * the flag — that file is a destination (CI's is a fresh path under its temp
 * directory), and a destination that already exists is overwritten unread.
 */
function mergedChildrenBase(t: RunTally, replay: MergeReplay, base: MemoryBase | null, platform: string, mergeJobs: number, reset = false, bunVersion = Bun.version): ChildrenBaseWrite | string {
  const nothing = 'so nothing is written';
  const faults = replayFaults(replay);
  if (t.failures > 0 || faults.length > 0) {
    return `the merged run is red — ${t.failures} failure(s)${faults.length > 0 ? `, ${faults.join('; ')}` : ''} — and a red run's children are no base, ${nothing}`;
  }
  // Issue #1490: a row is a platform's and a Bun line's, so every shard must have run on both.
  const runtime = memoryRuntimeName(platform, bunVersion);
  const elsewhere = replay.docs.map((doc, from) => ({ doc, from })).filter(({ doc }) => memoryRuntimeName(doc.platform, doc.bun) !== runtime);
  if (elsewhere.length > 0) {
    return `${elsewhere.map(({ doc, from }) => `${replay.label(from)} ran on ${memoryRuntimeName(doc.platform, doc.bun)}`).join(', ')}, and this merge writes the ${runtime} row — ${nothing}`;
  }
  const entry = memoryRowOf(base, platform, bunVersion);
  if (entry === undefined) {
    return `${MEMORY_BASE_PATH} holds no ${runtime} row, and a merge writes only a row's children's half — the parent's high-water is a one-process run's; write the row with \`bun selftest.ts --memory-base\` first, ${nothing}`;
  }
  const top = childrenHighWaterOf(t.rss);
  if (top === null) return `no suite of the merged run measured a child's peak (a shard at --jobs 1 reads none), ${nothing}`;
  const measured: Array<{ where: string; jobs: unknown }> = [];
  for (let from = -1; from < replay.docs.length; from++) {
    const measuredHere = t.blocks.some((block) => (t.origin.get(block.key) ?? -1) === from && t.rss.get(block.key)?.children !== undefined);
    if (measuredHere) measured.push(from === -1 ? { where: 'the merge', jobs: mergeJobs } : { where: replay.label(from), jobs: replay.docs[from].jobs });
  }
  const unstated = measured.filter((m) => typeof m.jobs !== 'number' || !Number.isInteger(m.jobs) || m.jobs < 1);
  if (unstated.length > 0) return `${unstated.map((m) => m.where).join(', ')} measured a child and states no --jobs it ran at, ${nothing}`;
  const jobs = [...new Set(measured.map((m) => m.jobs as number))];
  if (jobs.length !== 1) {
    return `the processes that measured a child ran at different --jobs — ${measured.map((m) => `${m.where} at ${String(m.jobs)}`).join(', ')} — and a children's figure is a reading at one, ${nothing}`;
  }
  const origin = t.origin.get(top.suite) ?? -1;
  const run = childrenFiguresOf(t.rss);
  // Against the TRACKED entry's figures — the base this merge read for `TY40` — never the file it writes to.
  const write = writtenChildren(entry.children, run, jobs[0], reset);
  if (typeof write === 'string') return `${write}, ${nothing}`;
  const written: MemoryBaseEntry = { highWater: entry.highWater, suites: entry.suites, bun: entry.bun };
  if (write.children !== undefined) written.children = write.children;
  return {
    text: memoryBaseText(base, platform, written),
    entry: written,
    from: `"${top.unit}", suite "${top.suite}", ${origin === -1 ? 'the merge' : replay.label(origin)}`,
    run,
    said: write.said,
    jobs: jobs[0],
  };
}

// ---------------------------------------------------------------------------
// a partial run cannot read as green (#937)
// ---------------------------------------------------------------------------
//
// `--only` exists because the whole run is long and anyone iterating on one
// suite reruns all of it to read one section. What it must not become is a
// second way to print a verdict. A green over three suites is a true statement
// about three suites and nothing else, and the summary's shape — `green — N
// deliberate breaks …` — is a statement about the tree. So a partial run never
// reaches the summary: it leaves through `partialVerdict`, whose exit is 2 when
// every named suite is green, 1 when one of them failed (a red found in part is
// a red in the whole, so that verdict IS the tree's), and whose last line says
// the run was partial and names every suite it did not run.

/** What a run exits with, and the lines it says on the way out. */
interface RunVerdict {
  code: 1 | 2;
  lines: string[];
}

/**
 * The refusal for `--only` names this run never registered, or `null` when
 * there is none — the full run, or a partial one whose every name was found.
 *
 * Read off `registered`, the keys `of` was actually called with, so the list a
 * refusal offers is the registry itself rather than a copy of it. The price is
 * that the refusal comes after the named suites have run rather than before;
 * a name that is a typo leaves the ones spelled right measured and the run red
 * by name, which is the cheaper failure than a list that drifts from `main`.
 */
function onlyRefusal(tally: RunTally): RunVerdict | null {
  if (tally.only === null) return null;
  const unknown = [...tally.only].filter((name) => !tally.registered.includes(name));
  if (unknown.length === 0) return null;
  return {
    code: 2,
    lines: [
      `rigc selftest: --only names ${unknown.length} suite(s) this run does not register: ` +
        `${unknown.map((name) => `"${name}"`).join(', ')} — nothing under that name was measured`,
      `  the suites this run registers, in the order it runs them: ${tally.registered.join(', ')}`,
    ],
  };
}

/**
 * How a run with `--only` ends, or `null` when it is not partial — no flag, or
 * a flag that named every suite, which is the full run spelled longhand and
 * gets the full run's summary and exit code.
 *
 * Called after the floor, so every suite it counts has been held to it: a
 * skipped suite opened one section and printed one `SKIP`, and a named one
 * ran and printed its cases.
 */
function partialVerdict(tally: RunTally): RunVerdict | null {
  if (tally.only === null || tally.skipped.length === 0) return null;
  const ran = tally.blocks.map((block) => block.key);
  const skipped = tally.skipped.map((block) => block.key);
  const partial =
    `rigc selftest: PARTIAL run (--only) — not a verdict on the tree. ${ran.length} suite(s) ran ` +
    `[${ran.join(', ')}] over ${tally.total} case line(s); ${skipped.length} suite(s) were not run ` +
    `[${skipped.join(', ')}]. Run \`bun run selftest\` without --only before a pull request.`;
  const bad = tally.failures;
  return bad > 0 ? { code: 1, lines: [`rigc selftest: ${bad} control(s) failed`, partial] } : { code: 2, lines: [partial] };
}

// ---------------------------------------------------------------------------
// a figure in the summary comes off the run, never out of the source (#451)
// ---------------------------------------------------------------------------
//
// `countOf` refuses a number no suite produced, but it can only refuse a number
// somebody ASKED it for. The other half — a figure typed straight into the
// summary's prose, which asks nothing and is therefore never wrong out loud —
// is what issue #439 found four of and left standing, and what #451 settles.
// So this reads the summary's own source and refuses a hand-written one.
//
// ⚠️ The trap the whole check has to get past is that the summary is FULL of
// literal numbers that are not figures: "2 of them a spine-core round trip",
// "26.25 degrees", "[0, 360)", "0 / 255", "`v + 360 === 360`". A scanner that
// refused all of those would need an exception table beside it, and a
// hand-kept exception table is the same defect one file over. So the rule is
// structural rather than lexical, and it comes from the summary's own grammar:
// **it is a list, and every clause of it opens with `+ ` — the head of the list
// with `green — ` — followed immediately by that clause's figure.** A figure the
// run produced arrives through a hole between two literal chunks, because an
// interpolation or a concatenation supplies it. A figure somebody typed sits
// INSIDE a chunk, as a digit right after the opening. Prose numbers are never
// in that position: they sit mid-sentence, after a word.
//
// 🔒 Two-sided, for the reason `TY01` and `CUR01` are. A scanner that stops
// matching does not go red, it goes quiet — a summary rewritten into a shape
// with no `+ ` clauses in it would report a clean tree over nothing at all. So
// `TY10` also requires that every `n('key')` in the region — the derivation
// this file actually uses — sits at one of the openings the scanner found, and
// `TY11` plants a hand-written figure on a miniature summary to watch it fault
// and keeps the same text with the figure interpolated as the negative control.

/**
 * The line the summary's own source begins after, and the line it ends before.
 *
 * ⚠️ `SUMMARY_START` is spelled in two pieces because a file that reads itself
 * finds itself first: written whole, this constant IS the earliest match for
 * it, and the scan then reads the block comment above — including `TY11`'s
 * deliberately planted miniature — instead of the summary. Measured before the
 * split: 4 written figures reported, every one of them this suite's own test
 * data. It is safe to reword the anchor and unsafe to rejoin it, and neither
 * mistake is silent: the region is not found, and `TY10` goes red rather than
 * reporting a clean tree over the wrong text.
 */
const SUMMARY_START = 'const n = (key: string)' + ': number => tally.countOf(key);';
/** Safe whole, because the source spells the newline `\n` as two characters and this is one. */
const SUMMARY_END = '\nmain();';

/** One run of text the summary emits literally, and where that run ends in the region. */
interface SummaryChunk {
  /** The text itself, with `\n` and friends resolved to what they print. */
  text: string;
  /** Offset in the region just past the run — where an interpolation takes over. */
  end: number;
}

/** The escapes this file's summary actually uses. Anything else is its own character. */
const SUMMARY_ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r' };

/**
 * Every run of literal text a stretch of source emits, comments and
 * interpolated expressions taken out.
 *
 * A stack rather than a loop over quotes, because `${}` nests: the summary's
 * mesh-rung clause puts a whole `', + ' + n('mesh-check') + '…'` inside one, and
 * a reader that skipped interpolation bodies wholesale would lose that clause's
 * opening and report it as prose.
 *
 * `blankText` blanks the string bodies out of `code` as well as the comments,
 * which is what the constant scan below needs and what the figure scan must NOT
 * have: `derivedFiguresAtOpenings` reads `n('key')` out of `code`, and blanking
 * the quoted key would take the derivation the whole check is looking for.
 */
function summaryChunks(region: string, blankText = false): { chunks: SummaryChunk[]; code: string } {
  const chunks: SummaryChunk[] = [];
  // The region with every comment blanked to spaces, offsets untouched. A
  // comment emits nothing, so anything read out of the code — the `n('…')`
  // calls below — has to be read out of this and not out of the raw text: this
  // very block quotes one, and the scan would count it.
  const code = region.split('');
  const blank = (from: number, to: number): void => {
    for (let k = from; k < to; k++) if (code[k] !== '\n') code[k] = ' ';
  };
  const stack: Array<{ kind: 'code'; depth: number } | { kind: 'text'; quote: string; text: string }> = [{ kind: 'code', depth: 0 }];
  let i = 0;
  while (i < region.length) {
    const top = stack[stack.length - 1];
    const ch = region[i];
    if (top.kind === 'code') {
      if (ch === '/' && region[i + 1] === '/') {
        const opened = i;
        while (i < region.length && region[i] !== '\n') i++;
        blank(opened, i);
        continue;
      }
      if (ch === '/' && region[i + 1] === '*') {
        const close = region.indexOf('*/', i + 2);
        const opened = i;
        i = close < 0 ? region.length : close + 2;
        blank(opened, i);
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        stack.push({ kind: 'text', quote: ch, text: '' });
        if (blankText) blank(i, i + 1);
        i++;
        continue;
      }
      if (ch === '{') top.depth++;
      else if (ch === '}') {
        if (top.depth === 0 && stack.length > 1) {
          stack.pop();
          i++;
          continue;
        }
        top.depth--;
      }
      i++;
      continue;
    }
    if (ch === '\\') {
      top.text += SUMMARY_ESCAPES[region[i + 1]] ?? region[i + 1];
      if (blankText) blank(i, i + 2);
      i += 2;
      continue;
    }
    if (ch === top.quote) {
      chunks.push({ text: top.text, end: i });
      stack.pop();
      if (blankText) blank(i, i + 1);
      i++;
      continue;
    }
    if (top.quote === '`' && ch === '$' && region[i + 1] === '{') {
      chunks.push({ text: top.text, end: i });
      top.text = '';
      stack.push({ kind: 'code', depth: 0 });
      if (blankText) blank(i, i + 2);
      i += 2;
      continue;
    }
    top.text += ch;
    if (blankText) blank(i, i + 1);
    i++;
  }
  return { chunks, code: code.join('') };
}

/**
 * Where a clause of the summary opens: at the head of the list, or at a `+ `
 * that begins a chunk, follows the `, ` of the previous clause, or begins a
 * continuation line. Never a `+ ` mid-sentence — that is arithmetic somebody is
 * quoting, and the summary quotes one.
 */
const SUMMARY_CLAUSE_OPENING = /(?:^|, |\n {2})\+ |green — /g;

/** What one pass of the scanner found in the summary's source. */
interface SummaryScan {
  /** Clause openings found. Zero means the scanner stopped recognising the summary. */
  openings: number;
  /** Openings a run-produced value fills, i.e. the literal text stops there. */
  derived: number;
  /** Openings a typed digit fills, quoted with enough text to find them by. */
  written: string[];
}

/** Read one stretch of summary source for figures that were typed rather than counted. */
function scanSummaryFigures(region: string): { scan: SummaryScan; chunks: SummaryChunk[]; code: string } {
  const { chunks, code } = summaryChunks(region);
  const scan: SummaryScan = { openings: 0, derived: 0, written: [] };
  for (const chunk of chunks) {
    SUMMARY_CLAUSE_OPENING.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = SUMMARY_CLAUSE_OPENING.exec(chunk.text)) !== null) {
      const at = match.index + match[0].length;
      scan.openings++;
      if (at >= chunk.text.length) scan.derived++;
      else if (chunk.text[at] >= '0' && chunk.text[at] <= '9') {
        scan.written.push(chunk.text.slice(Math.max(0, match.index - 30), at + 40).replace(/\n/g, '\\n'));
      }
    }
  }
  return { scan, chunks, code };
}

/** True when this chunk's last clause opening is the last thing in it — i.e. a value follows. */
function endsOnClauseOpening(text: string): boolean {
  SUMMARY_CLAUSE_OPENING.lastIndex = 0;
  let last = -1;
  let match: RegExpExecArray | null;
  while ((match = SUMMARY_CLAUSE_OPENING.exec(text)) !== null) last = match.index + match[0].length;
  return text.length > 0 && last === text.length;
}

/**
 * The tally reads in a stretch of summary code — comments already blanked — and
 * whether each one sits at a clause opening, which is how the scanner proves it
 * is looking where the figures are and not past them.
 */
function derivedFiguresAtOpenings(code: string, chunks: readonly SummaryChunk[]): { calls: string[]; misplaced: string[] } {
  const calls: string[] = [];
  const misplaced: string[] = [];
  // `/` because a phase of a suite is asked for as `diff/identity` (issue
  // #453). A pattern that did not admit one would not FAULT on the phases — it
  // would stop seeing them, and `TY10`'s "every derivation sits at an opening"
  // clause would be checking two fewer things while still printing green.
  const pattern = /\bn\('([A-Za-z0-9/-]+)'\)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(code)) !== null) {
    calls.push(match[1]);
    let before: SummaryChunk | null = null;
    for (const chunk of chunks) {
      if (chunk.end <= match.index && (before === null || chunk.end > before.end)) before = chunk;
    }
    if (!endsOnClauseOpening(before?.text ?? '')) misplaced.push(match[1]);
  }
  return { calls, misplaced };
}

// ---------------------------------------------------------------------------
// the figure one hop outside the summary, where the scanner cannot see it (#453)
// ---------------------------------------------------------------------------
//
// `TY10` refuses a digit typed at a clause opening, and that is the whole of
// what it can see. A figure held in a constant arrives at the same opening
// through an interpolation — which is EXACTLY the shape a derived figure has —
// so the scanner reads a hand-written number as one the run produced.
//
// Measured on this tree before the check existed: `DIFF_IDENTITY_CONTROLS`, set
// to 99 over a diff suite that printed 15 case lines of which 6 were identity
// controls, ran to 568 PASS, 0 FAIL, exit 0, with the summary printing "+ 99
// diff identity controls". The sibling constant did the same thing before #452
// removed it.
//
// 🔒 The rule is the narrowest one that needs no exception table beside it, and
// that is why it can be green: a top-level constant whose value is one bare
// number, which the summary names, and which NOTHING outside the summary reads.
// Each of those three does work.
//   - one bare number, because a TABLE is not a figure: `DIFF_CASES.length` and
//     `RIG_MUTANTS.length` move when the loops over them do, which is a
//     derivation and not a claim.
//   - named by the summary, because a constant the summary never mentions is
//     not a figure the summary states.
//   - read by nothing else, because a constant a suite also reads is checked BY
//     that suite: `DIFF_AGNOSTIC_MEASURES` is asserted against the report it
//     counts, and would go red on its own if it drifted. What is left over is a
//     number that drives nothing, is compared with nothing, and is nevertheless
//     printed as a fact about the run.
//
/**
 * Resolve bindings using only the harness sources. All files are roots of this
 * virtual program, so relative imports resolve without opening dependencies.
 */
function tallyHarnessBindings(sources: TallyHarnessSources) {
  const prefix = '/_rigc_selftest_sources_';
  const texts = new Map([...sources].map(([path, text]) => [prefix + '/' + path, text]));
  const options: ts.CompilerOptions = {
    noLib: true,
    noResolve: true,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    moduleDetection: ts.ModuleDetectionKind.Force,
    types: [],
  };
  const host = ts.createCompilerHost(options);
  host.getCurrentDirectory = () => prefix;
  host.fileExists = (path) => texts.has(path);
  host.readFile = (path) => texts.get(path);
  host.directoryExists = (dir) => [...texts.keys()].some((path) => path.startsWith(dir + '/'));
  host.realpath = (path) => path;
  const program = ts.createProgram([...texts.keys()], options, host);
  const checker = program.getTypeChecker();
  const declarationOf = (node: ts.Identifier): ts.Declaration | undefined => {
    const parent = node.parent;
    const symbol = ts.isShorthandPropertyAssignment(parent) && parent.name === node
      ? checker.getShorthandAssignmentValueSymbol(parent)
      : checker.getSymbolAtLocation(node);
    if (symbol === undefined) return undefined;
    return (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol).valueDeclaration;
  };
  return {
    runner: program.getSourceFile(prefix + '/selftest.ts'),
    trees: program.getSourceFiles(),
    declarationOf,
  };
}

/** What one pass of the constant scan found. */
interface ConstantScan {
  /** Top-level constants declared. Zero means the declaration scan stopped matching. */
  declared: number;
  /** Identifiers the summary's own code names. Zero means the region scan stopped matching. */
  named: number;
  /** Declared constants the summary names, whether or not they are figures. */
  referenced: string[];
  /** The figures: numeric, named by the summary, and read by nothing outside it. */
  written: string[];
}

/** A read follows its declaration through imports and ignores comments, prose and shadowed names. */
function summaryOnlyConstants(bindings: ReturnType<typeof tallyHarnessBindings>, from: number, to: number): ConstantScan {
  const declared = new Map<ts.Declaration, { name: string; numeric: boolean }>();
  for (const tree of bindings.trees) {
    for (const statement of tree.statements) {
      if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)) continue;
      for (const one of statement.declarationList.declarations) {
        if (!ts.isIdentifier(one.name)) continue;
        const init = one.initializer;
        const numeric = init !== undefined && (
          ts.isNumericLiteral(init) ||
          (ts.isPrefixUnaryExpression(init) && init.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(init.operand))
        );
        declared.set(one, { name: one.name.text, numeric });
      }
    }
  }

  const named = new Set<string>();
  const referenced = new Set<ts.Declaration>();
  const inSummary = (node: ts.Node): void => {
    if (node.end <= from || node.pos >= to) return;
    if (ts.isIdentifier(node) && node.getStart() >= from && node.end <= to) {
      named.add(node.text);
      const declaration = bindings.declarationOf(node);
      if (declaration !== undefined && declared.has(declaration)) referenced.add(declaration);
    }
    ts.forEachChild(node, inSummary);
  };
  if (bindings.runner !== undefined) ts.forEachChild(bindings.runner, inSummary);

  const onlySummary = new Set([...referenced].filter((one) => declared.get(one)?.numeric));
  const outside = (node: ts.Node, runner: boolean): void => {
    if (onlySummary.size === 0 || ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (runner && node.pos >= from && node.end <= to) return;
    if (ts.isIdentifier(node)) {
      const declaration = bindings.declarationOf(node);
      if (declaration !== undefined && ts.isVariableDeclaration(declaration) && declaration.name !== node) {
        onlySummary.delete(declaration);
      }
    }
    ts.forEachChild(node, (child) => outside(child, runner));
  };
  if (onlySummary.size > 0) {
    for (const tree of bindings.trees) ts.forEachChild(tree, (node) => outside(node, tree === bindings.runner));
  }

  const names = (set: ReadonlySet<ts.Declaration>): string[] =>
    [...declared].flatMap(([one, { name }]) => set.has(one) ? [name] : []);
  return { declared: declared.size, named: named.size, referenced: names(referenced), written: names(onlySummary) };
}

/**
 * The tally against the ways it could count wrong, and the floor against the
 * ways a suite goes quiet (issue #439).
 *
 * ⭐ `TY01` is the two-sided half everything else rests on: the scanner is held
 * against the lines `reportCase` — the printer nearly every suite here uses —
 * actually emits, so a change to the shape of a case line faults here instead of
 * quietly taking the count down. The rest plant, on synthetic blocks, each way a
 * run can stop covering what its summary says it covers.
 */
function runRunTallySuite(live: RunTally): number {
  console.log("\n── the run's own tally of itself (issue #439) ──");
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  /** Everything a run prints while `emit` runs, captured instead of printed. */
  const captured = (emit: () => void): string[] => {
    const lines: string[] = [];
    const real = console.log;
    console.log = (...args: unknown[]): void => {
      lines.push(args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' '));
    };
    try {
      emit();
    } finally {
      console.log = real;
    }
    return lines;
  };

  const block = (over: Partial<SuiteBlock>): SuiteBlock => ({
    key: 'suite',
    ran: true,
    controls: 3,
    quiet: 0,
    headers: 1,
    fails: 0,
    returned: 0,
    names: [],
    ...over,
  });
  const gutterOf = (...words: string[]): Map<string, number> => {
    const counted = new Map<string, number>();
    for (const word of words) counted.set(word, (counted.get(word) ?? 0) + 1);
    return counted;
  };
  /** A healthy run: two suites that ran, one that said out loud that it did not. */
  const healthy = [block({ key: 'alpha', controls: 2 }), block({ key: 'beta', controls: 3 }), block({ key: 'gamma', ran: false, controls: 0, quiet: 1 })];
  const healthyGutter = gutterOf('PASS', 'PASS', 'PASS', 'PASS', 'FAIL', 'SKIP');
  const healthyTotal = 5;

  // --- TY01: the scanner against the lines this file actually prints ---------
  const passLines = captured(() => {
    reportCase('TY_PROBE', true, 'a detail line', 'an origin line');
  });
  const failLines = captured(() => {
    reportCase('TY_PROBE', false, 'a detail line', 'an origin line');
  });
  const gutterLines = (lines: string[]): string[] => lines.filter((line) => gutterWord(line) !== null);
  say(
    'TY01_THE_SCANNER_READS_THE_CASE_LINES_THIS_FILE_PRINTS_AND_NOTHING_ELSE',
    passLines.length === 3 &&
      failLines.length === 1 &&
      gutterLines(passLines).length === 1 &&
      gutterLines(failLines).length === 1 &&
      gutterWord(gutterLines(passLines)[0]) === 'PASS' &&
      gutterWord(gutterLines(failLines)[0]) === FAIL_GUTTER &&
      VERDICT_GUTTER.includes('PASS') &&
      VERDICT_GUTTER.includes(FAIL_GUTTER),
    // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). Two terms went
    // unread and both are readings of ONE value — the vocabulary constant — so
    // printing it once names either of them outright, where a list would be two
    // rows restating the same array. Planted with `FAIL` taken out of
    // `VERDICT_GUTTER`, the old line printed `{PASS} and {FAIL}` and the
    // sentence around it was true in every clause: the term that fell was the
    // tally's own vocabulary, which was nowhere on it.
    `a green case prints ${passLines.length} line(s) and a red one ${failLines.length}, of which exactly one each ` +
      `is a case line — {${gutterLines(passLines).map((line) => gutterWord(line)).join(', ')}} and ` +
      `{${gutterLines(failLines).map((line) => gutterWord(line)).join(', ')}} — and its detail and origin lines ` +
      `are not counted; the tally's verdict vocabulary is {${VERDICT_GUTTER.join(', ')}}, of which ${FAIL_GUTTER} ` +
      'is the failing word',
    'the count is taken off the printed line, so the shape of that line is the derivation: if a case line moved to ' +
      'a different indent or a different word, every count in the summary would fall and nothing would go red',
  );

  // --- TY02: the vocabulary THIS run has printed, against the known one ------
  const unknown = [...live.gutter.keys()].filter((word) => !VERDICT_GUTTER.includes(word) && !QUIET_GUTTER.includes(word));
  const verdictsSoFar = [...live.gutter].filter(([word]) => VERDICT_GUTTER.includes(word)).reduce((total, [, n]) => total + n, 0);
  say(
    'TY02_EVERY_GUTTER_WORD_THIS_RUN_HAS_PRINTED_IS_ONE_THE_TALLY_KNOWS',
    unknown.length === 0 && verdictsSoFar > 0 && live.blocks.length > 0,
    unknown.length > 0
      ? `this run printed under gutter word(s) the tally does not know: ${unknown.join(', ')}`
      : `${live.blocks.length} suite(s) tallied so far, ${verdictsSoFar} case line(s) recognised, gutter vocabulary ` +
        `{${[...live.gutter.keys()].sort().join(' ')}} — all of it known`,
    'the synthetic plants below prove the floor fires; this one proves the floor is looking at the real run, which ' +
      'is the half a table of synthetic blocks cannot supply',
  );

  // --- TY03: the floor, red-first on a suite that went to zero --------------
  const emptied = [block({ key: 'alpha', controls: 2 }), block({ key: 'beta', controls: 0 }), healthy[2]];
  const emptiedFaults = tallyFaults(emptied, gutterOf('PASS', 'PASS', 'SKIP'), 2);
  // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). One term of three
  // went unread — the negative half, that the healthy set faults in no way —
  // and it was stated as a CONSTANT CLAUSE that IS the term: "the healthy set
  // faults in no way" is the assertion, not a reading of it. Planted with the
  // healthy set's "beta" emptied, the old line printed that clause word for
  // word on the run where the healthy set faulted. `B12`'s shape (#636), in the
  // suite that exists to refuse exactly this.
  const healthyFaults = tallyFaults(healthy, healthyGutter, healthyTotal);
  say(
    'TY03_A_SUITE_THAT_RAN_AND_MEASURED_NOTHING_IS_NAMED',
    healthyFaults.length === 0 &&
      emptiedFaults.length === 1 &&
      emptiedFaults[0].includes('"beta"'),
    `the healthy set faults in ${healthyFaults.length === 0 ? 'no way' : `${healthyFaults.length} way(s) — ${healthyFaults.join('; ')}`}` +
      `; the same set with "beta" emptied faults once — ${emptiedFaults[0] ?? 'nothing'}`,
    'two-sided on purpose: a floor that only ever reports is satisfied by a checker that reports on everything, and ' +
      'the run this gate protects is green almost always',
  );

  // --- TY04: the floor is per suite, never on their sum ---------------------
  //
  // ⚠️ This is the shape issue #439 is about. The `DW` suite grew from 24 cases
  // to 29 while its stated floor stayed at 24; the run stayed green because a
  // sum that is too low still clears. Here the emptied set's TOTAL is HIGHER
  // than the healthy one's and one suite is nevertheless dead.
  const grown = [block({ key: 'alpha', controls: 20 }), block({ key: 'beta', controls: 0 }), healthy[2]];
  const grownFaults = tallyFaults(grown, gutterOf(...Array<string>(20).fill('PASS'), 'SKIP'), 20);
  const controlsIn = (blocks: readonly SuiteBlock[]): number => blocks.reduce((total, one) => total + one.controls, 0);
  const grownControls = controlsIn(grown);
  const healthyControls = controlsIn(healthy);
  // ⚠️ `summedFloorHolds` used to be a term of the verdict that the detail did
  // not read, and the detail spelled the same comparison out as a LITERAL — "is
  // higher than" — over two interpolated totals. Planted at `controls: 1` in
  // place of 20 this line printed *"a set whose total (1) is higher than the
  // healthy set's (5)"*, asserting on its own red run the comparison the
  // verdict had just refused (issue #519). The figures were never the problem:
  // they were interpolated, current and correct, and the words over them were
  // not derived from anything.
  const ty04Probes = [
    ...(grownControls > healthyControls
      ? []
      : [
          `the grown set totals ${grownControls} case line(s) and the healthy set ${healthyControls}: this case ` +
            'says something only while the grown total is the HIGHER of the two, and here it is not',
        ]),
    ...(grownFaults.length === 1
      ? []
      : [`the grown set faulted ${grownFaults.length} time(s) rather than once: ${grownFaults.join('; ') || 'nothing'}`]),
    ...(grownFaults[0]?.includes('"beta"') === true
      ? []
      : [`the fault raised does not name the dead suite: ${grownFaults[0] ?? 'nothing'}`]),
  ];
  const ty04Held = ty04Probes.length === 0;
  say(
    'TY04_THE_FLOOR_IS_PER_SUITE_SO_A_HIGHER_TOTAL_DOES_NOT_HIDE_A_DEAD_ONE',
    ty04Held,
    probeDetail(
      ty04Held,
      ty04Probes,
      `a set whose total (${grownControls}) is higher than the healthy set's (${healthyControls}) still faults, ` +
        `because "beta" is dead: ${grownFaults[0] ?? 'nothing'}`,
    ),
    'the floor this replaced was one number over the whole run, and a growing suite pays for a dead one under a sum',
  );

  // --- TY05: a suite call nobody wrapped ------------------------------------
  const unwrapped = tallyFaults(healthy, healthyGutter, healthyTotal + 4);
  // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). Exactly one term of
  // the verdict below went unread, and its two siblings are already named by
  // `unwrapped[0]`, so a list here would rewrite two branches that are right to
  // repair one that is not. What that term printed was "agree in no faults" —
  // the wanted answer, stated flat, on the run raised by them not agreeing.
  const wrapped = tallyFaults(healthy, healthyGutter, healthyTotal);
  say(
    'TY05_CASE_LINES_PRINTED_OUTSIDE_EVERY_TALLIED_SUITE_ARE_NAMED',
    unwrapped.length === 1 && unwrapped[0].includes('4 case line(s)') && wrapped.length === 0,
    `4 case lines printed by nobody's suite fault — ${unwrapped[0] ?? 'nothing'} — and the same blocks with the ` +
      `run's own count ${wrapped.length === 0 ? 'agree in no faults' : `fault in ${wrapped.length}: ${wrapped.join('; ')}`}`,
    'the counts are derived, so the way this stops covering the run is a suite that is called and never wrapped: ' +
      'its cases would print, pass, and belong to no block',
  );

  // --- TY06: one section per suite ------------------------------------------
  const noHeader = tallyFaults([block({ key: 'alpha', headers: 0 })], gutterOf('PASS', 'PASS', 'PASS'), 3);
  const twoHeaders = tallyFaults([block({ key: 'alpha', headers: 2 })], gutterOf('PASS', 'PASS', 'PASS'), 3);
  const mute = tallyFaults([block({ key: 'alpha', ran: false, controls: 0, quiet: 0, headers: 1 })], gutterOf(), 0);
  say(
    'TY06_A_BLOCK_IS_ONE_SECTION_AND_A_SUITE_THAT_DID_NOT_RUN_SAYS_SO',
    noHeader.length === 1 &&
      twoHeaders.length === 1 &&
      noHeader[0].includes('0 section') &&
      twoHeaders[0].includes('2 section') &&
      mute.some((fault) => fault.includes('printed no line saying so')),
    `a block over no section and a block over two both fault (${noHeader[0] ?? 'nothing'}; ${twoHeaders[0] ?? 'nothing'}), ` +
      `and a suite that opened a section, did not run and said nothing faults too (${mute.find((f) => f.includes('saying so')) ?? 'nothing'})`,
    'a wrapper that brackets two suite calls at once would make one of them uncountable and both of them look ' +
      'covered, and a suite that skips in silence reads exactly like a suite with no cases',
  );

  // --- TY07: the scanner going blind rather than red ------------------------
  const strange = tallyFaults(healthy, gutterOf('PASS', 'PASS', 'PASS', 'PASS', 'FAIL', 'SKIP', 'WARN'), healthyTotal);
  const nothing = tallyFaults([block({ key: 'alpha', controls: 0, ran: false, quiet: 1 })], gutterOf('SKIP'), 0);
  say(
    'TY07_AN_UNKNOWN_GUTTER_WORD_AND_A_SCAN_THAT_MATCHED_NOTHING_BOTH_FAULT',
    strange.length === 1 && strange[0].includes('"WARN"') && nothing.some((fault) => fault.includes('matched nothing')),
    `a line under an unrecognised gutter word faults (${strange[0] ?? 'nothing'}) and a run in which not one case ` +
      `line was recognised faults (${nothing.find((f) => f.includes('matched nothing')) ?? 'nothing'})`,
    "CUR01's argument on this surface: a scanner that stops matching does not go red, it goes quiet, and every " +
      'count in the summary would come down with it while the run still printed green',
  );

  // --- TY08: the summary cannot describe a suite this run does not have -----
  const absent = new RunTally();
  absent.of('never-measured', () => null, { ran: () => false });
  const threw = (read: () => number): string | null => {
    try {
      read();
      return null;
    } catch (err) {
      return (err as Error).message;
    }
  };
  const liveKey = live.blocks[0]?.key ?? '';
  const unknownKeyMessage = threw(() => absent.countOf('a-suite-nobody-ran'));
  const emptyKeyMessage = threw(() => absent.countOf('never-measured'));
  say(
    'TY08_THE_SUMMARY_CANNOT_STATE_A_COUNT_NO_SUITE_PRODUCED',
    unknownKeyMessage !== null &&
      unknownKeyMessage.includes('a-suite-nobody-ran') &&
      emptyKeyMessage !== null &&
      emptyKeyMessage.includes('never-measured') &&
      liveKey !== '' &&
      threw(() => live.countOf(liveKey)) === null &&
      live.countOf(liveKey) === (live.blocks[0]?.controls ?? -1),
    `asking for a suite that never ran refuses (${unknownKeyMessage ?? 'it did not'}), asking for one that measured ` +
      `nothing refuses (${emptyKeyMessage ?? 'it did not'}), and asking for "${liveKey}" returns the ` +
      `${live.countOf(liveKey)} case line(s) it actually printed`,
    'the other direction of #439: a summary that names a suite the run does not have would otherwise print a ' +
      'number for it, and the number would be whatever the last edit left behind',
  );

  // --- TY09: a suite that did not run and printed nothing at all ------------
  //
  // ⚠️ The one hole in the floor that was not about what a section SAID. Every
  // other clause of `tallyFaults` reads a suite's own output, so a suite that
  // returns before printing a header is judged by nothing: `runAtlasReaderSuite`
  // did exactly that whenever `examples/` was absent, and the five suites beside
  // it printed a header and a SKIP into the same blank (issue #451).
  const alive = block({ key: 'alpha', controls: 1 });
  const invisible = tallyFaults([alive, block({ key: 'beta', ran: false, controls: 0, quiet: 0, headers: 0 })], gutterOf('PASS'), 1);
  const announced = tallyFaults([alive, block({ key: 'beta', ran: false, controls: 0, quiet: 1, headers: 1 })], gutterOf('PASS', 'SKIP'), 1);
  const silentBlocks = live.blocks.filter((one) => !one.ran && one.headers === 0);
  // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). One term of the
  // five goes unread — `announced`, the negative control the origin line below
  // calls load-bearing — and the other four already reach the reader, three
  // through `invisible[0]` and one through the `EXCEPT` clause this sentence
  // already carries. So the repair is the same shape that clause is: bind the
  // count, and let the sentence say what it found rather than what it wanted.
  // What it said before was "faults in no way", printed by the FAIL that it
  // faulting raised.
  say(
    'TY09_A_SUITE_THAT_DID_NOT_RUN_AND_OPENED_NO_SECTION_IS_NAMED',
    invisible.length === 1 &&
      invisible[0].includes('"beta"') &&
      invisible[0].includes('opened no section at all') &&
      announced.length === 0 &&
      silentBlocks.length === 0,
    `a suite that did not run and printed nothing faults (${invisible.find((f) => f.includes('no section')) ?? 'it did not'}); ` +
      `the same suite having opened a section and said SKIP ${announced.length === 0 ? 'faults in no way' : `faults anyway: ${announced.join('; ')}`}; and of the ${live.blocks.length} suite(s) ` +
      `tallied so far, the ${live.blocks.filter((one) => !one.ran).length} that did not run all opened one` +
      (silentBlocks.length === 0 ? '' : ` EXCEPT ${silentBlocks.map((one) => one.key).join(', ')}`),
    'the negative control is the load-bearing half — a floor that faulted on every suite that did not run would ' +
      'refuse the five that report their absence correctly, and the point is the DIFFERENCE between a suite that ' +
      'says it was skipped and one that leaves a blank a reader cannot tell from a suite that does not exist',
  );

  // --- TY10: no figure in the summary was typed rather than counted ---------
  const selftestPath = resolve(import.meta.dir, 'selftest.ts');
  const source = readFileSync(selftestPath, 'utf8');
  const from = source.indexOf(SUMMARY_START);
  const to = from < 0 ? -1 : source.indexOf(SUMMARY_END, from);
  const summarySource = from < 0 || to < 0 ? null : source.slice(from + SUMMARY_START.length, to);
  const read = summarySource === null ? null : scanSummaryFigures(summarySource);
  const placed = read === null ? null : derivedFiguresAtOpenings(read.code, read.chunks);
  say(
    'TY10_EVERY_FIGURE_IN_THE_SUMMARY_COMES_OFF_THE_RUN_AND_NONE_IS_WRITTEN_INTO_IT',
    summarySource !== null &&
      read !== null &&
      placed !== null &&
      read.scan.written.length === 0 &&
      read.scan.openings > 0 &&
      read.scan.derived > 0 &&
      placed.calls.length > 0 &&
      placed.misplaced.length === 0,
    summarySource === null
      ? `the summary's own source was not found between ${JSON.stringify(SUMMARY_START)} and ${JSON.stringify(SUMMARY_END)} — ` +
        'the scan has nothing to read and cannot report a clean one'
      : `${read?.chunks.length ?? 0} literal run(s) of text, ${read?.scan.openings ?? 0} clause opening(s) of which ` +
        `${read?.scan.derived ?? 0} are filled by a value this run produced, and ${placed?.calls.length ?? 0} ` +
        `\`n('…')\` call(s) all sitting at one` +
        (placed !== null && placed.misplaced.length > 0 ? ` EXCEPT ${placed.misplaced.join(', ')}` : '') +
        (read !== null && read.scan.written.length > 0
          ? `; ${read.scan.written.length} figure(s) are written into the text rather than counted: ${read.scan.written.map((one) => `…${one}…`).join(' | ')}`
          : '; none is written into the text'),
    'the half `countOf` cannot reach: it refuses a number nobody produced, but only when the summary ASKS for ' +
      'one, and a digit typed into the prose asks for nothing. The three clauses left standing by #439 were each ' +
      'that — and each disagreed with its own suite. The last three conditions are the scanner held against the ' +
      'real region, because a summary rewritten into a shape with no clause openings in it would report a clean ' +
      'tree over nothing at all',
  );

  // --- TY11: the scanner planted, and the prose it must not fault on --------
  //
  // The mutant is on a miniature summary rather than on the real one, because
  // the real one is what the run must keep printing. What it carries is the
  // exact ambiguity the rule has to survive: a figure the run supplies, a figure
  // somebody typed, and two prose numbers — one mid-sentence and one inside the
  // arithmetic this summary really does quote (`v + 360 === 360`).
  const prose = "'…the wrap shown to REACH 360 from a threshold bisected on `v + 360 === 360`, 2 of them a round trip…'";
  const planted = `\`rigc selftest: green — \${breaks} breaks, + 4 static-rig controls, \` + '+ ' + n('event') + ' event controls (' + ${prose} + ')'`;
  const repaired = planted.replace('+ 4 static-rig controls', () => "+ ${n('static-rig')} static-rig controls");
  const plantedScan = scanSummaryFigures(planted);
  const repairedScan = scanSummaryFigures(repaired);
  const commented = scanSummaryFigures(`// states 6, run prints 11: , + 4 static-rig controls\n${repaired}`);
  // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). One term of six
  // went unread — the comment case — and it was stated as a CONSTANT CLAUSE
  // that IS the term: "a COMMENT quoting the stale figure faults in no way
  // either" asserts the verdict instead of reading it. Planted with the summary
  // scanner keeping a `//` comment as text instead of blanking it away, the old
  // line printed that clause word for word on the run where the comment faulted
  // — `B12`'s shape (#636), and `TY14`'s own origin sentence says this is the
  // sharpest of these negatives. The reading is spelled INLINE so the sweep can
  // see the repair.
  //
  // ⚠️ The other two clauses of the same sentence were the same defect and were
  // left standing then (issue #638). "faults in no way" and "all N of them
  // filled by a value" are `repairedScan.scan.written.length === 0` and
  // `repairedScan.scan.derived === repairedScan.scan.openings` written flat, and
  // one plant printed both false beside their own operands — `faults in no way
  // over 5 opening(s), all 3 of them filled by a value` — while the comment
  // clause three words later, the one already conditioned, told the truth.
  // 🔑 The two cannot be separated in one direction and can in the other:
  // `scanSummaryFigures` increments `derived` OR pushes to `written` for the
  // same opening, so a typed figure moves both, while an opening followed by
  // neither a digit nor the end of the chunk moves `derived` alone.
  say(
    'TY11_A_PLANTED_FIGURE_FAULTS_WHILE_THE_PROSE_BESIDE_IT_DOES_NOT',
    plantedScan.scan.written.length === 1 &&
      plantedScan.scan.written[0].includes('+ 4 static-rig controls') &&
      repairedScan.scan.written.length === 0 &&
      repairedScan.scan.openings >= plantedScan.scan.openings &&
      repairedScan.scan.derived === repairedScan.scan.openings &&
      commented.scan.written.length === 0,
    `the planted miniature faults exactly once, on …${plantedScan.scan.written[0] ?? 'nothing'}…, and its ` +
      `${plantedScan.scan.openings} clause opening(s) leave the quoted \`v + 360 === 360\` and the "2 of them" ` +
      `alone; the same text with that one figure interpolated ${
        repairedScan.scan.written.length === 0
          ? 'faults in no way'
          : `faults ${repairedScan.scan.written.length} time(s): ${repairedScan.scan.written.map((one) => `…${one}…`).join(' | ')}`
      } over ${repairedScan.scan.openings} ` +
      `opening(s), ${
        repairedScan.scan.derived === repairedScan.scan.openings
          ? `all ${repairedScan.scan.derived}`
          : `only ${repairedScan.scan.derived}`
      } of them filled by a value; and a COMMENT quoting the stale ` +
      `figure faults ${
        commented.scan.written.length === 0
          ? 'in no way either'
          : `${commented.scan.written.length} time(s): ${commented.scan.written.map((one) => `…${one}…`).join(' | ')}`
      }`,
    'the negative control is the whole design: a scanner that refused every literal number in this summary would ' +
      'be red on "26.25 degrees" and "[0, 360)" and would then need an exception table beside it, which is the ' +
      'defect this file gates for everywhere else. The comment case is the third side — a comment emits nothing, ' +
      'so a note ABOUT a stale figure must not read as one',
  );

  // --- TY12: the halves of a suite have to add up to the suite --------------
  //
  // What lets the summary state a PART of a suite at all (issue #453). The diff
  // suite prints 15 case lines and the summary states two figures over them, 6
  // and 9; before this, the 6 was a constant. Deriving it is only worth
  // anything if the two halves are held to their whole — otherwise they are two
  // hand-written numbers that have learned to look derived, which is strictly
  // worse than the number they replaced.
  const halves: SuitePart[] = [
    { suite: 'alpha', key: 'alpha/first', controls: 2 },
    { suite: 'alpha', key: 'alpha/second', controls: 3 },
  ];
  const alphaFive = [block({ key: 'alpha', controls: 5 })];
  // 🚨 The two negative controls are BOUND rather than called inline (issue
  // #496). They were `partFaults(alphaFive, halves).length === 0` and
  // `partFaults(alphaFive, []).length === 0` in the verdict and nowhere in the
  // detail, under a sentence opening *"two phases that add up to their suite
  // fault in no way, and a suite with no phases at all faults in no way"* — the
  // two this control's own header calls load-bearing twice over, asserted in
  // prose and measured nowhere.
  //
  // ⚠️ This is NOT the shape `GT01` and `DS01` carry, and filing it with them
  // would be wrong: there is no selector here, the sentence is flat and always
  // prints, and the terms were absent from it rather than present without their
  // bound. Which makes it the harsher half of the family — a run failing on
  // either of them printed a detail CLAIMING both had held. `TY12` is one of
  // the sites #493 cites as already repaired; the repair passed over these two
  // because a call bound to no name leaves a detail nothing to read.
  const adding = partFaults(alphaFive, halves);
  const phaseless = partFaults(alphaFive, []);
  const short = partFaults(alphaFive, [halves[0], { suite: 'alpha', key: 'alpha/second', controls: 2 }]);
  const doubled = partFaults(alphaFive, [...halves, halves[1]]);
  const orphaned = partFaults([block({ key: 'beta', controls: 5 })], halves);
  const liveParts = partFaults(live.blocks, live.parts);
  say(
    'TY12_THE_PHASES_OF_A_SUITE_ADD_UP_TO_THE_SUITE_OR_THE_SUMMARY_CANNOT_STATE_ONE',
    adding.length === 0 &&
      phaseless.length === 0 &&
      short.length === 1 &&
      short[0].includes('"alpha"') &&
      short[0].includes('4 case line(s) between them') &&
      doubled.some((fault) => fault.includes('two phases were tallied')) &&
      orphaned.length === 1 &&
      orphaned[0].includes('never wrapped') &&
      liveParts.length === 0,
    `two phases that add up to their suite fault ` +
      (adding.length === 0 ? 'in no way' : `in ${adding.length} way(s): ${adding.join('; ')}`) +
      `, and a suite with no phases at all faults ` +
      (phaseless.length === 0 ? 'in no way' : `in ${phaseless.length} way(s): ${phaseless.join('; ')}`) +
      `; one case line short faults — ${short[0] ?? 'nothing'} — a phase bracketed twice faults ` +
      `(${doubled.find((one) => one.includes('two phases')) ?? 'it did not'}), a phase under a suite nobody wrapped ` +
      `faults (${orphaned[0] ?? 'it did not'}), and the ${live.parts.length} phase(s) THIS run has bracketed so far ` +
      `(${live.parts.map((one) => `${one.key}=${one.controls}`).join(', ') || 'none'}) fault ` +
      (liveParts.length === 0 ? 'in no way' : `in ${liveParts.length} way(s): ${liveParts.join('; ')}`),
    'the negative controls are the load-bearing half twice over: a floor that faulted on a suite with no phases ' +
      'would refuse every suite in this file, and one that faulted on halves that do add up would refuse the only ' +
      'shape it exists to permit. The sum is what makes a half checkable at all — a case line printed inside the ' +
      'suite and inside no phase is named here, which is `TY05` one level down. ⚠️ Both of those negatives are ' +
      'MEASURED into the sentence above rather than asserted by it, for issue #493\'s reason: a detail that says ' +
      '"in no way" without reading the list is the sentence a run failing on that very list would print',
  );

  // --- TY13: no figure lives in a constant only the summary reads -----------
  const harnessSources = readTallyHarnessSources(import.meta.dir, source);
  const bindings = tallyHarnessBindings(harnessSources);
  const constants = summarySource === null ? null : summaryOnlyConstants(bindings, from + SUMMARY_START.length, to);
  // Both reads get the same runner. Only the moved module loses its real reader.
  const figureRunner = [
    "import { FIGURE as total } from './selftest/suites/figure.ts';",
    'function main() {',
    SUMMARY_START,
    '  console.log(`green — ${total} controls`);',
    '}',
    'main();',
  ].join('\n');
  const movedFigure = (module: string): ConstantScan => summaryOnlyConstants(tallyHarnessBindings(new Map([
    ['selftest.ts', figureRunner],
    ['selftest/suites/figure.ts', module],
  ])), figureRunner.indexOf(SUMMARY_START) + SUMMARY_START.length, figureRunner.indexOf(SUMMARY_END));
  const figureDeclaration = 'export const FIGURE = 6;\n';
  const movedShared = movedFigure(figureDeclaration + 'export function suite() { return FIGURE; }\n');
  const movedLonely = movedFigure(figureDeclaration + 'export function suite(FIGURE: number) { return FIGURE; }\n');
  const ty13MovedHeld = movedShared.referenced.join() === 'FIGURE' && movedShared.written.length === 0 &&
    movedLonely.written.join() === 'FIGURE';
  say(
    'TY13_NO_FIGURE_THE_SUMMARY_STATES_IS_HELD_IN_A_CONSTANT_NOTHING_ELSE_READS',
    constants !== null && constants.written.length === 0 && constants.declared > 0 && constants.named > 0 && ty13MovedHeld,
    constants === null
      ? 'the summary’s own source was not found, so the constant scan has nothing to read and cannot report a clean one'
      : `moved figure with a suite reader: [${movedShared.written.join(', ')}]; with a shadowing local: [${movedLonely.written.join(', ')}]; expected [] and [FIGURE]; ` +
        `${constants.declared} top-level constant(s) in the harness and ${constants.named} identifier(s) in the ` +
        `summary’s own code, of which the summary names ${constants.referenced.join(', ') || 'none'}; ` +
        (constants.written.length > 0
          ? `${constants.written.length} of them is a figure nothing outside the summary reads: ${constants.written.join(', ')}`
          : 'not one of them is a figure nothing outside the summary reads'),
    'the half `TY10` cannot reach. It refuses a digit typed at a clause opening, and a constant fills that opening ' +
      'through an interpolation — the shape a DERIVED figure has — so a hand-written number one hop out reads as ' +
      'counted: `DIFF_IDENTITY_CONTROLS` set to 99 over a suite that printed 15 lines ran green, 0 FAIL, exit 0. ' +
      'The two counts are the scanner held against itself, because a declaration scan or a region scan that stopped ' +
      'matching would report a clean tree over nothing. What is NOT asserted is that the summary still names any ' +
      'constant at all: a summary that named none would be the best possible state, and a clause requiring one ' +
      'would go red exactly when this tree got better',
  );

  // --- TY14: the constant scan planted, and the shapes it must not fault on -
  //
  // On a miniature file rather than the real one, for `TY11`'s reason: the real
  // summary is what the run must keep printing. What the miniatures carry is
  // the four ways a constant is NOT a figure the summary states by hand — read
  // by a suite as well, a table rather than a number, read only outside the
  // summary, and merely spoken about in the summary's prose — beside the two
  // ways it is.
  const miniature = (declaration: string, suiteBody: string, clause: string): string =>
    [
      declaration,
      'function aSuite(): number {',
      `  return ${suiteBody};`,
      '}',
      'function main(): void {',
      `  ${SUMMARY_START}`,
      `  console.log(\`green — ${clause}\`);`,
      '}',
      '',
      'main();',
      '',
    ].join('\n');
  const scanMiniature = (text: string): ConstantScan => {
    const at = text.indexOf(SUMMARY_START);
    return summaryOnlyConstants(tallyHarnessBindings(new Map([['selftest.ts', text]])), at + SUMMARY_START.length, text.indexOf(SUMMARY_END, at));
  };
  const lonely = scanMiniature(miniature('const PLANTED_FIGURE = 6;', '0', '${PLANTED_FIGURE} controls'));
  const shared = scanMiniature(miniature('const PLANTED_FIGURE = 6;', 'PLANTED_FIGURE', '${PLANTED_FIGURE} controls'));
  const table = scanMiniature(miniature('const PLANTED_CASES: number[] = [1, 2, 3];', '0', '${PLANTED_CASES.length} controls'));
  const noted = scanMiniature(miniature('const PLANTED_FIGURE = 6;', '0 /* PLANTED_FIGURE is the figure */', '${PLANTED_FIGURE} controls'));
  const elsewhere = scanMiniature(miniature('const PLANTED_FIGURE = 6;', 'PLANTED_FIGURE', "${n('a-suite')} controls"));
  const spokenOf = scanMiniature(
    miniature('const PLANTED_FIGURE = 6;', '0', "${n('a-suite')} controls (PLANTED_FIGURE was retired)"),
  );
  /** `in no way`, or the constants it did fault on — the clause read off its own term. */
  const faultsIn = (scan: ConstantScan): string =>
    scan.written.length === 0 ? 'in no way' : `on ${scan.written.join(', ')}`;
  say(
    'TY14_A_CONSTANT_ONLY_THE_SUMMARY_READS_FAULTS_WHILE_A_SHARED_ONE_A_TABLE_AND_A_MENTION_DO_NOT',
    lonely.written.join() === 'PLANTED_FIGURE' &&
      noted.written.join() === 'PLANTED_FIGURE' &&
      shared.written.length === 0 &&
      table.written.length === 0 &&
      table.referenced.includes('PLANTED_CASES') &&
      elsewhere.written.length === 0 &&
      elsewhere.referenced.length === 0 &&
      spokenOf.written.length === 0 &&
      spokenOf.referenced.length === 0,
    `a miniature whose only reader of \`PLANTED_FIGURE\` is its summary faults on [${lonely.written.join(', ')}], and ` +
      `so does the same file with the name in a COMMENT beside a suite [${noted.written.join(', ')}]; the same ` +
      // ⚠️ Four `faults in no way` clauses, each printed whatever its own term
      // said (issue #638). The first is the sharpest specimen in this file: the
      // figure refuting the clause sat in the clause's OWN parentheses, and the
      // plant printed `faults in no way (1 figure(s))`. The last two state a
      // `referenced` count while a `written` term decides the clause, so their
      // parentheses were not even the operand.
      `constant read by the suite as well faults ${faultsIn(shared)} (${shared.written.length} figure(s)), a TABLE the ` +
      `summary takes a length off faults ${faultsIn(table)} while still being seen (${table.referenced.join(', ')}), a ` +
      `constant the summary never names faults ${faultsIn(elsewhere)} (${elsewhere.referenced.length} referenced), and a ` +
      `constant merely NAMED IN THE PROSE faults ${faultsIn(spokenOf)} (${spokenOf.referenced.length} referenced)`,
    'the prose case is the sharpest of the negatives and the reason the scan reads identifiers: that miniature ' +
      'has a numeric constant nothing outside the summary reads, and the ONLY thing keeping it green is that the ' +
      'mention is text rather than code. A scan that read the summary as characters would fault on it, need an ' +
      'exception table, and become the defect it gates for. The comment case is the other side of the same rule — ' +
      'a comment emits nothing, so mentioning a constant is not reading it, and a figure must not be able to hide ' +
      'behind a note about itself',
  );

  // --- TY15: what a suite RETURNED, against the FAIL lines it printed -------
  //
  // ⭐ A suite's returned failure count is an assertion about its own output,
  // and until issue #533 it was the one assertion in this file nothing checked.
  // The run's verdict is the sum of those numbers and the log is the other
  // record of the same fact; both were true statements about different things.
  // Planting `runMeshSuite`'s guard on the tree of #532 printed ONE `FAIL` line
  // under `rigc selftest: 4 control(s) failed` — three of the four invisible —
  // and `bad + 8` at the head of `runContourMeshSuite` had been standing for
  // thirty-three controls for as long as anybody had counted.
  //
  // 🚨 Driven through a REAL `RunTally` rather than over a table of synthetic
  // blocks, because a table cannot see the wiring: a `returnedFaults` reading
  // perfectly off a `fails` nothing fills, or off a `returned` nothing records,
  // is green under every plant a hand-built block can carry. The probe suite
  // below prints into the tally and nowhere else, so the run's own output does
  // not move.
  const driven = <T>(lines: readonly string[], back: T, reads: SuiteReads<T> = {}): SuiteBlock => {
    const wired = new RunTally();
    wired.of(
      'probe',
      () => {
        for (const line of lines) wired.observe(line);
        return back;
      },
      reads,
    );
    return wired.blocks[0];
  };
  const oneFail = ['  FAIL  PROBE_A_PLANTED_FAILURE: one line this probe really printed'];
  const twoFails = [...oneFail, '  FAIL  PROBE_A_SECOND_PLANTED_FAILURE: and a second'];
  const counted = driven(oneFail, 1);
  const agreed = returnedFaults([counted]);
  const silent = returnedFaults([driven(['  PASS  PROBE_A_GREEN_CASE'], 0)]);
  const over = returnedFaults([driven(oneFail, 9)]);
  const under = returnedFaults([driven(twoFails, 0)]);
  const liveReturns = returnedFaults(live.blocks);
  const ty15Probes = [
    ...(counted.fails === 1 && counted.returned === 1
      ? []
      : [
          `a probe that printed one FAIL line and handed back 1 was recorded as ${counted.fails} FAIL line(s) and ` +
            `${counted.returned ?? 'no'} failure(s), so nothing below reads what this tally actually wired`,
        ]),
    ...(agreed.length === 0 ? [] : [`a suite whose count matches its lines faulted: ${agreed.join('; ')}`]),
    ...(silent.length === 0 ? [] : [`a green suite that returned 0 and named nothing faulted: ${silent.join('; ')}`]),
    ...(over.length === 1 && over[0].includes('8 failure(s) this run counts and never named')
      ? []
      : [`handing back 9 over one FAIL line is not named by the amount it over-counts: ${over.join('; ') || 'nothing'}`]),
    ...(under.length === 1 && under[0].includes('2 FAIL line(s) this run printed and never counted')
      ? []
      : [`handing back 0 over two FAIL lines is not named by the amount it under-counts: ${under.join('; ') || 'nothing'}`]),
    ...(liveReturns.length === 0 ? [] : [`the suites THIS run has tallied so far do not reconcile: ${liveReturns.join('; ')}`]),
  ];
  const ty15Held = ty15Probes.length === 0;
  say(
    'TY15_WHAT_A_SUITE_RETURNED_IS_HELD_TO_THE_FAIL_LINES_IT_PRINTED',
    ty15Held,
    probeDetail(
      ty15Held,
      ty15Probes,
      `a probe driven through the tally printing ${counted.fails} FAIL line(s) and handing back ` +
        `${counted.returned ?? 'no'} faults in no way; the same probe handing back 9 faults once — ${over[0] ?? 'nothing'} — ` +
        `and one printing two FAIL lines while handing back 0 faults once — ${under[0] ?? 'nothing'} — while a green ` +
        `probe that named nothing faults in no way, and the ${live.blocks.length} suite(s) this run has tallied so ` +
        'far reconcile with their own logs',
    ),
    'both directions are live defects and they are different ones: a count ABOVE the lines is the `bad + N` shape, ' +
      'a number that bypasses the lines the whole tally is derived from (#451), and a count BELOW them is the early ' +
      'return that forgets to count at all — which prints its FAIL and exits 0. The green probe is the ' +
      'load-bearing negative: nearly every suite in this file returns 0 over no FAIL line, and a reconciliation ' +
      'that faulted on that would refuse every run this gate exists to let through',
  );

  // --- TY16: a return value that states no count at all ---------------------
  //
  // The half `TY15` cannot reach, and the only half of #533 that bites on a
  // GREEN run. Four suites here hand back a record rather than a number, and a
  // reader that silently answered 0 for them would reconcile perfectly against
  // a log they were never held to — the same defect as `bad + N`, wearing a
  // derivation. So an unreadable value is named, and the reader lives at the
  // call site beside the suite rather than in a table of suite names.
  const record = { failures: 1, cases: 12 };
  const unread = driven(oneFail, record);
  const readBack = driven(oneFail, record, { failures: (value) => value.failures });
  const unreadFaults = returnedFaults([unread]);
  const readFaults = returnedFaults([readBack]);
  const unstated = live.blocks.filter((one) => one.returned === null);
  const ty16Probes = [
    ...(statedFailures(4) === 4 && statedFailures(null) === 0 && statedFailures(record) === null
      ? []
      : [
          `a number, a null and a record state ${String(statedFailures(4))}, ${String(statedFailures(null))} and ` +
            `${String(statedFailures(record))}: a suite that did not run failed nothing, and a record states nothing`,
        ]),
    ...(unread.returned === null && unreadFaults.length === 1 && unreadFaults[0].includes('states no failure count')
      ? []
      : [`a suite handing back a record with no reader is not named: ${unreadFaults.join('; ') || 'nothing'}`]),
    ...(readBack.returned === 1 && readFaults.length === 0
      ? []
      : [
          `the same suite with a reader at its call site was read as ${readBack.returned ?? 'no'} failure(s) and ` +
            `faulted: ${readFaults.join('; ') || 'nothing'}`,
        ]),
    ...(unstated.length === 0
      ? []
      : [`${unstated.length} suite(s) this run wrapped state no count of their own: ${unstated.map((one) => one.key).join(', ')}`]),
  ];
  const ty16Held = ty16Probes.length === 0;
  say(
    'TY16_A_SUITE_WHOSE_VALUE_STATES_NO_COUNT_IS_NAMED_RATHER_THAN_READ_AS_ZERO',
    ty16Held,
    probeDetail(
      ty16Held,
      ty16Probes,
      `a probe handing back a record and no reader is named — ${unreadFaults[0] ?? 'nothing'} — while the same ` +
        `record read by a reader at the call site is ${readBack.returned ?? 'no'} failure(s) against its one FAIL ` +
        `line and faults in no way; and all ${live.blocks.length} suite(s) this run has tallied so far state a ` +
        'count of their own',
    ),
    'the live clause is the one that is not vacuous on a green run: everything else here reconciles zero against ' +
      'zero, while this asks whether the run can read what every suite it wrapped handed back — and a value it ' +
      'cannot read is a suite whose verdict goes into the total unchecked. The negative control is the reader ' +
      'itself: a floor that faulted on every record would refuse the four suites that legitimately carry one',
  );

  // --- TY17: a code names one control, over the run so far ------------------
  //
  // 🚨 The hole this closes is the oldest kind in this file: a fact nothing
  // joined. Every number on a `SuiteBlock` is a COUNT, and no count can see that
  // `R10` was a rig-spec refusal in one suite and a skin comparison in another —
  // the tally was right about how many lines each suite printed while the names
  // on those lines pointed two ways. Measured on the tree #584 was raised
  // against: 38 codes named two controls each, through a green run, an unmoved
  // summary and a `CONTROL_PRISTINE_IS_GREEN` in every section.
  const codedSoFar = live.blocks.reduce((total, one) => total + one.names.filter((name) => codeOf(name) !== null).length, 0);
  const ty17Probes = codeCollisions(live.blocks);
  const ty17Held = ty17Probes.length === 0;
  say(
    'TY17_EVERY_CODE_THIS_RUN_HAS_PRINTED_NAMES_ONE_CONTROL',
    ty17Held,
    probeDetail(
      ty17Held,
      ty17Probes,
      `${codedSoFar} coded case line(s) across the ${live.blocks.length} suite(s) tallied so far, and each code is ` +
        'the name of exactly one control',
      (count) => `${count} code(s) name more than one control:`,
    ),
    'a code is what a red line hands a reader and what every document citing one of these writes down, so a code ' +
      'that answers to two controls sends that reader to the wrong file with nothing to tell them so. The live ' +
      'clause is the whole of it and it is not vacuous: this is the only assertion in this file that reads what a ' +
      'case line is CALLED rather than how many there were',
  );

  // --- TY18: a prefix is opened by one suite -------------------------------
  const ty18Probes = prefixOpeningCollisions(live.blocks);
  const ty18Held = ty18Probes.length === 0;
  say(
    'TY18_EVERY_PREFIX_THIS_RUN_HAS_PRINTED_IS_OPENED_BY_ONE_SUITE',
    ty18Held,
    probeDetail(
      ty18Held,
      ty18Probes,
      `every prefix across the ${live.blocks.length} suite(s) tallied so far has its lowest number minted by a ` +
        'single suite, so each namespace has one numbering authority',
      (count) => `${count} prefix(es) are opened by more than one suite:`,
    ),
    "the card #584 came from asked for *one prefix per suite*, and this tree refuses that for a correct reason: `M` " +
      'runs across three fixture profiles and `MR` across three mesh suites as ONE authority, numbering straight ' +
      'through the brackets. Excepting them needs a table of suite names, which is the thing this file exists not ' +
      'to have. Where the numbering STARTS separates the two shapes instead — one authority opens a prefix once, ' +
      'two authorities each open at 01 — and that is the precondition rather than the symptom, so it fires before ' +
      'the two namespaces have grown far enough for TY17 to see a clash',
  );

  // --- TY19: both halves, planted, and the four things they must NOT fault --
  //
  // 🔒 Driven through a real `RunTally` for `TY15`'s reason: a table of blocks
  // cannot see the wiring, and the wiring is new here — `names` is filled by
  // `observe` off the printed line, so a block built by hand would prove the two
  // helpers work over data nothing produces.
  const minted = (key: string, ...names: readonly string[]): SuiteBlock => {
    const wired = new RunTally();
    wired.of(key, () => {
      for (const name of names) wired.observe(`  PASS  ${name}`);
      return 0;
    });
    return wired.blocks[0];
  };
  const twoAuthorities = [minted('alpha', 'ZZ01_A_PLANTED_CONTROL', 'ZZ02_A_SECOND'), minted('beta', 'ZZ01_A_DIFFERENT_CONTROL', 'ZZ02_ANOTHER')];
  const oneAuthority = [minted('alpha', 'ZZ01_A_PLANTED_CONTROL', 'ZZ02_A_SECOND'), minted('beta', 'ZZ20_A_LATER_ONE', 'ZZ21_AND_ANOTHER')];
  const clashLater = [minted('alpha', 'ZZ01_A_PLANTED_CONTROL', 'ZZ20_ONE_NAME'), minted('beta', 'ZZ20_A_DIFFERENT_NAME')];
  const openedTwice = [minted('alpha', 'ZZ01_THE_VERY_SAME_CONTROL'), minted('beta', 'ZZ01_THE_VERY_SAME_CONTROL')];
  const oneControlManyData = [minted('alpha', 'ZZ01_ONE_CONTROL[first]', 'ZZ01_ONE_CONTROL[second]')];
  const roles = [minted('alpha', 'CONTROL_A_PLANTED_ROLE'), minted('beta', 'CONTROL_A_PLANTED_ROLE')];
  const plantedCodes = codeCollisions(twoAuthorities);
  const ty19Probes = [
    ...(twoAuthorities[0].names.length === 2 && twoAuthorities[0].names[0] === 'ZZ01_A_PLANTED_CONTROL'
      ? []
      : [`the plant did not reach the tally: the first probe recorded [${twoAuthorities[0].names.join(', ')}] rather than the two names it printed`]),
    ...(plantedCodes.length === 2 &&
    plantedCodes[0].includes('"ZZ01_A_PLANTED_CONTROL" in alpha') &&
    plantedCodes[0].includes('"ZZ01_A_DIFFERENT_CONTROL" in beta')
      ? []
      : [`two suites minting ZZ01 and ZZ02 under different names are not named with BOTH sides: ${plantedCodes.join('; ') || 'nothing'}`]),
    ...(prefixOpeningCollisions(twoAuthorities).length === 1 && prefixOpeningCollisions(twoAuthorities)[0].includes('(alpha, beta)')
      ? []
      : [`the same pair is not reported as one prefix opened twice: ${prefixOpeningCollisions(twoAuthorities).join('; ') || 'nothing'}`]),
    ...(codeCollisions(oneAuthority).length === 0 && prefixOpeningCollisions(oneAuthority).length === 0
      ? []
      : ['a prefix one suite opens and a second continues at 20 faulted, which is the shape `M` and `MR` legitimately have']),
    ...(codeCollisions(clashLater).length === 1 && prefixOpeningCollisions(clashLater).length === 0
      ? []
      : ['a clash away from the opening number is not TY17-only, so the two halves are not independent in that direction']),
    ...(codeCollisions(openedTwice).length === 0 && prefixOpeningCollisions(openedTwice).length === 1
      ? []
      : ['one control printed by two suites is not TY18-only, so the two halves are not independent in the other direction']),
    ...(codeCollisions(oneControlManyData).length === 0
      ? []
      : ['one control measured on two subjects was read as two controls sharing a code, which would make every parameterised suite a collision with itself']),
    ...(codeCollisions(roles).length === 0 && prefixOpeningCollisions(roles).length === 0
      ? []
      : ['a role name carrying no code faulted, and roles are printed by a dozen suites on purpose']),
  ];
  const ty19Held = ty19Probes.length === 0;
  say(
    'TY19_A_PLANTED_DUPLICATE_AND_A_PLANTED_SECOND_AUTHORITY_EACH_FAULT_WHILE_FOUR_LEGITIMATE_SHAPES_DO_NOT',
    ty19Held,
    probeDetail(
      ty19Held,
      ty19Probes,
      `the planted pair faults in both ways — ${plantedCodes.length} duplicate code(s) and ` +
        `${prefixOpeningCollisions(twoAuthorities).length} prefix(es) opened twice — while a continued namespace, a ` +
        'clash away from the opening, one control printed twice, a subject-parameterised control and a role name ' +
        'fault only where they should',
    ),
    'the negatives are the load-bearing half and each is a real shape in this tree rather than an invented one: `M` ' +
      'and `MR` continue a namespace across brackets, `IG00` prints one control over twelve data with the subject ' +
      'in brackets, and `CONTROL_…` is a role a dozen suites answer to. A rule that faulted on any of them would ' +
      'need a list of suites to excuse, and the list is the defect being gated for. The two independence clauses ' +
      'are why both halves are landed together: either one alone reports a tree the other would refuse',
  );

  // --- TY20: every suite that reads the example corpus reports its absence --
  //
  // This file's header used to state how many suites measure against the
  // fetched Spine example corpus. It said `two more`; the tree had seven, and
  // the sentence had been wrong across two landings before anybody counted
  // (issue #617). The number is gone rather than retyped, for the reason this
  // file already holds against every figure in its summary: a count nothing
  // derives drifts, and replacing a stale one with a fresh one buys a year.
  //
  // ⭐ The count was the symptom. What it could not see is the negative half —
  // a suite that READS the corpus and says nothing when it is missing prints a
  // green case over a measurement that quietly shrank. `PS127` was exactly
  // that: 195 lookups over 14 candidates with `examples/` on disk, 6 over 2
  // without it, PASS both times and not a word about the difference. A header
  // that had stated `eight` would have been just as green.
  //
  // So the two readings of the tree are derived here and compared. A suite is a
  // corpus reader when it BUILDS a path under `examples/` — a matching literal
  // handed to `resolve` or `join` — directly or through a top-level declaration
  // it reads, which is the hop that matters: most of them hold the path in a
  // top-level constant declared nowhere near the body that reads it, so a walk
  // stopping at the function body would see almost none. It is NOT a reader when
  // it merely names the directory: `everySpec` skips `examples` by name while
  // walking this repository's own specs, and a scan reading that as a corpus
  // read would enrol two suites that never open the corpus at all.
  //
  // 🔒 Reachability is transitive and reporting is not, and that asymmetry is
  // the rule rather than an artefact of the walk: the HOLE is a line the suite
  // prints, under its own header, in the run an absent corpus produced. A HOLE
  // sentence sitting in a helper the suite does not call on that branch is text
  // in the tree, not a line in the run, and reading it as one would let the
  // defect back in wearing a helper's name.
  /** One top-level declaration of a file, as the corpus scan reads it. */
  interface CorpusDecl {
    /** Every identifier its body mentions — the edges the reachability walk follows. */
    refs: Set<ts.Declaration>;
    /** It BUILDS a path under the corpus: a matching literal handed to a path builder. */
    builds: boolean;
    /** Its own code carries the word a suite reports an absent corpus with. */
    reports: boolean;
  }
  interface CorpusScan {
    /** Registered callbacks missing from the harness source inventory. */
    unresolved: string[];
    /** How many top-level declarations the walk read — 0 is a scan that saw nothing. */
    declarations: number;
    /** Every suite `main()` registers with the tally, in registration order. */
    registered: string[];
    /** Suite → the declarations through which it reaches a path built under the corpus. */
    readers: Map<string, string[]>;
    /** Corpus readers carrying no HOLE sentence of their own. */
    silent: string[];
  }
  /** A path segment naming the fetched corpus, wherever it sits in the literal. */
  const CORPUS_SEGMENT = /(^|\/)examples(\/|$)/;
  /**
   * The word a suite reports an absent corpus with.
   *
   * Not in `VERDICT_GUTTER` or `QUIET_GUTTER` and deliberately so: it is never a
   * gutter word, only a detail line ten spaces in, so the tally must not count it
   * and this scan must still be able to find it.
   */
  const HOLE_WORD = 'HOLE';
  /** The functions that turn such a literal into a path — naming it is not reading it. */
  const PATH_BUILDERS = new Set(['resolve', 'join']);
  const scanCorpusSuites = (harness: ReturnType<typeof tallyHarnessBindings>): CorpusScan => {
    const decls = new Map<ts.Declaration, CorpusDecl & { name: string }>();
    const declaredBy = new Map<ts.SourceFile, ts.Declaration[]>();
    for (const tree of harness.trees) {
      const own: ts.Declaration[] = [];
      const record = (one: ts.Declaration, name: string): void => {
        own.push(one);
        decls.set(one, { name, refs: new Set(), builds: false, reports: false });
      };
      for (const statement of tree.statements) {
        if (ts.isFunctionDeclaration(statement) && statement.name !== undefined && statement.body !== undefined) {
          record(statement, statement.name.text);
        } else if (ts.isVariableStatement(statement)) {
          for (const one of statement.declarationList.declarations) {
            if (ts.isIdentifier(one.name)) record(one, one.name.text);
          }
        }
      }
      declaredBy.set(tree, own);
    }
    // Read off the AST rather than the characters, because a comment emits
    // nothing: this file talks about HOLEs and about `examples/` in prose far
    // more often than it prints either, and the two suites nearest this one say
    // so in comments alone.
    const emitted = (node: ts.Node): string | null => {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
      const kind = node.kind;
      if (kind === ts.SyntaxKind.TemplateHead || kind === ts.SyntaxKind.TemplateMiddle || kind === ts.SyntaxKind.TemplateTail) {
        return (node as ts.TemplateLiteralLikeNode).text;
      }
      return null;
    };
    const read = (root: ts.Node, into: CorpusDecl, candidateNames: ReadonlySet<string>): void => {
      const visit = (node: ts.Node): void => {
        const literal = emitted(node);
        if (literal !== null) {
          if (literal.includes(HOLE_WORD)) into.reports = true;
          const call = node.parent;
          if (
            CORPUS_SEGMENT.test(literal) &&
            call !== undefined &&
            ts.isCallExpression(call) &&
            ts.isIdentifier(call.expression) &&
            PATH_BUILDERS.has(call.expression.text) &&
            call.arguments.indexOf(node as ts.Expression) >= 0
          ) {
            into.builds = true;
          }
        }
        if (ts.isIdentifier(node) && candidateNames.has(node.text)) {
          const target = harness.declarationOf(node);
          if (target !== undefined && decls.has(target)) into.refs.add(target);
        }
        ts.forEachChild(node, visit);
      };
      ts.forEachChild(root, visit);
    };
    // An import alias may spell a dependency differently from its declaration.
    // Keep the name filter local to each file so unrelated identifiers stay cheap.
    for (const [tree, own] of declaredBy) {
      const names = new Set(own.flatMap((one) => decls.get(one)?.name ?? []));
      for (const statement of tree.statements) {
        if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) ||
          !statement.moduleSpecifier.text.startsWith('.')) continue;
        const clause = statement.importClause;
        if (clause?.name !== undefined) names.add(clause.name.text);
        if (clause?.namedBindings === undefined) continue;
        if (ts.isNamedImports(clause.namedBindings)) {
          for (const item of clause.namedBindings.elements) names.add(item.name.text);
        } else {
          // Namespace property reads use the export's spelling.
          for (const decl of decls.values()) names.add(decl.name);
        }
      }
      for (const one of own) {
        const decl = decls.get(one);
        if (decl !== undefined) read(one, decl, names);
      }
    }
    // The registry `main()` actually walks, in both spellings it uses:
    // `tally.of('key', runThing)` and `tally.of('key', () => runThing(tally))`.
    const registered = new Map<ts.Declaration, string>();
    const unresolved: string[] = [];
    const registry = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === 'of' &&
        ts.isIdentifier(node.expression.expression) &&
        node.expression.expression.text === 'tally'
      ) {
        const [label, argument] = node.arguments;
        const walk = (inner: ts.Node): ts.Declaration | undefined => {
          if (ts.isIdentifier(inner)) {
            const target = harness.declarationOf(inner);
            if (target !== undefined && decls.has(target)) return target;
          }
          return ts.forEachChild(inner, walk);
        };
        const first = argument === undefined ? undefined : walk(argument);
        const decl = first === undefined ? undefined : decls.get(first);
        if (first !== undefined && decl !== undefined) registered.set(first, decl.name);
        else unresolved.push(label !== undefined && ts.isStringLiteral(label) ? label.text : node.getText());
      }
      ts.forEachChild(node, registry);
    };
    // Scan only the actual main. Other suites call tally.of on miniature
    // tallies. The real main also registers SUITES with a dynamic label.
    const main = harness.runner?.statements.find((statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === 'main');
    if (main?.body !== undefined) registry(main.body);
    const readers = new Map<string, string[]>();
    const silent: string[] = [];
    for (const [entry, suite] of registered) {
      const seen = new Set<ts.Declaration>();
      const stack = [entry];
      const through: string[] = [];
      while (stack.length > 0) {
        const one = stack.pop();
        if (one === undefined || seen.has(one)) continue;
        seen.add(one);
        const decl = decls.get(one);
        if (decl === undefined) continue;
        if (decl.builds) through.push(decl.name);
        for (const next of decl.refs) if (!seen.has(next)) stack.push(next);
      }
      if (through.length > 0) {
        readers.set(suite, through.sort());
        if (decls.get(entry)?.reports !== true) silent.push(suite);
      }
    }
    return { declarations: decls.size, registered: [...registered.values()], readers, silent, unresolved };
  };

  const corpus = scanCorpusSuites(bindings);
  const ty20Probes = [
    ...corpus.unresolved.map((suite) => `the registered suite ${suite} has no declaration in the harness sources`),
    ...corpus.silent.map(
      (suite) =>
        `${suite} reaches a path built under \`examples/\` through ${(corpus.readers.get(suite) ?? []).join(', ')} and ` +
        'prints no HOLE, so an absent corpus takes its measurement down without a word',
    ),
    ...floorProbes(
      [
        [corpus.declarations, 1, `${corpus.declarations} top-level declaration(s) were read from the harness`],
        [corpus.registered.length, 1, `${corpus.registered.length} suite(s) were found registered with the tally`],
        [corpus.readers.size, 1, `${corpus.readers.size} registered suite(s) reach a path built under \`examples/\``],
      ],
      'a walk that stopped matching would report a clean tree over nothing at all',
    ),
  ];
  const ty20Held = ty20Probes.length === 0;
  say(
    'TY20_EVERY_SUITE_THAT_READS_THE_EXAMPLE_CORPUS_REPORTS_ITS_ABSENCE_AS_A_HOLE',
    ty20Held,
    probeDetail(
      ty20Held,
      ty20Probes,
      `${corpus.registered.length} suite(s) registered with the tally, ${corpus.readers.size} of which reach a path ` +
        `built under \`examples/\` — ${[...corpus.readers.keys()].sort().join(', ')} — and every one of them carries ` +
        'the HOLE sentence it prints when the corpus is not on disk',
    ),
    'this is what the header stopped counting: the list is printed by the run that derived it, so nothing states a ' +
      'number anybody has to trust. The floors are the two-sided half — the population comes off the registry and ' +
      'the corpus comes off path literals, and either scan going quiet would report every suite clean',
  );

  // --- TY21: the corpus scan planted, and the shapes it must not fault on ---
  //
  // On miniatures rather than the real file, for `TY11`'s reason. What they
  // carry is the one defect and the four ways a declaration is NOT it: the HOLE
  // printed, the corpus reached through a constant rather than in the body, the
  // directory named in order to be SKIPPED, and a registry the walk cannot find.
  const corpusMiniature = (declarations: string, body: string, registration: string): string =>
    [
      declarations,
      'function aSuite(): number {',
      body,
      '  return 0;',
      '}',
      'function main(): void {',
      `  ${registration}`,
      '}',
      '',
      'main();',
      '',
    ].join('\n');
  const REACHES = "  const dir = resolve(here, 'examples/6-arcs/export');\n  if (!existsSync(dir)) return 0;";
  const SAYS_SO = `\n  console.log('          ⚠️ This is a ${HOLE_WORD} in this run, not a pass.');`;
  const REGISTERED = "tally.of('a-suite', aSuite);";
  const scanOneCorpus = (text: string): CorpusScan => scanCorpusSuites(tallyHarnessBindings(new Map([['selftest.ts', text]])));
  const silentPlant = scanOneCorpus(corpusMiniature('', REACHES, REGISTERED));
  const reportingPlant = scanOneCorpus(corpusMiniature('', REACHES + SAYS_SO, REGISTERED));
  const wrappedPlant = scanOneCorpus(corpusMiniature('', REACHES, "tally.of('a-suite', () => aSuite());"));
  const constantPlant = scanOneCorpus(
    corpusMiniature(
      "const PLANTED_CORPUS = resolve(here, 'examples/6-arcs/export');",
      '  if (!existsSync(PLANTED_CORPUS)) return 0;',
      REGISTERED,
    ),
  );
  const skippingPlant = scanOneCorpus(
    corpusMiniature('', "  for (const name of readdirSync(here)) if (name === 'examples') continue;", REGISTERED),
  );
  const unregisteredPlant = scanOneCorpus(corpusMiniature('', REACHES, "console.log('nothing was registered');"));
  const corpusRunner = "import { aSuite as moved } from './selftest/suites/a.ts';\nfunction main() { tally.of('a-suite', () => moved()); }\nfunction simulation() { tally.of('simulation-only', unbound); }\n";
  const movedSuite = (body: string): CorpusScan => scanCorpusSuites(tallyHarnessBindings(new Map([
    ['selftest.ts', corpusRunner],
    ['selftest/suites/a.ts', "import { pathForCorpus as pathFor } from '../helpers/corpus.ts';\nexport function aSuite() {\n  pathFor();\n" + body + '\n}\n'],
    ['selftest/helpers/corpus.ts', "export function pathForCorpus() { console.log('HOLE'); return resolve(here, 'examples'); }\n"],
    ['selftest_unrelated.ts', "export function pathFor() { return join(here, 'examples/unrelated'); }\n"],
  ])));
  const movedSilent = movedSuite('');
  const movedReporting = movedSuite(SAYS_SO);
  const movedThrough = movedSilent.readers.get('aSuite')?.join();
  const ty21Probes = [
    ...(movedSilent.registered.join() === 'aSuite' && movedThrough === 'pathForCorpus' &&
      movedSilent.silent.join() === 'aSuite' && movedReporting.readers.get('aSuite')?.join() === movedThrough &&
      movedReporting.silent.length === 0 && movedSilent.unresolved.length === 0 && movedReporting.unresolved.length === 0
      ? []
      : [`the moved suite reached [${movedThrough ?? ''}] and reported these silent suites before and after adding its own HOLE: [${movedSilent.silent}], [${movedReporting.silent}]`]),
    ...(silentPlant.silent.join() === 'aSuite' ? [] : [`a suite building a corpus path with no HOLE was named [${silentPlant.silent.join(', ')}]`]),
    ...(reportingPlant.readers.size === 1 && reportingPlant.silent.length === 0
      ? []
      : [
          `the same suite with the HOLE sentence was read as ${reportingPlant.readers.size} reader(s) and ` +
            `${reportingPlant.silent.length} silent one(s)`,
        ]),
    ...(wrappedPlant.silent.join() === 'aSuite' ? [] : [`the arrow spelling of the registration was read as [${wrappedPlant.silent.join(', ')}]`]),
    ...(constantPlant.silent.join() === 'aSuite' && constantPlant.readers.get('aSuite')?.join() === 'PLANTED_CORPUS'
      ? []
      : [`the corpus reached through a constant was attributed to [${constantPlant.readers.get('aSuite')?.join(', ') ?? 'nothing'}]`]),
    ...(skippingPlant.readers.size === 0 && skippingPlant.registered.join() === 'aSuite'
      ? []
      : [`a suite naming \`examples\` only to skip it was read as ${skippingPlant.readers.size} corpus reader(s)`]),
    ...(unregisteredPlant.registered.length === 0 && unregisteredPlant.readers.size === 0
      ? []
      : [`a file registering no suite was read as ${unregisteredPlant.registered.length} registration(s)`]),
  ];
  const ty21Held = ty21Probes.length === 0;
  say(
    'TY21_A_SUITE_READING_THE_CORPUS_WITHOUT_A_HOLE_FAULTS_WHILE_ONE_THAT_SKIPS_IT_BY_NAME_DOES_NOT',
    ty21Held,
    probeDetail(
      ty21Held,
      ty21Probes,
      `a miniature suite resolving \`examples/6-arcs/export\` faults as [${silentPlant.silent.join(', ')}] and so does ` +
        `the same body registered through an arrow [${wrappedPlant.silent.join(', ')}] and the same path held in a ` +
        `constant [${constantPlant.silent.join(', ')}] via ${constantPlant.readers.get('aSuite')?.join(', ') ?? 'nothing'}; ` +
        `the same suite printing the HOLE sentence faults in no way (${reportingPlant.readers.size} reader(s), ` +
        `${reportingPlant.silent.length} silent), a suite naming \`examples\` only to SKIP it is no reader ` +
        `(${skippingPlant.readers.size}) while still being registered (${skippingPlant.registered.join(', ')}), and a ` +
        `file registering nothing reports ${unregisteredPlant.registered.length} registration(s) rather than a clean tree; ` +
        `the unchanged runner imports a suite reaching the corpus through ${movedThrough}; the suite is silent ` +
        `before and after adding its own HOLE: [${movedSilent.silent}], [${movedReporting.silent}]`,
    ),
    'the skipping case is the sharpest negative and the reason the scan wants a path BUILDER rather than the ' +
      "directory's name: `everySpec` walks this repository for its committed specs and steps over `examples` by " +
      'name, and a scan reading characters would enrol every suite that calls it. The constant case is the hop the ' +
      'real tree needs: most of the corpus suites hold the path in a constant declared nowhere near the body ' +
      'that reads it, so a walk stopping at the body would see almost none of them',
  );

  // --- TY50–TY51: the extracted selftest population's registration and checkout paths -------------------------
  const checkPopulation = (
    name: string,
    check: (write: (path: string, source: string) => void, expectFaults: (registered: readonly string[], expected: readonly string[]) => void) => void,
    detail: string,
    why: string,
  ): void => {
    const root = mkdtempSync(join(harnessTemp(), 'rigc-selftest-population-'));
    const probes: string[] = [];
    try {
      check((path, source) => {
        const target = join(root, path);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, source);
      }, (registered, expected) => {
        const actual = selftestPopulationFaults(root, registered);
        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
          probes.push(`registrations ${JSON.stringify(registered)}: expected ${JSON.stringify(expected)}, read ${JSON.stringify(actual)}`);
        }
      });
    } catch (error) {
      probes.push(error instanceof Error ? error.message : String(error));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
    const held = probes.length === 0;
    say(name, held, probeDetail(held, probes, detail), why);
  };

  checkPopulation(
    'TY50_EXTRACTED_SUITES_REQUIRE_EXACTLY_ONE_REGISTRATION_BY_FILENAME',
    (write, expectFaults) => {
      write('selftest.ts', 'import "./selftest/suites/extracted.ts";');
      write('selftest/suites/extracted.ts', 'export function runExtracted() {}');
      expectFaults(['inline'], [
        'SELFTEST_SUITE_REGISTRATION: selftest/suites/extracted.ts requires exactly one --only extracted registration, found 0',
      ]);
      expectFaults(['inline', 'extracted'], []);
      expectFaults(['extracted', 'extracted'], [
        'SELFTEST_SUITE_REGISTRATION: selftest/suites/extracted.ts requires exactly one --only extracted registration, found 2',
      ]);
    },
    'the extracted suite faults at zero and two registrations and passes with one registration beside an inline suite',
    'an import brings the file into the source population, and the registration is what makes its cases run',
  );

  checkPopulation(
    'TY51_EXTRACTED_SELFTESTS_REFUSE_ALL_SEVEN_MODULE_RELATIVE_PATH_FORMS',
    (write, expectFaults) => {
      if (ROOT !== import.meta.dir) throw new Error(`ROOT resolves to ${ROOT}, expected ${import.meta.dir}`);
      const suite = 'selftest/suites/relocated.ts';
      const otherRoot = 'selftest/support/nested/root.ts';
      const safeLines = [
        '// import.meta.dir import.meta.dirname import.meta.path import.meta.url import.meta.filename __dirname __filename',
        'void "import.meta.dir import.meta.dirname import.meta.path import.meta.url import.meta.filename __dirname __filename";',
        '/* import.meta.dir import.meta.dirname import.meta.path import.meta.url import.meta.filename __dirname __filename */',
        'void `import.meta.dir import.meta.dirname import.meta.path import.meta.url import.meta.filename __dirname __filename`;',
        'void import.meta.main;',
        'void { __dirname: true }.__dirname;',
      ];
      write('selftest.ts', [
        `import "./${suite}";`,
        `import "./${otherRoot}";`,
        'import "./selftest/helpers/allowed.ts";',
        'import "./selftest_legacy.ts";',
        'export { ROOT } from "./selftest/support/root.ts";',
        'void import.meta.dir;',
      ].join('\n'));
      write('selftest_legacy.ts', 'void import.meta.dir;');
      write('selftest/helpers/allowed.ts', 'void import.meta.dir;');
      write('selftest/support/root.ts', 'export const ROOT = import.meta.dir;');
      write(otherRoot, 'export {};');
      write(suite, safeLines.join('\n'));
      expectFaults(['relocated'], []);

      const plants = [
        ['void import /* trivia */ . meta . dir;', 'import.meta.dir'],
        ['void (import.meta).dirname;', 'import.meta.dirname'],
        ['void import.meta.path;', 'import.meta.path'],
        ['void import.meta.url;', 'import.meta.url'],
        ['void import.meta.filename;', 'import.meta.filename'],
        ['void { __dirname };', '__dirname'],
        ['void `path: ${__filename}`;', '__filename'],
      ];
      write(otherRoot, 'void import.meta.dir;');
      write(suite, [...safeLines, ...plants.map(([source]) => source)].join('\n'));
      const useRoot = 'use ROOT from selftest/support/root.ts';
      expectFaults(['relocated'], [
        ...plants.map(([, spelling], i) => `SELFTEST_MODULE_PATH: ${suite}:${safeLines.length + i + 1} uses ${spelling}; ${useRoot}`),
        `SELFTEST_MODULE_PATH: ${otherRoot}:1 uses import.meta.dir; ${useRoot}`,
      ]);
    },
    'ROOT resolves to the checkout, the safe fixture passes, and seven suite plants and one nested support plant fault at their exact source lines',
    'extracted suites and support modules resolve checkout paths through the shared ROOT',
  );

  checkPopulation(
    'TY52_EXTRACTED_SELFTESTS_CANNOT_IMPORT_THE_RUNNER',
    (write, expectFaults) => {
      const suite = 'selftest/suites/runner-import.ts';
      const suiteNested = 'selftest/suites/nested';
      const support = 'selftest/support/nested';
      const suiteRunner = '../../selftest.ts';
      const nestedRunner = '../../../selftest.ts';
      const quotedRunner = JSON.stringify(nestedRunner);
      const suiteClean = [
        'import "../support/nested/typed.ts";',
        '// import "../../selftest.ts";',
        '/* export type * from "../../selftest.ts"; */',
        'void "require(\'../../selftest.ts\')";',
        'void \x60import("../../selftest.ts")\x60;',
        'void /import\\("\\.\\.\\/\\.\\.\\/selftest.ts"\\)/;',
      ].join('\n');
      const fixtures = [
        { path: suite, clean: suiteClean, plant: 'import { runner } from "../../selftest.ts";', specifier: suiteRunner },
        { path: suiteNested + '/dynamic.js', clean: 'export {};', plant: 'void import(' + quotedRunner + ');', specifier: nestedRunner },
        { path: suiteNested + '/reexport.mjs', clean: 'export {};', plant: 'export { runner } from ' + quotedRunner + ';', specifier: nestedRunner },
        { path: suiteNested + '/view.jsx', clean: 'void <p>import("../../../selftest.ts")</p>;', plant: 'void import(' + quotedRunner + ');', specifier: nestedRunner },
        { path: support + '/bridge.cjs', clean: 'void 0;', plant: 'require(' + quotedRunner + ');', specifier: nestedRunner },
        { path: support + '/equals.cts', clean: 'export {};', plant: 'import type R = require(' + quotedRunner + ');', specifier: nestedRunner },
        { path: support + '/reexport.mts', clean: 'export {};', plant: 'export type { T } from ' + quotedRunner + ';', specifier: nestedRunner },
        { path: support + '/typed.ts', clean: 'export {};', plant: 'import { type T } from "../../../selftest";', specifier: '../../../selftest' },
        { path: support + '/view.tsx', clean: 'const count: number = 1; void <p>{count}</p>;', plant: 'import type { T } from ' + quotedRunner + ';', specifier: nestedRunner },
      ];
      write('selftest.ts', 'import "./' + suite + '";\nexport const runner = 1;\nexport type T = number;');
      for (const fixture of fixtures) write(fixture.path, fixture.clean);
      expectFaults(['runner-import'], []);

      for (const fixture of fixtures) write(fixture.path, fixture.clean + '\n' + fixture.plant);
      expectFaults(['runner-import'], fixtures.map(({ path, clean, specifier }) =>
        'SELFTEST_RUNNER_IMPORT: ' + path + ':' + (clean.split('\n').length + 1) + ' imports ' + JSON.stringify(specifier),
      ).sort());
    },
    'ordinary imports and decoys are clean, and nine suite and support plants across eight extensions are named by file and line',
    'extracted modules may depend on support code without creating an import cycle through the runner',
  );

  {
    const probes: string[] = [];
    let detail = '';
    try {
      const result = checkSelftestStateSplit(harnessTemp());
      detail = 'one attributed supplier call, three draws in one record, and ' +
        result.builds + ' cached builds shared; a distinct writer path for each owner reports SELFTEST_STATE_SPLIT';
    } catch (error) {
      probes.push(error instanceof Error ? error.message : String(error));
    }
    const held = probes.length === 0;
    say(
      'TY53_EXTRACTED_SELFTEST_STATE_IS_SHARED_BY_PRODUCERS_AND_READERS',
      held,
      probeDetail(held, probes, detail),
      'the extracted owner APIs share state across import sites in one process',
    );
  }

  // --- TY22: the core suite names an absent corpus as a HOLE, and a present corpus that reaches nothing stays a FAIL --
  //
  // Issue #1004. `TY20` held that every corpus suite CARRIES the HOLE sentence,
  // and the core suite did — while four of its controls printed FAIL with the
  // corpus absent, one of them with "HOLE" inside its own FAIL line, and the run
  // exited 1 where every other corpus suite leaves it green with its holes
  // listed. A sentence in the suite is not a verdict of the case.
  //
  // ⚠️ Not a child run with the corpus hidden. The core suite alone is about a
  // minute on CI and longer here, and a child run would pay it again on every
  // run while hiding the corpus through a hook this file does not have. So the
  // rule is held in three pieces that a run can afford, each planted:
  //   1. the verdict, on miniatures of the six states — the two a corpus decides
  //      apart (a floor unmet with it present is FAIL, absent is HOLE) and the
  //      one it must not rescue (a real fault beside a floor, absent, is FAIL);
  //   2. what a HOLE prints, observed by a tally: a SKIP and the HOLE sentence,
  //      no PASS or FAIL line — so a HOLE is never counted as a pass anywhere;
  //   3. the suite's source: every floor goes through `corpusFloor` and every
  //      control holding one reports through `sayCorpus`, so a floor written
  //      the old way — which is how the four arrived — is named here on every
  //      machine, corpus or not, rather than on the next run without one.
  // And the live half reads this run: with `examples/` on disk no core control
  // may print a HOLE, and without it the ones that did are named below.
  {
    const FLOOR = 'no compared row draws under a clip, so the gate held nothing';
    const DIFF = 'gallery/planted: setup.clipped DIFF — a vertex moved';
    const NOTE = 'HOLE: no /planted/examples — run `bun run fetch-examples`; the editor exports are not in these recipes';
    const floors: ReadonlySet<string> = new Set([FLOOR]);
    const states: Array<[string, string[], string | null, CorpusCaseVerdict]> = [
      ['green, corpus present', [], null, 'PASS'],
      ['green, corpus absent', [], NOTE, 'PASS'],
      ['a floor unmet, corpus present', [FLOOR], null, 'FAIL'],
      ['a floor unmet, corpus absent', [FLOOR], NOTE, 'HOLE'],
      ['a floor and a DIFF, corpus absent', [FLOOR, DIFF], NOTE, 'FAIL'],
      ['a DIFF alone, corpus absent', [DIFF], NOTE, 'FAIL'],
    ];
    const verdictProbes = states.flatMap(([label, probes, hole, want]) => {
      const got = corpusCaseVerdict(probes, floors, hole);
      return got === want ? [] : [`${label}: ${got}, where ${want} belongs`];
    });

    const holeTally = new RunTally();
    const holeLines = corpusHoleLines('ZZ01_A_PLANTED_CONTROL', [FLOOR]);
    for (const line of holeLines) holeTally.observe(line);
    const lineProbes = [
      ...(holeTally.total === 0 ? [] : [`a HOLE printed ${holeTally.total} PASS or FAIL line(s), so it would be counted as a case`]),
      ...((holeTally.gutter.get('SKIP') ?? 0) === 1 ? [] : [`a HOLE printed ${holeTally.gutter.get('SKIP') ?? 0} SKIP line(s), not one`]),
      ...(holeLines.some((line) => line.includes(`This is a ${HOLE_WORD} in this run, not a pass`)) ? [] : ['a HOLE does not print the sentence every corpus suite prints']),
      ...(holeLines.some((line) => line.includes(FLOOR)) ? [] : ['a HOLE does not name the floor it left unmet']),
    ];

    /** Every floor in `suite` written other than through `corpusFloor`, and every control holding one that does not report through `sayCorpus`. */
    const floorScan = (sources: TallyHarnessSources, suite: string): { floors: number; problems: string[] } => {
      const fn = findTallySuiteFunction(sources, suite);
      const problems: string[] = [];
      let count = 0;
      if (fn?.body === undefined) return { floors: 0, problems: [`no unique function ${suite} was found in the harness sources`] };
      const tree = fn.getSourceFile();
      const callsTo = (node: ts.Node, name: string): ts.CallExpression[] => {
        const out: ts.CallExpression[] = [];
        const visit = (n: ts.Node): void => {
          if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name) out.push(n);
          ts.forEachChild(n, visit);
        };
        visit(node);
        return out;
      };
      const mentions = (node: ts.Node, name: string): boolean => (ts.isIdentifier(node) && node.text === name) || (ts.forEachChild(node, (n) => mentions(n, name) || undefined) ?? false);
      /**
       * The suite's controls: each top-level block, the block of an `if` (issue
       * #1133's `if (parent)`), the callback of a `unit(…)` naming one control,
       * and the controls inside one naming a group (`CO25+CO26`).
       */
      const controlsOf = (statements: readonly ts.Statement[]): ts.Block[] =>
        statements.flatMap((s): ts.Block[] => {
          if (ts.isBlock(s)) return [s];
          if (ts.isIfStatement(s) && ts.isBlock(s.thenStatement)) return [s.thenStatement];
          if (!ts.isExpressionStatement(s) || !ts.isCallExpression(s.expression) || !ts.isIdentifier(s.expression.expression) || s.expression.expression.text !== 'unit') return [];
          const [named, body] = s.expression.arguments;
          if (named === undefined || !ts.isStringLiteral(named) || body === undefined || !ts.isArrowFunction(body) || !ts.isBlock(body.body)) return [];
          return named.text.includes('+') ? controlsOf(body.body.statements) : [body.body];
        });
      for (const statement of controlsOf(fn.body.statements)) {
        const floorsHere = callsTo(statement, 'corpusFloor');
        count += floorsHere.length;
        const line = `${tree.fileName}:${tree.getLineAndCharacterOfPosition(statement.getStart()).line + 1}`;
        if (floorsHere.length > 0 && callsTo(statement, 'sayCorpus').length === 0) problems.push(`the control at line ${line} writes a corpus floor and reports through something other than sayCorpus`);
        const pushes: ts.CallExpression[] = [];
        const visit = (n: ts.Node): void => {
          if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'push') pushes.push(n);
          ts.forEachChild(n, visit);
        };
        visit(statement);
        for (const push of pushes) {
          for (const arg of push.arguments) {
            if (mentions(arg, 'examplesHole') && callsTo(arg, 'corpusFloor').length === 0) problems.push(`the control at line ${line} pushes a probe naming the corpus hole without corpusFloor`);
          }
        }
      }
      return { floors: count, problems };
    };
    const miniature = (body: string): string => `function aSuite(): number {\n  {\n    const probes: string[] = [];\n${body}\n  }\n  return 0;\n}\n`;
    const floorMiniature = (text: string, suite: string) => floorScan(new Map([['selftest.ts', text]]), suite);
    const routed = floorMiniature(miniature("    probes.push(corpusFloor('x'));\n    sayCorpus('ZZ01_A', probes, 'c', 'w');"), 'aSuite');
    const oldPush = floorMiniature(miniature("    probes.push(`x${examplesHole === null ? '' : examplesHole}`);\n    say('ZZ01_A', probes.length === 0, 'd', 'w');"), 'aSuite');
    const plainSay = floorMiniature(miniature("    probes.push(corpusFloor('x'));\n    say('ZZ01_A', probes.length === 0, 'd', 'w');"), 'aSuite');
    // Issue #1133: a control kept in the parent sits under `if (parent)`, and a unit's inside `unit(…)`; a floor reported through plain say is named in each.
    const wrapped = (open: string, close: string): string =>
      `function aSuite(): number {\n  ${open}\n    const probes: string[] = [];\n    probes.push(corpusFloor('x'));\n    say('ZZ01_A', probes.length === 0, 'd', 'w');\n  ${close}\n  return 0;\n}\n`;
    const shapes: Array<[string, string, string]> = [
      ['under if (parent)', 'if (parent) {', '}'],
      ['inside a unit of one control', "unit('ZZ01', () => {", '});'],
      ['inside a group of units', "unit('ZZ01+ZZ02', () => {\n  {", '}\n  });'],
    ];
    const shapeProbes = shapes.flatMap(([label, open, close]) => {
      const read = floorMiniature(wrapped(open, close), 'aSuite');
      return read.problems.length === 1 && read.floors === 1 ? [] : [`a floor reported through plain say ${label} read as ${read.floors} floor(s) and [${read.problems.join('; ')}]`];
    });
    const goodFloor = "    probes.push(corpusFloor('x'));\n    sayCorpus('ZZ01_A', probes, 'c', 'w');";
    const movedRouted = floorScan(coreSuiteSourcePlant(goodFloor), 'runCoreSuite');
    const movedPlain = floorScan(coreSuiteSourcePlant(goodFloor.replace('sayCorpus(', 'say(')), 'runCoreSuite');
    const real = floorScan(harnessSources, 'runCoreSuite');
    const scanProbes = [
      ...(movedRouted.floors === 1 && movedRouted.problems.length === 0 && movedPlain.floors === 1 &&
        movedPlain.problems.length === 1 && movedPlain.problems[0].includes('selftest/suites/core.ts:')
        ? []
        : [`a moved core control reported ${movedRouted.floors} floor(s) and [${movedRouted.problems}] before changing its reporter, ${movedPlain.floors} and [${movedPlain.problems}] after`]),
      ...(routed.problems.length === 0 && routed.floors === 1 ? [] : [`a floor routed through both helpers read as ${routed.floors} floor(s) and [${routed.problems.join('; ')}]`]),
      ...(oldPush.problems.length === 1 ? [] : [`a floor pushed with the hole note by hand read as [${oldPush.problems.join('; ')}]`]),
      ...(plainSay.problems.length === 1 ? [] : [`a floor reported through plain say read as [${plainSay.problems.join('; ')}]`]),
      ...shapeProbes,
      ...real.problems.map((p) => `runCoreSuite: ${p}`),
      ...floorProbes([[real.floors, 1, `${real.floors} corpus floor(s) were found in runCoreSuite`]], 'a scan that stopped matching would report the suite clean over nothing'),
    ];

    const coreRan = live.blocks.some((b) => b.key === 'core' && b.ran);
    const corpusAbsent = CORE_CORPUS_CASES.some((c) => c.absent);
    const onDiskHoles = CORE_CORPUS_CASES.filter((c) => !c.absent && c.verdict === 'HOLE').map((c) => c.name.split('_')[0]);
    const liveProbes = [
      ...(coreRan && CORE_CORPUS_CASES.length === 0 ? ['the core suite ran and no control reported through sayCorpus'] : []),
      ...(onDiskHoles.length > 0 ? [`with examples/ on disk, [${onDiskHoles.join(', ')}] printed a HOLE, where an unmet floor is a FAIL`] : []),
      ...(CORE_CORPUS_CASES.some((c) => c.absent !== corpusAbsent) ? ['the core controls disagree on whether the corpus is absent'] : []),
      ...(corpus.readers.has('runCoreSuite') && !corpus.silent.includes('runCoreSuite') ? [] : ['TY20 does not list runCoreSuite as a corpus suite that reports its absence']),
    ];
    const liveWords = !coreRan
      ? 'the core suite did not run in this run, so the live half read nothing'
      : `this run, with examples/ ${corpusAbsent ? 'absent' : 'on disk'}: ${coreCorpusReading(CORE_CORPUS_CASES)}`;

    const ty22Probes = [...verdictProbes, ...lineProbes, ...scanProbes, ...liveProbes];
    const ty22Held = ty22Probes.length === 0;
    say(
      'TY22_THE_CORE_SUITE_NAMES_AN_ABSENT_CORPUS_AS_A_HOLE_AND_KEEPS_A_PRESENT_CORPUS_THAT_REACHES_NOTHING_A_FAIL',
      ty22Held,
      probeDetail(
        ty22Held,
        ty22Probes,
        `the verdict on ${states.length} miniature states — a floor unmet is FAIL with the corpus present and HOLE ` +
          'without it, and a DIFF beside it is FAIL either way; a HOLE prints one SKIP line and the HOLE sentence and no ' +
          `case line; runCoreSuite writes ${real.floors} corpus floor(s), every one through corpusFloor inside a control ` +
          'reporting through sayCorpus, while a floor pushed with the hole note by hand and one reported through plain ' +
          `say are each named, the second at the top level, ${shapes.map(([label]) => label).join(', ').replace(/, ([^,]*)$/, ' and $1')}; a reporter changed in the moved suite is named at ${movedPlain.problems[0]}; TY20 lists runCoreSuite; ${liveWords}`,
      ),
      'issue #1004: two states printed the same FAIL — a corpus on the machine that reaches nothing, which is the ' +
        "tree's fault, and a corpus not on the machine, which is the run's state and a HOLE in every other corpus " +
        "suite. The plants are two-sided on purpose: a helper that turned every absent-corpus FAIL into a HOLE would " +
        'hide a gallery row reading DIFF on a fresh clone, and one that ignored the corpus would put the fresh ' +
        "clone's run back at exit 1",
    );
  }

  // --- TY23: every suite this run called printed what it took ---------------
  //
  // Issue #1116. A duration is read back off the line the suite's section ends
  // with, for the reason every count here is: what a reader of the log sees is
  // the record, and a clock reading nobody printed is not one. Driven through a
  // real timed tally with `console.log` routed into it, because the line is a
  // thing the tally PRINTS and then reads, and a table of synthetic durations
  // would assert the reading without the printing.
  {
    const timedMiniature = (
      drop: string | null,
      unmeasured: string | null = null,
      rewrite: { key: string; edit: (line: string) => string } | null = null,
    ): { tally: RunTally; lines: string[] } => {
      const tally = new RunTally();
      tally.timed = true;
      const lines: string[] = [];
      const real = console.log;
      console.log = (...args: unknown[]): void => {
        const line = args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' ');
        if (drop !== null && line.startsWith(`  suite ${drop}:`)) return;
        // The RSS plant: the duration line printed with its RSS clause cut off.
        const cut = unmeasured !== null && line.startsWith(`  suite ${unmeasured}:`) ? line.replace(/, rss .*$/, '') : line;
        // TY24's plants: one suite's line edited after it was measured (issue #1121).
        const printed = rewrite !== null && cut.startsWith(`  suite ${rewrite.key}:`) ? rewrite.edit(cut) : cut;
        lines.push(printed);
        tally.observe(printed);
      };
      try {
        for (const key of ['alpha', 'beta']) {
          tally.of(key, () => {
            console.log(`\n── ${key} ──`);
            return reportCase(`PROBE_${key}`, true, 'a detail line', 'an origin line');
          });
        }
      } finally {
        console.log = real;
      }
      return { tally, lines };
    };
    const whole = timedMiniature(null);
    const dropped = timedMiniature('beta');
    const faultsOf = (t: RunTally): string[] => durationFaults(t.blocks, t.seconds, t.printedSeconds, performance.now() / 1000, t.rss, t.printedRss);
    const wholeFaults = faultsOf(whole.tally);
    const droppedFaults = faultsOf(dropped.tally);
    const rssless = timedMiniature(null, 'alpha');
    const rsslessFaults = faultsOf(rssless.tally);
    // Forged rather than timed: the miniature's suites take microseconds, and a sum past the wall needs figures a
    // reader can check by eye — two suites of 2 s and 3 s inside a run that says it lasted 4 s.
    const forged = new Map([['alpha', 2], ['beta', 3]]);
    const forgedRss = new Map([['alpha', { after: 100, delta: 0 }], ['beta', { after: 100, delta: 0 }]]);
    const doubled = durationFaults(whole.tally.blocks, forged, forged, 4, forgedRss, forgedRss);
    const sample = durationLine('a suite (with a spaced key)', 3, 1.25, { after: 512, delta: -3 });
    const sampleRead = DURATION_LINE.exec(sample);
    // On a merge (issue #1116) the suites so far ran in several processes, each held to its own wall, and the
    // wall they could have spent is every shard's and the merge's own so far.
    const wallNow = wallSoFar(live, performance.now() / 1000);
    const liveFaults = originDurationFaults(live, performance.now() / 1000);
    const liveRss = [...live.rss.values()];
    const liveSum = [...live.seconds.values()].reduce((sum, s) => sum + s, 0);
    const probes = [
      ...(gutterWord(sample) === null && sampleRead?.[1] === 'a suite (with a spaced key)' && sampleRead[4] === '512' && sampleRead[5] === '-3'
        ? []
        : [`the duration line "${sample}" is read as a case line, or not read back to its key and RSS`]),
      ...(rsslessFaults.length === 1 && rsslessFaults[0].includes('"alpha"') && rsslessFaults[0].includes('no RSS')
        ? []
        : [`the miniature with alpha's RSS cut off its duration line is not named by it: ${rsslessFaults.join('; ') || 'nothing'}`]),
      ...(whole.lines.filter((line) => DURATION_LINE.test(line)).length === 2 && wholeFaults.length === 0
        ? []
        : [`a timed miniature of two suites printed ${whole.lines.filter((line) => DURATION_LINE.test(line)).length} duration line(s) and faulted: ${wholeFaults.join('; ') || 'nothing'}`]),
      ...(droppedFaults.length === 1 && droppedFaults[0].includes('"beta"') && droppedFaults[0].includes('no duration line')
        ? []
        : [`the same miniature with beta's duration line taken out of the log is not named by it: ${droppedFaults.join('; ') || 'nothing'}`]),
      ...(doubled.length === 1 && doubled[0].includes('timed twice') ? [] : [`durations above the wall are not named: ${doubled.join('; ') || 'nothing'}`]),
      ...(live.timed ? [] : ['the live run is not timed, so no suite of it printed a duration']),
      ...liveFaults.map((fault) => `this run: ${fault}`),
    ];
    const held = probes.length === 0;
    say(
      'TY23_EVERY_SUITE_THIS_RUN_CALLED_PRINTED_ITS_DURATION_AND_RSS_AND_THE_SUM_FITS_THE_WALL',
      held,
      probeDetail(
        held,
        probes,
        `the ${live.blocks.length} suite(s) this run has called so far each printed a duration the clock agrees with ` +
          `and the RSS the process read after it (${liveRss.length === 0 ? 'none' : `${Math.min(...liveRss.map((r) => r.after))}–${Math.max(...liveRss.map((r) => r.after))} MB`}), ` +
          `summing to ${liveSum.toFixed(1)} s of the ${wallNow.toFixed(1)} s ${live.replay === null ? 'the process has' : "the shards' processes and the merge's have"} run, so ` +
          `${(wallNow - liveSum).toFixed(1)} s so far lies outside every finished suite — this one's own time included; a miniature with one ` +
          `suite's duration line taken out of its log is named — ${droppedFaults[0] ?? 'nothing'} — one with a line cut ` +
          `before its RSS is named — ${rsslessFaults[0] ?? 'nothing'} — and durations ` +
          `summing past the wall are named — ${doubled[0] ?? 'nothing'}`,
      ),
      'issue #1116: nothing in the run said where its time or its memory went, so the heavy suites were a guess and a ' +
        'change meant to lighten the run could not be measured. The sum is held to the wall because suites run one after ' +
        'another in one process, so their seconds are disjoint slices of it; the remainder is the overhead, printed ' +
        'rather than bounded, because a bound on it would be a figure nobody derived',
    );

    // --- TY24: every suite this run called printed its heap and external ----
    //
    // Issue #1121. The RSS alone cannot say whether a suite kept what it grew or
    // left the pages with the allocator, so each line carries the live heap and
    // the external buffers too, read back off the line and held to the reading
    // exactly as the RSS is. Plants through the same timed miniature: one line
    // cut after its RSS clause, one line whose heap figure is edited after it
    // was measured.
    const heapless = timedMiniature(null, null, { key: 'beta', edit: (line) => line.replace(/, heap .*$/, '') });
    const heaplessFaults = faultsOf(heapless.tally);
    const forgedHeap = timedMiniature(null, null, {
      key: 'alpha',
      edit: (line) => line.replace(/, heap (\d+) MB/, (_whole, mb: string) => `, heap ${Number(mb) + 1} MB`),
    });
    const forgedHeapFaults = faultsOf(forgedHeap.tally);
    const heapSample = durationLine('a suite (with a spaced key)', 3, 1.25, { after: 512, delta: -3, heap: 140, heapDelta: -7, ext: 9 });
    const heapRead = DURATION_LINE.exec(heapSample);
    const heapReadBack = heapRead === null ? null : printedMemory(heapRead);
    const liveHeaps = [...live.printedRss.values()].filter((r) => r.heap !== undefined);
    const ty24Probes = [
      ...(gutterWord(heapSample) === null &&
      heapRead?.[1] === 'a suite (with a spaced key)' &&
      heapReadBack?.heap === 140 &&
      heapReadBack.heapDelta === -7 &&
      heapReadBack.ext === 9 &&
      heapReadBack.after === 512
        ? []
        : [`the duration line "${heapSample}" is read as a case line, or not read back to its heap and external figures`]),
      ...(wholeFaults.length === 0 && whole.lines.filter((line) => DURATION_LINE.exec(line)?.[6] !== undefined).length === 2
        ? []
        : ['a timed miniature of two suites did not print a heap clause on both duration lines']),
      ...(heaplessFaults.length === 1 && heaplessFaults[0].includes('"beta"') && heaplessFaults[0].includes('no heap')
        ? []
        : [`the miniature with beta's heap cut off its duration line is not named by it: ${heaplessFaults.join('; ') || 'nothing'}`]),
      ...(forgedHeapFaults.length === 1 && forgedHeapFaults[0].includes('"alpha"') && forgedHeapFaults[0].includes('printed heap')
        ? []
        : [`the miniature with alpha's heap edited after it was measured is not named by it: ${forgedHeapFaults.join('; ') || 'nothing'}`]),
      ...(!live.timed || liveHeaps.length === live.blocks.length
        ? []
        : [`this run: ${live.blocks.length - liveHeaps.length} of the ${live.blocks.length} suite(s) called printed no heap`]),
      ...(live.collects || !live.timed ? [] : ['the live run does not collect before it reads the heap, so the heap it prints counts garbage']),
    ];
    const ty24Held = ty24Probes.length === 0;
    say(
      'TY24_EVERY_SUITE_THIS_RUN_CALLED_PRINTED_ITS_HEAP_AND_EXTERNAL_BESIDE_ITS_RSS',
      ty24Held,
      probeDetail(
        ty24Held,
        ty24Probes,
        `the ${liveHeaps.length} suite(s) this run has called so far each printed the heap after a forced collection ` +
          `(${liveHeaps.length === 0 ? 'none' : `${Math.min(...liveHeaps.map((r) => r.heap ?? 0))}–${Math.max(...liveHeaps.map((r) => r.heap ?? 0))} MB`}) ` +
          `and the external buffers beside the RSS, each agreeing with the reading; a miniature with one line cut after ` +
          `its RSS is named — ${heaplessFaults[0] ?? 'nothing'} — and one whose heap was edited after it was measured is ` +
          `named — ${forgedHeapFaults[0] ?? 'nothing'}`,
      ),
      'issue #1121: the run ended near 6 GB resident and the RSS column could not say which suites kept that memory and ' +
        'which left pages with the allocator; the heap after a forced collection bounds what is still reachable, so a ' +
        'suite whose heap falls back while its RSS stays is not retaining, and one whose heap stays high is the suspect',
    );

    // --- TY25: the memory ceiling names a run that retains, by suite ---------
    //
    // Issue #1121. The plant has to RETAIN, in a process whose high-water is
    // its own, so it runs in two children rather than in this run — retaining
    // pages here would raise the live run's own mark for every suite after it.
    // Each child runs three "suites": two decode the same page again and again,
    // and in the second of them a module-level array the plant fills keeps every
    // decoded page; the third allocates nothing. The child that keeps nothing is
    // the base, the planted one is held to it through `memoryCeiling`, and the
    // fault has to name the planted suite. ⚠️ The third is idle on purpose, and
    // the reason is measured: with a third suite decoding as the first did, the
    // fault named THAT suite (+111 MB) — churn after a retention cannot reuse the
    // retained pages, so it raises the mark again. The fault names the largest
    // growth, which is the retainer when nothing after it churns past it; the
    // RSS table above the fault is where the run says the rest.
    //
    // 🐧 The plant is SIZED off the base child, not fixed, because a fixed count
    // was measured to clear the bound on one allocator and not on another: 24
    // retained 1024² pages (96 MB) ended macOS's planted child at 238 MB against
    // a base of 130 (bound 182), and Linux CI's at 181 MB against a base of 136
    // (bound 191) — red. So the base child runs first and the planted one keeps
    // pages until what it holds exceeds twice the base child's high-water; with
    // a margin of 1.4 that leaves the planted final above the bound by at least
    // 0.6 × base on any allocator that keeps live pages resident at all.
    const PAGE_SIDE = 1024;
    const pageMegabytes = (PAGE_SIDE * PAGE_SIDE * 4) / (1024 * 1024);
    const plantChild = (retainPages: number): { rows: Array<{ key: string; rss: number }> } | string => {
      const retain = retainPages > 0;
      const code = [
        `import { Plate, encodePng, decodePng } from ${JSON.stringify(join(import.meta.dir, 'tools', 'plate.ts'))};`,
        'const PLANTED_RETAINED_PAGES: Plate[] = [];',
        `const side = ${PAGE_SIDE};`,
        'const png = encodePng(side, side, new Plate(side, side).data);',
        'const rows: Array<{ key: string; rss: number }> = [];',
        "for (const key of ['decode-before', 'decode-planted', 'idle-after']) {",
        `  for (let i = 0; i < (key === 'idle-after' ? 0 : key === 'decode-planted' ? ${Math.max(24, retainPages)} : 24); i++) {`,
        '    const page = decodePng(png);',
        `    if (${retain ? 'true' : 'false'} && key === 'decode-planted') PLANTED_RETAINED_PAGES.push(page);`,
        '  }',
        '  Bun.gc(true);',
        '  rows.push({ key, rss: Math.round(process.memoryUsage().rss / (1024 * 1024)) });',
        '}',
        'console.log(JSON.stringify({ rows, held: PLANTED_RETAINED_PAGES.length }));',
      ].join('\n');
      const ran = spawnSync(process.execPath, ['-e', code], { cwd: import.meta.dir, encoding: 'utf8' });
      if (ran.status !== 0) return `the ${retain ? 'planted' : 'base'} child exited ${String(ran.status)}: ${(ran.stderr ?? '').trim().slice(0, 300)}`;
      return JSON.parse(ran.stdout.trim().split('\n').pop() ?? '{}') as { rows: Array<{ key: string; rss: number }> };
    };
    const rssOf = (rows: Array<{ key: string; rss: number }>): Map<string, SuiteRss> =>
      new Map(rows.map((row, i) => [row.key, { after: row.rss, delta: row.rss - (i === 0 ? row.rss : rows[i - 1].rss) }]));
    const baseChild = plantChild(0);
    const plantPages = typeof baseChild === 'string' ? 0 : Math.ceil((2 * highWaterOf(rssOf(baseChild.rows))) / pageMegabytes) + 1;
    const plantedChild = typeof baseChild === 'string' ? 'the planted child was not run: the base child it is sized from failed' : plantChild(plantPages);
    const ty25Probes: string[] = [];
    let ty25Words = '';
    if (typeof baseChild === 'string') ty25Probes.push(baseChild);
    if (typeof plantedChild === 'string') ty25Probes.push(plantedChild);
    if (typeof baseChild !== 'string' && typeof plantedChild !== 'string') {
      // Each child prints one row per suite, so its high-water is the largest
      // row — read the way the live run's is, through `highWaterOf`; with
      // nothing freed after the planted suite it is also the child's final.
      const baseFinal = highWaterOf(rssOf(baseChild.rows));
      const plantedFinal = highWaterOf(rssOf(plantedChild.rows));
      const entry: MemoryBaseEntry = { highWater: baseFinal, suites: baseChild.rows.length, bun: Bun.version };
      const clean = memoryCeiling(rssOf(baseChild.rows), entry, 'plant');
      const planted = memoryCeiling(rssOf(plantedChild.rows), entry, 'plant');
      const none = memoryCeiling(rssOf(plantedChild.rows), undefined, 'plant');
      const kept = memoryBaseText({ spec: MEMORY_BASE_SPEC, rows: [{ platform: 'zeta', bunLine: bunLineOf(entry.bun) ?? entry.bun, entry }] }, 'alpha', entry);
      const keptRead = parseMemoryBase(kept);
      ty25Probes.push(
        ...(clean.verdict === 'held' ? [] : [`the base child held to its own figure reads ${clean.verdict}: ${clean.faults.join('; ')}`]),
        ...(planted.verdict === 'over' && planted.faults.length === 1 && planted.faults[0].includes('"decode-planted"')
          ? []
          : [`the child that kept every decoded page of one suite (high-water ${plantedFinal} MB against the bound ${planted.bound ?? 'none'} MB) is not named by suite: ${planted.verdict} ${planted.faults.join('; ')}`]),
        ...(none.verdict === 'no base' && none.faults.length === 0 ? [] : [`no base reads ${none.verdict}, where it is no verdict at all`]),
        ...(keptRead.rows.map((row) => row.platform).join() === 'alpha,zeta' && keptRead.spec === MEMORY_BASE_SPEC
          ? []
          : [`writing one platform's base did not keep the other's, in key order: ${keptRead.rows.map((row) => row.platform).join(', ')}`]),
      );
      ty25Words =
        `a child decoding the same ${PAGE_SIDE}² page 24 times in each of two suites and idle in a third reaches ${baseFinal} MB and is held under its own ` +
        `bound (${clean.bound ?? '?'} MB, × ${MEMORY_MARGIN}); the same child keeping ${plantPages} page(s) (${plantPages * pageMegabytes} MB, over twice the base) ` +
        'of one suite in a module-level array ' +
        `reaches ${plantedFinal} MB and is named — ${planted.faults[0] ?? 'nothing'} — while no base gives no verdict and writing one ` +
        "platform's base keeps every other platform's";
    }
    const ty25Held = ty25Probes.length === 0;
    say(
      'TY25_THE_MEMORY_CEILING_NAMES_A_RUN_THAT_RETAINS_ONE_SUITES_DECODED_PAGES_BY_THE_SUITE',
      ty25Held,
      probeDetail(ty25Held, ty25Probes, ty25Words),
      'issue #1121: the run reached 4.5 GB resident and nothing turned it red, so a suite added later that retains its ' +
        'pages would have made the machine slow rather than the run red; a ceiling nobody has seen fire is not a ceiling',
    );

    // --- TY26: this run is under its platform's ceiling so far ---------------
    //
    // The live half. The whole run's high-water is held at its end, after the tables
    // (`memoryCeiling` in `main`); here the high-water every suite so far has
    // printed is held to the same bound, so a run that is already over says so
    // inside the suite that measures the run. No row for this platform and
    // this Bun's line (issue #1490) is a SKIP and a HOLE naming the command
    // that writes one, never a pass and never a FAIL.
    {
      const base = readMemoryBase(import.meta.dir);
      const sofar = Math.max(0, ...[...live.printedRss.values()].map((r) => r.after));
      const verdict = ty26Verdict(base, process.platform, Bun.version, sofar);
      if (verdict.hole !== null) {
        for (const line of memoryHoleLines('TY26_THIS_RUN_IS_UNDER_ITS_PLATFORMS_MEMORY_CEILING', verdict.hole, `this run's high-water is ${sofar} MB so far`)) console.log(line);
      } else {
        const { entry, bound } = verdict;
        const ty26Probes = verdict.probes;
        const ty26Held = ty26Probes.length === 0;
        say(
          'TY26_THIS_RUN_IS_UNDER_ITS_PLATFORMS_MEMORY_CEILING',
          ty26Held,
          probeDetail(
            ty26Held,
            ty26Probes,
            `the ${memoryRuntimeName(process.platform, Bun.version)} row (this run's Bun is ${Bun.version}) holds a base high-water of ${entry.highWater} MB over ${entry.suites} suite(s) on bun ${entry.bun}, so the bound is ${bound} MB ` +
              `(× ${MEMORY_MARGIN}); the high-water every suite so far printed is ${sofar} MB, and the whole run's is held to the same bound after the tables`,
          ),
          'issue #1121: a per-suite bound would bound the order suites run in, since a suite grows the resident set only past ' +
            'the mark an earlier one left; the final figure is that mark whichever suite set it',
        );
      }
    }

    // --- TY47–TY49: the memory base is a runtime's, row by row (issue #1490) --
    //
    // On linux the same tree peaked at 1,870 MB on Bun 1.2.0 (then the declared
    // minimum) against a 1,853 MB bound written on 1.4.2, whose own nine runs
    // of one day read 1,451–1,699 MB: red on the runtime alone. So a row is one
    // platform's AND one Bun release line's, and `TY26`, `TY40` and the ceiling
    // after the tables hold a run to the row of its own runtime. The three
    // controls drive that selection under planted runtimes through the same
    // functions the live run calls (`ty26Verdict`, `memoryRowOf`,
    // `memoryRowHole`, `memoryCeiling`, `childrenCeiling`, `memoryBaseText`,
    // `parseMemoryBase`), over a planted base of rows no real runtime has.
    {
      const PLANT = 'ty47-platform';
      const rowAt = (platform: string, bun: string, highWater: number, core?: number): MemoryBaseRow => ({
        platform,
        bunLine: bunLineOf(bun) ?? bun,
        entry: { highWater, suites: 9, bun, ...(core === undefined ? {} : { children: { jobs: 4, suites: { core } } }) },
      });
      const planted: MemoryBase = { spec: MEMORY_BASE_SPEC, rows: [rowAt(PLANT, '1.2.0', 1500, 900), rowAt(PLANT, '1.4.2', 1000, 600), rowAt('ty47-other', '1.4.2', 100, 50)] };
      const parentRun = (mb: number): Map<string, SuiteRss> => new Map([['ty47-suite', { after: mb, delta: mb }]]);
      const childRun = (mb: number): Map<string, SuiteRss> => new Map([['core', { after: 0, delta: 0, children: { highWater: mb, unit: 'ty47 child' } }]]);

      // TY47 (a): a peak one MB over the selected row's bound fires on that runtime, at the bound it does not, and the other line's bound is not the one read.
      {
        const probes: string[] = [];
        const read: string[] = [];
        for (const [bun, other] of [
          ['1.4.2', '1.2.0'],
          ['1.2.0', '1.4.2'],
        ] as const) {
          const runtime = memoryRuntimeName(PLANT, bun);
          const row = memoryRowOf(planted, PLANT, bun);
          const otherRow = memoryRowOf(planted, PLANT, other);
          if (row === undefined || otherRow === undefined) {
            probes.push(`the planted ${runtime} row was not selected`);
            continue;
          }
          const bound = Math.floor(row.highWater * MEMORY_MARGIN);
          const over = ty26Verdict(planted, PLANT, bun, bound + 1);
          const at = ty26Verdict(planted, PLANT, bun, bound);
          if (over.hole !== null || over.probes.length !== 1 || !over.probes[0].includes(`${bound + 1} MB`) || !over.probes[0].includes(`${runtime} bound of ${bound} MB`)) {
            probes.push(`a high-water of ${bound + 1} MB under bun ${bun}, one over the ${runtime} bound of ${bound} MB, reads ${JSON.stringify(over)}`);
          }
          if (at.hole !== null || at.probes.length !== 0) probes.push(`a high-water at the ${runtime} bound of ${bound} MB reads ${JSON.stringify(at)}`);
          // The other line's bound, crossed: on this runtime it is no verdict of its own unless it crosses this row's too.
          const otherBound = Math.floor(otherRow.highWater * MEMORY_MARGIN);
          const crossed = ty26Verdict(planted, PLANT, bun, otherBound + 1);
          const wantOver = otherBound + 1 > bound;
          if (crossed.hole !== null || (crossed.probes.length > 0) !== wantOver) {
            probes.push(`${otherBound + 1} MB, one over the ${memoryRuntimeName(PLANT, other)} bound, under bun ${bun} reads ${JSON.stringify(crossed)} where the ${runtime} bound of ${bound} MB makes it ${wantOver ? 'over' : 'held'}`);
          }
          // The ceiling after the tables and the children's, through the row the same selection hands them.
          const final = memoryCeiling(parentRun(bound + 1), row, runtime);
          if (final.verdict !== 'over' || !final.faults[0]?.includes(`${runtime} bound of ${bound} MB`)) probes.push(`the whole run's ceiling over ${bound + 1} MB under bun ${bun} reads ${final.verdict}: ${final.faults.join('; ')}`);
          const figure = row.children?.suites.core ?? 0;
          const childBound = childrenBound(figure);
          const child = childrenCeiling(childRun(childBound + 1), row, runtime);
          const childAt = childrenCeiling(childRun(childBound), row, runtime);
          if (child.verdict !== 'over' || !child.faults[0]?.includes(`${runtime} bound of ${childBound} MB`)) probes.push(`a core child of ${childBound + 1} MB under bun ${bun} reads ${child.verdict}: ${child.faults.join('; ')}`);
          if (childAt.verdict !== 'held') probes.push(`a core child at the ${runtime} bound of ${childBound} MB reads ${childAt.verdict}`);
          read.push(`${runtime}: ${bound + 1} MB is named over ${bound} (${row.highWater} × ${MEMORY_MARGIN}) and ${bound} is not, a core child of ${childBound + 1} MB over ${childBound} (${figure} × ${CHILDREN_MARGIN}), ${otherBound + 1} MB ${wantOver ? 'over' : 'held'}`);
        }
        const held = probes.length === 0;
        say(
          'TY47_A_PLANTED_PEAK_OVER_ITS_RUNTIMES_ROW_IS_NAMED_UNDER_THAT_RUNTIME_AND_ANOTHER_LINES_BOUND_IS_NOT_READ',
          held,
          probeDetail(held, probes, `over a planted base of two Bun lines of one platform: ${read.join('; ')}`),
          'issue #1490: with the base keyed by runtime, the bound a run is held to is chosen before it is read, so a selection that fell to the wrong row or to none ' +
            'would turn a gate into a SKIP everywhere; the plant is the growth the rule claims to see, on each line',
        );
      }

      // TY48 (b): a runtime with no row is the HOLE — a SKIP gutter and the sentence naming the runtime and the command — never a pass and never a FAIL, whatever the figure.
      {
        const probes: string[] = [];
        const name = 'TY48_A_RUNTIME_WITH_NO_ROW_IS_A_SKIP_AND_A_HOLE_NAMING_IT_AND_THE_WRITER_NEVER_A_PASS_OR_A_FAIL';
        const huge = 1_000_000;
        const holes: Array<[string, MemoryBase | null, string, string, readonly string[]]> = [
          ['a Bun line with no row', planted, PLANT, '9.9.0', [`none for ${memoryRowName(PLANT, '9.9')}`, "this run's Bun is 9.9.0", `holds rows for ${memoryRowName(PLANT, '1.2')}, ${memoryRowName(PLANT, '1.4')}`]],
          ['a platform with no row', planted, 'ty48-nowhere', '1.4.2', [`none for ${memoryRowName('ty48-nowhere', '1.4')}`]],
          ['no base file', null, PLANT, '1.4.2', [`there is no ${MEMORY_BASE_PATH}`]],
          ['a version with no major.minor', planted, PLANT, 'canary', ['bun canary, a version with no major.minor']],
        ];
        const read: string[] = [];
        for (const [what, base, platform, bun, wants] of holes) {
          const verdict = ty26Verdict(base, platform, bun, huge);
          if (verdict.hole === null) {
            probes.push(`${what} (${memoryRuntimeName(platform, bun)}) is held to a row: ${JSON.stringify(verdict)}`);
            continue;
          }
          const missing = [...wants, '`bun selftest.ts --memory-base`'].filter((w) => !verdict.hole?.includes(w));
          if (missing.length > 0) probes.push(`${what}: the HOLE ${JSON.stringify(verdict.hole)} does not say ${missing.map((w) => JSON.stringify(w)).join(', ')}`);
          if (memoryRowHole(base, platform, bun) !== verdict.hole) probes.push(`${what}: TY26's HOLE and TY40's differ`);
          const lines = memoryHoleLines(name, verdict.hole);
          const gutters = lines.map((line) => /^ {2}(PASS|FAIL|SKIP) {2}/.exec(line)?.[1] ?? null);
          if (gutters[0] !== 'SKIP' || gutters[1] !== null || !lines[1].startsWith('          ⚠️ HOLE: ')) probes.push(`${what}: the lines print gutters ${JSON.stringify(gutters)}: ${JSON.stringify(lines)}`);
          const row = memoryRowOf(base, platform, bun);
          const final = memoryCeiling(parentRun(huge), row, memoryRuntimeName(platform, bun));
          const child = childrenCeiling(childRun(huge), row, memoryRuntimeName(platform, bun));
          if (final.verdict !== 'no base' || final.faults.length > 0 || child.verdict !== 'no base' || child.faults.length > 0) {
            probes.push(`${what}: the ceilings after the tables read ${final.verdict} and ${child.verdict} over ${huge} MB, where they are no verdict`);
          }
          read.push(`${what} -> ${verdict.hole.slice(0, verdict.hole.indexOf(' — '))}`);
        }
        // The other side: a runtime that has its row is no HOLE.
        if (memoryRowHole(planted, PLANT, '1.4.2') !== null) probes.push(`${memoryRuntimeName(PLANT, '1.4.2')} has its row and still reads a HOLE`);
        const held = probes.length === 0;
        say(
          name,
          held,
          probeDetail(held, probes, `under ${huge} MB, each of these is a SKIP line and a HOLE line, and the ceilings after the tables no verdict: ${read.join('; ')}; a runtime with its row is no HOLE`),
          'issue #1490: on Bun 1.2.0 (then the declared minimum), TY26 and TY40 were red against a base written on 1.4.2 — a gate nobody can keep there; ' +
            'with no row for the runtime the honest verdict is that nothing was measured, which a PASS would hide and a FAIL would blame on the tree',
        );
      }

      // TY49 (c): the row is the Bun's major.minor, not its full version — 1.4.9 is held to the 1.4 row, 1.40.1 to 1.40's, 1.5.0 to none — and only the writer makes it.
      {
        const probes: string[] = [];
        const lines: MemoryBase = { spec: MEMORY_BASE_SPEC, rows: [rowAt(PLANT, '1.3.11', 300), rowAt(PLANT, '1.4.2', 1000), rowAt(PLANT, '1.40.0', 5000)] };
        for (const [bun, want] of [
          ['1.4.9', 1000],
          ['1.4.2', 1000],
          ['1.4.0-canary.3+abc', 1000],
          ['1.40.1', 5000],
          ['1.3.11', 300],
          ['1.5.0', null],
          ['1', null],
        ] as const) {
          const got = memoryRowOf(lines, PLANT, bun)?.highWater ?? null;
          if (got !== want) probes.push(`bun ${bun} selects the row holding ${String(got)} MB where the ${want === null ? 'rule is none' : `row of its line holds ${want} MB`}`);
        }
        // The writer replaces the row of the written Bun's line — a 1.4.9 run's row is the 1.4 row, not a new one — and keeps the rest, in line order.
        const rewritten = parseMemoryBase(memoryBaseText(lines, PLANT, { highWater: 1111, suites: 9, bun: '1.4.9' }));
        const shape = rewritten.rows.map((row) => `${row.bunLine}:${row.entry.highWater}:${row.entry.bun}`).join(', ');
        if (shape !== '1.3:300:1.3.11, 1.4:1111:1.4.9, 1.40:5000:1.40.0') probes.push(`a 1.4.9 run's row, written over the planted rows, reads ${shape}`);
        // The reader refuses a row whose line is not its own Bun's (typed, not written) and two rows of one line.
        const refusals: Array<[string, string, string]> = [
          ['a typed bunLine', JSON.stringify({ spec: MEMORY_BASE_SPEC, rows: [{ platform: PLANT, bunLine: '1.5', highWater: 9, suites: 1, bun: '1.4.2' }] }), 'so this row was typed'],
          ['two rows of one line', JSON.stringify({ spec: MEMORY_BASE_SPEC, rows: [1, 2].map((n) => ({ platform: PLANT, bunLine: '1.4', highWater: 9, suites: 1, bun: `1.4.${n}` })) }), `holds two rows for ${memoryRowName(PLANT, '1.4')}`],
          ['a row with no major.minor', JSON.stringify({ spec: MEMORY_BASE_SPEC, rows: [{ platform: PLANT, bunLine: '1.4', highWater: 9, suites: 1, bun: 'x' }] }), 'states no Bun version with a major.minor'],
        ];
        const refused: string[] = [];
        for (const [what, text, words] of refusals) {
          try {
            parseMemoryBase(text);
            probes.push(`${what} was read`);
          } catch (err) {
            if ((err as Error).message.includes(words)) refused.push(what);
            else probes.push(`${what} was refused as ${JSON.stringify((err as Error).message)}, not by "${words}"`);
          }
        }
        // A `/2` document, keyed by platform alone, reads as one row per entry of its own Bun's line, and the writer writes it back as `/3`.
        const v2 = JSON.stringify({ spec: MEMORY_BASE_SPEC_V2, platforms: { [PLANT]: { highWater: 1000, suites: 9, bun: '1.4.2' }, 'ty49-other': { highWater: 50, suites: 9, bun: '1.3.11' } } });
        const migrated = parseMemoryBase(v2);
        const back = parseMemoryBase(memoryBaseText(migrated, PLANT, { highWater: 1000, suites: 9, bun: '1.4.2' }));
        const migratedShape = back.rows.map((row) => `${memoryRowName(row.platform, row.bunLine)}:${row.entry.highWater}`).join(', ');
        if (back.spec !== MEMORY_BASE_SPEC || migratedShape !== `${memoryRowName(PLANT, '1.4')}:1000, ${memoryRowName('ty49-other', '1.3')}:50`) {
          probes.push(`a ${MEMORY_BASE_SPEC_V2} document reads and writes back as ${back.spec} ${migratedShape}`);
        }
        const held = probes.length === 0;
        say(
          'TY49_A_RUNS_ROW_IS_ITS_BUNS_MAJOR_MINOR_NOT_ITS_FULL_VERSION_AND_ONLY_THE_WRITER_KEYS_ONE',
          held,
          probeDetail(
            held,
            probes,
            `over rows of bun 1.3, 1.4 and 1.40: 1.4.9, 1.4.2 and a 1.4 canary select 1.4's, 1.40.1 selects 1.40's, 1.3.11 1.3's, and 1.5.0 and "1" none; ` +
              `a 1.4.9 run's write replaces the 1.4 row and keeps the rest in line order (${shape}); the reader refuses ${refused.join(', ')}; ` +
              `a ${MEMORY_BASE_SPEC_V2} document reads as rows of its entries' own lines and writes back as ${MEMORY_BASE_SPEC} (${migratedShape})`,
          ),
          'issue #1490: keyed by the full version, every patch release would be a row nobody has written and the control a SKIP on it; ' +
            'keyed by the platform alone, the declared minimum was red on the runtime; and a key typed by hand would go stale like any hand-kept table',
        );
      }
    }

    // --- TY40: each suite's children are held under that suite's own figure, and a planted child is named (#1143, #1166) --
    //
    // `TY26` reads this process; since #1129 and #1136 the heaviest work runs in
    // `--unit` children it cannot see. The live half holds each suite so far
    // that measured a child to that suite's tracked figure × `CHILDREN_MARGIN`
    // (issue #1166: one figure per suite, written only by a writer, moved only by
    // `--reset-children-base`). The plant runs the run's own path —
    // `unitValues` → `inParallel` → the driver — over `TY40`'s scratch unit
    // kind: one unit holding a stated amount beside one holding nothing, read as
    // children of the suite with the largest figure. The ceiling has to name the
    // planted unit, with its figure and its suite, by the label the suite line
    // would print.
    //
    // 🎯 The plant is sized AT the growth the rule claims to see: the heaviest
    // suite's bound plus `TY40_PLANT_OVER_MB`, the smallest whole MB over it —
    // not a margin past it. Then each tracked suite's figure is replayed through
    // `childrenCeiling` itself: a child one MB over its bound is named by suite,
    // one at its bound is not, and a suite the base holds no figure for is
    // listed as held to nothing rather than dropped.
    //
    // 🔒 The plant is sized from the BASE ENTRY alone, and bounded by
    // `TY40_PLANT_LIMIT_MB`. With no figures it does not run and the control is
    // a SKIP that says so. PR #1145 sized it off the run's own children's
    // reading, and on Linux that reading was 1,024x the truth: the plant asked
    // for hundreds of GB, `Buffer.alloc` threw, and the merge job on main died
    // of the control (issue #1143). A refused allocation and a unit that did not
    // complete are both read as the plant's fault.
    //
    // ⚠️ Their peaks are taken back out of `UNIT_PEAKS_TAKEN` once read: the
    // plant's child is deliberate, and left in it would become `run-tally`'s
    // own children's high-water — the reading the plant exists to test.
    //
    // 🔍 A reading of the plant below what the plant held is not a verdict on
    // the tree (issue #1185). The driver's figure is a resident-set high-water,
    // and under memory pressure macOS compresses the plant's pages out of the
    // resident set as it writes them: holding 1,397 MB the plant read 610–1,217
    // MB beside a sibling holding 8–16 GB, while `/usr/bin/footprint` counted
    // 1,410. Such a run did not register the plant, so whether the rule names
    // it cannot be concluded: a SKIP that states the figure held, the figure
    // read, the platform and what the unit read of its own footprint — never a
    // FAIL of the tree, never a PASS. Everything else here keeps running and
    // keeps failing. The verdict is held both ways on every run by forged
    // readings through the same judgement: one byte under what was held is that
    // SKIP, what was held is named.
    {
      const probes: string[] = [];
      let plantWords = '';
      let plantUnread: string | null = null;
      let unitWord = 'not read here: no plant child ran';
      const name = 'TY40_THE_RUNS_CHILDREN_ARE_UNDER_ITS_PLATFORMS_CHILDREN_CEILING_AND_A_PLANTED_UNIT_IS_NAMED_BY_ITS_FIGURE';
      const skipLine = (reason: string): string => `  SKIP  ${name}: ${reason}`;
      const jobs = Math.max(2, JOBS);
      const base = readMemoryBase(import.meta.dir);
      // Issue #1490: this runtime's row — its platform's and its Bun line's — or the HOLE, never another runtime's figures.
      const entry = memoryRowOf(base, process.platform, Bun.version);
      const rowHole = memoryRowHole(base, process.platform, Bun.version);
      const children = entry?.children;
      const unreadV1 = base?.unreadV1?.includes(memoryRuntimeName(process.platform, Bun.version)) === true;
      const taken = UNIT_PEAKS_TAKEN.length;
      const peakOf = (label: string): UnitPeak | undefined => UNIT_PEAKS_TAKEN.slice(taken).find((p) => p.label === label);
      const suiteOf = (peaks: UnitPeak[]): SuiteRss => {
        const r: SuiteRss = { after: 0, delta: 0 };
        const c = suiteChildren(peaks);
        if (c !== undefined) r.children = c;
        return r;
      };
      // The suite with the largest figure (the first by name on a tie): the plant is read as its child.
      const heaviest =
        children === undefined
          ? undefined
          : Object.keys(children.suites)
              .sort()
              .reduce<string | undefined>((top, suite) => (top === undefined || children.suites[suite] > children.suites[top] ? suite : top), undefined);
      const boundsWords =
        children === undefined
          ? ''
          : Object.keys(children.suites)
              .sort()
              .map((suite) => `${suite} ${children.suites[suite]} → ${childrenBound(children.suites[suite])} MB`)
              .join(', ');
      if (entry === undefined || children === undefined || heaviest === undefined) {
        plantWords =
          `the plant did not run: it is sized from the ${memoryRuntimeName(process.platform, Bun.version)} row's children's figures alone, and ${MEMORY_BASE_PATH} holds none` +
          (unreadV1 ? ` it reads — its ${process.platform} entry carries a ${MEMORY_BASE_SPEC_V1} figure, one per platform, where ${MEMORY_BASE_SPEC} holds one per suite` : '');
      } else {
        const plantFigure = children.suites[heaviest];
        const ceiling = childrenBound(plantFigure);
        const plantMegabytes = ceiling + TY40_PLANT_OVER_MB;
        const plantLabel = `TY40 plant holding ${plantMegabytes} MB`;
        const besideLabel = 'TY40 beside the plant holding 0 MB';
        // The rule over every tracked figure, through `childrenCeiling` itself: one MB over a suite's bound is named by suite, its bound is not.
        const forged = (suite: string, highWater: number): Map<string, SuiteRss> => new Map([[suite, { after: 0, delta: 0, children: { highWater, unit: `forged ${suite} child` } }]]);
        for (const suite of Object.keys(children.suites).sort()) {
          const bound = childrenBound(children.suites[suite]);
          const over = childrenCeiling(forged(suite, bound + 1), entry, 'plant');
          const at = childrenCeiling(forged(suite, bound), entry, 'plant');
          if (over.verdict !== 'over' || over.faults.length !== 1 || !over.faults[0].includes(`"${suite}"`) || !over.faults[0].includes(`${bound + 1} MB`) || !over.faults[0].includes(`bound of ${bound} MB`)) {
            probes.push(`a "${suite}" child of ${bound + 1} MB, one over its bound of ${bound} MB, is not named by suite and figure: ${over.verdict} ${over.faults.join('; ')}`);
          }
          if (at.verdict !== 'held') probes.push(`a "${suite}" child at its bound of ${bound} MB reads ${at.verdict}: ${at.faults.join('; ')}`);
        }
        const unheldSuite = 'ty40-no-figure';
        const unheld = childrenCeiling(forged(unheldSuite, ceiling + 1), entry, 'plant');
        if (unheld.verdict !== 'held' || unheld.faults.length > 0 || unheld.suites.length !== 1 || unheld.suites[0].bound !== null || unheld.suites[0].suite !== unheldSuite) {
          probes.push(`a suite the base holds no figure for reads ${unheld.verdict} with ${JSON.stringify(unheld.suites)}, where it is listed with no bound and no fault`);
        }
        if (plantMegabytes > TY40_PLANT_LIMIT_MB) {
          probes.push(
            `the plant would hold ${plantMegabytes} MB (the ${process.platform} "${heaviest}" bound of ${ceiling} MB + ${TY40_PLANT_OVER_MB}), over its limit of ${TY40_PLANT_LIMIT_MB} MB, ` +
              "so it was not run — that suite's children's figure has outgrown what a plant may ask a runner for; raise the limit with its reason or lower the children",
          );
        } else {
          try {
            const values = unitValues(
              [
                { kind: 'ty40-allocate', megabytes: plantMegabytes, label: plantLabel },
                { kind: 'ty40-allocate', megabytes: 0, label: besideLabel },
              ],
              jobs,
            ) as AllocateUnitValue[];
            const refused = values.flatMap((v, k) => (v.refused === undefined ? [] : [`${k === 0 ? plantLabel : besideLabel}: ${v.refused}`]));
            const plant = peakOf(plantLabel);
            const beside = peakOf(besideLabel);
            if (refused.length > 0) {
              probes.push(`the plant could not allocate what it states — ${refused.join('; ')}`);
            } else if (plant === undefined || beside === undefined) {
              probes.push(`the driver handed back no peak for ${plant === undefined ? 'the planted unit' : 'the unit beside it'}`);
            } else {
              unitWord = plant.scale === 1 ? 'bytes' : 'KiB';
              const cleanRun = new Map([[heaviest, suiteOf([beside])], ['ty40-idle', suiteOf([])]]);
              const plantedRun = new Map([[heaviest, suiteOf([beside, plant])]]);
              const clean = childrenCeiling(cleanRun, entry, 'plant');
              const noBase = childrenCeiling(plantedRun, { highWater: entry.highWater, suites: entry.suites, bun: entry.bun }, 'plant');
              const noChildren = childrenCeiling(new Map([['ty40-idle', suiteOf([])]]), entry, 'plant');
              if (clean.verdict !== 'held') probes.push(`the unit holding nothing, held to the ${process.platform} "${heaviest}" figure, read ${clean.verdict}: ${clean.faults.join('; ')}`);
              // Issue #1185: what the plant held is what its unit reports writing (one byte per 4 KiB), never the figure it was asked for.
              const heldBytes = values[0].touched * 4096;
              const mb = (bytes: number): string => `${megabytes(bytes)} MB (${bytes} bytes)`;
              const unresidentWords = (u: UnitFootprint | undefined): string =>
                u === undefined
                  ? "the unit's own resident set after its writes was not below them, so it took no reading that counts compressed pages"
                  : u.footprintBytes !== null
                    ? `the unit's own resident set after its writes was ${mb(u.rssBytes)}, and its phys_footprint, which counts compressed and swapped pages, ${mb(u.footprintBytes)}` +
                      (u.peakBytes === null ? '' : `, peak ${mb(u.peakBytes)}`) +
                      ' (/usr/bin/footprint, read by the unit)'
                    : `the unit's own resident set after its writes was ${mb(u.rssBytes)}, and ${u.why}`;
              // The judgement on one reading of the plant: unread when its peak is below what it held, else named — or the faults saying why not.
              const judgePlant = (p: UnitPeak, value: AllocateUnitValue): { unread: string | null; named: string; faults: string[] } => {
                if (p.peakBytes < value.touched * 4096) {
                  return {
                    unread:
                      `the plant held ${mb(value.touched * 4096)} and the driver read its peak as ${mb(p.peakBytes)} through Bun.spawn's maxRSS on ${process.platform} — ` +
                      `below what it held, so the reading did not register the plant and whether a "${heaviest}" child one MB over its bound of ${ceiling} MB is named ` +
                      'cannot be concluded on this run (issue #1185, measured on macOS: under memory pressure the compressor takes written pages out of the resident set, which is all maxRSS counts); ' +
                      unresidentWords(value.unresident),
                    named: '',
                    faults: [],
                  };
                }
                const run = childrenCeiling(new Map([[heaviest, suiteOf([beside, p])]]), entry, 'plant');
                const named = run.verdict === 'over' && run.faults.length === 1 && run.faults[0].includes(`"${plantLabel}"`) && run.faults[0].includes(`"${heaviest}"`) && run.faults[0].includes(`${megabytes(p.peakBytes)} MB`);
                return {
                  unread: null,
                  named: run.faults[0] ?? 'nothing',
                  faults: named ? [] : [`the unit holding ${plantMegabytes} MB (peak ${megabytes(p.peakBytes)} MB, "${heaviest}" bound ${ceiling} MB) is not named by unit, suite and figure: ${run.verdict} ${run.faults.join('; ')}`],
                };
              };
              const real = judgePlant(plant, values[0]);
              if (heldBytes !== plantMegabytes * 1024 * 1024) probes.push(`the plant's unit reports writing ${mb(heldBytes)} where it was asked for ${plantMegabytes} MB`);
              if (real.unread === null) probes.push(...real.faults);
              else plantUnread = real.unread;
              // The verdict held both ways, through the same judgement, on every run: a peak one byte under what was held is the SKIP; a peak at it is named.
              const forgedSkip = (peakBytes: number, value: AllocateUnitValue, wants: readonly string[], what: string): string => {
                const forged = judgePlant({ ...plant, peakBytes }, value);
                const line = forged.unread === null ? null : skipLine(forged.unread);
                if (line === null || !line.startsWith(`  SKIP  ${name}: `) || !wants.every((w) => line.includes(w))) {
                  probes.push(`${what} is not the SKIP naming ${wants.map((w) => JSON.stringify(w)).join(', ')}: ${line ?? `read as ${forged.faults.length === 0 ? 'named' : forged.faults.join('; ')}`}`);
                  return '';
                }
                return line;
              };
              const plainValue: AllocateUnitValue = { megabytes: values[0].megabytes, touched: values[0].touched };
              const oneUnder = forgedSkip(heldBytes - 1, plainValue, [`held ${mb(heldBytes)}`, `as ${mb(heldBytes - 1)}`, `on ${process.platform}`], 'a peak one byte under what the plant held');
              const compressedLike: AllocateUnitValue = { ...plainValue, unresident: { rssBytes: beside.peakBytes, footprintBytes: heldBytes + beside.peakBytes, peakBytes: heldBytes + beside.peakBytes, why: '' } };
              forgedSkip(beside.peakBytes, compressedLike, [`held ${mb(heldBytes)}`, `as ${mb(beside.peakBytes)}`, `phys_footprint, which counts compressed and swapped pages, ${mb(heldBytes + beside.peakBytes)}`], 'a peak at the unit beside it with a footprint at what was held');
              const atHeld = judgePlant({ ...plant, peakBytes: heldBytes }, plainValue);
              if (atHeld.unread !== null || atHeld.faults.length > 0) probes.push(`a peak at what the plant held, ${mb(heldBytes)}, is not named: ${atHeld.unread ?? atHeld.faults.join('; ')}`);
              const footprintTable: ReadonlyArray<readonly [string, number | null, number | null]> = [
                ['    phys_footprint: 1410 MB\n    phys_footprint_peak: 1410 MB\n', 1410 * 1024 * 1024, 1410 * 1024 * 1024],
                ['    phys_footprint: 1328 KB\n    phys_footprint_peak: 1.5 GB\n', 1328 * 1024, Math.round(1.5 * 1024 * 1024 * 1024)],
                ['    phys_footprint_peak: 1410 MB\n', null, 1410 * 1024 * 1024],
                ['nothing it reads\n', null, null],
              ];
              for (const [text, footprintBytes, peakBytes] of footprintTable) {
                const got = footprintOf(text);
                if (got.footprintBytes !== footprintBytes || got.peakBytes !== peakBytes) probes.push(`footprintOf(${JSON.stringify(text)}) reads ${JSON.stringify(got)} where it is ${JSON.stringify({ footprintBytes, peakBytes })}`);
              }
              if (noBase.verdict !== 'no base' || noBase.faults.length > 0) probes.push(`an entry with no children's figures reads ${noBase.verdict}, where it is no verdict at all`);
              if (noChildren.verdict !== 'no children' || noChildren.faults.length > 0) probes.push(`a run that measured no child reads ${noChildren.verdict}, where it is no verdict at all`);
              // The line states the figure and the unit, and reads back as what was measured; one that drops them is named.
              const plantedRss = plantedRun.get(heaviest) ?? { after: 0, delta: 0 };
              const line = durationLine('ty40-planted', 2, 0.1, plantedRss);
              const read = DURATION_LINE.exec(line);
              const readBack = read === null ? null : printedMemory(read);
              if (readBack?.children?.highWater !== megabytes(plant.peakBytes) || readBack.children.unit !== plantLabel) {
                probes.push(`the suite line ${JSON.stringify(line)} reads back as ${JSON.stringify(readBack?.children ?? null)}`);
              }
              const block: SuiteBlock = { key: 'ty40-planted', ran: true, controls: 2, quiet: 0, headers: 1, fails: 0, returned: 0, names: [] };
              const dropped = durationFaults([block], new Map([['ty40-planted', 0.1]]), new Map([['ty40-planted', 0.1]]), 1, new Map([['ty40-planted', plantedRss]]), new Map([['ty40-planted', { after: 0, delta: 0 }]]));
              if (!dropped.some((fault) => fault.includes('printed no children') && fault.includes(plantLabel))) {
                probes.push(`a line that dropped the children's figure was not named: ${dropped.join('; ') || 'no fault'}`);
              }
              const kept = parseMemoryBase(memoryBaseText({ spec: MEMORY_BASE_SPEC, rows: [{ platform: 'zeta', bunLine: '1.0', entry: { highWater: 9, suites: 1, bun: '1.0.0' } }] }, 'alpha', entry));
              const keptRow = (platform: string): MemoryBaseEntry | undefined => kept.rows.find((row) => row.platform === platform)?.entry;
              if (JSON.stringify(keptRow('alpha')?.children) !== JSON.stringify(children) || keptRow('zeta')?.children !== undefined || kept.spec !== MEMORY_BASE_SPEC) {
                probes.push(`writing the children's figures for one platform did not keep them, or touched another's: ${JSON.stringify(kept)}`);
              }
              const restWords =
                "each tracked suite's child one MB over its bound is named and one at it is not, " +
                "a suite with no figure is listed as held to nothing, an entry with no children's figures and a run with no child give no verdict, " +
                "the suite line carries the unit and its figure and one that drops them is named, and writing one platform's figures keeps every other platform's";
              const sizedWords =
                `sized from the base alone at the growth the rule names (the "${heaviest}" figure ${plantFigure} MB × ${CHILDREN_MARGIN} = ${ceiling} MB, ` +
                `+ ${TY40_PLANT_OVER_MB}, under its limit of ${TY40_PLANT_LIMIT_MB} MB)`;
              plantWords =
                real.unread !== null
                  ? `${real.unread}; the plant was ${sizedWords}, and the rest of this control ran: ${restWords}`
                  : `the plant held — ${sizedWords}, the unit holding ${plantMegabytes} MB ` +
                    `beside one holding nothing (${megabytes(beside.peakBytes)} MB) peaks at ${megabytes(plant.peakBytes)} MB through the driver at --jobs ${jobs} and is named over the bound ` +
                    `of ${ceiling} MB — ${real.named} — while ${restWords}; a peak at what the plant held is named and one a byte under it is not a verdict (issue #1185) — ` +
                    `forged, it reads ${JSON.stringify(oneUnder.trim())}`;
            }
          } catch (err) {
            probes.push(`the plant's units did not complete, so the plant is at fault rather than the run: ${(err as Error).message.slice(0, 400)}`);
          } finally {
            UNIT_PEAKS_TAKEN.length = taken;
          }
        }
      }
      const scaleProbes = [
        [294748160, 294404096, 1],
        [287840, 294404096, 1024],
        [21725184, 21741568, 1],
        [1, 1e9, null],
        [0, 1e8, null],
      ] as const;
      for (const [raw, rss, want] of scaleProbes) {
        if (maxRssScale(raw, rss) !== want) probes.push(`maxRssScale(${raw}, ${rss}) reads ${String(maxRssScale(raw, rss))} where it is ${String(want)}`);
      }
      // Issue #1482: on a Bun with no `process.resourceUsage` this process's own maxRSS cannot be read, and this
      // control is a SKIP naming that rather than a pass over the rest.
      const ownUnread = PROCESS_RESOURCE_USAGE === null ? `process.resourceUsage is absent on Bun ${Bun.version}, so this process's own maxRSS unit was not read` : null;
      if (PROCESS_RESOURCE_USAGE !== null) {
        const ownRaw = PROCESS_RESOURCE_USAGE().maxRSS;
        const ownScale = maxRssScale(ownRaw, process.memoryUsage().rss);
        if (ownScale === null) probes.push(`this process's maxRSS ${ownRaw} beside its rss ${process.memoryUsage().rss} bytes reads as neither bytes nor KiB`);
      }
      // The live half: every suite so far that measured a child, under its own figure.
      const sofar = childrenCeiling(live.printedRss, entry, memoryRuntimeName(process.platform, Bun.version));
      probes.push(...sofar.faults);
      const unheldSoFar = sofar.verdict === 'held' ? sofar.suites.filter((s) => s.bound === null) : [];
      const soFarWords = (suites: readonly SuiteChildrenHeld[]): string => suites.map((s) => `"${s.suite}" ${s.highWater} MB ("${s.unit}")`).join(', ');
      const sofarSkips = sofar.verdict === 'no base' || sofar.verdict === 'no children' || unheldSoFar.length > 0;
      if (probes.length === 0 && rowHole !== null) {
        // Issue #1490: no row for this runtime — the HOLE, before any other reason this control could not conclude.
        for (const line of memoryHoleLines(name, rowHole, `${ownUnread === null ? '' : `${ownUnread}; `}${plantWords || 'no plant was read'}`)) console.log(line);
      } else if (probes.length === 0 && ownUnread !== null) {
        console.log(`  SKIP  ${name}: ${ownUnread} — a HOLE in this run, not a pass; the rest of this control ran and found nothing: ${plantWords || 'no plant was read'}`);
      } else if (probes.length === 0 && !sofarSkips && plantUnread !== null) {
        console.log(
          skipLine(
            `${plantWords}; each suite so far that measured a child is under its own bound: ${childrenHeldText(sofar.suites, process.platform) || 'none'}, ` +
              `and the whole run's are held the same way after the tables; Bun.spawn's maxRSS reads in ${unitWord} on ${process.platform}`,
          ),
        );
      } else if (probes.length === 0 && sofarSkips) {
        console.log(
          `  SKIP  ${name}: ` +
            (sofar.verdict === 'no base'
              ? `${MEMORY_BASE_PATH} holds no children's figures for ${process.platform}` +
                (unreadV1 ? ` that this selftest reads — its entry carries a ${MEMORY_BASE_SPEC_V1} figure, one per platform, where ${MEMORY_BASE_SPEC} holds one per suite (issue #1166)` : '') +
                `, so this run's children${sofar.suites.length === 0 ? '' : ` (so far ${soFarWords(sofar.suites)})`} are held to nothing — ` +
                'write them with `bun selftest.ts --memory-base` on a green one-process full run at --jobs 2 or more, or `bun selftest.ts --merge <file>… --memory-base-children [<file>]` over a green run\'s shard documents'
              : sofar.verdict === 'no children'
                ? `no suite before this one measured a child's peak (--jobs ${JOBS}${JOBS === 1 ? ': the sequential path reads none' : ''}), so the ${process.platform} children's bounds (${boundsWords}) are held over nothing`
                : `${soFarWords(unheldSoFar)} measured a child and the ${process.platform} base holds no figure for ${unheldSoFar.length === 1 ? 'that suite' : 'those suites'}, so ${unheldSoFar.length === 1 ? 'it is' : 'they are'} held to nothing ` +
                  `(held: ${childrenHeldText(sofar.suites.filter((s) => s.bound !== null), process.platform) || 'none'}) — a writer adds a suite's figure when the base holds none: ` +
                  "commit the linux one from the merge's selftest-memory-base artifact, or write darwin's with `bun selftest.ts --memory-base`") +
            `; ${plantWords}; Bun.spawn's maxRSS reads in ${unitWord} on ${process.platform}`,
        );
      } else {
        const held = probes.length === 0;
        say(
          name,
          held,
          probeDetail(
            held,
            probes,
            `the ${process.platform} base's children's figures at --jobs ${children?.jobs ?? '?'} × ${CHILDREN_MARGIN} are the bounds ${boundsWords || '?'}; ` +
              `each suite so far that measured a child is under its own: ${childrenHeldText(sofar.suites, process.platform) || 'none'}, ` +
              `and the whole run's are held the same way after the tables; ${plantWords}; Bun.spawn's maxRSS reads in ${unitWord} on ${process.platform}`,
          ),
          "issue #1143: the ceiling read one process while the heaviest work ran in --unit children it could not see (core's workers near 1 GB each), " +
            "so a unit that doubled its memory passed every control and a CI shard would die of the runner's limit with no line naming the unit; " +
            "issue #1166: one figure per platform, ratcheted to the noise's top, let a packer child grow 167 % before anything named it",
        );
      }
    }

    // --- TY42: a known child reads its known size through the driver, and a driver reporting a wrong scale is named (#1143) --
    //
    // The control that was missing when PR #1145 merged: nothing held a child
    // whose size is KNOWN, so a figure 1,024x the truth printed on Linux and
    // the only control that could have judged it was a SKIP there. A `bun -e`
    // child that allocates and touches 256 MiB runs through the real path —
    // `inParallel`, the driver, its calibration child, the normalisation — and
    // its peak has to read inside [256 MiB, 1 GiB) on every platform: never
    // below what it touched, and under four times it, which no `bun -e` load
    // reaches (darwin, measured: 294,535,168 bytes). The plants are drivers
    // that report the unit's figure ×1,024 and ÷1,024 — the two ways a scale
    // read through the wrong API goes wrong — each read by name with the
    // figure, and a calibration that reads neither unit leaves the peak
    // unread rather than guessed. No base is read, so it runs everywhere.
    {
      const probes: string[] = [];
      const mib = 1024 * 1024;
      const low = 256 * mib;
      const high = 1024 * mib;
      const known = 'TY42 child holding 256 MiB';
      const idle = 'TY42 child holding nothing';
      const hold = (n: number): string =>
        `const b = Buffer.alloc(${n} * 1024 * 1024); let t = 0; for (let i = 0; i < b.length; i += 4096) { b[i] = 1; t += b[i]; } if (t !== Math.ceil(b.length / 4096)) process.exit(3);`;
      const units: ParallelUnit[] = [
        { argv: [process.execPath, '-e', hold(256)], cwd: import.meta.dir, label: known },
        { argv: [process.execPath, '-e', hold(0)], cwd: import.meta.dir, label: idle },
      ];
      const figure = (bytes: number): string => `${bytes} bytes (${(bytes / mib).toFixed(1)} MiB)`;
      // What the known child read, or `null` when it read inside the window.
      const knownFault = (results: readonly UnitResult[], driver: string): string | null => {
        const r = results[0];
        if (r === undefined) return `${driver}: no result for "${known}"`;
        if (r.status !== 0) return `${driver}: "${known}" exited ${String(r.status)}: ${r.stderr.trim().slice(0, 200)}`;
        if (r.peakBytes === null) return `${driver}: "${known}" read no peak (scale ${String(r.scale)})`;
        if (r.peakBytes < low || r.peakBytes >= high) return `${driver}: "${known}" read ${figure(r.peakBytes)} at scale ${String(r.scale)}, outside [256 MiB, 1 GiB)`;
        return null;
      };
      const planted = (from: string, to: string): string => {
        const source = UNIT_DRIVER.split(from).join(to);
        if (source === UNIT_DRIVER) probes.push(`the plant replacing ${JSON.stringify(from)} changed nothing in the driver, so it plants nothing`);
        return source;
      };
      const unitRead = 'maxRss: usage === undefined ? null : Number(usage.maxRSS)';
      const calibrationRead = 'maxRss: child.exitCode === 0 && usage !== undefined ? Number(usage.maxRSS) : null';
      const taken = UNIT_PEAKS_TAKEN.length;
      let realWords = '';
      const plantWords: string[] = [];
      try {
        const real = inParallel(units, Math.max(2, JOBS));
        const realFault = knownFault(real, 'the driver');
        if (realFault !== null) probes.push(realFault);
        const r = real[0];
        const c = r?.calibration ?? null;
        if (c === null) probes.push('the driver handed back no calibration');
        if (real[1]?.status !== 0) probes.push(`"${idle}" exited ${String(real[1]?.status)}`);
        realWords =
          `"${known}" read ${r?.peakBytes === null || r?.peakBytes === undefined ? 'nothing' : figure(r.peakBytes)} at scale ${String(r?.scale)} through the driver, ` +
          `its calibration child holding ${c?.bytes ?? '?'} bytes reported maxRSS ${String(c?.maxRss ?? '?')} in ${c === null ? '?' : c.ms.toFixed(1)} ms`;
        for (const [name, to] of [
          ['×1,024', `${unitRead} * 1024`],
          ['÷1,024', `${unitRead} / 1024`],
        ] as const) {
          const fault = knownFault(inParallel(units, 2, planted(unitRead, to)), `the driver reporting ${name}`);
          if (fault === null || !fault.includes(`"${known}"`) || !fault.includes(' bytes (')) {
            probes.push(`the driver reporting the unit's figure ${name} was not read by name and figure: ${fault ?? 'it read inside the window'}`);
          } else {
            plantWords.push(fault);
          }
        }
        const unread = inParallel(units, 2, planted(calibrationRead, `${calibrationRead.replace(' : null', ' * 64 : null')}`));
        const unreadFault = knownFault(unread, 'the driver whose calibration reads 64x');
        if (unread.some((u) => u.peakBytes !== null || u.scale !== null) || unreadFault === null || !unreadFault.includes('read no peak')) {
          probes.push(`a calibration reading neither unit was not left unread: ${unread.map((u) => `peak ${String(u.peakBytes)} scale ${String(u.scale)}`).join(', ')}`);
        } else {
          plantWords.push(unreadFault);
        }
      } catch (err) {
        probes.push(`the known child's batch did not complete: ${(err as Error).message.slice(0, 400)}`);
      } finally {
        UNIT_PEAKS_TAKEN.length = taken;
      }
      const table: ReadonlyArray<readonly [UnitCalibration | undefined, 1 | 1024 | null]> = [
        [{ bytes: CALIBRATION_BYTES, maxRss: 93175808, exit: 0, ms: 0 }, 1],
        [{ bytes: CALIBRATION_BYTES, maxRss: 90992, exit: 0, ms: 0 }, 1024],
        [{ bytes: CALIBRATION_BYTES, maxRss: CALIBRATION_BYTES / 2, exit: 0, ms: 0 }, null],
        [{ bytes: CALIBRATION_BYTES, maxRss: CALIBRATION_BYTES * 64, exit: 0, ms: 0 }, null],
        [{ bytes: CALIBRATION_BYTES, maxRss: 1, exit: 0, ms: 0 }, null],
        [{ bytes: CALIBRATION_BYTES, maxRss: null, exit: 3, ms: 0 }, null],
        [undefined, null],
      ];
      for (const [calibration, want] of table) {
        const got = spawnMaxRssScale(calibration).scale;
        if (got !== want) probes.push(`spawnMaxRssScale(${JSON.stringify(calibration ?? null)}) reads ${String(got)} where it is ${String(want)}`);
      }
      const held = probes.length === 0;
      say(
        'TY42_A_KNOWN_256_MIB_CHILD_READS_INSIDE_256_MIB_TO_1_GIB_AND_A_DRIVER_REPORTING_A_WRONG_SCALE_IS_NAMED_BY_ITS_FIGURE',
        held,
        probeDetail(held, probes, `${realWords}; planted — ${plantWords.join('; ')}; the calibration's windows read bytes, KiB and the five readings that are neither`),
        "issue #1143: PR #1145 read a child's maxRSS scale off the driver's own Node reading (KiB on Linux) and applied it to Bun.spawn's (bytes there), " +
          'so CI printed core children high-water 736924 MB, and the one control that could judge it was a SKIP — this one needs no base and runs everywhere',
      );
    }
  }

  // --- TY27–TY31: the run as n shards whose merge is the verdict (#1116) ----
  //
  // Driven through real tallies with `console.log` routed into them, the way
  // `main` routes it, over a miniature of six suites: five that each leave one
  // entry in a run state and print one case, and `omega`, which reads the whole
  // run — the state every suite before it left — and so is the merge's. Each
  // shard's document is the one `shardDocument` writes, and the merge replays
  // them through the same `RunTally.of` the live merge does.
  {
    const KEYS = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'omega'];
    const SOURCE = 'miniature-source';
    const miniature = (opts: { shard?: ShardSpec; given?: GivenDocument[]; failing?: string; plan?: ReadonlyMap<string, number> }): { tally: RunTally; lines: string[]; called: string[]; refusal: string | null } => {
      const tally = new RunTally(null);
      tally.timed = true;
      if (opts.plan !== undefined) tally.plan = opts.plan;
      const left: string[] = [];
      tally.states = [
        {
          name: 'left',
          mark: () => left.length,
          since: (mark) => left.slice(mark as number),
          apply: (share) => void left.push(...(share as string[])),
        },
      ];
      if (opts.shard !== undefined) tally.shard = opts.shard;
      if (opts.given !== undefined) {
        tally.replay = new MergeReplay(opts.given);
        for (const doc of tally.replay.docs) tally.absorbOutside(doc.outside);
      }
      const lines: string[] = [];
      const called: string[] = [];
      let refusal: string | null = null;
      const real = console.log;
      console.log = (...args: unknown[]): void => {
        const line = args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' ');
        lines.push(line);
        tally.observe(line);
      };
      try {
        for (const key of KEYS) {
          tally.of(
            key,
            () => {
              called.push(key);
              console.log(`\n── ${key} ──`);
              if (key === 'omega') {
                return reportCase('PROBE_omega', left.join() === KEYS.slice(0, 5).join(), `the run left [${left.join(', ')}]`, 'an origin line');
              }
              left.push(key);
              return reportCase(`PROBE_${key}`, key !== opts.failing, `a detail line for ${key}`, 'an origin line');
            },
            { whole: key === 'omega' },
          );
        }
      } catch (err) {
        if (!(err instanceof MergeRefusal)) throw err;
        refusal = err.message;
      } finally {
        console.log = real;
      }
      return { tally, lines, called, refusal };
    };
    /** What a run ends on, with every figure off a clock or the allocator masked: the floor, the counts, the verdict. */
    const end = (t: RunTally): string[] => {
      const wall = performance.now() / 1000;
      const verdict = shardVerdict(t);
      return [
        ...tallyFaults(t.everyBlock, t.gutter, t.total, t.parts).map((f) => `floor: ${f}`),
        ...originDurationFaults(t, wall).map((f) => `floor: ${f}`),
        ...(t.replay === null ? [] : replayFaults(t.replay).map((f) => `floor: ${f}`)),
        `blocks: ${JSON.stringify(t.blocks)}`,
        `counts: ${t.blocks.map((block) => `${block.key}=${t.countOf(block.key)}`).join(' ')}`,
        `gutter: ${JSON.stringify([...t.gutter].sort())} over ${t.total} case line(s)`,
        `timed: ${[...t.seconds.keys()].join(' ')}; printed: ${[...t.printedSeconds.keys()].join(' ')}`,
        `verdict: ${verdict === null ? (t.failures > 0 ? 1 : 0) : verdict.code}`,
      ];
    };
    const document = (run: { tally: RunTally }, spec: ShardSpec, file = `shard-${spec.i}.json`, source = SOURCE): GivenDocument => {
      const verdict = shardVerdict(run.tally);
      const doc = shardDocument(run.tally, spec, source, performance.now() / 1000, 0, [], verdict?.code ?? 0);
      return { file, doc: JSON.parse(JSON.stringify(doc)) as ShardDocument };
    };
    const shardsOf = (n: number, failing?: string, plan?: ReadonlyMap<string, number>): GivenDocument[] =>
      Array.from({ length: n }, (_, k) => document(miniature({ shard: { i: k + 1, n }, failing, plan }), { i: k + 1, n }));
    const one = miniature({});
    const oneEnd = end(one.tally);
    const omegaLine = (lines: readonly string[]): string => lines.find((line) => line.includes('PROBE_omega')) ?? 'no omega line';

    // --- TY27: a shard runs exactly its own indices and exits 2 when green ----
    {
      const probes: string[] = [];
      const n = 3;
      for (let i = 1; i <= n; i++) {
        const run = miniature({ shard: { i, n } });
        const own = KEYS.filter((key, index) => key !== 'omega' && index % n === i - 1);
        if (run.called.join() !== own.join()) probes.push(`shard ${i}/${n} called [${run.called.join(', ')}] where its indices are [${own.join(', ')}]`);
        for (const key of KEYS.filter((k) => !own.includes(k))) {
          if (!run.lines.some((line) => line.startsWith(`  SKIP  ${key}: not run — --shard`))) probes.push(`shard ${i}/${n} printed no "SKIP  ${key}: not run — --shard" line`);
        }
        const floor = end(run.tally).filter((line) => line.startsWith('floor: '));
        if (floor.length > 0) probes.push(`shard ${i}/${n}'s floor faulted: ${floor.join('; ')}`);
        const verdict = shardVerdict(run.tally);
        if (verdict?.code !== 2 || !verdict.lines[verdict.lines.length - 1].includes(`SHARD ${i}/${n} — not a verdict`)) {
          probes.push(`shard ${i}/${n} would end with exit ${verdict?.code ?? 'none'} on ${verdict?.lines.join(' | ') ?? 'nothing'}`);
        }
        if (!run.tally.leftToMerge.includes('omega') || run.called.includes('omega')) probes.push(`shard ${i}/${n} did not leave omega, the whole-run reader, to the merge`);
      }
      const refused = ['0/3', '4/3', '1/0', '1.5/3', '+1/3', '1/3/2', ' 1/3', '', '3'];
      for (const value of refused) if (typeof parseShardSpec(value) !== 'string') probes.push(`--shard ${JSON.stringify(value)} was accepted`);
      const accepted = parseShardSpec('3/3');
      if (typeof accepted === 'string' || accepted.i !== 3 || accepted.n !== 3) probes.push(`--shard 3/3 was refused: ${String(accepted)}`);
      const held = probes.length === 0;
      say(
        'TY27_A_SHARD_RUNS_EXACTLY_ITS_OWN_REGISTRATION_INDICES_LEAVES_THE_WHOLE_RUN_READERS_TO_THE_MERGE_AND_EXITS_2_WHEN_GREEN',
        held,
        probeDetail(
          held,
          probes,
          `over [${KEYS.join(', ')}] each of 3 shards called exactly the suites whose index is i − 1 modulo 3, printed one SKIP for every other ` +
            `suite and for omega, which reads the whole run, kept a clean floor and ends with exit 2 on a line saying it is one shard; ` +
            `--shard refuses ${refused.map((v) => JSON.stringify(v)).join(', ')} by name and accepts "3/3"`,
        ),
        'issue #1116: a shard is a true statement about its suites and none about the tree, so it ends like --only; and a suite ' +
          "that reads every earlier suite's state would read a shard's share of it and print a verdict about part of the run",
      );
    }

    // --- TY28: the merge of 1 shard and of 3 is the one-process run ----------
    {
      const probes: string[] = [];
      for (const n of [1, 3]) {
        const given = shardsOf(n);
        const refusals = mergeRefusals(given, SOURCE);
        if (refusals.length > 0) {
          probes.push(`n = ${n}: the merge refused its own shards: ${refusals.join('; ')}`);
          continue;
        }
        const merged = miniature({ given });
        if (merged.refusal !== null) probes.push(`n = ${n}: the replay refused: ${merged.refusal}`);
        const mergedEnd = end(merged.tally);
        oneEnd.forEach((line, k) => {
          if (mergedEnd[k] !== line) probes.push(`n = ${n}: line ${k + 1} of the end reads ${JSON.stringify(mergedEnd[k] ?? null)} where the one-process run's reads ${JSON.stringify(line)}`);
        });
        if (mergedEnd.length !== oneEnd.length) probes.push(`n = ${n}: the end is ${mergedEnd.length} line(s) and the one-process run's ${oneEnd.length}`);
        if (merged.called.join() !== 'omega') probes.push(`n = ${n}: the merge called [${merged.called.join(', ')}] where it calls only omega`);
        if (omegaLine(merged.lines) !== omegaLine(one.lines)) probes.push(`n = ${n}: omega read ${omegaLine(merged.lines)} where one process reads ${omegaLine(one.lines)}`);
      }
      const held = probes.length === 0;
      say(
        'TY28_THE_MERGE_OF_ONE_SHARD_AND_OF_THREE_ENDS_LINE_FOR_LINE_AS_THE_ONE_PROCESS_RUN',
        held,
        probeDetail(
          held,
          probes,
          `the merges of n = 1 and n = 3 documents end on the ${oneEnd.length} line(s) the one-process run ends on — the floor, every block, ` +
            "every count, the gutter, which suites were timed and printed, and the verdict — with the clock's figures the only " +
            `difference, and omega, run by the merge after every shard's share of the run state, reads ${omegaLine(one.lines).trim()}`,
        ),
        'issue #1116: the merge is the verdict only if it is the one-process run read off n processes, so the floor and the summary ' +
          'are that run\'s own code over the replayed numbers rather than a second summary kept in step with it',
      );
    }

    // --- TY29: a merge missing a shard, or given one twice, is refused -------
    {
      const three = shardsOf(3);
      const otherList = (): GivenDocument[] => {
        const forged = shardsOf(3);
        forged[1] = { ...forged[1], doc: { ...forged[1].doc, registered: forged[1].doc.registered.map((key) => (key === 'gamma' ? 'gamma2' : key)) } };
        return forged;
      };
      const cases: Array<[string, GivenDocument[], string]> = [
        ['shard 2 of 3 missing', [three[0], three[2]], 'shard 2/3 is missing'],
        ['shard 1 given twice', [three[0], { ...three[0], file: 'copy.json' }, three[1], three[2]], 'shard 1/3 was given 2 times'],
        ['a shard of another count', [three[0], three[1], shardsOf(4)[2]], 'different counts'],
        ['another registration list', otherList(), 'first differ at registration index 2'],
        ['another selftest.ts', [three[0], { ...three[1], doc: { ...three[1].doc, source: 'another-source' } }, three[2]], 'sha256'],
      ];
      const probes: string[] = [];
      const read: string[] = [];
      for (const [what, given, words] of cases) {
        const refusals = mergeRefusals(given, SOURCE);
        if (!refusals.some((r) => r.includes(words))) probes.push(`${what}: refused as [${refusals.join('; ') || 'nothing'}], not by "${words}"`);
        else read.push(`${what} -> ${refusals.find((r) => r.includes(words))}`);
      }
      if (mergeRefusals(three, SOURCE).length > 0) probes.push(`the three shards themselves were refused: ${mergeRefusals(three, SOURCE).join('; ')}`);
      const held = probes.length === 0;
      say(
        'TY29_A_MERGE_MISSING_A_SHARD_GIVEN_ONE_TWICE_OR_MIXING_RUNS_IS_REFUSED_BY_NAME',
        held,
        probeDetail(held, probes, `${read.join('; ')}; the three shards of one run are accepted`),
        "issue #1116: a merge is the verdict only over one run's shards each once — a missing shard is suites measured by nothing, a " +
          'duplicate counts its suites twice, and shards of two runs or two trees are two verdicts added together',
      );
    }

    // --- TY30: a merge of a red shard is red ---------------------------------
    {
      const given = shardsOf(3, 'beta');
      const merged = miniature({ given });
      const mergedEnd = end(merged.tally);
      const red = given[1].doc;
      const probes = [
        ...(red.exit === 1 ? [] : [`the shard that ran beta wrote exit ${red.exit}, not 1`]),
        ...(red.run.some((r) => r.failLines.some((line) => line.startsWith('  FAIL  PROBE_beta'))) ? [] : ["the shard's document does not carry beta's FAIL line"]),
        ...(mergeRefusals(given, SOURCE).length === 0 ? [] : [`a red shard was refused rather than merged: ${mergeRefusals(given, SOURCE).join('; ')}`]),
        ...(merged.tally.failures === 1 ? [] : [`the merge counts ${merged.tally.failures} failure(s), not 1`]),
        ...(mergedEnd.includes('verdict: 1') ? [] : [`the merge ends on ${mergedEnd[mergedEnd.length - 1]}, not a red verdict`]),
        ...(mergedEnd.some((line) => line.startsWith('floor: ')) ? [`the merge's floor faulted on a red shard: ${mergedEnd.filter((l) => l.startsWith('floor: ')).join('; ')}`] : []),
      ];
      // The exit a shard wrote is held to its own record: a document claiming green over a failure is named.
      const forged = shardsOf(3, 'beta');
      forged[1] = { ...forged[1], doc: { ...forged[1].doc, exit: 2 } };
      const forgedFaults = replayFaults(new MergeReplay(forged));
      if (!forgedFaults.some((f) => f.includes('shard 2/3 exited 2') && f.includes('says 1'))) probes.push(`a red shard whose document says exit 2 is not named: ${forgedFaults.join('; ') || 'nothing'}`);
      const held = probes.length === 0;
      say(
        'TY30_A_MERGE_OF_A_RED_SHARD_IS_RED_AND_NAMES_ITS_FAIL_LINE',
        held,
        probeDetail(
          held,
          probes,
          `with PROBE_beta failing in shard 2/3 the shard wrote exit 1 and beta's FAIL line, the merge counts 1 failure and ends red with a ` +
            `clean floor, and the same document forged to exit 2 is named: ${forgedFaults[0] ?? 'nothing'}`,
        ),
        'issue #1116: a red found in one shard is a red in the whole, and the merge is where CI reads it, so it has to reach the merge ' +
          'by name rather than as a shard job somebody has to open',
      );
    }

    // --- TY31: a merge with a suite unrun is refused, and the plant is read ---
    {
      const unrun = (): GivenDocument[] => {
        const forged = shardsOf(3);
        const owner = forged[1].doc;
        // The plant: shard 2 writes beta as another shard's rather than running it — what a shard that skipped in silence writes.
        forged[1] = { ...forged[1], doc: { ...owner, run: owner.run.filter((r) => r.block.key !== 'beta'), others: [...owner.others, 'beta'] } };
        return forged;
      };
      const leftToMerge = (): GivenDocument[] =>
        shardsOf(3).map((g) => ({
          ...g,
          doc: { ...g.doc, run: g.doc.run.filter((r) => r.block.key !== 'beta'), others: g.doc.others.filter((key) => key !== 'beta'), merge: [...g.doc.merge, 'beta'] },
        }));
      const plantRefusals = mergeRefusals(unrun(), SOURCE);
      // Past the documents' check — the plant a merge with that clause taken out would let through — the replay itself refuses.
      const replayed = miniature({ given: unrun() });
      const mergedPlant = mergeRefusals(leftToMerge(), SOURCE);
      const claimed = miniature({ given: leftToMerge() });
      const probes = [
        ...(plantRefusals.some((r) => r.includes('"beta" (registration index 1) was run by no shard')) ? [] : [`a shard that left beta unrun was refused as [${plantRefusals.join('; ') || 'nothing'}]`]),
        ...(replayed.refusal?.includes('"beta"') === true ? [] : [`replayed past that check, beta's absence was not refused: ${replayed.refusal ?? 'the replay ran to its end'}`]),
        ...(mergedPlant.length === 0 ? [] : [`documents agreeing that the merge runs beta were refused before the replay: ${mergedPlant.join('; ')}`]),
        ...(claimed.refusal?.includes('"beta" was left to the merge by the shards') === true ? [] : [`documents leaving beta to a merge that registers it as a shard's were not refused: ${claimed.refusal ?? 'the replay ran to its end'}`]),
      ];
      const held = probes.length === 0;
      say(
        'TY31_A_MERGE_WITH_A_SUITE_NO_SHARD_RAN_IS_REFUSED_BY_NAME_AND_THE_PLANT_IS_READ_PAST_THE_DOCUMENT_CHECK',
        held,
        probeDetail(
          held,
          probes,
          `a shard that writes beta as another shard's is refused — ${plantRefusals[0] ?? 'nothing'} — and replayed past that check the ` +
            `replay refuses it too — ${replayed.refusal ?? 'nothing'} — while documents that all leave beta to the merge pass the document ` +
            `check and are refused by the merge that registers beta as a shard's — ${claimed.refusal ?? 'nothing'}`,
        ),
        "issue #1116: nothing in the one-process floor counts the registration list, because one process has a block for every suite " +
          'by construction; a merge does not, so a suite no shard ran would leave the summary short with every figure still derived',
      );
    }

    // --- TY41: the merge writes each suite's children's figure off the documents it read, and a red merge writes nothing (#1144, #1166) --
    //
    // `--memory-base-children` writes what `mergedChildrenBase` hands back, after
    // `main`'s every exit. The miniature's shards carry forged children's peaks
    // in their records — the field a live shard's `rss` carries — and the run's
    // figures have to be each suite's largest over the documents; the written
    // ones every tracked figure kept and the other suites' added (issue #1166;
    // `TY43` holds the writer's every case), at the `--jobs` they state, with
    // the entry's parent half and every other platform as the base held them.
    // The plant is a red shard: the same documents with `beta` failing, and the
    // same forged to claim exit 2 over the failure (`TY30`'s forgery).
    {
      const PLATFORM = 'zeta';
      const PEAKS: Record<string, SuiteChildren> = {
        alpha: { highWater: 300, unit: 'unit a' },
        beta: { highWater: 700, unit: 'unit b' },
        gamma: { highWater: 500, unit: 'unit c' },
        delta: { highWater: 650, unit: 'unit d' },
      };
      const forge = (given: GivenDocument[], peaks: Record<string, SuiteChildren>, jobsOf: (i: number) => number = () => 2, platform = PLATFORM): GivenDocument[] =>
        given.map((g) => ({
          ...g,
          doc: {
            ...g.doc,
            platform,
            jobs: jobsOf(g.doc.shard.i),
            run: g.doc.run.map((r) => (peaks[r.block.key] === undefined ? r : { ...r, rss: { ...r.rss, children: peaks[r.block.key] } })),
          },
        }));
      // Issue #1490: the row is this Bun's line's, as the shards' documents state it; `other` is another platform's.
      const entry: MemoryBaseEntry = { highWater: 2000, suites: 6, bun: Bun.version, children: { jobs: 2, suites: { beta: 100 } } };
      const other: MemoryBaseEntry = { highWater: 9, suites: 1, bun: '1.0.0' };
      const rowOf = (platform: string, e: MemoryBaseEntry): MemoryBaseRow => ({ platform, bunLine: bunLineOf(e.bun) ?? e.bun, entry: e });
      const base: MemoryBase = { spec: MEMORY_BASE_SPEC, rows: [rowOf(PLATFORM, entry), rowOf('eta', other)] };
      const otherLine: MemoryBaseEntry = { ...entry, bun: '0.9.0' };
      const write = (given: GivenDocument[], over: MemoryBase | null = base, platform = PLATFORM): ChildrenBaseWrite | string => {
        const merged = miniature({ given });
        if (merged.tally.replay === null) return 'the miniature replayed nothing';
        return mergedChildrenBase(merged.tally, merged.tally.replay, over, platform, 2);
      };
      const probes: string[] = [];
      // The positive control: the write is each suite's max over the documents, read off them here independently.
      const given = forge(shardsOf(3), PEAKS);
      const docFigures: Record<string, number> = {};
      for (const g of given) {
        for (const r of g.doc.run) {
          if (r.rss.children !== undefined) docFigures[r.block.key] = Math.max(docFigures[r.block.key] ?? 0, r.rss.children.highWater);
        }
      }
      const docMax = Math.max(...Object.values(docFigures));
      const tracked = entry.children?.suites ?? {};
      const green = write(given);
      let greenWords = 'nothing';
      if (typeof green === 'string') probes.push(`a green merge of three shards was refused: ${green}`);
      else {
        const parsed = parseMemoryBase(green.text);
        const got = memoryRowOf(parsed, PLATFORM, Bun.version);
        // Issue #1166: the run's figures are each suite's largest over the documents; the written ones every tracked figure kept and the rest added.
        const want = JSON.stringify({ jobs: 2, suites: sortedFigures({ ...docFigures, ...tracked }) });
        if (JSON.stringify(sortedFigures(green.run)) !== JSON.stringify(sortedFigures(docFigures))) {
          probes.push(`the merge read this run's children's figures as ${JSON.stringify(green.run)} where each suite's largest over the documents is ${JSON.stringify(docFigures)}`);
        }
        if (JSON.stringify(got?.children ?? null) !== want) {
          probes.push(`the merge wrote children ${JSON.stringify(got?.children ?? null)} where the tracked ${JSON.stringify(tracked)} kept over the documents' ${JSON.stringify(docFigures)} is ${want}`);
        }
        if (got?.highWater !== entry.highWater || got.suites !== entry.suites || got.bun !== entry.bun) {
          probes.push(`the merge moved the parent's half: ${JSON.stringify(got)} where the base held ${JSON.stringify(entry)}`);
        }
        const eta = memoryRowOf(parsed, 'eta', other.bun);
        if (JSON.stringify(eta) !== JSON.stringify(other) || parsed.rows.length !== 2) probes.push(`the merge moved another platform's row: ${JSON.stringify(parsed.rows)}`);
        if (!green.from.includes('"unit b"') || !green.from.includes('shard 2/3')) probes.push(`the write names its child as ${green.from}, not "unit b" in shard 2/3`);
        greenWords = `children ${childrenFiguresText(got?.children?.suites ?? {})} at --jobs ${got?.children?.jobs} (${green.said}), the run's largest child ${green.from}, the parent's ${got?.highWater} MB kept`;
      }
      // A shard that measured no child may have run at another --jobs: only the processes whose children entered the figure must agree.
      const quiet = write(forge(shardsOf(3), { alpha: PEAKS.alpha, beta: PEAKS.beta }, (i) => (i === 3 ? 4 : 2)));
      if (typeof quiet === 'string') probes.push(`a shard that measured no child, at another --jobs, refused the write: ${quiet}`);
      // The plant and every refusal: each must write nothing, by name.
      const forgedExit = forge(shardsOf(3, 'beta'), PEAKS);
      forgedExit[1] = { ...forgedExit[1], doc: { ...forgedExit[1].doc, exit: 2 } };
      const refusals: Array<[string, ChildrenBaseWrite | string, string]> = [
        ['a red shard (beta failing in shard 2/3)', write(forge(shardsOf(3, 'beta'), PEAKS)), 'the merged run is red — 1 failure(s)'],
        ['the red shard forged to exit 2', write(forgedExit), 'shard 2/3 exited 2'],
        ['shards at two --jobs', write(forge(shardsOf(3), PEAKS, (i) => (i === 3 ? 4 : 2))), 'shard 3/3 at 4'],
        ['a platform with no row', write(given, { spec: MEMORY_BASE_SPEC, rows: [rowOf('eta', other)] }), `holds no ${memoryRuntimeName(PLATFORM, Bun.version)} row`],
        ['a row of another Bun line only (issue #1490)', write(given, { spec: MEMORY_BASE_SPEC, rows: [rowOf(PLATFORM, otherLine), rowOf('eta', other)] }), `holds no ${memoryRuntimeName(PLATFORM, Bun.version)} row`],
        ['shards of another platform', write(given, base, 'eta'), `shard 1/3 ran on ${memoryRuntimeName(PLATFORM, Bun.version)}`],
        [
          'shards of another Bun line (issue #1490)',
          write(given.map((g, i) => (i === 0 ? { ...g, doc: { ...g.doc, bun: '0.9.0' } } : g))),
          `shard 1/3 ran on ${memoryRuntimeName(PLATFORM, '0.9.0')}`,
        ],
        ['no child measured', write(forge(shardsOf(3), {})), "measured a child's peak"],
      ];
      const read: string[] = [];
      for (const [what, got, words] of refusals) {
        if (typeof got !== 'string') probes.push(`${what}: the merge wrote children ${JSON.stringify(got.entry.children)} rather than nothing`);
        else if (!got.includes(words) || !got.includes('so nothing is written')) probes.push(`${what}: refused as ${JSON.stringify(got)}, not by "${words}"`);
        else read.push(`${what} -> ${got}`);
      }
      // The doors, before any suite: the flag without --merge, given twice, and --memory-base under --merge pointing at it.
      const NO_SUITE = 'ty41-no-such-suite';
      const doors: string[] = [];
      for (const [how, args, words] of [
        ['no --merge', ['--only', NO_SUITE, '--memory-base-children', 'x.json'], 'selftest: --memory-base-children writes the children\'s half of the memory base off a merged run\'s shard documents; it needs --merge'],
        ['given twice', ['--merge', 'ty41-absent.json', '--memory-base-children', 'a.json', '--memory-base-children', 'b.json'], 'selftest: --memory-base-children was given twice'],
        ['--memory-base under --merge', ['--merge', 'ty41-absent.json', '--memory-base'], "selftest: --merge reads the shards' documents and cannot be given with --memory-base — a merge writes only the children's half of the memory base, with --memory-base-children"],
      ] as const) {
        const run = spawnSync(process.execPath, ['selftest.ts', ...args], { cwd: import.meta.dir, encoding: 'utf8', env: { ...process.env, RIGC_JOBS: '', RIGC_SHARD: '', RIGC_TALLY_OUT: '' } });
        const said = run.stderr.trim().split('\n')[0] ?? '';
        if (run.status !== 2 || !said.startsWith(words) || run.stdout.includes('──')) {
          probes.push(`${how}: exit ${String(run.status)} saying ${JSON.stringify(said.slice(0, 200))}${run.stdout.includes('──') ? ', after walking the registry' : ''}`);
        } else doors.push(`${how} -> exit 2`);
      }
      const held = probes.length === 0;
      say(
        'TY41_THE_MERGE_WRITES_EACH_SUITES_CHILDREN_FIGURE_AS_ITS_MAX_OVER_THE_DOCUMENTS_KEEPING_EVERY_TRACKED_ONE_AND_A_RED_MERGE_WRITES_NOTHING',
        held,
        probeDetail(
          held,
          probes,
          `over three shards carrying forged children's peaks the merge wrote ${greenWords}, the documents' figures being ${childrenFiguresText(docFigures)} (largest ${docMax} MB) and the tracked ${childrenFiguresText(tracked)}; ` +
            `a shard with no child at another --jobs does not refuse it; and each of these writes nothing: ${read.join('; ')}; at the door: ${doors.join(', ')}`,
        ),
        "issue #1144: CI runs the full selftest only as shards and a merge, and the merge refused --memory-base, so Linux's children's figure " +
          "had no writer and TY40 read SKIP on every CI run; a child's peak is its own process's, so the max over the shards is the run's",
      );
    }

    // --- TY43: a writer keeps every tracked children's figure, and moving one is a spelling of its own (#1151, #1166) --
    //
    // Both writers hand their figures to `writtenChildren`; the clauses below are
    // one reading of it, run over the real function and over two plants — the
    // ratchet of #1151 (it raises a tracked figure on a higher reading, which is
    // how noise moved the linux figure three times in a day) and the writer
    // before #1151 (it writes the run's figures, lower or not) — so every clause
    // has been seen to fire. The figures are forged: `core` 587 and `packer`
    // 389 MB at --jobs 4 are the linux figures as tracked, 650/380 and 506/300
    // readings above and below them, `run-tally` 23 MB a suite the base lacks.
    // Then the merge's own write over the miniature's documents, and the doors.
    {
      type Writer = (tracked: ChildrenFigures | undefined, run: Readonly<Record<string, number>>, jobs: number, reset: boolean) => ChildrenWrite | string;
      const TRACKED: ChildrenFigures = { jobs: 4, suites: { core: 587, packer: 389 } };
      const HIGHER = { core: 650, packer: 380 };
      const LOWER = { core: 506, packer: 300 };
      const clauses = (writer: Writer): string[] => {
        const out: string[] = [];
        const expect = (what: string, got: ChildrenWrite | string, children: ChildrenFigures | undefined, words: string): void => {
          if (typeof got === 'string') out.push(`${what}: refused as ${JSON.stringify(got)} rather than written`);
          else if (JSON.stringify(got.children) !== JSON.stringify(children) || !got.said.startsWith(words)) {
            out.push(`${what}: wrote ${JSON.stringify(got.children ?? null)} saying ${JSON.stringify(got.said)}, where ${JSON.stringify(children ?? null)} saying "${words}…" is the rule`);
          }
        };
        expect('a higher reading without --reset-children-base', writer(TRACKED, HIGHER, 4, false), TRACKED, 'kept core 587 MB (this run 650 MB), packer 389 MB (this run 380 MB) at --jobs 4');
        expect('a lower reading without --reset-children-base', writer(TRACKED, LOWER, 4, false), TRACKED, 'kept core 587 MB (this run 506 MB), packer 389 MB (this run 300 MB) at --jobs 4');
        expect('a suite the base holds no figure for', writer(TRACKED, { ...HIGHER, 'run-tally': 23 }, 4, false), { jobs: 4, suites: { core: 587, packer: 389, 'run-tally': 23 } }, 'kept core 587 MB (this run 650 MB), packer 389 MB (this run 380 MB) at --jobs 4; added run-tally 23 MB');
        expect('a tracked suite this run did not measure', writer(TRACKED, { core: 600 }, 4, false), TRACKED, 'kept core 587 MB (this run 600 MB), packer 389 MB (this run none)');
        expect('a lower reading with --reset-children-base', writer(TRACKED, LOWER, 4, true), { jobs: 4, suites: LOWER }, 'reset core 587 → 506 MB, packer 389 → 300 MB at --jobs 4 (--reset-children-base)');
        expect('a higher reading with --reset-children-base', writer(TRACKED, { ...HIGHER, 'run-tally': 23 }, 4, true), { jobs: 4, suites: { ...HIGHER, 'run-tally': 23 } }, 'reset core 587 → 650 MB, packer 389 → 380 MB, run-tally none → 23 MB');
        expect('no tracked figures', writer(undefined, LOWER, 4, false), { jobs: 4, suites: LOWER }, 'wrote core 506 MB, packer 300 MB at --jobs 4');
        expect('no child measured (--jobs 1)', writer(TRACKED, {}, 1, false), TRACKED, 'kept core 587 MB, packer 389 MB at --jobs 4');
        expect('no child measured with --reset-children-base', writer(TRACKED, {}, 1, true), undefined, 'dropped core 587 MB, packer 389 MB');
        expect('another --jobs with --reset-children-base', writer(TRACKED, { core: 870 }, 2, true), { jobs: 2, suites: { core: 870 } }, 'replaced core 587 MB, packer 389 MB at --jobs 4 → core 870 MB at --jobs 2');
        const elsewhere = writer(TRACKED, { core: 870 }, 2, false);
        if (typeof elsewhere !== 'string' || !elsewhere.includes('read at --jobs 4') || !elsewhere.includes('give --reset-children-base')) {
          out.push(`a figure read at another --jobs without --reset-children-base: ${typeof elsewhere === 'string' ? `refused as ${JSON.stringify(elsewhere)}` : `wrote ${JSON.stringify(elsewhere.children ?? null)}`}, not refused naming both --jobs and the spelling`);
        }
        return out;
      };
      const probes = clauses(writtenChildren).map((p) => `the writer: ${p}`);
      // The plants: each must be read, by the clause it breaks.
      const plants: Array<[string, Writer, string]> = [
        [
          "the ratchet of #1151, which raises a tracked figure on a higher reading",
          (t, run, jobs) => {
            const suites: Record<string, number> = { ...(t?.suites ?? {}) };
            for (const [suite, figure] of Object.entries(run)) suites[suite] = Math.max(suites[suite] ?? 0, figure);
            return { children: { jobs, suites: sortedFigures(suites) }, said: `raised to ${childrenFiguresText(suites)}` };
          },
          'a higher reading without --reset-children-base',
        ],
        [
          "the writer before #1151, which writes the run's figures lower or not",
          (_t, run, jobs) => ({ children: Object.keys(run).length === 0 ? undefined : { jobs, suites: sortedFigures(run) }, said: `wrote ${childrenFiguresText(run)}` }),
          'a lower reading without --reset-children-base',
        ],
      ];
      const plantsRead: string[] = [];
      for (const [what, writer, clause] of plants) {
        const caught = clauses(writer).find((p) => p.startsWith(`${clause}:`));
        if (caught === undefined) probes.push(`the plant "${what}" was not read by the clause "${clause}"`);
        else plantsRead.push(`${what} -> ${caught}`);
      }
      // The merge's own write: a tracked figure above the documents' reading and one below are both kept, and the spelling moves it.
      const merged = miniature({
        given: shardsOf(3).map((g) => ({
          ...g,
          doc: { ...g.doc, platform: 'zeta', jobs: 2, run: g.doc.run.map((r) => (r.block.key === 'beta' ? { ...r, rss: { ...r.rss, children: { highWater: 700, unit: 'unit b' } } } : r)) },
        })),
      });
      const mergeWords: string[] = [];
      if (merged.tally.replay === null) probes.push('the miniature replayed nothing');
      else {
        const replay = merged.tally.replay;
        const baseAt = (figure: number): MemoryBase => ({
          spec: MEMORY_BASE_SPEC,
          rows: [{ platform: 'zeta', bunLine: bunLineOf(Bun.version) ?? Bun.version, entry: { highWater: 2000, suites: 6, bun: Bun.version, children: { jobs: 2, suites: { beta: figure } } } }],
        });
        for (const [what, tracked, reset, want, words] of [
          ['tracked 900 MB over a run of 700 MB', 900, false, 900, 'kept beta 900 MB (this run 700 MB)'],
          ['tracked 500 MB under a run of 700 MB', 500, false, 500, 'kept beta 500 MB (this run 700 MB)'],
          ['tracked 900 MB with --reset-children-base', 900, true, 700, 'reset beta 900 → 700 MB'],
          ['tracked 500 MB with --reset-children-base', 500, true, 700, 'reset beta 500 → 700 MB'],
        ] as const) {
          const got = mergedChildrenBase(merged.tally, replay, baseAt(tracked), 'zeta', 2, reset);
          if (typeof got === 'string') probes.push(`the merge, ${what}: refused as ${JSON.stringify(got)}`);
          else {
            const written = memoryRowOf(parseMemoryBase(got.text), 'zeta', Bun.version)?.children;
            if (written?.suites.beta !== want || got.run.beta !== 700 || !got.said.startsWith(words)) {
              probes.push(`the merge, ${what}: wrote ${JSON.stringify(written ?? null)} over a run of ${JSON.stringify(got.run)} saying ${JSON.stringify(got.said)}, where beta ${want} MB saying "${words}…" is the rule`);
            } else mergeWords.push(`${what} -> ${written.suites.beta} MB (${got.said})`);
          }
        }
      }
      // The doors, before any suite: the spelling without a writer, beside --merge alone, and given twice.
      const NO_SUITE = 'ty43-no-such-suite';
      const needs = "selftest: --reset-children-base lets a writer of the children's memory base move a tracked figure";
      const doors: string[] = [];
      for (const [how, args, words] of [
        ['without a writer', ['--only', NO_SUITE, '--reset-children-base'], needs],
        ['under --merge without --memory-base-children', ['--merge', 'ty43-absent.json', '--reset-children-base'], needs],
        ['given twice', ['--merge', 'ty43-absent.json', '--memory-base-children', 'a.json', '--reset-children-base', '--reset-children-base'], 'selftest: --reset-children-base was given twice'],
      ] as const) {
        const run = spawnSync(process.execPath, ['selftest.ts', ...args], { cwd: import.meta.dir, encoding: 'utf8', env: { ...process.env, RIGC_JOBS: '', RIGC_SHARD: '', RIGC_TALLY_OUT: '' } });
        const said = run.stderr.trim().split('\n')[0] ?? '';
        if (run.status !== 2 || !said.startsWith(words) || run.stdout.includes('──')) {
          probes.push(`${how}: exit ${String(run.status)} saying ${JSON.stringify(said.slice(0, 200))}${run.stdout.includes('──') ? ', after walking the registry' : ''}`);
        } else doors.push(`${how} -> exit 2`);
      }
      const held = probes.length === 0;
      say(
        'TY43_A_WRITER_OF_THE_CHILDRENS_BASE_KEEPS_EVERY_TRACKED_FIGURE_AND_MOVES_ONE_ONLY_WITH_RESET_CHILDREN_BASE',
        held,
        probeDetail(
          held,
          probes,
          `over a tracked core 587 MB, packer 389 MB at --jobs 4 the writer kept both against higher and lower readings and a tracked suite left unmeasured, ` +
            'added a suite the base lacked, moved them up and down only with --reset-children-base, refused a figure read at --jobs 2 without the spelling ' +
            `and replaced the tracked figures with it given the spelling; the plants were read — ${plantsRead.join('; ')}; ` +
            `the merge: ${mergeWords.join('; ')}; at the door: ${doors.join(', ')}`,
        ),
        "issue #1151: one run's largest child is not the figure — CI read 506 to 720 MB on the same code — and a writer that took the run's figure as measured " +
          "let one low run tighten TY40's bound into a red main from noise; issue #1166: the ratchet that replaced it moved the linux figure on noise three times in a day, " +
          'each a hand commit, and walked the bound to the top of the noise',
      );
    }

    // --- TY32–TY35: concurrent units and the time-balanced deal (#1128) ------

    // --- TY32: --jobs is a whole number from 1; anything else is refused by name --
    {
      const probes: string[] = [];
      const refused = ['0', '-1', 'x', '1.5', '+2', ' 2', '2 ', ''];
      for (const value of refused) {
        const read = parseJobs(value);
        if (typeof read !== 'string' || !read.startsWith(`--jobs ${JSON.stringify(value)} is not a whole number`)) probes.push(`--jobs ${JSON.stringify(value)} read as ${JSON.stringify(read)}`);
      }
      for (const [value, want] of [['1', 1], ['4', 4], ['16', 16]] as const) if (parseJobs(value) !== want) probes.push(`--jobs ${value} read as ${JSON.stringify(parseJobs(value))}`);
      // The door itself: a process given a bad --jobs, or RIGC_JOBS, refuses before it runs a suite.
      // 🔒 Each door also names a suite no registration has, under --only: a --jobs that is wrongly
      // ACCEPTED then walks the registry as SKIPs and is refused for the unknown name, rather than
      // starting a whole selftest inside this one — measured, the day this control was planted.
      const NO_SUITE = 'ty32-no-such-suite';
      const doors: string[] = [];
      for (const [how, args, env] of [
        ['--jobs 0', ['--jobs', '0'], {}],
        ['--jobs -1', ['--jobs', '-1'], {}],
        ['--jobs x', ['--jobs', 'x'], {}],
        ['RIGC_JOBS=0', [], { RIGC_JOBS: '0' }],
      ] as const) {
        const run = spawnSync(process.execPath, ['selftest.ts', '--only', NO_SUITE, ...args], { cwd: import.meta.dir, encoding: 'utf8', env: { ...process.env, RIGC_JOBS: '', ...env } });
        const said = run.stderr.trim().split('\n')[0] ?? '';
        if (run.status !== 2 || !said.startsWith('selftest: --jobs "') || !said.includes('is not a whole number of concurrent units from 1') || run.stdout.includes('──')) {
          probes.push(`${how}: exit ${String(run.status)} saying ${JSON.stringify(said.slice(0, 160))}${run.stdout.includes('──') ? ', after walking the registry' : ''}`);
        } else doors.push(`${how} -> ${said}`);
      }
      const held = probes.length === 0;
      say(
        'TY32_JOBS_IS_A_WHOLE_NUMBER_FROM_1_AND_EVERY_OTHER_SPELLING_IS_REFUSED_BY_NAME_BEFORE_ANY_SUITE_RUNS',
        held,
        probeDetail(held, probes, `--jobs refuses ${refused.map((v) => JSON.stringify(v)).join(', ')} by name and reads "1", "4", "16"; at the door, exit 2 before any suite: ${doors.join('; ')}`),
        'issue #1128: a --jobs read generously would decide how many units run at once by guessing, and 0 would either hang ' +
          'the helper or quietly mean something else',
      );
    }

    // --- TY33: units come back in their own order; a driver that interleaves their lines is read --
    // Three units that each print two lines with a pause between them, the
    // first pausing longest. Sequentially and three at a time, `inParallel`
    // hands back what each printed, in the units' order, so the log a suite
    // makes from them is one text. The plant is the hazard the helper exists to
    // remove: a driver that streams every unit's stdout into one shared log as
    // it arrives — what printing straight to the terminal does — so the lines
    // of three running units interleave, and the log differs.
    {
      const probes: string[] = [];
      const units: ParallelUnit[] = [0, 1, 2].map((k) => ({
        argv: [process.execPath, '-e', `console.log("unit ${k} line 1"); await Bun.sleep(${(3 - k) * 250}); console.log("unit ${k} line 2"); console.error("unit ${k} stderr"); process.exit(${k});`],
        cwd: import.meta.dir,
      }));
      const logOf = (results: readonly UnitResult[]): string => results.map((r, k) => `  unit ${k} exit ${String(r.status)}\n${r.stdout}${r.stderr}`).join('');
      const one = logOf(inParallel(units, 1));
      const three = logOf(inParallel(units, 3));
      if (three !== one) probes.push(`three at a time the units' log reads ${JSON.stringify(three)} where one at a time it reads ${JSON.stringify(one)}`);
      const interleaving = [
        'const spec = JSON.parse(await Bun.file(process.argv[process.argv.length - 1]).text());',
        'const shared = [];',
        'let next = 0;',
        'const lane = async () => {',
        '  while (next < spec.units.length) {',
        '    const unit = spec.units[next++];',
        "    const child = Bun.spawn(unit.argv, { cwd: unit.cwd, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });",
        '    const decoder = new TextDecoder();',
        '    for await (const chunk of child.stdout) shared.push(decoder.decode(chunk));',
        '    await child.exited;',
        '  }',
        '};',
        'await Promise.all(Array.from({ length: spec.jobs }, lane));',
        "await Bun.write(spec.out, JSON.stringify(spec.units.map((_, k) => ({ status: 0, stdout: k === 0 ? shared.join('') : '', stderr: '', maxRss: null }))));",
      ].join('\n');
      const lines = (results: readonly UnitResult[]): string => results.map((r) => r.stdout).join('');
      const planted = lines(inParallel(units, 3, interleaving));
      const ordered = lines(inParallel(units, 1));
      if (planted === ordered) probes.push(`the interleaving driver's log read ${JSON.stringify(planted)}, the units' own order — the plant interleaved nothing`);
      const held = probes.length === 0;
      say(
        'TY33_UNITS_COME_BACK_IN_THEIR_OWN_ORDER_AT_ANY_JOBS_AND_A_DRIVER_THAT_INTERLEAVES_THEIR_LINES_IS_READ',
        held,
        probeDetail(
          held,
          probes,
          `three units, the first pausing longest between its two lines: one at a time and three at a time the log is the same ${one.split('\n').length - 1} line(s); ` +
            `the planted driver streaming every unit into one log hands back the same ${planted.split('\n').filter(Boolean).length} line(s) in another order, and the difference is read`,
        ),
        'issue #1128: --jobs decides when a unit runs and never what a suite prints, which holds only because no unit prints to the ' +
          'run and the suite prints after every unit has finished; a unit printing as it ran is exactly the interleaving planted here',
      );
    }

    // --- TY34: the deal over a stated base is longest-first; without one, round-robin --
    {
      const probes: string[] = [];
      // In registration order and NOT heaviest first, so a deal in the base's order is a different deal.
      const base: ShardsBase = { spec: SHARDS_BASE_SPEC, suites: [{ suite: 'alpha', seconds: 4 }, { suite: 'beta', seconds: 9 }, { suite: 'gamma', seconds: 5 }, { suite: 'delta', seconds: 10 }] };
      // Stated, not derived: delta 10 to shard 1; beta 9 to shard 2 (0 < 10); gamma 5 to shard 2 (9 < 10); alpha 4 to shard 1 (10 < 14).
      // Dealt in the base's order instead it would be alpha 1, beta 2, gamma 1, delta 1 — loads 19 and 9.
      const want: Array<[string, number]> = [['alpha', 1], ['beta', 2], ['gamma', 2], ['delta', 1]];
      const plan = shardPlan(base, 2);
      const got = want.map(([key]) => [key, plan.get(key) ?? 0]);
      if (JSON.stringify(got) !== JSON.stringify(want) || plan.size !== want.length) probes.push(`the plan of 4/9/5/10 s over 2 shards is ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
      const ties = shardPlan({ spec: SHARDS_BASE_SPEC, suites: [{ suite: 'x', seconds: 5 }, { suite: 'y', seconds: 5 }, { suite: 'z', seconds: 5 }] }, 2);
      if (JSON.stringify([...ties]) !== JSON.stringify([['x', 1], ['y', 2], ['z', 1]])) probes.push(`three equal suites over 2 shards were dealt ${JSON.stringify([...ties])}, not in registration order to the lowest shard`);
      // A suite the base does not name — epsilon, index 4 — is dealt round-robin: shard (4 mod 2) + 1 = 1.
      if (shardOwner(plan, 4, 'epsilon', 2) !== 1 || shardOwner(new Map(), 1, 'beta', 2) !== 2) probes.push('a suite with no entry was not dealt round-robin by its registration index');
      // Through real shards: each calls exactly its dealt suites, and the merge of the two ends as one process does.
      const dealt = (i: number): string[] => KEYS.filter((key, index) => key !== 'omega' && shardOwner(plan, index, key, 2) === i);
      for (const i of [1, 2]) {
        const run = miniature({ shard: { i, n: 2 }, plan });
        if (run.called.join() !== dealt(i).join()) probes.push(`shard ${i}/2 over the plan called [${run.called.join(', ')}], dealt [${dealt(i).join(', ')}]`);
      }
      const given = shardsOf(2, undefined, plan);
      const refusals = mergeRefusals(given, SOURCE);
      if (refusals.length > 0) probes.push(`the merge refused shards dealt by one plan: ${refusals.join('; ')}`);
      else {
        const merged = miniature({ given });
        const mergedEnd = end(merged.tally);
        if (merged.refusal !== null || mergedEnd.join('\n') !== oneEnd.join('\n')) probes.push(`the merge of the planned shards ends ${JSON.stringify(mergedEnd.find((l, k) => l !== oneEnd[k]) ?? merged.refusal)}, not as the one-process run`);
      }
      const without = shardsOf(2);
      if (JSON.stringify(without[0].doc.owners) !== JSON.stringify(KEYS.map((key, index) => (key === 'omega' ? 0 : (index % 2) + 1)))) probes.push(`with no base the shards dealt ${JSON.stringify(without[0].doc.owners)}, not round-robin`);
      const held = probes.length === 0;
      say(
        'TY34_THE_DEAL_OVER_A_STATED_BASE_IS_LONGEST_FIRST_AND_A_SUITE_WITH_NO_ENTRY_IS_DEALT_ROUND_ROBIN',
        held,
        probeDetail(
          held,
          probes,
          `alpha/beta/gamma/delta at 4/9/5/10 s over 2 shards dealt ${got.map(([k, v]) => `${k}→${v}`).join(', ')} (loads 14 and 14, where their own order would give 19 and 9); three equal suites x, y, z dealt 1, 2, 1; ` +
            `epsilon, absent from the base, round-robin to shard 1; each planned shard called exactly its suites and their merge ends as the one-process run; with no base, owners ${JSON.stringify(without[0].doc.owners)}`,
        ),
        "issue #1128: CI's wall is the heaviest shard, and dealing by registration index put two heavy suites on one shard beside a " +
          '45 s one; the deal is read off measured seconds and falls back to the old rule only where there is no measurement',
      );
    }

    // --- TY35: shards dealt two ways, or a suite run by two shards, is refused by the merge --
    {
      const probes: string[] = [];
      const one = new Map([['alpha', 1], ['beta', 1], ['gamma', 2], ['delta', 2], ['epsilon', 1]]);
      const other = new Map([['alpha', 1], ['beta', 2], ['gamma', 2], ['delta', 2], ['epsilon', 1]]);
      // The plant: shard 1 dealt by one base, shard 2 by another — both claim beta.
      const mixed = [document(miniature({ shard: { i: 1, n: 2 }, plan: one }), { i: 1, n: 2 }), document(miniature({ shard: { i: 2, n: 2 }, plan: other }), { i: 2, n: 2 })];
      const ranBeta = mixed.filter((g) => g.doc.run.some((r) => r.block.key === 'beta')).length;
      const mixedRefusals = mergeRefusals(mixed, SOURCE);
      if (ranBeta !== 2) probes.push(`the plant ran beta in ${ranBeta} shard(s), not 2, so it assigns nothing twice`);
      if (!mixedRefusals.some((r) => r.includes('deals "beta" (registration index 1) to shard 1') && r.includes('to shard 2'))) probes.push(`shards dealt two ways were refused as [${mixedRefusals.join('; ') || 'nothing'}]`);
      // The same twice-run suite under one deal, forged: shard 2's document also carries beta's record.
      const fair = shardsOf(2, undefined, one);
      const betaRecord = fair[0].doc.run.find((r) => r.block.key === 'beta');
      const forged = [fair[0], { ...fair[1], doc: { ...fair[1].doc, run: [...fair[1].doc.run, ...(betaRecord === undefined ? [] : [betaRecord])].sort((x, y) => x.index - y.index), others: fair[1].doc.others.filter((k) => k !== 'beta') } }];
      const forgedRefusals = mergeRefusals(forged, SOURCE);
      if (!forgedRefusals.some((r) => r.includes('"beta" (registration index 1) was run by 2 shards'))) probes.push(`a suite run by two shards under one deal was refused as [${forgedRefusals.join('; ') || 'nothing'}]`);
      if (mergeRefusals(fair, SOURCE).length > 0) probes.push(`the fair shards were refused: ${mergeRefusals(fair, SOURCE).join('; ')}`);
      const held = probes.length === 0;
      say(
        'TY35_SHARDS_DEALT_TWO_WAYS_OR_A_SUITE_RUN_BY_TWO_SHARDS_IS_REFUSED_BY_THE_MERGE',
        held,
        probeDetail(
          held,
          probes,
          `two shards dealt from two bases both ran beta and the merge refuses them — ${mixedRefusals.find((r) => r.includes('deals "beta"')) ?? 'nothing'}; ` +
            `under one deal, beta's record forged into the other shard too — ${forgedRefusals.find((r) => r.includes('was run by 2 shards')) ?? 'nothing'}; the fair pair is accepted`,
        ),
        'issue #1128: the deal now depends on a file, and two shards that read two versions of it would each run what it believes ' +
          'is its own; the merge reads who owns a suite off the documents and refuses them when they disagree',
      );
    }

    // --- TY46: the publish's tally reader accepts the merge's own document and refuses each plant by name (issue #1249) --
    //
    // `prepublishOnly` accepts a merged tally in place of the one-process
    // selftest only when `tallyDecision` holds it to the tree being published.
    // The genuine document is the WRITER's — `mergedTallyDocument` over a
    // miniature merge of three shards — so the reader and the writer are held to
    // one shape here rather than each to a description of it. Every plant is one
    // edit of that document and has to come back refused under its own name.
    // A bounded subprocess below also calls the async coverage checker and
    // reader entry with generated source/API/Git contexts and a command trace.
    {
      const probes: string[] = [];
      const read: string[] = [];
      const merged = miniature({ given: shardsOf(3) });
      const replay = merged.tally.replay;
      if (merged.refusal !== null || replay === null) {
        probes.push(`the miniature merge of 3 shards did not replay: ${merged.refusal ?? 'no replay'}`);
      } else {
        const written = mergedTallyDocument(merged.tally, replay, SOURCE, 0);
        // The writer states this checkout's commit; where there is none (no git), a stated one stands in, and the detail says so.
        const STATED = '0123456789abcdef0123456789abcdef01234567';
        const head = written.commit ?? STATED;
        if (written.commit === null) read.push(`no commit could be read here, so ${STATED.slice(0, 12)}… stands in for it on the document and its shards`);
        const genuine: MergedTally = JSON.parse(JSON.stringify({ ...written, commit: head, shards: written.shards.map((shard) => ({ ...shard, commit: shard.commit ?? STATED })) })) as MergedTally;
        const tree: TallyTree = { head, dirty: [], source: SOURCE };
        const path = 'ty46/selftest_merged.json';
        const accepted = tallyDecision(genuine, path, tree);
        if (!accepted.accepted) probes.push(`the merge's own document was refused: ${accepted.reasons.join('; ')}`);
        else if (accepted.line !== `accepted tally ${path} for ${head}: ${genuine.registered.length} suites, ${genuine.cases} case lines, 0 FAIL`) probes.push(`the accepted line reads ${JSON.stringify(accepted.line)}`);
        else read.push(`the merge's own document of ${genuine.shards.length} shards is accepted: "${accepted.line}"`);
        const copy = (): MergedTally => JSON.parse(JSON.stringify(genuine)) as MergedTally;
        const lastShard = genuine.shards.length;
        const firstShardSuite = genuine.suites.findIndex((suite) => suite.shard === 1);
        const plants: Array<[string, string, () => { doc: unknown; tree?: TallyTree }]> = [
          ['another commit', 'TALLY_COMMIT', () => ({ doc: genuine, tree: { ...tree, head: 'f'.repeat(40) } })],
          ['no HEAD to hold it to', 'TALLY_COMMIT', () => ({ doc: genuine, tree: { ...tree, head: null } })],
          ['a shard at another commit', 'TALLY_COMMIT', () => {
            const doc = copy();
            doc.shards[0].commit = 'e'.repeat(40);
            return { doc };
          }],
          ['a tree changed against its commit', 'TALLY_DIRTY', () => ({ doc: genuine, tree: { ...tree, dirty: [' M src/compile.ts'] } })],
          ['another selftest.ts', 'TALLY_SOURCE', () => ({ doc: genuine, tree: { ...tree, source: 'another-source' } })],
          ['a red shard', 'TALLY_SHARD_RED', () => {
            const doc = copy();
            doc.shards[0].exit = 1;
            return { doc };
          }],
          ['a shard missing', 'TALLY_SHARD_MISSING', () => {
            const doc = copy();
            doc.shards = doc.shards.filter((shard) => shard.i !== lastShard);
            return { doc };
          }],
          ['the merge exit forged to 1', 'TALLY_MERGE_EXIT', () => {
            const doc = copy();
            doc.exit = 1;
            return { doc };
          }],
          ['a FAIL under a shard exit forged to 2', 'TALLY_FORGED', () => {
            const doc = copy();
            if (firstShardSuite !== -1) doc.suites[firstShardSuite].fails = 1;
            return { doc };
          }],
          ['a suite missing', 'TALLY_SUITE_MISSING', () => {
            const doc = copy();
            doc.suites = doc.suites.slice(1);
            return { doc };
          }],
          ['another format word', 'TALLY_SPEC', () => ({ doc: { ...copy(), spec: 'selftest-shard/5' } })],
        ];
        for (const [what, code, plant] of plants) {
          const made = plant();
          const decision = tallyDecision(made.doc, path, made.tree ?? tree);
          if (decision.accepted) probes.push(`"${what}" was accepted: ${decision.line}`);
          else if (!decision.reasons.some((reason) => reason.startsWith(`${code}: `))) probes.push(`"${what}" was refused as [${decision.reasons.join('; ')}], not ${code}`);
          else read.push(`${what} -> ${code}`);
        }
        // The merge's own refusal (issue #1249): two shards' documents at two commits are two runs.
        const pair = shardsOf(2);
        const split = [pair[0], { ...pair[1], doc: { ...pair[1].doc, commit: pair[1].doc.commit === 'd'.repeat(40) ? 'c'.repeat(40) : 'd'.repeat(40) } }];
        const splitRefusals = mergeRefusals(split, SOURCE);
        if (mergeRefusals(pair, SOURCE).length > 0) probes.push(`a fair pair of shards was refused: ${mergeRefusals(pair, SOURCE).join('; ')}`);
        else if (!splitRefusals.some((r) => r.includes('were written at 2 commits'))) probes.push(`two shards at two commits were refused as [${splitRefusals.join('; ') || 'nothing'}]`);
        else read.push('two shards at two commits are refused by the merge');
        // The legacy tally variable is named here so a rename is read.
        if (PREPUBLISH_TALLY_VARIABLE !== 'RIGC_PREPUBLISH_TALLY') probes.push(`the reader reads ${PREPUBLISH_TALLY_VARIABLE}, which no workflow sets`);

        // Generated regression inputs, separate from the authentic-run measurements.
        const coverageRoot = mkdtempSync(join(harnessTemp(), 'rigc-ty46-coverage-'));
        try {
          const workflowDir = join(coverageRoot, '.github', 'workflows');
          const bin = join(coverageRoot, 'bin');
          mkdirSync(workflowDir, { recursive: true });
          mkdirSync(bin);
          const generatedSource = '// generated TY46 validation input\n';
          writeFileSync(join(coverageRoot, 'selftest.ts'), generatedSource);
          const sibling = join(coverageRoot, 'selftest_sibling.ts');
          writeFileSync(sibling, '// generated TY46 sibling input\n');
          const sourceHash = selftestSourceDigest(coverageRoot);
          const documents = Array.from({ length: genuine.n }, (_, index) => {
            const spec = { i: index + 1, n: genuine.n };
            return document(miniature({ shard: spec }), spec, `shard-${spec.i}.json`, sourceHash);
          });
          const siblingBefore = readFileSync(sibling);
          try {
            writeFileSync(sibling, '// changed TY46 sibling input\n');
            const changedTree = treeOf(coverageRoot);
            const changed = tallyDecision({ ...genuine, source: sourceHash, shards: genuine.shards.map((shard) => ({ ...shard, source: sourceHash })) }, path, {
              ...tree, source: changedTree.source,
            });
            const mixedSource = mergeRefusals(documents, changedTree.source);
            if (changedTree.source !== selftestSourceDigest(coverageRoot) || changedTree.source === sourceHash ||
              changed.accepted || !changed.reasons.some((reason) => reason.startsWith('TALLY_SOURCE:')) ||
              !mixedSource.some((reason) => reason.includes('shards of two trees')) ||
              readFileSync(join(coverageRoot, 'selftest.ts'), 'utf8') !== generatedSource) {
              probes.push('editing only a sibling failed to invalidate both the merge and publish source binding');
            } else read.push('editing only a sibling invalidates both the merge and publish source binding');
          } finally {
            writeFileSync(sibling, siblingBefore);
          }
          const generatedMerge = miniature({ given: documents });
          if (generatedMerge.refusal !== null || generatedMerge.tally.replay === null) {
            throw new Error(`generated coverage merge failed: ${generatedMerge.refusal ?? 'no replay'}`);
          }
          const generated = mergedTallyDocument(generatedMerge.tally, generatedMerge.tally.replay, sourceHash, 0);
          generated.commit = head;
          for (const shard of generated.shards) shard.commit = head;
          writeFileSync(join(coverageRoot, 'tally.json'), JSON.stringify(generated));
          writeFileSync(join(workflowDir, 'ci.yml'), JSON.stringify({ jobs: { selftest: { uses: './.github/workflows/selftest-shards.yml' } } }));
          writeFileSync(join(workflowDir, 'selftest-shards.yml'), JSON.stringify({ jobs: {
            shard: { name: 'shard ${{ matrix.shard }}', strategy: { matrix: { shard: generated.shards.map(shard => shard.i) } } },
            test: { steps: [{ run: 'bun run typecheck' }, { run: 'bun run lint' }, { name: 'Merge', run: 'bun selftest.ts --merge shards/*.json' }] },
          } }));
          const git = join(bin, 'git');
          writeFileSync(git, `#!/bin/sh\ncase "$*" in\n'rev-parse HEAD') printf '%s\\n' '${head}';;\n'status --porcelain') :;;\n*) exit 91;;\nesac\n`);
          chmodSync(git, 0o755);
          const program = `
            import { readFileSync } from 'node:fs';
            import { join } from 'node:path';
            import { coveredTallyDecision, runPrepublish } from ${JSON.stringify(join(import.meta.dir, 'scripts', 'prepublish_gate.ts'))};
            const root = process.env.TY46_ROOT;
            const path = join(root, 'tally.json');
            const tally = JSON.parse(readFileSync(path, 'utf8'));
            const context = { repository: 'sample/core', runId: 1, attempt: 1, workflow: '.github/workflows/ci.yml' };
            const originalRun = { id: 1, run_attempt: 1, path: context.workflow, head_sha: tally.commit,
              repository: { full_name: context.repository }, head_repository: { full_name: context.repository },
              status: 'completed', conclusion: 'success' };
            const names = tally.shards.map(shard => 'selftest / shard ' + shard.i).concat('selftest / test');
            const originalJobs = { total_count: names.length, jobs: names.map(name => ({ name, run_id: 1,
              run_attempt: 1, head_sha: tally.commit, status: 'completed', conclusion: 'success',
              steps: name === 'selftest / test' ? ['Run bun run typecheck', 'Run bun run lint', 'Merge'].map(name =>
                ({ name, status: 'completed', conclusion: 'success' })) : [] })) };
            const apiFor = scenario => {
              const run = structuredClone(originalRun), jobs = structuredClone(originalJobs);
              if (scenario === 'attempt') run.run_attempt = 2;
              if (scenario === 'job') { jobs.jobs.shift(); jobs.total_count = jobs.jobs.length; }
              const steps = jobs.jobs.find(job => job.name === 'selftest / test').steps;
              if (scenario === 'coverage-short') steps.splice(1, 1);
              if (scenario === 'step') steps[0].conclusion = 'skipped';
              let reads = 0;
              return async route => {
                if (route.includes('/attempts/')) return jobs;
                reads++;
                return scenario === 'requery' && reads > 1 ? { ...run, run_attempt: 2 } : run;
              };
            };
            const rows = [];
            console.log = () => {};
            console.error = () => {};
            for (const scenario of ['valid', 'attempt', 'job', 'coverage-short', 'step', 'requery', 'absent', 'unset', 'exit19']) {
              const hasTally = !['absent', 'unset', 'exit19'].includes(scenario);
              const decision = hasTally ? await coveredTallyDecision(root, tally, path, context, apiFor(scenario)) : null;
              const commands = [];
              const env = { GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: context.repository, GITHUB_EVENT_NAME: 'push',
                GITHUB_WORKFLOW_REF: 'sample/core/.github/workflows/release.yml@refs/heads/main',
                RIGC_PREPUBLISH_TALLY: hasTally ? path : scenario === 'absent' ? join(root, 'absent.json') : undefined };
              const code = await runPrepublish(root, env, {
                coverage: (root, doc, path) => coveredTallyDecision(root, doc, path, context, apiFor(scenario)),
                run: (_root, script) => { commands.push(script); return scenario === 'exit19' && script === 'selftest' ? 19 : 0; },
              });
              rows.push({ scenario, decision, commands, code });
            }
            process.stdout.write(JSON.stringify(rows));
          `;
          const result = spawnSync(process.execPath, ['-e', program], { encoding: 'utf8', timeout: 10000,
            env: { ...process.env, TY46_ROOT: coverageRoot, PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`, GITHUB_TOKEN: '', GH_TOKEN: '' } });
          if (result.status !== 0) throw new Error(`coverage subprocess exit ${result.status}: ${result.stderr}`);
          const rows = JSON.parse(result.stdout) as Array<{ scenario: string; decision: TallyDecision | null; commands: string[]; code: number }>;
          const expected = ['valid', 'attempt', 'job', 'coverage-short', 'step', 'requery', 'absent', 'unset', 'exit19'];
          if (rows.map(row => row.scenario).join() !== expected.join()) probes.push('coverage subprocess did not execute the declared scenarios');
          for (const row of rows) {
            const calls = row.scenario === 'valid' ? [] : ['typecheck', 'lint', 'selftest'];
            const exit = row.scenario === 'exit19' ? 19 : 0;
            if (row.commands.join() !== calls.join() || row.code !== exit) probes.push(`${row.scenario}: entry ran [${row.commands}] and exited ${row.code}`);
            if (row.scenario === 'valid' && row.decision?.accepted !== true) probes.push('generated covering tally was not accepted');
            if (['attempt', 'job', 'coverage-short', 'step', 'requery'].includes(row.scenario) &&
              (row.decision?.accepted !== false || !row.decision.reasons.some(reason => reason.startsWith('TALLY_COVERAGE:')))) {
              probes.push(`${row.scenario}: coverage refusal was not named TALLY_COVERAGE`);
            }
          }
          read.push(`generated coverage checker and entry: ${rows.map(row => `${row.scenario} -> ${row.commands.length} commands, exit ${row.code}`).join('; ')}`);
        } catch (error) {
          probes.push(`generated whole-chain coverage regression: ${error instanceof Error ? error.message : String(error)}`);
        } finally {
          rmSync(coverageRoot, { recursive: true, force: true });
        }
      }
      const held = probes.length === 0;
      say(
        'TY46_THE_PUBLISH_ACCEPTS_THE_MERGES_OWN_TALLY_AT_ITS_COMMIT_AND_REFUSES_EVERY_OTHER_BY_NAME',
        held,
        probeDetail(held, probes, read.join('; ')),
        'issue #1249: the publish runs the whole selftest in one process unless a merged tally proves the same gate already ran over ' +
          'exactly this commit; a reader that accepted a red, partial or foreign tally would be a switch that skips the gate',
      );
    }

    // --- TY37: the build-root helper refuses a prefix that could leave the art's directory, by name (issue #1127) --
    {
      const probes: string[] = [];
      const art = mkdtempSync(join(harnessTemp(), 'rigc-ty37-art-'));
      const refusalOf = (prefix: string): string | null => {
        try {
          buildRootIn(art, prefix);
          return null;
        } catch (err) {
          return (err as Error).message;
        }
      };
      const refused: string[] = [];
      for (const prefix of ['../rigc-ty37-escape-', 'nested/rigc-ty37-', '..\\rigc-ty37-escape-', '']) {
        const said = refusalOf(prefix);
        if (said === null) probes.push(`the prefix ${JSON.stringify(prefix)} was accepted`);
        else if (!said.includes(`the prefix ${JSON.stringify(prefix)} is not a plain directory name`) || !said.includes(art)) probes.push(`the prefix ${JSON.stringify(prefix)} was refused without naming itself and the art directory: ${JSON.stringify(said)}`);
        else refused.push(JSON.stringify(prefix));
      }
      const strays = [...readdirSync(art), ...readdirSync(dirname(art)).filter((name) => name.startsWith('rigc-ty37-escape-'))];
      if (strays.length > 0) probes.push(`a refused prefix still made [${strays.join(', ')}]`);
      // The tolerance: a plain name is a fresh directory one level inside the art's.
      const made = buildRootIn(art, 'rigc-ty37-');
      const from = relative(art, made);
      if (dirname(made) !== art || !from.startsWith('rigc-ty37-')) probes.push(`the plain prefix made ${made}, not a directory directly inside ${art}`);
      const held = probes.length === 0;
      say(
        'TY37_THE_BUILD_ROOT_HELPER_REFUSES_A_PREFIX_THAT_COULD_LEAVE_THE_ART_DIRECTORY_BY_NAME',
        held,
        probeDetail(
          held,
          probes,
          `buildRootIn refuses ${refused.join(', ')} before making anything, each naming the prefix and the art directory; a plain prefix makes ${JSON.stringify(from.replace(/[A-Za-z0-9]{6}$/, 'XXXXXX'))} directly inside it`,
        ),
        "issue #1127: every fixture build now lands inside its art's directory so its page names spell no temp directory, and that holds only while the helper cannot be handed a path that leaves it — a prefix is a name, and anything else is refused where it is given",
      );
    }
  }

  // --- TY39: a run leaves tmpdir() as it found it; a process that leaks one directory is read (issue #1137) --
  // Each child below is a whole selftest process given a fresh, empty TMPDIR of
  // its own (inside this run's root), so what it leaves there is its alone and
  // no other process on the machine can add to the count. Read on the exit
  // paths a run has that a child can reach without editing a site: a name
  // `--only` does not register (exit 2 after every suite was skipped), a
  // partial run that ran real sites (exit 2), and a `--merge` the run refuses
  // (exit 2) — each after its fixtures exist, so after its root was made.
  // `--keep-temp` must leave exactly its root and name it; a refused spelling
  // must stop before a suite runs. The plant is a process that makes one
  // directory under `tmpdir()` and does not remove it, read by the same count.
  {
    const probes: string[] = [];
    const read: string[] = [];
    const NO_SUITE = 'ty39-no-such-suite';
    const childEnv = (temp: string, extra: Record<string, string> = {}): Record<string, string> => {
      const env: Record<string, string> = {};
      for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'RIGC_KEEP_TEMP') env[key] = value;
      return { ...env, TMPDIR: temp, RIGC_JOBS: '', ...extra };
    };
    const fresh = (): string => mkdtempSync(join(harnessTemp(), 'rigc-ty39-'));
    // The spellings, held without a process.
    for (const [argv, env] of [
      [['--keep-temp=1'], undefined],
      [['--keep-temps'], undefined],
      [['--keeptemp'], undefined],
      [['--keep-temp', '--keep-temp'], undefined],
      [[], 'yes'],
      [[], '0'],
      [[], 'true'],
    ] as const) {
      const said = parseKeepTemp(argv, env);
      if (typeof said !== 'string') probes.push(`${JSON.stringify(argv)} with RIGC_KEEP_TEMP=${JSON.stringify(env ?? null)} was read as ${JSON.stringify(said)}, not refused`);
    }
    for (const [argv, env, want] of [
      [[], undefined, false],
      [[], '', false],
      [['--keep-temp'], undefined, true],
      [[], '1', true],
    ] as const) {
      const said = parseKeepTemp(argv, env);
      if (said !== want) probes.push(`${JSON.stringify(argv)} with RIGC_KEEP_TEMP=${JSON.stringify(env ?? null)} was read as ${JSON.stringify(said)}, not ${String(want)}`);
    }
    // The runs: each must leave its TMPDIR empty.
    const merged = join(fresh(), 'forged-shard.json');
    writeFileSync(merged, '{}\n');
    for (const [how, args] of [
      [`--only ${NO_SUITE}`, ['--only', NO_SUITE]],
      ['--only draw-order --jobs 1', ['--only', 'draw-order', '--jobs', '1']],
      ['--merge <a forged document>', ['--merge', merged]],
    ] as const) {
      const temp = fresh();
      const run = spawnSync(process.execPath, ['selftest.ts', ...args], { cwd: import.meta.dir, encoding: 'utf8', env: childEnv(temp), maxBuffer: 64 * 1024 * 1024 });
      const grew = tempGrowth(new Map(), tempCensus(temp));
      if (run.status !== 2) probes.push(`${how}: exit ${String(run.status)}, not the 2 this path ends with: ${JSON.stringify(run.stderr.trim().slice(0, 200))}`);
      if (grew.length > 0) probes.push(`${how} left ${grew.join(', ')} in its tmpdir()`);
      else read.push(`${how} (exit ${String(run.status)}) left 0`);
    }
    // --keep-temp: exactly the root, named on stderr.
    {
      const temp = fresh();
      const run = spawnSync(process.execPath, ['selftest.ts', '--only', NO_SUITE, '--keep-temp'], { cwd: import.meta.dir, encoding: 'utf8', env: childEnv(temp) });
      const left = readdirSync(temp).filter((name) => name.startsWith('rigc-'));
      const named = run.stderr.split('\n').find((line) => line.startsWith("selftest: --keep-temp kept this process's temp root: ")) ?? null;
      if (left.length !== 1 || !/^rigc-selftest-[A-Za-z0-9]{6}$/.test(left[0]) || named === null || !named.endsWith(join(temp, left[0]))) {
        probes.push(`--keep-temp left [${left.join(', ')}] and said ${JSON.stringify(named)}, not exactly its rigc-selftest-XXXXXX root, named`);
      } else read.push('--keep-temp left its root alone and named it');
    }
    // The door: a refused spelling stops before any suite and makes nothing.
    {
      const temp = fresh();
      const run = spawnSync(process.execPath, ['selftest.ts', '--only', NO_SUITE], { cwd: import.meta.dir, encoding: 'utf8', env: childEnv(temp, { RIGC_KEEP_TEMP: 'yes' }) });
      const said = run.stderr.trim().split('\n')[0] ?? '';
      const left = readdirSync(temp);
      if (run.status !== 2 || !said.startsWith('selftest: RIGC_KEEP_TEMP="yes" is not 1') || run.stdout.includes('──') || left.length > 0) {
        probes.push(`RIGC_KEEP_TEMP=yes: exit ${String(run.status)} saying ${JSON.stringify(said.slice(0, 160))}${run.stdout.includes('──') ? ', after walking the registry' : ''}, leaving [${left.join(', ')}]`);
      } else read.push(`RIGC_KEEP_TEMP=yes -> ${said}`);
    }
    // The plant: a process that leaks one directory under tmpdir(), read by the same count.
    {
      const temp = fresh();
      const before = tempCensus(temp);
      spawnSync(process.execPath, ['-e', "const { mkdtempSync } = require('node:fs'); const { join } = require('node:path'); const { tmpdir } = require('node:os'); mkdtempSync(join(tmpdir(), 'rigc-ty39-plant-'));"], { encoding: 'utf8', env: childEnv(temp) });
      const grew = tempGrowth(before, tempCensus(temp));
      if (grew.length !== 1 || grew[0] !== 'rigc-ty39-plant- +1') probes.push(`the plant that leaks one rigc-ty39-plant- directory was counted as [${grew.join(', ')}]`);
      else read.push(`the plant read as ${grew[0]}`);
    }
    const held = probes.length === 0;
    say(
      'TY39_A_RUN_LEAVES_TMPDIR_AS_IT_FOUND_IT_ON_EVERY_EXIT_PATH_AND_A_LEAKED_DIRECTORY_IS_NAMED_BY_PREFIX',
      held,
      probeDetail(held, probes, `each child in an empty tmpdir() of its own: ${read.join('; ')}; --keep-temp refuses every other spelling by name`),
      'issue #1137: every temp directory the harness made used to stay behind — 500,703 entries on one machine, and Bun pays ' +
        "for each at every start under that directory — so the run's directories now live in one root the exit removes, and " +
        'what a run leaves is counted rather than promised',
    );
  }

  // --- TY44: a run removes the stale roots killed runs left, and nothing else (issue #1156) --
  // Each reading plants the same five entries in a fresh directory of its own
  // (inside this run's root, so nothing else on the machine can be swept or
  // add one): a root untouched for longer than the age, a root touched just
  // inside it, a directory of another prefix as old as the stale root, a
  // symlink of a root's name as old, pointing at an old directory, and a file
  // of a root's name as old. The ages are forged with `utimesSync` /
  // `lutimesSync` rather than injected, so the control adds no input to the
  // product and reads the age the run itself uses. A sweep is right when the
  // stale root is the only entry gone. The real sweep is read through whole
  // child processes: a run (the parent of its own run, so it sweeps) and a
  // `--unit` child (a share of its parent's run, so it must not). The plants
  // are this file's own sweep called with the age ignored and with the name
  // widened to every `rigc-` entry, read by the same judge. `--keep-temp` is
  // read beside it: the run that keeps its root still sweeps, a later run
  // leaves the kept root while it is younger than the age, and removes it after.
  {
    const probes: string[] = [];
    const read: string[] = [];
    const ageMs = STALE_ROOT_AGE_HOURS * 3600 * 1000;
    const HOUR = 3600 * 1000;
    const childEnv = (temp: string): Record<string, string> => {
      const env: Record<string, string> = {};
      for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'RIGC_KEEP_TEMP') env[key] = value;
      return { ...env, TMPDIR: temp, RIGC_JOBS: '' };
    };
    const STALE = 'rigc-selftest-ty44st';
    const FRESH = 'rigc-selftest-ty44fr';
    const OTHER = 'rigc-ty44other-ty44ot';
    const LINK = 'rigc-selftest-ty44ln';
    const FILE = 'rigc-selftest-ty44fl';
    const TARGET = 'ty44-link-target';
    const plant = (): string => {
      const temp = mkdtempSync(join(harnessTemp(), 'rigc-ty44-'));
      const stamp = (path: string, ago: number): void => {
        const at = new Date(Date.now() - ago);
        utimesSync(path, at, at);
      };
      for (const dir of [STALE, FRESH, OTHER, TARGET]) {
        mkdirSync(join(temp, dir));
        writeFileSync(join(temp, dir, 'inside.txt'), 'planted by TY44\n');
      }
      writeFileSync(join(temp, FILE), 'planted by TY44\n');
      symlinkSync(join(temp, TARGET), join(temp, LINK));
      for (const old of [STALE, OTHER, TARGET, FILE]) stamp(join(temp, old), ageMs + HOUR);
      const linkAt = new Date(Date.now() - ageMs - HOUR);
      lutimesSync(join(temp, LINK), linkAt, linkAt);
      stamp(join(temp, FRESH), ageMs - HOUR);
      return temp;
    };
    // What is wrong with the directory after a sweep, as one phrase per fault; empty when only the stale root is gone.
    const judge = (temp: string, allowed: readonly string[] = []): string[] => {
      const faults: string[] = [];
      if (existsSync(join(temp, STALE))) faults.push(`the root untouched for ${STALE_ROOT_AGE_HOURS + 1} h is still there`);
      if (!existsSync(join(temp, FRESH, 'inside.txt'))) faults.push(`the root touched ${STALE_ROOT_AGE_HOURS - 1} h ago was removed`);
      if (!existsSync(join(temp, OTHER, 'inside.txt'))) faults.push(`${OTHER}, another prefix, was removed`);
      let link = false;
      try {
        link = lstatSync(join(temp, LINK)).isSymbolicLink();
      } catch {
        link = false;
      }
      if (!link) faults.push(`the symlink ${LINK} was removed`);
      if (!existsSync(join(temp, TARGET, 'inside.txt'))) faults.push(`the directory the symlink points at lost its file`);
      if (!existsSync(join(temp, FILE))) faults.push(`the file ${FILE} was removed`);
      // Only `rigc-` entries: Bun may keep a cache of its own in a TMPDIR it is given, which is not the run's.
      const unexpected = readdirSync(temp).filter((entry) => entry.startsWith('rigc-') && ![STALE, FRESH, OTHER, LINK, FILE, ...allowed].includes(entry));
      if (unexpected.length > 0) faults.push(`the run left [${unexpected.sort().join(', ')}]`);
      return faults;
    };
    // The run: a whole selftest process, the sweeper of its own run, in the planted tmpdir() — under
    // --keep-temp, which keeps its own root and does not stop the sweep (issue #1156, clause 2).
    const NO_SUITE = 'ty44-no-such-suite';
    const ROOT_SHAPE = /^rigc-selftest-[A-Za-z0-9]{6}$/;
    const planted = [STALE, FRESH, OTHER, LINK, FILE];
    {
      const temp = plant();
      const run = spawnSync(process.execPath, ['selftest.ts', '--only', NO_SUITE, '--keep-temp'], { cwd: import.meta.dir, encoding: 'utf8', env: childEnv(temp), maxBuffer: 64 * 1024 * 1024 });
      const kept = readdirSync(temp).filter((entry) => ROOT_SHAPE.test(entry) && !planted.includes(entry));
      const faults = judge(temp, kept);
      const said = run.stderr.split('\n').find((line) => line.startsWith('selftest: removed ')) ?? null;
      // The planted root holds one file of 16 bytes, so its size reads 0.0 MB.
      const want = `selftest: removed 1 rigc-selftest- root(s) untouched for more than ${STALE_ROOT_AGE_HOURS} h from ${temp}, 0.0 MB of files, left by runs killed by a signal`;
      const named = run.stderr.split('\n').find((line) => line.startsWith("selftest: --keep-temp kept this process's temp root: ")) ?? null;
      if (run.status !== 2) probes.push(`the run exited ${String(run.status)}, not the 2 an unregistered --only ends with: ${JSON.stringify(run.stderr.trim().slice(0, 200))}`);
      if (faults.length > 0) probes.push(`after a run: ${faults.join('; ')}`);
      if (said !== want) probes.push(`the run said ${JSON.stringify(said)} on stderr, not ${JSON.stringify(want)}`);
      if (kept.length !== 1 || named === null || !named.endsWith(join(temp, kept[0]))) probes.push(`--keep-temp kept [${kept.join(', ')}] and said ${JSON.stringify(named)}, not its one root, named`);
      if (run.stdout.includes('rigc-selftest-ty44')) probes.push('the run named a swept root on stdout, which is the same text whatever tmpdir() holds');
      if (run.status === 2 && faults.length === 0 && said === want && kept.length === 1) {
        read.push(
          `a run under --keep-temp removed the stale root alone — the root touched ${STALE_ROOT_AGE_HOURS - 1} h ago, ${OTHER}, the symlink of a root's name, ` +
            `the directory it points at and the file of a root's name all stayed — kept its own and said so on stderr ("${said.replace(temp, '<tmpdir>')}")`,
        );
      }
      // A later run over the same directory: the kept root is younger than the age, nothing is stale, and it says nothing.
      const later = spawnSync(process.execPath, ['selftest.ts', '--only', NO_SUITE], { cwd: import.meta.dir, encoding: 'utf8', env: childEnv(temp), maxBuffer: 64 * 1024 * 1024 });
      const spoke = later.stderr.split('\n').filter((line) => line.includes('rigc-selftest- root'));
      const after = judge(temp, kept).filter((fault) => !fault.startsWith('the root untouched'));
      const keptStays = kept.length === 1 && existsSync(join(temp, kept[0]));
      if (spoke.length > 0 || after.length > 0 || !keptStays) probes.push(`a later run with nothing stale said ${JSON.stringify(spoke)}, leaving [${after.join('; ')}]${keptStays ? '' : ' and the kept root gone'}`);
      else read.push('a later run left the kept root, younger than the age, and said nothing');
      // Once the kept root is older than the age, the sweep a later run calls removes it.
      if (kept.length === 1) {
        const at = new Date(Date.now() - ageMs - HOUR);
        utimesSync(join(temp, kept[0]), at, at);
        const swept = sweepStaleRoots(temp, Date.now(), ageMs);
        if (swept.removed.join(',') !== kept[0] || existsSync(join(temp, kept[0]))) probes.push(`the kept root, ${STALE_ROOT_AGE_HOURS + 1} h old, was not the one root the sweep removed: [${swept.removed.join(', ')}]`);
        else read.push(`then, ${STALE_ROOT_AGE_HOURS + 1} h old, it is removed`);
      }
    }
    // A `--unit` child given the same directory sweeps nothing.
    {
      const temp = plant();
      const io = mkdtempSync(join(harnessTemp(), 'rigc-ty44-unit-'));
      const spec: AllocateUnitSpec = { kind: 'ty40-allocate', megabytes: 0, label: 'ty44-unit' };
      writeFileSync(join(io, 'spec.json'), JSON.stringify(spec));
      const run = spawnSync(process.execPath, ['selftest.ts', '--unit', join(io, 'spec.json'), join(io, 'out.json')], { cwd: import.meta.dir, encoding: 'utf8', env: childEnv(temp) });
      const faults = judge(temp).filter((fault) => !fault.startsWith('the root untouched'));
      const stale = existsSync(join(temp, STALE, 'inside.txt'));
      if (run.status !== 0 || !existsSync(join(io, 'out.json'))) probes.push(`the --unit child exited ${String(run.status)} without its value: ${JSON.stringify(run.stderr.trim().slice(0, 200))}`);
      if (!stale || faults.length > 0) probes.push(`a --unit child swept: ${[...(stale ? [] : ['the stale root was removed']), ...faults].join('; ')}`);
      else if (run.status === 0) read.push('a --unit child left the stale root where it was');
    }
    // The sweep itself, in this process: what it reports removing is the stale root alone and the bytes of its one file.
    {
      const temp = plant();
      const swept = sweepStaleRoots(temp, Date.now(), ageMs);
      const faults = judge(temp);
      const bytes = Buffer.byteLength('planted by TY44\n');
      if (swept.removed.join(',') !== STALE || swept.bytes !== bytes || swept.failed.length > 0 || faults.length > 0) {
        probes.push(`the sweep reported removing [${swept.removed.join(', ')}] holding ${swept.bytes} byte(s) with [${swept.failed.join('; ')}] failed, leaving [${faults.join('; ')}], not ${STALE} holding ${bytes}`);
      } else read.push(`the sweep reports ${STALE} removed holding ${swept.bytes} bytes`);
    }
    // The plants, read by the same judge.
    for (const [how, ignoredAge, name, want] of [
      ['a sweep that ignores the age', 0, STALE_ROOT_NAME, `the root touched ${STALE_ROOT_AGE_HOURS - 1} h ago was removed`],
      ['a sweep that widens the name to every rigc- entry', ageMs, /^rigc-/, `${OTHER}, another prefix, was removed`],
    ] as const) {
      const temp = plant();
      sweepStaleRoots(temp, Date.now(), ignoredAge, name);
      const faults = judge(temp);
      const hit = faults.find((fault) => fault === want) ?? null;
      if (hit === null) probes.push(`${how} was read as [${faults.join('; ') || 'nothing'}]`);
      else read.push(`${how} is read: ${hit}`);
    }
    const held = probes.length === 0;
    say(
      'TY44_A_RUN_REMOVES_THE_ROOTS_KILLED_RUNS_LEFT_AND_NOTHING_YOUNGER_OR_OF_ANOTHER_NAME_AND_A_UNIT_REMOVES_NONE',
      held,
      probeDetail(held, probes, `in a tmpdir() of planted entries, ${STALE_ROOT_AGE_HOURS} h the line: ${read.join('; ')}`),
      'issue #1156: a run killed by a signal leaves its root and nothing ran to remove it, so every run now removes the ' +
        'roots no run has touched for longer than any run lasts — and only those, since a younger one may be a run in progress',
    );
  }

  // --- TY45: an argument no reader claims is refused by name before anything is made or swept (issue #1174) --
  // Each child is a whole selftest process in an empty TMPDIR of its own holding
  // one planted root older than the sweep's age: a refusal, or --help, must leave
  // it there (no sweep ran), make no root of its own and print no suite line.
  // 🔒 Every child carries `--only draw-order`, the cheapest suite, so a claim
  // pass that lets an argument through costs that child a second instead of
  // starting a whole run — on 2026-10-04 a plant started one on a shared
  // machine. Each plant runs one edited copy of this file beside a copy of
  // selftest/ and links to the rest of the tree. The arities and the near-miss
  // rule are held without a process; CONTRIBUTING.md's table is held to the
  // text `--help` prints.
  {
    const probes: string[] = [];
    const read: string[] = [];
    const ONLY_CHEAPEST = ['--only', 'draw-order'];
    const SUITE_LINE = 'CONTROL_A_DRAW_ORDER_TIMELINE_IS_GREEN';
    const STALE = 'rigc-selftest-ty45st';
    const ageMs = STALE_ROOT_AGE_HOURS * 3600 * 1000;
    const childEnv = (temp: string): Record<string, string> => {
      const env: Record<string, string> = {};
      for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'RIGC_KEEP_TEMP') env[key] = value;
      return { ...env, TMPDIR: temp, RIGC_JOBS: '' };
    };
    interface Ty45Run {
      status: number | null;
      stdout: string;
      stderr: string;
      /** `rigc-selftest-*` roots in the child's TMPDIR other than the planted stale one. */
      roots: string[];
      /** Whether the planted stale root is still there — false once a sweep ran. */
      staleKept: boolean;
    }
    const runChild = (cwd: string, args: readonly string[]): Ty45Run => {
      const temp = mkdtempSync(join(harnessTemp(), 'rigc-ty45-'));
      mkdirSync(join(temp, STALE));
      const at = new Date(Date.now() - ageMs - 3600 * 1000);
      utimesSync(join(temp, STALE), at, at);
      const run = spawnSync(process.execPath, ['selftest.ts', ...args], { cwd, encoding: 'utf8', env: childEnv(temp), maxBuffer: 64 * 1024 * 1024 });
      const roots = readdirSync(temp).filter((name) => name.startsWith('rigc-selftest-') && name !== STALE);
      return { status: run.status, stdout: run.stdout, stderr: run.stderr, roots, staleKept: existsSync(join(temp, STALE)) };
    };
    const table = flagTableText();
    const helpText = `${HELP_HEADER}\n${table}\n`;
    // What is wrong with a child that should have been refused for `named` saying `words`; empty when nothing is.
    const refusalFaults = (run: Ty45Run, named: string, words: string): string[] => {
      const faults: string[] = [];
      if (run.status !== 2) faults.push(`exit ${String(run.status)}, not 2`);
      if (run.stdout.includes(SUITE_LINE)) faults.push('it printed the draw-order suite line');
      else if (run.stdout !== '') faults.push(`it printed ${JSON.stringify(run.stdout.slice(0, 120))} on stdout`);
      const line = run.stderr.split('\n').find((text) => text.includes(named)) ?? null;
      if (line === null || !line.includes(words)) faults.push(`its stderr named ${named} as ${JSON.stringify(line)}, not with "${words}"`);
      if (!run.stderr.includes(table)) faults.push('its stderr does not carry the table');
      if (run.roots.length > 0) faults.push(`it made [${run.roots.join(', ')}]`);
      if (!run.staleKept) faults.push('the stale root was swept, so the sweep ran before the refusal');
      return faults;
    };
    const helpFaults = (run: Ty45Run): string[] => {
      const faults: string[] = [];
      if (run.status !== 0) faults.push(`exit ${String(run.status)}, not 0`);
      if (run.stdout.includes(SUITE_LINE)) faults.push('it printed the draw-order suite line');
      else if (run.stdout !== helpText) faults.push(`its stdout is ${JSON.stringify(run.stdout.slice(0, 120))}, not the table`);
      if (run.stderr !== '') faults.push(`it wrote ${JSON.stringify(run.stderr.slice(0, 120))} on stderr`);
      if (run.roots.length > 0) faults.push(`it made [${run.roots.join(', ')}]`);
      if (!run.staleKept) faults.push('the stale root was swept');
      return faults;
    };
    const POSITIVE = [...ONLY_CHEAPEST, '--jobs', '1'];
    const positiveFaults = (run: Ty45Run): string[] =>
      run.status === 2 && run.stdout.includes(SUITE_LINE) ? [] : [`exit ${String(run.status)} without the draw-order suite line: ${JSON.stringify(run.stderr.trim().split('\n')[0]?.slice(0, 200) ?? '')}`];
    const REFUSALS: ReadonlyArray<readonly [string, readonly string[], string, string]> = [
      ['an unknown flag', [...ONLY_CHEAPEST, '--ty45-bogus'], 'argument 3, "--ty45-bogus",', 'is not an argument this harness takes'],
      ['a near miss of a real flag', [...ONLY_CHEAPEST, '--job', '1'], 'argument 3, "--job",', 'one edit from --jobs'],
      ['a stray positional', ['ty45-stray', ...ONLY_CHEAPEST], 'argument 1, "ty45-stray",', 'is not an argument this harness takes'],
    ];
    // The live tree.
    for (const [how, args, named, words] of REFUSALS) {
      const faults = refusalFaults(runChild(import.meta.dir, args), named, words);
      if (faults.length > 0) probes.push(`${how} (${args.join(' ')}): ${faults.join('; ')}`);
      else read.push(`${how} -> exit 2 naming ${named.replace(/,$/, '')}`);
    }
    for (const spelling of ['--help', '-h']) {
      const faults = helpFaults(runChild(import.meta.dir, [...ONLY_CHEAPEST, spelling]));
      if (faults.length > 0) probes.push(`${spelling}: ${faults.join('; ')}`);
      else read.push(`${spelling} -> the table on stdout, exit 0`);
    }
    {
      const faults = positiveFaults(runChild(import.meta.dir, POSITIVE));
      if (faults.length > 0) probes.push(`the positive control (${POSITIVE.join(' ')}): ${faults.join('; ')}`);
      else read.push(`${POSITIVE.join(' ')} ran its suite`);
    }
    // Without a process: the arities, a repeat, and the near-miss rule's refusal to choose.
    for (const [argv, want] of [
      [['--merge', 'a.json', 'b.json', '--shards-base', '--memory-base-children', 'c.json'], ''],
      [['--merge', 'a.json', '--shards-base', 'x.json', 'y.json'], '5:y.json'],
      [['--unit', 'a.json', 'b.json', 'c.json'], '4:c.json'],
      [['--cuts', '--looks-like-a-flag'], ''],
      [['--memory-base', 'extra'], '2:extra'],
      [['--memory-base', '--memory-base'], '2:--memory-base(repeated)'],
    ] as const) {
      const got = unclaimedArguments(argv).map((entry) => `${entry.at}:${entry.argument}${entry.repeated ? '(repeated)' : ''}`).join(',');
      if (got !== want) probes.push(`${JSON.stringify(argv)} left ${JSON.stringify(got)} unclaimed, not ${JSON.stringify(want)}`);
    }
    {
      const twin: HarnessFlag[] = ['--abc', '--abd'].map((spelling) => ({ spelling, values: '', arity: 'none', environment: '', passedBy: 'caller', meaning: '' }));
      const both = unclaimedLine({ at: 1, argument: '--ab', repeated: false }, twin);
      // `--abcx` is one insertion from --abc and two edits from --abd; `--ab` is one deletion from each.
      const one = unclaimedLine({ at: 1, argument: '--abcx', repeated: false }, twin);
      if (both.includes('one edit')) probes.push(`an argument one edit from two rows was given one: ${JSON.stringify(both)}`);
      if (!one.endsWith('one edit from --abc')) probes.push(`an argument one edit from exactly one row was not given it: ${JSON.stringify(one)}`);
    }
    // CONTRIBUTING.md's copy, held to the text; the plant is the same file with one row's meaning edited.
    const MARKER = '<!-- selftest.ts flagTableText(): TY45 holds this block to `bun selftest.ts --help` -->';
    const contributingDrift = (text: string): string | null => {
      const at = text.indexOf(MARKER);
      if (at === -1) return `it has no line ${JSON.stringify(MARKER)}`;
      const block = /^```text\n([\s\S]*?)\n```$/m.exec(text.slice(at + MARKER.length));
      if (block === null) return 'no ```text block follows its marker';
      if (block[1] === table) return null;
      const theirs = block[1].split('\n');
      const ours = table.split('\n');
      const k = ours.findIndex((line, j) => theirs[j] !== line);
      const where = k === -1 ? ours.length : k;
      return `its line ${where + 1} reads ${JSON.stringify(theirs[where] ?? null)} where the table prints ${JSON.stringify(ours[where] ?? null)}`;
    };
    {
      const contributing = readFileSync(join(import.meta.dir, 'CONTRIBUTING.md'), 'utf8');
      const drift = contributingDrift(contributing);
      if (drift !== null) probes.push(`CONTRIBUTING.md's flag table drifted from flagTableText(): ${drift}`);
      else read.push(`CONTRIBUTING.md lists the ${HARNESS_FLAGS.length} rows as --help prints them`);
      const jobsRow = table.split('\n').find((line) => line.trimStart().startsWith('--jobs ')) ?? '';
      const planted = contributingDrift(contributing.replace(jobsRow, `${jobsRow} (planted)`));
      if (jobsRow === '' || planted === null || !planted.includes('(planted)')) probes.push(`a CONTRIBUTING.md whose --jobs row was edited read as ${JSON.stringify(planted)}`);
      else read.push(`its plant is read: ${planted.replace(/"[^"]*\(planted\)"/, '"…(planted)"').slice(0, 80)}…`);
    }
    // Copy the moved suite sources beside the edited runner so their relative imports start here.
    const source = readFileSync(join(import.meta.dir, 'selftest.ts'), 'utf8');
    const plantRun = (name: string, edit: (text: string) => string | null, args: readonly string[]): Ty45Run | string => {
      const edited = edit(source);
      if (edited === null || edited === source) return `the plant "${name}" found nothing to edit`;
      const dir = mkdtempSync(join(harnessTemp(), `rigc-ty45-${name}-`));
      const links: string[] = [];
      try {
        for (const entry of readdirSync(import.meta.dir).sort()) {
          if (entry === 'selftest.ts' || entry === 'selftest' || entry === '.git') continue;
          symlinkSync(join(import.meta.dir, entry), join(dir, entry));
          links.push(join(dir, entry));
        }
        cpSync(join(import.meta.dir, 'selftest'), join(dir, 'selftest'), { recursive: true });
        writeFileSync(join(dir, 'selftest.ts'), edited);
        return runChild(dir, args);
      } finally {
        // The links go before the root does, so nothing removing it ever walks into the tree.
        for (const link of links) rmSync(link, { force: true });
      }
    };
    // The needles are assembled, so this control's own text is not a second match.
    const once = (text: string, needle: string, replacement: string): string | null => (text.split(needle).length === 2 ? text.replace(needle, replacement) : null);
    {
      const claim = ['const unclaimed', 'unclaimedArguments(argv);'].join(' = ');
      const run = plantRun('lets-through', (text) => once(text, claim, 'const unclaimed: UnclaimedArgument[] = [];'), REFUSALS[0][1]);
      const faults = typeof run === 'string' ? [run] : refusalFaults(run, REFUSALS[0][2], REFUSALS[0][3]);
      if (!faults.includes('it printed the draw-order suite line')) probes.push(`a claim pass that claims everything was read as [${faults.join('; ') || 'nothing'}]`);
      else read.push('a claim pass that claims everything is read: the child printed the draw-order suite line');
    }
    for (const [name, edit, words] of [
      ['row-dropped', (text: string): string | null => {
        const row = /^ {2}\{ spelling: '--jobs', .*\n/m.exec(text);
        return row === null ? null : once(text, row[0], '');
      }, 'a reader reads --jobs, which HARNESS_FLAGS has no row for'],
      ['row-unread', (text: string): string | null =>
        once(text, ['const HARNESS_FLAGS: readonly HarnessFlag[]', '[\n'].join(' = '), `${['const HARNESS_FLAGS: readonly HarnessFlag[]', '[\n'].join(' = ')}  { spelling: '--ty45-unread', values: '', arity: 'none', environment: '', passedBy: 'caller', meaning: '' },\n`),
        'HARNESS_FLAGS has a row no reader reads: --ty45-unread'],
    ] as const) {
      const run = plantRun(name, edit, POSITIVE);
      const faults = typeof run === 'string' ? [run] : positiveFaults(run);
      const said = typeof run === 'string' ? '' : run.stderr;
      if (faults.length === 0 || !said.includes(words)) probes.push(`the plant "${name}" was read as [${faults.join('; ') || 'a green positive control'}] saying ${JSON.stringify(said.trim().split('\n')[0] ?? '')}`);
      else read.push(`the plant "${name}" fails the positive control: ${words}`);
    }
    const held = probes.length === 0;
    say(
      'TY45_AN_ARGUMENT_NO_READER_CLAIMS_IS_REFUSED_BY_NAME_BEFORE_ANYTHING_IS_MADE_OR_SWEPT_AND_HELP_PRINTS_THE_TABLE',
      held,
      probeDetail(held, probes, `each child under --only draw-order in a tmpdir() holding one stale root: ${read.join('; ')}`),
      'issue #1174: `bun selftest.ts --help` started a whole one-process run on a shared machine, because an argument no reader ' +
        'claimed was ignored and ignoring it meant "run everything"; every argument is now claimed by one table or refused by name',
    );
  }

  return bad;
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

function runVerdictSuppliersSuite(): number {
  console.log("\n── verdict suppliers: each moved assertion's lines over spine-core and over the model with the core (issue #1025) ──");
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const root = import.meta.dir;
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
      ...(ONLY === null ? codes.filter((code) => (c.measuredByCode.get(code) ?? 0) === 0).map((code) => `${code}: measured (PASS or FAIL on both sides) on 0 calls`) : []),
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
    const file = readFileSync(join(root, 'src', 'validate.ts'), 'utf8');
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
    writeFileSync(join(plantRoot, 'src', 'validate.ts'), "  check('A03_REGION_WIDTH_HEIGHT_FINITE', () => vfNoSuchBody(verdicts, facts));\n");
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
        `read off src/validate.ts alone the scans lose [${recovered.join(', ')}]; with each body put back where its check calls it, ` +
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
    const reportOrder = checkCallOrder(readFileSync(join(root, 'src', 'validate.ts'), 'utf8'));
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
        `the ${registry.length} row(s) stand in the order validate()'s check calls stand in (${reportOrder.length} codes read off src/validate.ts); ` +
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

// ---------------------------------------------------------------------------
// repack — a packed build repacked from its own output (issue #1169)
// ---------------------------------------------------------------------------



























// ---------------------------------------------------------------------------
// mesh-split — one authored mesh's pieces, proposed as one mesh each (issue #1414)
// ---------------------------------------------------------------------------












// ---------------------------------------------------------------------------
// seam — where two slots that meet stop meeting (issue #1456)
// ---------------------------------------------------------------------------

import { runDeformCoreSuite } from './selftest/suites/deform-core.ts';
import { runDeformReportSuite } from './selftest/suites/deform-report.ts';
import { runDeformTransformSuite } from './selftest/suites/deform-transform.ts';
import { runDeformWindingSuite } from './selftest/suites/deform-winding.ts';
import { runGeometryExportSuite } from './selftest/suites/geometry-export.ts';
import { runLeverSuite } from './selftest/suites/lever.ts';
import { runLoopSeamSuite } from './selftest/suites/loop-seam.ts';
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
import { type DocRecord, docSkinTable, docRecord, docBindings, docSkin, docRepathTwin } from './selftest/support/document-skin-probes.ts';
import { gateProbe } from './selftest/support/gate-probe.ts';
import { integerNamedBuilds } from './selftest/support/integer-name-probes.ts';
import { PROBE_BLOCK_ONLY_SKIN } from './selftest/support/timeline-pose-probes.ts';
import { turnRow, buildTurnRig } from './selftest/support/weighted-turn-probes.ts';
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
import { doubleFirstAtlasPageSize } from './selftest/support/atlas-page-probes.ts';
import {
  BLANK_LINE_LAYOUT_ONLY,
  type DocTimeline,
  docSlotTimelines,
  docKeys,
  ANIMATION_ROSTER_ONLY,
  docAnimationConstraints,
} from './selftest/support/document-timeline-probes.ts';
import { validateSourceWithBodies, assertionsBehindTheRoundTrip, subjectQuantifiedAssertions } from './selftest/support/validator-source-probes.ts';
import { type Artifacts, editJson } from './selftest/support/artifact-edits.ts';
import { physicsValue, strengthOnTheStabilityBound, oneStabilityLine } from './selftest/support/physics-stability-probes.ts';
import { runDrawOrderSuite } from './selftest/suites/draw-order.ts';
import { runKeyTimeSuite } from './selftest/suites/key-time.ts';
import { runEventSuite } from './selftest/suites/event.ts';
import { runConstraintAndDeformSuite } from './selftest/suites/constraint-deform.ts';
import { runHoldCurveSuite } from './selftest/suites/hold-curve.ts';
import { pathChainOf, runtimeCurveLengths } from './selftest/support/path-curve-probes.ts';
import { runPathAndSliderSuite } from './selftest/suites/path-slider.ts';
import { runEditorRoundtripSuite } from './selftest/suites/editor-roundtrip.ts';
import { runEmitHashesSuite } from './selftest/suites/emit-hashes.ts';
import { runSuite, type Mutant, type Suite } from './selftest/support/legacy-fixture-rows.ts';
import { runCutsSuite, type CutTable } from './selftest/suites/registered-cut.ts';
import { runCliSuite } from './selftest/suites/cli.ts';
import { runLauncherSuite } from './selftest/suites/bin-launcher.ts';
import { runEntryIn } from './selftest/support/entry-probes.ts';






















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
    const doc = shardDocument(tally, tally.shard, source, wall, megabytes(process.memoryUsage().rss), faults, exit);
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
      'refusal), + ' + n('slot-attribution') + ' slot-attribution ' +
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
