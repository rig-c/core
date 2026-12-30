import { hypot2 } from '../numeric.ts';

/** Signed area of a polygon in the given (y-down) coordinates. */
export function signedArea(poly: Array<[number, number]>): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

/**
 * Turn a triangle list built ALONG `poly` — every triple carrying the
 * polygon's own winding, as an ear-clip of it or a ring strip around it does —
 * counter-clockwise in Spine world, the winding `MeshGeometry.triangles`
 * promises. `poly` is in part-local pixels, y down.
 *
 * Counter-clockwise in Spine world (y up) is a NEGATIVE shoelace area in y-down
 * pixels: the flip changes the sign of the area and not the direction the loop
 * turns as drawn. So a polygon whose y-down area is positive — clockwise on
 * screen, and therefore clockwise in Spine world — has each triangle's last two
 * corners swapped, the way `buildSegmentsLattice` does per triangle; one with a
 * negative area is already right and is returned as it came. The triangle SET
 * is unchanged either way: only the order of two indices inside a triple moves.
 *
 * The decision is the polygon's, not each triangle's, so a near-collinear ear
 * whose own sign is rounding noise is turned with its neighbours rather than
 * read on its own (issue #1236 — `contour` and `ring` emitted every triangle
 * clockwise in Spine world before this existed, under comments that derived the
 * opposite from the y flip).
 */
export function windCounterClockwiseInSpineWorld(poly: Array<[number, number]>, triangles: readonly number[]): number[] {
  const out = triangles.slice();
  if (signedArea(poly) <= 0) return out;
  for (let t = 0; t + 2 < out.length; t += 3) [out[t + 1], out[t + 2]] = [out[t + 2], out[t + 1]];
  return out;
}

/**
 * Is every hull edge visible from `center`? If not, scaling the polygon toward
 * the centre can fold the inner ring through the rim and the triangles cross —
 * a mesh that loads with no error and renders as folded meat. Better to refuse.
 */
export function isStarShaped(poly: Array<[number, number]>, center: [number, number]): boolean {
  const area = signedArea(poly);
  const [cx, cy] = center;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    const cross = (x1 - x0) * (cy - y0) - (y1 - y0) * (cx - x0);
    if (cross * area <= 0) return false;
  }
  return true;
}

/**
 * How far a mitred corner may travel, as a multiple of `margin`.
 *
 * A sharp spike's angle bisector runs away to infinity — `margin / sin(θ/2)` —
 * and an unlimited miter turns a 5-degree point into a vertex hundreds of pixels
 * off the art. Clamping the travel gives that corner a slightly cut tip instead,
 * which the coverage measurement then either accepts or refuses.
 */
export const CONTOUR_MITER_LIMIT = 4;

/**
 * The furthest a contour mesh CAN reach past the filled silhouette, in pixels,
 * derived rather than chosen.
 *
 * Three terms, and each one is a step of the build: the offset moves a vertex at
 * most `margin * CONTOUR_MITER_LIMIT` (the miter clamp is what makes that a
 * bound at all), simplification can bow an edge `tolerance` outward, and a pixel
 * whose CENTRE lands inside a triangle can sit up to one pixel from the shape's
 * true edge. So a build that exceeds this is not an author's margin being
 * generous — it is this file's arithmetic being wrong, and `buildContourMesh`
 * refuses it in those words.
 *
 * ⭐ It is a ceiling, not a forecast. The number a given part actually measures
 * is in its `ContourReport.overshoot`, which is where to read "how closely does
 * this mesh hug this art": the selftest's blob measures 3.16px against a ceiling
 * of 10.50px at the same settings.
 */
export function contourOvershootBound(margin: number, tolerance: number): number {
  return margin * CONTOUR_MITER_LIMIT + tolerance + 1;
}

/** Perpendicular distance from `p` to the segment `a`-`b`, clamped to its ends. */
export function distanceToSegment(
  p: readonly [number, number],
  a: readonly [number, number],
  b: readonly [number, number],
): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  if (len === 0) return hypot2(p[0] - a[0], p[1] - a[1]);
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len;
  t = Math.max(0, Math.min(1, t));
  return hypot2(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
}

/**
 * Douglas-Peucker over one open polyline, returning the indices it keeps.
 *
 * Iterative rather than recursive: a 4000-vertex staircase (a 1000x1000 part
 * traced on the corner lattice) recurses deeper than is comfortable, and the
 * stack version is the same algorithm with the frames written down.
 */
function simplifyRun(points: Array<[number, number]>, from: number, to: number, tolerance: number): number[] {
  const keep = new Uint8Array(to - from + 1);
  keep[0] = 1;
  keep[to - from] = 1;
  const stack: Array<[number, number]> = [[from, to]];
  while (stack.length) {
    const [lo, hi] = stack.pop()!;
    if (hi <= lo + 1) continue;
    let worst = -1;
    let worstAt = -1;
    for (let i = lo + 1; i < hi; i++) {
      const d = distanceToSegment(points[i], points[lo], points[hi]);
      if (d > worst) {
        worst = d;
        worstAt = i;
      }
    }
    if (worst <= tolerance || worstAt < 0) continue;
    keep[worstAt - from] = 1;
    stack.push([lo, worstAt], [worstAt, hi]);
  }
  const out: number[] = [];
  for (let i = 0; i < keep.length; i++) if (keep[i]) out.push(from + i);
  return out;
}

/**
 * Douglas-Peucker over a CLOSED ring.
 *
 * The algorithm is defined for a polyline with two fixed ends, and a ring has
 * none — so the ring is cut at its first vertex and at the vertex furthest from
 * it, and the two arcs are simplified independently. Cutting at the diameter
 * rather than at an arbitrary second point is what keeps the two arcs from being
 * a long one and a stub, whose simplification would then be lopsided.
 */
export function simplifyClosedPolygon(poly: Array<[number, number]>, tolerance: number): Array<[number, number]> {
  const n = poly.length;
  if (n < 4 || !(tolerance > 0)) return poly.slice();
  let far = 1;
  let farD = -1;
  for (let i = 1; i < n; i++) {
    const d = hypot2(poly[i][0] - poly[0][0], poly[i][1] - poly[0][1]);
    if (d > farD) {
      farD = d;
      far = i;
    }
  }
  const rotated = [...poly.slice(0), poly[0]]; // one open run 0..far, one far..n
  const first = simplifyRun(rotated, 0, far, tolerance);
  const second = simplifyRun(rotated, far, n, tolerance);
  const out: Array<[number, number]> = [];
  for (const i of first) out.push(poly[i]);
  for (const i of second.slice(1, second.length - 1)) out.push(poly[i % n]);
  return out;
}

/**
 * Push a simple polygon out along its own vertex bisectors.
 *
 * ⭐ The traced outline runs on the corner lattice, so it already encloses every
 * art pixel WHOLE and a margin of 0 clips nothing. What the margin is actually
 * for is the simplification: Douglas-Peucker moves a vertex up to `tolerance` in
 * either direction, and the inward half of that is a bite out of the art. So the
 * useful setting is `margin >= tolerance`, and the coverage measurement is what
 * says whether a given pair got there.
 *
 * `poly` must be clockwise on screen (positive `signedArea` in y-down pixels),
 * which is what the tracer produces; outward is then to the left of travel.
 */
export function offsetPolygon(poly: Array<[number, number]>, margin: number): Array<[number, number]> {
  const n = poly.length;
  if (margin === 0) return poly.map(([x, y]) => [x, y] as [number, number]);
  const out: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const prev = poly[(i + n - 1) % n];
    const here = poly[i];
    const next = poly[(i + 1) % n];
    const e1 = unit(here[0] - prev[0], here[1] - prev[1]);
    const e2 = unit(next[0] - here[0], next[1] - here[1]);
    // Outward normal of an edge running (dx, dy) on a clockwise screen polygon.
    const n1: [number, number] = [e1[1], -e1[0]];
    const n2: [number, number] = [e2[1], -e2[0]];
    let bx = n1[0] + n2[0];
    let by = n1[1] + n2[1];
    let len = hypot2(bx, by);
    if (len < 1e-9) {
      // A 180-degree turn: the two edges double back, so there is no bisector.
      // The incoming edge's own normal is the only direction that is outward for
      // both, and a spike this thin is a candidate for the coverage refusal.
      bx = n1[0];
      by = n1[1];
      len = 1;
    }
    bx /= len;
    by /= len;
    const project = Math.max(bx * n1[0] + by * n1[1], 1 / CONTOUR_MITER_LIMIT);
    out.push([here[0] + (bx * margin) / project, here[1] + (by * margin) / project]);
  }
  return out;
}

function unit(dx: number, dy: number): [number, number] {
  const len = hypot2(dx, dy);
  return len < 1e-12 ? [0, 0] : [dx / len, dy / len];
}

/** Drop repeated and exactly collinear vertices, so no ear can have zero area. */
export function prunePolygon(poly: Array<[number, number]>): Array<[number, number]> {
  const dedup: Array<[number, number]> = [];
  for (const p of poly) {
    const last = dedup[dedup.length - 1];
    if (last && Math.abs(last[0] - p[0]) < 1e-9 && Math.abs(last[1] - p[1]) < 1e-9) continue;
    dedup.push([p[0], p[1]]);
  }
  while (dedup.length > 1) {
    const a = dedup[0];
    const b = dedup[dedup.length - 1];
    if (Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9) dedup.pop();
    else break;
  }
  // Collinear runs, repeatedly: removing one vertex can make its neighbours
  // collinear in turn, and a single pass would leave those behind.
  let changed = true;
  while (changed && dedup.length > 3) {
    changed = false;
    for (let i = 0; i < dedup.length; i++) {
      const p = dedup[(i + dedup.length - 1) % dedup.length];
      const h = dedup[i];
      const q = dedup[(i + 1) % dedup.length];
      const cross = (h[0] - p[0]) * (q[1] - h[1]) - (h[1] - p[1]) * (q[0] - h[0]);
      if (Math.abs(cross) < 1e-9) {
        dedup.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return dedup;
}

/** Do two segments share a point? Touching counts — an ear needs strict simplicity. */
export function segmentsMeet(
  a: readonly [number, number],
  b: readonly [number, number],
  c: readonly [number, number],
  d: readonly [number, number],
): boolean {
  const o = (p: readonly [number, number], q: readonly [number, number], r: readonly [number, number]): number => {
    const v = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    return Math.abs(v) < 1e-9 ? 0 : Math.sign(v);
  };
  const onSegment = (p: readonly [number, number], q: readonly [number, number], r: readonly [number, number]): boolean =>
    o(p, q, r) === 0 &&
    Math.min(p[0], q[0]) - 1e-9 <= r[0] &&
    r[0] <= Math.max(p[0], q[0]) + 1e-9 &&
    Math.min(p[1], q[1]) - 1e-9 <= r[1] &&
    r[1] <= Math.max(p[1], q[1]) + 1e-9;
  const o1 = o(a, b, c);
  const o2 = o(a, b, d);
  const o3 = o(c, d, a);
  const o4 = o(c, d, b);
  // An epsilon-zero orientation is not a strict side of a line. In that case
  // only the endpoint tests below can establish contact (including the bounds).
  if (o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0 && o1 !== o2 && o3 !== o4) return true;
  return onSegment(a, b, c) || onSegment(a, b, d) || onSegment(c, d, a) || onSegment(c, d, b);
}

/**
 * The first pair of non-adjacent edges that meet, or null when the polygon is
 * strictly simple.
 *
 * "Meet" includes touching at a point, and that strictness is load-bearing: the
 * two-ears theorem holds for a strictly simple polygon, so an ear-clipper that
 * runs on one cannot stall. Accepting a polygon that touches itself would trade a
 * named refusal for a build that either stalls or emits a fan of slivers.
 */
export function findSelfIntersection(poly: Array<[number, number]>): [number, number] | null {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    for (let j = i + 1; j < n; j++) {
      if (j === i || (j + 1) % n === i || (i + 1) % n === j) continue;
      if (segmentsMeet(a, b, poly[j], poly[(j + 1) % n])) return [i, j];
    }
  }
  return null;
}
