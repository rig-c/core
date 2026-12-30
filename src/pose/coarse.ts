import { errNearest, type Level, type Samples } from './pixels.ts';

export const DEG = Math.PI / 180;

/**
 * Every anchor cell of the coarse level, holding the best (rotation, scale) found
 * for it.
 *
 * A per-cell best rather than a global top-K, because the thing this instrument
 * must not lose is the SECOND place a part could sit — and a global top-K fills
 * up with a hundred neighbours of the single best cell before it ever reaches it.
 *
 * 📏 ONE rotation per cell, and issue #892 measured what that costs rather than
 * assuming it. Over `tools/pose_floor.ts`'s 420 trials, the coarse seed nearest
 * the truth is within 2.4 px of it and a half-turn off on 2 of the 238 found
 * trials (both a mouth at 48 px, both found anyway) and on none of the 6
 * misses; every failed trial whose nearest seed is a quarter- or half-turn off
 * but one is a flat part, and none of those 26 is a miss: each is the objective
 * preferring another placement or the truth reported and tied. MOTION.md
 * §6's post is the one case, and a second rotation per cell would not reach it:
 * at its nearest cell the upright rung scores 0.305 against the half-turn's
 * 0.168 — 1.8 times, wider than the 1.73 band `REFINE_CANDIDATES` rejected.
 * The other two levers the card named were measured on the grid and lost found
 * trials outside the ambiguity margin: re-gridding rotation at this level
 * rather than the next (238 → 236: 7 gained, 9 lost, six of them native, three
 * guns now 37–151 px off), and suppressing minima only within a rotation family
 * (238 → 231: 2 gained, 10 lost, among them the 48 px fist `PO23` holds).
 */
export interface CoarseField {
  residual: Float64Array;
  rotDeg: Float64Array;
  scale: number;
  /** Grid size, which is the LEVEL's size divided by `stride`. */
  cols: number;
  rows: number;
  /** Level pixels per grid step. */
  stride: number;
}

/**
 * One field per scale rung, and that separation is the load-bearing part.
 *
 * 🚨 A coarse level cannot compare scales. At a 4x reduction a striped torso and
 * a ringed ball are both near-uniform blobs, so the rung that scores best on one
 * is whichever fits deepest inside it — the smallest — and folding all rungs into
 * one field bakes that preference in before any level with detail gets a vote.
 * Keeping the fields apart means the coarse scan only ever answers the question it
 * CAN answer — "given this size, where and at what angle?" — and every rung sends
 * its own best guesses down to the levels that can tell them apart. Measured on
 * the fixture, folding them cost a torso its scale (0.59 against a true 1.15) and
 * cost the estimator one of two identical arms.
 */
export function coarseScan(level: Level, s: Samples, scale: number, rotations: number[], stride: number): CoarseField {
  const cols = Math.max(1, Math.ceil(level.width / stride));
  const rows = Math.max(1, Math.ceil(level.height / stride));
  const field: CoarseField = {
    residual: new Float64Array(cols * rows).fill(Infinity),
    rotDeg: new Float64Array(cols * rows),
    scale,
    cols,
    rows,
    stride,
  };
  if (s.count === 0) return field;
  const k = scale / level.reduction;
  for (const rotDeg of rotations) {
    const cos = Math.cos(rotDeg * DEG) * k;
    const sin = Math.sin(rotDeg * DEG) * k;
    const dx = new Float64Array(s.count);
    const dy = new Float64Array(s.count);
    for (let i = 0; i < s.count; i++) {
      dx[i] = s.u[i] * cos - s.v[i] * sin;
      dy[i] = s.u[i] * sin + s.v[i] * cos;
    }
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const cell = gy * cols + gx;
        // The bound is this cell's own best so far: anything that cannot beat
        // it changes nothing, so the loop may leave the moment it passes it.
        const bound = field.residual[cell] * s.weight;
        const ax = gx * stride + stride / 2;
        const ay = gy * stride + stride / 2;
        let acc = 0;
        let beaten = false;
        for (let i = 0; i < s.count; i++) {
          acc += s.w[i] * errNearest(level, ax + dx[i], ay + dy[i], s.r[i], s.g[i], s.b[i]);
          if ((i & 15) === 15 && acc >= bound) {
            beaten = true;
            break;
          }
        }
        if (beaten) continue;
        const residual = acc / s.weight;
        if (residual < field.residual[cell]) {
          field.residual[cell] = residual;
          field.rotDeg[cell] = rotDeg;
        }
      }
    }
  }
  return field;
}

/**
 * The coarse field's objective at one anchor, scale and rotation, summed in the
 * order `coarseScan` sums it and without its early exit — the trace's reading of
 * a cell, never the search's.
 */
export function coarseCellResidual(level: Level, s: Samples, scale: number, rotDeg: number, ax: number, ay: number): number {
  if (s.count === 0) return Infinity;
  const k = scale / level.reduction;
  const cos = Math.cos(rotDeg * DEG) * k;
  const sin = Math.sin(rotDeg * DEG) * k;
  let acc = 0;
  for (let i = 0; i < s.count; i++) {
    const dx = s.u[i] * cos - s.v[i] * sin;
    const dy = s.u[i] * sin + s.v[i] * cos;
    acc += s.w[i] * errNearest(level, ax + dx, ay + dy, s.r[i], s.g[i], s.b[i]);
  }
  return acc / s.weight;
}
