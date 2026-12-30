import { MeshError } from '../mesh/geometry.ts';
import type { AlphaMask } from '../mesh/mask.ts';

export interface RasterGrid {
  mask: AlphaMask;
  threshold: number;
}

/** The package entry can be read without mesh quality's input check. Keep construction lazy. */
export function checkGrid({ mask, threshold }: RasterGrid): void {
  const { width, height, alpha } = mask;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new MeshError(`REDUCE_MASK_SIZE: art.mask is ${width}x${height}, required whole dimensions of at least 1x1`);
  }
  if (!(alpha instanceof Uint8Array) || alpha.length !== width * height) {
    throw new MeshError(`REDUCE_MASK_SIZE: art.mask.alpha holds ${alpha?.length} bytes for ${width}x${height}, required a Uint8Array of ${width * height} bytes`);
  }
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 255) {
    throw new MeshError(`REDUCE_THRESHOLD_RANGE: art.threshold is ${threshold}, required a whole number in 1..255`);
  }
}

/** Read by index so sparse inputs cannot skip the check. Off-grid positions and zero areas are legal. */
export function checkCoverage(points: Array<[number, number]>, triangles: number[]): void {
  if (triangles.length % 3 !== 0) {
    throw new MeshError(`RASTER_TRIANGLES: triangles has length ${triangles.length}, required complete triples of indices`);
  }
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!Array.isArray(p) || p.length !== 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) {
      throw new MeshError(`RASTER_POINT: points[${i}] is ${String(p)}, required a pair of finite coordinates`);
    }
  }
  for (let i = 0; i < triangles.length; i++) {
    const v = triangles[i];
    if (!Number.isInteger(v) || v < 0 || v >= points.length) {
      throw new MeshError(`RASTER_TRIANGLES: triangles[${i}] is ${v}, required a whole index in [0, ${points.length})`);
    }
  }
}

export function checkPixels(art: RasterGrid, pixels: Int32Array): void {
  checkGrid(art);
  const size = art.mask.alpha.length;
  for (let i = 0; i < pixels.length; i++) {
    const pixel = pixels[i];
    if (!Number.isInteger(pixel) || pixel < 0 || pixel >= size || (i > 0 && pixel <= pixels[i - 1])) {
      throw new MeshError(`RASTER_PIXELS: pixels[${i}] is ${pixel}, required strictly ascending indices in [0, ${size})`);
    }
  }
}
