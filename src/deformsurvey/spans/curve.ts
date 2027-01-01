import type { SurveyDeformTimeline } from '../../deformstructure.ts';
import { CoreInputError } from '../../core/index/schema.ts';
import type { DeformSpan, DeformSpanCurve } from '../types.ts';
import type { Interval } from './intervals.ts';

/** One straight piece of the curve the runtime reads a span's fraction off. */
export interface CurveLeg {
  t0: number;
  /** Earliest time the runtime reaches this leg after testing its predecessors. */
  activeFrom: number;
  p0: number;
  t1: number;
  p1: number;
}

/**
 * The runtime's own interpolation fraction over one span, as a polyline in
 * `(time, fraction)`.
 *
 * ⭐ **The points the runtime stores, not the cubic.**
 * `DeformTimeline.getCurvePercent` evaluates a bezier by walking the points the
 * parser sampled into its curve storage and interpolating *linearly* between
 * them — so the polyline below is not an approximation of what the runtime does,
 * it is what the runtime does. A curve that overshoots (a fraction below 0 or
 * above 1, which the format allows and `back`-style easings produce) is therefore
 * inside this rather than assumed away. Which reader supplies the points is the
 * structure's (`SurveyCurve`, issue #1019): spine-core's reads that storage
 * (`curveStorage`); the model document's computes the same nine from the key's
 * handles with the core's deform curve (`../../deformstructure.ts`), measured equal
 * point for point on every corpus Bézier.
 */
export function curveLegs(
  timeline: SurveyDeformTimeline,
  frame: number,
  named: Pick<DeformSpan, 'animation' | 'skin' | 'slot' | 'placeholder'>,
): { kind: DeformSpanCurve; legs: CurveLeg[] } {
  const t0 = timeline.frames[frame];
  const t1 = timeline.frames[frame + 1];
  if (!Number.isFinite(t0) || !Number.isFinite(t1)) {
    throw new CoreInputError(`${spanName(named, frame)} has non-finite deform span times (${t0}, ${t1}); expected finite key times`);
  }
  const curve = timeline.curve(frame);
  // STEPPED: `getCurvePercent` returns a flat 0 across the whole span, so the
  // runtime holds the earlier key's geometry and interpolates nothing.
  if (curve.kind === 'stepped') return { kind: 'stepped', legs: [{ t0, activeFrom: t0, p0: 0, t1, p1: 0 }] };
  if (curve.kind === 'linear') return { kind: 'linear', legs: [{ t0, activeFrom: t0, p0: 0, t1, p1: 1 }] };
  // BEZIER: nine sampled points are stored; the runtime ramps into the first
  // from (t0, 0) and out of the last to (t1, 1), which is the two legs added
  // either side.
  const points = curve.points;
  const legs: CurveLeg[] = [];
  let x = t0;
  let y = 0;
  let activeFrom = t0;
  for (let i = 0; i < BEZIER_POINTS * 2; i += 2) {
    const nextX = points[i];
    const nextY = points[i + 1];
    // A non-finite time can leave no span to probe. A fraction that produces
    // a non-finite pose is reported by measurePosed at the pose it reached.
    if (!Number.isFinite(nextX)) {
      throw new CoreInputError(
        `${spanName(named, frame)} has non-finite deform Bézier sample ${i / 2 + 1} time ${nextX}; expected a finite sample time`,
      );
    }
    // The runtime searches in storage order. A leg can only win after all
    // earlier sample times have been passed. With backtracking or repeated
    // times this can hide a whole leg, or leave only its end reachable.
    if (nextX > activeFrom) legs.push({ t0: x, activeFrom, p0: y, t1: nextX, p1: nextY });
    activeFrom = Math.max(activeFrom, nextX);
    x = nextX;
    y = nextY;
  }
  if (t1 > activeFrom) legs.push({ t0: x, activeFrom, p0: y, t1, p1: 1 });
  return { kind: 'bezier', legs };
}

function spanName(named: Pick<DeformSpan, 'animation' | 'skin' | 'slot' | 'placeholder'>, frame: number): string {
  return `animation "${named.animation}" skin "${named.skin}" slot "${named.slot}" attachment "${named.placeholder}" keys ${frame}–${frame + 1}`;
}

/** Points `CurveTimeline.setBezier` stores per curve — `BEZIER_SIZE / 2`. */
export const BEZIER_POINTS = 9;

/** Bounds on the fractions used to solve for reversals, overshoot included. */
export function reachedFractions(legs: readonly CurveLeg[]): Interval {
  let lo = Infinity;
  let hi = -Infinity;
  for (const leg of legs) {
    lo = Math.min(lo, leg.p0, leg.p1);
    hi = Math.max(hi, leg.p0, leg.p1);
  }
  return { lo, hi };
}

/**
 * The times at which the curve's fraction is inside `window`, as intervals.
 *
 * Every leg is straight, so each contributes one interval and the answer is
 * exact. The value may reverse across legs, yielding more than one interval.
 */
export function timesAtFractions(legs: readonly CurveLeg[], window: Interval): Interval[] {
  const out: Interval[] = [];
  for (const leg of legs) {
    if (leg.p0 === leg.p1) {
      if (leg.p0 >= window.lo && leg.p0 <= window.hi) out.push({ lo: leg.activeFrom, hi: leg.t1 });
      continue;
    }
    const at = (p: number): number => leg.t0 + ((leg.t1 - leg.t0) * (p - leg.p0)) / (leg.p1 - leg.p0);
    const a = at(window.lo);
    const b = at(window.hi);
    const lo = Math.max(leg.activeFrom, Math.min(a, b));
    const hi = Math.min(leg.t1, Math.max(a, b));
    if (hi >= lo) out.push({ lo, hi });
  }
  return out;
}

/** The fraction the curve is at, at one time. */
export function fractionAt(legs: readonly CurveLeg[], time: number): number {
  for (const leg of legs) {
    if (time < leg.activeFrom || time > leg.t1) continue;
    if (leg.t1 === leg.t0) return leg.p0;
    return leg.p0 + ((leg.p1 - leg.p0) * (time - leg.t0)) / (leg.t1 - leg.t0);
  }
  return legs[legs.length - 1].p1;
}
