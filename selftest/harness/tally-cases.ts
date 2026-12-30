/**
 * The gutter words a case line reports under, and what each means to the tally.
 *
 * Measured rather than assumed: these are the only words the harness prints at a
 * two-space indent, and `TY07` refuses any other rather than counting past it.
 * `PASS` and `FAIL` are a case that looked at something; `SKIP` and `INFO` are a
 * suite saying it did not run, which is a HOLE and never a pass, so they are
 * seen and deliberately not counted. (`HOLE` itself is only ever printed in the
 * detail gutter, ten spaces in, so it is not listed here — a branch nothing
 * reaches is not a control.)
 */
export const VERDICT_GUTTER: readonly string[] = ['PASS', 'FAIL'];
export const QUIET_GUTTER: readonly string[] = ['SKIP', 'INFO'];
/**
 * The verdict word a FAILING case prints under, of the two in `VERDICT_GUTTER`.
 *
 * Named rather than spelled at the one place that needs the distinction, and
 * `TY01` holds it to the line `reportCase` actually emits — the same two-sided
 * reason the gutter scan itself is held there: a case line that moved to a
 * different word would take this count down without going red.
 */
export const FAIL_GUTTER = 'FAIL';

/** The gutter word a printed line reports under, or null when it is not a case line. */
export function gutterWord(line: string): string | null {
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
export function caseName(line: string): string | null {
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
export function codeOf(name: string): string | null {
  const match = /^([A-Za-z]+\d[A-Za-z0-9]*)_/.exec(name);
  return match === null ? null : match[1];
}

/**
 * One control's name, with the SUBJECT a parameterised suite appends removed.
 *
 * `IG00_THE_REBUILT_SKELETON_IS_THE_FILE_IT_WAS_READ_FROM[flex]` is ONE control
 * measured on one of twelve data, not twelve controls sharing a code, and the
 * bracket is how the harness already says so. Reading it as part of the name would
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
 * what every document that cites one of these writes down. Nothing in the harness
 * asserted it until #584: the tally counts case lines per suite and never looks
 * at what they are called, so `R01`, `P01`, `B01`, `PS01`, `T01`, `M24` and
 * thirty-two more named two controls each through a green run and an unmoved
 * summary.
 */
export function codeCollisions(blocks: readonly SuiteBlock[]): string[] {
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
 * table of exceptions to leave them alone — the table the harness exists to refuse.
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
export function prefixOpeningCollisions(blocks: readonly SuiteBlock[]): string[] {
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

/** True for the section header every suite opens with. */
export function isSectionHeader(line: string): boolean {
  return /^\n?── .+ ──$/.test(line);
}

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
