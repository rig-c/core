import { type GivenDocument, MergeReplay, mergeRefusals, replayFaults, type ShardSpec, shardVerdict } from '../run-tally.ts';
import { probeDetail } from '../../support/report.ts';
import type { ShardMiniature, ShardSay } from './miniature.ts';

export function checkShardMergeControls(
  say: ShardSay,
  m: ShardMiniature,
  parseShardSpec: (value: string) => ShardSpec | string,
): void {
  const { KEYS, SOURCE, miniature, end, shardsOf, one, oneEnd, omegaLine } = m;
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

}
