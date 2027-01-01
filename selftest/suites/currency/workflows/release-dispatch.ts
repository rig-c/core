import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type CurrencyContext } from '../context.ts';
import { raisedBy } from '../../../support/plant-faults.ts';
import { probeDetail } from '../../../support/report.ts';
import { BUN_YAML, readYaml, reportYamlHole } from '../yaml.ts';
import { needsOf, runLines, termsOf, type GraphWorkflow, type ShardedGate } from './workflow-yaml.ts';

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
export function checkReleaseDispatch(
  say: CurrencyContext['say'],
  root: string,
  packageName: string,
  releaseText: string,
  { SHARDS_FILE, SHARDS_USES }: Pick<ShardedGate, 'SHARDS_FILE' | 'SHARDS_USES'>,
): void {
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
}
