import type { Options } from './legacy-fixtures.ts';
import type { ProbeDirs } from './probe-refusal.ts';
import { validate, threadedModel } from './supplier-journal.ts';
import { compile } from '../../src/compile.ts';
import type { ValidateProfile } from '../../src/validate.ts';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Compile one motion spec against the probe rig and gate the result.
 *
 * ⚠️ The profile is a parameter and it matters. Under `spine` the renderer-policy
 * assertions do not run AT ALL — they are reported on a third channel,
 * `profileSkipped`, which is neither a pass nor a skip — so a control that wants
 * to see one of them SKIP has to ask for the profile that runs it. Reading
 * `skipped` alone under the wrong profile produces a confident, wrong answer.
 */
function gateProbe(
  dirs: ProbeDirs,
  motion: Record<string, unknown>,
  profile: ValidateProfile = 'spine',
): ReturnType<typeof validate> {
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
  const opts: Options = { rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir };
  const result = compile(opts);
  return validate({
    skeletonText: result.skeletonText,
    atlasText: result.atlasText,
    atlasDir: opts.outDir,
    declaredDurations: result.declaredDurations,
    modelText: threadedModel(result, result.atlasText),
    rig: result.rig,
    profile,
  });
}

export { gateProbe };
