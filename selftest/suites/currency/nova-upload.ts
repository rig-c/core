import { VERIFY_NOVA_REMOTE, verifyNovaRemote } from '../../../scripts/verify_nova.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { probeDetail } from '../../support/report.ts';
import { type CurrencyContext } from './context.ts';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';

export function checkNovaUpload({ say, root }: CurrencyContext): void {
  // CUR130 — `verify:nova` hands the pool runner its three values and the prepared remote command, or refuses
  // by name before running it; and the remote command gives an upload with no `.git` one that lists it (issue #1474).
  {
    const probes: string[] = [];
    const cases: string[] = [];
    const work = mkdtempSync(join(harnessTemp(), 'rigc-verify-nova-'));
    try {
      const marker = join(work, 'runner.args');
      const runner = join(work, 'nova-run.sh');
      writeFileSync(runner, `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a"; done > '${marker}'\nexit 3\n`);
      chmodSync(runner, 0o755);
      const hand = (args: string[], env: NodeJS.ProcessEnv): { status: number | null; stderr: string; reached: string[] | null } => {
        rmSync(marker, { force: true });
        const r = spawnSync(process.execPath, [join(root, 'scripts', 'verify_nova.ts'), ...args], { cwd: work, encoding: 'utf8', env });
        return { status: r.status, stderr: r.stderr, reached: existsSync(marker) ? readFileSync(marker, 'utf8').trimEnd().split('\n') : null };
      };
      const env = { ...process.env, NOVA_RUN: runner };
      const full = ['--label', '#1474 full selftest', '--owner', 'a squad', '--session', 'a-session-id'];
      const ok = hand(full, env);
      const expected = ['--label', '#1474 full selftest', '--owner', 'a squad', '--session', 'a-session-id', '--', 'bash', '-c', VERIFY_NOVA_REMOTE];
      if (ok.status !== 3 || ok.reached?.join('\n') !== expected.join('\n')) probes.push(`all three given: exit ${String(ok.status)}, the runner was handed ${JSON.stringify(ok.reached)}; required exit 3 (the runner's) and ${JSON.stringify(expected)}`);
      else cases.push("all three given: the runner's exit 3 returned, the three values and the remote command passed through");
      for (const field of ['label', 'owner', 'session']) {
        for (const [what, args] of [
          ['absent', full.filter((_, k) => !(full[k] === `--${field}` || full[k - 1] === `--${field}`))],
          ['"unknown"', full.map((a, k) => (full[k - 1] === `--${field}` ? 'unknown' : a))],
          ['blank', full.map((a, k) => (full[k - 1] === `--${field}` ? ' ' : a))],
        ] as const) {
          const r = hand([...args], env);
          if (r.status !== 2 || r.reached !== null || !r.stderr.startsWith(`verify:nova: --${field} is missing, blank or "unknown"`)) probes.push(`--${field} ${what}: exit ${String(r.status)}, runner reached ${r.reached !== null}, stderr ${JSON.stringify(r.stderr.slice(0, 160))}; required exit 2 naming --${field} before the runner`);
          else cases.push(`--${field} ${what}: refused by name, the runner not started`);
        }
      }
      const nowhere = hand(full, { ...process.env, NOVA_RUN: join(work, 'not-there.sh') });
      if (nowhere.status !== 2 || !nowhere.stderr.includes('NOVA_RUN names') || nowhere.reached !== null) probes.push(`NOVA_RUN naming nothing: exit ${String(nowhere.status)}, stderr ${JSON.stringify(nowhere.stderr.slice(0, 160))}; required exit 2 naming NOVA_RUN`);
      else cases.push('NOVA_RUN naming nothing: refused by name');

      // The remote command, on an upload with no `.git`: `bun` is a stand-in that records its calls and, on
      // `run selftest`, what `git ls-files` lists — the call the cli suite died on.
      const upload = join(work, 'upload');
      const fakeBin = join(work, 'bin');
      mkdirSync(upload, { recursive: true });
      mkdirSync(fakeBin, { recursive: true });
      writeFileSync(join(upload, 'sent.txt'), 'x\n');
      writeFileSync(join(fakeBin, 'bun'), `#!/bin/sh\necho "$*" >> '${join(work, 'bun.calls')}'\nif [ "$2" = selftest ]; then git ls-files > '${join(work, 'listed')}'; exit 5; fi\n`);
      chmodSync(join(fakeBin, 'bun'), 0o755);
      const remote = spawnSync('bash', ['-c', VERIFY_NOVA_REMOTE], { cwd: upload, encoding: 'utf8', env: { ...process.env, PATH: `${fakeBin}${delimiter}${process.env.PATH ?? ''}`, GIT_CONFIG_GLOBAL: '/dev/null' } });
      const calls = existsSync(join(work, 'bun.calls')) ? readFileSync(join(work, 'bun.calls'), 'utf8').trimEnd().split('\n') : [];
      const listed = existsSync(join(work, 'listed')) ? readFileSync(join(work, 'listed'), 'utf8').trimEnd().split('\n') : [];
      if (remote.status !== 5 || calls.join('\n') !== 'run fetch-examples\nrun selftest' || listed.join('\n') !== 'sent.txt') {
        probes.push(`the remote command on an upload with no .git: exit ${String(remote.status)}, bun called ${JSON.stringify(calls)}, git ls-files listed ${JSON.stringify(listed)}; required exit 5 (the selftest's), fetch-examples then selftest, and ["sent.txt"] — ${remote.stderr.trim().slice(0, 200)}`);
      } else cases.push("the remote command on an upload with no .git: git ls-files lists what was sent, fetch-examples runs before selftest, and the selftest's exit 5 is the job's");
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
    say('CUR130_VERIFY_NOVA_PREPARES_THE_UPLOAD_AND_REFUSES_A_JOB_WITH_NO_LABEL_OWNER_OR_SESSION_BEFORE_SENDING_IT', probes.length === 0,
      probeDetail(probes.length === 0, probes, `${cases.length} reading(s): ${cases.join('; ')}`),
      'issue #1474: the pool uploads a tree with no .git and no examples/, so the full selftest is sent through a hand that prepares both; a job the pool would refuse after the upload is refused here before it');
  }

  // CUR137 — the remote command's throwaway index over an upload that leaves out a path the checkout tracks,
  // and a failure of each of its steps, which must stop the job by name before the selftest (issue #1722).
  {
    const probes: string[] = [];
    const cases: string[] = [];
    const work = mkdtempSync(join(harnessTemp(), 'rigc-verify-nova-index-'));
    try {
      const realGit = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
      const bin = join(work, 'bin');
      mkdirSync(bin, { recursive: true });
      // `bun` records its calls and, on `run selftest`, what `git ls-files` lists, then exits 5.
      const calls = join(work, 'bun.calls');
      const listed = join(work, 'listed');
      writeFileSync(join(bin, 'bun'), `#!/bin/sh\necho "$*" >> '${calls}'\nif [ "$2" = selftest ]; then git ls-files > '${listed}'; exit 5; fi\n`);
      chmodSync(join(bin, 'bun'), 0o755);
      const gitEnv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
      const lines = (path: string): string[] => (existsSync(path) ? readFileSync(path, 'utf8').trimEnd().split('\n').filter((l) => l !== '') : []);
      const remote = (upload: string, path: string): { status: number | null; stderr: string; calls: string[]; listed: string[] } => {
        rmSync(calls, { force: true });
        rmSync(listed, { force: true });
        const r = spawnSync('bash', ['-c', VERIFY_NOVA_REMOTE], { cwd: upload, encoding: 'utf8', env: { ...gitEnv, PATH: `${path}${delimiter}${process.env.PATH ?? ''}` } });
        return { status: r.status, stderr: r.stderr, calls: lines(calls), listed: lines(listed) };
      };
      if (realGit === '') probes.push('no git on PATH, so there is nothing this case can measure');
      else {
        // The plant: a checkout tracking `vote/drive.mjs` through a negated ignore rule beside `vote/*`, and an
        // upload of it that leaves that path out, as the pool's upload does with the repository's own
        // `films/two-keypose/vote/drive.mjs`.
        const checkout = join(work, 'checkout');
        mkdirSync(join(checkout, 'vote'), { recursive: true });
        const ignore = '/vote/*\n!/vote/drive.mjs\n';
        writeFileSync(join(checkout, '.gitignore'), ignore);
        writeFileSync(join(checkout, 'kept.txt'), 'x\n');
        writeFileSync(join(checkout, 'vote', 'drive.mjs'), 'x\n');
        writeFileSync(join(checkout, 'vote', 'run.log'), 'x\n');
        spawnSync('sh', ['-c', 'git init -q && git add -A && git -c user.name=t -c user.email=t@invalid commit -q -m t'], { cwd: checkout, env: gitEnv });
        const tracked = spawnSync('git', ['ls-files'], { cwd: checkout, encoding: 'utf8', env: gitEnv }).stdout.trimEnd().split('\n');
        const upload = join(work, 'upload');
        mkdirSync(join(upload, 'vote'), { recursive: true });
        writeFileSync(join(upload, '.gitignore'), ignore);
        writeFileSync(join(upload, 'kept.txt'), 'x\n');
        const sent = ['.gitignore', 'kept.txt'];
        const left = tracked.filter((p) => !sent.includes(p));
        if (left.join('\n') !== 'vote/drive.mjs') probes.push(`the plant is not the case: the checkout tracks ${JSON.stringify(tracked)}, so the upload leaves out ${JSON.stringify(left)}; required exactly ["vote/drive.mjs"]`);
        else {
          const r = remote(upload, bin);
          if (r.status !== 5 || r.calls.join('\n') !== 'run fetch-examples\nrun selftest' || r.listed.join('\n') !== sent.join('\n')) {
            probes.push(`an upload leaving out the tracked vote/drive.mjs: exit ${String(r.status)}, bun called ${JSON.stringify(r.calls)}, git ls-files listed ${JSON.stringify(r.listed)}; required exit 5 (the selftest's), fetch-examples then selftest, and ${JSON.stringify(sent)} — ${r.stderr.trim().slice(0, 200)}`);
          } else cases.push('an upload leaving out the tracked vote/drive.mjs: the index lists the 2 paths sent and the selftest is reached');
        }

        // Each step failing in turn, planted by a `git` that refuses that one subcommand and runs the real
        // one otherwise; then an upload with nothing in it, whose empty index fails `git commit` for real.
        for (const step of ['init', 'add', 'commit'] as const) {
          const planted = join(work, `git-${step}`);
          mkdirSync(planted, { recursive: true });
          writeFileSync(join(planted, 'git'), `#!/bin/sh\nfor a in "$@"; do if [ "$a" = ${step} ]; then echo "planted: git ${step} refused" >&2; exit 7; fi; done\nexec '${realGit}' "$@"\n`);
          chmodSync(join(planted, 'git'), 0o755);
          const fresh = join(work, `upload-${step}`);
          mkdirSync(fresh, { recursive: true });
          writeFileSync(join(fresh, 'kept.txt'), 'x\n');
          const name = step === 'add' ? 'git add -A' : `git ${step}`;
          const r = remote(fresh, `${planted}${delimiter}${bin}`);
          const said = `verify:nova: preparing the throwaway Git index: ${name} exited 7, 0 required; selftest was not started`;
          if (r.status !== 2 || r.calls.length !== 0 || !r.stderr.includes(said)) probes.push(`${name} failing: exit ${String(r.status)}, bun called ${JSON.stringify(r.calls)}, stderr ${JSON.stringify(r.stderr.trim().slice(0, 240))}; required exit 2 before fetch-examples and selftest, saying ${JSON.stringify(said)}`);
          else cases.push(`${name} failing: exit 2 naming the step, neither fetch-examples nor selftest run`);
        }
        const empty = join(work, 'upload-empty');
        mkdirSync(empty, { recursive: true });
        const r = remote(empty, bin);
        const said = 'verify:nova: preparing the throwaway Git index: git commit exited 1, 0 required; selftest was not started';
        if (r.status !== 2 || r.calls.length !== 0 || !r.stderr.includes(said)) probes.push(`an empty upload: exit ${String(r.status)}, bun called ${JSON.stringify(r.calls)}, stderr ${JSON.stringify(r.stderr.trim().slice(0, 240))}; required exit 2 before the selftest, saying ${JSON.stringify(said)}`);
        else cases.push('an empty upload: the empty index fails git commit, exit 2 naming it, the selftest not run');
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
    say('CUR137_VERIFY_NOVA_INDEXES_WHAT_WAS_SENT_AND_STOPS_BY_NAME_BEFORE_THE_SELFTEST_WHEN_INDEXING_FAILS', probes.length === 0,
      probeDetail(probes.length === 0, probes, `${cases.length} reading(s): ${cases.join('; ')}`),
      'issue #1722: an index built from the paths the checkout tracks aborts on one the upload leaves out, and a failed step inside `git init && git add -A && git commit` did not stop `set -e`, so the selftest ran over an empty index and the harness fault came back as a red CLI97');
  }

  // Issue #1499: exercise the actual CLI before the upload boundary. Only the
  // network is substituted, by a child preload, so an offline selftest neither
  // downloads a runtime nor depends on today's GitHub availability.
  {
    const probes: string[] = [];
    const cases: string[] = [];
    const work = mkdtempSync(join(harnessTemp(), 'rigc-nova-bun-'));
    const version = '1.2.0'; // Published release; old enough to have no API asset digest.
    const asset = 'bun-linux-x64-baseline.zip';
    const url = `https://github.com/oven-sh/bun/releases/download/bun-v${version}/${asset}`;
    const sha256 = createHash('sha256').update('archive').digest('hex');
    try {
      const marker = join(work, 'runner.json');
      const requests = join(work, 'requests.jsonl');
      const runner = join(work, 'runner');
      const recorder = join(work, 'record.js');
      const preload = join(work, 'network.js');
      // Bun 1.2.0's -e argv contains [eval] and consumes the first forwarded
      // argument; a file has the ordinary argv shape on both supported lines.
      writeFileSync(recorder, `await Bun.write(${JSON.stringify(marker)}, JSON.stringify(process.argv.slice(2))); process.exit(3);\n`);
      writeFileSync(runner, `#!/bin/sh\nexec '${process.execPath}' '${recorder}' "$@"\n`);
      chmodSync(runner, 0o755);
      writeFileSync(preload, `
        import { appendFileSync } from 'node:fs';
        globalThis.fetch = async (url, init) => {
          appendFileSync(${JSON.stringify(requests)}, JSON.stringify([url, init.method]) + '\\n');
          const mode = process.env.NOVA_BUN_CONTROL;
          if (mode === 'offline') throw new Error('network unavailable');
          if (mode === 'unknown' || (mode === 'archive-404' && init.method === 'HEAD')) return new Response('', { status: 404 });
          const row = ${JSON.stringify(`${sha256}  ${asset}\n`)};
          const text = mode === 'missing' ? '' : mode === 'duplicate' ? row + row : mode === 'bad-hash' ? 'bad  ${asset}\\n' : row;
          return new Response(text);
        };
      `);
      const full = ['--label', '#1499 chosen Bun', '--owner', 'a squad', '--session', 'a-session-id'];
      const hand = (extra: string[], mode = 'ok'): { status: number | null; stderr: string; args: string[] | null; requests: string[][] } => {
        rmSync(marker, { force: true }); rmSync(requests, { force: true });
        const r = spawnSync(process.execPath, ['--preload', preload, join(root, 'scripts', 'verify_nova.ts'), ...full, ...extra], {
          cwd: work, encoding: 'utf8', env: { ...process.env, NOVA_RUN: runner, NOVA_BUN_CONTROL: mode },
        });
        return { status: r.status, stderr: r.stderr, args: existsSync(marker) ? JSON.parse(readFileSync(marker, 'utf8')) as string[] : null,
          requests: existsSync(requests) ? readFileSync(requests, 'utf8').trim().split('\n').map((s) => JSON.parse(s) as string[]) : [] };
      };
      const plain = hand([], 'offline');
      if (plain.status !== 3 || plain.requests.length !== 0 || plain.args?.join('\n') !== [...full, '--', 'bash', '-c', VERIFY_NOVA_REMOTE].join('\n')) probes.push(`default changed: ${JSON.stringify(plain)}`);
      else cases.push('default: byte-identical command, no release fetch, runner exit propagated');
      const pinned = verifyNovaRemote({ version, url, sha256 });
      const chosen = hand(['--bun', version]);
      const expectedRequests = [[url.replace(asset, 'SHASUMS256.txt'), 'GET'], [url, 'HEAD']];
      if (chosen.status !== 3 || chosen.args?.join('\n') !== [...full, '--', 'bash', '-c', pinned].join('\n') || JSON.stringify(chosen.requests) !== JSON.stringify(expectedRequests)) probes.push(`chosen version lost before the runner: ${JSON.stringify(chosen)}`);
      else cases.push('exact release manifest and archive checked before runner; pinned URL/digest and version reach job');
      for (const extra of [['--bun'], ['--bun', '--owner'], ['--bun', version, '--bun', version], ...['', ' ', 'latest', 'v1.2.0', '1.2', '01.2.0', '1.2.0-canary', '1.2.0;echo bad', '1.2.0\n'].map((v) => ['--bun', v])]) {
        const r = hand(extra);
        if (r.status !== 2 || r.args !== null || r.requests.length !== 0 || !r.stderr.startsWith('verify:nova: --bun')) probes.push(`malformed ${JSON.stringify(extra)} was not refused before fetch/upload: ${JSON.stringify(r)}`);
        else cases.push(`${JSON.stringify(extra)}: named refusal before fetch/upload`);
      }
      for (const [mode, value, text] of [
        ['unknown', '9999.0.0', 'HTTP 404'], ['missing', version, '0 row(s)'], ['duplicate', version, '2 row(s)'],
        ['bad-hash', version, 'no unambiguous valid checksum'], ['archive-404', version, 'HTTP 404'], ['offline', version, 'network unavailable'],
      ]) {
        const r = hand(['--bun', value], mode);
        if (r.status !== 2 || r.args !== null || !r.stderr.includes(`--bun "${value}"`) || !r.stderr.includes(text) || r.requests.length !== (mode === 'archive-404' ? 2 : 1)) probes.push(`${mode} was not refused by name before upload: ${JSON.stringify(r)}`);
        else cases.push(`${mode}: named refusal before upload`);
      }

      // Run the generated shell too: real SHA-256 reading, transport/extraction
      // stubs, and two Buns. The old PATH's Bun must never run. No git is needed
      // here: the upload already has a .git marker (CUR130 covers its absence).
      const bin = join(work, 'bin'); const tmp = join(work, 'temp'); const calls = join(work, 'calls');
      mkdirSync(bin); mkdirSync(tmp); writeFileSync(join(work, '.git'), 'prepared\n');
      const executable = (name: string, body: string): void => { const file = join(bin, name); writeFileSync(file, `#!/bin/sh\n${body}\n`); chmodSync(file, 0o755); };
      executable('uname', 'if [ "$1" = -s ]; then echo Linux; else echo x86_64; fi');
      executable('curl', 'if [ "$NOVA_BUN_CONTROL" = transport ]; then exit 22; fi; while [ "$1" != -o ]; do shift; done; printf archive > "$2"');
      executable('python3', `if [ "$NOVA_BUN_CONTROL" = extract ]; then exit 1; fi\nmkdir -p "$3/bun-linux-x64-baseline"\ncat > "$3/bun-linux-x64-baseline/bun" <<'BUN'\n#!/bin/sh\nif [ "$1" = --version ]; then if [ "$NOVA_BUN_CONTROL" = wrong ]; then echo 1.4.4; else echo 1.2.0; fi; exit 0; fi\nprintf '%s\\n' "$*" >> '${calls}'\nif [ "$2" = selftest ]; then exit 5; fi\nBUN\nchmod +x "$3/bun-linux-x64-baseline/bun"`);
      executable('bun', `echo fallback >> '${calls}'; exit 99`);
      // Portable checksum reader for the shell control, doing real hashing in
      // the Bun running the suite; Nova uses its installed sha256sum.
      executable('sha256sum', `exec '${process.execPath}' -e 'import {createHash} from "node:crypto"; const line = await Bun.stdin.text(); const [want, file] = line.trim().split(/\\s+/); process.exit(createHash("sha256").update(new Uint8Array(await Bun.file(file).arrayBuffer())).digest("hex") === want ? 0 : 1)'`);
      for (const mode of ['ok', 'corrupt', 'wrong', 'transport', 'extract']) {
        rmSync(calls, { force: true });
        const command = mode === 'corrupt' ? verifyNovaRemote({ version, url, sha256: '0'.repeat(64) }) : pinned;
        const r = spawnSync('bash', ['-c', command], { cwd: work, encoding: 'utf8', env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`, TMPDIR: tmp, NOVA_BUN_CONTROL: mode } });
        const read = existsSync(calls) ? readFileSync(calls, 'utf8') : '';
        const ok = mode === 'ok'
          ? r.status === 5 && r.stdout === 'verify:nova: Bun 1.2.0\n' && read === 'run fetch-examples\nrun selftest\n'
          : r.status === 2 && read === '' && r.stderr.includes('--bun 1.2.0');
        if (!ok || readdirSync(tmp).length !== 0) probes.push(`remote ${mode}: exit ${String(r.status)}, stdout ${JSON.stringify(r.stdout)}, stderr ${JSON.stringify(r.stderr)}, calls ${JSON.stringify(read)}, temporary files ${JSON.stringify(readdirSync(tmp))}`);
        else cases.push(`remote ${mode}: ${mode === 'ok' ? 'first line names selected Bun, both commands use it, selftest exit preserved' : 'refused before selftest'}; private runtime cleaned`);
      }
    } finally { rmSync(work, { recursive: true, force: true }); }
    say('CUR134_VERIFY_NOVA_PINS_BUN_AND_REFUSES_UNFETCHABLE_VERSIONS_BEFORE_UPLOAD', probes.length === 0,
      probeDetail(probes.length === 0, probes, `${cases.length} readings: ${cases.join('; ')}`),
      'issue #1499: a version-shaped string is not evidence of a fetchable release; the actual release checksum and archive must be resolved before the upload, and the downloaded bytes and runtime checked before the full selftest');
  }
}
