import {
  MEMORY_BASE_PATH,
  type ChildrenFigures,
  type MemoryBase,
  type MemoryBaseEntry,
  type SuiteRss,
  childrenBySuite,
  childrenHighWaterOf,
  memoryBaseText,
  memoryRowOf,
  memoryRuntimeName,
} from '../tally-resources.ts';
import { replayFaults, type MergeReplay } from './merge-replay.ts';
import type { RunTally } from './tally.ts';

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
