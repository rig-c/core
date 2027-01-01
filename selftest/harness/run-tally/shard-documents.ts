import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { MERGED_TALLY_SPEC, treeHead, selftestSourceDigest, type MergedTally } from '../../../scripts/prepublish_gate.ts';
import { ROOT } from '../../support/root.ts';
import { highWaterOf } from '../tally-resources.ts';
import type { MergeReplay } from './merge-replay.ts';
import { SHARD_DOCUMENT_SPEC, type GivenDocument, type ShardDocument, type ShardSpec } from './shard-format.ts';
import { SHARDS_BASE_SPEC } from './shard-plan.ts';
import type { RunTally } from './tally.ts';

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

/** The base a merged run writes: every suite a shard ran, in registration order, its seconds to the tenth. */
export function shardsBaseText(t: RunTally): string {
  const suites = t.blocks.filter((block) => (t.origin.get(block.key) ?? -1) !== -1).map((block) => ({ suite: block.key, seconds: Math.round((t.seconds.get(block.key) ?? 0) * 10) / 10 }));
  return `${JSON.stringify({ spec: SHARDS_BASE_SPEC, suites }, null, 2)}\n`;
}
