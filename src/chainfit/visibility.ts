import type { Plate } from '../../tools/plate.ts';
import { hypot2 } from '../numeric.ts';
import type { Samples } from '../pose.ts';
import { DEG } from './similarity.ts';

/**
 * Alpha, 0..255, at which a pixel of a later-drawn part counts as covering.
 *
 * The same threshold the 2026-09-03 measurement run's occluder masks used, and it
 * is a threshold rather than a blend because the question is binary: either this
 * pixel of the frame is evidence about this part, or it is evidence about the
 * thing in front of it.
 */
export const OCCLUDER_ALPHA = 96;

/** A part's placement in the frame's own pixels, before it is measured. */
export interface PartPlace {
  cx: number;
  cy: number;
  rotDeg: number;
  /** Frame pixels per part pixel. */
  scale: number;
}

// ---------------------------------------------------------------------------
// the mask
// ---------------------------------------------------------------------------

/**
 * Stamp one placed part's own coverage into a frame-sized mask.
 *
 * ⚠️ Walked over the DESTINATION pixels and inverse-mapped, not forward from the
 * part's pixels. Forward stamping leaves holes wherever the placement magnifies —
 * one part pixel then covers several frame pixels and only one of them is written
 * — and a mask with holes lets an occluder's pixels back into a child's objective
 * in a lattice, which is worse than not masking at all because it looks masked.
 */
export function stampCover(into: Uint8Array, width: number, height: number, part: Plate, pl: PartPlace): void {
  if (!(pl.scale > 0)) return;
  const cos = Math.cos(pl.rotDeg * DEG);
  const sin = Math.sin(pl.rotDeg * DEG);
  const halfW = part.width / 2;
  const halfH = part.height / 2;
  const reach = hypot2(halfW, halfH) * pl.scale + 1;
  const x0 = Math.max(0, Math.floor(pl.cx - reach));
  const x1 = Math.min(width - 1, Math.ceil(pl.cx + reach));
  const y0 = Math.max(0, Math.floor(pl.cy - reach));
  const y1 = Math.min(height - 1, Math.ceil(pl.cy + reach));
  for (let fy = y0; fy <= y1; fy++) {
    const row = fy * width;
    for (let fx = x0; fx <= x1; fx++) {
      if (into[row + fx] === 1) continue;
      const dx = fx + 0.5 - pl.cx;
      const dy = fy + 0.5 - pl.cy;
      const u = (dx * cos + dy * sin) / pl.scale + halfW;
      const v = (-dx * sin + dy * cos) / pl.scale + halfH;
      if (u < 0 || v < 0 || u >= part.width || v >= part.height) continue;
      if (part.data[(Math.floor(v) * part.width + Math.floor(u)) * 4 + 3] < OCCLUDER_ALPHA) continue;
      into[row + fx] = 1;
    }
  }
}

/** A part's own visible pixels under a cover mask, in the part's own space. */
export interface VisibleSet {
  keep: Uint8Array;
  /** Alpha weight the cover leaves, and the part's whole alpha weight. */
  weight: number;
  total: number;
  /** Part pixels the residual will rest on. */
  pixels: number;
}

export function visibleMask(part: Plate, pl: PartPlace, cover: Uint8Array, width: number, height: number): VisibleSet {
  const keep = new Uint8Array(part.width * part.height);
  const cos = Math.cos(pl.rotDeg * DEG) * pl.scale;
  const sin = Math.sin(pl.rotDeg * DEG) * pl.scale;
  let weight = 0;
  let total = 0;
  let pixels = 0;
  for (let y = 0; y < part.height; y++) {
    for (let x = 0; x < part.width; x++) {
      const a = part.data[(y * part.width + x) * 4 + 3];
      if (a === 0) continue;
      const w = a / 255;
      total += w;
      const u = x + 0.5 - part.width / 2;
      const v = y + 0.5 - part.height / 2;
      const fx = pl.cx + u * cos - v * sin;
      const fy = pl.cy + u * sin + v * cos;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      // ⭐ Off the canvas is NOT covered: nothing is drawn over it, it simply is
      // not in the picture. It stays in the visible set and the objective charges
      // it the full 1, which is how a placement that hangs the part off the frame
      // pays for it instead of being excused by the mask.
      if (ix >= 0 && iy >= 0 && ix < width && iy < height && cover[iy * width + ix] === 1) continue;
      keep[y * part.width + x] = 1;
      weight += w;
      pixels++;
    }
  }
  return { keep, weight, total, pixels };
}

/** Which SAMPLES of a part survive its visible mask, and their weight. */
export function keptSamples(samples: Samples, keep: Uint8Array, part: Plate): { flags: Uint8Array; weight: number } {
  const flags = new Uint8Array(samples.count);
  let weight = 0;
  for (let i = 0; i < samples.count; i++) {
    // `u + width/2` is exactly the centre of the mip cell this sample averages,
    // in full-resolution part pixels, so this reads the mask where the sample is.
    const px = Math.floor(samples.u[i] + part.width / 2);
    const py = Math.floor(samples.v[i] + part.height / 2);
    if (px < 0 || py < 0 || px >= part.width || py >= part.height) continue;
    if (keep[py * part.width + px] === 0) continue;
    flags[i] = 1;
    weight += samples.w[i];
  }
  return { flags, weight };
}
