import {
  type MemoryBase,
  childrenCeiling,
  childrenHeldText,
  durationFaults,
  highWaterOf,
  memoryCeiling,
  memoryRowOf,
  memoryRuntimeName,
} from '../tally-resources.ts';
import type { MergeReplay } from './merge-replay.ts';
import type { ShardDocument } from './shard-format.ts';
import type { RunTally } from './tally.ts';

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
