import { ALIASES } from '../../../../scripts/alias_tarball.ts';
import { harnessTemp } from '../../../support/harness-temp.ts';
import { raisedBy } from '../../../support/plant-faults.ts';
import { probeDetail } from '../../../support/report.ts';
import { type CurrencyContext } from '../context.ts';
import { BUN_YAML, readYaml, reportYamlHole } from '../yaml.ts';
import { type FakeRegistryResult, smokeWith } from './fake-registry.ts';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

interface WfStep {
  name?: string;
  id?: string;
  uses?: string;
  run?: string;
  if?: string;
  env?: Record<string, string>;
  'continue-on-error'?: boolean;
}
interface WfJob {
  if?: string;
  needs?: string | string[];
  outputs?: Record<string, string>;
  'timeout-minutes'?: number;
  steps?: WfStep[];
}
interface Workflow {
  on?: {
    push?: { tags?: string[]; branches?: string[] };
    workflow_dispatch?: { inputs?: Record<string, { required?: boolean }> };
  };
  jobs?: Record<string, WfJob>;
}

export function checkReleaseWorkflows(
  { say, root, packageName }: CurrencyContext,
  { fakeVersion: FAKE, byHandPrinted }: FakeRegistryResult,
): void {
    // --- CUR122: release.yml publishes the aliases it confirms (issues #1258, #1347)
    //
    // Each alias's name is written in two places a person edits — its own pack
    // step and every confirmation call — and in one a program reads,
    // `ALIASES`. They have to agree name for name, every alias publish has to
    // follow the gated one in the same job (the gate's verdict is about this
    // commit, and each alias is this commit's files), and RELEASING.md has to
    // say how to confirm every name. Dropping any one alias from the publish
    // or from either confirmation is planted, once per alias.
    if (BUN_YAML === null) {
      reportYamlHole('CUR122_RELEASE_YML_PUBLISHES_THE_ALIAS_AFTER_THE_GATED_PUBLISH_FROM_THE_TARBALL_IT_COMPARED_AND_CONFIRMS_THE_SAME_ALIAS');
    } else {
      interface AliasStep {
        name?: string;
        run?: string;
      }
      interface AliasWorkflow {
        jobs?: Record<string, { steps?: AliasStep[] }>;
      }
      const PACK = 'scripts/alias_tarball.ts pack';
      const aliasFaults = (yml: string, doc: string): string[] => {
        const faults: string[] = [];
        let wf: AliasWorkflow;
        try {
          wf = readYaml(yml) as AliasWorkflow;
        } catch (error) {
          return [`release.yml does not parse as YAML: ${error instanceof Error ? error.message : String(error)}`];
        }
        const lines = (step: AliasStep): string[] => (step.run ?? '').split('\n').map((line) => line.trim());
        const packers: Array<{ job: string; at: number; step: AliasStep }> = [];
        const publishers: Array<{ job: string; at: number }> = [];
        for (const [job, body] of Object.entries(wf.jobs ?? {})) {
          (body.steps ?? []).forEach((step, at) => {
            if (lines(step).some((line) => line.includes(PACK))) packers.push({ job, at, step });
            if (lines(step).some((line) => /^npm publish(\s|$)/.test(line))) publishers.push({ job, at });
          });
        }
        const packed: string[] = [];
        for (const packer of packers) {
          const packLines = lines(packer.step).filter((line) => line.includes(PACK));
          if (packLines.length !== 1) {
            faults.push(`release.yml: step "${packer.step.name ?? '(unnamed)'}" packs ${packLines.length} alias(es) with ${PACK}, where each step packs one`);
            continue;
          }
          const [packLine] = packLines;
          const named = /--name\s+"?([^"\s]+)"?/.exec(packLine)?.[1] ?? null;
          packed.push(named ?? '(no --name)');
          if (named === null || !ALIASES.includes(named)) faults.push(`release.yml: an alias is packed as ${JSON.stringify(named)}, which is not among the names scripts/alias_tarball.ts holds (${ALIASES.join(', ')})`);
          const variable = /^([A-Za-z_][A-Za-z_\d]*)="\$\(bun scripts\/alias_tarball\.ts pack\b/.exec(packLine)?.[1] ?? null;
          const publishesIt = variable !== null && lines(packer.step).some((line) => line.startsWith(`npm publish "$${variable}"`));
          if (!publishesIt) faults.push(`release.yml: the step that packs ${JSON.stringify(named)} does not \`npm publish\` the path it printed, so what is published is not what was compared`);
          const gated = publishers.filter((p) => p.job === packer.job && p.at < packer.at && !packers.some((other) => other.job === p.job && other.at === p.at));
          if (gated.length === 0) faults.push(`release.yml: no \`npm publish\` from the checkout runs before the alias ${JSON.stringify(named)} in job "${packer.job}", so it goes out ahead of — or without — the gated publish`);
        }
        for (const alias of ALIASES) {
          const times = packed.filter((name) => name === alias).length;
          if (times !== 1) faults.push(`release.yml: ${times} step(s) pack and publish the alias ${alias}, where one does — scripts/alias_tarball.ts names ${ALIASES.length} alias(es) and each is published at every version`);
        }
        const calls: string[] = [];
        for (const body of Object.values(wf.jobs ?? {})) for (const step of body.steps ?? []) calls.push(...lines(step).filter((line) => line.startsWith('bun run smoke')));
        if (calls.length === 0) faults.push('release.yml calls no `bun run smoke`, so nothing confirms any name');
        for (const call of calls) {
          const argv = call.split(/\s+/);
          const given = argv.flatMap((arg, at) => (arg === '--alias' ? [argv[at + 1] ?? '(nothing)'] : []));
          for (const alias of ALIASES) if (!given.includes(alias)) faults.push(`release.yml: \`${call}\` does not confirm the alias ${alias}, which is published`);
          for (const name of given) if (!ALIASES.includes(name)) faults.push(`release.yml: \`${call}\` confirms ${JSON.stringify(name)}, which no step publishes as an alias`);
        }
        for (const name of [packageName, ...ALIASES]) {
          if (!doc.includes(`npm view ${name} version`)) faults.push(`RELEASING.md carries no \`npm view ${name} version\`, so the cut's own confirmation of that name is stated nowhere`);
        }
        return faults;
      };
      const yml = readFileSync(join(root, '.github', 'workflows', 'release.yml'), 'utf8');
      const doc = readFileSync(join(root, 'RELEASING.md'), 'utf8');
      const standing = aliasFaults(yml, doc);
      const edit = (text: string, from: string, to: string): string | null => (text.includes(from) ? text.split(from).join(to) : null);
      /** `from` → `to` on the one line holding `marker`, or null when no line holds both. */
      const editLine = (text: string, marker: string, from: string, to: string): string | null => {
        const lines = text.split('\n');
        const at = lines.findIndex((line) => line.includes(marker) && line.includes(from));
        if (at === -1) return null;
        lines[at] = lines[at].split(from).join(to);
        return lines.join('\n');
      };
      const stepOf = (alias: string): string => {
        const at = yml.indexOf(`      - name: Publish the alias ${alias}\n`);
        return at === -1 ? '' : yml.slice(at, yml.indexOf('\n\n', at) + 2);
      };
      const gatedStep = '      - name: Publish to npm\n';
      const plants: Array<{ what: string; yml: string | null; doc?: string | null; quiet?: boolean }> = [
        ...ALIASES.flatMap((alias) => {
          const step = stepOf(alias);
          return [
            { what: `the cut's confirmation stops confirming ${alias}`, yml: editLine(yml, '"$version" --wait', ` --alias ${alias}`, '') },
            { what: `the re-run stops confirming ${alias}`, yml: editLine(yml, '"$VERSION" --wait', ` --alias ${alias}`, '') },
            { what: `${alias} is packed under another name`, yml: edit(yml, `pack --name ${alias} `, `pack --name ${alias}-other `) },
            { what: `${alias}'s step is dropped`, yml: step === '' ? null : edit(yml, step, '') },
            { what: `${alias} is published ahead of the gated publish`, yml: step === '' ? null : edit(yml.replace(step, ''), gatedStep, `${step}${gatedStep}`) },
            { what: `RELEASING.md stops confirming ${alias}`, yml, doc: edit(doc, `npm view ${alias} version`, `npm view ${alias} dist-tags`) },
            { what: `${alias}'s step is renamed`, yml: edit(yml, `name: Publish the alias ${alias}\n`, `name: Another name for ${alias}\n`), quiet: true },
          ];
        }),
        { what: 'the alias steps publish the checkout instead of the tarball', yml: edit(yml, 'npm publish "$alias_tgz" --provenance', 'npm publish --provenance') },
      ];
      const plantProbes: string[] = [];
      const plantCases: string[] = [];
      for (const plant of plants) {
        const planted = plant.doc === undefined ? doc : plant.doc;
        if (plant.yml === null || planted === null) {
          plantProbes.push(`"${plant.what}": the edit found nothing to change, so this plant was never made`);
          continue;
        }
        const raised = raisedBy(aliasFaults(plant.yml, planted), { was: standing });
        if (plant.quiet === true) {
          if (raised.length > 0) plantProbes.push(`"${plant.what}" changes nothing this gate is about and ${raised.length} fault(s) fired: ${raised[0].slice(0, 160)}`);
          plantCases.push(`${plant.what} -> quiet`);
          continue;
        }
        if (raised.length === 0) plantProbes.push(`"${plant.what}" was planted and this gate did not fire`);
        plantCases.push(`${plant.what} -> ${raised.length}`);
      }
      const held = standing.length === 0 && plantProbes.length === 0;
      say(
        'CUR122_RELEASE_YML_PUBLISHES_THE_ALIAS_AFTER_THE_GATED_PUBLISH_FROM_THE_TARBALL_IT_COMPARED_AND_CONFIRMS_THE_SAME_ALIAS',
        held,
        probeDetail(
          held,
          [...standing, ...plantProbes],
          `release.yml packs each of ${ALIASES.join(' and ')} — the names scripts/alias_tarball.ts holds — once, in its own step after the gated ` +
            '`npm publish` in the same job, and publishes the tarball it printed; every `bun run smoke` call confirms every alias, and RELEASING.md ' +
            `carries \`npm view\` for ${[packageName, ...ALIASES].join(', ')} — over ${plants.length} plant(s): ${plantCases.join('; ')}`,
        ),
        'issue #1258: an alias named in three places drifts in the one nobody reads, and an alias published ahead of the gate ' +
          'or from another tree than the one compared is the same files only by luck; issue #1347 made the alias a list, so ' +
          'dropping any one name from the publish or from either confirmation has to be its own red',
      );
    }

    // --- CUR31: the workflow and the document, against those two runs --------
    if (BUN_YAML === null) {
      reportYamlHole('CUR31_THE_RELEASE_WORKFLOW_CALLS_THE_CONFIRMATION_AS_ITS_DOCUMENT_STATES_AND_A_DISPATCH_CUTS_NOTHING');
    } else {
      const help = smokeWith(root, null, ['--help']);
      const confirmationFaults = (yml: string, doc: string, helpText: string): string[] => {
        const faults: string[] = [];
        let parsed: Workflow;
        try {
          parsed = readYaml(yml) as Workflow;
        } catch (error) {
          return [`release.yml does not parse as YAML: ${error instanceof Error ? error.message : String(error)}`];
        }
        const jobs = Object.entries(parsed.jobs ?? {});
        if (jobs.length === 0) return ['release.yml declares no jobs at all, so every clause below would be reading nothing'];
        const bodyOf = (job: WfJob): string => (job.steps ?? []).map((step) => step.run ?? '').join('\n');

        // 1. A dispatch exists, and it takes the version it is asked to confirm.
        const dispatch = parsed.on?.workflow_dispatch;
        const input = dispatch?.inputs?.version;
        if (dispatch === undefined) {
          faults.push('release.yml declares no `workflow_dispatch`, so a confirmation whose wait ran out can only be re-taken by publishing again');
        } else if (input === undefined) {
          faults.push('`workflow_dispatch` declares no `version` input, so a re-run has nothing to say which cut it is confirming');
        } else if (input.required !== true && !jobs.some(([, job]) => /\binputs\.version\s*!=\s*''/.test(job.if ?? '') && /bun run smoke/.test(bodyOf(job)))) {
          // Optional since issue #1504 (a dispatch gives `tag` or `version`, and GitHub refuses one that omits a required
          // input), so the job that confirms is what has to refuse an empty version instead.
          faults.push('the `version` input is not required and no confirming job runs under `inputs.version != \'\'`, so a dispatch with that field left empty would confirm whatever the checked-out package.json last said');
        }

        // 2. What a dispatch can reach. The guard is structural — `on.push` is
        //    held to `tags: ['v*']` (no release-please step), and the job that
        //    publishes is held to the resolved cut output from `plan`'s `target`
        //    step through the verified admission producer. "Held" is a top-level
        //    `&&` term: a push term joined by `||` holds nothing.
        const pushTags = parsed.on?.push?.tags ?? [];
        const pushBranches = parsed.on?.push?.branches ?? [];
        if (!pushTags.includes('v*') || pushBranches.length > 0) {
          faults.push(`release.yml \`on.push\` is ${JSON.stringify(parsed.on?.push ?? null)}, where \`tags: ['v*']\` with no \`branches\` holds push runs to release tags`);
        }
        const heldBy = (condition: string | undefined, term: RegExp): boolean => {
          const bare = (condition ?? '').replace(/^\s*\$\{\{\s*|\s*\}\}\s*$/g, '');
          return !bare.includes('||') && bare.split('&&').some((one) => term.test(one.trim()));
        };
        const push = /^github\.event_name\s*==\s*'push'$/;
        const resolvedTag = /^needs\.[A-Za-z_][\w-]*\.outputs\.publish\s*==\s*'true'$/;
        const needsOf = (job: WfJob): string[] => Array.isArray(job.needs) ? job.needs : job.needs === undefined ? [] : [job.needs];
        const admittedCut = (publisher: WfJob): boolean => {
          const relayName = /^\$\{\{ (?:!cancelled\(\) && )?needs\.([A-Za-z_][\w-]*)\.outputs\.ready == 'true' \}\}$/.exec(publisher.if ?? '')?.[1];
          if (relayName === undefined) return false;
          if (publisher.if !== `\${{ !cancelled() && needs.${relayName}.outputs.ready == 'true' }}`) {
            faults.push(`publish condition ${JSON.stringify(publisher.if ?? null)} lacks a status function (!cancelled()), so implicit success() skips publish whenever the reuse path skips gate`);
            return false;
          }
          const relay = parsed.jobs?.[relayName];
          const producerId = /^\$\{\{ steps\.([A-Za-z_][\w-]*)\.outputs\.ready \}\}$/.exec(relay?.outputs?.ready ?? '')?.[1];
          const producer = relay?.steps?.find((step) => step.id === producerId);
          const plan = jobs.filter(([, job]) => (job.steps ?? []).some((step) => step.id === 'target'));
          if (relay === undefined || !needsOf(publisher).includes(relayName) || producerId === undefined ||
            producer?.run === undefined || producer.if !== undefined || producer['continue-on-error'] === true ||
            relay.steps?.length !== 1 || plan.length !== 1 || !needsOf(relay).includes(plan[0][0]) ||
            producer.env?.CUT !== `\${{ needs.${plan[0][0]}.outputs.publish }}`) {
            faults.push(`admission "${relayName}" does not bind its ready output to one unconditional producer needing the actual plan and reading that plan's publish output as CUT`);
            return false;
          }
          const directory = mkdtempSync(join(harnessTemp(), 'rigc-admission-'));
          const output = join(directory, 'outputs');
          const cases = [
            { what: 'cut false', cut: 'false', reused: 'true', lookup: 'success', gate: 'success', verdict: 'green', ready: 'false' },
            { what: 'cut unset', cut: undefined, reused: 'true', lookup: 'success', gate: 'success', verdict: 'green', ready: 'false' },
            { what: 'reused cut', cut: 'true', reused: 'true', lookup: 'success', gate: 'skipped', verdict: '', ready: 'true' },
            { what: 'fresh green cut', cut: 'true', reused: 'false', lookup: 'success', gate: 'success', verdict: 'green', ready: 'true' },
            { what: 'failed gate', cut: 'true', reused: 'false', lookup: 'success', gate: 'failure', verdict: '', ready: 'false' },
            { what: 'failed lookup', cut: 'true', reused: 'true', lookup: 'failure', gate: 'success', verdict: 'green', ready: 'false' },
          ];
          const before = faults.length;
          try {
            for (const one of cases) {
              writeFileSync(output, '');
              const env: NodeJS.ProcessEnv = {
                PATH: process.env.PATH, GITHUB_OUTPUT: output, CUT: one.cut ?? '',
                REUSED: one.reused, LOOKUP_RESULT: one.lookup, GATE_RESULT: one.gate, VERDICT: one.verdict,
              };
              // Actions maps an unset needs output to an empty env value.
              const ran = spawnSync('bash', ['-c', producer.run], { cwd: root, env, encoding: 'utf8', timeout: 5_000 });
              const ready = readFileSync(output, 'utf8').split('\n').filter((line) => line.startsWith('ready='));
              if (ran.status !== 0 || ready.length !== 1 || ready[0] !== `ready=${one.ready}`) {
                faults.push(`admission "${relayName}" ${one.what}: exit ${String(ran.status)}, outputs ${JSON.stringify(ready)}, required ready=${one.ready}`);
              }
            }
          } finally {
            rmSync(directory, { recursive: true, force: true });
          }
          return faults.length === before;
        };
        const publishers = jobs.filter(([, job]) => /npm publish/.test(bodyOf(job)));
        if (publishers.length !== 1) {
          faults.push(`${publishers.length} job(s) run \`npm publish\` where exactly one does today — this clause is reading something other than the publish`);
        }
        for (const [name, job] of jobs) {
          if (/npm publish/.test(bodyOf(job)) && !heldBy(job.if, push) && !heldBy(job.if, resolvedTag) && !admittedCut(job)) {
            faults.push(
              `job "${name}" publishes and its \`if\` is ${JSON.stringify(job.if ?? null)}, which binds neither a push nor a resolved cut directly or through its verified admission producer`,
            );
          }
          for (const step of job.steps ?? []) {
            if (/release-please/.test(step.uses ?? '')) {
              faults.push(`job "${name}" still invokes release-please`);
            }
          }
        }

        // 3. Every call of the confirmation, and the flags the document states.
        const calls: Array<{ job: string; argv: string[]; timeout: number | undefined }> = [];
        for (const [name, job] of jobs) {
          for (const step of job.steps ?? []) {
            const line = (step.run ?? '').split('\n').map((one) => one.trim()).find((one) => one.startsWith('bun run smoke'));
            if (line === undefined) continue;
            calls.push({ job: name, argv: line.split(/\s+/).slice(4), timeout: job['timeout-minutes'] });
          }
        }
        if (calls.length < 2) {
          faults.push(`${calls.length} step(s) call \`bun run smoke\`, and the cut's own path and the re-run path are two — a confirmation on one path only is the one that cannot be re-taken`);
        }
        const after = (argv: readonly string[], name: string): string | null => {
          const at = argv.indexOf(name);
          return at === -1 || at === argv.length - 1 ? null : argv[at + 1];
        };
        const waits = new Set<string>();
        for (const call of calls) {
          if (after(call.argv, '--source') !== 'registry') faults.push(`the smoke call in job "${call.job}" does not pass \`--source registry\`, so it confirms a tarball this tree packed rather than the published one`);
          if (after(call.argv, '--version') === null) faults.push(`the smoke call in job "${call.job}" passes no \`--version\``);
          if (after(call.argv, '--case') !== 'clean') faults.push(`the smoke call in job "${call.job}" does not pass \`--case clean\`, so a cut would run the plants against the published package`);
          const wait = after(call.argv, '--wait');
          if (wait === null) {
            faults.push(`the smoke call in job "${call.job}" passes no \`--wait\`, so how long a cut waits for the registry is not readable in the file whose own timeout has to cover it`);
            continue;
          }
          waits.add(wait);
          const minutes = Number(wait);
          if (!Number.isFinite(minutes) || minutes <= 0) {
            faults.push(`the smoke call in job "${call.job}" waits ${JSON.stringify(wait)}, which is not a number of minutes`);
          } else if (call.timeout === undefined || call.timeout <= minutes) {
            faults.push(
              `job "${call.job}" waits ${wait} min for the registry under a timeout-minutes of ${String(call.timeout)}, so the job is cancelled before its own wait can end — and a cancelled job is neither of the two outcomes`,
            );
          }
        }
        if (waits.size > 1) faults.push(`the confirmation is called with ${[...waits].join(' and ')} minute(s) of wait on different paths, so a re-run does not wait the way the cut did`);

        // 4. The document, against the workflow and against the script's own
        //    `--help`, and never against a figure written here.
        for (const wait of waits) {
          if (!doc.includes(`--wait ${wait}`)) faults.push(`the workflow waits ${wait} min for the registry and RELEASING.md states no \`--wait ${wait}\``);
        }
        const codes = [...helpText.matchAll(/^ {2}(\d)\s{2}\S/gm)].map((found) => found[1]);
        if (codes.length < 4) {
          faults.push(`\`--help\` lists ${codes.length} exit code(s) where the script distinguishes four — this clause is reading the wrong block`);
        }
        for (const code of codes) {
          if (!new RegExp(`^\\|\\s*\`${code}\`\\s*\\|`, 'm').test(doc)) faults.push(`the script's \`--help\` lists exit code ${code} and RELEASING.md has no row for it`);
        }
        for (const found of doc.matchAll(/^\|\s*`(\d)`\s*\|/gm)) {
          if (!codes.includes(found[1])) faults.push(`RELEASING.md states an exit code ${found[1]} that the script's \`--help\` does not list`);
        }
        // 5. The by-hand command, taken from what the run above PRINTED rather
        //    than written out here a second time: somebody whose cut timed out is
        //    sent to this document, and the document has to carry the command the
        //    tool is offering them.
        if (byHandPrinted !== '' && !doc.includes(byHandPrinted.split(FAKE).join('<version>'))) {
          faults.push(`the run whose wait ended offers \`${byHandPrinted}\` and RELEASING.md carries no such line with \`<version>\` in it`);
        }
        return faults;
      };

      const ymlText = readFileSync(join(root, '.github', 'workflows', 'release.yml'), 'utf8');
      const docText = readFileSync(join(root, 'RELEASING.md'), 'utf8');
      const standing = confirmationFaults(ymlText, docText, help.out);
      const jobCount = Object.keys((readYaml(ymlText) as Workflow).jobs ?? {}).length;
      /** An edit that has to change the text it is given — a plant that planted nothing is a fault of its own. */
      const plantInto = (text: string, from: string, to: string): string | null => (text.includes(from) ? text.split(from).join(to) : null);
      const plants: Array<{ what: string; yml: [string, string] | null; doc: [string, string] | null; quiet?: boolean }> = [
        { what: 'push trigger stops being held to v* tags', yml: ["  push:\n    tags: ['v*']\n", "  push:\n    branches: [main]\n"], doc: null },
        { what: 'the publishing job stops being held to the admission', yml: ["    needs: [plan, admit]\n    if: ${{ !cancelled() && needs.admit.outputs.ready == 'true' }}\n", '    needs: [plan, admit]\n'], doc: null },
        { what: 'the publishing job condition lacks a status function', yml: ["    needs: [plan, admit]\n    if: ${{ !cancelled() && needs.admit.outputs.ready == 'true' }}\n", "    needs: [plan, admit]\n    if: ${{ needs.admit.outputs.ready == 'true' }}\n"], doc: null },
        { what: 'the admission starts ready before checking the cut', yml: ['          ready=false\n', '          ready=true\n'], doc: null },
        { what: 'the admission reads a different cut output', yml: ['          CUT: ${{ needs.plan.outputs.publish }}\n', '          CUT: ${{ needs.plan.outputs.unrelated }}\n'], doc: null },
        { what: 'the confirmation stops refusing an empty version', yml: [" && inputs.version != '' && inputs.tag == '' }}", " && inputs.tag == '' }}"], doc: null },
        { what: 'the workflow stops taking a dispatch', yml: ['  workflow_dispatch:\n', '  workflow_call:\n'], doc: null },
        { what: 'the re-run path waits three times as long as the cut did', yml: ['--version "$VERSION" --wait 15', '--version "$VERSION" --wait 45'], doc: null },
        { what: 'the cut stops passing a wait at all', yml: ['--version "$version" --wait 15 --case clean', '--version "$version" --case clean'], doc: null },
        { what: 'the re-run stops naming the case', yml: ['--version "$VERSION" --wait 15 --case clean', '--version "$VERSION" --wait 15'], doc: null },
        { what: 'the publishing job is given a timeout under its own wait', yml: ['    timeout-minutes: 60\n', '    timeout-minutes: 10\n'], doc: null },
        { what: 'the document states a wait the workflow does not pass', yml: null, doc: ['--wait 15', '--wait 5'] },
        { what: 'the document drops the row for the not-served exit code', yml: null, doc: ['| `3` |', '| `9` |'] },
        { what: 'the confirmation job is renamed', yml: ['\n  confirm:\n', '\n  reconfirm:\n'], doc: null, quiet: true },
      ];
      const plantProbes: string[] = [];
      const plantCases: string[] = [];
      for (const plant of plants) {
        const yml = plant.yml === null ? ymlText : plantInto(ymlText, plant.yml[0], plant.yml[1]);
        const doc = plant.doc === null ? docText : plantInto(docText, plant.doc[0], plant.doc[1]);
        if (yml === null || doc === null) {
          plantProbes.push(`"${plant.what}": the edit found nothing to change, so this plant was never made`);
          continue;
        }
        const raised = raisedBy(confirmationFaults(yml, doc, help.out), { was: standing });
        if (plant.quiet === true) {
          if (raised.length > 0) plantProbes.push(`"${plant.what}" changes nothing this gate is about and ${raised.length} fault(s) fired: ${raised[0].slice(0, 160)}`);
          plantCases.push(`${plant.what} -> quiet`);
          continue;
        }
        if (raised.length === 0) plantProbes.push(`"${plant.what}" was planted and this gate did not fire`);
        plantCases.push(`${plant.what} -> ${raised.length}`);
      }
      const confirmationHeld = standing.length === 0 && plantProbes.length === 0;
      say(
        'CUR31_THE_RELEASE_WORKFLOW_CALLS_THE_CONFIRMATION_AS_ITS_DOCUMENT_STATES_AND_A_DISPATCH_CUTS_NOTHING',
        confirmationHeld,
        probeDetail(
          confirmationHeld,
          [...standing, ...plantProbes],
          `release.yml's ${jobCount} job(s) read as a workflow whose push runs are held to version tags, whose publish is held to the tag ` +
            'a plan job resolved, and whose confirming job refuses an empty `version`, with every `bun run smoke` call passing the same wait under a timeout that ' +
            'covers it, and RELEASING.md carrying that wait, a row for each exit code `--help` lists, and the ' +
            `by-hand command the run above printed — over ${plants.length} plant(s): ${plantCases.join('; ')}`,
        ),
        'a `run:` body cannot be red-firsted anywhere, so the wait moved into a script and what stayed in the ' +
          'workflow is a call. This is what keeps the call honest — and the quiet plant is what says the scan is ' +
          'structural rather than a search for the job that happens to be named `confirm`',
      );
    }
  // --- CUR112: the publish gate runs over the corpus CI's gate runs over (#1003)
  //
  // 🚨 **v1.6.0 was tagged, released on GitHub and never served.** The release
  // job's `prepublishOnly` ran the same three commands as `ci.yml`'s `test`
  // job, but not over the same tree: `test` fetches the Spine examples before
  // its selftest and the release job did not, on the premise — written in both
  // the workflow and RELEASING.md — that the selftest needs no corpus. The core
  // suite retired that premise: with no examples/ its corpus controls are red,
  // correctly, and four of them failed the publish ten minutes in.
  //
  // ⭐ Read structurally, like CUR31: the job that runs `npm publish` and the
  // job that runs `bun run selftest` are found by what their steps run, not by
  // their names, and the fetch has to sit before the gated step in each, with
  // the same body and environment, and — in the release job — under the same
  // `if:` as the publish. A fetch that runs when nothing is being released is
  // a different fault from a missing one, but it is still one: the two steps
  // stop being a pair.
  if (BUN_YAML === null) {
    reportYamlHole('CUR112_THE_PUBLISH_GATE_FETCHES_THE_CORPUS_BEFORE_NPM_PUBLISH_AS_CI_DOES_BEFORE_THE_SELFTEST');
  } else {
    interface CorpusStep {
      name?: string;
      run?: string;
      if?: string;
      env?: Record<string, string>;
    }
    interface CorpusWorkflow {
      jobs?: Record<string, { steps?: CorpusStep[] }>;
    }
    const FETCH = 'bun run fetch-examples';
    const runsExactly = (step: CorpusStep, command: string): boolean =>
      (step.run ?? '')
        .split('\n')
        .map((line) => line.trim())
        .includes(command);
    const corpusFaults = (releaseYml: string, ciYml: string, doc: string): string[] => {
      const faults: string[] = [];
      const parse = (file: string, text: string): CorpusWorkflow | null => {
        try {
          return readYaml(text) as CorpusWorkflow;
        } catch (error) {
          faults.push(`${file} does not parse as YAML: ${error instanceof Error ? error.message : String(error)}`);
          return null;
        }
      };
      const release = parse('release.yml', releaseYml);
      // Since issue #1249 the selftest job is selftest-shards.yml's, which ci.yml and release.yml both call.
      const ci = parse('selftest-shards.yml', ciYml);
      if (release === null || ci === null) return faults;

      /** The one job whose steps run `gated`, the index of that step, and the index of the fetch in it. */
      const pairIn = (
        file: string,
        wf: CorpusWorkflow,
        gated: string,
        matches: (step: CorpusStep) => boolean,
      ): { job: string; steps: CorpusStep[]; gate: number; fetch: number } | null => {
        const holders = Object.entries(wf.jobs ?? {}).filter(([, job]) => (job.steps ?? []).some(matches));
        if (holders.length !== 1) {
          faults.push(`${file}: ${holders.length} job(s) run \`${gated}\` where exactly one does today — this control is reading something other than the gate`);
          return null;
        }
        const [job, body] = holders[0];
        const steps = body.steps ?? [];
        const gate = steps.findIndex(matches);
        const fetches = steps.map((step, at) => (runsExactly(step, FETCH) ? at : -1)).filter((at) => at !== -1);
        if (fetches.length !== 1) {
          faults.push(
            `${file}: job "${job}" runs \`${FETCH}\` in ${fetches.length} step(s) where exactly one is required, so its \`${gated}\` ` +
              (fetches.length === 0 ? 'reads a tree with no example corpus — the #1003 fault' : 'has no single fetch to be ordered against'),
          );
          return null;
        }
        const fetch = fetches[0];
        if (fetch > gate) {
          faults.push(
            `${file}: job "${job}" runs \`${FETCH}\` at step ${fetch + 1}, after \`${gated}\` at step ${gate + 1}, so the gate has already read a tree with no corpus when it arrives`,
          );
        }
        return { job, steps, gate, fetch };
      };
      const publish = pairIn('release.yml', release, 'bun scripts/prepublish_gate.ts', (step) => step.run === 'bun scripts/prepublish_gate.ts');
      const test = pairIn('selftest-shards.yml', ci, 'bun run selftest', (step) => runsExactly(step, 'bun run selftest'));
      // The pairing is read only when both halves were found; the document
      // below is read either way, so a tree carrying both faults names both.
      if (publish !== null && test !== null) {
        const releaseFetch = publish.steps[publish.fetch];
        const ciFetch = test.steps[test.fetch];
        const publishIf = publish.steps[publish.gate].if;
        if (releaseFetch.if !== publishIf) {
          faults.push(
            `release.yml: the fetch in job "${publish.job}" runs under \`if: ${releaseFetch.if ?? '(none)'}\` and the publish under ` +
              `\`if: ${publishIf ?? '(none)'}\`, so the corpus is fetched on runs that publish nothing, or missing on one that does`,
          );
        }
        const envOf = (step: CorpusStep): string => JSON.stringify(Object.entries(step.env ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
        if (envOf(releaseFetch) !== envOf(ciFetch)) {
          faults.push(
            `release.yml: the fetch in job "${publish.job}" runs with env ${envOf(releaseFetch)} and selftest-shards.yml's in job "${test.job}" with ` +
              `${envOf(ciFetch)}, so the two gates fetch under different rate limits and can read different corpora`,
          );
        }
      }

      // The document: the paragraph that states what `prepublishOnly` runs.
      const paragraph = doc
        .split(/\n\s*\n/)
        .find((one) => one.startsWith('`prepublishOnly` runs'))
        ?.replace(/\s+/g, ' ');
      if (paragraph === undefined) {
        faults.push('RELEASING.md has no paragraph beginning "`prepublishOnly` runs", so what the publish gate reads is stated nowhere this control can find');
        return faults;
      }
      for (const sentence of paragraph.split(/(?<=[.;])\s+/)) {
        if (/needs no corpus|does not fetch the Spine examples/.test(sentence)) {
          faults.push(`RELEASING.md's \`prepublishOnly\` paragraph still states the retired premise: "${sentence.trim()}"`);
        }
      }
      if (!paragraph.includes(`\`${FETCH}\``)) {
        faults.push(`RELEASING.md's \`prepublishOnly\` paragraph does not name \`${FETCH}\`, so it does not say the publish gate reads the corpus`);
      }
      return faults;
    };

    const releaseText = readFileSync(join(root, '.github', 'workflows', 'release.yml'), 'utf8');
    const ciText = readFileSync(join(root, '.github', 'workflows', 'selftest-shards.yml'), 'utf8');
    const releasingText = readFileSync(join(root, 'RELEASING.md'), 'utf8');
    const standing = corpusFaults(releaseText, ciText, releasingText);
    const edit = (text: string, from: string, to: string): string | null => (text.includes(from) ? text.split(from).join(to) : null);
    // Since issue #1249 the publishing job is held to the release by its own `if:`, so neither step carries one.
    const fetchStep =
      '      - name: Fetch the Spine example corpus\n' +
      '        run: bun run fetch-examples\n' +
      '        env:\n' +
      '          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}\n\n';
    const publishRun = '        run: bun scripts/prepublish_gate.ts\n';
    const moved = ((): string | null => {
      const dropped = edit(releaseText, fetchStep, '');
      return dropped === null ? null : edit(dropped, publishRun, `${publishRun}\n${fetchStep.slice(0, -1)}`);
    })();
    const plants: Array<{ what: string; release: string | null; ci?: string | null; doc?: string | null; quiet?: boolean }> = [
      { what: 'the fetch step is dropped from release.yml', release: edit(releaseText, fetchStep, '') },
      { what: 'the fetch step is moved after the publish', release: moved },
      {
        what: 'the fetch step gains an `if:` the publish does not carry',
        release: edit(
          releaseText,
          '      - name: Fetch the Spine example corpus\n        run: bun run fetch-examples\n',
          "      - name: Fetch the Spine example corpus\n        if: ${{ github.event_name == 'workflow_dispatch' }}\n        run: bun run fetch-examples\n",
        ),
      },
      {
        what: 'the release fetch loses the token ci.yml passes',
        release: edit(releaseText, 'run: bun run fetch-examples\n        env:\n          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}\n', 'run: bun run fetch-examples\n'),
      },
      {
        what: "RELEASING.md's paragraph gets the retired sentence back",
        release: releaseText,
        doc: edit(
          releasingText,
          'every push, and they run over the same corpus.',
          'every push; the selftest needs no corpus and no arguments, and reports the\nexample suites as HOLEs rather than passes when `examples/` is absent, which is\nwhy the publish job does not fetch the Spine examples the way `ci.yml` does. And',
        ),
      },
      {
        what: "selftest-shards.yml's own fetch is moved after its selftest",
        release: releaseText,
        ci: ((): string | null => {
          const at = ciText.indexOf('      - name: Fetch the Spine example corpus\n');
          const selftest = '      - run: bun run selftest\n';
          if (at === -1 || !ciText.includes(selftest)) return null;
          const end = ciText.indexOf('\n\n', at);
          const step = ciText.slice(at, end + 2);
          return edit(ciText.replace(step, ''), selftest, `${selftest}\n${step.slice(0, -1)}`);
        })(),
      },
      { what: 'the release fetch step is renamed', release: edit(releaseText, 'name: Fetch the Spine example corpus\n        run:', 'name: Examples\n        run:'), quiet: true },
    ];
    const plantProbes: string[] = [];
    const plantCases: string[] = [];
    for (const plant of plants) {
      const ciYml = plant.ci === undefined ? ciText : plant.ci;
      const doc = plant.doc === undefined ? releasingText : plant.doc;
      if (plant.release === null || ciYml === null || doc === null) {
        plantProbes.push(`"${plant.what}": the edit found nothing to change, so this plant was never made`);
        continue;
      }
      const raised = raisedBy(corpusFaults(plant.release, ciYml, doc), { was: standing });
      if (plant.quiet === true) {
        if (raised.length > 0) plantProbes.push(`"${plant.what}" changes nothing this gate is about and ${raised.length} fault(s) fired: ${raised[0].slice(0, 160)}`);
        plantCases.push(`${plant.what} -> quiet`);
        continue;
      }
      if (raised.length === 0) plantProbes.push(`"${plant.what}" was planted and this gate did not fire`);
      plantCases.push(`${plant.what} -> ${raised.length}`);
    }
    const corpusHeld = standing.length === 0 && plantProbes.length === 0;
    say(
      'CUR112_THE_PUBLISH_GATE_FETCHES_THE_CORPUS_BEFORE_NPM_PUBLISH_AS_CI_DOES_BEFORE_THE_SELFTEST',
      corpusHeld,
      probeDetail(
        corpusHeld,
        [...standing, ...plantProbes],
        `release.yml's publishing job runs \`${FETCH}\` before \`npm publish\`, under the publish's own \`if:\` and with ` +
          "the environment selftest-shards.yml's shard job — ci.yml's gate and release.yml's — fetches with, as that job does before `bun run selftest`, and " +
          `RELEASING.md's \`prepublishOnly\` paragraph names the fetch and not the retired premise — over ${plants.length} ` +
          `plant(s): ${plantCases.join('; ')}`,
      ),
      "v1.6.0's publish ran the selftest with no examples/ and four core-suite corpus controls went red after the " +
        'tag and the GitHub release existed, because the workflow and RELEASING.md both said the selftest needs no ' +
        'corpus. Red on the tree before #1003 — no fetch step in the publishing job',
    );
  }
}
