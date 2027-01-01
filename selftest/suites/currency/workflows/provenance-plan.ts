import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type createProvenanceFixture } from './provenance-fixture.ts';

export interface ProvenanceStep {
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  'continue-on-error'?: boolean | string;
  id?: string;
  with?: Record<string, string>;
}
export interface ProvenanceWorkflow {
  jobs?: Record<string, { steps?: ProvenanceStep[]; with?: Record<string, string>; outputs?: Record<string, string> }>;
}

export function inspectPlan(
  wf: ProvenanceWorkflow,
  steps: ProvenanceStep[],
  { mock, bin, trace, checkedOut, different, packageName }: ReturnType<typeof createProvenanceFixture>,
  rule: string,
): { faults: string[]; rows: string[] } {
  const faults: string[] = [];
  const rows: string[] = [];
  const plan = wf.jobs?.plan;
  const target = plan?.steps?.find((step) => step.id === 'target');
  if (target?.run === undefined) return { faults: ['plan has no executable target body'], rows };
  const pinned = '${{ needs.plan.outputs.sha || needs.plan.outputs.tag }}';
  if (plan?.outputs?.sha !== '${{ steps.target.outputs.sha }}') faults.push('plan must export the verified SHA');
  if (wf.jobs?.gate?.with?.ref !== pinned) faults.push('gate must consume the verified push SHA, with tag fallback only for dispatch');
  if (steps.find((step) => /^actions\/checkout@/.test(step.uses ?? ''))?.with?.ref !== pinned) faults.push('publish checkout must consume the same verified push SHA');
  const tag = 'v1.2.3';
  // Narrow public observations supplied by a read-only API capture:
  // git/git's annotated v2.45.0 short commit ref returned 422, while
  // refs/tags resolved its commit; core's lightweight full ref also resolved.
  // The stubs model those responses; this control is no live API oracle.
  const annotated = { repo: 'git/git', cutTag: 'v2.45.0', expectedCommit: '786a3e4b8d754d2b14b1208b98eeb0a554ef19a8', object: '8be58deda2ccce7d036072ec34439f9fad88204f', refKind: 'tag' };
  const lightweight = { repo: 'rig-c/core', cutTag: 'v2.67.1', expectedCommit: 'ebf243299d5edba458726fd359e84947ded01a7b', refKind: 'commit' };
  interface Scenario {
    name: string; event?: string; ref?: string; cutTag?: string; inputTag?: string; inputVersion?: string;
    commit?: string; sha?: string; localTagSha?: string; localTagExit?: string;
    mainExit?: string; ancestorExit?: string; showExit?: string; pkgJson?: string;
    apiExit?: string; served?: string; latest?: string;
    rule?: string; apiReads?: number; published?: number; refKind?: string;
    repo?: string; expectedCommit?: string; object?: string;
  }
  const scenarios: Scenario[] = [
    { name: 'matching lightweight push', ...lightweight },
    { name: 'matching annotated push', ...annotated },
    { name: 'non-tag push ref refused', ref: 'refs/heads/main', rule: 'RELEASE_REF_NOT_TAG', apiReads: 0 },
    { name: 'invalid tag form on push', ref: 'refs/tags/v1.2', cutTag: 'v1.2', rule: 'RELEASE_TAG_FORM', apiReads: 0 },
    { name: 'prerelease tag on push', ref: 'refs/tags/v1.2.3-rc.1', cutTag: 'v1.2.3-rc.1', rule: 'RELEASE_TAG_PRERELEASE', apiReads: 0 },
    { name: 'mismatching rerun retains cut tag', sha: different, rule: rule },
    { name: 'local tag SHA differs from remote tag SHA', localTagSha: different, rule: rule },
    { name: 'annotated object SHA is not the commit', ...annotated, sha: annotated.object, rule: rule },
    { name: 'lookup fails with plausible SHA', apiExit: '1', rule: 'RELEASE_TAG_UNRESOLVED' },
    ...['', 'null', checkedOut.slice(0, 7), 'g'.repeat(40), `${checkedOut}\n${different}`, `{"sha":"${checkedOut}"}`].map((commit) => ({ name: `invalid commit ${JSON.stringify(commit)}`, commit, rule: 'RELEASE_TAG_UNRESOLVED' })),
    { name: 'invalid cut tag', ref: 'refs/tags/../heads/main', cutTag: '../heads/main', rule: 'RELEASE_TAG_FORM', apiReads: 0 },
    { name: 'tag commit not on origin/main', ancestorExit: '1', rule: 'RELEASE_TAG_NOT_ON_MAIN' },
    { name: 'origin/main missing', mainExit: '1', rule: 'RELEASE_TAG_NOT_ON_MAIN' },
    { name: 'package.json missing at tag commit', showExit: '1', rule: 'RELEASE_TAG_VERSION_MISMATCH' },
    { name: 'package.json wrong name at tag commit', pkgJson: '{"name":"rig-c","version":"1.2.3"}', rule: 'RELEASE_TAG_VERSION_MISMATCH' },
    { name: 'package.json wrong version at tag commit', pkgJson: `{"name":"${packageName}","version":"9.9.9"}`, rule: 'RELEASE_TAG_VERSION_MISMATCH' },
    { name: 'matching dispatch', event: 'workflow_dispatch', apiReads: 1 },
    { name: 'mismatched dispatch', event: 'workflow_dispatch', sha: different, rule: rule, apiReads: 1, published: 0 },
    { name: 'both dispatch inputs precede form check', event: 'workflow_dispatch', inputTag: 'bad', inputVersion: '1.2.3', rule: 'RELEASE_DISPATCH_INPUT', apiReads: 0 },
    { name: 'neither dispatch input', event: 'workflow_dispatch', inputTag: '', rule: 'RELEASE_DISPATCH_INPUT', apiReads: 0 },
    { name: 'invalid dispatch form', event: 'workflow_dispatch', inputTag: 'main', rule: 'RELEASE_TAG_FORM', apiReads: 0 },
    { name: 'prerelease precedes release lookup', event: 'workflow_dispatch', inputTag: 'v1.2.3-rc.1', rule: 'RELEASE_TAG_PRERELEASE', apiReads: 0 },
    { name: 'already published precedes below latest', event: 'workflow_dispatch', served: '1.2.3', latest: '1.2.4', rule: 'RELEASE_ALREADY_PUBLISHED', apiReads: 1 },
    { name: 'below latest', event: 'workflow_dispatch', latest: '1.2.4', rule: 'RELEASE_TAG_BELOW_LATEST', apiReads: 1 },
  ];
  for (const scenario of scenarios) {
    const event = scenario.event ?? 'push';
    const expectedCommit = scenario.expectedCommit ?? checkedOut;
    const scenarioTag = scenario.cutTag ?? (event === 'workflow_dispatch' ? (scenario.inputTag ?? tag) : tag);
    const scenarioVersion = scenarioTag.replace(/^v/, '');
    const repo = scenario.repo ?? 'mock/core';
    const tagObject = scenario.object ?? '3'.repeat(40);
    const recovery = `gh workflow run release.yml --ref ${scenarioTag} -f tag=${scenarioTag}`;
    const sha = scenario.sha ?? expectedCommit;
    const outputFile = join(mock, 'outputs.txt');
    writeFileSync(outputFile, '');
    writeFileSync(trace, '');
    // The cut is a fixture that predates plan. The mock never cuts or
    // removes it; refusal must preserve it, just as a failed job does.
    const cutFile = join(mock, 'already-cut-tag.txt');
    writeFileSync(cutFile, `${scenarioTag}\n${expectedCommit}\n`);
    const env = {
      PATH: bin, MOCK_TRACE: trace, MOCK_HEAD: expectedCommit,
      MOCK_COMMIT: scenario.commit ?? expectedCommit, MOCK_API_EXIT: scenario.apiExit ?? '0', MOCK_KIND: scenario.refKind ?? 'commit', MOCK_OBJECT: tagObject,
      MOCK_LOCAL_TAG_SHA: scenario.localTagSha ?? expectedCommit, MOCK_LOCAL_TAG_EXIT: scenario.localTagExit ?? '0',
      MOCK_MAIN_SHA: expectedCommit, MOCK_MAIN_EXIT: scenario.mainExit ?? '0', MOCK_ANCESTOR_EXIT: scenario.ancestorExit ?? '0',
      MOCK_SHOW_EXIT: scenario.showExit ?? '0', MOCK_PKG_JSON: scenario.pkgJson ?? JSON.stringify({ name: packageName, version: scenarioVersion }),
      MOCK_SERVED: scenario.served ?? '', MOCK_LATEST: scenario.latest ?? '1.2.2',
      EVENT: event, REF: scenario.ref ?? `refs/tags/${scenarioTag}`, CUT_TAG: scenarioTag,
      INPUT_TAG: scenario.inputTag ?? tag, INPUT_VERSION: scenario.inputVersion ?? '',
      REPO: repo, GITHUB_SHA: sha, GITHUB_EVENT_NAME: event, GITHUB_OUTPUT: outputFile, RUNNER_TEMP: 'mock-runner-temp',
    };
    const run = (body: string) => spawnSync('/bin/bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', body], { cwd: mock, encoding: 'utf8', timeout: 5000, env });
    const resolved = run(target.run);
    const outputs = Object.fromEntries(readFileSync(outputFile, 'utf8').trim().split('\n').filter(Boolean).map((line) => line.split('=')));
    let exit = resolved.status;
    let output = `${resolved.stdout ?? ''}${resolved.stderr ?? ''}`;
    if (resolved.error !== undefined) output += String(resolved.error);
    // Follow the real publish condition only after a successful plan,
    // then execute its existing guard and all three actual publish bodies.
    if (exit === 0 && outputs.publish === 'true') {
      for (const step of steps.filter((step) => (step.run ?? '').includes(rule) || /\bnpm publish\b/.test(step.run ?? ''))) {
        const ran = run(step.run ?? '');
        exit = ran.status;
        output += `${ran.stdout ?? ''}${ran.stderr ?? ''}`;
        if (ran.error !== undefined) output += String(ran.error);
        if (exit !== 0) break;
      }
    }
    const calls = readFileSync(trace, 'utf8').trim().split('\n').filter(Boolean);
    const published = calls.filter((line) => line.startsWith('npm publish '));
    const api = calls.filter((line) => line.startsWith('gh api '));
    const wantExit = scenario.rule === undefined ? 0 : 1;
    const wantPublished = scenario.published ?? (wantExit === 0 ? 3 : 0);
    if (exit !== wantExit || published.length !== wantPublished) faults.push(`${scenario.name}: exit ${exit}, publishes ${published.length}, required ${wantExit}/${wantPublished}; ${JSON.stringify(output)}`);
    if (api.length !== (scenario.apiReads ?? 1) || calls.some((line) => line.startsWith('gh api ') && line !== `gh api repos/${repo}/commits/refs%2Ftags%2F${scenarioTag} --jq .sha`)) faults.push(`${scenario.name}: unexpected commits API reads ${JSON.stringify(api)}`);
    if (scenario.rule !== undefined && !output.includes(`::error::${scenario.rule}:`)) faults.push(`${scenario.name}: missing named refusal ${scenario.rule}`);
    if (scenario.rule !== undefined && Object.keys(outputs).length !== 0) faults.push(`${scenario.name}: plan emitted outputs before refusal ${JSON.stringify(outputs)}`);
    if (scenario.rule === rule && (!output.includes(sha) || !output.includes(expectedCommit))) faults.push(`${scenario.name}: refusal must name both full SHAs`);
    if (event === 'push' && scenario.rule === rule && scenario.localTagSha === undefined && (!output.includes(recovery) || !output.includes('the tag remains cut'))) faults.push(`${scenario.name}: refusal must retain the cut and give exact recovery ${recovery}`);
    if (wantExit === 0 && JSON.stringify(outputs) !== JSON.stringify({ publish: 'true', tag: scenarioTag, sha: expectedCommit })) faults.push(`${scenario.name}: wrong verified outputs ${JSON.stringify(outputs)}`);
    if (readFileSync(cutFile, 'utf8') !== `${scenarioTag}\n${expectedCommit}\n`) faults.push(`${scenario.name}: cut tag changed`);
    if (published.some((line) => !line.includes('--provenance'))) faults.push(`${scenario.name}: publish lost provenance`);
    rows.push(`${scenario.name}${scenario.refKind === 'tag' ? ` (annotated object ${tagObject}, commits API ${expectedCommit})` : ''}: exit ${exit}, publishes ${published.length}/3, outputs ${JSON.stringify(outputs)}, calls ${JSON.stringify(calls)}, output ${JSON.stringify(output.trim())}`);
  }
  return { faults, rows };
}
