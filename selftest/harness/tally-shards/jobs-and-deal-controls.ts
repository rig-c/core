import { spawnSync } from 'node:child_process';
import {
  SHARDS_BASE_SPEC,
  type ShardsBase,
  mergeRefusals,
  shardOwner,
  shardPlan,
} from '../run-tally.ts';
import { probeDetail } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import type { ParallelUnit, RunUnits, UnitResult } from '../unit-probe.ts';
import type { ShardMiniature, ShardSay } from './miniature.ts';

export function checkJobsAndDealControls(
  say: ShardSay,
  m: ShardMiniature,
  deps: { parseJobs(value: string): number | string; inParallel: RunUnits },
): void {
  const { KEYS, SOURCE, miniature, end, document, shardsOf, oneEnd } = m;
  const { parseJobs, inParallel } = deps;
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

}
