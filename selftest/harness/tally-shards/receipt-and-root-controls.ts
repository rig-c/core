import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, relative } from 'node:path';
import {
  PREPUBLISH_TALLY_VARIABLE,
  type MergedTally,
  type TallyDecision,
  type TallyTree,
  selftestSourceDigest,
  tallyDecision,
  treeOf,
} from '../../../scripts/prepublish_gate.ts';
import { mergeRefusals, mergedTallyDocument } from '../run-tally.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { buildRootIn } from '../../support/omission-builds.ts';
import { probeDetail } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import type { ShardMiniature, ShardSay } from './miniature.ts';

export function checkReceiptAndRootControls(say: ShardSay, m: ShardMiniature): void {
  const { SOURCE, miniature, document, shardsOf } = m;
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
