import { mkdirSync, readdirSync, rmSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { childExit, run, succeeded } from './child.ts';

/** Minutes the registry is given to serve a version, when no `--wait` says otherwise. */
export const DEFAULT_WAIT_MINUTES = 15;

/**
 * Sleep on this thread.
 *
 * The script is synchronous end to end — one case after another, each one a
 * `spawnSync` — and a poll is no reason to make it otherwise. `Atomics.wait` is
 * the sleep that needs no child process and no event loop.
 */
function sleepMs(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** `2m 37s`, so an elapsed time reads against the table in RELEASING.md without arithmetic. */
export function elapsedText(ms: number): string {
  const whole = Math.round(ms / 1000);
  return `${Math.floor(whole / 60)}m ${String(whole % 60).padStart(2, '0')}s`;
}

/** How long to wait before the attempt after this one: 5 s, 10 s, 20 s, then 30 s for the rest of the wait. */
function backoffMs(attempt: number): number {
  return Math.min(5000 * 2 ** (attempt - 1), 30000);
}

export interface RegistryWait {
  served: boolean;
  attempts: number;
  ms: number;
  /** The last thing npm said, so a network that is down is not reported as a version that is late. */
  last: string;
  /** Which piece the registry was still missing when the wait ended — `null` once both arrived. */
  missing: 'packument' | 'tarball' | null;
  /** The attempt the packument first answered on, and when; `null` if it never did. */
  packument: { attempt: number; ms: number } | null;
  /** `dist.tarball` as the packument named it, or '' before it answered. */
  tarballUrl: string;
  /** The tarball the wait fetched, which is what every case installs; '' unless `served`. */
  tgz: string;
}

/**
 * The line npm names a failure on, and not the last line it printed: the last
 * one is the path to a debug log, which says nothing about whether this was a
 * 404 or a network that is down.
 */
function npmSaid(out: string): string {
  const said = out
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !/A complete log of this run/.test(line));
  return said.find((line) => /\berror code\b/.test(line)) ?? said[0] ?? '';
}

/**
 * Ask the registry for a version — its packument, then the tarball behind it —
 * until both answer or the wait runs out.
 *
 * ⚠️ Every attempt is announced with its elapsed time and with the piece that
 * is still missing. The step this replaced printed six identical lines and then
 * somebody else's `E404`, so a reader had no way to tell a 60-second wait from
 * a 6-minute one without reading the timestamps in the log gutter — and the
 * version after it ended on the packument, which is half of what a case needs.
 *
 * 🔒 The tarball half is `npm pack` rather than a `HEAD` on `dist.tarball`:
 * the pack is the fetch a case makes — the registry and credentials npm is
 * configured with, its cache, its integrity check against the packument — and
 * a URL probed from here would be none of those. `--loglevel=error` rather
 * than `--silent`, because `--silent` prints nothing at all when the pack
 * fails (measured: v1.1.0's fault line ended in an empty string where npm's
 * `E404` should have been).
 */
export function waitForRegistry(spec: string, minutes: number, cwd: string, into: string): RegistryWait {
  const started = Date.now();
  const deadline = started + Math.round(minutes * 60_000);
  let attempts = 0;
  let last = '';
  let missing: 'packument' | 'tarball' = 'packument';
  let packument: { attempt: number; ms: number } | null = null;
  let tarballUrl = '';
  const outcome = (served: boolean, tgz: string): RegistryWait => ({
    served,
    attempts,
    ms: Date.now() - started,
    last,
    missing: served ? null : missing,
    packument,
    tarballUrl,
    tgz,
  });
  for (;;) {
    attempts += 1;
    const asked = run('npm', ['view', spec, 'dist.tarball', '--prefer-online'], cwd);
    if (!succeeded(asked)) {
      missing = 'packument';
      last = npmSaid(asked.out);
    } else {
      if (packument === null) packument = { attempt: attempts, ms: Date.now() - started };
      tarballUrl = asked.stdout.trim().split('\n').pop()?.trim() ?? '';
      // A fresh directory per attempt, so a tarball left by an earlier one can
      // never be counted as this one's bytes.
      rmSync(into, { recursive: true, force: true });
      mkdirSync(into, { recursive: true });
      const fetched = run('npm', ['pack', spec, '--pack-destination', into, '--prefer-online', '--loglevel=error'], cwd);
      const tarballs = readdirSync(into).filter((f) => f.endsWith('.tgz'));
      const file = tarballs.length === 1 ? lstatSync(join(into, tarballs[0])) : null;
      if (succeeded(fetched) && file?.isFile() && file.size > 0) return outcome(true, join(into, tarballs[0]));
      missing = 'tarball';
      last =
        !succeeded(fetched)
          ? npmSaid(fetched.out) || `npm pack ${childExit(fetched)}`
          : file !== null && !file.isFile()
            ? `npm pack left ${tarballs[0]} in ${into}, which is not a regular file`
            : `\`npm pack\` exited 0 and left ${tarballs.length} tarball(s) holding no bytes in ${into}`;
    }
    const left = deadline - Date.now();
    if (left <= 0) return outcome(false, '');
    const nap = Math.min(backoffMs(attempts), left);
    const piece =
      missing === 'packument'
        ? `the registry is not serving the packument for ${spec} yet`
        : `the registry is serving the packument for ${spec} but not its tarball yet (${tarballUrl || 'no dist.tarball named'})`;
    console.log(
      `  ${piece} — attempt ${attempts}, ${elapsedText(Date.now() - started)} into a ` +
        `${minutes} min wait; asking again in ${Math.round(nap / 1000)}s`,
    );
    sleepMs(nap);
  }
}
