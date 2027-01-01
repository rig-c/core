import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { type CurrencyContext } from '../context.ts';
import { probeDetail } from '../../../support/report.ts';
import { BUN_YAML, readYaml, reportYamlHole } from '../yaml.ts';
import { createProvenanceFixture } from './provenance-fixture.ts';
import { inspectPlan, type ProvenanceStep, type ProvenanceWorkflow } from './provenance-plan.ts';

// --- CUR133: dispatched provenance names the checked-out commit (#1542)
// Execute the workflow's own guard and publish bodies with git, npm and
// bun replaced by closed mocks. No registry, token or Git operation runs.
export function checkReleaseProvenance(say: CurrencyContext['say'], releaseText: string, packageName: string): void {
  const id = 'CUR133_DISPATCH_PROVENANCE_REFUSES_A_DIFFERENT_SHA_BEFORE_EVERY_PUBLISH_AND_LEAVES_PUSH_UNCHANGED';
  if (BUN_YAML === null) {
    reportYamlHole(id);
  } else {
    const rule = 'PROVENANCE_SHA_MISMATCH';
    const fixture = createProvenanceFixture(packageName);
    const { mock, bin, trace, checkedOut, different } = fixture;
    const publishes = (step: ProvenanceStep): boolean => /\bnpm publish\b/.test(step.run ?? '');
    const inspect = (text: string): { faults: string[]; rows: string[] } => {
      const faults: string[] = [];
      const rows: string[] = [];
      let wf: ProvenanceWorkflow;
      try {
        wf = readYaml(text) as ProvenanceWorkflow;
      } catch (error) {
        return { faults: [`release.yml does not parse: ${String(error)}`], rows };
      }
      const jobs = Object.entries(wf.jobs ?? {}).filter(([, job]) => (job.steps ?? []).some(publishes));
      if (jobs.length !== 1) return { faults: [`${jobs.length} jobs publish, required one guarded job`], rows };
      const steps = jobs[0][1].steps ?? [];
      const guards = steps.map((step, at) => (step.run ?? '').includes(rule) ? at : -1).filter((at) => at >= 0);
      if (guards.length !== 1) return { faults: [`${guards.length} guards name ${rule}, required one`], rows };
      const guard = guards[0];
      const checkout = steps.findIndex((step) => /^actions\/checkout@/.test(step.uses ?? ''));
      const publishSteps = steps.map((step, at) => publishes(step) ? at : -1).filter((at) => at >= 0);
      if (checkout < 0 || checkout >= guard) faults.push('the provenance guard must read HEAD after checkout');
      if (publishSteps.some((at) => at <= guard)) faults.push('the provenance guard must precede every publish, canonical and aliases');
      if (steps[guard].if !== undefined || steps[guard]['continue-on-error'] !== undefined) faults.push('the provenance guard can be skipped or its failure ignored');
      const planMeasured = inspectPlan(wf, steps, fixture, rule);
      faults.push(...planMeasured.faults);
      rows.push(...planMeasured.rows);
      const selected = steps.filter((step, at) => at === guard || publishes(step));
      const scenarios = [
        { name: 'mismatched dispatch', event: 'workflow_dispatch', sha: different, exit: 1, publish: 0, git: 1 },
        { name: 'matching dispatch', event: 'workflow_dispatch', sha: checkedOut, exit: 0, publish: publishSteps.length, git: 1 },
        { name: 'mismatched push', event: 'push', sha: different, exit: 0, publish: publishSteps.length, git: 0 },
      ];
      for (const scenario of scenarios) {
        writeFileSync(trace, '');
        let exit: number | null = 0;
        let output = '';
        for (const step of selected) {
          const ran = spawnSync('/bin/bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', step.run ?? ''], {
            cwd: mock,
            encoding: 'utf8',
            timeout: 5000,
            // PATH contains only the mocks, and env contains no inherited
            // BASH_ENV, credentials or npm configuration.
            env: { PATH: bin, MOCK_TRACE: trace, MOCK_HEAD: checkedOut, GITHUB_EVENT_NAME: scenario.event, GITHUB_SHA: scenario.sha, RUNNER_TEMP: 'mock-runner-temp' },
          });
          exit = ran.status;
          output += ran.stdout ?? '';
          output += ran.stderr ?? '';
          if (ran.error !== undefined) output += String(ran.error);
          if (exit !== 0) break;
        }
        const calls = readFileSync(trace, 'utf8').trim().split('\n').filter(Boolean);
        const published = calls.filter((line) => line.startsWith('npm publish '));
        const reads = calls.filter((line) => line.startsWith('git '));
        const named = output.includes(`::error::${rule}:`) && output.includes(scenario.sha) && output.includes(checkedOut);
        if (exit !== scenario.exit || published.length !== scenario.publish || reads.length !== scenario.git || (scenario.exit === 1 ? !named : output.includes(rule))) {
          faults.push(`${scenario.name}: exit ${exit}, publishes ${published.length}, git reads ${reads.length}, output ${JSON.stringify(output)}; required exit ${scenario.exit}, publishes ${scenario.publish}, git reads ${scenario.git}${scenario.exit === 1 ? ', named refusal with both SHAs' : ', no refusal'}`);
        }
        if (published.some((line) => !line.includes('--provenance'))) faults.push(`${scenario.name}: a publish lost --provenance`);
        rows.push(`${scenario.name}: exit ${exit}, publishes ${published.length}/${publishSteps.length}, git reads ${reads.length}, calls ${JSON.stringify(calls)}, output ${JSON.stringify(output.trim())}`);
      }
      return { faults, rows };
    };
    try {
      const standing = inspect(releaseText);
      const parsed = readYaml(releaseText) as ProvenanceWorkflow;
      const steps = Object.values(parsed.jobs ?? {}).find((job) => (job.steps ?? []).some(publishes))?.steps ?? [];
      const guardBody = steps.find((step) => (step.run ?? '').includes(rule))?.run ?? '';
      const lateGuard = readYaml(releaseText) as ProvenanceWorkflow;
      const lateSteps = Object.values(lateGuard.jobs ?? {}).find((job) => (job.steps ?? []).some(publishes))?.steps ?? [];
      const guardAt = lateSteps.findIndex((step) => (step.run ?? '').includes(rule));
      if (guardAt >= 0) {
        const [moved] = lateSteps.splice(guardAt, 1);
        lateSteps.splice(lateSteps.findIndex(publishes) + 1, 0, moved);
      }
      const planBody = parsed.jobs?.plan?.steps?.find((step) => step.id === 'target')?.run ?? '';
      const changePlan = (from: string, to: string): string | null => {
        if (planBody.split(from).length !== 2) return null;
        const changed = readYaml(releaseText) as ProvenanceWorkflow;
        const step = changed.jobs?.plan?.steps?.find((item) => item.id === 'target');
        if (step === undefined) return null;
        step.run = planBody.replace(from, to);
        return JSON.stringify(changed);
      };
      const guardDeleted = guardBody === '' ? null : releaseText.replace(guardBody.trimEnd().split('\n').map((line) => `          ${line}`).join('\n'), '          :');
      const deletionFaults: string[] = [];
      if (guardDeleted === null || guardDeleted === releaseText) deletionFaults.push('dispatch guard deletion made no edit');
      else {
        const deleted = readYaml(guardDeleted) as ProvenanceWorkflow;
        const deletedSteps = Object.values(deleted.jobs ?? {}).find((job) => (job.steps ?? []).some(publishes))?.steps ?? [];
        const originalAt = steps.findIndex((step) => step.run === guardBody);
        if (originalAt < 0 || deletedSteps[originalAt]?.run?.trim() !== ':') deletionFaults.push('deletion did not replace the intended publish dispatch guard');
        if (deleted.jobs?.plan?.steps?.find((step) => step.id === 'target')?.run !== planBody) deletionFaults.push('dispatch guard deletion changed the plan resolver');
      }
      const plants = [
        { what: 'push comparison reversed', text: changePlan('"$GITHUB_SHA" != "$tag_sha"', '"$GITHUB_SHA" = "$tag_sha"') },
        { what: 'push lookup failure ignored', text: changePlan('if ! tag_sha=', 'if tag_sha=') },
        { what: 'push accepts a short SHA', text: changePlan('^[0-9a-f]{40}$', '^[0-9a-f]{7,40}$') },
        { what: 'push uses short commit ref that rejects the observed annotated tag', text: changePlan('commits/refs%2Ftags%2F$release_tag', 'commits/tags%2F$release_tag') },
        { what: 'push compares a tag object from refs API', text: changePlan('commits/refs%2Ftags%2F$release_tag', 'git/ref/tags/$release_tag') },
        { what: 'push publishes true before comparison', text: changePlan('if [ "$GITHUB_SHA" != "$tag_sha" ]; then', 'echo "publish=true" >> "$GITHUB_OUTPUT"; if [ "$GITHUB_SHA" != "$tag_sha" ]; then') },
        { what: 'non-ancestor tag accepted', text: changePlan('if ! git merge-base --is-ancestor "$tag_sha" refs/remotes/origin/main; then', 'if false; then') },
        { what: 'working-tree package.json read instead of tagged commit', text: changePlan('git show "$tag_sha:package.json"', 'cat package.json') },
        { what: 'gate re-resolves mutable tag', text: releaseText.replace('\n      ref: ${{ needs.plan.outputs.sha || needs.plan.outputs.tag }}\n', '\n      ref: ${{ needs.plan.outputs.tag }}\n') },
        { what: 'checkout re-resolves mutable tag', text: releaseText.replace('          # Do not resolve a push\'s mutable tag again after the plan checked it.\n          ref: ${{ needs.plan.outputs.sha || needs.plan.outputs.tag }}', '          # Do not resolve a push\'s mutable tag again after the plan checked it.\n          ref: ${{ needs.plan.outputs.tag }}') },
        { what: 'recovery loses tag ref', text: changePlan('the tag remains cut; recover with gh workflow run release.yml --ref $release_tag -f tag=$release_tag', 'the tag remains cut; recover with gh workflow run release.yml -f tag=$release_tag') },
        { what: 'guard deleted', text: guardDeleted },
        { what: 'guard after the canonical publish', text: guardAt < 0 ? null : JSON.stringify(lateGuard) },
        { what: 'SHA comparison reversed', text: releaseText.includes('"$GITHUB_SHA" != "$checked_out_sha"') ? releaseText.replace('"$GITHUB_SHA" != "$checked_out_sha"', '"$GITHUB_SHA" = "$checked_out_sha"') : null },
      ];
      const probes: string[] = [...deletionFaults];
      const rows = [...standing.rows];
      for (const plant of plants) {
        if (plant.text === null || plant.text === releaseText) probes.push(`${plant.what}: no edit was made`);
        else {
          const found = inspect(plant.text);
          if (found.faults.length === 0) probes.push(`${plant.what}: no fault fired`);
          rows.push(`${plant.what}: ${found.faults.length} fault(s) — ${found.faults.join('; ')}`);
        }
      }
      const held = standing.faults.length === 0 && probes.length === 0;
      say(id, held, probeDetail(held, [...standing.faults, ...probes], `${rows.length} measured row(s): ${rows.join('; ')}`),
        'issue #1542: checkout does not change the GITHUB_SHA npm records in provenance; a dispatch from another commit must stop before any name is published');
    } finally {
      rmSync(mock, { recursive: true, force: true });
    }
  }
}
