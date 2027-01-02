import {
  type ShardSpec,
  RunTally,
  type ShardDocument,
  shardDocument,
  shardVerdict,
  type GivenDocument,
  MergeRefusal,
  MergeReplay,
  originDurationFaults,
  replayFaults,
} from '../run-tally.ts';
import { tallyFaults } from '../tally-cases.ts';
import { reportCase } from '../../support/report.ts';

export type ShardSay = (name: string, ok: boolean, detail: string, why: string) => void;

export interface ShardMiniature {
  KEYS: readonly string[];
  SOURCE: string;
  miniature(opts: { shard?: ShardSpec; given?: GivenDocument[]; failing?: string; plan?: ReadonlyMap<string, number> }): { tally: RunTally; lines: string[]; called: string[]; refusal: string | null };
  end(t: RunTally): string[];
  document(run: { tally: RunTally }, spec: ShardSpec, file?: string, source?: string): GivenDocument;
  shardsOf(n: number, failing?: string, plan?: ReadonlyMap<string, number>): GivenDocument[];
  one: { tally: RunTally; lines: string[]; called: string[]; refusal: string | null };
  oneEnd: string[];
  omegaLine(lines: readonly string[]): string;
}

export function createShardMiniature(jobs: number): ShardMiniature {
  const JOBS = jobs;
  const KEYS = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'omega'];
  const SOURCE = 'miniature-source';
  const miniature = (opts: { shard?: ShardSpec; given?: GivenDocument[]; failing?: string; plan?: ReadonlyMap<string, number> }): { tally: RunTally; lines: string[]; called: string[]; refusal: string | null } => {
    const tally = new RunTally(null);
    tally.timed = true;
    if (opts.plan !== undefined) tally.plan = opts.plan;
    const left: string[] = [];
    tally.states = [
      {
        name: 'left',
        mark: () => left.length,
        since: (mark) => left.slice(mark as number),
        apply: (share) => void left.push(...(share as string[])),
      },
    ];
    if (opts.shard !== undefined) tally.shard = opts.shard;
    if (opts.given !== undefined) {
      tally.replay = new MergeReplay(opts.given);
      for (const doc of tally.replay.docs) tally.absorbOutside(doc.outside);
    }
    const lines: string[] = [];
    const called: string[] = [];
    let refusal: string | null = null;
    const real = console.log;
    console.log = (...args: unknown[]): void => {
      const line = args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' ');
      lines.push(line);
      tally.observe(line);
    };
    try {
      for (const key of KEYS) {
        tally.of(
          key,
          () => {
            called.push(key);
            console.log(`\n── ${key} ──`);
            if (key === 'omega') {
              return reportCase('PROBE_omega', left.join() === KEYS.slice(0, 5).join(), `the run left [${left.join(', ')}]`, 'an origin line');
            }
            left.push(key);
            return reportCase(`PROBE_${key}`, key !== opts.failing, `a detail line for ${key}`, 'an origin line');
          },
          { whole: key === 'omega' },
        );
      }
    } catch (err) {
      if (!(err instanceof MergeRefusal)) throw err;
      refusal = err.message;
    } finally {
      console.log = real;
    }
    return { tally, lines, called, refusal };
  };
  /** What a run ends on, with every figure off a clock or the allocator masked: the floor, the counts, the verdict. */
  const end = (t: RunTally): string[] => {
    const wall = performance.now() / 1000;
    const verdict = shardVerdict(t);
    return [
      ...tallyFaults(t.everyBlock, t.gutter, t.total, t.parts).map((f) => `floor: ${f}`),
      ...originDurationFaults(t, wall).map((f) => `floor: ${f}`),
      ...(t.replay === null ? [] : replayFaults(t.replay).map((f) => `floor: ${f}`)),
      `blocks: ${JSON.stringify(t.blocks)}`,
      `counts: ${t.blocks.map((block) => `${block.key}=${t.countOf(block.key)}`).join(' ')}`,
      `gutter: ${JSON.stringify([...t.gutter].sort())} over ${t.total} case line(s)`,
      `timed: ${[...t.seconds.keys()].join(' ')}; printed: ${[...t.printedSeconds.keys()].join(' ')}`,
      `verdict: ${verdict === null ? (t.failures > 0 ? 1 : 0) : verdict.code}`,
    ];
  };
  const document = (run: { tally: RunTally }, spec: ShardSpec, file = `shard-${spec.i}.json`, source = SOURCE): GivenDocument => {
    const verdict = shardVerdict(run.tally);
    const doc = shardDocument(run.tally, spec, source, performance.now() / 1000, 0, [], verdict?.code ?? 0, JOBS);
    return { file, doc: JSON.parse(JSON.stringify(doc)) as ShardDocument };
  };
  const shardsOf = (n: number, failing?: string, plan?: ReadonlyMap<string, number>): GivenDocument[] =>
    Array.from({ length: n }, (_, k) => document(miniature({ shard: { i: k + 1, n }, failing, plan }), { i: k + 1, n }));
  const one = miniature({});
  const oneEnd = end(one.tally);
  const omegaLine = (lines: readonly string[]): string => lines.find((line) => line.includes('PROBE_omega')) ?? 'no omega line';


  return { KEYS, SOURCE, miniature, end, document, shardsOf, one, oneEnd, omegaLine };
}
