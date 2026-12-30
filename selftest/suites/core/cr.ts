import { seededRandom } from '../../support/seeded-draws.ts';
import { type SolverRules } from '../../../src/core/constraints.ts';
import { type runCc } from './cc.ts';
import { type Obj, type CoreContext } from './context.ts';
import { type runCoSetup } from './co-setup.ts';
import { type runCk } from './ck.ts';
import { type runCd } from './cd.ts';
import { type runClAfterCorpus } from './cl.ts';
import { type runCcUnposed } from './cc-unposed.ts';
import { type runCq } from './cq.ts';
import { type runCp } from './cp.ts';
import { runConstraints } from './cr/constraints.ts';
import { runOracle } from './cr/oracle.ts';
import { runPhysicsAndCurves } from './cr/physics-and-curves.ts';
import { runSliders } from './cr/sliders.ts';
import { runPaths } from './cr/paths.ts';
import { runTimelines } from './cr/timelines.ts';
import { rawComparison } from './cr/comparison.ts';

export function runCr(
  constraints: ReturnType<typeof runCc>,
  context: CoreContext,
  setup: ReturnType<typeof runCoSetup>,
  physics: ReturnType<typeof runCk>,
  deform: ReturnType<typeof runCd>,
  clips: ReturnType<typeof runClAfterCorpus>,
  readers: ReturnType<typeof runCcUnposed>,
  sliders: ReturnType<typeof runCq>,
  paths: ReturnType<typeof runCp>,
) {
  const comparison = rawComparison(constraints);
  runConstraints(constraints, context, comparison);
  runOracle(context, setup);
  runPhysicsAndCurves(constraints, context, setup, physics, deform, clips);
  runSliders(constraints, context, deform, clips, sliders);
  runPaths(constraints, context, clips, paths);
  runTimelines(constraints, context, physics, deform, clips, sliders, paths);

  const { RAW_ONE } = comparison;
  const { constraintCompare, within, constraintPair, skewed, pickOf, amplify } = constraints;
  const { localReaders } = readers;
  // ===========================================================================
  // The raw gate's remaining HOLEs closed (issue #966's second cut, #959, #380)
  // — band CW. Each population is compared against spine-core under --raw at
  // tolerance 0 (every bone row, or by `Object.is` where a bone is collapsed
  // and compare would leave it out), and each rule the dump decided is
  // planted back to the reading before it (`SolverRules`, or a record
  // rewrite), which must turn the same population red.
  // ===========================================================================
  /** A read-back probe in one inherit mode: `readBackProbe`'s world edit then a translation of nothing on the parent, with the edited bone's six local values read onto posed readers. */
  const readBackIn = (mode: string) => (rnd: () => number): { spine: string; model: string } => {
    const R = within(rnd);
    const pick = pickOf(rnd);
    const p = skewed(rnd, { name: 'p', parent: 'root', x: R(-30, 30), y: R(-30, 30), rotation: R(-180, 180) });
    const x = skewed(rnd, { name: 'x', parent: 'p', x: R(-30, 30), y: R(-30, 30), rotation: R(-180, 180), inherit: mode });
    const s: Obj = { name: 's', parent: 'root', x: R(-30, 30), y: R(-30, 30), rotation: R(-180, 180), scaleX: R(0.5, 1.5), scaleY: R(0.5, 1.5) };
    const prop = pick(['rotate', 'scaleX', 'scaleY', 'shearY', 'x']);
    const edit: Obj = { type: 'transform', name: 'edit', bones: ['x'], source: 's', properties: { [prop]: { to: { [prop]: {} } } }, mixScaleY: 1 };
    const nudge: Obj = { type: 'transform', name: 'nudge', bones: ['p'], source: 'root', additive: true, properties: { x: { to: { x: {} } } } };
    const rd = localReaders(['x']);
    return constraintPair([{ name: 'root' }, p, x, ...amplify('x'), s, ...rd.bones], [edit, nudge, ...rd.constraints]);
  };
  /** A read-back population in `modes`, raw, and the same probes with `plant`: how many read exact each way, the first misses named. */
  const readBackRun = (modes: readonly string[], n: number, seed: number, plant: Partial<SolverRules>): { exact: number; plantedExact: number; misses: string[] } => {
    const rnd = seededRandom(seed);
    const pick = pickOf(rnd);
    let exact = 0;
    let plantedExact = 0;
    const misses: string[] = [];
    for (let i = 0; i < n; i++) {
      const pair = readBackIn(pick(modes))(rnd);
      const c = constraintCompare(pair, RAW_ONE);
      if (c.identical) exact++;
      else if (misses.length < 3) misses.push(`probe ${i}: ${c.first}`);
      if (constraintCompare(pair, RAW_ONE, { solver: plant }).identical) plantedExact++;
    }
    return { exact, plantedExact, misses };
  };

  return { readBackRun, RAW_ONE };
}
