import type { SuiteBlock } from '../tally-cases.ts';

/**
 * One measured child of the run (issue #1143): its label and its peak, as
 * `inParallel` took them. `UNIT_PEAKS_TAKEN` holds every one in the order the
 * run took them, and `RunTally.of` reads the ones a suite's call added — which
 * is how the suite line names its heaviest unit with no call site having to
 * remember to report one.
 */
export interface UnitPeak {
  label: string;
  peakBytes: number;
  /** The factor the raw `maxRSS` was multiplied by, as the driver's calibration read it. */
  scale: 1 | 1024;
  seconds: number;
}

/**
 * The line a timed tally prints after each suite it called (issue #1116), and
 * the pattern `observe` reads it back with.
 *
 * Lower-case `suite` at the two-space indent on purpose: `gutterWord` reads an
 * upper-case word there as a case line, so this line can never be counted as
 * one, and `TY23` holds that it is not.
 */
export const DURATION_LINE =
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
export interface SuiteRss {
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
export interface SuiteChildren {
  highWater: number;
  unit: string;
}

/** The heaviest of the children a suite's call measured, or `undefined` with none (issue #1143). The first measured wins a tie, so one run names one unit. */
export function suiteChildren(peaks: readonly UnitPeak[]): SuiteChildren | undefined {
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
 * the collection has not yet released (see `SuiteRss`); the miniatures the runner drives
 * a tally over do not, because a forced collection per probe suite would cost
 * the run seconds for figures nobody reads.
 */
export function readMemory(collect: boolean): MemoryReading {
  if (collect) Bun.gc(true);
  const usage = process.memoryUsage();
  return { rss: usage.rss, heapUsed: usage.heapUsed, external: usage.external };
}

/** The figures one suite's line prints, off the two readings around its call. */
export function suiteMemory(before: MemoryReading, after: MemoryReading): SuiteRss {
  return {
    after: megabytes(after.rss),
    delta: megabytes(after.rss) - megabytes(before.rss),
    heap: megabytes(after.heapUsed),
    heapDelta: megabytes(after.heapUsed) - megabytes(before.heapUsed),
    ext: megabytes(after.external),
  };
}

/** A signed whole-MB figure as the duration line prints it: `+3`, `-12`. */
export function signedMegabytes(value: number): string {
  return `${value < 0 ? '-' : '+'}${Math.abs(value)}`;
}

/** Bytes as whole megabytes — the unit a duration line prints its RSS in. */
export function megabytes(bytes: number): number {
  return Math.round(bytes / (1024 * 1024));
}

/**
 * One suite's duration line, in the shape `DURATION_LINE` reads: its cases,
 * its seconds, and the process's RSS after it with the suite's own change to
 * it (issue #1116 — the run's memory grows, and this is where it is read).
 */
export function durationLine(key: string, controls: number, seconds: number, rss: SuiteRss): string {
  const heap =
    rss.heap === undefined || rss.heapDelta === undefined || rss.ext === undefined
      ? ''
      : `, heap ${rss.heap} MB (${signedMegabytes(rss.heapDelta)} MB), ext ${rss.ext} MB`;
  const children = rss.children === undefined ? '' : `, children high-water ${rss.children.highWater} MB (${rss.children.unit})`;
  return `  suite ${key}: ${controls} case line(s), ${seconds.toFixed(1)} s, rss ${rss.after} MB (${signedMegabytes(rss.delta)} MB)${heap}${children}`;
}

/** The figures a duration line printed, read back off `DURATION_LINE`'s groups; `null` when it printed no RSS. */
export function printedMemory(match: RegExpExecArray): SuiteRss | null {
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
export function heaviestLines(seconds: ReadonlyMap<string, number>): string[] {
  const ranked = [...seconds].sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : a[0] < b[0] ? -1 : 1));
  const total = ranked.reduce((sum, [, s]) => sum + s, 0);
  return ranked
    .slice(0, HEAVIEST_SHOWN)
    .map(([key, s]) => `  ${s.toFixed(1).padStart(8)} s  ${(total > 0 ? (100 * s) / total : 0).toFixed(1).padStart(5)} %  ${key}`);
}

/** The heading over `heaviestLines`, naming how many it shows of how many were timed. */
export function heaviestHeading(seconds: ReadonlyMap<string, number>): string {
  return `the ${Math.min(HEAVIEST_SHOWN, seconds.size)} heaviest of the ${seconds.size} suite(s) timed, by seconds and share of their sum:`;
}

/**
 * The suites that grew the process most, largest growth first, each with the
 * RSS it left behind — the second table the run ends with. Ties break on the
 * key, as `heaviestLines`'s do.
 */
export function rssGrowthLines(rss: ReadonlyMap<string, SuiteRss>): string[] {
  const ranked = [...rss].sort((a, b) => (b[1].delta !== a[1].delta ? b[1].delta - a[1].delta : a[0] < b[0] ? -1 : 1));
  return ranked
    .slice(0, HEAVIEST_SHOWN)
    .map(([key, r]) => `  ${`${r.delta < 0 ? '-' : '+'}${Math.abs(r.delta)}`.padStart(8)} MB  ${String(r.after).padStart(6)} MB after  ${key}`);
}

/** The heading over `rssGrowthLines`. */
export function rssGrowthHeading(rss: ReadonlyMap<string, SuiteRss>): string {
  return `the ${Math.min(HEAVIEST_SHOWN, rss.size)} heaviest of the ${rss.size} suite(s) by RSS growth — the change across the suite, and the RSS it left:`;
}

/**
 * The suites that grew the live heap most, largest growth first, each with the
 * heap and the RSS it left (issue #1121) — the third table, and the one that
 * says what a suite KEPT: a suite high here and in the RSS table retains, one
 * high in the RSS table alone left pages with the allocator. Ties break on the
 * key, as the other two tables' do.
 */
export function heapGrowthLines(rss: ReadonlyMap<string, SuiteRss>): string[] {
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
export function heapGrowthHeading(rss: ReadonlyMap<string, SuiteRss>): string {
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
export function durationFaults(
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

