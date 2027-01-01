import type { SuiteBlock, SuitePart } from '../tally-cases.ts';
import type { SuiteRss } from '../tally-resources.ts';

// ---------------------------------------------------------------------------
// the run as n shards whose merge is the verdict (#1116)
// ---------------------------------------------------------------------------
//
// `--shard i/n` runs the suites dealt to shard `i` (the deal: issue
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

/** One shard of a sharded run (issue #1116): the `i`th of `n`, 1-based, as `--shard i/n` names it. */
export interface ShardSpec {
  i: number;
  n: number;
}

/** What suites leave in their process for later suites to read, and one suite's share of it as a shard carries it to the merge. */
export interface RunState {
  /** The key a shard's record stores this state's share under. */
  name: string;
  /** Where the state stands now, in memory only. */
  mark(): unknown;
  /** What it gained since `mark`, as JSON can carry it. */
  since(mark: unknown): unknown;
  /** One suite's share, added back in registration order. */
  apply(share: unknown): void;
}

/** One suite a shard ran, as its document carries it: the block the floor holds, and everything else the merge reads. */
export interface ShardRecord {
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
export interface ShardOutside {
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
export const SHARD_DOCUMENT_SPEC = 'selftest-shard/5';

/** A shard's tally document (`--tally-out`), the one thing `--merge` reads. */
export interface ShardDocument {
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

/** A document as given to `--merge`: the file it came from, and the document or why it is not one. */
export interface GivenDocument {
  file: string;
  doc: ShardDocument;
}
