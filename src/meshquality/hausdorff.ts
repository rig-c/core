import { MeshReductionError } from '../mesh/geometry.ts';

/** Boundary distances for open chains and closed outlines. The caller supplies
 * the segment metric so this module never imports the mesh barrel. */
type Pt = readonly [number, number];
type SegmentDistance = (p: Pt, a: Pt, b: Pt) => number;

/**
 * How close the two-sided Hausdorff search brings its lower and upper bounds
 * before it stops, in drawing px. The value reported is then put on the `r6`
 * grid, six decimals, so the search is exact to three orders below what is
 * printed.
 */
const HAUSDORFF_TOLERANCE = 1e-9;

/**
 * Distance from a point to a closed polyline (the polygon's boundary), and the edge that realises it. `closed: false`
 * (issue #1326) reads an open polyline — no closing edge; one point is its own degenerate edge.
 */
function pointToBoundary(distanceToSegment: SegmentDistance, p: Pt, poly: readonly Pt[], closed = true): { d: number; edge: number } {
  let d = Infinity;
  let edge = 0;
  const n = poly.length;
  const edges = closed || n === 1 ? n : n - 1;
  for (let i = 0; i < edges; i++) {
    const v = distanceToSegment(p, poly[i], poly[(i + 1) % n]);
    if (v < d) {
      d = v;
      edge = i;
    }
  }
  return { d, edge };
}

/**
 * The directed Hausdorff distance from the boundary of `a` to the boundary of
 * `b` — the furthest any point of `a`'s outline sits from `b`'s — and where.
 *
 * Exact up to `HAUSDORFF_TOLERANCE`, by branch and bound along each edge of
 * `a`. The distance to one edge of `b` is convex along a segment, so on any
 * piece of an edge of `a` it is at most the larger of its two end values; the
 * distance to the whole of `b` is the minimum over `b`'s edges, so the smallest
 * of those maxima bounds it from above. A piece whose bound cannot beat the best
 * value already found is dropped; the rest are halved. No sampling density is
 * chosen, so nothing here can miss a maximum between two samples.
 *
 * `aClosed` / `bClosed` false (issue #1326, `MQ_LINE_DEVIATION`) read that side as an open polyline: its edges are
 * the consecutive pairs and no closing one, and a single point is its own degenerate edge. Both true is the outline
 * rows' reading, edge for edge as before the flags.
 */
function directedHausdorff(distanceToSegment: SegmentDistance, a: readonly Pt[], b: readonly Pt[], carried: ((p: Pt) => Float64Array) | null = null, aClosed = true, bClosed = true): { d: number; edge: number; at: Pt } {
  const m = b.length;
  const mEdges = bClosed || m === 1 ? m : m - 1;
  const toEach =
    carried ??
    ((p: Pt): Float64Array => {
      const out = new Float64Array(mEdges);
      for (let j = 0; j < mEdges; j++) out[j] = distanceToSegment(p, b[j], b[(j + 1) % m]);
      return out;
    });
  const minOf = (g: Float64Array, point: Pt): number => {
    let v = Infinity;
    for (let j = 0; j < mEdges; j++) v = Math.min(v, g[j]);
    // A non-finite distance defeats both the maximum and the pruning test.
    // The reference outline can overflow even when every source triangle is finite.
    if (!Number.isFinite(v) && mEdges > 0) {
      throw new MeshReductionError('REDUCE_INPUT_MISSING', `boundary distance at (${point[0]}, ${point[1]}) is ${v}; required a finite point-to-boundary distance`);
    }
    return v;
  };
  let best = -1;
  let bestEdge = 0;
  let bestAt: Pt = a[0];
  const n = a.length;
  const nEdges = aClosed || n === 1 ? n : n - 1;
  for (let i = 0; i < nEdges; i++) {
    const p0 = a[i];
    const p1 = a[(i + 1) % n];
    const at = (t: number): Pt => [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t];
    const consider = (f: number, t: number): void => {
      if (f > best) {
        best = f;
        bestEdge = i;
        bestAt = at(t);
      }
    };
    const g0 = toEach(p0);
    const g1 = toEach(p1);
    consider(minOf(g0, p0), 0);
    consider(minOf(g1, p1), 1);
    const stack: Array<{ t0: number; t1: number; g0: Float64Array; g1: Float64Array; depth: number }> = [{ t0: 0, t1: 1, g0, g1, depth: 0 }];
    while (stack.length > 0) {
      const piece = stack.pop()!;
      let upper = Infinity;
      for (let j = 0; j < mEdges; j++) upper = Math.min(upper, Math.max(piece.g0[j], piece.g1[j]));
      if (upper <= best + HAUSDORFF_TOLERANCE || piece.depth >= 64) continue;
      const tm = (piece.t0 + piece.t1) / 2;
      const middle = at(tm);
      const gm = toEach(middle);
      consider(minOf(gm, middle), tm);
      stack.push({ t0: piece.t0, t1: tm, g0: piece.g0, g1: gm, depth: piece.depth + 1 });
      stack.push({ t0: tm, t1: piece.t1, g0: gm, g1: piece.g1, depth: piece.depth + 1 });
    }
  }
  return { d: Math.max(best, 0), edge: bestEdge, at: bestAt };
}

/**
 * The symmetric Hausdorff distance between two closed polygons' boundaries,
 * with the candidate hull edge the worst value belongs to: the edge it was
 * taken on when the worst point is the candidate's, else the candidate edge
 * nearest the reference's worst point.
 */
export function hausdorff(distanceToSegment: SegmentDistance, candidate: readonly Pt[], reference: readonly Pt[], carried: { forward: (p: Pt) => Float64Array; backward: (p: Pt) => Float64Array } | null = null, closed = true): { d: number; candidateEdge: number } {
  const forward = directedHausdorff(distanceToSegment, candidate, reference, carried?.forward ?? null, closed, closed);
  const backward = directedHausdorff(distanceToSegment, reference, candidate, carried?.backward ?? null, closed, closed);
  if (forward.d >= backward.d) return { d: forward.d, candidateEdge: forward.edge };
  return { d: backward.d, candidateEdge: pointToBoundary(distanceToSegment, backward.at, candidate, closed).edge };
}
