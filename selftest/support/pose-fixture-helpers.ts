import type { Piece } from '../../src/render.ts';
import { Plate, type RGBA } from '../../tools/plate.ts';

/** A checkerboard, for parts whose interior has to be identifiable. */
function poseChecker(w: number, h: number, a: RGBA, b: RGBA, band: number): Plate {
  const p = new Plate(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) p.set(x, y, (Math.floor(x / band) + Math.floor(y / band)) % 2 === 0 ? a : b);
  }
  return p;
}

/** One placement in frame pixels, the shape both the truth and the estimate take. */
interface PosePlacementTruth {
  x: number;
  y: number;
  rotationDeg: number;
  scale: number;
}

/**
 * The affine map one posed region applies to its own page, read off three corners.
 *
 * `world` carries the corners in spine-core's order and `uvs` carries the same
 * corners' page coordinates, so multiplying one basis by the other's inverse gives
 * the map without this file needing to know how the atlas packed the region — a
 * rotated or trimmed region would change both sides together.
 */
function poseTruthOf(piece: Piece, page: Plate, project: (wx: number, wy: number) => [number, number]): PosePlacementTruth {
  const part = (i: number): [number, number] => [piece.uvs[i * 2] * page.width, piece.uvs[i * 2 + 1] * page.height];
  const frame = (i: number): [number, number] => project(piece.world[i * 2], piece.world[i * 2 + 1]);
  const [p0, p1, p2] = [part(1), part(0), part(2)];
  const [f0, f1, f2] = [frame(1), frame(0), frame(2)];
  const e1p = [p1[0] - p0[0], p1[1] - p0[1]];
  const e2p = [p2[0] - p0[0], p2[1] - p0[1]];
  const e1f = [f1[0] - f0[0], f1[1] - f0[1]];
  const e2f = [f2[0] - f0[0], f2[1] - f0[1]];
  const det = e1p[0] * e2p[1] - e1p[1] * e2p[0];
  const a = (e1f[0] * e2p[1] - e2f[0] * e1p[1]) / det;
  const b = (e2f[0] * e1p[0] - e1f[0] * e2p[0]) / det;
  const c = (e1f[1] * e2p[1] - e2f[1] * e1p[1]) / det;
  const d = (e2f[1] * e1p[0] - e1f[1] * e2p[0]) / det;
  const tx = f0[0] - (a * p0[0] + b * p0[1]);
  const ty = f0[1] - (c * p0[0] + d * p0[1]);
  return {
    x: a * (page.width / 2) + b * (page.height / 2) + tx,
    y: c * (page.width / 2) + d * (page.height / 2) + ty,
    rotationDeg: (Math.atan2(c, a) * 180) / Math.PI,
    scale: Math.sqrt(Math.abs(a * d - b * c)),
  };
}

export { poseChecker, poseTruthOf };
export type { PosePlacementTruth };
