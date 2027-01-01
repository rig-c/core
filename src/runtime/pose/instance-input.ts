import { RuntimeInputError } from '../model.ts';
import { checkPhysicsPhase } from './physics-state.ts';

export function poseClock(options: { readonly clock?: (dt: number) => number }): ((dt: number) => number) | undefined {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new RuntimeInputError('RuntimePose: options must be an object');
  }
  const clock = options.clock;
  if (clock !== undefined && typeof clock !== 'function') throw new RuntimeInputError('RuntimePose: clock must be a function');
  return clock;
}

export function checkRestoreTimes(trackTime: number, animationTime: number): void {
  if (!Number.isFinite(trackTime)) throw new RuntimeInputError(`restore: track time ${trackTime} is not finite`);
  if (!Number.isFinite(animationTime)) throw new RuntimeInputError(`restore: animation time ${animationTime} is not finite`);
}

export function checkApplyInputs(t: number, delta: number, physics: unknown): void {
  if (!Number.isFinite(t)) throw new RuntimeInputError(`apply: the time ${t} is not finite`);
  if (!Number.isFinite(delta) || delta < 0) throw new RuntimeInputError(`apply: physics delta ${delta} is not finite and at or above 0`);
  checkPhysicsPhase('apply', physics);
}

export function checkStepDelta(dt: number): void {
  if (!Number.isFinite(dt) || dt < 0) throw new RuntimeInputError(`step: delta ${dt} is not finite and at or above 0`);
}

export function checkStepClock(moved: number): void {
  if (!Number.isFinite(moved) || moved < 0) throw new RuntimeInputError(`step: physics clock moved by ${moved}, not finite and at or above 0`);
}

export function advanceTrackTime(time: number, dt: number): number {
  const trackTime = time + dt;
  if (!Number.isFinite(trackTime)) throw new RuntimeInputError(`step: track time ${time} plus delta ${dt} is not finite`);
  return trackTime;
}

export function checkResetTarget(at: unknown): void {
  if (at !== 'setup' && at !== 'animation') {
    throw new RuntimeInputError(`resetPhysics: target ${String(at)} must be "setup" or "animation"`);
  }
}
