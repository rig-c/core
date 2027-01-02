import { QUIET_GUTTER, VERDICT_GUTTER } from './gutter.ts';

/** What one suite printed, counted off its own output rather than declared. */
export interface SuiteBlock {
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
 * hand-kept map the harness exists to refuse.
 */
export interface SuiteReads<T> {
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
export function statedFailures(value: unknown): number | null {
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
export interface SuitePart {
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
export function partFaults(blocks: readonly SuiteBlock[], parts: readonly SuitePart[]): string[] {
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
 * it was the one assertion in the harness nothing checked. The run's verdict is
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
 * NEITHER direction, or every green suite in the harness goes red — which is
 * most of what this function is ever asked about.
 */
export function returnedFaults(blocks: readonly SuiteBlock[]): string[] {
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
export function tallyFaults(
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
