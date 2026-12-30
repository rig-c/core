import {
  VERDICT_GUTTER,
  QUIET_GUTTER,
  FAIL_GUTTER,
  gutterWord,
  caseName,
  isSectionHeader,
  type SuiteBlock,
  type SuiteReads,
  statedFailures,
  type SuitePart,
} from './tally-cases.ts';
import {
  type UnitPeak,
  DURATION_LINE,
  type SuiteRss,
  suiteChildren,
  readMemory,
  suiteMemory,
  durationLine,
  printedMemory,
  durationFaults,
  MEMORY_BASE_PATH,
  type ChildrenFigures,
  type MemoryBaseEntry,
  type MemoryBase,
  memoryRuntimeName,
  memoryRowOf,
  memoryBaseText,
  highWaterOf,
  childrenHighWaterOf,
  childrenBySuite,
  childrenHeldText,
  childrenCeiling,
  memoryCeiling,
} from './tally-resources.ts';
import { ROOT } from '../support/root.ts';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { MERGED_TALLY_SPEC, treeHead, selftestSourceDigest, type MergedTally } from '../../scripts/prepublish_gate.ts';

/** One shard of a sharded run (issue #1116): the `i`th of `n`, 1-based, as `--shard i/n` names it. */
export interface ShardSpec {
  i: number;
  n: number;
}


/** Every child this process measured, in the order it measured them — appended by `inParallel`, read by `RunTally.of` (issue #1143). */
export const UNIT_PEAKS_TAKEN: UnitPeak[] = [];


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

/** The run counting its own suites, off the lines they print. */
export class RunTally {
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
export const SHARDS_BASE_PATH = 'tools/selftest_shards.base.json';
/** The base document's format word. */
export const SHARDS_BASE_SPEC = 'selftest-shards/1';

/** Per suite a shard ran in the merged run that wrote it, its seconds — in registration order. */
export interface ShardsBase {
  spec: string;
  suites: Array<{ suite: string; seconds: number }>;
}

/** The base as it is on disk, or `null` with no file; a file that is not a base throws, by name. */
export function readShardsBase(root: string): ShardsBase | null {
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
export function shardPlan(base: ShardsBase | null, n: number): Map<string, number> {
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
export function shardOwner(plan: ReadonlyMap<string, number>, index: number, key: string, n: number): number {
  return plan.get(key) ?? (index % n) + 1;
}

/** The base a merged run writes: every suite a shard ran, in registration order, its seconds to the tenth. */
export function shardsBaseText(t: RunTally): string {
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

/** This checkout's commit, asked of git once and only by a process that writes a tally document (issue #1249). */
let treeCommitRead: { sha: string | null } | null = null;
function treeCommit(): string | null {
  treeCommitRead ??= { sha: treeHead(ROOT) };
  return treeCommitRead.sha;
}

/** Digest of the harness as it is on disk, compared by every shard and its merge. */
export function selftestSource(): string {
  return selftestSourceDigest(ROOT);
}

/** A shard's document, off the tally that ran it. */
export function shardDocument(
  tally: RunTally,
  shard: ShardSpec,
  source: string,
  wallSeconds: number,
  finalRss: number,
  floorFaults: readonly string[],
  exit: number,
  jobs: number,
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
    jobs,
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
export function mergedTallyDocument(tally: RunTally, replay: MergeReplay, source: string, exit: number): MergedTally {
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
export function shardVerdict(tally: RunTally): RunVerdict | null {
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
export interface GivenDocument {
  file: string;
  doc: ShardDocument;
}

/** Each file read as a shard document, and a refusal by name for every one that is not. */
export function readShardDocuments(files: readonly string[]): { given: GivenDocument[]; refusals: string[] } {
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
export function mergeRefusals(given: readonly GivenDocument[], source: string): string[] {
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
export class MergeRefusal extends Error {}

/**
 * The shard documents a merged tally replays (issue #1116), checked by
 * `mergeRefusals` first. `expect` is asked once per `tally.of`, in order, and
 * answers with the record of the shard that ran the suite — or `null` for a
 * suite that reads the whole run, which the merge calls itself.
 */
export class MergeReplay {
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
export function originDurationFaults(t: RunTally, wallNow: number): string[] {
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
export function replayFaults(replay: MergeReplay): string[] {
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
export function wallSoFar(t: RunTally, wallNow: number): number {
  return (t.replay?.docs ?? []).reduce((sum, doc) => sum + doc.wallSeconds, wallNow);
}

/**
 * The merged run's line in place of `the run: …` (issue #1116): the longest
 * shard's wall — what the run took, with the shards side by side — the walls
 * summed over every process, and the memory as each shard's own process held
 * it, since there is no one process to have ended anywhere.
 */
export function mergedRunLine(t: RunTally, replay: MergeReplay, mergeWall: number, mergeRss: number): string {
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
export function mergedCeilingFaults(t: RunTally, replay: MergeReplay, base: MemoryBase | null): { faults: string[]; held: string[] } {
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
export interface ChildrenWrite {
  children: ChildrenFigures | undefined;
  /** Which figures were kept, added or moved, with this run's beside each — `kept core 587 MB (this run 650 MB), … at --jobs 4`. */
  said: string;
}

/** `core 587 MB, packer 389 MB` — figures in suite order, which is the order every writer writes them in. */
export function childrenFiguresText(suites: Readonly<Record<string, number>>): string {
  return Object.keys(suites)
    .sort()
    .map((suite) => `${suite} ${suites[suite]} MB`)
    .join(', ');
}

/** The same figures with their keys in order, so a written document does not depend on the order a run measured its suites in. */
export function sortedFigures(suites: Readonly<Record<string, number>>): Record<string, number> {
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
export function writtenChildren(tracked: ChildrenFigures | undefined, run: Readonly<Record<string, number>>, jobs: number, reset: boolean): ChildrenWrite | string {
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
export function childrenFiguresOf(rss: ReadonlyMap<string, SuiteRss>): Record<string, number> {
  return Object.fromEntries(childrenBySuite(rss).map((c) => [c.suite, c.highWater]));
}

/** What `--memory-base-children` writes: the whole base document, and the line that says what was written. */
export interface ChildrenBaseWrite {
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
export function mergedChildrenBase(t: RunTally, replay: MergeReplay, base: MemoryBase | null, platform: string, mergeJobs: number, reset = false, bunVersion = Bun.version): ChildrenBaseWrite | string {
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
export function onlyRefusal(tally: RunTally): RunVerdict | null {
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
export function partialVerdict(tally: RunTally): RunVerdict | null {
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
