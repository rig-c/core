import {
  type ShardSpec,
  RunTally,
  SHARDS_BASE_SPEC,
  type ShardsBase,
  shardPlan,
  shardOwner,
  type ShardDocument,
  shardDocument,
  mergedTallyDocument,
  shardVerdict,
  type GivenDocument,
  mergeRefusals,
  MergeRefusal,
  MergeReplay,
  originDurationFaults,
  replayFaults,
  type ChildrenWrite,
  childrenFiguresText,
  sortedFigures,
  writtenChildren,
  type ChildrenBaseWrite,
  mergedChildrenBase,
} from './run-tally.ts';
import { tallyFaults } from './tally-cases.ts';
import {
  type SuiteChildren,
  MEMORY_BASE_SPEC,
  type ChildrenFigures,
  type MemoryBaseEntry,
  type MemoryBaseRow,
  type MemoryBase,
  bunLineOf,
  memoryRuntimeName,
  memoryRowOf,
  parseMemoryBase,
} from './tally-resources.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { buildRootIn } from '../support/omission-builds.ts';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, relative } from 'node:path';
import {
  PREPUBLISH_TALLY_VARIABLE,
  tallyDecision,
  selftestSourceDigest,
  treeOf,
  type MergedTally,
  type TallyTree,
  type TallyDecision,
} from '../../scripts/prepublish_gate.ts';
import { ROOT } from '../support/root.ts';
import { type RunUnits, type ParallelUnit, type UnitResult } from './unit-probe.ts';

export function checkTallyShards(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { JOBS, parseShardSpec, parseJobs, inParallel }: {
    JOBS: number;
    parseShardSpec(value: string): ShardSpec | string;
    parseJobs(value: string): number | string;
    inParallel: RunUnits;
  },
): void {
  // --- TY27–TY31: the run as n shards whose merge is the verdict (#1116) ----
  //
  // Driven through real tallies with `console.log` routed into them, the way
  // `main` routes it, over a miniature of six suites: five that each leave one
  // entry in a run state and print one case, and `omega`, which reads the whole
  // run — the state every suite before it left — and so is the merge's. Each
  // shard's document is the one `shardDocument` writes, and the merge replays
  // them through the same `RunTally.of` the live merge does.
  {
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

    // --- TY27: a shard runs exactly its own indices and exits 2 when green ----
    {
      const probes: string[] = [];
      const n = 3;
      for (let i = 1; i <= n; i++) {
        const run = miniature({ shard: { i, n } });
        const own = KEYS.filter((key, index) => key !== 'omega' && index % n === i - 1);
        if (run.called.join() !== own.join()) probes.push(`shard ${i}/${n} called [${run.called.join(', ')}] where its indices are [${own.join(', ')}]`);
        for (const key of KEYS.filter((k) => !own.includes(k))) {
          if (!run.lines.some((line) => line.startsWith(`  SKIP  ${key}: not run — --shard`))) probes.push(`shard ${i}/${n} printed no "SKIP  ${key}: not run — --shard" line`);
        }
        const floor = end(run.tally).filter((line) => line.startsWith('floor: '));
        if (floor.length > 0) probes.push(`shard ${i}/${n}'s floor faulted: ${floor.join('; ')}`);
        const verdict = shardVerdict(run.tally);
        if (verdict?.code !== 2 || !verdict.lines[verdict.lines.length - 1].includes(`SHARD ${i}/${n} — not a verdict`)) {
          probes.push(`shard ${i}/${n} would end with exit ${verdict?.code ?? 'none'} on ${verdict?.lines.join(' | ') ?? 'nothing'}`);
        }
        if (!run.tally.leftToMerge.includes('omega') || run.called.includes('omega')) probes.push(`shard ${i}/${n} did not leave omega, the whole-run reader, to the merge`);
      }
      const refused = ['0/3', '4/3', '1/0', '1.5/3', '+1/3', '1/3/2', ' 1/3', '', '3'];
      for (const value of refused) if (typeof parseShardSpec(value) !== 'string') probes.push(`--shard ${JSON.stringify(value)} was accepted`);
      const accepted = parseShardSpec('3/3');
      if (typeof accepted === 'string' || accepted.i !== 3 || accepted.n !== 3) probes.push(`--shard 3/3 was refused: ${String(accepted)}`);
      const held = probes.length === 0;
      say(
        'TY27_A_SHARD_RUNS_EXACTLY_ITS_OWN_REGISTRATION_INDICES_LEAVES_THE_WHOLE_RUN_READERS_TO_THE_MERGE_AND_EXITS_2_WHEN_GREEN',
        held,
        probeDetail(
          held,
          probes,
          `over [${KEYS.join(', ')}] each of 3 shards called exactly the suites whose index is i − 1 modulo 3, printed one SKIP for every other ` +
            `suite and for omega, which reads the whole run, kept a clean floor and ends with exit 2 on a line saying it is one shard; ` +
            `--shard refuses ${refused.map((v) => JSON.stringify(v)).join(', ')} by name and accepts "3/3"`,
        ),
        'issue #1116: a shard is a true statement about its suites and none about the tree, so it ends like --only; and a suite ' +
          "that reads every earlier suite's state would read a shard's share of it and print a verdict about part of the run",
      );
    }

    // --- TY28: the merge of 1 shard and of 3 is the one-process run ----------
    {
      const probes: string[] = [];
      for (const n of [1, 3]) {
        const given = shardsOf(n);
        const refusals = mergeRefusals(given, SOURCE);
        if (refusals.length > 0) {
          probes.push(`n = ${n}: the merge refused its own shards: ${refusals.join('; ')}`);
          continue;
        }
        const merged = miniature({ given });
        if (merged.refusal !== null) probes.push(`n = ${n}: the replay refused: ${merged.refusal}`);
        const mergedEnd = end(merged.tally);
        oneEnd.forEach((line, k) => {
          if (mergedEnd[k] !== line) probes.push(`n = ${n}: line ${k + 1} of the end reads ${JSON.stringify(mergedEnd[k] ?? null)} where the one-process run's reads ${JSON.stringify(line)}`);
        });
        if (mergedEnd.length !== oneEnd.length) probes.push(`n = ${n}: the end is ${mergedEnd.length} line(s) and the one-process run's ${oneEnd.length}`);
        if (merged.called.join() !== 'omega') probes.push(`n = ${n}: the merge called [${merged.called.join(', ')}] where it calls only omega`);
        if (omegaLine(merged.lines) !== omegaLine(one.lines)) probes.push(`n = ${n}: omega read ${omegaLine(merged.lines)} where one process reads ${omegaLine(one.lines)}`);
      }
      const held = probes.length === 0;
      say(
        'TY28_THE_MERGE_OF_ONE_SHARD_AND_OF_THREE_ENDS_LINE_FOR_LINE_AS_THE_ONE_PROCESS_RUN',
        held,
        probeDetail(
          held,
          probes,
          `the merges of n = 1 and n = 3 documents end on the ${oneEnd.length} line(s) the one-process run ends on — the floor, every block, ` +
            "every count, the gutter, which suites were timed and printed, and the verdict — with the clock's figures the only " +
            `difference, and omega, run by the merge after every shard's share of the run state, reads ${omegaLine(one.lines).trim()}`,
        ),
        'issue #1116: the merge is the verdict only if it is the one-process run read off n processes, so the floor and the summary ' +
          'are that run\'s own code over the replayed numbers rather than a second summary kept in step with it',
      );
    }

    // --- TY29: a merge missing a shard, or given one twice, is refused -------
    {
      const three = shardsOf(3);
      const otherList = (): GivenDocument[] => {
        const forged = shardsOf(3);
        forged[1] = { ...forged[1], doc: { ...forged[1].doc, registered: forged[1].doc.registered.map((key) => (key === 'gamma' ? 'gamma2' : key)) } };
        return forged;
      };
      const cases: Array<[string, GivenDocument[], string]> = [
        ['shard 2 of 3 missing', [three[0], three[2]], 'shard 2/3 is missing'],
        ['shard 1 given twice', [three[0], { ...three[0], file: 'copy.json' }, three[1], three[2]], 'shard 1/3 was given 2 times'],
        ['a shard of another count', [three[0], three[1], shardsOf(4)[2]], 'different counts'],
        ['another registration list', otherList(), 'first differ at registration index 2'],
        ['another selftest.ts', [three[0], { ...three[1], doc: { ...three[1].doc, source: 'another-source' } }, three[2]], 'sha256'],
      ];
      const probes: string[] = [];
      const read: string[] = [];
      for (const [what, given, words] of cases) {
        const refusals = mergeRefusals(given, SOURCE);
        if (!refusals.some((r) => r.includes(words))) probes.push(`${what}: refused as [${refusals.join('; ') || 'nothing'}], not by "${words}"`);
        else read.push(`${what} -> ${refusals.find((r) => r.includes(words))}`);
      }
      if (mergeRefusals(three, SOURCE).length > 0) probes.push(`the three shards themselves were refused: ${mergeRefusals(three, SOURCE).join('; ')}`);
      const held = probes.length === 0;
      say(
        'TY29_A_MERGE_MISSING_A_SHARD_GIVEN_ONE_TWICE_OR_MIXING_RUNS_IS_REFUSED_BY_NAME',
        held,
        probeDetail(held, probes, `${read.join('; ')}; the three shards of one run are accepted`),
        "issue #1116: a merge is the verdict only over one run's shards each once — a missing shard is suites measured by nothing, a " +
          'duplicate counts its suites twice, and shards of two runs or two trees are two verdicts added together',
      );
    }

    // --- TY30: a merge of a red shard is red ---------------------------------
    {
      const given = shardsOf(3, 'beta');
      const merged = miniature({ given });
      const mergedEnd = end(merged.tally);
      const red = given[1].doc;
      const probes = [
        ...(red.exit === 1 ? [] : [`the shard that ran beta wrote exit ${red.exit}, not 1`]),
        ...(red.run.some((r) => r.failLines.some((line) => line.startsWith('  FAIL  PROBE_beta'))) ? [] : ["the shard's document does not carry beta's FAIL line"]),
        ...(mergeRefusals(given, SOURCE).length === 0 ? [] : [`a red shard was refused rather than merged: ${mergeRefusals(given, SOURCE).join('; ')}`]),
        ...(merged.tally.failures === 1 ? [] : [`the merge counts ${merged.tally.failures} failure(s), not 1`]),
        ...(mergedEnd.includes('verdict: 1') ? [] : [`the merge ends on ${mergedEnd[mergedEnd.length - 1]}, not a red verdict`]),
        ...(mergedEnd.some((line) => line.startsWith('floor: ')) ? [`the merge's floor faulted on a red shard: ${mergedEnd.filter((l) => l.startsWith('floor: ')).join('; ')}`] : []),
      ];
      // The exit a shard wrote is held to its own record: a document claiming green over a failure is named.
      const forged = shardsOf(3, 'beta');
      forged[1] = { ...forged[1], doc: { ...forged[1].doc, exit: 2 } };
      const forgedFaults = replayFaults(new MergeReplay(forged));
      if (!forgedFaults.some((f) => f.includes('shard 2/3 exited 2') && f.includes('says 1'))) probes.push(`a red shard whose document says exit 2 is not named: ${forgedFaults.join('; ') || 'nothing'}`);
      const held = probes.length === 0;
      say(
        'TY30_A_MERGE_OF_A_RED_SHARD_IS_RED_AND_NAMES_ITS_FAIL_LINE',
        held,
        probeDetail(
          held,
          probes,
          `with PROBE_beta failing in shard 2/3 the shard wrote exit 1 and beta's FAIL line, the merge counts 1 failure and ends red with a ` +
            `clean floor, and the same document forged to exit 2 is named: ${forgedFaults[0] ?? 'nothing'}`,
        ),
        'issue #1116: a red found in one shard is a red in the whole, and the merge is where CI reads it, so it has to reach the merge ' +
          'by name rather than as a shard job somebody has to open',
      );
    }

    // --- TY31: a merge with a suite unrun is refused, and the plant is read ---
    {
      const unrun = (): GivenDocument[] => {
        const forged = shardsOf(3);
        const owner = forged[1].doc;
        // The plant: shard 2 writes beta as another shard's rather than running it — what a shard that skipped in silence writes.
        forged[1] = { ...forged[1], doc: { ...owner, run: owner.run.filter((r) => r.block.key !== 'beta'), others: [...owner.others, 'beta'] } };
        return forged;
      };
      const leftToMerge = (): GivenDocument[] =>
        shardsOf(3).map((g) => ({
          ...g,
          doc: { ...g.doc, run: g.doc.run.filter((r) => r.block.key !== 'beta'), others: g.doc.others.filter((key) => key !== 'beta'), merge: [...g.doc.merge, 'beta'] },
        }));
      const plantRefusals = mergeRefusals(unrun(), SOURCE);
      // Past the documents' check — the plant a merge with that clause taken out would let through — the replay itself refuses.
      const replayed = miniature({ given: unrun() });
      const mergedPlant = mergeRefusals(leftToMerge(), SOURCE);
      const claimed = miniature({ given: leftToMerge() });
      const probes = [
        ...(plantRefusals.some((r) => r.includes('"beta" (registration index 1) was run by no shard')) ? [] : [`a shard that left beta unrun was refused as [${plantRefusals.join('; ') || 'nothing'}]`]),
        ...(replayed.refusal?.includes('"beta"') === true ? [] : [`replayed past that check, beta's absence was not refused: ${replayed.refusal ?? 'the replay ran to its end'}`]),
        ...(mergedPlant.length === 0 ? [] : [`documents agreeing that the merge runs beta were refused before the replay: ${mergedPlant.join('; ')}`]),
        ...(claimed.refusal?.includes('"beta" was left to the merge by the shards') === true ? [] : [`documents leaving beta to a merge that registers it as a shard's were not refused: ${claimed.refusal ?? 'the replay ran to its end'}`]),
      ];
      const held = probes.length === 0;
      say(
        'TY31_A_MERGE_WITH_A_SUITE_NO_SHARD_RAN_IS_REFUSED_BY_NAME_AND_THE_PLANT_IS_READ_PAST_THE_DOCUMENT_CHECK',
        held,
        probeDetail(
          held,
          probes,
          `a shard that writes beta as another shard's is refused — ${plantRefusals[0] ?? 'nothing'} — and replayed past that check the ` +
            `replay refuses it too — ${replayed.refusal ?? 'nothing'} — while documents that all leave beta to the merge pass the document ` +
            `check and are refused by the merge that registers beta as a shard's — ${claimed.refusal ?? 'nothing'}`,
        ),
        "issue #1116: nothing in the one-process floor counts the registration list, because one process has a block for every suite " +
          'by construction; a merge does not, so a suite no shard ran would leave the summary short with every figure still derived',
      );
    }

    // --- TY41: the merge writes each suite's children's figure off the documents it read, and a red merge writes nothing (#1144, #1166) --
    //
    // `--memory-base-children` writes what `mergedChildrenBase` hands back, after
    // `main`'s every exit. The miniature's shards carry forged children's peaks
    // in their records — the field a live shard's `rss` carries — and the run's
    // figures have to be each suite's largest over the documents; the written
    // ones every tracked figure kept and the other suites' added (issue #1166;
    // `TY43` holds the writer's every case), at the `--jobs` they state, with
    // the entry's parent half and every other platform as the base held them.
    // The plant is a red shard: the same documents with `beta` failing, and the
    // same forged to claim exit 2 over the failure (`TY30`'s forgery).
    {
      const PLATFORM = 'zeta';
      const PEAKS: Record<string, SuiteChildren> = {
        alpha: { highWater: 300, unit: 'unit a' },
        beta: { highWater: 700, unit: 'unit b' },
        gamma: { highWater: 500, unit: 'unit c' },
        delta: { highWater: 650, unit: 'unit d' },
      };
      const forge = (given: GivenDocument[], peaks: Record<string, SuiteChildren>, jobsOf: (i: number) => number = () => 2, platform = PLATFORM): GivenDocument[] =>
        given.map((g) => ({
          ...g,
          doc: {
            ...g.doc,
            platform,
            jobs: jobsOf(g.doc.shard.i),
            run: g.doc.run.map((r) => (peaks[r.block.key] === undefined ? r : { ...r, rss: { ...r.rss, children: peaks[r.block.key] } })),
          },
        }));
      // Issue #1490: the row is this Bun's line's, as the shards' documents state it; `other` is another platform's.
      const entry: MemoryBaseEntry = { highWater: 2000, suites: 6, bun: Bun.version, children: { jobs: 2, suites: { beta: 100 } } };
      const other: MemoryBaseEntry = { highWater: 9, suites: 1, bun: '1.0.0' };
      const rowOf = (platform: string, e: MemoryBaseEntry): MemoryBaseRow => ({ platform, bunLine: bunLineOf(e.bun) ?? e.bun, entry: e });
      const base: MemoryBase = { spec: MEMORY_BASE_SPEC, rows: [rowOf(PLATFORM, entry), rowOf('eta', other)] };
      const otherLine: MemoryBaseEntry = { ...entry, bun: '0.9.0' };
      const write = (given: GivenDocument[], over: MemoryBase | null = base, platform = PLATFORM): ChildrenBaseWrite | string => {
        const merged = miniature({ given });
        if (merged.tally.replay === null) return 'the miniature replayed nothing';
        return mergedChildrenBase(merged.tally, merged.tally.replay, over, platform, 2);
      };
      const probes: string[] = [];
      // The positive control: the write is each suite's max over the documents, read off them here independently.
      const given = forge(shardsOf(3), PEAKS);
      const docFigures: Record<string, number> = {};
      for (const g of given) {
        for (const r of g.doc.run) {
          if (r.rss.children !== undefined) docFigures[r.block.key] = Math.max(docFigures[r.block.key] ?? 0, r.rss.children.highWater);
        }
      }
      const docMax = Math.max(...Object.values(docFigures));
      const tracked = entry.children?.suites ?? {};
      const green = write(given);
      let greenWords = 'nothing';
      if (typeof green === 'string') probes.push(`a green merge of three shards was refused: ${green}`);
      else {
        const parsed = parseMemoryBase(green.text);
        const got = memoryRowOf(parsed, PLATFORM, Bun.version);
        // Issue #1166: the run's figures are each suite's largest over the documents; the written ones every tracked figure kept and the rest added.
        const want = JSON.stringify({ jobs: 2, suites: sortedFigures({ ...docFigures, ...tracked }) });
        if (JSON.stringify(sortedFigures(green.run)) !== JSON.stringify(sortedFigures(docFigures))) {
          probes.push(`the merge read this run's children's figures as ${JSON.stringify(green.run)} where each suite's largest over the documents is ${JSON.stringify(docFigures)}`);
        }
        if (JSON.stringify(got?.children ?? null) !== want) {
          probes.push(`the merge wrote children ${JSON.stringify(got?.children ?? null)} where the tracked ${JSON.stringify(tracked)} kept over the documents' ${JSON.stringify(docFigures)} is ${want}`);
        }
        if (got?.highWater !== entry.highWater || got.suites !== entry.suites || got.bun !== entry.bun) {
          probes.push(`the merge moved the parent's half: ${JSON.stringify(got)} where the base held ${JSON.stringify(entry)}`);
        }
        const eta = memoryRowOf(parsed, 'eta', other.bun);
        if (JSON.stringify(eta) !== JSON.stringify(other) || parsed.rows.length !== 2) probes.push(`the merge moved another platform's row: ${JSON.stringify(parsed.rows)}`);
        if (!green.from.includes('"unit b"') || !green.from.includes('shard 2/3')) probes.push(`the write names its child as ${green.from}, not "unit b" in shard 2/3`);
        greenWords = `children ${childrenFiguresText(got?.children?.suites ?? {})} at --jobs ${got?.children?.jobs} (${green.said}), the run's largest child ${green.from}, the parent's ${got?.highWater} MB kept`;
      }
      // A shard that measured no child may have run at another --jobs: only the processes whose children entered the figure must agree.
      const quiet = write(forge(shardsOf(3), { alpha: PEAKS.alpha, beta: PEAKS.beta }, (i) => (i === 3 ? 4 : 2)));
      if (typeof quiet === 'string') probes.push(`a shard that measured no child, at another --jobs, refused the write: ${quiet}`);
      // The plant and every refusal: each must write nothing, by name.
      const forgedExit = forge(shardsOf(3, 'beta'), PEAKS);
      forgedExit[1] = { ...forgedExit[1], doc: { ...forgedExit[1].doc, exit: 2 } };
      const refusals: Array<[string, ChildrenBaseWrite | string, string]> = [
        ['a red shard (beta failing in shard 2/3)', write(forge(shardsOf(3, 'beta'), PEAKS)), 'the merged run is red — 1 failure(s)'],
        ['the red shard forged to exit 2', write(forgedExit), 'shard 2/3 exited 2'],
        ['shards at two --jobs', write(forge(shardsOf(3), PEAKS, (i) => (i === 3 ? 4 : 2))), 'shard 3/3 at 4'],
        ['a platform with no row', write(given, { spec: MEMORY_BASE_SPEC, rows: [rowOf('eta', other)] }), `holds no ${memoryRuntimeName(PLATFORM, Bun.version)} row`],
        ['a row of another Bun line only (issue #1490)', write(given, { spec: MEMORY_BASE_SPEC, rows: [rowOf(PLATFORM, otherLine), rowOf('eta', other)] }), `holds no ${memoryRuntimeName(PLATFORM, Bun.version)} row`],
        ['shards of another platform', write(given, base, 'eta'), `shard 1/3 ran on ${memoryRuntimeName(PLATFORM, Bun.version)}`],
        [
          'shards of another Bun line (issue #1490)',
          write(given.map((g, i) => (i === 0 ? { ...g, doc: { ...g.doc, bun: '0.9.0' } } : g))),
          `shard 1/3 ran on ${memoryRuntimeName(PLATFORM, '0.9.0')}`,
        ],
        ['no child measured', write(forge(shardsOf(3), {})), "measured a child's peak"],
      ];
      const read: string[] = [];
      for (const [what, got, words] of refusals) {
        if (typeof got !== 'string') probes.push(`${what}: the merge wrote children ${JSON.stringify(got.entry.children)} rather than nothing`);
        else if (!got.includes(words) || !got.includes('so nothing is written')) probes.push(`${what}: refused as ${JSON.stringify(got)}, not by "${words}"`);
        else read.push(`${what} -> ${got}`);
      }
      // The doors, before any suite: the flag without --merge, given twice, and --memory-base under --merge pointing at it.
      const NO_SUITE = 'ty41-no-such-suite';
      const doors: string[] = [];
      for (const [how, args, words] of [
        ['no --merge', ['--only', NO_SUITE, '--memory-base-children', 'x.json'], 'selftest: --memory-base-children writes the children\'s half of the memory base off a merged run\'s shard documents; it needs --merge'],
        ['given twice', ['--merge', 'ty41-absent.json', '--memory-base-children', 'a.json', '--memory-base-children', 'b.json'], 'selftest: --memory-base-children was given twice'],
        ['--memory-base under --merge', ['--merge', 'ty41-absent.json', '--memory-base'], "selftest: --merge reads the shards' documents and cannot be given with --memory-base — a merge writes only the children's half of the memory base, with --memory-base-children"],
      ] as const) {
        const run = spawnSync(process.execPath, ['selftest.ts', ...args], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, RIGC_JOBS: '', RIGC_SHARD: '', RIGC_TALLY_OUT: '' } });
        const said = run.stderr.trim().split('\n')[0] ?? '';
        if (run.status !== 2 || !said.startsWith(words) || run.stdout.includes('──')) {
          probes.push(`${how}: exit ${String(run.status)} saying ${JSON.stringify(said.slice(0, 200))}${run.stdout.includes('──') ? ', after walking the registry' : ''}`);
        } else doors.push(`${how} -> exit 2`);
      }
      const held = probes.length === 0;
      say(
        'TY41_THE_MERGE_WRITES_EACH_SUITES_CHILDREN_FIGURE_AS_ITS_MAX_OVER_THE_DOCUMENTS_KEEPING_EVERY_TRACKED_ONE_AND_A_RED_MERGE_WRITES_NOTHING',
        held,
        probeDetail(
          held,
          probes,
          `over three shards carrying forged children's peaks the merge wrote ${greenWords}, the documents' figures being ${childrenFiguresText(docFigures)} (largest ${docMax} MB) and the tracked ${childrenFiguresText(tracked)}; ` +
            `a shard with no child at another --jobs does not refuse it; and each of these writes nothing: ${read.join('; ')}; at the door: ${doors.join(', ')}`,
        ),
        "issue #1144: CI runs the full selftest only as shards and a merge, and the merge refused --memory-base, so Linux's children's figure " +
          "had no writer and TY40 read SKIP on every CI run; a child's peak is its own process's, so the max over the shards is the run's",
      );
    }

    // --- TY43: a writer keeps every tracked children's figure, and moving one is a spelling of its own (#1151, #1166) --
    //
    // Both writers hand their figures to `writtenChildren`; the clauses below are
    // one reading of it, run over the real function and over two plants — the
    // ratchet of #1151 (it raises a tracked figure on a higher reading, which is
    // how noise moved the linux figure three times in a day) and the writer
    // before #1151 (it writes the run's figures, lower or not) — so every clause
    // has been seen to fire. The figures are forged: `core` 587 and `packer`
    // 389 MB at --jobs 4 are the linux figures as tracked, 650/380 and 506/300
    // readings above and below them, `run-tally` 23 MB a suite the base lacks.
    // Then the merge's own write over the miniature's documents, and the doors.
    {
      type Writer = (tracked: ChildrenFigures | undefined, run: Readonly<Record<string, number>>, jobs: number, reset: boolean) => ChildrenWrite | string;
      const TRACKED: ChildrenFigures = { jobs: 4, suites: { core: 587, packer: 389 } };
      const HIGHER = { core: 650, packer: 380 };
      const LOWER = { core: 506, packer: 300 };
      const clauses = (writer: Writer): string[] => {
        const out: string[] = [];
        const expect = (what: string, got: ChildrenWrite | string, children: ChildrenFigures | undefined, words: string): void => {
          if (typeof got === 'string') out.push(`${what}: refused as ${JSON.stringify(got)} rather than written`);
          else if (JSON.stringify(got.children) !== JSON.stringify(children) || !got.said.startsWith(words)) {
            out.push(`${what}: wrote ${JSON.stringify(got.children ?? null)} saying ${JSON.stringify(got.said)}, where ${JSON.stringify(children ?? null)} saying "${words}…" is the rule`);
          }
        };
        expect('a higher reading without --reset-children-base', writer(TRACKED, HIGHER, 4, false), TRACKED, 'kept core 587 MB (this run 650 MB), packer 389 MB (this run 380 MB) at --jobs 4');
        expect('a lower reading without --reset-children-base', writer(TRACKED, LOWER, 4, false), TRACKED, 'kept core 587 MB (this run 506 MB), packer 389 MB (this run 300 MB) at --jobs 4');
        expect('a suite the base holds no figure for', writer(TRACKED, { ...HIGHER, 'run-tally': 23 }, 4, false), { jobs: 4, suites: { core: 587, packer: 389, 'run-tally': 23 } }, 'kept core 587 MB (this run 650 MB), packer 389 MB (this run 380 MB) at --jobs 4; added run-tally 23 MB');
        expect('a tracked suite this run did not measure', writer(TRACKED, { core: 600 }, 4, false), TRACKED, 'kept core 587 MB (this run 600 MB), packer 389 MB (this run none)');
        expect('a lower reading with --reset-children-base', writer(TRACKED, LOWER, 4, true), { jobs: 4, suites: LOWER }, 'reset core 587 → 506 MB, packer 389 → 300 MB at --jobs 4 (--reset-children-base)');
        expect('a higher reading with --reset-children-base', writer(TRACKED, { ...HIGHER, 'run-tally': 23 }, 4, true), { jobs: 4, suites: { ...HIGHER, 'run-tally': 23 } }, 'reset core 587 → 650 MB, packer 389 → 380 MB, run-tally none → 23 MB');
        expect('no tracked figures', writer(undefined, LOWER, 4, false), { jobs: 4, suites: LOWER }, 'wrote core 506 MB, packer 300 MB at --jobs 4');
        expect('no child measured (--jobs 1)', writer(TRACKED, {}, 1, false), TRACKED, 'kept core 587 MB, packer 389 MB at --jobs 4');
        expect('no child measured with --reset-children-base', writer(TRACKED, {}, 1, true), undefined, 'dropped core 587 MB, packer 389 MB');
        expect('another --jobs with --reset-children-base', writer(TRACKED, { core: 870 }, 2, true), { jobs: 2, suites: { core: 870 } }, 'replaced core 587 MB, packer 389 MB at --jobs 4 → core 870 MB at --jobs 2');
        const elsewhere = writer(TRACKED, { core: 870 }, 2, false);
        if (typeof elsewhere !== 'string' || !elsewhere.includes('read at --jobs 4') || !elsewhere.includes('give --reset-children-base')) {
          out.push(`a figure read at another --jobs without --reset-children-base: ${typeof elsewhere === 'string' ? `refused as ${JSON.stringify(elsewhere)}` : `wrote ${JSON.stringify(elsewhere.children ?? null)}`}, not refused naming both --jobs and the spelling`);
        }
        return out;
      };
      const probes = clauses(writtenChildren).map((p) => `the writer: ${p}`);
      // The plants: each must be read, by the clause it breaks.
      const plants: Array<[string, Writer, string]> = [
        [
          "the ratchet of #1151, which raises a tracked figure on a higher reading",
          (t, run, jobs) => {
            const suites: Record<string, number> = { ...(t?.suites ?? {}) };
            for (const [suite, figure] of Object.entries(run)) suites[suite] = Math.max(suites[suite] ?? 0, figure);
            return { children: { jobs, suites: sortedFigures(suites) }, said: `raised to ${childrenFiguresText(suites)}` };
          },
          'a higher reading without --reset-children-base',
        ],
        [
          "the writer before #1151, which writes the run's figures lower or not",
          (_t, run, jobs) => ({ children: Object.keys(run).length === 0 ? undefined : { jobs, suites: sortedFigures(run) }, said: `wrote ${childrenFiguresText(run)}` }),
          'a lower reading without --reset-children-base',
        ],
      ];
      const plantsRead: string[] = [];
      for (const [what, writer, clause] of plants) {
        const caught = clauses(writer).find((p) => p.startsWith(`${clause}:`));
        if (caught === undefined) probes.push(`the plant "${what}" was not read by the clause "${clause}"`);
        else plantsRead.push(`${what} -> ${caught}`);
      }
      // The merge's own write: a tracked figure above the documents' reading and one below are both kept, and the spelling moves it.
      const merged = miniature({
        given: shardsOf(3).map((g) => ({
          ...g,
          doc: { ...g.doc, platform: 'zeta', jobs: 2, run: g.doc.run.map((r) => (r.block.key === 'beta' ? { ...r, rss: { ...r.rss, children: { highWater: 700, unit: 'unit b' } } } : r)) },
        })),
      });
      const mergeWords: string[] = [];
      if (merged.tally.replay === null) probes.push('the miniature replayed nothing');
      else {
        const replay = merged.tally.replay;
        const baseAt = (figure: number): MemoryBase => ({
          spec: MEMORY_BASE_SPEC,
          rows: [{ platform: 'zeta', bunLine: bunLineOf(Bun.version) ?? Bun.version, entry: { highWater: 2000, suites: 6, bun: Bun.version, children: { jobs: 2, suites: { beta: figure } } } }],
        });
        for (const [what, tracked, reset, want, words] of [
          ['tracked 900 MB over a run of 700 MB', 900, false, 900, 'kept beta 900 MB (this run 700 MB)'],
          ['tracked 500 MB under a run of 700 MB', 500, false, 500, 'kept beta 500 MB (this run 700 MB)'],
          ['tracked 900 MB with --reset-children-base', 900, true, 700, 'reset beta 900 → 700 MB'],
          ['tracked 500 MB with --reset-children-base', 500, true, 700, 'reset beta 500 → 700 MB'],
        ] as const) {
          const got = mergedChildrenBase(merged.tally, replay, baseAt(tracked), 'zeta', 2, reset);
          if (typeof got === 'string') probes.push(`the merge, ${what}: refused as ${JSON.stringify(got)}`);
          else {
            const written = memoryRowOf(parseMemoryBase(got.text), 'zeta', Bun.version)?.children;
            if (written?.suites.beta !== want || got.run.beta !== 700 || !got.said.startsWith(words)) {
              probes.push(`the merge, ${what}: wrote ${JSON.stringify(written ?? null)} over a run of ${JSON.stringify(got.run)} saying ${JSON.stringify(got.said)}, where beta ${want} MB saying "${words}…" is the rule`);
            } else mergeWords.push(`${what} -> ${written.suites.beta} MB (${got.said})`);
          }
        }
      }
      // The doors, before any suite: the spelling without a writer, beside --merge alone, and given twice.
      const NO_SUITE = 'ty43-no-such-suite';
      const needs = "selftest: --reset-children-base lets a writer of the children's memory base move a tracked figure";
      const doors: string[] = [];
      for (const [how, args, words] of [
        ['without a writer', ['--only', NO_SUITE, '--reset-children-base'], needs],
        ['under --merge without --memory-base-children', ['--merge', 'ty43-absent.json', '--reset-children-base'], needs],
        ['given twice', ['--merge', 'ty43-absent.json', '--memory-base-children', 'a.json', '--reset-children-base', '--reset-children-base'], 'selftest: --reset-children-base was given twice'],
      ] as const) {
        const run = spawnSync(process.execPath, ['selftest.ts', ...args], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, RIGC_JOBS: '', RIGC_SHARD: '', RIGC_TALLY_OUT: '' } });
        const said = run.stderr.trim().split('\n')[0] ?? '';
        if (run.status !== 2 || !said.startsWith(words) || run.stdout.includes('──')) {
          probes.push(`${how}: exit ${String(run.status)} saying ${JSON.stringify(said.slice(0, 200))}${run.stdout.includes('──') ? ', after walking the registry' : ''}`);
        } else doors.push(`${how} -> exit 2`);
      }
      const held = probes.length === 0;
      say(
        'TY43_A_WRITER_OF_THE_CHILDRENS_BASE_KEEPS_EVERY_TRACKED_FIGURE_AND_MOVES_ONE_ONLY_WITH_RESET_CHILDREN_BASE',
        held,
        probeDetail(
          held,
          probes,
          `over a tracked core 587 MB, packer 389 MB at --jobs 4 the writer kept both against higher and lower readings and a tracked suite left unmeasured, ` +
            'added a suite the base lacked, moved them up and down only with --reset-children-base, refused a figure read at --jobs 2 without the spelling ' +
            `and replaced the tracked figures with it given the spelling; the plants were read — ${plantsRead.join('; ')}; ` +
            `the merge: ${mergeWords.join('; ')}; at the door: ${doors.join(', ')}`,
        ),
        "issue #1151: one run's largest child is not the figure — CI read 506 to 720 MB on the same code — and a writer that took the run's figure as measured " +
          "let one low run tighten TY40's bound into a red main from noise; issue #1166: the ratchet that replaced it moved the linux figure on noise three times in a day, " +
          'each a hand commit, and walked the bound to the top of the noise',
      );
    }

    // --- TY32–TY35: concurrent units and the time-balanced deal (#1128) ------

    // --- TY32: --jobs is a whole number from 1; anything else is refused by name --
    {
      const probes: string[] = [];
      const refused = ['0', '-1', 'x', '1.5', '+2', ' 2', '2 ', ''];
      for (const value of refused) {
        const read = parseJobs(value);
        if (typeof read !== 'string' || !read.startsWith(`--jobs ${JSON.stringify(value)} is not a whole number`)) probes.push(`--jobs ${JSON.stringify(value)} read as ${JSON.stringify(read)}`);
      }
      for (const [value, want] of [['1', 1], ['4', 4], ['16', 16]] as const) if (parseJobs(value) !== want) probes.push(`--jobs ${value} read as ${JSON.stringify(parseJobs(value))}`);
      // The door itself: a process given a bad --jobs, or RIGC_JOBS, refuses before it runs a suite.
      // 🔒 Each door also names a suite no registration has, under --only: a --jobs that is wrongly
      // ACCEPTED then walks the registry as SKIPs and is refused for the unknown name, rather than
      // starting a whole selftest inside this one — measured, the day this control was planted.
      const NO_SUITE = 'ty32-no-such-suite';
      const doors: string[] = [];
      for (const [how, args, env] of [
        ['--jobs 0', ['--jobs', '0'], {}],
        ['--jobs -1', ['--jobs', '-1'], {}],
        ['--jobs x', ['--jobs', 'x'], {}],
        ['RIGC_JOBS=0', [], { RIGC_JOBS: '0' }],
      ] as const) {
        const run = spawnSync(process.execPath, ['selftest.ts', '--only', NO_SUITE, ...args], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, RIGC_JOBS: '', ...env } });
        const said = run.stderr.trim().split('\n')[0] ?? '';
        if (run.status !== 2 || !said.startsWith('selftest: --jobs "') || !said.includes('is not a whole number of concurrent units from 1') || run.stdout.includes('──')) {
          probes.push(`${how}: exit ${String(run.status)} saying ${JSON.stringify(said.slice(0, 160))}${run.stdout.includes('──') ? ', after walking the registry' : ''}`);
        } else doors.push(`${how} -> ${said}`);
      }
      const held = probes.length === 0;
      say(
        'TY32_JOBS_IS_A_WHOLE_NUMBER_FROM_1_AND_EVERY_OTHER_SPELLING_IS_REFUSED_BY_NAME_BEFORE_ANY_SUITE_RUNS',
        held,
        probeDetail(held, probes, `--jobs refuses ${refused.map((v) => JSON.stringify(v)).join(', ')} by name and reads "1", "4", "16"; at the door, exit 2 before any suite: ${doors.join('; ')}`),
        'issue #1128: a --jobs read generously would decide how many units run at once by guessing, and 0 would either hang ' +
          'the helper or quietly mean something else',
      );
    }

    // --- TY33: units come back in their own order; a driver that interleaves their lines is read --
    // Three units that each print two lines with a pause between them, the
    // first pausing longest. Sequentially and three at a time, `inParallel`
    // hands back what each printed, in the units' order, so the log a suite
    // makes from them is one text. The plant is the hazard the helper exists to
    // remove: a driver that streams every unit's stdout into one shared log as
    // it arrives — what printing straight to the terminal does — so the lines
    // of three running units interleave, and the log differs.
    {
      const probes: string[] = [];
      const units: ParallelUnit[] = [0, 1, 2].map((k) => ({
        argv: [process.execPath, '-e', `console.log("unit ${k} line 1"); await Bun.sleep(${(3 - k) * 250}); console.log("unit ${k} line 2"); console.error("unit ${k} stderr"); process.exit(${k});`],
        cwd: ROOT,
      }));
      const logOf = (results: readonly UnitResult[]): string => results.map((r, k) => `  unit ${k} exit ${String(r.status)}\n${r.stdout}${r.stderr}`).join('');
      const one = logOf(inParallel(units, 1));
      const three = logOf(inParallel(units, 3));
      if (three !== one) probes.push(`three at a time the units' log reads ${JSON.stringify(three)} where one at a time it reads ${JSON.stringify(one)}`);
      const interleaving = [
        'const spec = JSON.parse(await Bun.file(process.argv[process.argv.length - 1]).text());',
        'const shared = [];',
        'let next = 0;',
        'const lane = async () => {',
        '  while (next < spec.units.length) {',
        '    const unit = spec.units[next++];',
        "    const child = Bun.spawn(unit.argv, { cwd: unit.cwd, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });",
        '    const decoder = new TextDecoder();',
        '    for await (const chunk of child.stdout) shared.push(decoder.decode(chunk));',
        '    await child.exited;',
        '  }',
        '};',
        'await Promise.all(Array.from({ length: spec.jobs }, lane));',
        "await Bun.write(spec.out, JSON.stringify(spec.units.map((_, k) => ({ status: 0, stdout: k === 0 ? shared.join('') : '', stderr: '', maxRss: null }))));",
      ].join('\n');
      const lines = (results: readonly UnitResult[]): string => results.map((r) => r.stdout).join('');
      const planted = lines(inParallel(units, 3, interleaving));
      const ordered = lines(inParallel(units, 1));
      if (planted === ordered) probes.push(`the interleaving driver's log read ${JSON.stringify(planted)}, the units' own order — the plant interleaved nothing`);
      const held = probes.length === 0;
      say(
        'TY33_UNITS_COME_BACK_IN_THEIR_OWN_ORDER_AT_ANY_JOBS_AND_A_DRIVER_THAT_INTERLEAVES_THEIR_LINES_IS_READ',
        held,
        probeDetail(
          held,
          probes,
          `three units, the first pausing longest between its two lines: one at a time and three at a time the log is the same ${one.split('\n').length - 1} line(s); ` +
            `the planted driver streaming every unit into one log hands back the same ${planted.split('\n').filter(Boolean).length} line(s) in another order, and the difference is read`,
        ),
        'issue #1128: --jobs decides when a unit runs and never what a suite prints, which holds only because no unit prints to the ' +
          'run and the suite prints after every unit has finished; a unit printing as it ran is exactly the interleaving planted here',
      );
    }

    // --- TY34: the deal over a stated base is longest-first; without one, round-robin --
    {
      const probes: string[] = [];
      // In registration order and NOT heaviest first, so a deal in the base's order is a different deal.
      const base: ShardsBase = { spec: SHARDS_BASE_SPEC, suites: [{ suite: 'alpha', seconds: 4 }, { suite: 'beta', seconds: 9 }, { suite: 'gamma', seconds: 5 }, { suite: 'delta', seconds: 10 }] };
      // Stated, not derived: delta 10 to shard 1; beta 9 to shard 2 (0 < 10); gamma 5 to shard 2 (9 < 10); alpha 4 to shard 1 (10 < 14).
      // Dealt in the base's order instead it would be alpha 1, beta 2, gamma 1, delta 1 — loads 19 and 9.
      const want: Array<[string, number]> = [['alpha', 1], ['beta', 2], ['gamma', 2], ['delta', 1]];
      const plan = shardPlan(base, 2);
      const got = want.map(([key]) => [key, plan.get(key) ?? 0]);
      if (JSON.stringify(got) !== JSON.stringify(want) || plan.size !== want.length) probes.push(`the plan of 4/9/5/10 s over 2 shards is ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
      const ties = shardPlan({ spec: SHARDS_BASE_SPEC, suites: [{ suite: 'x', seconds: 5 }, { suite: 'y', seconds: 5 }, { suite: 'z', seconds: 5 }] }, 2);
      if (JSON.stringify([...ties]) !== JSON.stringify([['x', 1], ['y', 2], ['z', 1]])) probes.push(`three equal suites over 2 shards were dealt ${JSON.stringify([...ties])}, not in registration order to the lowest shard`);
      // A suite the base does not name — epsilon, index 4 — is dealt round-robin: shard (4 mod 2) + 1 = 1.
      if (shardOwner(plan, 4, 'epsilon', 2) !== 1 || shardOwner(new Map(), 1, 'beta', 2) !== 2) probes.push('a suite with no entry was not dealt round-robin by its registration index');
      // Through real shards: each calls exactly its dealt suites, and the merge of the two ends as one process does.
      const dealt = (i: number): string[] => KEYS.filter((key, index) => key !== 'omega' && shardOwner(plan, index, key, 2) === i);
      for (const i of [1, 2]) {
        const run = miniature({ shard: { i, n: 2 }, plan });
        if (run.called.join() !== dealt(i).join()) probes.push(`shard ${i}/2 over the plan called [${run.called.join(', ')}], dealt [${dealt(i).join(', ')}]`);
      }
      const given = shardsOf(2, undefined, plan);
      const refusals = mergeRefusals(given, SOURCE);
      if (refusals.length > 0) probes.push(`the merge refused shards dealt by one plan: ${refusals.join('; ')}`);
      else {
        const merged = miniature({ given });
        const mergedEnd = end(merged.tally);
        if (merged.refusal !== null || mergedEnd.join('\n') !== oneEnd.join('\n')) probes.push(`the merge of the planned shards ends ${JSON.stringify(mergedEnd.find((l, k) => l !== oneEnd[k]) ?? merged.refusal)}, not as the one-process run`);
      }
      const without = shardsOf(2);
      if (JSON.stringify(without[0].doc.owners) !== JSON.stringify(KEYS.map((key, index) => (key === 'omega' ? 0 : (index % 2) + 1)))) probes.push(`with no base the shards dealt ${JSON.stringify(without[0].doc.owners)}, not round-robin`);
      const held = probes.length === 0;
      say(
        'TY34_THE_DEAL_OVER_A_STATED_BASE_IS_LONGEST_FIRST_AND_A_SUITE_WITH_NO_ENTRY_IS_DEALT_ROUND_ROBIN',
        held,
        probeDetail(
          held,
          probes,
          `alpha/beta/gamma/delta at 4/9/5/10 s over 2 shards dealt ${got.map(([k, v]) => `${k}→${v}`).join(', ')} (loads 14 and 14, where their own order would give 19 and 9); three equal suites x, y, z dealt 1, 2, 1; ` +
            `epsilon, absent from the base, round-robin to shard 1; each planned shard called exactly its suites and their merge ends as the one-process run; with no base, owners ${JSON.stringify(without[0].doc.owners)}`,
        ),
        "issue #1128: CI's wall is the heaviest shard, and dealing by registration index put two heavy suites on one shard beside a " +
          '45 s one; the deal is read off measured seconds and falls back to the old rule only where there is no measurement',
      );
    }

    // --- TY35: shards dealt two ways, or a suite run by two shards, is refused by the merge --
    {
      const probes: string[] = [];
      const one = new Map([['alpha', 1], ['beta', 1], ['gamma', 2], ['delta', 2], ['epsilon', 1]]);
      const other = new Map([['alpha', 1], ['beta', 2], ['gamma', 2], ['delta', 2], ['epsilon', 1]]);
      // The plant: shard 1 dealt by one base, shard 2 by another — both claim beta.
      const mixed = [document(miniature({ shard: { i: 1, n: 2 }, plan: one }), { i: 1, n: 2 }), document(miniature({ shard: { i: 2, n: 2 }, plan: other }), { i: 2, n: 2 })];
      const ranBeta = mixed.filter((g) => g.doc.run.some((r) => r.block.key === 'beta')).length;
      const mixedRefusals = mergeRefusals(mixed, SOURCE);
      if (ranBeta !== 2) probes.push(`the plant ran beta in ${ranBeta} shard(s), not 2, so it assigns nothing twice`);
      if (!mixedRefusals.some((r) => r.includes('deals "beta" (registration index 1) to shard 1') && r.includes('to shard 2'))) probes.push(`shards dealt two ways were refused as [${mixedRefusals.join('; ') || 'nothing'}]`);
      // The same twice-run suite under one deal, forged: shard 2's document also carries beta's record.
      const fair = shardsOf(2, undefined, one);
      const betaRecord = fair[0].doc.run.find((r) => r.block.key === 'beta');
      const forged = [fair[0], { ...fair[1], doc: { ...fair[1].doc, run: [...fair[1].doc.run, ...(betaRecord === undefined ? [] : [betaRecord])].sort((x, y) => x.index - y.index), others: fair[1].doc.others.filter((k) => k !== 'beta') } }];
      const forgedRefusals = mergeRefusals(forged, SOURCE);
      if (!forgedRefusals.some((r) => r.includes('"beta" (registration index 1) was run by 2 shards'))) probes.push(`a suite run by two shards under one deal was refused as [${forgedRefusals.join('; ') || 'nothing'}]`);
      if (mergeRefusals(fair, SOURCE).length > 0) probes.push(`the fair shards were refused: ${mergeRefusals(fair, SOURCE).join('; ')}`);
      const held = probes.length === 0;
      say(
        'TY35_SHARDS_DEALT_TWO_WAYS_OR_A_SUITE_RUN_BY_TWO_SHARDS_IS_REFUSED_BY_THE_MERGE',
        held,
        probeDetail(
          held,
          probes,
          `two shards dealt from two bases both ran beta and the merge refuses them — ${mixedRefusals.find((r) => r.includes('deals "beta"')) ?? 'nothing'}; ` +
            `under one deal, beta's record forged into the other shard too — ${forgedRefusals.find((r) => r.includes('was run by 2 shards')) ?? 'nothing'}; the fair pair is accepted`,
        ),
        'issue #1128: the deal now depends on a file, and two shards that read two versions of it would each run what it believes ' +
          'is its own; the merge reads who owns a suite off the documents and refuses them when they disagree',
      );
    }

    // --- TY46: the publish's tally reader accepts the merge's own document and refuses each plant by name (issue #1249) --
    //
    // `prepublishOnly` accepts a merged tally in place of the one-process
    // selftest only when `tallyDecision` holds it to the tree being published.
    // The genuine document is the WRITER's — `mergedTallyDocument` over a
    // miniature merge of three shards — so the reader and the writer are held to
    // one shape here rather than each to a description of it. Every plant is one
    // edit of that document and has to come back refused under its own name.
    // A bounded subprocess below also calls the async coverage checker and
    // reader entry with generated source/API/Git contexts and a command trace.
    {
      const probes: string[] = [];
      const read: string[] = [];
      const merged = miniature({ given: shardsOf(3) });
      const replay = merged.tally.replay;
      if (merged.refusal !== null || replay === null) {
        probes.push(`the miniature merge of 3 shards did not replay: ${merged.refusal ?? 'no replay'}`);
      } else {
        const written = mergedTallyDocument(merged.tally, replay, SOURCE, 0);
        // The writer states this checkout's commit; where there is none (no git), a stated one stands in, and the detail says so.
        const STATED = '0123456789abcdef0123456789abcdef01234567';
        const head = written.commit ?? STATED;
        if (written.commit === null) read.push(`no commit could be read here, so ${STATED.slice(0, 12)}… stands in for it on the document and its shards`);
        const genuine: MergedTally = JSON.parse(JSON.stringify({ ...written, commit: head, shards: written.shards.map((shard) => ({ ...shard, commit: shard.commit ?? STATED })) })) as MergedTally;
        const tree: TallyTree = { head, dirty: [], source: SOURCE };
        const path = 'ty46/selftest_merged.json';
        const accepted = tallyDecision(genuine, path, tree);
        if (!accepted.accepted) probes.push(`the merge's own document was refused: ${accepted.reasons.join('; ')}`);
        else if (accepted.line !== `accepted tally ${path} for ${head}: ${genuine.registered.length} suites, ${genuine.cases} case lines, 0 FAIL`) probes.push(`the accepted line reads ${JSON.stringify(accepted.line)}`);
        else read.push(`the merge's own document of ${genuine.shards.length} shards is accepted: "${accepted.line}"`);
        const copy = (): MergedTally => JSON.parse(JSON.stringify(genuine)) as MergedTally;
        const lastShard = genuine.shards.length;
        const firstShardSuite = genuine.suites.findIndex((suite) => suite.shard === 1);
        const plants: Array<[string, string, () => { doc: unknown; tree?: TallyTree }]> = [
          ['another commit', 'TALLY_COMMIT', () => ({ doc: genuine, tree: { ...tree, head: 'f'.repeat(40) } })],
          ['no HEAD to hold it to', 'TALLY_COMMIT', () => ({ doc: genuine, tree: { ...tree, head: null } })],
          ['a shard at another commit', 'TALLY_COMMIT', () => {
            const doc = copy();
            doc.shards[0].commit = 'e'.repeat(40);
            return { doc };
          }],
          ['a tree changed against its commit', 'TALLY_DIRTY', () => ({ doc: genuine, tree: { ...tree, dirty: [' M src/compile.ts'] } })],
          ['another selftest.ts', 'TALLY_SOURCE', () => ({ doc: genuine, tree: { ...tree, source: 'another-source' } })],
          ['a red shard', 'TALLY_SHARD_RED', () => {
            const doc = copy();
            doc.shards[0].exit = 1;
            return { doc };
          }],
          ['a shard missing', 'TALLY_SHARD_MISSING', () => {
            const doc = copy();
            doc.shards = doc.shards.filter((shard) => shard.i !== lastShard);
            return { doc };
          }],
          ['the merge exit forged to 1', 'TALLY_MERGE_EXIT', () => {
            const doc = copy();
            doc.exit = 1;
            return { doc };
          }],
          ['a FAIL under a shard exit forged to 2', 'TALLY_FORGED', () => {
            const doc = copy();
            if (firstShardSuite !== -1) doc.suites[firstShardSuite].fails = 1;
            return { doc };
          }],
          ['a suite missing', 'TALLY_SUITE_MISSING', () => {
            const doc = copy();
            doc.suites = doc.suites.slice(1);
            return { doc };
          }],
          ['another format word', 'TALLY_SPEC', () => ({ doc: { ...copy(), spec: 'selftest-shard/5' } })],
        ];
        for (const [what, code, plant] of plants) {
          const made = plant();
          const decision = tallyDecision(made.doc, path, made.tree ?? tree);
          if (decision.accepted) probes.push(`"${what}" was accepted: ${decision.line}`);
          else if (!decision.reasons.some((reason) => reason.startsWith(`${code}: `))) probes.push(`"${what}" was refused as [${decision.reasons.join('; ')}], not ${code}`);
          else read.push(`${what} -> ${code}`);
        }
        // The merge's own refusal (issue #1249): two shards' documents at two commits are two runs.
        const pair = shardsOf(2);
        const split = [pair[0], { ...pair[1], doc: { ...pair[1].doc, commit: pair[1].doc.commit === 'd'.repeat(40) ? 'c'.repeat(40) : 'd'.repeat(40) } }];
        const splitRefusals = mergeRefusals(split, SOURCE);
        if (mergeRefusals(pair, SOURCE).length > 0) probes.push(`a fair pair of shards was refused: ${mergeRefusals(pair, SOURCE).join('; ')}`);
        else if (!splitRefusals.some((r) => r.includes('were written at 2 commits'))) probes.push(`two shards at two commits were refused as [${splitRefusals.join('; ') || 'nothing'}]`);
        else read.push('two shards at two commits are refused by the merge');
        // The legacy tally variable is named here so a rename is read.
        if (PREPUBLISH_TALLY_VARIABLE !== 'RIGC_PREPUBLISH_TALLY') probes.push(`the reader reads ${PREPUBLISH_TALLY_VARIABLE}, which no workflow sets`);

        // Generated regression inputs, separate from the authentic-run measurements.
        const coverageRoot = mkdtempSync(join(harnessTemp(), 'rigc-ty46-coverage-'));
        try {
          const workflowDir = join(coverageRoot, '.github', 'workflows');
          const bin = join(coverageRoot, 'bin');
          mkdirSync(workflowDir, { recursive: true });
          mkdirSync(bin);
          const generatedSource = '// generated TY46 validation input\n';
          writeFileSync(join(coverageRoot, 'selftest.ts'), generatedSource);
          const sibling = join(coverageRoot, 'selftest_sibling.ts');
          writeFileSync(sibling, '// generated TY46 sibling input\n');
          const sourceHash = selftestSourceDigest(coverageRoot);
          const documents = Array.from({ length: genuine.n }, (_, index) => {
            const spec = { i: index + 1, n: genuine.n };
            return document(miniature({ shard: spec }), spec, `shard-${spec.i}.json`, sourceHash);
          });
          const siblingBefore = readFileSync(sibling);
          try {
            writeFileSync(sibling, '// changed TY46 sibling input\n');
            const changedTree = treeOf(coverageRoot);
            const changed = tallyDecision({ ...genuine, source: sourceHash, shards: genuine.shards.map((shard) => ({ ...shard, source: sourceHash })) }, path, {
              ...tree, source: changedTree.source,
            });
            const mixedSource = mergeRefusals(documents, changedTree.source);
            if (changedTree.source !== selftestSourceDigest(coverageRoot) || changedTree.source === sourceHash ||
              changed.accepted || !changed.reasons.some((reason) => reason.startsWith('TALLY_SOURCE:')) ||
              !mixedSource.some((reason) => reason.includes('shards of two trees')) ||
              readFileSync(join(coverageRoot, 'selftest.ts'), 'utf8') !== generatedSource) {
              probes.push('editing only a sibling failed to invalidate both the merge and publish source binding');
            } else read.push('editing only a sibling invalidates both the merge and publish source binding');
          } finally {
            writeFileSync(sibling, siblingBefore);
          }
          const generatedMerge = miniature({ given: documents });
          if (generatedMerge.refusal !== null || generatedMerge.tally.replay === null) {
            throw new Error(`generated coverage merge failed: ${generatedMerge.refusal ?? 'no replay'}`);
          }
          const generated = mergedTallyDocument(generatedMerge.tally, generatedMerge.tally.replay, sourceHash, 0);
          generated.commit = head;
          for (const shard of generated.shards) shard.commit = head;
          writeFileSync(join(coverageRoot, 'tally.json'), JSON.stringify(generated));
          writeFileSync(join(workflowDir, 'ci.yml'), JSON.stringify({ jobs: { selftest: { uses: './.github/workflows/selftest-shards.yml' } } }));
          writeFileSync(join(workflowDir, 'selftest-shards.yml'), JSON.stringify({ jobs: {
            shard: { name: 'shard ${{ matrix.shard }}', strategy: { matrix: { shard: generated.shards.map(shard => shard.i) } } },
            test: { steps: [{ run: 'bun run typecheck' }, { run: 'bun run lint' }, { name: 'Merge', run: 'bun selftest.ts --merge shards/*.json' }] },
          } }));
          const git = join(bin, 'git');
          writeFileSync(git, `#!/bin/sh\ncase "$*" in\n'rev-parse HEAD') printf '%s\\n' '${head}';;\n'status --porcelain') :;;\n*) exit 91;;\nesac\n`);
          chmodSync(git, 0o755);
          const program = `
            import { readFileSync } from 'node:fs';
            import { join } from 'node:path';
            import { coveredTallyDecision, runPrepublish } from ${JSON.stringify(join(ROOT, 'scripts', 'prepublish_gate.ts'))};
            const root = process.env.TY46_ROOT;
            const path = join(root, 'tally.json');
            const tally = JSON.parse(readFileSync(path, 'utf8'));
            const context = { repository: 'sample/core', runId: 1, attempt: 1, workflow: '.github/workflows/ci.yml' };
            const originalRun = { id: 1, run_attempt: 1, path: context.workflow, head_sha: tally.commit,
              repository: { full_name: context.repository }, head_repository: { full_name: context.repository },
              status: 'completed', conclusion: 'success' };
            const names = tally.shards.map(shard => 'selftest / shard ' + shard.i).concat('selftest / test');
            const originalJobs = { total_count: names.length, jobs: names.map(name => ({ name, run_id: 1,
              run_attempt: 1, head_sha: tally.commit, status: 'completed', conclusion: 'success',
              steps: name === 'selftest / test' ? ['Run bun run typecheck', 'Run bun run lint', 'Merge'].map(name =>
                ({ name, status: 'completed', conclusion: 'success' })) : [] })) };
            const apiFor = scenario => {
              const run = structuredClone(originalRun), jobs = structuredClone(originalJobs);
              if (scenario === 'attempt') run.run_attempt = 2;
              if (scenario === 'job') { jobs.jobs.shift(); jobs.total_count = jobs.jobs.length; }
              const steps = jobs.jobs.find(job => job.name === 'selftest / test').steps;
              if (scenario === 'coverage-short') steps.splice(1, 1);
              if (scenario === 'step') steps[0].conclusion = 'skipped';
              let reads = 0;
              return async route => {
                if (route.includes('/attempts/')) return jobs;
                reads++;
                return scenario === 'requery' && reads > 1 ? { ...run, run_attempt: 2 } : run;
              };
            };
            const rows = [];
            console.log = () => {};
            console.error = () => {};
            for (const scenario of ['valid', 'attempt', 'job', 'coverage-short', 'step', 'requery', 'absent', 'unset', 'exit19']) {
              const hasTally = !['absent', 'unset', 'exit19'].includes(scenario);
              const decision = hasTally ? await coveredTallyDecision(root, tally, path, context, apiFor(scenario)) : null;
              const commands = [];
              const env = { GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: context.repository, GITHUB_EVENT_NAME: 'push',
                GITHUB_WORKFLOW_REF: 'sample/core/.github/workflows/release.yml@refs/heads/main',
                RIGC_PREPUBLISH_TALLY: hasTally ? path : scenario === 'absent' ? join(root, 'absent.json') : undefined };
              const code = await runPrepublish(root, env, {
                coverage: (root, doc, path) => coveredTallyDecision(root, doc, path, context, apiFor(scenario)),
                run: (_root, script) => { commands.push(script); return scenario === 'exit19' && script === 'selftest' ? 19 : 0; },
              });
              rows.push({ scenario, decision, commands, code });
            }
            process.stdout.write(JSON.stringify(rows));
          `;
          const result = spawnSync(process.execPath, ['-e', program], { encoding: 'utf8', timeout: 10000,
            env: { ...process.env, TY46_ROOT: coverageRoot, PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`, GITHUB_TOKEN: '', GH_TOKEN: '' } });
          if (result.status !== 0) throw new Error(`coverage subprocess exit ${result.status}: ${result.stderr}`);
          const rows = JSON.parse(result.stdout) as Array<{ scenario: string; decision: TallyDecision | null; commands: string[]; code: number }>;
          const expected = ['valid', 'attempt', 'job', 'coverage-short', 'step', 'requery', 'absent', 'unset', 'exit19'];
          if (rows.map(row => row.scenario).join() !== expected.join()) probes.push('coverage subprocess did not execute the declared scenarios');
          for (const row of rows) {
            const calls = row.scenario === 'valid' ? [] : ['typecheck', 'lint', 'selftest'];
            const exit = row.scenario === 'exit19' ? 19 : 0;
            if (row.commands.join() !== calls.join() || row.code !== exit) probes.push(`${row.scenario}: entry ran [${row.commands}] and exited ${row.code}`);
            if (row.scenario === 'valid' && row.decision?.accepted !== true) probes.push('generated covering tally was not accepted');
            if (['attempt', 'job', 'coverage-short', 'step', 'requery'].includes(row.scenario) &&
              (row.decision?.accepted !== false || !row.decision.reasons.some(reason => reason.startsWith('TALLY_COVERAGE:')))) {
              probes.push(`${row.scenario}: coverage refusal was not named TALLY_COVERAGE`);
            }
          }
          read.push(`generated coverage checker and entry: ${rows.map(row => `${row.scenario} -> ${row.commands.length} commands, exit ${row.code}`).join('; ')}`);
        } catch (error) {
          probes.push(`generated whole-chain coverage regression: ${error instanceof Error ? error.message : String(error)}`);
        } finally {
          rmSync(coverageRoot, { recursive: true, force: true });
        }
      }
      const held = probes.length === 0;
      say(
        'TY46_THE_PUBLISH_ACCEPTS_THE_MERGES_OWN_TALLY_AT_ITS_COMMIT_AND_REFUSES_EVERY_OTHER_BY_NAME',
        held,
        probeDetail(held, probes, read.join('; ')),
        'issue #1249: the publish runs the whole selftest in one process unless a merged tally proves the same gate already ran over ' +
          'exactly this commit; a reader that accepted a red, partial or foreign tally would be a switch that skips the gate',
      );
    }

    // --- TY37: the build-root helper refuses a prefix that could leave the art's directory, by name (issue #1127) --
    {
      const probes: string[] = [];
      const art = mkdtempSync(join(harnessTemp(), 'rigc-ty37-art-'));
      const refusalOf = (prefix: string): string | null => {
        try {
          buildRootIn(art, prefix);
          return null;
        } catch (err) {
          return (err as Error).message;
        }
      };
      const refused: string[] = [];
      for (const prefix of ['../rigc-ty37-escape-', 'nested/rigc-ty37-', '..\\rigc-ty37-escape-', '']) {
        const said = refusalOf(prefix);
        if (said === null) probes.push(`the prefix ${JSON.stringify(prefix)} was accepted`);
        else if (!said.includes(`the prefix ${JSON.stringify(prefix)} is not a plain directory name`) || !said.includes(art)) probes.push(`the prefix ${JSON.stringify(prefix)} was refused without naming itself and the art directory: ${JSON.stringify(said)}`);
        else refused.push(JSON.stringify(prefix));
      }
      const strays = [...readdirSync(art), ...readdirSync(dirname(art)).filter((name) => name.startsWith('rigc-ty37-escape-'))];
      if (strays.length > 0) probes.push(`a refused prefix still made [${strays.join(', ')}]`);
      // The tolerance: a plain name is a fresh directory one level inside the art's.
      const made = buildRootIn(art, 'rigc-ty37-');
      const from = relative(art, made);
      if (dirname(made) !== art || !from.startsWith('rigc-ty37-')) probes.push(`the plain prefix made ${made}, not a directory directly inside ${art}`);
      const held = probes.length === 0;
      say(
        'TY37_THE_BUILD_ROOT_HELPER_REFUSES_A_PREFIX_THAT_COULD_LEAVE_THE_ART_DIRECTORY_BY_NAME',
        held,
        probeDetail(
          held,
          probes,
          `buildRootIn refuses ${refused.join(', ')} before making anything, each naming the prefix and the art directory; a plain prefix makes ${JSON.stringify(from.replace(/[A-Za-z0-9]{6}$/, 'XXXXXX'))} directly inside it`,
        ),
        "issue #1127: every fixture build now lands inside its art's directory so its page names spell no temp directory, and that holds only while the helper cannot be handed a path that leaves it — a prefix is a name, and anything else is refused where it is given",
      );
    }
  }
}
