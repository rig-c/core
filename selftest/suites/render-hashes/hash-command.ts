import { ROOT } from '../../support/root.ts';
import { spawnSync } from 'node:child_process';

export interface ParallelUnit {
  argv: readonly string[];
  cwd: string;
  maxBuffer?: number;
}

export type UnitResult = ReturnType<typeof runRenderHashes>;
export type RunInParallel = (units: readonly ParallelUnit[], jobs?: number) => UnitResult[];

/** The output a `render_hashes.ts` run may hand back, sequential or through `inParallel`. */
export const RENDER_HASHES_MAX_BUFFER = 64 * 1024 * 1024;

/** The render-hashes command in a child process, as a caller runs it. */
export function runRenderHashes(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, ['tools/render_hashes.ts', ...args], { cwd: ROOT, encoding: 'utf8', maxBuffer: RENDER_HASHES_MAX_BUFFER });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}
