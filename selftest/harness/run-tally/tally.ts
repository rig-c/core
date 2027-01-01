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
} from '../tally-cases.ts';

import {
  type UnitPeak,
  DURATION_LINE,
  type SuiteRss,
  suiteChildren,
  readMemory,
  suiteMemory,
  durationLine,
  printedMemory,
} from '../tally-resources.ts';
import type { MergeReplay } from './merge-replay.ts';
import type { RunState, ShardOutside, ShardRecord, ShardSpec } from './shard-format.ts';
import { SHARDS_BASE_PATH, shardOwner } from './shard-plan.ts';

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
