import { compile } from '../../src/compile.ts';
import type { ValidateProfile } from '../../src/validate.ts';
import type { Options } from './legacy-fixtures.ts';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ProbeDirs } from './probe-refusal.ts';
import { type ModelTwin, validate, threadedModel } from './supplier-journal.ts';

/**
 * Compile the probe, then break the emitted skeleton and gate THAT.
 *
 * ⚠️ The profile is a parameter for the same reason `gateProbe`'s is, and the
 * arm it opens is the other one: the ARCHETYPE assertions — A21, A24-A26, A28-A30,
 * A39 — do not run under `spine` either, so a control aimed at one of them under
 * the default profile reads "no failure" from an assertion that never executed.
 */
function gateProbeArtifacts(
  dirs: ProbeDirs,
  motion: Record<string, unknown>,
  mutate: (skeleton: Record<string, unknown>) => void,
  profile: ValidateProfile = 'spine',
  twin?: ModelTwin,
): ReturnType<typeof validate> {
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
  const opts: Options = { rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir };
  const result = compile(opts);
  const skeleton = JSON.parse(result.skeletonText) as Record<string, unknown>;
  mutate(skeleton);
  return validate({
    skeletonText: `${JSON.stringify(skeleton, null, 2)}\n`,
    atlasText: result.atlasText,
    atlasDir: opts.outDir,
    declaredDurations: result.declaredDurations,
    modelText: threadedModel(result, result.atlasText),
    rig: result.rig,
    profile,
  }, twin);
}

export { gateProbeArtifacts };
