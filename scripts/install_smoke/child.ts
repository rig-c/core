import { spawnSync, type SpawnSyncReturns } from 'node:child_process';

type ChildResult = Pick<SpawnSyncReturns<string>, 'status' | 'signal' | 'error' | 'stdout' | 'stderr'>;

export interface Ran extends ChildResult {
  /** stdout, stderr and the spawn's own error, in that order — what a step prints when it reports. */
  out: string;
  /**
   * The two streams on their own, for a step that asserts on what was written where (issue #1457). ⚠️ Not `out`:
   * Bun 1.2.0's `spawnSync` hands back an `error` whose message is the child's stderr whenever a child exits
   * non-zero having written to it (measured: `node -e` writing one line to stderr and exiting 2 — Bun 1.4.2 sets no
   * `error`), so on Bun 1.2.0 (then the declared minimum) `out` carries that stderr twice.
   */
  stdout: string;
  stderr: string;
}

type Env = Record<string, string | undefined>;
export type RunCommand = typeof run;
export type RecordChild = (json: string) => void;

// The generated exports probe uses these same two formatters. Keep them
// self-contained so the printed source runs inside the install.
export function childFailureJson(ran: ChildResult, command: string, args: string[], cwd: string, probe?: string): string | null {
  if (ran.status === 0 && ran.signal === null && ran.error === undefined) return null;
  const error = ran.error;
  return JSON.stringify({
    command,
    args,
    cwd,
    probe,
    status: ran.status,
    signal: ran.signal,
    error: error === undefined ? null : { ...error, name: error.name, message: error.message, stack: error.stack },
    stdoutTail: (ran.stdout ?? '').slice(-2000),
    stderrTail: (ran.stderr ?? '').slice(-2000),
  });
}

export function childExit({ status, signal }: Pick<ChildResult, 'status' | 'signal'>): string {
  if (status !== null) return 'exited ' + status;
  if (signal !== null) return 'was killed by ' + signal;
  return 'returned no exit status';
}

export function succeeded(ran: ChildResult): boolean {
  return ran.status === 0 && ran.signal === null && ran.error === undefined;
}

// Installers can leave a complete-looking package behind after a failed lifecycle script.
// Keep the original missing-file diagnostic when the output really is absent.
export function installProblem(ran: Ran, filesPresent: boolean, required: string): string | null {
  if (!filesPresent) return `${childExit(ran)} and left no ${required}`;
  return succeeded(ran) ? null : `${childExit(ran)} despite writing ${required}`;
}

export function caseCommandRunner(record: RecordChild): RunCommand {
  return (cmd, args, cwd, env) => {
    const ran = run(cmd, args, cwd, env);
    const failure = childFailureJson(ran, cmd, args, cwd);
    if (failure !== null) record(failure);
    return ran;
  };
}

/** One argument of a cmd.exe command line: wrapped in double quotes, with a double quote inside it doubled. */
const cmdQuoted = (arg: string): string => `"${arg.replace(/"/g, '""')}"`;

/** A variable read the way Windows reads it, whatever case the environment spells its name in. */
const envValue = (env: Env, name: string): string | undefined => env[Object.keys(env).find((key) => key.toUpperCase() === name.toUpperCase()) ?? name];

/**
 * Run a command and collect what it printed.
 *
 * 🪟 A batch file on Windows — `node_modules\.bin\rigc.cmd`, which is the shim
 * npm writes there — is refused by `spawnSync` without a shell: `spawnSync
 * …\rigc.cmd EINVAL` on the first Windows run (issue #1214), the hardening
 * Node shipped for CVE-2024-27980, which Bun's `node:child_process` matches.
 * So a command whose name ends in `.cmd` or `.bat` runs as Node's own
 * `shell: true` does on Windows — `cmd.exe /d /s /c "<line>"`, verbatim — with
 * the line built here, every word in double quotes, so an install path with
 * spaces, non-ASCII or a quote in it reaches the batch file as one argument.
 * Inside quotes cmd.exe still expands `%NAME%`; no path the smoke builds has a
 * `%` in it. A bare `npm` is not routed this way: it carries no extension for
 * the refusal to read, and that run measured `npm pack` and `npm install`
 * working when spawned bare.
 */
export function run(cmd: string, args: string[], cwd: string, env?: Env): Ran {
  const environment = env ?? process.env;
  const batch = process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd);
  const options = { cwd, env: environment, encoding: 'utf8' as const, maxBuffer: 64 * 1024 * 1024 };
  const r = batch
    ? spawnSync(envValue(environment, 'ComSpec') ?? 'cmd.exe', ['/d', '/s', '/c', `"${[cmd, ...args].map(cmdQuoted).join(' ')}"`], { ...options, windowsVerbatimArguments: true })
    : spawnSync(cmd, args, options);
  const stdout = typeof r.stdout === 'string' ? r.stdout : '';
  const stderr = typeof r.stderr === 'string' ? r.stderr : '';
  const failed = r.error === undefined ? '' : `\n${r.error.message}`;
  return { status: r.status, signal: r.signal, error: r.error, out: `${stdout}${stderr}${failed}`, stdout, stderr };
}

/**
 * Where a command lives, or null — used to say "bun is not on PATH" by name rather than as a stack trace.
 *
 * ⚠️ `command -v` is a POSIX shell builtin, and `shell: true` on Windows is
 * cmd.exe, which has no `command`: every prerequisite read as absent and the
 * run stopped at its first line (issue #1214). `where` is cmd's own lookup; it
 * lists every match, one per line, so the first is the one taken.
 */
export function onPath(cmd: string, record?: RecordChild): string | null {
  const windows = process.platform === 'win32';
  const command = windows ? 'where' : 'command';
  const args = windows ? [cmd] : ['-v', cmd];
  const r = spawnSync(command, args, { encoding: 'utf8', shell: !windows });
  if (record !== undefined) {
    const failure = childFailureJson(r, command, args, process.cwd());
    if (failure !== null) record(failure);
  }
  if (!succeeded(r)) return null;
  const found = typeof r.stdout === 'string' ? (r.stdout.trim().split(/\r?\n/)[0] ?? '').trim() : '';
  return found === '' ? null : found;
}

/** The file name a `bun` on PATH has on this platform. */
export const BUN_BINARY = process.platform === 'win32' ? 'bun.exe' : 'bun';
