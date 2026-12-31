import { readPhysicsRecord } from '../../src/core/constraints_physics.ts';
import { RuntimeInputError } from '../../src/runtime/model.ts';
import { freshPhysicsState, stepRuntimePhysics } from '../../src/runtime/physics.ts';
import { physicsParameter1541Cases } from '../../tools/physics_parameters_1541_cases.ts';
import { probeDetail, reportCase } from '../support/report.ts';

// ---------------------------------------------------------------------------
// live named physics parameter overrides (issue #1541)
// ---------------------------------------------------------------------------
export function runPhysicsParameters1541Suite(): number {
  console.log('\n── live named physics parameters (issue #1541) ──');
  let bad = 0;
  physicsParameter1541Cases((name, probes, detail) => {
    bad += reportCase(name, probes.length === 0, probeDetail(probes.length === 0, probes, detail),
      'issue #1541: per-instance overrides are the last parameter layer, and clear preserves physics history');
  });
  // A pending update banks the delta without integrating it. This also keeps
  // the negative controls bounded if the preflight is ever removed.
  const problems: string[] = [];
  const spring = readPhysicsRecord({ bone: 'tip', x: 1, rotate: 1 }, 'spring', 'spring', new Set(['tip']), 100, problems);
  if (!spring) throw new Error(problems.join(', '));
  const env = new Float64Array([1, 0, 0, 1]);
  const cases: [number, number, number, string][] = [
    [1e-30, 1, 1, 'must decrease'],
    [2 ** -53, 1, 1 + 3 * Number.EPSILON, 'must decrease'],
    ...[0, -1, Infinity, NaN].map((step): [number, number, number, string] => [step, 1, 1, 'step']),
    ...[Infinity, NaN].map((mass): [number, number, number, string] => [spring.step, mass, 1, 'massInverse']),
    ...[-1, NaN, Infinity].map((time): [number, number, number, string] => [spring.step, 1, time, 'delta']),
  ];
  for (const [step, massInverse, time, field] of cases) {
    const state = freshPhysicsState();
    const world = new Float64Array([1, 0, 0, 1, 0, 0]);
    try {
      stepRuntimePhysics({ ...spring, step, massInverse }, state, world, 0, 1, time, false, env);
      problems.push(`accepted step ${step}, massInverse ${massInverse}, time ${time}`);
    } catch (error) {
      if (!(error instanceof RuntimeInputError && error.message.includes('spring') && error.message.includes(field))) problems.push(String(error));
    }
    if (!state.pending || state.lastTime !== 0 || state.remaining !== 0) problems.push('refusal advanced the clock');
  }
  const state = freshPhysicsState();
  const world = new Float64Array(6);
  for (const time of [0, 0, spring.step * 2]) stepRuntimePhysics(spring, state, world, 0, 0, time, false, env);
  if (state.pending || state.remaining !== 0 || !world.every(Number.isFinite)) problems.push('zero-length control failed');
  bad += reportCase('RPF01 runtime physics preflight', problems.length === 0,
    probeDetail(problems.length === 0, problems, `${cases.length} refusals before clock mutation, zero delta and two fixed steps finite`),
    'issue #1962: each fixed step must reduce the remainder in both integration loops');
  return bad;
}
