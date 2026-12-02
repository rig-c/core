import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile, CompileError } from '../../src/compile.ts';

export interface ProbeDirs {
  dir: string;
  rigPath: string;
  outDir: string;
}

/** The message a compile was refused with, or null if it went through. */
export function refusal(dirs: ProbeDirs, motion: Record<string, unknown>): string | null {
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
  try {
    compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    return null;
  } catch (err) {
    return err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
  }
}
