import { type CurrencyContext } from '../context.ts';
import { probeDetail } from '../../../support/report.ts';
import { BUN_YAML, reportYamlHole } from '../yaml.ts';
import { needsOf, parseAll, runLines, termsOf, type ShardedGate } from './workflow-yaml.ts';
import { once, runPlants } from './workflow-plants.ts';

// --- CUR120 ----------------------------------------------------------------
function oneGateFaults(texts: Record<string, string>, { SHARDS_FILE, SHARDS_USES, TALLY_ARTIFACT }: ShardedGate): string[] {
  const faults: string[] = [];
  const all = parseAll(texts, faults);
  if (all === null) return faults;
  const shards = all[SHARDS_FILE];
  if (shards === undefined) return [`there is no .github/workflows/${SHARDS_FILE}`];
  if (shards.on?.workflow_call === undefined) faults.push(`${SHARDS_FILE} is not a reusable workflow (no \`on.workflow_call\`), so nothing can call it`);
  // Where the shards are defined: a step running the selftest under RIGC_SHARD, or a merge.
  for (const [file, flow] of Object.entries(all)) {
    for (const [name, job] of Object.entries(flow.jobs ?? {})) {
      for (const step of job.steps ?? []) {
        const shardRun = runLines(step).includes('bun run selftest') && step.env?.RIGC_SHARD !== undefined;
        const merge = runLines(step).some((line) => /selftest\.ts\s+--merge\b/.test(line));
        if ((shardRun || merge) && file !== SHARDS_FILE) faults.push(`${file} job "${name}" ${shardRun ? 'runs a shard' : 'merges shards'} of its own, a second definition of the gate beside ${SHARDS_FILE}`);
      }
    }
  }
  const shardJobs = Object.entries(shards.jobs ?? {}).filter(([, job]) => (job.steps ?? []).some((step) => runLines(step).includes('bun run selftest') && step.env?.RIGC_SHARD !== undefined));
  const mergeSteps = Object.values(shards.jobs ?? {}).flatMap((job) => (job.steps ?? []).filter((step) => runLines(step).some((line) => /selftest\.ts\s+--merge\b/.test(line))));
  if (shardJobs.length !== 1) faults.push(`${SHARDS_FILE}: ${shardJobs.length} job(s) run the shards, where one matrix does`);
  if (mergeSteps.length !== 1) faults.push(`${SHARDS_FILE}: ${mergeSteps.length} step(s) run \`--merge\`, where one does`);
  else {
    const tallyOut = /--tally-out\s+"?([^"\s]+)"?/.exec(mergeSteps[0].run ?? '')?.[1] ?? null;
    const upload = Object.values(shards.jobs ?? {}).flatMap((job) => job.steps ?? []).find((step) => /actions\/upload-artifact/.test(step.uses ?? '') && step.with?.name === TALLY_ARTIFACT);
    if (tallyOut === null) faults.push(`${SHARDS_FILE}: the merge writes no \`--tally-out\`, so there is no merged tally for a publish to read`);
    else if (upload === undefined) faults.push(`${SHARDS_FILE}: no step uploads "${TALLY_ARTIFACT}"`);
    else if (upload.with?.path?.replace('${{ runner.temp }}', '$RUNNER_TEMP') !== tallyOut) faults.push(`${SHARDS_FILE}: "${TALLY_ARTIFACT}" uploads ${JSON.stringify(upload.with?.path ?? null)} and the merge writes ${JSON.stringify(tallyOut)}`);
  }
  // Both callers call it.
  for (const caller of ['ci.yml', 'release.yml']) {
    const flow = all[caller];
    const calls = Object.entries(flow?.jobs ?? {}).filter(([, job]) => job.uses === SHARDS_USES);
    if (calls.length !== 1) faults.push(`${caller}: ${calls.length} job(s) call ${SHARDS_FILE}, where one does`);
  }
  // ci.yml's `test` is the required check, and it reads the merge's verdict.
  const ci = all['ci.yml'];
  const caller = Object.entries(ci?.jobs ?? {}).find(([, job]) => job.uses === SHARDS_USES)?.[0];
  const test = ci?.jobs?.test;
  if (test === undefined) faults.push('ci.yml has no job named `test`, which is the check pull requests are required to pass');
  else if (caller !== undefined) {
    const reads = (test.steps ?? []).some((step) => Object.values(step.env ?? {}).some((value) =>
      typeof value === 'string' && value.includes(`needs.${caller}.outputs.verdict`)));
    if (!needsOf(test).includes(caller) || !reads) faults.push(`ci.yml's \`test\` does not need "${caller}" and read its \`verdict\` output, so the required check is not the merge's verdict`);
    const lookup = ci?.jobs?.reuse;
    const proof = lookup?.steps?.find((step) => step.id === 'lookup');
    const pinned = 'rig-c/core/.github/actions/tree-verdict@149bca5fc828c60416283de0a1aa570ed33f385f';
    if (proof?.uses !== pinned || proof.with?.declaration !== 'scripts/tree-verdict.json' || proof.with?.purpose !== 'ci' ||
      lookup?.outputs?.reused !== '${{ steps.lookup.outputs.reused }}') faults.push('ci.yml has no pinned lookup and exact reuse output');
    const fresh = ci?.jobs?.[caller];
    if (fresh === undefined || !needsOf(fresh).includes('reuse') ||
      termsOf(fresh.if, '&&')?.join(' && ') !== "!cancelled() && needs.reuse.outputs.reused != 'true'") {
      faults.push('ci.yml does not run the common gate on every uncancelled lookup miss');
    }
    const reuseRead = (test.steps ?? []).some((step) => step.env?.REUSED === '${{ needs.reuse.outputs.reused }}' &&
      step.env?.SOURCE_RUN === '${{ needs.reuse.outputs.run-id }}' &&
      runLines(step).includes('if [ "$REUSED" = true ]; then'));
    if (!needsOf(test).includes('reuse') || !reuseRead) faults.push('ci.yml required test does not read the reuse source beside the actual merge verdict');
    const collector = ci?.jobs?.['tree-verdict-receipt'];
    if (collector === undefined || !needsOf(collector).includes(caller) ||
      termsOf(collector.if, '&&')?.join(' && ') !== 'success()' ||
      !(collector.steps ?? []).some((step) => step.id === 'receipt' && step.run ===
        'bun "$TREE_VERDICT_TOOLS/producer.mjs" --declaration scripts/tree-verdict.json --out "$RUNNER_TEMP/receipt.json"')) {
      faults.push('ci.yml fresh collector does not depend on the covering gate or invokes a different producer');
    }
  }
  return faults;
}

export function checkShardGate(say: CurrencyContext['say'], texts: Record<string, string>, releaseText: string, gate: ShardedGate): void {
  const { SHARDS_FILE, SHARDS_USES, TALLY_ARTIFACT } = gate;
  if (BUN_YAML === null) {
    reportYamlHole('CUR120_CI_AND_RELEASE_CALL_ONE_REUSABLE_SHARDED_GATE_AND_NO_OTHER_WORKFLOW_DEFINES_THE_SHARDS');
  } else {
    const check = (edited: Record<string, string>): string[] => oneGateFaults(edited, gate);
    const standing = check(texts);
    const ciText = texts['ci.yml'] ?? '';
    const shardsText = texts[SHARDS_FILE] ?? '';
    const secondMatrix =
      '\n  shard-again:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n        shard: [1, 2]\n    steps:\n' +
      '      - run: bun run selftest\n        env:\n          RIGC_SHARD: ${{ matrix.shard }}/2\n';
    const { probes, cases } = runPlants(
      texts,
      standing,
      [
        { what: 'ci.yml grows a shard matrix of its own', edit: { 'ci.yml': `${ciText.trimEnd()}\n${secondMatrix}` } },
        { what: 'release.yml merges shards itself', edit: { 'release.yml': once(releaseText, '      - name: Publish to npm\n', '      - run: bun selftest.ts --merge shard-1.json\n      - name: Publish to npm\n') } },
        { what: 'release.yml calls another workflow', edit: { 'release.yml': once(releaseText, `uses: ${SHARDS_USES}`, 'uses: ./.github/workflows/selftest-release.yml') } },
        { what: "ci.yml's test stops reading the merge's verdict", edit: { 'ci.yml': once(ciText, 'needs.selftest.outputs.verdict', 'needs.selftest.result') } },
        { what: "ci.yml's test stops reading the reuse decision", edit: { 'ci.yml': once(ciText, 'REUSED: ${{ needs.reuse.outputs.reused }}', 'REUSED: false') } },
        { what: 'ci.yml runs the gate on a proof hit too', edit: { 'ci.yml': once(ciText, "!cancelled() && needs.reuse.outputs.reused != 'true'", '!cancelled()') } },
        { what: 'ci.yml collects without the actual covering gate', edit: { 'ci.yml': once(ciText, '  tree-verdict-receipt:\n    needs: selftest\n', '  tree-verdict-receipt:\n    needs: reuse\n') } },
        { what: 'the merge stops writing the tally', edit: { [SHARDS_FILE]: once(shardsText, ' --tally-out "$RUNNER_TEMP/selftest_merged.json"', '') } },
        { what: 'the shard job is renamed', edit: { [SHARDS_FILE]: once(shardsText, '    name: shard ${{ matrix.shard }}\n', '    name: part ${{ matrix.shard }}\n') }, quiet: true },
      ],
      check,
    );
    const held = standing.length === 0 && probes.length === 0;
    say(
      'CUR120_CI_AND_RELEASE_CALL_ONE_REUSABLE_SHARDED_GATE_AND_NO_OTHER_WORKFLOW_DEFINES_THE_SHARDS',
      held,
      probeDetail(
        held,
        [...standing, ...probes],
        `${SHARDS_FILE} is a reusable workflow holding the one shard matrix and the one \`--merge\`, which writes the tally it ` +
          `uploads as "${TALLY_ARTIFACT}"; ci.yml and release.yml each call it once and no workflow among ${Object.keys(texts).length} ` +
          `runs a shard or a merge of its own, and ci.yml's \`test\` reads the merge's verdict — over ${cases.length} plant(s): ${cases.join('; ')}`,
      ),
      'issue #1249: release.yml reading a gate that is not the one CI reads would be #1003 again — two environments, one name',
    );
  }
}
