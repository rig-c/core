import { compile } from '../../compile.ts';
import type { DeformSurveySource } from '../../deformsurvey.ts';
import { parseMotionSpec } from '../../motion.ts';
import type { CompileResult } from '../../types.ts';
import { readJsonFile, type resolveCut } from '../shared.ts';
import { checkExplainArt, deformReportLines } from './explain_art.ts';
import { printExplainSetup, printExplainStructure } from './explain_structure.ts';
import { printExplainTimelines } from './explain_timelines.ts';

export function explainResolvedCut(
  { label, opts }: ReturnType<typeof resolveCut>,
  surveySource: 'auto' | DeformSurveySource,
  printTurns: (result: CompileResult, label: string) => void,
): void {
  console.log(`rigc explain ${label}`);
  // See the identical pair of lines in `cmdBuild` for why both paths are named
  // here rather than only the one the header's `label` happens to carry.
  console.log(`  ..    rig    ${opts.rigPath}`);
  console.log(`  ..    motion ${opts.motionPath}`);
  const result = compile(opts);
  checkExplainArt(result, opts);
  // `compile` has already parsed this file, so the read below cannot fail — but
  // it goes through the same parser rather than a cast, because the cast was the
  // last one in the repository and issue #307 was about exactly that.
  const motion = parseMotionSpec(readJsonFile(opts.motionPath), opts.motionPath);

  printExplainSetup(result, opts);
  printExplainTimelines(result, motion);

  // The `DEFORM` block goes after the timelines and before the constraints,
  // because it is a measurement OF the deform timelines printed above — the keys
  // it names are the keys the reader has just read, by the same index.
  for (const line of deformReportLines(result, new Set(result.rig.deformMayFold), surveySource, label)) console.log(line);

  if (result.physics.length) {
    console.log('\nphysics constraints (4.3 top-level `constraints` array, type per entry)');
    for (const ph of result.physics) {
      console.log(`  ${ph.name.padEnd(12)} bone=${ph.bone.padEnd(14)} components=[${ph.components.join(', ')}] mix=${ph.mix} drivesMesh=${ph.drivesMesh}`);
    }
    printTurns(result, label);
  }

  printExplainStructure(result);

  console.log('\nmix table (player config, not skeleton JSON)');
  console.log(`  default=${motion.mix?.default ?? 0} pairs=${JSON.stringify(motion.mix?.pairs ?? [])}`);
}
