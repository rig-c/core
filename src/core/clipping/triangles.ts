import { type Pt, pointsOf, signedArea2 } from './polygon.ts';

/** What the clipper returns for one attachment: the return value and the three arrays, unrounded to the oracle's grid. */
export interface ClipResult {
  clipped: boolean;
  vertices: number[];
  uvs: number[];
  triangles: number[];
  /** The source triangle (an index into the attachment's triangles by threes) each returned triangle was cut from — what the render samples it at (issue #964). */
  sources: number[];
}

/**
 * The readings the header's table rejected, each a switch — what the core
 * suite's `CL` plants pass to show the gate names it. `clipTriangles` with
 * none set is the rule measured; nothing but a plant sets one.
 */
export interface ClipReading {
  /** Walk the polygon in its own winding, not clockwise. */
  ownWinding?: boolean;
  /** Walk the polygon counter-clockwise — the runtime's winding flipped. */
  flippedWinding?: boolean;
  /** Return a triangle wholly inside as the walk leaves it. */
  insideRotated?: boolean;
  /** Take the intersection from the clip edge, `p + u·(q − p)`. */
  fromClipEdge?: boolean;
  /** Divide the UV weights by the determinant rather than multiply by its reciprocal. */
  uvByDivision?: boolean;
}

/** The polygon walked clockwise, as the clipper walks it (the header). */
export function clockwise(polygon: readonly number[], reading: ClipReading): Pt[] {
  const pts = pointsOf(polygon);
  if (reading.ownWinding === true) return pts;
  const cw = signedArea2(polygon) > 0 ? pts.reverse() : pts;
  return reading.flippedWinding === true ? cw.reverse() : cw;
}

function intersectFromClipEdge(s: Pt, e: Pt, p: Pt, q: Pt): Pt {
  const dx = e[0] - s[0];
  const dy = e[1] - s[1];
  const ex = q[0] - p[0];
  const ey = q[1] - p[1];
  const u = (dx * (s[1] - p[1]) - dy * (s[0] - p[0])) / (ey * dx - ex * dy);
  return [p[0] + u * ex, p[1] + u * ey];
}

function intersect(s: Pt, e: Pt, p: Pt, q: Pt): Pt {
  const dx = e[0] - s[0];
  const dy = e[1] - s[1];
  const ex = q[0] - p[0];
  const ey = q[1] - p[1];
  const t = (ex * (s[1] - p[1]) - ey * (s[0] - p[0])) / (ey * dx - ex * dy);
  return [s[0] + t * dx, s[1] + t * dy];
}

/** Clip `input` to the inside of the edge `(p, q)` — one Sutherland–Hodgman step of `clipTriangle`, the same inside test and intersection. */
export function clipHalf(input: readonly Pt[], p: Pt, q: Pt, cross = intersect): { points: Pt[]; cut: boolean } {
  const inside = (v: Pt): boolean => (q[0] - p[0]) * (v[1] - p[1]) - (q[1] - p[1]) * (v[0] - p[0]) < 0;
  const out: Pt[] = [];
  let cut = false;
  for (let k = 0; k < input.length; k++) {
    const s = input[k];
    const e = input[(k + 1) % input.length];
    const si = inside(s);
    const ei = inside(e);
    if (si) {
      if (ei) out.push(e);
      else {
        out.push(cross(s, e, p, q));
        cut = true;
      }
    } else {
      cut = true;
      if (ei) out.push(cross(s, e, p, q), e);
    }
  }
  return { points: out, cut };
}

/** One triangle against the clockwise polygon: the points, and whether any side was outside any edge. */
export function clipTriangle(tri: readonly Pt[], poly: readonly Pt[], reading: ClipReading): { points: Pt[]; cut: boolean } {
  const cross = reading.fromClipEdge === true ? intersectFromClipEdge : intersect;
  let input: Pt[] = [...tri];
  let cut = false;
  for (let i = 0; i < poly.length && input.length > 0; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const half = clipHalf(input, p, q, cross);
    input = half.points;
    cut ||= half.cut;
  }
  return { points: cut || reading.insideRotated === true ? input : [...tri], cut };
}

/**
 * An attachment's triangles clipped against a strictly convex world polygon —
 * the header's rule. `vertices` are the attachment's world vertices, `uvs`
 * one pair per vertex, `triangles` indices into them.
 */
export function clipTriangles(polygon: readonly number[], vertices: readonly number[], triangles: readonly number[], uvs: readonly number[], reading: ClipReading = {}): ClipResult {
  const poly = clockwise(polygon, reading);
  const f = Math.fround;
  const outV: number[] = [];
  const outUv: number[] = [];
  const outT: number[] = [];
  const sources: number[] = [];
  let clipped = false;
  for (let k = 0; k + 2 < triangles.length; k += 3) {
    const idx = [triangles[k], triangles[k + 1], triangles[k + 2]];
    const tri = idx.map((i): Pt => [vertices[2 * i], vertices[2 * i + 1]]);
    const tuv = idx.map((i): Pt => [f(uvs[2 * i]), f(uvs[2 * i + 1])]);
    const { points, cut } = clipTriangle(tri, poly, reading);
    for (let j = 1; j + 1 < points.length; j++) sources.push(k / 3);
    clipped ||= cut;
    if (points.length < 3) continue;
    const [a, b, c] = tri;
    const d0 = b[1] - c[1];
    const d1 = c[0] - b[0];
    const d2 = a[0] - c[0];
    const d4 = c[1] - a[1];
    const det = d0 * d2 + d1 * (a[1] - c[1]);
    const d = 1 / det;
    const weigh = (v: number): number => (reading.uvByDivision === true ? v / det : v * d);
    const base = outV.length / 2;
    // A triangle no side of which was outside any edge keeps its own corner UVs (issue #966): weighed barycentrically, a corner's UV of 0 reads 2e-17 off it, 3 rows of `spineboy-pro`'s portal.
    if (!cut && reading.insideRotated !== true) {
      tri.forEach(([x, y], k2) => {
        outV.push(f(x), f(y));
        outUv.push(tuv[k2][0], tuv[k2][1]);
      });
      for (let j = 1; j + 1 < points.length; j++) outT.push(base, base + j, base + j + 1);
      continue;
    }
    for (const [x, y] of points) {
      const wa = weigh(d0 * (x - c[0]) + d1 * (y - c[1]));
      const wb = weigh(d4 * (x - c[0]) + d2 * (y - c[1]));
      const wc = 1 - wa - wb;
      outV.push(f(x), f(y));
      outUv.push(f(tuv[0][0] * wa + tuv[1][0] * wb + tuv[2][0] * wc), f(tuv[0][1] * wa + tuv[1][1] * wb + tuv[2][1] * wc));
    }
    for (let j = 1; j + 1 < points.length; j++) outT.push(base, base + j, base + j + 1);
  }
  return { clipped, vertices: outV, uvs: outUv, triangles: outT, sources };
}

/** The clipper's reading of one attachment, replaceable by the suite's plants. */
export type TriangleClipper = (polygon: readonly number[], vertices: readonly number[], triangles: readonly number[], uvs: readonly number[]) => ClipResult;
