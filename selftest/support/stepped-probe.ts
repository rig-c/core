import type { ProbeDirs } from './probe-refusal.ts';
import { type Frame, posableFromText, sampleAnimation } from '../../src/render.ts';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import type { Options } from './legacy-fixtures.ts';
import { compile } from '../../src/compile.ts';

/**
 * Compile the probe and STEP it through spine-core at one rate, as a player does.
 *
 * The gate cannot answer "is this key on the sample it was written for": it reads
 * the emitted numbers, and a key time that is a millionth of a second too large is
 * a perfectly good number. Only sampling the animation the way a runtime samples it
 * — `AnimationState.update` at a fixed step, which is exactly `sampleAnimation` —
 * puts the emitted time and the sample time on the same line.
 */
function stepProbe(
  dirs: ProbeDirs,
  motion: Record<string, unknown>,
  animation: string,
  fps: number,
): Frame[] {
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
  const opts: Options = { rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir };
  const result = compile(opts);
  // The atlas names its pages relative to `outDir`, so the loader resolves them
  // back to the probe's own PNGs without anything having been written.
  const posable = posableFromText(result.skeletonText, result.atlasText, opts.outDir);
  return sampleAnimation(posable.data, animation, fps);
}

export { stepProbe };
