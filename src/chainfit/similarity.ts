import { hypot2 } from '../numeric.ts';

/** Anchored descendants an inward determination needs. Four unknowns, two each. */
export const INWARD_MIN_DETERMINANTS = 2;

export const DEG = Math.PI / 180;

/** A bone's placement in the frame's own pixels. */
export interface BonePlace {
  x: number;
  y: number;
  /** Screen degrees, positive clockwise — the bone's world rotation, y-flipped. */
  rotDeg: number;
  /** Frame pixels per bone unit. */
  unit: number;
}

/**
 * A point in a bone's own local space, y already negated — the `(a, b)` of the
 * inward solve, and the coordinates `applyBoneLocal(place, a, -b)` maps to frame
 * pixels.
 *
 * ⭐ Why the negation is carried in the type rather than done at each call. In
 * these coordinates a bone's placement acts LINEARLY:
 *
 *     X = x + p·a − q·b        p = unit · cos(rotDeg)
 *     Y = y + q·a + p·b        q = unit · sin(rotDeg)
 *
 * Four unknowns — `x`, `y`, `p`, `q` — appearing linearly, which is the whole
 * reason the inward step has a closed form instead of a search. `unit` and
 * `rotDeg` come back out as `hypot(p, q)` and `atan2(q, p)`.
 */
export interface BoneLocal {
  a: number;
  b: number;
}

/** One equation pair for the inward solve: a local point and where it landed. */
export interface InwardPoint {
  local: BoneLocal;
  X: number;
  Y: number;
}

/**
 * The four numbers a bone's placement is, from two or more anchored descendants.
 *
 * ⭐ Least squares in closed form, because the model is linear in the unknowns
 * (see `BoneLocal`) — so there is no window to search, no basin to miss and no
 * tolerance to state. With exactly two points it fits them EXACTLY; with more it
 * is the similarity that minimises the summed squared pivot error, and what it
 * leaves over is `disagreementPx`.
 *
 * `null` where the points cannot fix a similarity at all: every local point at the
 * same place, so no direction exists to read a rotation from.
 */
export function solveFromDescendants(points: InwardPoint[]): BonePlace | null {
  const n = points.length;
  if (n < INWARD_MIN_DETERMINANTS) return null;
  let ma = 0;
  let mb = 0;
  let mX = 0;
  let mY = 0;
  for (const pt of points) {
    ma += pt.local.a;
    mb += pt.local.b;
    mX += pt.X;
    mY += pt.Y;
  }
  ma /= n;
  mb /= n;
  mX /= n;
  mY /= n;
  let spread = 0;
  let dotp = 0;
  let dotq = 0;
  for (const pt of points) {
    const a = pt.local.a - ma;
    const b = pt.local.b - mb;
    const X = pt.X - mX;
    const Y = pt.Y - mY;
    spread += a * a + b * b;
    dotp += a * X + b * Y;
    dotq += a * Y - b * X;
  }
  if (!(spread > 1e-12)) return null;
  const p = dotp / spread;
  const q = dotq / spread;
  const unit = hypot2(p, q);
  if (!(unit > 1e-9)) return null;
  return {
    x: mX - p * ma + q * mb,
    y: mY - q * ma - p * mb,
    rotDeg: Math.atan2(q, p) / DEG,
    unit,
  };
}
