import { type CurrencyContext } from '../context.ts';
import { probeDetail } from '../../../support/report.ts';
import { BUN_YAML, readYaml, reportYamlHole } from '../yaml.ts';
import { needsOf, parseAll, runLines, termsOf, type GraphJob, type GraphWorkflow, type ShardedGate } from './workflow-yaml.ts';
import { once, runPlants } from './workflow-plants.ts';

// Since issue #1504 a push term joined by `||` holds nothing — `plan` runs under one — so "held" means a top-level `&&` term.
function heldToPush(job: { if?: string }): boolean {
  return (termsOf(job.if, '&&') ?? []).includes("github.event_name == 'push'");
}

// --- CUR119 ----------------------------------------------------------------
function graphFaults(
  releaseYml: string,
  otherYml: Record<string, string>,
  { SHARDS_FILE, SHARDS_USES, TALLY_ARTIFACT }: ShardedGate,
): string[] {
  const FETCH = 'bun run fetch-examples';
  const faults: string[] = [];
  const all = parseAll({ 'release.yml': releaseYml, ...otherYml }, faults);
  if (all === null) return faults;
  const wf = all['release.yml'];
  const jobs = Object.entries(wf.jobs ?? {});
  const one = (what: string, match: (job: GraphJob) => boolean): [string, GraphJob] | null => {
    const found = jobs.filter(([, job]) => match(job));
    if (found.length !== 1) {
      faults.push(`release.yml: ${found.length} job(s) ${what} where exactly one does`);
      return null;
    }
    return found[0];
  };
  const plan = one('resolve the release tag', (job) => (job.steps ?? []).some((step) => step.id === 'target'));
  const gate = one(`call ${SHARDS_FILE}`, (job) => job.uses === SHARDS_USES);
  const publish = one('run `npm publish`', (job) => (job.steps ?? []).some((step) => /\bnpm publish\b/.test(step.run ?? '')));
  if (plan === null || gate === null || publish === null) return faults;
  const [planName, planJob] = plan;
  const [gateName, gateJob] = gate;
  const [publishName, publishJob] = publish;
  const resolved = `\${{ needs.${planName}.outputs.publish == 'true' }}`;
  const resolvedTag = `\${{ needs.${planName}.outputs.sha || needs.${planName}.outputs.tag }}`;

  const onPush = (wf.on ?? {}).push as { tags?: string[]; branches?: string[] } | undefined;
  if (!(onPush?.tags ?? []).includes('v*') || (onPush?.branches ?? []).length > 0) {
    faults.push(`release.yml: on.push is ${JSON.stringify(onPush ?? null)}, where tags: ['v*'] with no branches is required`);
  }
  if (jobs.some(([, job]) => (job.steps ?? []).some((step) => /release-please/.test(step.uses ?? '')))) {
    faults.push('release.yml: a job still invokes release-please');
  }
  if (typeof planJob.permissions !== 'object' || planJob.permissions === null || planJob.permissions.contents !== 'read' || Object.keys(planJob.permissions).length !== 1) {
    faults.push(`release.yml: job "${planName}" permissions are ${JSON.stringify(planJob.permissions ?? null)}, not { contents: 'read' }`);
  }

  // The order includes the reuse decision and explicit admission of a skipped gate.
  if (!needsOf(gateJob).includes(planName)) faults.push(`release.yml: job "${gateName}" does not need "${planName}", so the gate can start before a tag exists`);
  if (!needsOf(publishJob).includes(planName)) faults.push(`release.yml: job "${publishName}" does not need "${planName}", so it cannot read the tag it publishes`);
  const reuse = wf.jobs?.reuse, admit = wf.jobs?.admit;
  if (!reuse || !needsOf(reuse).includes(planName) || reuse.if !== resolved ||
    reuse.outputs?.reused !== '${{ steps.lookup.outputs.reused }}' ||
    !reuse.steps?.some(step => step.id === 'lookup' && step.uses ===
      'rig-c/core/.github/actions/tree-verdict@149bca5fc828c60416283de0a1aa570ed33f385f' &&
      step.with?.purpose === 'ci' && step.with?.declaration === 'scripts/tree-verdict.json')) {
    faults.push('release.yml: reuse does not read the pinned source under the resolved cut condition');
  }
  if (!needsOf(gateJob).includes('reuse') || gateJob.if !==
    "${{ !cancelled() && needs.plan.outputs.publish == 'true' && needs.reuse.outputs.reused != 'true' }}") {
    faults.push('release.yml: gate is not the exact uncancelled cut-only lookup-miss fallback');
  }
  if (!admit || ['plan', 'reuse', gateName].some(name => !needsOf(admit).includes(name)) ||
    admit.if !== '${{ !cancelled() }}' || admit.outputs?.ready !== '${{ steps.decision.outputs.ready }}' ||
    !admit.steps?.some(step => step.id === 'decision' && step.env?.GATE_RESULT === '${{ needs.gate.result }}' &&
      step.env?.VERDICT === '${{ needs.gate.outputs.verdict }}')) faults.push('release.yml: admission does not read the actual gate and reuse results');
  if (!needsOf(publishJob).includes('admit') || needsOf(publishJob).includes(gateName) ||
    (publishJob.if ?? '').replace(/^\$\{\{\s*!cancelled\(\)\s*&&\s*/, '${{ ') !== "${{ needs.admit.outputs.ready == 'true' }}") {
    faults.push('release.yml: publish does not use the single admission output');
  } else if (publishJob.if !== "${{ !cancelled() && needs.admit.outputs.ready == 'true' }}") {
    faults.push(`release.yml: publish condition ${JSON.stringify(publishJob.if ?? null)} lacks a status function (!cancelled()), so implicit success() skips publish whenever the reuse path skips "${gateName}"`);
  }
  const planSteps = planJob.steps ?? [];
  const planCheckout = planSteps[0];
  if (!planCheckout || planCheckout.uses !== 'actions/checkout@v4' || planCheckout.with?.ref !== 'main' ||
    String(planCheckout.with?.['fetch-depth'] ?? '') !== '0' || String(planCheckout.with?.['persist-credentials'] ?? '') !== 'false') {
    faults.push(`release.yml: step 1 of job "${planName}" must check out main with fetch-depth: 0 and persist-credentials: false`);
  }
  const target = planSteps.findIndex((step) => step.id === 'target');
  if (target === -1) faults.push(`release.yml: job "${planName}" has no step with id \`target\`, so nothing resolves what ${gateName} and ${publishName} read`);
  else {
    if (target !== 1) faults.push(`release.yml: the resolve step is step ${target + 1} of job "${planName}", where it follows the main checkout (step 1) directly`);
    if (planSteps[target].if !== undefined) faults.push(`release.yml: the resolve step runs under \`if: ${planSteps[target].if}\`, so a run can skip it and leave ${gateName} and ${publishName} nothing to read`);
  }
  for (const output of ['publish', 'tag', 'sha']) {
    const want = `\${{ steps.target.outputs.${output} }}`;
    if (planJob.outputs?.[output] !== want) faults.push(`release.yml: job "${planName}" exports \`${output}\` as ${JSON.stringify(planJob.outputs?.[output] ?? null)}, not ${want}`);
  }
  if ((gateJob.with?.ref ?? '') !== resolvedTag) {
    faults.push(`release.yml: job "${gateName}" calls ${SHARDS_FILE} with ref ${JSON.stringify(gateJob.with?.ref ?? null)}, not the ref "${planName}" resolved (${resolvedTag}), so the gate reads another tree than the publish`);
  }

  // The unconditional reader precedes every pack/publish and consumes the optional fresh tally.
  const steps = publishJob.steps ?? [];
  const at = steps.findIndex((step) => /\bnpm publish\b/.test(step.run ?? ''));
  const reader = steps.findIndex(step => step.id === 'publication-reader');
  if (reader < 0 || reader >= at || steps[reader].run !== 'bun scripts/prepublish_gate.ts' ||
    steps[reader].if !== undefined) faults.push('release.yml: no exact unconditional core reader before publication');
  if ((steps[at]?.run ?? '').includes('npm publish --')) faults.push('release.yml: canonical publication enters the folder hook again');
  if (!(steps[at]?.run ?? '').includes('canonical_tgz="$(npm pack . --pack-destination .)"') ||
    !(steps[at]?.run ?? '').includes('npm publish "$canonical_tgz" --provenance --access public')) faults.push('release.yml: canonical tarball is not the captured root pack');
  const fetch = steps.findIndex((step) => runLines(step).includes(FETCH));
  const download = steps.findIndex((step) => /actions\/download-artifact/.test(step.uses ?? '') && step.with?.name === TALLY_ARTIFACT);
  if (fetch === -1 || fetch > reader) faults.push(`release.yml: ${FETCH} is not before the core reader`);
  if (download === -1 || download > reader || steps[download].if !== "${{ needs.admit.outputs.fresh == 'true' }}") faults.push(`release.yml: the optional fresh tally is not downloaded before the reader`);
  const named = steps[reader]?.env?.RIGC_PREPUBLISH_TALLY;
  const into = download === -1 ? null : steps[download].with?.path ?? null;
  if (named === undefined) faults.push('release.yml: the reader sets no RIGC_PREPUBLISH_TALLY');
  else if (into === null || !named.startsWith(`${into}/`)) faults.push(`release.yml: RIGC_PREPUBLISH_TALLY names ${JSON.stringify(named)}, which is not under the path the tally is downloaded into (${JSON.stringify(into)})`);
  const setters: string[] = [];
  for (const [file, flow] of Object.entries(all)) {
    if (flow.env?.RIGC_PREPUBLISH_TALLY !== undefined) setters.push(`${file}'s workflow env`);
    for (const [name, job] of Object.entries(flow.jobs ?? {})) {
      if (job.env?.RIGC_PREPUBLISH_TALLY !== undefined) setters.push(`${file} job "${name}"'s env`);
      if (Object.values(job.with ?? {}).some((value) => String(value).includes('RIGC_PREPUBLISH_TALLY'))) setters.push(`${file} job "${name}"'s with`);
      (job.steps ?? []).forEach((step, k) => {
        const self = file === 'release.yml' && name === publishName && k === reader;
        if (!self && step.env?.RIGC_PREPUBLISH_TALLY !== undefined) setters.push(`${file} job "${name}" step ${k + 1}'s env`);
        if ((step.run ?? '').includes('RIGC_PREPUBLISH_TALLY')) setters.push(`${file} job "${name}" step ${k + 1}'s run`);
      });
    }
  }
  if (setters.length > 0) faults.push(`RIGC_PREPUBLISH_TALLY is set beyond the reader step, in ${setters.join(', ')}`);

  // Permissions: the OIDC token on the publish job and nowhere else.
  const writesToken = (perms: GraphJob['permissions']): boolean =>
    perms === 'write-all' || (typeof perms === 'object' && perms !== null && perms['id-token'] === 'write');
  if (writesToken(wf.permissions)) faults.push('release.yml: the workflow grants `id-token: write` to every job');
  for (const [name, job] of jobs) {
    if (name !== publishName && writesToken(job.permissions)) faults.push(`release.yml: job "${name}" holds \`id-token: write\`, which only the publish needs`);
  }
  if (!writesToken(publishJob.permissions)) faults.push(`release.yml: job "${publishName}" holds no \`id-token: write\`, so trusted publishing has no token to exchange`);

  // What a dispatch reaches (issue #1504): plan, gate and publish — keyed on
  // the tag plan resolved, held above — and the confirmation, on a
  // `version` alone. Any other job not held to a push is a path of its own.
  if (wf.on?.workflow_dispatch === undefined) faults.push('release.yml takes no `workflow_dispatch`, so this clause reads nothing');
  const versionOnly = ["github.event_name == 'workflow_dispatch'", "inputs.version != ''", "inputs.tag == ''"];
  const confirmations: string[] = [];
  for (const [name, job] of jobs) {
    if (heldToPush(job) || name === planName || name === gateName || name === publishName || name === 'reuse' || name === 'admit') continue;
    const terms = termsOf(job.if, '&&');
    const confirms =
      terms !== null && terms.length === versionOnly.length && versionOnly.every((term) => terms.includes(term)) &&
      job.uses === undefined &&
      (job.steps ?? []).every((step) => !/\bnpm publish\b/.test(step.run ?? '') && !/release-please/.test(step.uses ?? '')) &&
      (job.steps ?? []).some((step) => runLines(step).some((line) => line.startsWith('bun run smoke')));
    if (confirms) confirmations.push(name);
    else faults.push(`release.yml: job "${name}" runs under \`if: ${job.if ?? '(none)'}\`, is not held to a push and is neither ${planName}, ${gateName}, ${publishName} nor the confirmation on a \`version\` dispatch alone, so a workflow_dispatch reaches it`);
  }
  if (confirmations.length !== 1) faults.push(`release.yml: ${confirmations.length} job(s) confirm on a \`version\` dispatch, where one does`);
  return faults;
}

export function checkReleaseGraph(say: CurrencyContext['say'], texts: Record<string, string>, releaseText: string, gate: ShardedGate): void {
  const { SHARDS_FILE } = gate;
  if (BUN_YAML === null) {
    reportYamlHole('CUR119_RELEASE_YML_RUNS_PLAN_THEN_THE_SHARDED_GATE_ON_THE_RESOLVED_TAG_THEN_A_PUBLISH_THAT_READS_ITS_TALLY_AND_A_DISPATCH_REACHES_NO_PATH_OF_ITS_OWN');
  } else {
    const check = (edited: Record<string, string>): string[] =>
      graphFaults(edited['release.yml'] ?? '', Object.fromEntries(Object.entries(edited).filter(([file]) => file !== 'release.yml')), gate);
    const standing = check(texts);
    const gateIf = "    if: ${{ !cancelled() && needs.plan.outputs.publish == 'true' && needs.reuse.outputs.reused != 'true' }}\n    permissions:\n      contents: read # check out the tag\n    uses:";
    const publishIf = "    needs: [plan, admit]\n    if: ${{ !cancelled() && needs.admit.outputs.ready == 'true' }}\n";
    /** `from` → `to` where `from` occurs exactly once, or null — a plant whose anchor is ambiguous has planted nothing it can name. */
    const uniq = (text: string, from: string, to: string): string | null => (text.split(from).length === 2 ? text.replace(from, to) : null);
    const downloadStep = releaseText.slice(releaseText.indexOf('      - name: Download the merged tally the gate wrote\n'), releaseText.indexOf('      # The only chain reader'));
    const moved = ((): string | null => {
      if (!downloadStep.startsWith('      - name: Download')) return null;
      const without = releaseText.replace(downloadStep, '');
      const confirm = '      # docs/ROADMAP_TO_1.0.md\'s fourth condition';
      return without.includes(confirm) ? without.replace(confirm, `${downloadStep}${confirm}`) : null;
    })();
    const { probes, cases } = runPlants(
      texts,
      standing,
      [
        { what: 'the gate stops needing the plan', edit: once(releaseText, '  gate:\n    needs: [plan, reuse]\n', '  gate:\n    needs: reuse\n') },
        { what: 'the publish stops needing admission', edit: once(releaseText, '    needs: [plan, admit]\n', '    needs: [plan]\n') },
        { what: 'the gate loses the resolved condition', edit: once(releaseText, gateIf, gateIf.replace("needs.plan.outputs.publish == 'true'", "github.event_name == 'push'")) },
        { what: 'a dispatch reaches the gate past the resolve step', edit: once(releaseText, gateIf, gateIf.replace("needs.plan.outputs.publish == 'true'", "needs.plan.outputs.publish == 'true' || github.event_name == 'workflow_dispatch'")) },
        { what: 'the publish is keyed on release-please again', edit: uniq(releaseText, publishIf, "    needs: [plan, admit]\n    if: ${{ github.event_name == 'push' && needs.plan.outputs.release_created == 'true' }}\n") },
        { what: 'the publish condition lacks a status function', edit: uniq(releaseText, publishIf, "    needs: [plan, admit]\n    if: ${{ needs.admit.outputs.ready == 'true' }}\n") },
        { what: 'the gate is called on the default branch rather than the tag', edit: uniq(releaseText, '\n      ref: ${{ needs.plan.outputs.sha || needs.plan.outputs.tag }}\n\n', "\n      ref: ''\n\n") },
        { what: 'the plan checkout drops ref: main', edit: uniq(releaseText, '          ref: main\n', '') },
        { what: 'the resolve step is skipped on a dispatch', edit: uniq(releaseText, '        id: target\n', "        id: target\n        if: ${{ github.event_name == 'push' }}\n") },
        { what: 'plan exports the cut tag rather than the resolved one', edit: uniq(releaseText, '      tag: ${{ steps.target.outputs.tag }}\n', '      tag: ${{ steps.release.outputs.tag_name }}\n') },
        { what: 'the confirmation runs on a tag dispatch too', edit: uniq(releaseText, " && inputs.version != '' && inputs.tag == '' }}", ' }}') },
        { what: 'the tally is downloaded after the publish', edit: moved },
        { what: 'the reader stops naming the tally', edit: once(releaseText, '          RIGC_PREPUBLISH_TALLY:', '          RIGC_UNREAD_TALLY:') },
        { what: 'the variable is set on the whole publish job', edit: once(releaseText, '    timeout-minutes: 60\n', '    timeout-minutes: 60\n    env:\n      RIGC_PREPUBLISH_TALLY: /dev/null\n') },
        { what: 'the plan job is handed the OIDC token', edit: once(releaseText, '      contents: read # fetch main history and tags to validate the release commit\n', '      contents: read # fetch main history and tags to validate the release commit\n      id-token: write\n') },
        { what: 'the download step is renamed', edit: once(releaseText, 'name: Download the merged tally the gate wrote', 'name: Tally'), quiet: true },
      ],
      check,
    );
    const held = standing.length === 0 && probes.length === 0;
    say(
      'CUR119_RELEASE_YML_RUNS_PLAN_THEN_THE_SHARDED_GATE_ON_THE_RESOLVED_TAG_THEN_A_PUBLISH_THAT_READS_ITS_TALLY_AND_A_DISPATCH_REACHES_NO_PATH_OF_ITS_OWN',
      held,
      probeDetail(
        held,
        [...standing, ...probes],
        `release.yml's ${Object.keys((readYaml(releaseText) as GraphWorkflow).jobs ?? {}).length} job(s) read as a plan job that resolves the pushed or dispatched tag, then ${SHARDS_FILE} on the resolved tag under ` +
          'a cut-only miss condition, then an admission relay and a publish that fetches the corpus and downloads a fresh merged tally before the named reader; ' +
          'all three publications consume tarballs, with RIGC_PREPUBLISH_TALLY on the reader alone and `id-token: write` on that job alone, and a dispatch ' +
          `that reaches those three jobs or the confirmation on a \`version\` alone, no job of its own — over ${cases.length} plant(s): ${cases.join('; ')}`,
      ),
      'issue #1249: the publish reads a tally instead of running the selftest, which is sound only if the tally is the gate over ' +
        'this tag, with whole-chain coverage checked before all three tarball publications; a dispatched tag follows the same resolve, reuse, gate and admission path',
    );
  }
}
