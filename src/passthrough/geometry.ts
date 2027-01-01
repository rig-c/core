import type { Plate } from '../../tools/plate.ts';
import type { Piece } from '../render_shared/pose.ts';
import type { PassBox } from './types.ts';

/** Twice the signed area of triangle (a, b, c) of `xy`. */
function cross(xy: ArrayLike<number>, a: number, b: number, c: number): number {
  return (xy[2 * b] - xy[2 * a]) * (xy[2 * c + 1] - xy[2 * a + 1]) - (xy[2 * c] - xy[2 * a]) * (xy[2 * b + 1] - xy[2 * a + 1]);
}

/** A piece's triangles: a mesh's own, a region's the runtime's `0 1 2 2 3 0`. */
export function trianglesOf(piece: Piece): ArrayLike<number> {
  return piece.kind === 'mesh' ? piece.triangles : [0, 1, 2, 2, 3, 0];
}

/**
 * One texel of a drawing as `vertices` lay it out, in world units: the square
 * root of the drawing's world area over its texel area, summed over its
 * triangles — the page UVs times the page's size. `null` when either is 0.
 */
export function texelSize(piece: Piece, vertices: ArrayLike<number>, page: Plate): number | null {
  const triangles = trianglesOf(piece);
  let world = 0;
  let texels = 0;
  for (let t = 0; t + 2 < triangles.length; t += 3) {
    const [a, b, c] = [triangles[t], triangles[t + 1], triangles[t + 2]];
    world += Math.abs(cross(vertices, a, b, c));
    texels += Math.abs(cross(piece.uvs, a, b, c)) * page.width * page.height;
  }
  if (!(world > 0) || !(texels > 0)) return null;
  return Math.sqrt(world / texels);
}

/** The world box of `xy`. */
export function boxOf(xy: ArrayLike<number>): PassBox {
  const box: PassBox = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 1 < xy.length; i += 2) {
    box[0] = Math.min(box[0], xy[i]);
    box[1] = Math.min(box[1], xy[i + 1]);
    box[2] = Math.max(box[2], xy[i]);
    box[3] = Math.max(box[3], xy[i + 1]);
  }
  return box;
}

/**
 * The affine map of the cloth triangle holding the setup-pose point (x, y):
 * setup pose → frame, extended past the triangle's edges by the same map. The
 * triangle is the first, by index, whose barycentric weights are all at least
 * −1e-9 — a point on a shared edge is in both, and the lower index is chosen so
 * one build reads one way. `null` when no triangle holds it, or the one that does
 * has collapsed at the setup pose or at the frame.
 */
export function mapAt(
  triangles: ArrayLike<number>,
  rest: ArrayLike<number>,
  posed: ArrayLike<number>,
  x: number,
  y: number,
): ((px: number, py: number) => [number, number]) | null {
  for (let t = 0; t + 2 < triangles.length; t += 3) {
    const [a, b, c] = [triangles[t], triangles[t + 1], triangles[t + 2]];
    const area = cross(rest, a, b, c);
    if (area === 0) continue;
    const weights = (px: number, py: number): [number, number, number] => {
      const wa = ((rest[2 * b] - px) * (rest[2 * c + 1] - py) - (rest[2 * c] - px) * (rest[2 * b + 1] - py)) / area;
      const wb = ((rest[2 * c] - px) * (rest[2 * a + 1] - py) - (rest[2 * a] - px) * (rest[2 * c + 1] - py)) / area;
      return [wa, wb, 1 - wa - wb];
    };
    const [wa, wb, wc] = weights(x, y);
    if (wa < -1e-9 || wb < -1e-9 || wc < -1e-9) continue;
    if (cross(posed, a, b, c) === 0) return null;
    return (px, py) => {
      const [ka, kb, kc] = weights(px, py);
      return [ka * posed[2 * a] + kb * posed[2 * b] + kc * posed[2 * c], ka * posed[2 * a + 1] + kb * posed[2 * b + 1] + kc * posed[2 * c + 1]];
    };
  }
  return null;
}

/** Whether two vertex lists are the same numbers — a piece drawn from its attachment whole, not cut by a clip. */
export function sameVertices(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
