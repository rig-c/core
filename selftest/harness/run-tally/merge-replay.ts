import { basename } from 'node:path';
import type { GivenDocument, ShardDocument, ShardRecord } from './shard-format.ts';

/**
 * Everything that keeps a set of shard documents from being ONE run, each by
 * name (issue #1116). Empty means: one document per shard of one `n`, written
 * by this `selftest.ts` over one registration list, together running every
 * suite exactly once — its own shard's — and leaving the whole-run readers to
 * the merge. Pure, so `TY29`–`TY31` drive it over miniature documents.
 */
export function mergeRefusals(given: readonly GivenDocument[], source: string): string[] {
  const refusals: string[] = [];
  if (given.length === 0) return ['no shard document was given, so there is nothing to merge'];
  const label = (g: GivenDocument): string => `${basename(g.file)} (shard ${g.doc.shard?.i}/${g.doc.shard?.n})`;
  const ns = [...new Set(given.map((g) => g.doc.shard?.n))];
  if (ns.length !== 1) {
    refusals.push(`the documents are shards of runs cut into different counts: ${given.map(label).join(', ')} — every shard of one run has the same n`);
    return refusals;
  }
  const n = ns[0];
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) return [`${label(given[0])} states no shard count`];
  const byShard = new Map<number, GivenDocument[]>();
  for (const g of given) byShard.set(g.doc.shard.i, [...(byShard.get(g.doc.shard.i) ?? []), g]);
  for (const [i, docs] of [...byShard].sort(([a], [b]) => a - b)) {
    if (i < 1 || i > n) refusals.push(`${label(docs[0])} names a shard outside 1..${n}`);
    if (docs.length > 1) refusals.push(`shard ${i}/${n} was given ${docs.length} times: ${docs.map((g) => basename(g.file)).join(', ')} — a suite it ran would be counted once per copy`);
  }
  for (let i = 1; i <= n; i++) {
    if (!byShard.has(i)) refusals.push(`shard ${i}/${n} is missing: no document was given for it, so the suites it runs were measured by nothing`);
  }
  // Issue #1249: one commit as well as one selftest.ts — a tree is more than its selftest, and the merged document states the commit.
  const commits = [...new Set(given.map((g) => g.doc.commit ?? null))];
  if (commits.length > 1) {
    refusals.push(
      `the documents were written at ${commits.length} commits: ${given.map((g) => `${label(g)} at ${String(g.doc.commit ?? null).slice(0, 12)}`).join(', ')} — shards of two commits are two runs`,
    );
  }
  for (const g of given) {
    if (g.doc.source !== source) {
      refusals.push(`${label(g)} was written with selftest sources whose sha256 digest is ${String(g.doc.source).slice(0, 12)}…, and this one's is ${source.slice(0, 12)}… — shards of two trees are two runs`);
    }
  }
  const first = given[0];
  for (const g of given.slice(1)) {
    const a = first.doc.registered;
    const b = g.doc.registered;
    if (a.join('\n') !== b.join('\n')) {
      const at = a.findIndex((key, k) => key !== b[k]);
      const k = at === -1 ? Math.min(a.length, b.length) : at;
      refusals.push(
        `${label(first)} registers ${a.length} suite(s) and ${label(g)} ${b.length}; they first differ at registration index ${k}: ` +
          `${JSON.stringify(a[k] ?? null)} against ${JSON.stringify(b[k] ?? null)}`,
      );
    }
    if (first.doc.merge.join('\n') !== g.doc.merge.join('\n')) {
      refusals.push(`${label(first)} leaves [${first.doc.merge.join(', ')}] to the merge and ${label(g)} [${g.doc.merge.join(', ')}]`);
    }
  }
  // The deal (issue #1128): read off the documents, held equal across them.
  for (const g of given) {
    const owners = g.doc.owners;
    if (!Array.isArray(owners) || owners.length !== g.doc.registered.length || owners.some((o) => !Number.isInteger(o) || o < 0 || o > n)) {
      refusals.push(`${label(g)} states no deal of its ${g.doc.registered.length} registration(s) to shards 1..${n} — write it again with this selftest.ts`);
    }
  }
  if (refusals.length > 0) return refusals;
  for (const g of given.slice(1)) {
    const k = first.doc.owners.findIndex((owner, at) => owner !== g.doc.owners[at]);
    if (k !== -1) {
      refusals.push(
        `${label(first)} deals "${first.doc.registered[k]}" (registration index ${k}) to shard ${first.doc.owners[k]} and ${label(g)} to shard ${g.doc.owners[k]} — ` +
          `shards dealt from two durations bases can run a suite twice or not at all`,
      );
    }
  }
  if (refusals.length > 0) return refusals;
  const registered = first.doc.registered;
  const toMerge = new Set(first.doc.merge);
  for (const g of given) {
    const accounted = new Map<string, number>();
    for (const key of [...g.doc.run.map((r) => r.block.key), ...g.doc.others, ...g.doc.merge]) accounted.set(key, (accounted.get(key) ?? 0) + 1);
    for (const key of registered) {
      const times = accounted.get(key) ?? 0;
      if (times !== 1) refusals.push(`${label(g)} accounts for the suite "${key}" ${times} time(s) — as run, as another shard's, or as the merge's — where a shard accounts for each suite once`);
    }
    for (const record of g.doc.run) {
      if (registered[record.index] !== record.block.key) {
        refusals.push(`${label(g)} ran "${record.block.key}" under registration index ${record.index}, which is "${registered[record.index] ?? 'nothing'}"`);
      }
    }
  }
  registered.forEach((key, index) => {
    const runners = given.filter((g) => g.doc.run.some((r) => r.index === index));
    if (toMerge.has(key)) {
      for (const g of runners) refusals.push(`${label(g)} ran "${key}", which reads the whole run and is the merge's to run`);
      return;
    }
    const owner = first.doc.owners[index];
    if (runners.length === 0) {
      refusals.push(`the suite "${key}" (registration index ${index}) was run by no shard — it is shard ${owner}/${n}'s, and that document does not carry it`);
    } else if (runners.length > 1) {
      refusals.push(`the suite "${key}" (registration index ${index}) was run by ${runners.length} shards: ${runners.map(label).join(', ')} — it is shard ${owner}/${n}'s alone`);
    } else if (runners[0].doc.shard.i !== owner) {
      refusals.push(`the suite "${key}" (registration index ${index}) was run by ${label(runners[0])}; it is shard ${owner}/${n}'s`);
    }
  });
  return refusals;
}

/** What `--merge` refuses mid-replay — a registration this merge makes that the documents did not see. */
export class MergeRefusal extends Error {}

/**
 * The shard documents a merged tally replays (issue #1116), checked by
 * `mergeRefusals` first. `expect` is asked once per `tally.of`, in order, and
 * answers with the record of the shard that ran the suite — or `null` for a
 * suite that reads the whole run, which the merge calls itself.
 */
export class MergeReplay {
  readonly docs: ShardDocument[];
  readonly files: string[];
  private readonly toMerge: Set<string>;

  /** `exit`: refuse by printing and exiting 2, as `main` does; otherwise throw `MergeRefusal`, which the miniatures read. */
  constructor(given: readonly GivenDocument[], private readonly exit = false) {
    const ordered = [...given].sort((a, b) => a.doc.shard.i - b.doc.shard.i);
    this.docs = ordered.map((g) => g.doc);
    this.files = ordered.map((g) => g.file);
    this.toMerge = new Set(this.docs[0]?.merge ?? []);
  }

  /** A refusal, the way this replay was asked to make one. */
  refuse(message: string): never {
    if (this.exit) {
      console.error(`rigc selftest: --merge refused: ${message}`);
      process.exit(2);
    }
    throw new MergeRefusal(message);
  }

  get registered(): readonly string[] {
    return this.docs[0]?.registered ?? [];
  }

  /** The record of registration `index`, or `null` when the merge runs it; a registration the shards did not see is refused. */
  expect(index: number, key: string, whole: boolean): { record: ShardRecord; from: number } | null {
    const seen = this.registered[index];
    if (seen !== key) {
      this.refuse(
        `this merge registers "${key}" at registration index ${index}, where the shards registered ${JSON.stringify(seen ?? null)} — the documents were written by another registration list`,
      );
    }
    if (whole !== this.toMerge.has(key)) {
      this.refuse(
        whole
          ? `"${key}" reads the whole run here, and the shards ran it as one of theirs`
          : `"${key}" was left to the merge by the shards, and this merge registers it as a shard's`,
      );
    }
    if (whole) return null;
    // The shard the documents dealt it to (issue #1128); `docs` is ordered by shard, one each.
    const owner = this.docs[0]?.owners?.[index];
    if (owner === undefined || owner < 1 || owner > this.docs.length) this.refuse(`the suite "${key}" (registration index ${index}) is dealt to no shard by the documents`);
    const from = owner - 1;
    const record = this.docs[from].run.find((r) => r.index === index);
    if (record === undefined) this.refuse(`the suite "${key}" (registration index ${index}) is in no shard's record`);
    return { record, from };
  }

  /** `shard i/n` for document `from`. */
  label(from: number): string {
    const doc = this.docs[from];
    return `shard ${doc.shard.i}/${doc.shard.n}`;
  }
}

/**
 * What a merge holds of each shard beyond its suites (issue #1116): a shard
 * whose own floor faulted is no part of a verdict, and a shard whose exit
 * disagrees with its own record — red with no failure in it, or green over one
 * — is a document that does not describe the run that wrote it.
 */
export function replayFaults(replay: MergeReplay): string[] {
  const faults: string[] = [];
  replay.docs.forEach((doc, from) => {
    for (const fault of doc.floorFaults) faults.push(`${replay.label(from)} could not account for itself: ${fault}`);
    const failed = doc.run.reduce((sum, record) => sum + (record.block.returned ?? 0), 0);
    const expected = doc.floorFaults.length > 0 ? 2 : failed > 0 ? 1 : 2;
    if (doc.exit !== expected) {
      faults.push(`${replay.label(from)} exited ${doc.exit}, and its own record — ${failed} failure(s), ${doc.floorFaults.length} floor fault(s) — says ${expected}`);
    }
  });
  return faults;
}
