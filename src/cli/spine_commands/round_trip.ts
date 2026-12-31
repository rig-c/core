import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { compile } from '../../compile.ts';
import { reportLines, validate } from '../../validate.ts';
import { spelledDir } from '../../written_path.ts';
import { type BuildGate, modelTextBeside, readProfile, resolveBuild, resolveCut, runBuild, spinePairOf } from '../shared.ts';

/**
 * `cli.ts build`'s gate (issue #1060, `BuildGate`): the round trip through
 * spine-core and every named assertion — the gate `build` has always run,
 * with the arguments it has always been handed, and the same lines.
 */
export const ROUND_TRIP_GATE: BuildGate = {
  supplier: 'round-trip',
  heading: (profile) => `  ..    validate (spine-core round trip + machine assertions, profile ${profile})`,
  run: ({ result, atlasText, atlasDir, modelText, reEmit, profile }) => {
    const report = validate({
      skeletonText: result.skeletonText,
      atlasText,
      atlasDir,
      declaredDurations: result.declaredDurations,
      modelText,
      reEmit,
      rig: result.rig,
      profile,
    });
    for (const line of reportLines(report)) console.log(line);
    console.log(
      `  ..    ${Object.entries(report.stats)
        .map(([k, v]) => `${k}=${v}`)
        .join(' ')}`,
    );
    return { report, here: null };
  },
  look: (outDir) => `rigc: look at it: rigc preview --candidate ${outDir}`,
};

export function cmdBuild(flags: Record<string, string>, now?: () => string, sourceDateEpoch?: string): void {
  runBuild(flags, ROUND_TRIP_GATE, null, now, sourceDateEpoch);
}

export function cmdValidate(flags: Record<string, string>, positional: string[]): void {
  // A bare directory validates what is on disk. Naming the cut as well lets the
  // gate re-derive the declared durations and the structural expectations, which
  // a directory alone cannot supply — and the report says which it had.
  const named = flags.cut !== undefined || flags.rig !== undefined;
  const profile = readProfile(flags);
  const derivedOpts = named ? resolveCut(flags, 'validate').opts : null;
  // Both files there before the first line, from the one statement of a build (issue #1046): a directory without them
  // read the skeleton unguarded and died on an ENOENT and a stack.
  const { skeletonPath, atlasPath } = spinePairOf(resolveBuild(derivedOpts ? derivedOpts.outDir : (positional[0] ?? '.'), flags.atlas));
  console.log(`rigc validate ${skeletonPath}`);
  console.log(`  ..    atlas ${atlasPath}`);
  const skeletonText = readFileSync(skeletonPath, 'utf8');
  const atlasText = readFileSync(atlasPath, 'utf8');
  const derived = derivedOpts ? compile(derivedOpts) : null;

  const modelText = modelTextBeside(skeletonPath, skeletonText);
  const report = validate({
    skeletonText,
    atlasText,
    atlasDir: spelledDir(dirname(atlasPath)),
    declaredDurations: derived?.declaredDurations,
    rig: derived?.rig,
    ...(modelText === undefined ? {} : { modelText }),
    profile,
  });
  for (const line of reportLines(report)) console.log(line);
  if (report.failures.length > 0) {
    console.error(`rigc: ${report.failures.length} assertion(s) failed`);
    process.exit(1);
  }
  console.log('rigc: green');
}
