import { spawnSync } from 'node:child_process';
import { ROOT } from './root.ts';

/** The oracle's command in a child process, as a caller runs it. */
function runOracle(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, ['tools/pose_oracle.ts', ...args], { cwd: ROOT, encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

export { runOracle };
