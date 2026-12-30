import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SuiteBlock } from './tally-cases.ts';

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
function signedMegabytes(value: number): string {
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
 * The tracked base, relative to the checkout root — one row per platform and Bun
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
export const MEMORY_BASE_PATH = 'tools/selftest_memory.base.json';
/**
 * The base document's format word. `/3` since issue #1490: `rows`, one per
 * platform and Bun release line (`MemoryBaseRow`), where `/2` was keyed by
 * platform alone. `/2` since issue #1166: an entry's `children` is one figure
 * per suite (`ChildrenFigures`), where `/1` held one per platform. A `/2`
 * document reads as one row per entry, of that entry's own Bun's line, and is
 * written back as `/3`; a `/1` document's parent half reads as before, its
 * children's figure is not read, and `TY40` names it (`MEMORY_BASE_SPEC_V1`).
 */
export const MEMORY_BASE_SPEC = 'selftest-memory/3';
/** The format word from issue #1166 to #1490: one entry per platform, whatever Bun wrote it. Read as one row per entry, of its own Bun's line. */
export const MEMORY_BASE_SPEC_V2 = 'selftest-memory/2';
/** The format word before issue #1166: one children's figure per platform. Read for its parent half only. */
export const MEMORY_BASE_SPEC_V1 = 'selftest-memory/1';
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
export const MEMORY_MARGIN = 1.4;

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
export const CHILDREN_MARGIN = 1.5;

/** A suite's children's bound: its tracked figure × `CHILDREN_MARGIN`, in whole MB. */
export function childrenBound(figure: number): number {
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
export const TY40_PLANT_OVER_MB = 1;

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
export const TY40_PLANT_LIMIT_MB = 4096;

/**
 * A platform's children's figures (issue #1166): for each suite that measured
 * a child, its children's high-water in whole MB — the largest peak of any
 * child that suite started — and the one `--jobs` they were all read at,
 * because a `core` worker's share of the units is the batch over `jobs`.
 */
export interface ChildrenFigures {
  jobs: number;
  suites: Record<string, number>;
}

/**
 * One row's base: the high-water a green full run on its platform and its
 * Bun's release line reached (issue #1490 — one row per platform AND Bun
 * major.minor, where #1121 held one per platform).
 */
export interface MemoryBaseEntry {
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
export interface MemoryBaseRow {
  platform: string;
  /** `bunLineOf(entry.bun)`: the major.minor every Bun of that line is held to. */
  bunLine: string;
  entry: MemoryBaseEntry;
}

/** The base document: one row per platform and Bun release line (issue #1490). */
export interface MemoryBase {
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
export function bunLineOf(version: string): string | null {
  const m = /^(\d+)\.(\d+)(?=[.+-]|$)/.exec(version);
  return m === null ? null : `${Number(m[1])}.${Number(m[2])}`;
}

/** `linux on bun 1.4` — the name a row goes by in every line that reads one. */
export function memoryRowName(platform: string, bunLine: string): string {
  return `${platform} on bun ${bunLine}`;
}

/** The name of the row a runtime is held to: its platform and its Bun's line, or the version as given when it has none. */
export function memoryRuntimeName(platform: string, bunVersion: string): string {
  return memoryRowName(platform, bunLineOf(bunVersion) ?? bunVersion);
}

/**
 * The row a run on `platform` under Bun `bunVersion` is held to (issue
 * #1490): the one of that platform and that version's release line, or
 * `undefined` — never another line's row, and never another platform's.
 */
export function memoryRowOf(base: MemoryBase | null, platform: string, bunVersion: string): MemoryBaseEntry | undefined {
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
export function memoryRowHole(base: MemoryBase | null, platform: string, bunVersion: string): string | null {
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
export function memoryHoleLines(name: string, hole: string, rest = ''): [string, string] {
  return [`  SKIP  ${name}: no memory base for this runtime — a HOLE in this run, not a pass${rest === '' ? '' : `; ${rest}`}`, `          ⚠️ HOLE: ${hole}`];
}

/** The base as it is on disk, or `null` with no file; a file that is not a base throws, by name. */
export function readMemoryBase(root: string): MemoryBase | null {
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
export function parseMemoryBase(text: string): MemoryBase {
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
export function memoryBaseText(base: MemoryBase | null, platform: string, entry: MemoryBaseEntry): string {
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
export function highWaterOf(rss: ReadonlyMap<string, SuiteRss>): number {
  return Math.max(0, ...[...rss.values()].map((r) => r.after));
}

/** The run's children's high-water (issue #1143): the largest child any suite line stated, with its suite and unit, or `null` with none. Ties go to the first suite. */
export function childrenHighWaterOf(rss: ReadonlyMap<string, SuiteRss>): { highWater: number; suite: string; unit: string } | null {
  let top: { highWater: number; suite: string; unit: string } | null = null;
  for (const [suite, r] of rss) {
    if (r.children !== undefined && (top === null || r.children.highWater > top.highWater)) top = { highWater: r.children.highWater, suite, unit: r.children.unit };
  }
  return top;
}

/** One suite's children against its own figure (issue #1166): its heaviest child, and its bound — `null` when the base holds no figure for the suite. */
export interface SuiteChildrenHeld {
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
export function childrenBySuite(rss: ReadonlyMap<string, SuiteRss>): Array<{ suite: string; highWater: number; unit: string }> {
  return [...rss].flatMap(([suite, r]) => (r.children === undefined ? [] : [{ suite, highWater: r.children.highWater, unit: r.children.unit }]));
}

/** The command that moves a tracked children's figure (issue #1166) — the one spelling, on either writer. */
const CHILDREN_RESET_COMMAND =
  '`bun selftest.ts --merge <file>… --memory-base-children [<file>] --reset-children-base` over a green run\'s shard documents, ' +
  'or `bun selftest.ts --memory-base --reset-children-base` on a green one-process full run';

/** `suite N MB ≤ bound` for each suite, or `(no <platform> figure)` where the base holds none — the held line's words. */
export function childrenHeldText(suites: readonly SuiteChildrenHeld[], platform: string): string {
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
export function childrenCeiling(rss: ReadonlyMap<string, SuiteRss>, entry: MemoryBaseEntry | undefined, platform: string): ChildrenCeiling {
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
export function memoryCeiling(rss: ReadonlyMap<string, SuiteRss>, entry: MemoryBaseEntry | undefined, platform: string): MemoryCeiling {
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
export function ty26Verdict(base: MemoryBase | null, platform: string, bunVersion: string, sofar: number): { hole: string } | { hole: null; entry: MemoryBaseEntry; bound: number; probes: string[] } {
  const entry = memoryRowOf(base, platform, bunVersion);
  if (entry === undefined) return { hole: memoryRowHole(base, platform, bunVersion) ?? `no ${memoryRuntimeName(platform, bunVersion)} row` };
  const bound = Math.floor(entry.highWater * MEMORY_MARGIN);
  const probes =
    sofar <= bound
      ? []
      : [`the high-water so far is ${sofar} MB, over the ${memoryRuntimeName(platform, bunVersion)} bound of ${bound} MB (base high-water ${entry.highWater} MB on bun ${entry.bun} × ${MEMORY_MARGIN})`];
  return { hole: null, entry, bound, probes };
}
