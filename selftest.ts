#!/usr/bin/env bun
import {
  type ShardSpec,
  UNIT_PEAKS_TAKEN,
  RunTally,
  type RunState,
  SHARDS_BASE_PATH,
  SHARDS_BASE_SPEC,
  type ShardsBase,
  readShardsBase,
  shardPlan,
  shardOwner,
  shardsBaseText,
  type ShardDocument,
  selftestSource,
  shardDocument,
  mergedTallyDocument,
  shardVerdict,
  type GivenDocument,
  readShardDocuments,
  mergeRefusals,
  MergeRefusal,
  MergeReplay,
  originDurationFaults,
  replayFaults,
  wallSoFar,
  mergedRunLine,
  mergedCeilingFaults,
  type ChildrenWrite,
  childrenFiguresText,
  sortedFigures,
  writtenChildren,
  childrenFiguresOf,
  type ChildrenBaseWrite,
  mergedChildrenBase,
  onlyRefusal,
  partialVerdict,
} from './selftest/harness/run-tally.ts';
import { checkTallyCases } from './selftest/harness/tally-controls.ts';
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
import { checkVerdictSuppliers } from './selftest/harness/verdict-suppliers.ts';
import { VERDICT_GUTTER, gutterWord, caseName, type SuiteBlock, tallyFaults } from './selftest/harness/tally-cases.ts';
import {
  type UnitPeak,
  DURATION_LINE,
  type SuiteRss,
  type SuiteChildren,
  suiteChildren,
  megabytes,
  durationLine,
  printedMemory,
  heaviestLines,
  heaviestHeading,
  rssGrowthLines,
  rssGrowthHeading,
  heapGrowthLines,
  heapGrowthHeading,
  durationFaults,
  MEMORY_BASE_PATH,
  MEMORY_BASE_SPEC,
  MEMORY_BASE_SPEC_V2,
  MEMORY_BASE_SPEC_V1,
  MEMORY_MARGIN,
  CHILDREN_MARGIN,
  childrenBound,
  TY40_PLANT_OVER_MB,
  TY40_PLANT_LIMIT_MB,
  type ChildrenFigures,
  type MemoryBaseEntry,
  type MemoryBaseRow,
  type MemoryBase,
  bunLineOf,
  memoryRowName,
  memoryRuntimeName,
  memoryRowOf,
  memoryRowHole,
  memoryHoleLines,
  readMemoryBase,
  parseMemoryBase,
  memoryBaseText,
  highWaterOf,
  childrenHighWaterOf,
  type SuiteChildrenHeld,
  childrenHeldText,
  childrenCeiling,
  memoryCeiling,
  ty26Verdict,
} from './selftest/harness/tally-resources.ts';
import { tempCensus, tempGrowth } from './selftest/support/temp-observation.ts';
import { EVAL_ARGV_SLOT } from './selftest/support/unit-eval-source.ts';
import { runIngestSuite } from './selftest/suites/ingest.ts';
import { type TallyHarnessSources } from './selftest/support/harness-sources.ts';
import { runPoseOracleSuite } from './selftest/suites/pose-oracle.ts';
import { runGenerationSuite } from './selftest/suites/generation.ts';
import { probeDetail, reportCase } from './selftest/support/report.ts';
import { SYSTEM_TEMP, configureHarnessTemp, harnessTemp } from './selftest/support/harness-temp.ts';
import { STALE_ROOT_AGE_HOURS, STALE_ROOT_NAME, sweepStaleRoots } from './selftest/support/stale-roots.ts';
import { SUPPLIERS, initializeSupplierJournal, type SupplierMark, type SupplierDelta } from './selftest/support/supplier-journal.ts';
import { initializeSeededDraws, SEEDED_DRAWS } from './selftest/support/seeded-draws.ts';
import { runSeededRandomSuite } from './selftest/suites/seeded-random.ts';
import { MUTANTS, ARTICULATED_MUTANTS, CONTAINED_MUTANTS } from './selftest/harness/fixture-mutants.ts';
import { initializeLegacyFixtures, OVERLAY, ARTICULATED, CONTAINED, optsForFixture } from './selftest/support/legacy-fixtures.ts';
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
// Dev-only — `selftest.ts` ships in no package. `typescript-api` is TypeScript
// 5.9, an alias in package.json: TypeScript 7, which `bun run typecheck` runs,
// exports no compiler API.
import ts from 'typescript-api';
import {
  PREPUBLISH_TALLY_VARIABLE,
  tallyDecision,
  selftestSourceDigest,
  treeOf,
  type MergedTally,
  type TallyTree,
  type TallyDecision,
} from './scripts/prepublish_gate.ts';
import { selftestPopulationFaults } from './scripts/selftest_population.ts';
import { type Fixture } from './fixtures/public.ts';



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

initializeSupplierJournal();



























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
import { CORE_CONSTRAINT_KINDS } from './src/core/index.ts';
// The core entry's Bézier evaluation (issue #1417), its own statement so CA12 lands as one hunk.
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

import { initializeCoreSuite, runCoreSuite, type CorpusCaseVerdict } from './selftest/suites/core.ts';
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

function runRunTallySuite(live: RunTally): number {
  console.log("\n── the run's own tally of itself (issue #439) ──");
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  checkTallyCases(live, import.meta.dir, say, {
    corpusCaseVerdict, corpusHoleLines, CORE_CORPUS_CASES, coreSuiteSourcePlant, coreCorpusReading, findTallySuiteFunction,
  });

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
      const doc = shardDocument(run.tally, spec, source, performance.now() / 1000, 0, [], verdict?.code ?? 0, JOBS);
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

function runVerdictSuppliersSuite(): number {
  return checkVerdictSuppliers(ONLY);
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
import { runCutsSuite, type CutTable } from './selftest/suites/registered-cut.ts';
import { runCliSuite } from './selftest/suites/cli.ts';
import { runLauncherSuite } from './selftest/suites/bin-launcher.ts';






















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
