import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { selftestPopulationFaults } from '../../scripts/selftest_population.ts';
import {
  mergedCeilingFaults,
  mergedChildrenBase,
  mergedRunLine,
  mergedTallyDocument,
  originDurationFaults,
  replayFaults,
  type RunTally,
  SHARDS_BASE_PATH,
  type ShardsBase,
  shardDocument,
  shardsBaseText,
  writtenChildren,
  childrenFiguresOf,
  childrenFiguresText,
} from './run-tally.ts';
import { tallyFaults } from './tally-cases.ts';
import {
  childrenCeiling,
  childrenHighWaterOf,
  heapGrowthHeading,
  heapGrowthLines,
  heaviestHeading,
  heaviestLines,
  highWaterOf,
  megabytes,
  MEMORY_BASE_PATH,
  memoryBaseText,
  memoryCeiling,
  memoryRowOf,
  memoryRuntimeName,
  readMemoryBase,
  rssGrowthHeading,
  rssGrowthLines,
  type MemoryBaseEntry,
} from './tally-resources.ts';

/** Write a shard tally document on every exit path of a `--shard` run. */
export function writeShardDocument(
  tally: RunTally,
  tallyOut: string | null,
  source: string,
  jobs: number,
  exit: number,
  faults: readonly string[],
  wall: number,
): void {
  if (tally.shard === null || tallyOut === null) return;
  const doc = shardDocument(tally, tally.shard, source, wall, megabytes(process.memoryUsage().rss), faults, exit, jobs);
  mkdirSync(dirname(tallyOut), { recursive: true });
  writeFileSync(tallyOut, `${JSON.stringify(doc)}\n`);
  console.log(`selftest: wrote ${tallyOut}: shard ${tally.shard.i}/${tally.shard.n}, ${doc.run.length} suite(s) run, exit ${exit}`);
}

/** Write a merged tally document on every exit path of a `--merge` run (issue #1249). */
export function writeMergedDocument(
  tally: RunTally,
  tallyOut: string | null,
  source: string,
  exit: number,
): void {
  if (tally.replay === null || tallyOut === null) return;
  const doc = mergedTallyDocument(tally, tally.replay, source, exit);
  mkdirSync(dirname(tallyOut), { recursive: true });
  writeFileSync(tallyOut, `${JSON.stringify(doc, null, 1)}\n`);
  console.log(`selftest: wrote ${tallyOut}: the merge of ${doc.shards.length} shard(s) at ${String(doc.commit)}, ${doc.suites.length} suite(s) over ${doc.cases} case line(s), exit ${exit}`);
}

/** Derive every floor fault before reading any verdict off the tally. */
export function collectFloorFaults(
  tally: RunTally,
  runnerDir: string,
  shard: { i: number; n: number } | null,
  wallSeconds: number,
): string[] {
  const floorFaults = [
    ...tallyFaults(tally.everyBlock, tally.gutter, tally.total, tally.parts),
    // Per process on a merge (issue #1116): each shard's suites against its own wall.
    ...originDurationFaults(tally, wallSeconds),
    ...(tally.replay === null ? [] : replayFaults(tally.replay)),
  ];
  if (shard === null && tally.skipped.length === 0) {
    // A full verdict accounts for the runner's actual registration and every
    // harness source it claims. A shard leaves this check to its merge.
    try {
      floorFaults.push(...selftestPopulationFaults(runnerDir, tally.registered));
    } catch (error) {
      floorFaults.push(error instanceof Error ? error.message : String(error));
    }
  }
  return floorFaults;
}

/** Print timing, RSS growth, heap growth, and the overall run summary line. */
export function printRunReport(tally: RunTally, wallSeconds: number): void {
  const timedSum = [...tally.seconds.values()].reduce((sum, s) => sum + s, 0);
  // Read once: the figure the run line prints is the figure the ceiling holds.
  const finalRss = megabytes(process.memoryUsage().rss);
  console.log(heaviestHeading(tally.seconds));
  for (const line of heaviestLines(tally.seconds)) console.log(line);
  console.log(rssGrowthHeading(tally.rss));
  for (const line of rssGrowthLines(tally.rss)) console.log(line);
  console.log(heapGrowthHeading(tally.rss));
  for (const line of heapGrowthLines(tally.rss)) console.log(line);
  console.log(
    tally.replay !== null
      ? mergedRunLine(tally, tally.replay, wallSeconds, finalRss)
      : `the run: ${wallSeconds.toFixed(1)} s of wall time, ${timedSum.toFixed(1)} s of it inside the ${tally.seconds.size} ` +
          `suite(s) timed and ${(wallSeconds - timedSum).toFixed(1)} s of harness overhead outside every suite; ` +
          `the process ended at rss ${finalRss} MB`,
  );
}

/** Report failing suites (naming each shard on `--merge`) and total failure count. */
export function printFailureReport(tally: RunTally, bad: number): void {
  const replay = tally.replay;
  if (replay !== null) {
    for (const block of tally.blocks) {
      const from = tally.origin.get(block.key) ?? -1;
      if (from === -1 || block.fails === 0) continue;
      const record = replay.docs[from].run.find((r) => r.block.key === block.key);
      console.error(`rigc selftest: ${replay.label(from)}'s suite "${block.key}" failed:`);
      for (const line of record?.failLines ?? []) console.error(`  ${line.trim()}`);
    }
  }
  console.error(`rigc selftest: ${bad} control(s) failed`);
}

export interface MemoryCeilingOptions {
  runnerDir: string;
  jobs: number;
  writeMemoryBase: boolean;
  writeShardsBase: string | null;
  writeChildrenBase: string | null;
  resetChildrenBase: boolean;
  writeMerged: (exit: number) => void;
}

/**
 * Enforce the memory ceiling on a green full run, or write the requested base
 * files (`--memory-base`, `--shards-base`, `--memory-base-children`).
 */
export function applyMemoryCeilingAndBases(tally: RunTally, opts: MemoryCeilingOptions): void {
  const memoryBase = readMemoryBase(opts.runnerDir);
  if (opts.writeMemoryBase) {
    const children = childrenHighWaterOf(tally.rss);
    // Issue #1490: against this runtime's row — the platform's and this Bun line's — and written as that row, every other kept.
    const write = writtenChildren(memoryRowOf(memoryBase, process.platform, Bun.version)?.children, childrenFiguresOf(tally.rss), opts.jobs, opts.resetChildrenBase);
    if (typeof write === 'string') {
      console.error(`rigc selftest: --memory-base refused: ${write}, so nothing is written`);
      process.exit(2);
    }
    const entry: MemoryBaseEntry = { highWater: highWaterOf(tally.rss), suites: tally.blocks.length, bun: Bun.version };
    if (write.children !== undefined) entry.children = write.children;
    writeFileSync(join(opts.runnerDir, MEMORY_BASE_PATH), memoryBaseText(memoryBase, process.platform, entry));
    console.log(
      `selftest: wrote ${MEMORY_BASE_PATH}'s ${memoryRuntimeName(process.platform, Bun.version)} row: high-water rss ${entry.highWater} MB over ${tally.blocks.length} suite(s), bun ${Bun.version}; ` +
        `children's figures ${write.said}` +
        (children === null
          ? write.children === undefined
            ? ', so the entry holds no children\'s figures and TY40 stays a SKIP'
            : ''
          : ` — this run's largest child was "${children.unit}", suite "${children.suite}"`),
    );
  } else if (tally.replay !== null) {
    // Every shard is a process with its own high-water (issue #1116).
    const merged = mergedCeilingFaults(tally, tally.replay, memoryBase);
    if (merged.faults.length > 0) {
      for (const fault of merged.faults) console.error(`rigc selftest: ${fault}`);
      opts.writeMerged(1);
      process.exit(1);
    }
    console.log(`the memory ceiling, per process: ${merged.held.join('; ')}`);
    // Issue #1144: decided before either file is written, so a refused children's write leaves both unwritten.
    const childrenWrite = opts.writeChildrenBase === null ? null : mergedChildrenBase(tally, tally.replay, memoryBase, process.platform, opts.jobs, opts.resetChildrenBase);
    if (typeof childrenWrite === 'string') {
      console.error(`rigc selftest: --memory-base-children refused: ${childrenWrite}`);
      opts.writeMerged(2);
      process.exit(2);
    }
    // Issue #1128: the next deal's durations, off this merged run's own seconds — written, never typed.
    if (opts.writeShardsBase !== null) {
      const text = shardsBaseText(tally);
      const file = opts.writeShardsBase === '' ? join(opts.runnerDir, SHARDS_BASE_PATH) : opts.writeShardsBase;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
      console.log(`selftest: wrote ${opts.writeShardsBase === '' ? SHARDS_BASE_PATH : file}: ${(JSON.parse(text) as ShardsBase).suites.length} suite(s) the shards ran, off this merge's ${tally.replay.docs.length} shard document(s)`);
    }
    // Issue #1144: the children's half of this platform's memory base, off the shards' documents — written, never typed.
    if (opts.writeChildrenBase !== null && childrenWrite !== null) {
      const write = childrenWrite;
      const file = opts.writeChildrenBase === '' ? join(opts.runnerDir, MEMORY_BASE_PATH) : opts.writeChildrenBase;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, write.text);
      console.log(
        `selftest: wrote ${opts.writeChildrenBase === '' ? MEMORY_BASE_PATH : file}'s ${memoryRuntimeName(process.platform, Bun.version)} row: children's figures ${write.said} — this run's, ` +
          `${childrenFiguresText(write.run)}, each a suite's largest child over this merge's ${tally.replay.docs.length} shard document(s) and its own suites ` +
          `(the run's largest child: ${write.from}), written against ${MEMORY_BASE_PATH}'s; ` +
          `the parent's high-water, ${write.entry.highWater} MB, is left as the one-process run wrote it`,
      );
    }
  } else {
    // Issue #1490: held to this runtime's row; with none, both read 'no base' and `TY26`/`TY40` printed the HOLE.
    const row = memoryRowOf(memoryBase, process.platform, Bun.version);
    const runtime = memoryRuntimeName(process.platform, Bun.version);
    const ceiling = memoryCeiling(tally.rss, row, runtime);
    const childCeiling = childrenCeiling(tally.rss, row, runtime);
    if (ceiling.verdict === 'over' || childCeiling.verdict === 'over') {
      for (const fault of [...ceiling.faults, ...childCeiling.faults]) console.error(`rigc selftest: ${fault}`);
      process.exit(1);
    }
  }
}
