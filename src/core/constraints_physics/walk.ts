import type { CoreConstraintRecord } from '../constraints/records.ts';
import { CoreInputError } from '../index/schema.ts';
import { physicsActive, type CorePhysicsRecord } from './records.ts';
import { EVERY_GLOBAL_PHYSICS, posedPhysics, unnamedPhysicsTargets, type CorePhysicsTimeline } from './timelines.ts';
import { physicsState, resetPhysicsState, type PhysicsStepContext } from './state.ts';

/**
 * One step's constraint records: every physics record posed by the
 * animation's physics timelines at `t` (`posedPhysics`), and each constraint
 * a `reset` key resets reset now — while the animation is applied, before
 * the skeleton's clock moves to this step (`before` is the clock it reads;
 * the header's *reset*). `../animation.ts` calls it for every step of the walk.
 */
export function stepPhysicsRecords(records: readonly CoreConstraintRecord[], keyed: readonly CorePhysicsTimeline[], t: number, active: ReadonlySet<string>, ctx: PhysicsStepContext, before: number): CoreConstraintRecord[] {
  const physics = records.filter((r): r is CorePhysicsRecord => r.kind === 'physics');
  const posed = posedPhysics(physics, keyed, t, ctx.last, (r) => physicsActive(r, active), {}, ctx.loop === true && t < ctx.last);
  ctx.last = t;
  ctx.setupRecords = new Map(physics.map((r) => [r.name, r]));
  ctx.keyedNow = new Set(keyed.flatMap((tl) => (tl.kind === 'reset' ? [] : (tl.name === EVERY_GLOBAL_PHYSICS ? unnamedPhysicsTargets(physics, tl.kind, (r) => physicsActive(r, active)).map((r) => r.name) : [tl.name]).map((n) => `${n}/${tl.kind === 'mass' ? 'massInverse' : tl.kind}`))));
  for (const name of posed.reset) resetPhysicsState(physicsState(ctx, name), before);
  return records.map((r) => (r.kind === 'physics' ? (posed.records.get(r.name) as CorePhysicsRecord) : r));
}

/** Step to each successive sample time, finishing with the sample itself. */
export function scheduleSamples(n: number, dt: number, timeAt: (i: number) => number): number[][] {
  if (!Number.isFinite(dt) || dt <= 0) throw new CoreInputError(`physics step schedule: dt is ${dt}, expected a finite number greater than 0`);
  const out: number[][] = [];
  let now = 0;
  for (let i = 0; i < n; i++) {
    const t = timeAt(i);
    const from = now;
    const steps: number[] = [];
    for (let k = 1; from + k * dt < t; k++) steps.push(from + k * dt);
    if (steps.length > 0) now = steps[steps.length - 1];
    if (t > now) {
      steps.push(t);
      now = t;
    }
    out.push(steps);
  }
  return out;
}
