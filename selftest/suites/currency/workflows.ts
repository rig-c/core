import { judgeSquash, parseFaults, squashSubject, squashText } from '../../../scripts/commit_parse.ts';
import { literalPattern } from '../../support/doc-text.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { probeDetail } from '../../support/report.ts';
import { type CurrencyContext } from './context.ts';
import { BUN_YAML, readYaml, reportYamlHole } from './yaml.ts';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function checkWorkflows({ say, root, packageName }: CurrencyContext): void {
  // --- CUR119/CUR120: the release run's graph, and the one gate both workflows call (issue #1249)
  //
  // The release calls the same shards and merge as CI over the resolved tag.
  // The named reader accepts complete tree proof or exact tally coverage before
  // its original chain. Run 42069082954's six selftest steps total 2203 s;
  // typecheck 22 s + lint 21 s give a 2246 s fallback work budget. The publish
  // cap adds 900 s registry wait + 454 s margin = 3600 s. This sums observed
  // shard work rather than measuring a one-process fallback. That trade is
  // only sound in one order, and
  // CUR119 holds it: `plan` first, the gate on the tag `plan` resolved
  // under the one condition `plan` resolved, the publish after the gate with
  // the corpus fetched and the tally downloaded first, `RIGC_PREPUBLISH_TALLY`
  // set on the publish step and nowhere else, the OIDC token on the publish job
  // alone, and a dispatch reaching the confirmation or — through `plan`'s
  // resolve step — the same gate and publish, never a job of its own (issue
  // #1504; CUR131 holds the dispatch's refusals). CUR120 holds the other half of the premise:
  // the gate release.yml reads is the gate ci.yml reads — one reusable workflow,
  // called by both, and no second definition of the shards anywhere in the tree.
  {
    interface GraphStep {
      name?: string;
      id?: string;
      run?: string;
      uses?: string;
      if?: string;
      env?: Record<string, string>;
      with?: Record<string, string>;
    }
    interface GraphJob {
      needs?: string | string[];
      if?: string;
      uses?: string;
      with?: Record<string, string>;
      env?: Record<string, string>;
      permissions?: Record<string, string> | string;
      outputs?: Record<string, string>;
      steps?: GraphStep[];
    }
    interface GraphWorkflow {
      on?: Record<string, unknown>;
      env?: Record<string, string>;
      permissions?: Record<string, string> | string;
      jobs?: Record<string, GraphJob>;
    }
    const SHARDS_FILE = 'selftest-shards.yml';
    const SHARDS_USES = `./.github/workflows/${SHARDS_FILE}`;
    const TALLY_ARTIFACT = 'selftest-merged-tally';
    const FETCH = 'bun run fetch-examples';
    const parseAll = (texts: Record<string, string>, faults: string[]): Record<string, GraphWorkflow> | null => {
      const parsed: Record<string, GraphWorkflow> = {};
      for (const [file, text] of Object.entries(texts)) {
        try {
          parsed[file] = readYaml(text) as GraphWorkflow;
        } catch (error) {
          faults.push(`${file} does not parse as YAML: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      return faults.length > 0 ? null : parsed;
    };
    const needsOf = (job: GraphJob): string[] => (job.needs === undefined ? [] : Array.isArray(job.needs) ? job.needs : [job.needs]);
    const runLines = (step: GraphStep): string[] => (step.run ?? '').split('\n').map((line) => line.trim());
    /** The terms of a condition joined by `op` at its top level, `${{ }}` and whitespace normalised; null when it also joins by the other operator. */
    const termsOf = (condition: string | undefined, op: '&&' | '||'): string[] | null => {
      const bare = (condition ?? '').trim().replace(/^\$\{\{\s*/, '').replace(/\s*\}\}$/, '').replace(/\s+/g, ' ');
      if (bare.includes(op === '&&' ? '||' : '&&')) return null;
      return bare.split(op).map((term) => term.trim());
    };
    // Since issue #1504 a push term joined by `||` holds nothing — `plan` runs under one — so "held" means a top-level `&&` term.
    const heldToPush = (job: { if?: string }): boolean => (termsOf(job.if, '&&') ?? []).includes("github.event_name == 'push'");

    // --- CUR119 ----------------------------------------------------------------
    const graphFaults = (releaseYml: string, otherYml: Record<string, string>): string[] => {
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
    };

    // --- CUR120 ----------------------------------------------------------------
    const oneGateFaults = (texts: Record<string, string>): string[] => {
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
    };

    const workflowsDir = join(root, '.github', 'workflows');
    const texts: Record<string, string> = Object.fromEntries(
      readdirSync(workflowsDir)
        .filter((file) => /\.ya?ml$/.test(file))
        .sort()
        .map((file) => [file, readFileSync(join(workflowsDir, file), 'utf8')] as const),
    );
    const releaseText = texts['release.yml'] ?? '';
    const once = (text: string, from: string, to: string): string | null => (text.includes(from) ? text.replace(from, to) : null);
    const runPlants = (
      standing: string[],
      plants: Array<{ what: string; edit: string | null | Record<string, string | null>; quiet?: boolean }>,
      check: (edited: Record<string, string>) => string[],
    ): { probes: string[]; cases: string[] } => {
      const probes: string[] = [];
      const cases: string[] = [];
      for (const plant of plants) {
        const edits = typeof plant.edit === 'string' || plant.edit === null ? { 'release.yml': plant.edit } : plant.edit;
        if (Object.values(edits).some((text) => text === null)) {
          probes.push(`"${plant.what}": the edit found nothing to change, so this plant was never made`);
          continue;
        }
        const raised = raisedBy(check({ ...texts, ...(edits as Record<string, string>) }), { was: standing });
        if (plant.quiet === true) {
          if (raised.length > 0) probes.push(`"${plant.what}" changes nothing this gate is about and ${raised.length} fault(s) fired: ${raised[0].slice(0, 160)}`);
          cases.push(`${plant.what} -> quiet`);
          continue;
        }
        if (raised.length === 0) probes.push(`"${plant.what}" was planted and this gate did not fire`);
        cases.push(`${plant.what} -> ${raised.length}`);
      }
      return { probes, cases };
    };

    if (BUN_YAML === null) {
      reportYamlHole('CUR119_RELEASE_YML_RUNS_PLAN_THEN_THE_SHARDED_GATE_ON_THE_RESOLVED_TAG_THEN_A_PUBLISH_THAT_READS_ITS_TALLY_AND_A_DISPATCH_REACHES_NO_PATH_OF_ITS_OWN');
    } else {
      const check = (edited: Record<string, string>): string[] =>
        graphFaults(edited['release.yml'] ?? '', Object.fromEntries(Object.entries(edited).filter(([file]) => file !== 'release.yml')));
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

    if (BUN_YAML === null) {
      reportYamlHole('CUR120_CI_AND_RELEASE_CALL_ONE_REUSABLE_SHARDED_GATE_AND_NO_OTHER_WORKFLOW_DEFINES_THE_SHARDS');
    } else {
      const standing = oneGateFaults(texts);
      const ciText = texts['ci.yml'] ?? '';
      const shardsText = texts[SHARDS_FILE] ?? '';
      const secondMatrix =
        '\n  shard-again:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n        shard: [1, 2]\n    steps:\n' +
        '      - run: bun run selftest\n        env:\n          RIGC_SHARD: ${{ matrix.shard }}/2\n';
      const { probes, cases } = runPlants(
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
        oneGateFaults,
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

    // --- CUR131: a cut tag is republished by dispatch through the same gate (issue #1504)
    //
    // 🚨 A cut whose publish failed after the tag could not be recovered by a
    // re-run: release-please, which cut the tags then, no longer reported
    // `release_created` for a tag it had cut, so `gate` and
    // `publish` were skipped and the registry kept the
    // previous version, while a publish by hand loses provenance and the
    // trusted publisher names release.yml. The repair is a `tag` dispatch whose
    // resolve step in `plan` feeds the same `gate` and the same `publish` —
    // CUR119 holds that it is the same graph; this holds the dispatch itself:
    // the two optional inputs, `plan`'s `if`, the
    // resolve step naming each refusal in order, the two
    // registry reads under package.json's name, the inputs reaching the script
    // through env alone, every reader of the tag reading the resolved one, the
    // confirmation on a `version` alone, and RELEASING.md saying all of it.
    // Ported from the sibling repository's control for the same repair, onto
    // this repository's three-job graph. Issue #1509 added the prerelease
    // refusal: the publish steps pass no `--tag`, so a prerelease dispatched
    // above the registry's latest would otherwise go out under latest.
    if (BUN_YAML === null) {
      reportYamlHole('CUR131_A_CUT_TAG_IS_REPUBLISHED_BY_DISPATCH_THROUGH_THE_SAME_GATE_AND_PUBLISH_AND_EACH_REFUSAL_IS_NAMED');
    } else {
      const REFUSALS = ['RELEASE_DISPATCH_INPUT', 'RELEASE_REF_NOT_TAG', 'RELEASE_TAG_FORM', 'RELEASE_TAG_PRERELEASE', 'RELEASE_TAG_UNRESOLVED', 'PROVENANCE_SHA_MISMATCH', 'RELEASE_TAG_NOT_ON_MAIN', 'RELEASE_TAG_VERSION_MISMATCH', 'RELEASE_ALREADY_PUBLISHED', 'RELEASE_TAG_BELOW_LATEST'] as const;
      const UNPUBLISHED_CUT_LINE = 'a failure after the tag leaves a version unpublished; the next cut carries it, or the tag is republished by dispatch.';
      const DISPATCH = 'gh workflow run release.yml --ref vX.Y.Z -f tag=';
      const PLAN_TERMS = ["github.event_name == 'push'", "inputs.tag != ''", "inputs.version == ''"];
      const CONFIRM_TERMS = ["github.event_name == 'workflow_dispatch'", "inputs.version != ''", "inputs.tag == ''"];
      interface DispatchInput {
        required?: boolean;
        type?: string;
      }
      const sameTerms = (condition: string | undefined, op: '&&' | '||', want: readonly string[]): boolean => {
        const terms = termsOf(condition, op);
        return terms !== null && terms.length === want.length && want.every((term) => terms.includes(term));
      };
      const republishFaults = (yml: string, doc: string): string[] => {
        let wf: GraphWorkflow;
        try {
          wf = readYaml(yml) as GraphWorkflow;
        } catch (error) {
          return [`release.yml does not parse as YAML: ${error instanceof Error ? error.message : String(error)}`];
        }
        const faults: string[] = [];
        const dispatch = wf.on?.workflow_dispatch as { inputs?: Record<string, DispatchInput> } | null | undefined;
        const inputs = dispatch?.inputs ?? {};
        for (const name of ['tag', 'version']) {
          const input = inputs[name];
          if (input === undefined) faults.push(`release.yml: workflow_dispatch has no \`${name}\` input`);
          else if (input.required !== false || input.type !== 'string') {
            faults.push(`release.yml: the dispatch input \`${name}\` is ${JSON.stringify({ required: input.required ?? null, type: input.type ?? null })}, where an optional string is what lets a dispatch give the other input alone`);
          }
        }
        const jobs = Object.entries(wf.jobs ?? {});
        const planEntry = jobs.find(([, job]) => (job.steps ?? []).some((step) => step.id === 'target'));
        const gateEntry = jobs.find(([, job]) => job.uses === SHARDS_USES);
        const publishEntry = jobs.find(([, job]) => (job.steps ?? []).some((step) => /\bnpm publish\b/.test(step.run ?? '')));
        if (planEntry === undefined || gateEntry === undefined || publishEntry === undefined) {
          faults.push(`release.yml: no ${planEntry === undefined ? 'tag-resolve job' : gateEntry === undefined ? `job calling ${SHARDS_FILE}` : 'job running `npm publish`'}, so the republish path has nothing to read`);
          return faults;
        }
        const [planName, planJob] = planEntry;
        if (!sameTerms(planJob.if, '||', PLAN_TERMS)) {
          faults.push(`release.yml: the plan job "${planName}" runs under ${JSON.stringify(planJob.if ?? null)}, where ${PLAN_TERMS.join(' || ')} admits a push and every dispatch but a confirmation alone`);
        }
        const steps = planJob.steps ?? [];
        const planCheckout = steps[0];
        if (!planCheckout || planCheckout.uses !== 'actions/checkout@v4' || planCheckout.with?.ref !== 'main' ||
          String(planCheckout.with?.['fetch-depth'] ?? '') !== '0' || String(planCheckout.with?.['persist-credentials'] ?? '') !== 'false') {
          faults.push(`release.yml: the plan job "${planName}" does not check out main with fetch-depth: 0 and persist-credentials: false before resolving the tag`);
        }
        const target = steps.findIndex((step) => step.id === 'target');
        if (target === -1) faults.push(`release.yml: the plan job "${planName}" has no step with id \`target\` resolving the tag to publish`);
        else {
          const step = steps[target];
          if (target !== 1) faults.push(`release.yml: the resolve step is step ${target + 1} of "${planName}", where it follows the main checkout directly`);
          if (step.if !== undefined) faults.push(`release.yml: the resolve step runs under ${JSON.stringify(step.if)}, so a dispatch could skip its refusals`);
          const run = step.run ?? '';
          const at = REFUSALS.map((code) => run.indexOf(`::error::${code}:`));
          REFUSALS.forEach((code, k) => {
            if (at[k] === -1) faults.push(`release.yml: the resolve step never prints \`::error::${code}:\`, so that refusal is not made by name`);
          });
          const found = REFUSALS.filter((_, k) => at[k] !== -1);
          const order = [...found].sort((a, b) => at[REFUSALS.indexOf(a)] - at[REFUSALS.indexOf(b)]);
          if (order.join() !== found.join()) faults.push(`release.yml: the resolve step refuses in the order ${order.join(', ')}, out of order against ${REFUSALS.join(', ')}`);
          if (!run.includes(`npm view "${packageName}" version`)) faults.push(`release.yml: the resolve step does not read \`npm view "${packageName}" version\`, so a tag below the registry's latest is not refused`);
          if (!run.includes(`npm view "${packageName}@$version" version`)) faults.push(`release.yml: the resolve step does not read \`npm view "${packageName}@$version" version\`, so a version the registry serves is not refused under the package's name`);
          for (const [variable, source] of [['EVENT', '${{ github.event_name }}'], ['REF', '${{ github.ref }}'], ['INPUT_TAG', '${{ inputs.tag }}'], ['INPUT_VERSION', '${{ inputs.version }}'], ['GH_TOKEN', '${{ github.token }}'], ['REPO', '${{ github.repository }}']] as const) {
            if (step.env?.[variable] !== source) faults.push(`release.yml: the resolve step's env does not set ${variable} to ${source}`);
          }
        }
        for (const output of ['publish', 'tag', 'sha']) {
          if (planJob.outputs?.[output] !== `\${{ steps.target.outputs.${output} }}`) faults.push(`release.yml: the plan job exports \`${output}\` as ${JSON.stringify(planJob.outputs?.[output] ?? null)}, not the resolve step's`);
        }
        const tag = `\${{ needs.${planName}.outputs.tag }}`;
        const ref = `\${{ needs.${planName}.outputs.sha || needs.${planName}.outputs.tag }}`;
        const gateCondition = "${{ !cancelled() && needs.plan.outputs.publish == 'true' && needs.reuse.outputs.reused != 'true' }}";
        const publishCondition = "${{ !cancelled() && needs.admit.outputs.ready == 'true' }}";
        if (gateEntry[1].if !== gateCondition) faults.push(`release.yml: job "${gateEntry[0]}" runs under a different cut-only miss condition`);
        if (!needsOf(publishEntry[1]).includes('admit') ||
          (publishEntry[1].if ?? '').replace(/^\$\{\{\s*!cancelled\(\)\s*&&\s*/, '${{ ') !== "${{ needs.admit.outputs.ready == 'true' }}") {
          faults.push(`release.yml: job "${publishEntry[0]}" runs under a different admission condition`);
        } else if (publishEntry[1].if !== publishCondition) {
          faults.push(`release.yml: job "${publishEntry[0]}" condition ${JSON.stringify(publishEntry[1].if ?? null)} lacks a status function (!cancelled()), so implicit success() skips it whenever the reuse path skips "${gateEntry[0]}"`);
        }
        if (gateEntry[1].with?.ref !== ref) faults.push(`release.yml: job "${gateEntry[0]}" calls ${SHARDS_FILE} with ref ${JSON.stringify(gateEntry[1].with?.ref ?? null)}, not ${ref}`);
        const publishSteps = publishEntry[1].steps ?? [];
        const checkout = publishSteps.find((step) => /^actions\/checkout@/.test(step.uses ?? ''));
        if (checkout?.with?.ref !== ref) faults.push(`release.yml: job "${publishEntry[0]}" checks out ${JSON.stringify(checkout?.with?.ref ?? null)}, not ${ref}`);
        const confirmation = publishSteps.find((step) => runLines(step).some((line) => line.startsWith('bun run smoke')));
        if (confirmation?.env?.TAG_NAME !== tag) faults.push(`release.yml: the confirmation in job "${publishEntry[0]}" reads TAG_NAME ${JSON.stringify(confirmation?.env?.TAG_NAME ?? null)}, not ${tag}`);
        for (const [name, job] of jobs) {
          if (name !== planName && /outputs\.(?:release_created|tag_name)\b/.test(JSON.stringify(job).replace(/steps\.release\.outputs/g, ''))) {
            faults.push(`release.yml: job "${name}" reads ${planName}'s release_created or tag_name, which a dispatch never sets; it reads the resolved \`publish\` and \`tag\``);
          }
        }
        const confirms = jobs.filter(([name, job]) => name !== publishEntry[0] && (job.steps ?? []).some((step) => runLines(step).some((line) => line.startsWith('bun run smoke'))));
        if (confirms.length !== 1) faults.push(`release.yml: ${confirms.length} job(s) besides "${publishEntry[0]}" confirm, where the confirm job alone does`);
        for (const [name, job] of confirms) {
          if (!sameTerms(job.if, '&&', CONFIRM_TERMS)) faults.push(`release.yml: the confirm job "${name}" runs under ${JSON.stringify(job.if ?? null)}, where ${CONFIRM_TERMS.join(' && ')} keeps it to a \`version\` dispatch alone`);
        }
        for (const [name, job] of jobs) {
          for (const step of job.steps ?? []) {
            if (/\$\{\{[^}]*\binputs\./.test(step.run ?? '')) faults.push(`release.yml: "${step.name ?? step.uses ?? '(unnamed)'}" in job "${name}" interpolates an input into its script; inputs reach a run block through env only`);
          }
        }
        if (!doc.includes(UNPUBLISHED_CUT_LINE)) faults.push(`RELEASING.md does not carry "${UNPUBLISHED_CUT_LINE}"`);
        if (!doc.includes(DISPATCH)) faults.push(`RELEASING.md does not give the dispatch \`${DISPATCH}\``);
        for (const code of REFUSALS) if (!doc.includes(code)) faults.push(`RELEASING.md does not name the refusal ${code}`);
        return faults;
      };

      const releasingText = readFileSync(join(root, 'RELEASING.md'), 'utf8');
      const standing = republishFaults(releaseText, releasingText);
      /** `from` → `to` where `from` occurs exactly once, or null: an ambiguous anchor plants nothing it can name. */
      const one = (text: string, from: string, to: string): string | null => (text.split(from).length === 2 ? text.replace(from, to) : null);
      /** The two refusal codes' `::error::` lines exchanged in place, or null when either is not there exactly once. */
      const swapped = (first: string, second: string): string | null => {
        const a = `::error::${first}:`;
        const b = `::error::${second}:`;
        const marked = one(releaseText, a, '\u0000');
        const moved = marked === null ? null : one(marked, b, a);
        return moved === null ? null : moved.replace('\u0000', b);
      };
      const plants: Array<{ what: string; yml: string | null; doc?: string | null; want: string; quiet?: boolean }> = [
        { what: 'the tag input dropped', yml: one(releaseText, '      tag:\n        description:', '      tagged:\n        description:'), want: 'no `tag` input' },
        { what: 'the version input required again', yml: one(releaseText, '(leave tag empty)\n        required: false', '(leave tag empty)\n        required: true'), want: 'the dispatch input `version`' },
        { what: 'the plan job runs on a push only', yml: one(releaseText, "    if: ${{ github.event_name == 'push' || inputs.tag != '' || inputs.version == '' }}\n", "    if: ${{ github.event_name == 'push' }}\n"), want: 'the plan job "plan" runs under' },
        { what: 'the plan checkout drops fetch-depth: 0', yml: one(releaseText, '          fetch-depth: 0\n', '          fetch-depth: 1\n'), want: 'does not check out main with fetch-depth: 0' },
        { what: 'the resolve step skipped on a dispatch', yml: one(releaseText, '        id: target\n', "        id: target\n        if: ${{ github.event_name == 'push' }}\n"), want: 'could skip its refusals' },
        { what: 'the gate keyed on release-please again', yml: one(releaseText, "    needs: [plan, reuse]\n    if: ${{ !cancelled() && needs.plan.outputs.publish == 'true' && needs.reuse.outputs.reused != 'true' }}\n", "    needs: plan\n    if: ${{ github.event_name == 'push' && needs.plan.outputs.release_created == 'true' }}\n"), want: 'job "gate" runs under' },
        { what: 'the publish admits any dispatch', yml: one(releaseText, "    needs: [plan, admit]\n    if: ${{ !cancelled() && needs.admit.outputs.ready == 'true' }}\n", "    needs: [plan, gate]\n    if: ${{ needs.plan.outputs.publish == 'true' || github.event_name == 'workflow_dispatch' }}\n"), want: 'job "publish" runs under' },
        { what: 'the publish condition lacks a status function', yml: one(releaseText, "    needs: [plan, admit]\n    if: ${{ !cancelled() && needs.admit.outputs.ready == 'true' }}\n", "    needs: [plan, admit]\n    if: ${{ needs.admit.outputs.ready == 'true' }}\n"), want: 'lacks a status function (!cancelled()), so implicit success() skips it whenever the reuse path skips "gate"' },
        { what: 'the gate reads the cut tag again', yml: one(releaseText, '\n      ref: ${{ needs.plan.outputs.sha || needs.plan.outputs.tag }}\n', '\n      ref: ${{ needs.plan.outputs.tag_name }}\n'), want: 'with ref' },
        { what: 'the publish checks out the cut tag again', yml: one(releaseText, '          # Do not resolve a push\'s mutable tag again after the plan checked it.\n          ref: ${{ needs.plan.outputs.sha || needs.plan.outputs.tag }}\n', '          # Do not resolve a push\'s mutable tag again after the plan checked it.\n          ref: ${{ needs.plan.outputs.tag_name }}\n'), want: 'checks out' },
        { what: 'the confirmation reads the cut tag again', yml: one(releaseText, 'TAG_NAME: ${{ needs.plan.outputs.tag }}', 'TAG_NAME: ${{ needs.plan.outputs.tag_name }}'), want: 'reads TAG_NAME' },
        { what: 'plan exports the cut tag', yml: one(releaseText, '      tag: ${{ steps.target.outputs.tag }}\n', '      tag: ${{ steps.release.outputs.tag_name }}\n'), want: 'exports `tag`' },
        { what: 'the dispatch-input refusal unnamed', yml: releaseText.includes('::error::RELEASE_DISPATCH_INPUT:') ? releaseText.split('::error::RELEASE_DISPATCH_INPUT:').join('::error::') : null, want: 'RELEASE_DISPATCH_INPUT' },
        { what: 'the form refusal unnamed', yml: one(releaseText, '::error::RELEASE_TAG_FORM:', '::error::'), want: 'RELEASE_TAG_FORM' },
        { what: 'the prerelease refusal unnamed', yml: one(releaseText, '::error::RELEASE_TAG_PRERELEASE:', '::error::'), want: 'RELEASE_TAG_PRERELEASE' },
        { what: 'the form and prerelease refusals swapped', yml: swapped('RELEASE_TAG_FORM', 'RELEASE_TAG_PRERELEASE'), want: 'out of order' },
        { what: 'the already-published and below-latest refusals swapped', yml: swapped('RELEASE_ALREADY_PUBLISHED', 'RELEASE_TAG_BELOW_LATEST'), want: 'out of order' },
        { what: 'the latest read dropped', yml: one(releaseText, `npm view "${packageName}" version`, `npm view "${packageName}" dist-tags`), want: "below the registry's latest is not refused" },
        { what: 'the served read under another name', yml: one(releaseText, `npm view "${packageName}@$version" version`, 'npm view "other@$version" version'), want: "under the package's name" },
        { what: 'the tag input fed from the version', yml: one(releaseText, 'INPUT_TAG: ${{ inputs.tag }}', 'INPUT_TAG: ${{ inputs.version }}'), want: 'does not set INPUT_TAG' },
        { what: 'an input interpolated into the script', yml: one(releaseText, 'version="${release_tag#v}"', 'version="${{ inputs.tag }}"'), want: 'interpolates an input' },
        { what: 'the confirm job runs on a tag dispatch', yml: one(releaseText, " && inputs.version != '' && inputs.tag == '' }}", ' }}'), want: 'the confirm job "confirm" runs under' },
        { what: "RELEASING.md drops the unpublished-cut line", yml: releaseText, doc: one(releasingText, UNPUBLISHED_CUT_LINE, "a failure after the tag is somebody else's"), want: 'RELEASING.md does not carry' },
        { what: 'RELEASING.md drops the dispatch command', yml: releaseText, doc: one(releasingText, `${DISPATCH}vX.Y.Z`, 'gh workflow run release.yml'), want: 'does not give the dispatch' },
        { what: 'RELEASING.md drops a refusal', yml: releaseText, doc: releasingText.includes('RELEASE_REF_NOT_TAG') ? releasingText.split('RELEASE_REF_NOT_TAG').join('RELEASE_TAG_UNKNOWN') : null, want: 'does not name the refusal RELEASE_REF_NOT_TAG' },
        { what: 'the resolve step renamed', yml: one(releaseText, '      - name: Resolve the tag to publish\n', '      - name: Pick a tag\n'), want: '', quiet: true },
      ];
      const probes: string[] = [];
      const cases: string[] = [];
      for (const plant of plants) {
        const doc = plant.doc === undefined ? releasingText : plant.doc;
        if (plant.yml === null || doc === null) {
          probes.push(`"${plant.what}": the edit found nothing to change, so this plant was never made`);
          continue;
        }
        const raised = raisedBy(republishFaults(plant.yml, doc), { was: standing });
        if (plant.quiet === true) {
          if (raised.length > 0) probes.push(`"${plant.what}" changes nothing this gate is about and ${raised.length} fault(s) fired: ${raised[0].slice(0, 160)}`);
          cases.push(`${plant.what} -> quiet`);
          continue;
        }
        if (!raised.some((fault) => fault.includes(plant.want))) {
          probes.push(`"${plant.what}" was planted and this gate did not fire the fault naming "${plant.want}" (raised: ${raised.join(' | ').slice(0, 200) || 'none'})`);
          continue;
        }
        cases.push(`${plant.what} -> named`);
      }
      const held = standing.length === 0 && probes.length === 0;
      say(
        'CUR131_A_CUT_TAG_IS_REPUBLISHED_BY_DISPATCH_THROUGH_THE_SAME_GATE_AND_PUBLISH_AND_EACH_REFUSAL_IS_NAMED',
        held,
        probeDetail(
          held,
          [...standing, ...probes],
          'release.yml takes an optional `tag` beside an optional `version`, runs plan on a push or any dispatch but a confirmation alone, ' +
            `with the resolve step naming ${REFUSALS.join(', ')} in that order with both ` +
            `\`npm view\` reads under ${packageName} and the inputs through env; gate and publish run under the resolved condition and every ` +
            'reader of the tag reads the resolved one, the confirm job runs on a `version` alone, no script interpolates an input, and ' +
            `RELEASING.md carries the line, the dispatch and every refusal — over ${plants.length} plant(s): ${cases.join('; ')}`,
        ),
        'issue #1504: a cut whose publish failed after the tag could not be recovered by a re-run, because release-please, which cut the tags then, no longer ' +
          'reported a release for a tag it had cut; the tag is published by a dispatch through the same resolve step, the same gate and the ' +
          'same publish in this file, so the trusted publisher and provenance hold and nothing reaches the publish past the gate',
      );
    }

    // --- CUR132: one concurrency group for the runs that may publish (issue #1510)
    //
    // 🚨 The group was keyed on the event name, so a push cut ran in one group
    // and every dispatch in another: a `tag` republish and a push cut never
    // queued behind each other — two runs could reach `publish` together —
    // while a `version` confirmation, which publishes nothing, queued behind a
    // republish. The opposite of what each needs, and nothing read the group.
    // This evaluates the group expression as GitHub would, over a push, a `tag`
    // dispatch from the default branch and from another ref, and a `version`
    // dispatch, rather than matching its text: a rewrite that still reads the
    // same passes, and one the evaluator cannot read is refused by name.
    if (BUN_YAML === null) {
      reportYamlHole('CUR132_A_TAG_REPUBLISH_AND_A_PUSH_CUT_SHARE_ONE_CONCURRENCY_GROUP_AND_A_CONFIRMATION_DOES_NOT');
    } else {
      type ExprValue = string | boolean | null;
      interface RunContext {
        label: string;
        values: Record<string, ExprValue>;
      }
      /** The paths the group may read; any other name is refused rather than read as null. */
      const KNOWN_PATHS = ['github.ref', 'github.event_name', 'inputs.tag', 'inputs.version'] as const;
      const runContext = (label: string, event: string, ref: string, tag: string | null, version: string | null): RunContext => ({
        label,
        values: { 'github.ref': ref, 'github.event_name': event, 'inputs.tag': tag, 'inputs.version': version },
      });
      // A push carries no inputs, so GitHub reads them as null there; a dispatch reads an omitted string input as ''.
      const PUSH = runContext('a push cut', 'push', 'refs/heads/main', null, null);
      const PUBLISHERS: readonly RunContext[] = [
        PUSH,
        runContext('a `tag` dispatch', 'workflow_dispatch', 'refs/heads/main', 'v1.2.3', ''),
        runContext('a `tag` dispatch from another ref', 'workflow_dispatch', 'refs/heads/other', 'v1.2.3', ''),
      ];
      const CONFIRMATION = runContext('a `version` dispatch', 'workflow_dispatch', 'refs/heads/main', '', '1.2.3');
      const truthy = (value: ExprValue): boolean => value !== null && value !== false && value !== '';
      /** GitHub's coercion when two operands differ in type: both to numbers. */
      const toNumber = (value: ExprValue): number =>
        value === null ? 0 : typeof value === 'boolean' ? (value ? 1 : 0) : value.trim() === '' ? 0 : Number(value);
      /** `==` as GitHub evaluates it: strings compare ignoring case, other mixed types compare as numbers. */
      const equal = (a: ExprValue, b: ExprValue): boolean => {
        if (typeof a === 'string' && typeof b === 'string') return a.toLowerCase() === b.toLowerCase();
        if (typeof a === typeof b) return a === b;
        return toNumber(a) === toNumber(b);
      };
      /** One `${{ }}` body, evaluated for one run: string literals, the four paths, `==`, `&&`, `||` and parentheses — nothing else. */
      const evaluate = (body: string, run: RunContext): ExprValue => {
        const tokens: string[] = [];
        const lexer = /\s*(?:('(?:[^']|'')*')|(==|&&|\|\||\(|\))|([A-Za-z_][A-Za-z0-9_.-]*)|(\S))/gy;
        // Every alternative consumes a character, and `(\S)` takes any the others do not, so only trailing space ends the scan early.
        for (let m = lexer.exec(body); m !== null; m = lexer.exec(body)) {
          const [, literal, operator, path, other] = m;
          if (other !== undefined) throw new Error(`\`${other}\`, a token this evaluator does not read`);
          if (path !== undefined && !(KNOWN_PATHS as readonly string[]).includes(path)) {
            throw new Error(`\`${path}\`, a name this evaluator does not read (it reads ${KNOWN_PATHS.join(', ')})`);
          }
          tokens.push(literal ?? operator ?? path);
        }
        let at = 0;
        const fail = (what: string): never => {
          throw new Error(`${what} at token ${at + 1} of \`${body.trim()}\``);
        };
        const primary = (): ExprValue => {
          const token = tokens[at++];
          if (token === undefined) return fail('an operand missing');
          if (token === '(') {
            const value = or();
            if (tokens[at++] !== ')') fail('an unclosed parenthesis');
            return value;
          }
          if (token.startsWith("'")) return token.slice(1, -1).replace(/''/g, "'");
          if ((KNOWN_PATHS as readonly string[]).includes(token)) return run.values[token] ?? null;
          return fail(`\`${token}\` where an operand belongs`);
        };
        const comparison = (): ExprValue => {
          let left = primary();
          while (tokens[at] === '==') {
            at++;
            left = equal(left, primary());
          }
          return left;
        };
        const and = (): ExprValue => {
          let left = comparison();
          while (tokens[at] === '&&') {
            at++;
            const right = comparison();
            left = truthy(left) ? right : left;
          }
          return left;
        };
        const or = (): ExprValue => {
          let left = and();
          while (tokens[at] === '||') {
            at++;
            const right = and();
            left = truthy(left) ? left : right;
          }
          return left;
        };
        const value = or();
        if (at !== tokens.length) fail(`\`${tokens[at]}\` left over`);
        return value;
      };
      /** The group string for one run: literal text, and each `${{ }}` piece evaluated and joined. */
      const groupFor = (template: string, run: RunContext): string =>
        template.replace(/\$\{\{([\s\S]*?)\}\}/g, (_, body: string) => {
          const value = evaluate(body, run);
          return value === null ? '' : String(value);
        });
      const concurrencyFaults = (yml: string): string[] => {
        let wf: { concurrency?: unknown };
        try {
          wf = readYaml(yml) as { concurrency?: unknown };
        } catch (error) {
          return [`release.yml does not parse as YAML: ${error instanceof Error ? error.message : String(error)}`];
        }
        const block = wf.concurrency;
        if (block === null || typeof block !== 'object') return [`release.yml: the workflow's \`concurrency\` is ${JSON.stringify(block ?? null)}, not a block with a group and cancel-in-progress`];
        const { group, 'cancel-in-progress': cancel } = block as { group?: unknown; 'cancel-in-progress'?: unknown };
        const faults: string[] = [];
        if (cancel !== false) faults.push(`release.yml: concurrency.cancel-in-progress is ${JSON.stringify(cancel ?? null)}, where false lets a run queued behind a publish wait instead of cancelling it`);
        if (typeof group !== 'string') return [...faults, `release.yml: concurrency.group is ${JSON.stringify(group ?? null)}, not a string`];
        let publishers: string[];
        let confirmation: string;
        try {
          publishers = PUBLISHERS.map((run) => groupFor(group, run));
          confirmation = groupFor(group, CONFIRMATION);
        } catch (error) {
          return [...faults, `release.yml: concurrency.group is refused by the evaluator: it holds ${error instanceof Error ? error.message : String(error)}`];
        }
        PUBLISHERS.forEach((run, k) => {
          if (publishers[k] !== publishers[0]) faults.push(`release.yml: ${run.label} runs in group "${publishers[k]}" and ${PUSH.label} in "${publishers[0]}", so the two can reach publish together`);
        });
        if (confirmation === publishers[0]) faults.push(`release.yml: ${CONFIRMATION.label} runs in "${confirmation}", the publishers' own group, so a confirmation queues behind a release`);
        return faults;
      };

      const standing = concurrencyFaults(releaseText);
      const groupLine = /^ {2}group: .*$/m.exec(releaseText)?.[0] ?? null;
      const one = (text: string, from: string | null, to: string): string | null => (from !== null && text.split(from).length === 2 ? text.replace(from, to) : null);
      const plants: Array<{ what: string; yml: string | null; want: string; quiet?: boolean }> = [
        { what: 'the group keyed on the event name again', yml: one(releaseText, groupLine, '  group: release-${{ github.ref }}-${{ github.event_name }}'), want: 'a `tag` dispatch runs in group' },
        { what: 'the group with no event term', yml: one(releaseText, groupLine, '  group: release-${{ github.ref }}'), want: 'the publishers\' own group' },
        { what: 'the ref back in the group', yml: one(releaseText, groupLine, `${groupLine ?? ''}-\${{ github.ref }}`), want: 'a `tag` dispatch from another ref runs in group' },
        { what: 'cancel-in-progress true', yml: one(releaseText, '  cancel-in-progress: false\n', '  cancel-in-progress: true\n'), want: 'cancel-in-progress is true' },
        {
          what: 'a function the evaluator does not read',
          yml: one(releaseText, groupLine, (groupLine ?? '').replace("github.event_name == 'workflow_dispatch'", "startsWith(github.event_name, 'workflow')")),
          want: '`startsWith`, a name this evaluator does not read',
        },
        { what: 'an operator the evaluator does not read', yml: one(releaseText, groupLine, (groupLine ?? '').replace("inputs.tag == ''", "inputs.tag != ''")), want: 'refused by the evaluator' },
        { what: 'the parentheses dropped', yml: one(releaseText, groupLine, (groupLine ?? '').replace('(', '').replace(')', '')), want: '', quiet: true },
      ];
      const probes: string[] = [];
      const cases: string[] = [];
      for (const plant of plants) {
        if (plant.yml === null || plant.yml === releaseText) {
          probes.push(`"${plant.what}": the edit found nothing to change, so this plant was never made`);
          continue;
        }
        const raised = raisedBy(concurrencyFaults(plant.yml), { was: standing });
        if (plant.quiet === true) {
          if (raised.length > 0) probes.push(`"${plant.what}" reads the same and ${raised.length} fault(s) fired: ${raised[0].slice(0, 160)}`);
          cases.push(`${plant.what} -> quiet`);
          continue;
        }
        if (!raised.some((fault) => fault.includes(plant.want))) {
          probes.push(`"${plant.what}" was planted and this gate did not fire the fault naming "${plant.want}" (raised: ${raised.join(' | ').slice(0, 200) || 'none'})`);
          continue;
        }
        cases.push(`${plant.what} -> named`);
      }
      const evaluated = ((): string => {
        try {
          const group = (readYaml(releaseText) as { concurrency?: { group?: string } }).concurrency?.group ?? '';
          return [...PUBLISHERS, CONFIRMATION].map((run) => `${run.label} = "${groupFor(group, run)}"`).join(', ');
        } catch {
          return 'not evaluated';
        }
      })();
      const held = standing.length === 0 && probes.length === 0;
      say(
        'CUR132_A_TAG_REPUBLISH_AND_A_PUSH_CUT_SHARE_ONE_CONCURRENCY_GROUP_AND_A_CONFIRMATION_DOES_NOT',
        held,
        probeDetail(
          held,
          [...standing, ...probes],
          `release.yml's concurrency group, evaluated: ${evaluated}; cancel-in-progress is false — over ${plants.length} plant(s): ${cases.join('; ')}`,
        ),
        'issue #1510: keyed on the event name, a republish and a push cut never queued behind each other while a confirmation queued ' +
          'behind a republish; every run that may publish shares one group and a confirmation keeps its own',
      );
    }

    // --- CUR133: dispatched provenance names the checked-out commit (#1542)
    // Execute the workflow's own guard and publish bodies with git, npm and
    // bun replaced by closed mocks. No registry, token or Git operation runs.
    {
      const id = 'CUR133_DISPATCH_PROVENANCE_REFUSES_A_DIFFERENT_SHA_BEFORE_EVERY_PUBLISH_AND_LEAVES_PUSH_UNCHANGED';
      if (BUN_YAML === null) {
        reportYamlHole(id);
      } else {
        interface ProvenanceStep {
          name?: string;
          uses?: string;
          run?: string;
          if?: string;
          'continue-on-error'?: boolean | string;
          id?: string;
          with?: Record<string, string>;
        }
        interface ProvenanceWorkflow {
          jobs?: Record<string, { steps?: ProvenanceStep[]; with?: Record<string, string>; outputs?: Record<string, string> }>;
        }
        const rule = 'PROVENANCE_SHA_MISMATCH';
        const mock = mkdtempSync(join(harnessTemp(), 'rigc-provenance-'));
        const bin = join(mock, 'bin');
        mkdirSync(bin);
        const trace = join(mock, 'calls.txt');
        const checkedOut = '1'.repeat(40);
        const different = '2'.repeat(40);
        const bodies: Record<string, string> = {
          git:
            'printf "git %s\\n" "$*" >> "$MOCK_TRACE"\n' +
            'case "$*" in\n' +
            '  "rev-parse HEAD") printf "%s\\n" "$MOCK_HEAD";;\n' +
            '  "rev-parse --verify --quiet refs/tags/"*"^{commit}") [ "$MOCK_LOCAL_TAG_EXIT" = 0 ] || exit "$MOCK_LOCAL_TAG_EXIT"; printf "%s\\n" "$MOCK_LOCAL_TAG_SHA";;\n' +
            '  "rev-parse --verify --quiet refs/remotes/origin/main") [ "$MOCK_MAIN_EXIT" = 0 ] || exit "$MOCK_MAIN_EXIT"; printf "%s\\n" "$MOCK_MAIN_SHA";;\n' +
            '  "merge-base --is-ancestor "*" refs/remotes/origin/main") exit "$MOCK_ANCESTOR_EXIT";;\n' +
            '  "show "*":package.json") [ "$MOCK_SHOW_EXIT" = 0 ] || exit "$MOCK_SHOW_EXIT"; printf "%s\\n" "$MOCK_PKG_JSON";;\n' +
            '  *) exit 91;;\n' +
            'esac\n',
          gh: 'printf "gh %s\\n" "$*" >> "$MOCK_TRACE"\nif [ "$1" = api ]; then\n  case "$*" in "api repos/$REPO/commits/refs%2Ftags%2F$CUT_TAG --jq .sha") printf "%s\\n" "$MOCK_COMMIT";; "api repos/$REPO/commits/tags%2F$CUT_TAG --jq .sha") if [ "$MOCK_KIND" = tag ]; then printf "HTTP 422: No commit found for SHA: tags/%s\\n" "$CUT_TAG" >&2; exit 1; fi; printf "%s\\n" "$MOCK_COMMIT";; "api repos/$REPO/git/ref/tags/$CUT_TAG --jq .sha") if [ "$MOCK_KIND" = tag ]; then printf "%s\\n" "$MOCK_OBJECT"; else printf "%s\\n" "$MOCK_COMMIT"; fi;; *) exit 94;; esac\n  exit "$MOCK_API_EXIT"\nfi\nexit 95\n',
          npm: `printf "npm %s\\n" "$*" >> "$MOCK_TRACE"\nif [ "$1" = publish ]; then exit 0; fi\nif [ "$1" = pack ]; then printf "mock-canonical.tgz\\n"; exit 0; fi\n[ "$1" = view ] && [ "$3" = version ] || exit 92\ncase "$2" in ${packageName}@*) [ -n "$MOCK_SERVED" ] || exit 1; printf "%s\\n" "$MOCK_SERVED";; ${packageName}) printf "%s\\n" "$MOCK_LATEST";; *) exit 96;; esac\n`,
          bun: 'printf "bun %s\\n" "$*" >> "$MOCK_TRACE"\n[ "$1" = scripts/alias_tarball.ts ] && [ "$2" = pack ] || exit 93\nprintf "mock-alias.tgz\\n"\n',
        };
        for (const [name, body] of Object.entries(bodies)) {
          const file = join(bin, name);
          writeFileSync(file, `#!/bin/bash\nset -euo pipefail\n${body}`);
          chmodSync(file, 0o755);
        }
        // Distractor working-tree package.json: target.run must read $tag_sha:package.json via git show.
        writeFileSync(join(mock, 'package.json'), '{"name":"wrong-working-tree-package","version":"0.0.0-working-tree"}\n');
        // grep and the JS runtime execute only the extracted dispatch spelling/semver
        // logic. All service commands are stubs and the child inherits no credentials.
        symlinkSync('/usr/bin/grep', join(bin, 'grep'));
        symlinkSync(process.execPath, join(bin, 'node'));
        const inspectPlan = (wf: ProvenanceWorkflow, steps: ProvenanceStep[]): { faults: string[]; rows: string[] } => {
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
        };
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
          const planMeasured = inspectPlan(wf, steps);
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

    // --- CUR124–CUR125: the squash text the pinned parser reads (issue #1354) ----
    //
    // The squash of #1352 (1c04a03) shipped nothing: line 20 of its body opened
    // with a code span holding a call, the commit parser release-please ran threw
    // `unexpected token '(' at 20:23`, and the release run logged it at debug
    // level, counted zero commits and concluded success. `scripts/commit_parse.ts`
    // reads the squash text with that parser before the merge, and
    // `squash-text.yml` runs it on every pull request event that can change the
    // text. CUR124 holds the judgement on fixtures, through the same
    // `judgeSquash` the pull request job calls; CUR125 holds the job and the pin.
    {
      // The first 21 lines of 1c04a03 as they stood on the branch — the one
      // commit of #1352, its subject without the ` (#1352)` the squash appends.
      const incident = [
        'feat(validate): A51 holds the bones a rig declares to share an axis to the line through two named bones\' setup-pose origins — invariants.axes, refused by name at read, validity under the default profile, equal on both suppliers (AX01–AX06), and declared on gallery/look, nod and portrait at 0.0000° off with no emitted byte moved (#1351)',
        '',
        'An agent keys `scaleY` on an eye bone to blink. On a face painted tilted,',
        'bones written at rotation 0 squash along the page\'s vertical rather than',
        'across the eye line — the parser accepts it, the gate was green, the',
        'picture is wrong. Measured on HQ\'s trailer rig: the eye line 23.7° off the',
        'page, five face bones at 0; the first production consumer reports the same',
        'root behind four defects (eye scaleY, brow translateY, mouth scaleY, iris',
        'translateX). The build-side fix for generated rigs is rig-c/parts#239; this',
        'is the rule that holds any rig, hand-authored included.',
        '',
        'What is built: `invariants.axes: [{ name, through: [a, b], bones, tolerance }]`',
        'and `A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS`. The axis is the line through',
        'the two `through` bones\' setup-pose world origins; every bone in `bones`',
        'must have its world x axis within `tolerance` degrees of it, as a line (the',
        'gap folded mod 180° into 0–90°, so a bone turned 180° or mirrored lies on',
        'it). The pose is A50\'s, measured rather than chosen: constraints applied,',
        'no physics, no skin set — spine-core `setupPose()` +',
        '`updateWorldTransform(Physics.none)` read off `appliedPose`, the model side',
        '`poseSetup(underNoSkin(doc))` + `activeBones`. A bone\'s angle is',
        '`atan2(c, a)`, what `getWorldRotationX` reports. Held whether or not an',
      ];
      // What the release log of run 38147112861 printed for it, verbatim.
      const RELEASE_LOG = "unexpected token '(' at 20:23, valid tokens [)]";
      const badLine = incident.findIndex((line) => line.startsWith('`poseSetup('));
      // The positive control: the same words, the code span moved off the start of the line.
      const reflowed = incident.map((line, i) =>
        i === badLine - 1 ? `${line} ${incident[badLine].slice(0, incident[badLine].indexOf(' + '))}` : i === badLine ? incident[badLine].slice(incident[badLine].indexOf(' + ') + 1) : line,
      );
      const message = (lines: readonly string[]): string => `${lines.join('\n')}\n`;
      const notConventional = 'A sixth gallery example: nod';
      const conventional = 'feat(gallery): nod, a sixth example';
      const clean = 'test(selftest): a second commit on the branch\n\nNothing in this body opens a line the grammar reads as a footer.\n';
      const override = (text: string): string => `What the squash says is replaced.\n\nBEGIN_COMMIT_OVERRIDE\n${text}\nEND_COMMIT_OVERRIDE\n`;
      const probes: string[] = [];
      const rows: string[] = [];
      const expect = (
        what: string,
        input: { title: string; commits: string[]; body?: string },
        want: { exit: 0 | 1; line?: number; column?: number; error?: string },
      ): void => {
        const verdict = judgeSquash({ title: input.title, number: '1352', commits: input.commits, body: input.body ?? '' });
        const first = verdict.faults[0];
        const at = first === undefined ? 'parses' : `line ${first.line ?? '?'}:${first.partColumn ?? '?'}`;
        rows.push(`${what} -> ${verdict.exit === 0 ? 'parses' : at}`);
        if (verdict.exit !== want.exit) {
          probes.push(`${what}: wanted ${want.exit === 0 ? 'a parse' : 'a refusal'} and got ${verdict.exit === 0 ? 'a parse' : `a refusal at ${at} (${first?.error ?? 'no fault'})`}`);
          return;
        }
        if (want.line !== undefined && (first === undefined || first.line !== want.line)) probes.push(`${what}: refused at ${at}, where line ${want.line} is the line at fault`);
        if (want.column !== undefined && (first === undefined || first.partColumn !== want.column)) probes.push(`${what}: refused at ${at}, where column ${want.column} is the release log's`);
        if (want.error !== undefined && (first === undefined || first.error !== want.error)) probes.push(`${what}: the parser said ${JSON.stringify(first?.error ?? null)} where the release log printed ${JSON.stringify(want.error)}`);
        if (verdict.exit === 1 && !verdict.lines.some((line) => first !== undefined && first.lineText !== null && line === `  | ${first.lineText}`)) {
          probes.push(`${what}: the refusal does not print the offending line`);
        }
      };
      // The incident: one commit, so the squash is its subject and body, and the line and column are the release log's.
      expect('the body of 1c04a03', { title: notConventional, commits: [message(incident)] }, { exit: 1, line: badLine + 1, column: 23, error: RELEASE_LOG });
      expect('the same body with the code span moved off the start of its line', { title: notConventional, commits: [message(reflowed)] }, { exit: 0 });
      // The title is read only where the squash writes it: one commit's subject is its own, several take the pull request title.
      expect('one commit, the title not conventional', { title: notConventional, commits: [message(reflowed)] }, { exit: 0 });
      expect('two commits, the title not conventional', { title: notConventional, commits: [message(reflowed), clean] }, { exit: 1, line: 1 });
      expect('two commits, the title conventional', { title: conventional, commits: [message(reflowed), clean] }, { exit: 0 });
      // In a squash of several, the incident line sits below the title, a blank line and its `* `.
      const several = squashText({ title: conventional, number: '1352', commits: [clean, message(incident)] }).split('\n');
      expect('two commits, the second carrying the incident line', { title: conventional, commits: [clean, message(incident)] }, { exit: 1, line: several.indexOf(incident[badLine]) + 1, column: 23 });
      // The pull request body is read for the override the check reads instead, and for nothing else.
      expect('the incident line in the pull request body alone', { title: conventional, commits: [message(reflowed), clean], body: incident[badLine] }, { exit: 0 });
      expect('the incident body as a commit override', { title: conventional, commits: [message(reflowed), clean], body: override(message(incident)) }, { exit: 1, line: badLine + 1, column: 23 });
      expect('a clean override over the incident commit', { title: conventional, commits: [message(incident)], body: override(clean) }, { exit: 0 });
      // The parser itself, outside the assembly: what the splitting hands it.
      const direct = parseFaults(message(incident));
      if (direct.length !== 1 || direct[0].error !== RELEASE_LOG) probes.push(`parseFaults on the raw 1c04a03 lines answered ${JSON.stringify(direct.map((fault) => fault.error))}, where the release log printed one fault, ${RELEASE_LOG}`);
      rows.push(`the raw 1c04a03 lines -> ${direct.length} fault(s)`);
      const held = probes.length === 0;
      say(
        'CUR124_A_SQUASH_RELEASE_PLEASE_CANNOT_PARSE_IS_REFUSED_BY_ITS_OWN_PARSER_AT_THE_LINE_AND_COLUMN_ITS_RELEASE_LOG_PRINTS',
        held,
        probeDetail(
          held,
          probes,
          `the squash text is judged by @conventional-commits/parser, part by part, and the body of 1c04a03 is refused with the ` +
            `release log's own words (${RELEASE_LOG}) — over ${rows.length} case(s): ${rows.join('; ')}`,
        ),
        'issue #1354: the squash of #1352 shipped nothing and its release run concluded success, because release-please, which opened releases then, skipped a commit its parser threw on',
      );
    }

    if (BUN_YAML === null) {
      reportYamlHole('CUR125_EVERY_PULL_REQUEST_EVENT_THAT_CAN_CHANGE_THE_SQUASH_TEXT_RUNS_THE_PINNED_PARSER_OVER_IT_THROUGH_THE_ENVIRONMENT');
    } else {
      const FILE = 'squash-text.yml';
      const PARSER = '@conventional-commits/parser';
      const STEP_RUN = 'bun scripts/commit_parse.ts pr';
      const ENV_WANT: Record<string, string> = {
        PR_TITLE: 'github.event.pull_request.title',
        PR_BODY: 'github.event.pull_request.body',
        PR_NUMBER: 'github.event.pull_request.number',
        BASE_SHA: 'github.event.pull_request.base.sha',
        HEAD_SHA: 'github.event.pull_request.head.sha',
      };
      const STRANGER = /\$\{\{\s*github\.(event\.pull_request\.(title|body|head\.ref|head\.label)|head_ref)\b/;
      const installedVersion = ((): string | null => {
        try {
          return (JSON.parse(readFileSync(join(root, 'node_modules', '@conventional-commits', 'parser', 'package.json'), 'utf8')) as { version?: string }).version ?? null;
        } catch {
          return null;
        }
      })();
      const squashFaults = (edited: Record<string, string>): string[] => {
        const faults: string[] = [];
        const { 'package.json': manifestText, ...workflows } = edited;
        const all = parseAll(workflows, faults);
        if (all === null) return faults;
        // No workflow hands a stranger's text to a shell by interpolation.
        for (const [file, flow] of Object.entries(all)) {
          for (const [name, job] of Object.entries(flow.jobs ?? {})) {
            for (const step of job.steps ?? []) {
              if (STRANGER.test(step.run ?? '')) faults.push(`${file} job "${name}" interpolates pull request text into \`run:\`, which executes it; pass it through \`env:\``);
            }
          }
        }
        const flow = all[FILE];
        if (flow === undefined) return [...faults, `there is no .github/workflows/${FILE}`];
        const pr = (flow.on ?? {}).pull_request as { types?: string[] } | null | undefined;
        const types = pr?.types ?? [];
        for (const type of ['opened', 'edited', 'synchronize', 'reopened']) {
          if (!types.includes(type)) faults.push(`${FILE}: \`pull_request\` does not list "${type}", so ${type === 'edited' ? 'fixing a title or body is not checked again' : `a ${type} pull request is not checked`}`);
        }
        const steps = Object.values(flow.jobs ?? {}).flatMap((job) => job.steps ?? []);
        const checking = steps.filter((step) => runLines(step).includes(STEP_RUN));
        if (checking.length !== 1) faults.push(`${FILE}: ${checking.length} step(s) run \`${STEP_RUN}\`, where one does`);
        else {
          for (const [variable, field] of Object.entries(ENV_WANT)) {
            const value = checking[0].env?.[variable] ?? '';
            if (!new RegExp(`^\\$\\{\\{\\s*${literalPattern(field)}\\s*\\}\\}$`).test(value)) faults.push(`${FILE}: the checking step's env ${variable} is ${JSON.stringify(value)}, where it reads \${{ ${field} }}`);
          }
        }
        const checkout = steps.find((step) => /actions\/checkout/.test(step.uses ?? ''));
        if (String(checkout?.with?.['fetch-depth'] ?? '') !== '0') faults.push(`${FILE}: the checkout is not \`fetch-depth: 0\`, so the commits between the merge base and the head are not there to read`);
        if (!steps.some((step) => runLines(step).includes('bun install --frozen-lockfile'))) faults.push(`${FILE}: nothing runs \`bun install --frozen-lockfile\`, so the parser the lockfile pins is not the one that runs`);
        // The parser is pinned to one version, and that version is the one installed.
        const declared = (JSON.parse(manifestText ?? '{}') as { devDependencies?: Record<string, string> }).devDependencies?.[PARSER] ?? null;
        if (declared === null || !/^\d+\.\d+\.\d+$/.test(declared)) faults.push(`package.json: devDependencies["${PARSER}"] is ${JSON.stringify(declared)}, where an exact version pins the parser the check runs`);
        else if (installedVersion !== declared) faults.push(`package.json pins ${PARSER} ${declared} and node_modules carries ${JSON.stringify(installedVersion)}`);
        return faults;
      };
      const manifestText = readFileSync(join(root, 'package.json'), 'utf8');
      const base = { ...texts, 'package.json': manifestText };
      const standing = squashFaults(base);
      const fileText = texts[FILE] ?? '';
      // Each plant names the fault it has to raise, so a plant that trips some other row is not counted as caught.
      const plants: Array<{ what: string; edit: Record<string, string | null>; at?: string; quiet?: boolean }> = [
        {
          what: 'the body interpolated into run:',
          edit: { [FILE]: once(fileText, `        run: ${STEP_RUN}\n`, `        run: |\n          echo "\${{ github.event.pull_request.body }}"\n          ${STEP_RUN}\n`) },
          at: `${FILE} job "`,
        },
        { what: 'edited dropped from the triggers', edit: { [FILE]: once(fileText, 'types: [opened, edited, synchronize, reopened]', 'types: [opened, synchronize, reopened]') }, at: `${FILE}: \`pull_request\` does not list "edited"` },
        { what: 'the title read from the branch name', edit: { [FILE]: once(fileText, 'PR_TITLE: ${{ github.event.pull_request.title }}', 'PR_TITLE: ${{ github.event.pull_request.head.ref }}') }, at: `${FILE}: the checking step's env PR_TITLE` },
        { what: 'the step stops running the check', edit: { [FILE]: once(fileText, `run: ${STEP_RUN}`, 'run: echo skipped') }, at: `${FILE}: 0 step(s) run` },
        { what: 'a shallow checkout', edit: { [FILE]: once(fileText, '          fetch-depth: 0\n', '          fetch-depth: 1\n') }, at: `${FILE}: the checkout is not` },
        { what: 'the parser as a range', edit: { 'package.json': once(manifestText, `"${PARSER}": "${installedVersion ?? ''}"`, `"${PARSER}": "^${installedVersion ?? ''}"`) }, at: 'package.json: devDependencies' },
        { what: 'the step renamed', edit: { [FILE]: once(fileText, '- name: The conventional-commits parser reads the text the squash will write', '- name: the squash text parses') }, quiet: true },
      ];
      const probes: string[] = [];
      const cases: string[] = [];
      for (const plant of plants) {
        if (Object.values(plant.edit).some((text) => text === null)) {
          probes.push(`"${plant.what}": the edit found nothing to change, so this plant was never made`);
          continue;
        }
        const raised = raisedBy(squashFaults({ ...base, ...(plant.edit as Record<string, string>) }), { at: plant.at, was: standing });
        if (plant.quiet === true) {
          if (raised.length > 0) probes.push(`"${plant.what}" changes nothing this gate is about and ${raised.length} fault(s) fired: ${raised[0].slice(0, 160)}`);
          cases.push(`${plant.what} -> quiet`);
          continue;
        }
        if (raised.length === 0) probes.push(`"${plant.what}" was planted and this gate did not fire`);
        cases.push(`${plant.what} -> ${raised.length}`);
      }
      const held = standing.length === 0 && probes.length === 0;
      say(
        'CUR125_EVERY_PULL_REQUEST_EVENT_THAT_CAN_CHANGE_THE_SQUASH_TEXT_RUNS_THE_PINNED_PARSER_OVER_IT_THROUGH_THE_ENVIRONMENT',
        held,
        probeDetail(
          held,
          [...standing, ...probes],
          `${FILE} runs \`${STEP_RUN}\` on opened, edited, synchronize and reopened, reads the pull request through \`env:\` with full history, ` +
            `no workflow among ${Object.keys(texts).length} interpolates pull request text into \`run:\`, and ${PARSER} is pinned at ${installedVersion} and installed at it — ` +
            `over ${cases.length} plant(s): ${cases.join('; ')}`,
        ),
        'issue #1354: a check that a title edit does not re-run, or that executes the title it reads, is not the check the card asked for',
      );
    }

    // --- CUR126: `ships` reads the subject the squash writes (issue #1359) ----
    //
    // `ships` read the pull request TITLE as the squash subject, and under
    // `COMMIT_OR_PR_TITLE` that is only true for a branch of several commits:
    // #1356's one commit was retyped `ci:` → `fix(release):` and `ships` stayed
    // red until the title was edited, and a `docs:` commit under a `fix:` title
    // would have passed it and landed hidden from the release. It now reads
    // `bun scripts/commit_parse.ts subject`, which is `squashSubject` over the
    // same `squashText` CUR124 holds. This holds the reader on fixtures — with a
    // title-reader beside it that must disagree, so the rows can tell the two
    // apart — and holds the job: one `ships` in the tree, in the workflow that
    // re-runs on `edited`, installing what the reader imports, handing it the
    // pull request through `env:`, and judging what it printed.
    if (BUN_YAML === null) {
      reportYamlHole('CUR126_SHIPS_JUDGES_THE_SUBJECT_THE_SQUASH_WRITES_READ_FROM_THE_ONE_ASSEMBLY_AND_RERUNS_ON_A_TITLE_EDIT');
    } else {
      const FILE = 'squash-text.yml';
      const rowsFor = (reader: (input: { title: string; number: string; commits: string[] }) => string): { rows: string[]; wrong: string[] } => {
        const cases: Array<{ what: string; title: string; commits: string[]; want: string }> = [
          { what: 'one docs commit under a fix title', title: 'fix: the title', commits: ['docs: the one commit\n\nA body the subject does not carry.\n'], want: 'docs: the one commit' },
          { what: 'one fix commit under a ci title', title: 'ci: the title', commits: ['fix(release): the one commit\n'], want: 'fix(release): the one commit' },
          { what: 'two fix commits under a docs title', title: 'docs: the title', commits: ['fix: the first\n', 'fix: the second\n'], want: 'docs: the title' },
        ];
        const rows: string[] = [];
        const wrong: string[] = [];
        for (const c of cases) {
          const got = reader({ title: c.title, number: '1359', commits: c.commits });
          rows.push(`${c.what} -> ${JSON.stringify(got)}`);
          if (got !== c.want) wrong.push(`${c.what}: the reader answered ${JSON.stringify(got)} where the squash writes ${JSON.stringify(c.want)}`);
        }
        return { rows, wrong };
      };
      const reader = rowsFor(squashSubject);
      const titleReader = rowsFor((input) => input.title);
      const shipsFaults = (edited: Record<string, string>): string[] => {
        const faults: string[] = [];
        const all = parseAll(edited, faults);
        if (all === null) return faults;
        const homes = Object.entries(all)
          .filter(([, flow]) => (flow.jobs ?? {}).ships !== undefined)
          .map(([file]) => file);
        if (homes.length > 0) {
          faults.push(`a job named \`ships\` is still defined in ${homes.join(', ')}, where release-please and its visibility gate are retired`);
        }
        for (const [file, text] of Object.entries(edited)) {
          if (text.includes('release-please-config.json') || text.includes('.release-please-manifest.json')) {
            faults.push(`${file}: references retired release-please config or manifest`);
          }
        }
        const flow = all[FILE];
        for (const requiredJob of ['parses', 'removals']) {
          if ((flow?.jobs ?? {})[requiredJob] === undefined) {
            faults.push(`${FILE}: missing required job \`${requiredJob}\``);
          }
        }
        return faults;
      };
      const standing = shipsFaults(texts);
      const fileText = texts[FILE] ?? '';
      const ciText = texts['ci.yml'] ?? '';
      const plants: Array<{ what: string; edit: Record<string, string | null>; at?: string; quiet?: boolean }> = [
        { what: 'a ships job re-added to squash-text.yml', edit: { [FILE]: `${fileText.trimEnd()}\n\n  ships:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo planted\n` }, at: 'a job named `ships`' },
        { what: 'a ships job re-added to ci.yml', edit: { 'ci.yml': `${ciText.trimEnd()}\n\n  ships:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo planted\n` }, at: 'a job named `ships`' },
        {
          what: 'release-please-config.json referenced in squash-text.yml',
          edit: { [FILE]: once(fileText, 'bun scripts/commit_parse.ts pr', 'bun scripts/commit_parse.ts pr # release-please-config.json') },
          at: `${FILE}: references retired release-please config`,
        },
        {
          what: 'removals job dropped from squash-text.yml',
          edit: { [FILE]: once(fileText, '\n  removals:\n', '\n  other-job:\n') },
          at: `${FILE}: missing required job`,
        },
        { what: 'the parses step renamed', edit: { [FILE]: once(fileText, '- name: The conventional-commits parser reads the text the squash will write', '- name: the squash text parses') }, quiet: true },
      ];
      const probes: string[] = [...reader.wrong];
      if (titleReader.wrong.length === 0) probes.push('a reader that returns the title agreed with every fixture row, so the rows cannot tell the squash subject from the title');
      const cases: string[] = [];
      for (const plant of plants) {
        if (Object.values(plant.edit).some((text) => text === null)) {
          probes.push(`"${plant.what}": the edit found nothing to change, so this plant was never made`);
          continue;
        }
        const raised = raisedBy(shipsFaults({ ...texts, ...(plant.edit as Record<string, string>) }), { at: plant.at, was: standing });
        if (plant.quiet === true) {
          if (raised.length > 0) probes.push(`"${plant.what}" changes nothing this gate is about and ${raised.length} fault(s) fired: ${raised[0].slice(0, 160)}`);
          cases.push(`${plant.what} -> quiet`);
          continue;
        }
        if (raised.length === 0) probes.push(`"${plant.what}" was planted and this gate did not fire`);
        cases.push(`${plant.what} -> ${raised.length}`);
      }
      const held = standing.length === 0 && probes.length === 0;
      say(
        'CUR126_SHIPS_JUDGES_THE_SUBJECT_THE_SQUASH_WRITES_READ_FROM_THE_ONE_ASSEMBLY_AND_RERUNS_ON_A_TITLE_EDIT',
        held,
        probeDetail(
          held,
          [...standing, ...probes],
          `squashSubject answers the one commit's subject for one commit and the title for several — ${reader.rows.join('; ')} — where a title-reader ` +
            `gets ${titleReader.wrong.length} of ${reader.rows.length} row(s) wrong; \`ships\` and \`release-please-config.json\` are retired from ${FILE} while \`parses\` and \`removals\` remain — over ${cases.length} plant(s): ${cases.join('; ')}`,
        ),
        'issue #1359 / #1730: squashSubject still distinguishes one-commit and multi-commit squashes, while the release-please ships job is retired',
      );
    }

    // --- CUR127: `removals` re-runs on an edit of the text it reads (issue #1368) ----
    //
    // `removals` accepts a removed control's declaration from a commit message,
    // the pull request title or its body, and it lived in ci.yml, which does not
    // run on `edited`: writing the declaration the job asked for into the title
    // or body re-ran nothing, and the red stood until a new head was pushed. It
    // now lives in squash-text.yml, which runs on `edited` and starts no
    // selftest shard. This holds where it is — defined once, in that workflow,
    // with `edited` among its triggers — and that what an edit changes is still
    // what it reads: the title and body through `env:`, appended to what it
    // judges, over a full-history checkout.
    if (BUN_YAML === null) {
      reportYamlHole('CUR127_REMOVALS_RERUNS_ON_AN_EDIT_OF_THE_TITLE_AND_BODY_IT_READS');
    } else {
      const FILE = 'squash-text.yml';
      const SAID = `printf '%s\\n%s\\n' "$PR_TITLE" "$PR_BODY" >> "$work/said"`;
      const VERDICT = 'judge "$work/gone" "$work/said" "  "';
      const ENV_WANT: Record<string, string> = {
        PR_TITLE: 'github.event.pull_request.title',
        PR_BODY: 'github.event.pull_request.body',
        BASE_SHA: 'github.event.pull_request.base.sha',
        HEAD_SHA: 'github.event.pull_request.head.sha',
      };
      const removalsFaults = (edited: Record<string, string>): string[] => {
        const faults: string[] = [];
        const all = parseAll(edited, faults);
        if (all === null) return faults;
        const homes = Object.entries(all)
          .filter(([, flow]) => (flow.jobs ?? {}).removals !== undefined)
          .map(([file]) => file);
        if (homes.length !== 1 || homes[0] !== FILE) {
          faults.push(`a job named \`removals\` is defined in ${homes.length === 0 ? 'no workflow' : homes.join(', ')}, where it is defined once, in ${FILE}, which re-runs on \`edited\``);
        }
        const flow = all[FILE];
        const types = ((flow?.on ?? {}).pull_request as { types?: string[] } | null | undefined)?.types ?? [];
        if (!types.includes('edited')) faults.push(`${FILE}: \`pull_request\` does not list "edited", so declaring a removal in the title or body does not run \`removals\` again`);
        const job = (flow?.jobs ?? {}).removals;
        if (job === undefined) return faults;
        const steps = job.steps ?? [];
        const checkout = steps.find((step) => /actions\/checkout/.test(step.uses ?? ''));
        if (String(checkout?.with?.['fetch-depth'] ?? '') !== '0') faults.push(`${FILE}: \`removals\` checks out without \`fetch-depth: 0\`, so the merge base it compares against is not there`);
        const at = steps.findIndex((step) => runLines(step).includes(VERDICT));
        if (at < 0) return [...faults, `${FILE}: no step of \`removals\` runs \`${VERDICT}\`, so nothing judges what left the tree`];
        const step = steps[at];
        for (const [variable, field] of Object.entries(ENV_WANT)) {
          const value = step.env?.[variable] ?? '';
          if (!new RegExp(`^\\$\\{\\{\\s*${literalPattern(field)}\\s*\\}\\}$`).test(value)) faults.push(`${FILE}: the \`removals\` step's env ${variable} is ${JSON.stringify(value)}, where it reads \${{ ${field} }}`);
        }
        if (!runLines(step).includes(SAID)) faults.push(`${FILE}: the \`removals\` step does not append the title and body to what it judges (\`${SAID}\`), so an edit of them changes nothing it reads`);
        return faults;
      };
      const standing = removalsFaults(texts);
      const fileText = texts[FILE] ?? '';
      const ciText = texts['ci.yml'] ?? '';
      const jobAt = fileText.indexOf('\n  removals:\n');
      /** One edit inside the `removals` job alone, so a string the other jobs share is planted where this gate reads it. */
      const inJob = (from: string, to: string): string | null => {
        if (jobAt < 0) return null;
        const job = once(fileText.slice(jobAt), from, to);
        return job === null ? null : fileText.slice(0, jobAt) + job;
      };
      const plants: Array<{ what: string; edit: Record<string, string | null>; at?: string; quiet?: boolean }> = [
        { what: 'a second removals job back in ci.yml', edit: { 'ci.yml': `${ciText.trimEnd()}\n\n  removals:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo planted\n` }, at: 'a job named `removals`' },
        { what: 'edited dropped from the triggers', edit: { [FILE]: once(fileText, 'types: [opened, edited, synchronize, reopened]', 'types: [opened, synchronize, reopened]') }, at: `${FILE}: \`pull_request\` does not list "edited", so declaring` },
        { what: 'the body left out of the env', edit: { [FILE]: inJob('          PR_BODY: ${{ github.event.pull_request.body }}\n', '') }, at: `${FILE}: the \`removals\` step's env PR_BODY` },
        { what: 'the title and body no longer judged', edit: { [FILE]: inJob(`          ${SAID}\n`, '') }, at: `${FILE}: the \`removals\` step does not append` },
        { what: 'a shallow checkout of removals', edit: { [FILE]: inJob('          fetch-depth: 0\n', '          fetch-depth: 1\n') }, at: `${FILE}: \`removals\` checks out without` },
        { what: 'the removals step renamed', edit: { [FILE]: inJob('- name: A control that leaves is named by the change that removes it', '- name: removals') }, quiet: true },
      ];
      const probes: string[] = [];
      const cases: string[] = [];
      for (const plant of plants) {
        if (Object.values(plant.edit).some((text) => text === null)) {
          probes.push(`"${plant.what}": the edit found nothing to change, so this plant was never made`);
          continue;
        }
        const raised = raisedBy(removalsFaults({ ...texts, ...(plant.edit as Record<string, string>) }), { at: plant.at, was: standing });
        if (plant.quiet === true) {
          if (raised.length > 0) probes.push(`"${plant.what}" changes nothing this gate is about and ${raised.length} fault(s) fired: ${raised[0].slice(0, 160)}`);
          cases.push(`${plant.what} -> quiet`);
          continue;
        }
        if (raised.length === 0) probes.push(`"${plant.what}" was planted and this gate did not fire`);
        cases.push(`${plant.what} -> ${raised.length}`);
      }
      const held = standing.length === 0 && probes.length === 0;
      say(
        'CUR127_REMOVALS_RERUNS_ON_AN_EDIT_OF_THE_TITLE_AND_BODY_IT_READS',
        held,
        probeDetail(
          held,
          [...standing, ...probes],
          `\`removals\` is defined once, in ${FILE}, which lists "edited"; it checks out full history, reads the title, body and both SHAs through \`env:\` ` +
            `and appends the title and body to what it judges — over ${cases.length} plant(s): ${cases.join('; ')}`,
        ),
        'issue #1368: a check whose remedy is a sentence in the pull request text, and which an edit of that text does not re-run, stays red after it is satisfied',
      );
    }
  }
}
