import { physicsClockStep } from '../render_core.ts';

/** Check the walk before the runtime applies or visits any pose. */
export function animationTiming(
  name: string,
  fps: number,
  count: number,
  times: readonly number[] | undefined,
  clockSteps: readonly number[] | undefined,
): (index: number) => readonly [track: number, physics: number] {
  const who = `animation ${JSON.stringify(name)}`;
  if (!Number.isFinite(fps) || fps <= 0) {
    throw new Error(`${who} fps is ${fps}, expected a finite positive rate`);
  }
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error(`${who} count is ${count}, expected a non-negative safe integer`);
  }
  const step = 1 / fps;
  if (times === undefined && !Number.isFinite(step)) {
    throw new Error(`${who} at ${fps} fps has step ${step}, expected a finite step`);
  }
  if (times !== undefined) {
    if (times.length !== count + 1) {
      throw new Error(`${who} times has ${times.length} entries, expected ${count + 1}`);
    }
    if (times[0] !== 0) {
      throw new Error(`${who} times[0] is ${times[0]}, expected 0`);
    }
  }
  if (clockSteps !== undefined && clockSteps.length !== count) {
    throw new Error(`${who} clockSteps has ${clockSteps.length} entries, expected ${count}`);
  }

  // Keep each clock's original step arithmetic and apply the lead to physics only.
  if (times === undefined && clockSteps === undefined) {
    const clock = physicsClockStep(step);
    if (count > 0 && !Number.isFinite(clock * count)) {
      throw new Error(`${who} physics clock is non-finite over ${count} steps at ${fps} fps`);
    }
    const timing = [step, clock] as const;
    return () => timing;
  }

  const timingAt = (i: number): readonly [number, number] => {
    const delta = times === undefined ? step : times[i] - times[i - 1];
    return [delta, physicsClockStep(clockSteps === undefined ? delta : clockSteps[i - 1])];
  };
  let clock = 0;
  for (let i = 1; i <= count; i++) {
    if (times !== undefined && (!Number.isFinite(times[i]) || times[i] <= times[i - 1])) {
      throw new Error(`${who} times[${i}] is ${times[i]}, expected a finite time greater than ${times[i - 1]}`);
    }
    if (clockSteps !== undefined && (!Number.isFinite(clockSteps[i - 1]) || clockSteps[i - 1] < 0)) {
      throw new Error(`${who} clockSteps[${i - 1}] is ${clockSteps[i - 1]}, expected a finite non-negative step`);
    }
    clock += timingAt(i)[1];
    if (!Number.isFinite(clock)) {
      throw new Error(`${who} physics clock is non-finite at step ${i}`);
    }
  }
  return timingAt;
}
