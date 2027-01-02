import {
  CHILDREN_MARGIN,
  MEMORY_BASE_PATH,
  MEMORY_MARGIN,
  type MemoryBase,
  type MemoryBaseEntry,
  childrenBound,
  memoryRowHole,
  memoryRowOf,
  memoryRuntimeName,
} from './base-format.ts';
import { type SuiteRss, signedMegabytes } from './formatting.ts';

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
