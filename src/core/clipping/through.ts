import { type Pt } from './polygon.ts';
import { clipShapeOf, type ClipShape } from './shape.ts';
import { clockwise, clipHalf, clipTriangle, clipTriangles, type ClipResult, type TriangleClipper } from './triangles.ts';

/** `clipThrough`'s shape, replaceable by the render suite's plants (`RC08`'s dropped region). */
export type ShapeClipper = (shape: ClipShape, vertices: readonly number[], triangles: readonly number[], uvs: readonly number[]) => ClipResult | null;

/**
 * An attachment's triangles clipped against any clip the core draws
 * (`clipShapeOf`): the measured convex rule for a strictly convex polygon —
 * `clipTriangles` itself, so the oracle's rows stand — and otherwise, triangle
 * by triangle in the attachment's order, each convex region of the plan in
 * turn, every region cut exactly as a convex clip cuts it (a region a triangle
 * lies wholly inside keeps its corners and their UVs; a cut one is weighed and
 * fanned from its first point). `null` where the plan is refused.
 *
 * `inverse`: the regions are the triangle's parts outside the clockwise hull,
 * one per hull edge in the walk's order — outside edge `i` and inside every
 * edge before it — so they tile the triangle minus the hull without overlap.
 */
export function clipThrough(
  shape: ClipShape,
  vertices: readonly number[],
  triangles: readonly number[],
  uvs: readonly number[],
  clip: TriangleClipper = clipTriangles,
  reading: { dropRegion?: number } = {},
): ClipResult | null {
  let plan = clipShapeOf(shape);
  // CO11/CL01/CN06 and portal's convex rows need the original world doubles.
  // On two 66-point region and authored clips, Float32 input reduced the
  // differing pixel count from 2 to 0. SDK clipper storage was not observed.
  if (plan.kind === 'pieces') plan = clipShapeOf({ ...shape, polygon: shape.polygon.map(Math.fround) });
  if (plan.kind === 'refused') return null;
  if (plan.kind === 'convex') return clip(plan.polygon, vertices, triangles, uvs);
  const f = Math.fround;
  const outV: number[] = [];
  const outUv: number[] = [];
  const outT: number[] = [];
  const sources: number[] = [];
  let clipped = false;
  const regions = plan.kind === 'pieces' ? plan.pieces.map((piece) => clockwise(piece.flat(), {})) : null;
  const hull = plan.kind === 'inverse' ? clockwise(plan.hull.flat(), {}) : [];
  for (let k = 0; k + 2 < triangles.length; k += 3) {
    const idx = [triangles[k], triangles[k + 1], triangles[k + 2]];
    const tri = idx.map((i): Pt => [vertices[2 * i], vertices[2 * i + 1]]);
    const tuv = idx.map((i): Pt => [f(uvs[2 * i]), f(uvs[2 * i + 1])]);
    const parts: Array<{ points: Pt[]; cut: boolean }> = [];
    if (regions !== null) for (const poly of regions) parts.push(clipTriangle(tri, poly, {}));
    else {
      let remaining: Pt[] = [...tri];
      let cutSoFar = false;
      for (let i = 0; i < hull.length && remaining.length > 0; i++) {
        const p = hull[i];
        const q = hull[(i + 1) % hull.length];
        const outside = clipHalf(remaining, q, p);
        parts.push({ points: outside.cut || cutSoFar ? outside.points : [...tri], cut: outside.cut || cutSoFar });
        const inside = clipHalf(remaining, p, q);
        cutSoFar ||= inside.cut;
        remaining = inside.points;
      }
      clipped = true;
    }
    const [a, b, c] = tri;
    const d0 = b[1] - c[1];
    const d1 = c[0] - b[0];
    const d2 = a[0] - c[0];
    const d4 = c[1] - a[1];
    const d = 1 / (d0 * d2 + d1 * (a[1] - c[1]));
    for (const [r, { points, cut }] of parts.entries()) {
      clipped ||= cut;
      // `CL05`'s plant: one region of the plan dropped. Nothing but a plant sets it.
      if (r === reading.dropRegion) continue;
      if (points.length < 3) continue;
      const base = outV.length / 2;
      if (!cut) {
        tri.forEach(([x, y], k2) => {
          outV.push(f(x), f(y));
          outUv.push(tuv[k2][0], tuv[k2][1]);
        });
      } else {
        for (const [x, y] of points) {
          const wa = (d0 * (x - c[0]) + d1 * (y - c[1])) * d;
          const wb = (d4 * (x - c[0]) + d2 * (y - c[1])) * d;
          const wc = 1 - wa - wb;
          outV.push(f(x), f(y));
          outUv.push(f(tuv[0][0] * wa + tuv[1][0] * wb + tuv[2][0] * wc), f(tuv[0][1] * wa + tuv[1][1] * wb + tuv[2][1] * wc));
        }
      }
      for (let j = 1; j + 1 < points.length; j++) {
        outT.push(base, base + j, base + j + 1);
        sources.push(k / 3);
      }
    }
  }
  return { clipped, vertices: outV, uvs: outUv, triangles: outT, sources };
}
