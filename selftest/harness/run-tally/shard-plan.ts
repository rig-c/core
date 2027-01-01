import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// the deal: which shard runs which suite (#1128)
// ---------------------------------------------------------------------------
//
// #1116 dealt suites by registration index modulo n, which put CI's two
// heaviest suites' shards at 344 and 364 s beside one of 45 s (n = 4). The deal
// is now longest-first bin packing over a tracked durations base — each suite,
// heaviest first, to the shard holding the least so far; ties by the base's
// order, which is registration order; equal loads to the lowest shard — and a
// suite the base has no entry for is dealt round-robin as before. The base is
// WRITTEN, by `--merge … --shards-base` off a merged run's own per-suite
// seconds, never typed: a typed duration is a guess wearing a measurement. The
// merge does not re-derive the deal — each shard's document carries the owner
// it dealt every suite to, the merge refuses documents that disagree, and it
// reads "every suite exactly once" off those owners and the records.

/** The durations base `--shard` deals from, relative to the checkout root. */
export const SHARDS_BASE_PATH = 'tools/selftest_shards.base.json';
/** The base document's format word. */
export const SHARDS_BASE_SPEC = 'selftest-shards/1';

/** Per suite a shard ran in the merged run that wrote it, its seconds — in registration order. */
export interface ShardsBase {
  spec: string;
  suites: Array<{ suite: string; seconds: number }>;
}

/** The base as it is on disk, or `null` with no file; a file that is not a base throws, by name. */
export function readShardsBase(root: string): ShardsBase | null {
  const path = join(root, SHARDS_BASE_PATH);
  if (!existsSync(path)) return null;
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<ShardsBase>;
  const again = 'write it again with `bun selftest.ts --merge <file>… --shards-base`';
  if (parsed.spec !== SHARDS_BASE_SPEC || !Array.isArray(parsed.suites)) throw new Error(`${SHARDS_BASE_PATH} is not a "${SHARDS_BASE_SPEC}" document; ${again}`);
  const seen = new Set<string>();
  for (const entry of parsed.suites) {
    if (typeof entry?.suite !== 'string' || typeof entry.seconds !== 'number' || !Number.isFinite(entry.seconds) || entry.seconds < 0) {
      throw new Error(`${SHARDS_BASE_PATH}: the entry ${JSON.stringify(entry)} is not a suite name with a duration of 0 seconds or more; ${again}`);
    }
    if (seen.has(entry.suite)) throw new Error(`${SHARDS_BASE_PATH} names the suite "${entry.suite}" twice; ${again}`);
    seen.add(entry.suite);
  }
  return { spec: parsed.spec, suites: parsed.suites };
}

/**
 * The deal over a base, for `n` shards: longest-first bin packing. Pure, so
 * `TY34` holds a stated base to a stated packing. Every entry of the base is
 * dealt — the caller never asks it of a suite the merge runs, because the base
 * is written without them.
 */
export function shardPlan(base: ShardsBase | null, n: number): Map<string, number> {
  const plan = new Map<string, number>();
  if (base === null) return plan;
  const load = new Array<number>(n).fill(0);
  const order = base.suites.map((entry, k) => ({ ...entry, k })).sort((a, b) => b.seconds - a.seconds || a.k - b.k);
  for (const entry of order) {
    let lightest = 0;
    for (let s = 1; s < n; s++) if (load[s] < load[lightest]) lightest = s;
    load[lightest] += entry.seconds;
    plan.set(entry.suite, lightest + 1);
  }
  return plan;
}

/** The 1-based shard a suite is dealt to: its entry in the plan, or round-robin by its 0-based registration index. */
export function shardOwner(plan: ReadonlyMap<string, number>, index: number, key: string, n: number): number {
  return plan.get(key) ?? (index % n) + 1;
}
