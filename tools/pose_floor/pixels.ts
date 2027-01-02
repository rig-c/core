/**
 * Pixel retexturing, UV bounding, and alpha-box helpers for `tools/pose_floor.ts`.
 */
import type { Piece } from '../../src/render.ts';
import { Plate } from '../plate.ts';
import type { FloorTexture } from './types.ts';

/** Blur radius as a share of the region's longest side, per level. */
const BLUR_SHARE: Record<FloorTexture, number> = { native: 0, blur1: 0.03, blur2: 0.1, flat: 0 };

/** A copy of `page` with the rectangle `rect` blurred (box, alpha-weighted) or flattened to one colour. */
export function retexture(page: Plate, rect: { x0: number; y0: number; x1: number; y1: number }, texture: FloorTexture): Plate {
  if (!Object.hasOwn(BLUR_SHARE, texture)) {
    throw new Error(`pose_floor: unknown texture level "${String(texture)}"`);
  }
  const out = new Plate(page.width, page.height);
  out.data.set(page.data);
  if (texture === 'native') return out;
  const { x0, y0, x1, y1 } = rect;
  if (x1 <= x0 || y1 <= y0) return out;
  if (texture === 'flat') {
    let w = 0;
    let r = 0;
    let g = 0;
    let b = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * page.width + x) * 4;
        const a = page.data[i + 3];
        w += a;
        r += page.data[i] * a;
        g += page.data[i + 1] * a;
        b += page.data[i + 2] * a;
      }
    }
    if (w === 0) return out;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * page.width + x) * 4;
        out.data[i] = Math.round(r / w);
        out.data[i + 1] = Math.round(g / w);
        out.data[i + 2] = Math.round(b / w);
      }
    }
    return out;
  }
  const radius = Math.max(1, Math.round(BLUR_SHARE[texture] * Math.max(x1 - x0, y1 - y0)));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      let w = 0;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const sy = y + dy;
        if (sy < y0 || sy >= y1) continue;
        for (let dx = -radius; dx <= radius; dx++) {
          const sx = x + dx;
          if (sx < x0 || sx >= x1) continue;
          const i = (sy * page.width + sx) * 4;
          const a = page.data[i + 3];
          w += a;
          r += page.data[i] * a;
          g += page.data[i + 1] * a;
          b += page.data[i + 2] * a;
        }
      }
      if (w === 0) continue;
      const o = (y * page.width + x) * 4;
      out.data[o] = Math.round(r / w);
      out.data[o + 1] = Math.round(g / w);
      out.data[o + 2] = Math.round(b / w);
    }
  }
  return out;
}

export function uvRect(piece: Piece, page: Plate): { x0: number; y0: number; x1: number; y1: number } {
  if (piece.uvs.length % 2 !== 0) throw new Error(`pose_floor: slot "${piece.slot}" has odd UV length ${piece.uvs.length}`);
  if (piece.uvs.length === 0) return { x0: 0, y0: 0, x1: 0, y1: 0 };
  let u0 = Infinity;
  let v0 = Infinity;
  let u1 = -Infinity;
  let v1 = -Infinity;
  for (let i = 0; i < piece.uvs.length; i += 2) {
    const u = piece.uvs[i];
    const v = piece.uvs[i + 1];
    if (!Number.isFinite(u) || !Number.isFinite(v)) {
      throw new Error(`pose_floor: slot "${piece.slot}" has non-finite UV at index ${i}`);
    }
    u0 = Math.min(u0, u);
    u1 = Math.max(u1, u);
    v0 = Math.min(v0, v);
    v1 = Math.max(v1, v);
  }
  return {
    x0: Math.max(0, Math.floor(u0 * page.width)),
    y0: Math.max(0, Math.floor(v0 * page.height)),
    x1: Math.min(page.width, Math.ceil(u1 * page.width)),
    y1: Math.min(page.height, Math.ceil(v1 * page.height)),
  };
}

export function alphaBox(plate: Plate): { x: number; y: number; w: number; h: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let y = 0; y < plate.height; y++) {
    for (let x = 0; x < plate.width; x++) {
      if (plate.data[(y * plate.width + x) * 4 + 3] === 0) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return minX === Infinity ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}
