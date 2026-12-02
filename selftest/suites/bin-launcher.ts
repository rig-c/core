import { ROOT } from '../support/root.ts';
import { join, delimiter } from 'node:path';
import { existsSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { firstOnPath } from '../support/binary-on-path.ts';
import { spawnSync } from 'node:child_process';
import { reportCase } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import { harnessTemp } from '../support/harness-temp.ts';

const LAUNCHER = join(ROOT, 'bin', 'rigc.cjs');

/** The current PATH with every directory that has a `bun` executable removed. */
function pathWithoutBun(): string {
  return (process.env.PATH ?? '')
    .split(delimiter)
    .filter((dir) => dir !== '' && !existsSync(join(dir, 'bun')))
    .join(delimiter);
}

/** Run the packaged launcher (bin/rigc.cjs) under a real `node`, as npm's own shim would. */
function runLauncher(args: string[], pathOverride?: string): { status: number | null; stdout: string; stderr: string } {
  const nodeDir = firstOnPath('node');
  if (nodeDir === null) throw new Error('runLauncher needs a `node` binary on PATH — call sites must check firstOnPath first');
  const result = spawnSync(join(nodeDir, 'node'), [LAUNCHER, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: pathOverride === undefined ? process.env : { ...process.env, PATH: pathOverride },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** Returns null (and prints why) when there is no `node` on PATH to run the launcher under. */
function runLauncherSuite(): number | null {
  console.log('\n── bin launcher (subprocess: node bin/rigc.cjs …) ──');
  if (firstOnPath('node') === null) {
    console.log('  INFO  no `node` binary found on PATH, so the launcher suite was skipped.');
    console.log('        bin/rigc.cjs is the thing npm installs and Node is the thing it is meant to run');
    console.log('        under — this run cannot exercise it without one.');
    return null;
  }

  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  {
    const launcher = runLauncher(['--version']);
    const direct = runCli(['--version']);
    say(
      'BIN01_LAUNCHER_MATCHES_DIRECT_INVOCATION_FOR_VERSION',
      launcher.status === direct.status && launcher.stdout === direct.stdout,
      `launcher exit=${String(launcher.status)} stdout=${JSON.stringify(launcher.stdout.trim())}; ` +
        `direct exit=${String(direct.status)} stdout=${JSON.stringify(direct.stdout.trim())}`,
      'npm installs bin/rigc.cjs, never cli.ts directly — a caller asking for the version must not be able to tell',
    );
  }

  {
    const launcher = runLauncher(['init']);
    const direct = runCli(['init']);
    say(
      'BIN02_LAUNCHER_MATCHES_DIRECT_INVOCATION_FOR_UNKNOWN_COMMAND',
      launcher.status === direct.status && launcher.stdout === direct.stdout && launcher.stderr === direct.stderr,
      `launcher exit=${String(launcher.status)}; direct exit=${String(direct.status)}`,
      'the hand-off has to carry argv, stdout, stderr AND the exit code through unchanged — not just the happy path',
    );
  }

  {
    const { status, stdout, stderr } = runLauncher(['--version'], pathWithoutBun());
    say(
      'BIN03_MISSING_BUN_EXPLAINS_ITSELF_AT_THE_FAILURE_POINT',
      status !== 0 && status !== null && stdout === '' && stderr.includes('https://bun.sh'),
      // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). Exactly one of
      // the four terms went unread and its three siblings are already on the
      // line: the message has to reach the FAILURE point, which means stderr
      // and an empty stdout, and planted with the hint written to BOTH streams
      // this printed `exit=1 stderr="rigc runs on Bun…"` and said nothing at
      // all about the stream that had just gained it.
      `exit=${String(status)} stdout=${JSON.stringify(stdout)} (the launcher writes none of this to stdout) ` +
        `stderr=${JSON.stringify(stderr.trim())}`,
      'installing on a Bun-less machine used to fail as a bare `env: bun: No such file or directory` with no ' +
        'hint why — issue #220',
    );
  }

  // Issue #1488: the bin run under Bun rather than node. `bun bin/rigc.cjs` is a
  // real way in — the file is plain CommonJS — and under Bun 1.2.0 (then the
  // declared minimum), `spawnSync` sets `error` on every child that exits non-zero
  // ({ code: <the status>, errno: -1 }), so a launcher that read `error` before
  // `status` answered the CLI's own refusal with "could not launch bun" and exit
  // 1. The Bun that runs this file (CI's, current) does not set it, so on its own
  // it cannot see that order at all: the old launcher was measured exit 2 under
  // it. `BIN05` therefore runs the bin with a preload that gives `spawnSync`
  // 1.2.0's shape, and holds the old order planted back red under it — 1.2.0
  // itself was measured by hand, not here.
  const refusal = runCli(['build']);
  const underBun = (launcher: string, preload?: string): { status: number | null; stderr: string } => {
    const ran = spawnSync(process.execPath, [...(preload === undefined ? [] : ['--preload', preload]), launcher, 'build'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    return { status: ran.status, stderr: ran.stderr };
  };
  const ownRefusal = (got: { status: number | null; stderr: string }): boolean =>
    got.status === 2 && got.stderr === refusal.stderr && !got.stderr.includes('could not launch');
  const shown = (got: { status: number | null; stderr: string }): string =>
    `exit=${String(got.status)} last stderr line=${JSON.stringify(got.stderr.trim().split('\n').at(-1) ?? '')}`;

  {
    const got = underBun(LAUNCHER);
    say(
      'BIN04_UNDER_BUN_A_REFUSING_COMMAND_KEEPS_THE_CLIS_OWN_EXIT_AND_MESSAGE',
      refusal.status === 2 && ownRefusal(got),
      `bun bin/rigc.cjs build: ${shown(got)}; bun cli.ts build: exit=${String(refusal.status)}`,
      'a refusal handed through the launcher has to arrive as the refusal, not as a launch failure — issue #1488',
    );
  }

  {
    const work = mkdtempSync(join(harnessTemp(), 'rigc-bin-order-'));
    const shim = join(work, 'bun120_spawnsync.cjs');
    writeFileSync(
      shim,
      "const cp = require('node:child_process');\n" +
        'const real = cp.spawnSync;\n' +
        'cp.spawnSync = function (...a) {\n' +
        '  const r = real.apply(this, a);\n' +
        "  if (typeof r.status === 'number' && r.status !== 0 && !r.error) r.error = Object.assign(new Error(''), { code: r.status, errno: -1 });\n" +
        '  return r;\n' +
        '};\n',
    );
    // The plant is the shipped file with the old order put back: `error` read
    // before anything else. Its root is pinned to this checkout so it can sit in
    // the temp dir and still hand off to the same cli.ts.
    const source = readFileSync(LAUNCHER, 'utf8');
    const rootLine = "const root = path.join(__dirname, '..');";
    const decision = 'const launched = ';
    const planted = join(work, 'rigc.cjs');
    const plantable = source.split(rootLine).length === 2 && source.split(decision).length === 2;
    writeFileSync(
      planted,
      source
        .replace(rootLine, () => `const root = ${JSON.stringify(ROOT)};`)
        .replace(
          decision,
          () =>
            'if (result.error) {\n' +
            "  if (result.error.code === 'ENOENT') process.stderr.write('rigc runs on Bun, which was not found on PATH — install it from https://bun.sh\\n');\n" +
            '  else process.stderr.write(`rigc: could not launch bun: ${result.error.message}\\n`);\n' +
            '  process.exit(1);\n}\n' +
            decision,
        ),
    );
    const real = underBun(LAUNCHER, shim);
    const plant = underBun(planted, shim);
    say(
      'BIN05_UNDER_BUN_120S_SPAWNSYNC_THE_STATUS_IS_READ_BEFORE_ERROR_AND_THE_OLD_ORDER_PLANTED_BACK_IS_RED',
      plantable && ownRefusal(real) && !ownRefusal(plant) && plant.status === 1 && plant.stderr.includes('could not launch bun'),
      `shipped bin: ${shown(real)}; error-first plant: ${shown(plant)}` +
        (plantable ? '' : ' — the plant could not be placed: the root line or the decision line is not in bin/rigc.cjs exactly once'),
      'Bun 1.2.0 sets `error` beside a status on every non-zero exit; reading it first turned the CLI\'s exit 2 ' +
        'into "could not launch bun" and exit 1 — issue #1488',
    );
  }

  return bad;
}

export { runLauncherSuite };
