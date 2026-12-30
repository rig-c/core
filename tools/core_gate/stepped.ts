/**
 * ## The stepped run (issue #956)
 *
 * Every row is dumped a second time by both dumpers under `--physics step
 * --dt 1/60` (`STEPPED_OPTIONS`, the oracle's default `dt`, the same nine
 * grid samples) and its `setup.bones` and `animations.bones` judged alone,
 * the `physics` parameter block with each — both phases on every run, not a
 * flag: the stepped share of a run over the nineteen tree rows measured
 * 0.56 s and 1.67 s on two runs of a shared machine, against builds that
 * take the rest of its half-minute. A row declaring a physics constraint,
 * or one whose stepped verdict is not IDENTICAL, prints the `dt` its two
 * documents state (they must state the same one, or the row is DIFF) and,
 * per animation, the steps the schedule takes to reach each sample from the
 * one before (`stepSchedule` in `src/core/constraints_physics.ts`; the first
 * sample, at 0, takes none: it is the reset pose). A stepped DIFF turns the
 * run RED, and the verdict line counts the stepped verdicts after the rest.
 */
import { readModel } from '../../src/core/index.ts';
import { type TimelinePlant } from '../../src/core/animation.ts';
import { stepSchedule } from '../../src/core/constraints_physics.ts';
import { type UvReading } from '../../src/core/uvs.ts';
import { compareDumps, coreDump, dumpSkeleton, loadOracleData, uvSourceOf, type OracleOptions, type SkinViewOf } from '../pose_oracle.ts';
import { STEPPED_OPTIONS, rawOptions } from './options.ts';
import { type SteppedRow } from './schema.ts';
import { steppedCensusOf } from './constraint-census.ts';
import { compareSelected } from '../pose_oracle/compare.ts';

/**
 * The stepped run of one build (issue #956): both dumps again under
 * `STEPPED_OPTIONS`, the setup bones and the samples' bones each judged
 * alone — the physics parameter block with them — then the whole document
 * (every block the core writes, #955's among them), the `dt` both documents
 * state, and the steps the core's schedule takes between samples.
 */
export function steppedRun(skeletonText: string, atlasText: string, skeletonPath: string, modelText: string, modelPath: string, plant: TimelinePlant, tol: { xy: number; m: number }, skin: string = STEPPED_OPTIONS.skin, uvReading?: UvReading, raw = false, view?: SkinViewOf): SteppedRow {
  const options: OracleOptions = rawOptions({ ...STEPPED_OPTIONS, skin }, raw);
  const spine = dumpSkeleton(loadOracleData(skeletonText, atlasText, skeletonPath), options);
  const doc = readModel(modelText, modelPath);
  const core = coreDump(doc, options, plant, uvSourceOf(atlasText, modelText, uvReading), view);
  const census = steppedCensusOf(modelText);
  const dt = spine.options.dt === core.options.dt ? core.options.dt : null;
  const steps = doc.animations.map((a) => ({ animation: a.name, counts: stepSchedule(STEPPED_OPTIONS.phase, a.timelines.duration, STEPPED_OPTIONS.samples, STEPPED_OPTIONS.dt as number).map((x) => x.length) }));
  if (dt === null) return { verdict: 'DIFF', why: `the two documents state dt ${spine.options.dt} and ${core.options.dt}`, dt, boneSamples: 0, steps, census };
  const skipped: string[] = [];
  let boneSamples = 0;
  for (const block of ['setup.bones', 'animations.bones'] as const) {
    const why = core.absent?.find((x) => x[0] === block)?.[1];
    if (why !== undefined) {
      skipped.push(`${block}: ${why}`);
      continue;
    }
    const alone = compareSelected(spine, core, tol, block);
    if (!alone.identical) return { verdict: 'DIFF', why: `${block}: ${alone.first}`, dt, boneSamples, steps, census };
    boneSamples += alone.boneSamples;
  }
  // Every other block the core writes under the step (issue #955's attachments, clips, draw order and events among them) compared whole; a block the core leaves out is SKIP there, not a difference.
  const whole = compareDumps(spine, core, tol);
  if (!whole.identical) return { verdict: 'DIFF', why: `the whole document: ${whole.first}`, dt, boneSamples, steps, census };
  return skipped.length === 0 ? { verdict: 'IDENTICAL', why: null, dt, boneSamples, steps, census } : { verdict: 'SKIP', why: skipped.join(' | '), dt, boneSamples, steps, census };
}
