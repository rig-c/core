import type { Plate } from '../../../tools/plate.ts';
import type { Quad } from '../pose/piece.ts';
import { checkedProjection, outsideWindow, tintChannel } from './pixel.ts';
import { bilinear } from './sampling.ts';

/**
 * Walk the destination pixels one affine quad covers, sampling the page.
 *
 * The quad is an affine image of the region's rectangle, so a destination pixel
 * maps back to a (s, t) inside it by inverting one 2x2 — no perspective divide,
 * no triangle split. `emit` is called for every covered pixel whose composited
 * alpha clears the coverage threshold, which is what makes "draw it" and
 * "measure where it landed" the same traversal rather than two that can drift.
 */
export function rasteriseQuad(
  page: Plate,
  quad: Quad,
  project: (wx: number, wy: number) => [number, number],
  clip: { width: number; height: number },
  emit: (px: number, py: number, r: number, g: number, b: number, a: number) => void,
): void {
  // Keep vertex 1 as the affine origin and adjacent vertices 0 and 2 as the basis.
  const [x0, y0, x1, y1, x2, y2] = quad.world;
  const origin = checkedProjection(quad.slot, 1, project(x1, y1));
  const corner0 = checkedProjection(quad.slot, 0, project(x0, y0));
  const corner2 = checkedProjection(quad.slot, 2, project(x2, y2));
  const ex = [corner0[0] - origin[0], corner0[1] - origin[1]];
  const ey = [corner2[0] - origin[0], corner2[1] - origin[1]];
  const det = ex[0] * ey[1] - ex[1] * ey[0];
  if (Math.abs(det) < 1e-9) return; // degenerate: zero scale, nothing to draw
  const [u0, v0, u1, v1, u2, v2] = [quad.uvs[0], quad.uvs[1], quad.uvs[2], quad.uvs[3], quad.uvs[4], quad.uvs[5]];

  const corners = [origin, corner0, corner2, [corner0[0] + ey[0], corner0[1] + ey[1]]];
  const minX = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[0]))));
  const maxX = Math.min(clip.width - 1, Math.ceil(Math.max(...corners.map((c) => c[0]))));
  const minY = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[1]))));
  const maxY = Math.min(clip.height - 1, Math.ceil(Math.max(...corners.map((c) => c[1]))));

  for (let py = minY; py <= maxY; py++) {
    for (let px = minX; px <= maxX; px++) {
      const rx = px + 0.5 - origin[0];
      const ry = py + 0.5 - origin[1];
      const s = (rx * ey[1] - ry * ey[0]) / det;
      const t = (ex[0] * ry - ex[1] * rx) / det;
      if (s < 0 || s > 1 || t < 0 || t > 1) continue;
      const u = u1 + s * (u0 - u1) + t * (u2 - u1);
      const v = v1 + s * (v0 - v1) + t * (v2 - v1);
      if (outsideWindow(quad.uvWindow, u, v)) continue;
      const sample = bilinear(page, u * page.width - 0.5, v * page.height - 0.5);
      const alpha = sample[3] * quad.tint[3];
      if (alpha <= 0.5) continue;
      emit(
        px,
        py,
        Math.round(tintChannel(sample[0], quad.tint[0], quad.dark?.[0])),
        Math.round(tintChannel(sample[1], quad.tint[1], quad.dark?.[1])),
        Math.round(tintChannel(sample[2], quad.tint[2], quad.dark?.[2])),
        Math.round(alpha),
      );
    }
  }
}
