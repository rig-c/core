import { animationTiming } from './animation-timing.ts';

export function checkedAnimationTiming(
  name: string,
  fps: number,
  count: number,
  times: readonly number[] | undefined,
  clockSteps: readonly number[] | undefined,
): ReturnType<typeof animationTiming> {
  const timingAt = animationTiming(name, fps, count, times, clockSteps);
  // Without a separate physics clock, its checked steps are at least as large
  // as the track's. An override can keep physics finite while the track overflows.
  if (clockSteps !== undefined) {
    let trackTime = 0;
    for (let i = 1; i <= count; i++) {
      trackTime += timingAt(i)[0];
      if (!Number.isFinite(trackTime)) {
        throw new Error(`animation ${JSON.stringify(name)} track clock is non-finite at step ${i}`);
      }
    }
  }
  return timingAt;
}

interface AnimationWalk {
  advanceTrack(delta: number): void;
  applyFrame(index: number): void;
  advancePhysics(delta: number, phase: 'reset' | 'update'): void;
  visit(index: number): void;
}

/** Frame zero applies and resets; every later frame advances both clocks in order. */
export function walkAnimation(count: number, timingAt: ReturnType<typeof animationTiming>, walk: AnimationWalk): void {
  walk.applyFrame(0);
  walk.advancePhysics(0, 'reset');
  walk.visit(0);
  for (let i = 1; i <= count; i++) {
    const [delta, clock] = timingAt(i);
    walk.advanceTrack(delta);
    walk.applyFrame(i);
    walk.advancePhysics(clock, 'update');
    walk.visit(i);
  }
}
