import type { Plate } from '../../../tools/plate.ts';
import { hypot2 } from '../../numeric.ts';
import type { Level, Samples } from '../pixels.ts';
import type { PoseTraceStep } from '../types.ts';
import { normaliseDegrees, type Candidate } from './candidate.ts';
import { residualAt } from './scoring.ts';

/**
 * Pattern search on all four degrees of freedom: probe, move to the best
 * improvement, and halve the steps when none of them improves.
 *
 * Cheaper than a local grid by an order of magnitude and it is the same answer —
 * the objective is smooth at this range, and the coarse scan has already done the
 * part a local method cannot (finding the right hill).
 */
export function polish(
  level: Level,
  plate: Plate,
  s: Samples,
  start: Candidate,
  step: { translate: number; rotate: number; scale: number },
  floor: { translate: number; rotate: number; scale: number },
  smooth: boolean,
  /** The scale window the report declares. A polish that walked outside it would report a scale nobody searched. */
  bounds: { min: number; max: number },
  /**
   * The rotation window the report declares, held for exactly the reason above.
   *
   * ⚠️ This argument did not exist until issue #719, and the sentence over
   * `bounds` was the whole argument for it the entire time: a polish free to
   * walk outside the window reports an answer nobody searched, and the window is
   * a field a caller is entitled to read as a promise. `src/chainfit.ts` had
   * already written that argument out for its own hinge — *"for the same reason
   * `pose`'s polish clamps its scale"* — while this file, the one it was citing,
   * clamped one of its two windows. Measured on a rotation window of `-5,5`: the
   * ladder walked its two endpoints and the report came back with 28.1°, 121.3°
   * and −122.3°.
   *
   * A full turn contains every angle, so it is left unclamped and the rotation
   * may wrap — which is what the default window is, and why nothing about a
   * default run moves.
   */
  rotationBounds: { min: number; max: number; wraps: boolean },
  /** Scale factors tried from the point the steps converged on; a better one restarts the polish there. */
  escapes: readonly number[],
  /** An instrument's record of where the polish started and the moves it accepted; the search never reads it. */
  path?: { start: number; steps: PoseTraceStep[] },
): Candidate {
  const clamp = (v: number): number => Math.min(bounds.max, Math.max(bounds.min, v));
  const hold = (v: number): number =>
    rotationBounds.wraps ? v : Math.min(rotationBounds.max, Math.max(rotationBounds.min, v));
  let cur: Candidate = { ...start, residual: residualAt(level, plate, s, start, smooth) };
  if (path !== undefined) path.start = cur.residual;
  let dt = step.translate;
  let dr = step.rotate;
  let ds = step.scale;
  for (let guard = 0; guard < 200; guard++) {
    if (dt <= floor.translate && dr <= floor.rotate && ds <= floor.scale) {
      let jump = cur;
      for (const f of escapes) {
        const scale = clamp(cur.scale * f);
        if (scale === cur.scale) continue;
        const refit = polish(
          level,
          plate,
          s,
          { ...cur, scale },
          { translate: step.translate, rotate: 0, scale: 0 },
          { translate: floor.translate, rotate: 0, scale: 0 },
          smooth,
          bounds,
          rotationBounds,
          [],
        );
        if (refit.residual < jump.residual) jump = refit;
      }
      if (jump === cur) break;
      path?.steps.push({ residual: jump.residual, translate: dt, rotate: dr, scale: jump.scale / cur.scale - 1, clamped: false, escape: true });
      cur = jump;
      dt = step.translate;
      dr = step.rotate;
      ds = step.scale;
      continue;
    }
    const probes: Candidate[] = [];
    const push = (cand: Omit<Candidate, 'residual'>): void => {
      probes.push({ ...cand, residual: residualAt(level, plate, s, { ...cand, residual: 0 }, smooth) });
    };
    if (dt > floor.translate) {
      for (const [ox, oy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ]) {
        push({ cx: cur.cx + ox * dt, cy: cur.cy + oy * dt, rotDeg: cur.rotDeg, scale: cur.scale });
      }
    }
    if (dr > floor.rotate) {
      push({ cx: cur.cx, cy: cur.cy, rotDeg: hold(cur.rotDeg + dr), scale: cur.scale });
      push({ cx: cur.cx, cy: cur.cy, rotDeg: hold(cur.rotDeg - dr), scale: cur.scale });
    }
    if (ds > floor.scale) {
      push({ cx: cur.cx, cy: cur.cy, rotDeg: cur.rotDeg, scale: clamp(cur.scale * (1 + ds)) });
      push({ cx: cur.cx, cy: cur.cy, rotDeg: cur.rotDeg, scale: clamp(cur.scale * (1 - ds)) });
    }
    let best = cur;
    for (const p of probes) if (p.residual < best.residual) best = p;
    if (best === cur) {
      dt /= 2;
      dr /= 2;
      ds /= 2;
      continue;
    }
    if (path !== undefined) {
      const clamped =
        (best.scale !== cur.scale && best.scale !== cur.scale * (1 + ds) && best.scale !== cur.scale * (1 - ds)) ||
        (best.rotDeg !== cur.rotDeg && best.rotDeg !== cur.rotDeg + dr && best.rotDeg !== cur.rotDeg - dr);
      path.steps.push({ residual: best.residual, translate: dt, rotate: dr, scale: ds, clamped, escape: false });
    }
    cur = best;
  }
  return cur;
}

/** Candidates that walked to one optimum, collapsed to the best of them. Input must be sorted. */
export function dedupe(sorted: Candidate[], within: number, degrees: number, scaleRatio: number): Candidate[] {
  const out: Candidate[] = [];
  for (const cand of sorted) {
    const same = out.some(
      (o) =>
        hypot2(o.cx - cand.cx, o.cy - cand.cy) <= within &&
        Math.abs(normaliseDegrees(o.rotDeg - cand.rotDeg)) <= degrees &&
        Math.abs(Math.log(o.scale / cand.scale)) <= Math.log(scaleRatio),
    );
    if (!same) out.push(cand);
  }
  return out;
}
