import { spawnSync } from 'node:child_process';
import { ROOT } from './root.ts';

/** Run `bun cli.ts <args>` as a real subprocess, from the repository root. */
export function runCli(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, ['cli.ts', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}
