import type { Plate } from '../../../tools/plate.ts';
import type { ClipSource, Mesh } from '../pose/piece.ts';
import { type EmitPixel, checkedProjection, outsideWindow, tintChannel } from './pixel.ts';
import { bilinear } from './sampling.ts';

/**
 * Is this edge a top or a left one, for the winding `rasteriseMesh` normalises to?
 *
 * Derived rather than copied, because the answer depends on the sign convention
 * of the edge function and the direction of y. With `edge(p) = dx·(py−y0) −
 * dy·(px−x0)` and y pointing **down**, the triangle `(0,0) → (1,0) → (0,1)` has
 * positive area, and its horizontal edge `(0,0) → (1,0)` — `dx > 0`, `dy = 0` —
 * is the one along its top. Its `(0,1) → (0,0)` edge — `dy < 0`, going up — is
 * the one down its left.
 *
 * What actually makes the rule watertight needs neither of those facts: the two
 * triangles sharing an edge traverse it in opposite directions, so `dy < 0` holds
 * for exactly one of them, and when `dy` is 0 for both, `dx > 0` holds for
 * exactly one. Every shared edge is therefore claimed once. Getting the
 * orientation right on top of that is what keeps the classic meaning — a pixel
 * centre on a boundary belongs to the triangle below-right of it.
 */
function isTopLeftEdge(dx: number, dy: number): boolean {
  return dy < 0 || (dy === 0 && dx > 0);
}

// Check before projecting or emitting: a partial list can otherwise paint a plausible mesh.
function checkTriangles(mesh: Mesh, count: number): void {
  const triangles = mesh.triangles;
  if (!Number.isSafeInteger(triangles.length) || triangles.length < 0 || triangles.length % 3 !== 0) {
    throw new Error(`slot "${mesh.slot}" triangles length is ${triangles.length}, expected complete index triplets`);
  }
  for (let i = 0; i < triangles.length; i++) {
    const index = triangles[i];
    if (!Number.isInteger(index) || index < 0 || index >= count) {
      const found = typeof index === 'string' ? JSON.stringify(index) : String(index);
      throw new Error(`slot "${mesh.slot}" triangles[${i}] is ${found}, expected an integer vertex index in 0..${count - 1}`);
    }
  }
}

/**
 * Walk the destination pixels one posed mesh covers, sampling the page.
 *
 * Each triangle is filled independently with barycentric UV interpolation and no
 * perspective divide — a Spine mesh is a flat 2D deformation, so its UVs are
 * affine in screen space and there is no `w` to divide by. The winding is
 * normalised per triangle (a mesh's triangles are not guaranteed to agree, and a
 * bone with negative scale flips them all anyway), and the top-left rule then
 * makes every interior edge belong to exactly one of the two triangles that
 * share it.
 *
 * `emit` has the same contract as `rasteriseQuad`'s — every covered pixel whose
 * composited alpha clears the same 0.5 threshold — so "draw it" and "measure
 * where it landed" stay one traversal for meshes exactly as they are for regions.
 */
export function rasteriseMesh(
  page: Plate,
  mesh: Mesh,
  project: (wx: number, wy: number) => [number, number],
  clip: { width: number; height: number },
  emit: EmitPixel,
): void {
  const count = mesh.world.length / 2;
  checkTriangles(mesh, Math.floor(count));
  // Project once per vertex, not once per triangle: an interior vertex of a
  // 40-vertex hull belongs to half a dozen triangles, and projecting it six times
  // invites six answers the moment anything about `project` stops being exact.
  const px = new Float64Array(count);
  const py = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const [x, y] = checkedProjection(mesh.slot, i, project(mesh.world[i * 2], mesh.world[i * 2 + 1]));
    px[i] = x;
    py[i] = y;
  }

  for (let t = 0; t < mesh.triangles.length; t += 3) {
    let i0 = mesh.triangles[t];
    let i1 = mesh.triangles[t + 1];
    const i2 = mesh.triangles[t + 2];
    let area = (px[i1] - px[i0]) * (py[i2] - py[i0]) - (py[i1] - py[i0]) * (px[i2] - px[i0]);
    if (area === 0) continue; // degenerate: a zero-height triangle covers nothing
    if (area < 0) {
      const swap = i0;
      i0 = i1;
      i1 = swap;
      area = -area;
    }

    const x0 = px[i0];
    const y0 = py[i0];
    const x1 = px[i1];
    const y1 = py[i1];
    const x2 = px[i2];
    const y2 = py[i2];
    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
    const maxX = Math.min(clip.width - 1, Math.ceil(Math.max(x0, x1, x2)));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
    const maxY = Math.min(clip.height - 1, Math.ceil(Math.max(y0, y1, y2)));
    if (maxX < minX || maxY < minY) continue;

    // Edge `k` is the one opposite vertex `k`, so its edge function IS the
    // unnormalised barycentric weight of that vertex.
    const topLeft0 = isTopLeftEdge(x2 - x1, y2 - y1);
    const topLeft1 = isTopLeftEdge(x0 - x2, y0 - y2);
    const topLeft2 = isTopLeftEdge(x1 - x0, y1 - y0);

    const u0 = mesh.uvs[i0 * 2];
    const v0 = mesh.uvs[i0 * 2 + 1];
    const u1 = mesh.uvs[i1 * 2];
    const v1 = mesh.uvs[i1 * 2 + 1];
    const u2 = mesh.uvs[i2 * 2];
    const v2 = mesh.uvs[i2 * 2 + 1];

    // A clipped piece (`Mesh.source`, issue #964): the UV of a pixel is the SOURCE triangle's affine map, in doubles from its own
    // projected corners and page UVs, so which convex pieces the clipper cut changes no pixel. Coverage is still this triangle's.
    const src = mesh.source === undefined ? null : sourceMap(mesh.source, t / 3, project);

    for (let y = minY; y <= maxY; y++) {
      const sy = y + 0.5;
      for (let x = minX; x <= maxX; x++) {
        const sx = x + 0.5;
        const w0 = (x2 - x1) * (sy - y1) - (y2 - y1) * (sx - x1);
        if (topLeft0 ? w0 < 0 : w0 <= 0) continue;
        const w1 = (x0 - x2) * (sy - y2) - (y0 - y2) * (sx - x2);
        if (topLeft1 ? w1 < 0 : w1 <= 0) continue;
        const w2 = (x1 - x0) * (sy - y0) - (y1 - y0) * (sx - x0);
        if (topLeft2 ? w2 < 0 : w2 <= 0) continue;

        let u: number;
        let v: number;
        if (src === null) {
          const b0 = w0 / area;
          const b1 = w1 / area;
          const b2 = w2 / area;
          u = b0 * u0 + b1 * u1 + b2 * u2;
          v = b0 * v0 + b1 * v1 + b2 * v2;
        } else [u, v] = src(sx, sy);
        if (outsideWindow(mesh.uvWindow, u, v)) continue;
        const sample = bilinear(page, u * page.width - 0.5, v * page.height - 0.5);
        const alpha = sample[3] * mesh.tint[3];
        if (alpha <= 0.5) continue;
        emit(
          x,
          y,
          Math.round(tintChannel(sample[0], mesh.tint[0], mesh.dark?.[0])),
          Math.round(tintChannel(sample[1], mesh.tint[1], mesh.dark?.[1])),
          Math.round(tintChannel(sample[2], mesh.tint[2], mesh.dark?.[2])),
          Math.round(alpha),
        );
      }
    }
  }
}

/**
 * The UV map of a clipped piece's drawn triangle `t`: its source triangle's
 * affine map (`Mesh.source`), from the three projected source corners and their
 * page UVs, in doubles — the barycentric weights of the pixel centre in the
 * projected source triangle times the corners' UVs. The same for every
 * decomposition of the source triangle, which is the point (issue #964).
 */
function sourceMap(source: ClipSource, t: number, project: (wx: number, wy: number) => [number, number]): (sx: number, sy: number) => [number, number] {
  const o = t * 6;
  const [ax, ay] = project(source.world[o], source.world[o + 1]);
  const [bx, by] = project(source.world[o + 2], source.world[o + 3]);
  const [cx, cy] = project(source.world[o + 4], source.world[o + 5]);
  const uv = source.uvs;
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  return (sx, sy) => {
    const wa = ((cx - bx) * (sy - by) - (cy - by) * (sx - bx)) / area;
    const wb = ((ax - cx) * (sy - cy) - (ay - cy) * (sx - cx)) / area;
    const wc = ((bx - ax) * (sy - ay) - (by - ay) * (sx - ax)) / area;
    return [wa * uv[o] + wb * uv[o + 2] + wc * uv[o + 4], wa * uv[o + 1] + wb * uv[o + 3] + wc * uv[o + 5]];
  };
}
