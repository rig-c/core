import type { Plate } from '../../tools/plate.ts';
import { errBilinear, type Level, normaliseDegrees, roundTo, UNEXPLAINED_TOLERANCE } from '../pose.ts';
import type { ChainFitPlacement } from './contract.ts';
import { DEG } from './similarity.ts';
import type { PartPlace, VisibleSet } from './visibility.ts';

interface Measured {
  residual: number;
  visibleShare: number;
  scoredPixels: number;
  unexplained: number;
  offCanvas: number;
  footprint: number;
  bbox: { x: number; y: number; width: number; height: number };
}

/**
 * The reported numbers, over EVERY visible pixel of the part rather than a sample
 * of them — and over the frozen set, which is the set the search minimised.
 */
export function measure(part: Plate, pl: PartPlace, frozen: VisibleSet, level: Level, plate: Plate): Measured {
  const cos = Math.cos(pl.rotDeg * DEG) * pl.scale;
  const sin = Math.sin(pl.rotDeg * DEG) * pl.scale;
  let acc = 0;
  let unexplained = 0;
  let onMaterial = 0;
  let off = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let y = 0; y < part.height; y++) {
    for (let x = 0; x < part.width; x++) {
      const i = (y * part.width + x) * 4;
      const a = part.data[i + 3];
      if (a === 0) continue;
      const w = a / 255;
      const u = x + 0.5 - part.width / 2;
      const v = y + 0.5 - part.height / 2;
      const fx = pl.cx + u * cos - v * sin;
      const fy = pl.cy + u * sin + v * cos;
      if (fx < minX) minX = fx;
      if (fx > maxX) maxX = fx;
      if (fy < minY) minY = fy;
      if (fy > maxY) maxY = fy;
      const inside = fx >= 0 && fy >= 0 && fx < level.width && fy < level.height;
      if (!inside) off += w;
      if (frozen.keep[y * part.width + x] === 0) continue;
      const err = errBilinear(level, plate, fx, fy, part.data[i], part.data[i + 1], part.data[i + 2]);
      acc += w * err;
      if (err > UNEXPLAINED_TOLERANCE) unexplained += w;
      if (inside) {
        const ix = Math.min(level.width - 1, Math.floor(fx));
        const iy = Math.min(level.height - 1, Math.floor(fy));
        onMaterial += w * (plate.data[(iy * level.width + ix) * 4 + 3] / 255);
      }
    }
  }
  const denom = frozen.weight > 0 ? frozen.weight : 1;
  const total = frozen.total > 0 ? frozen.total : 1;
  return {
    residual: frozen.weight > 0 ? acc / denom : 1,
    visibleShare: frozen.weight / total,
    scoredPixels: frozen.pixels,
    unexplained: frozen.weight > 0 ? unexplained / denom : 1,
    offCanvas: off / total,
    // One part pixel covers `scale²` frame pixels, so this is the frame area the
    // placement accounts for over the pixels it was allowed to claim.
    footprint: onMaterial * pl.scale * pl.scale,
    bbox: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
  };
}

export function toPlacement(
  pl: PartPlace,
  link: { hingeDeg: number; stretch: number } | null,
  setupRotation: number,
  stats: Measured,
  visibleShareAtFit: number,
): ChainFitPlacement {
  return {
    x: roundTo(pl.cx, 3),
    y: roundTo(pl.cy, 3),
    rotationDeg: roundTo(normaliseDegrees(pl.rotDeg), 3),
    scale: roundTo(pl.scale, 5),
    hingeDeg: link === null ? null : roundTo(normaliseDegrees(link.hingeDeg), 3),
    localRotationDeg: link === null ? null : roundTo(normaliseDegrees(setupRotation + link.hingeDeg), 3),
    stretch: link === null ? null : roundTo(link.stretch, 5),
    residual: roundTo(stats.residual, 5),
    visibleShare: roundTo(stats.visibleShare, 4),
    scoredPixels: stats.scoredPixels,
    visibleShareAtFit: roundTo(visibleShareAtFit, 4),
    unexplained: roundTo(stats.unexplained, 4),
    offCanvas: roundTo(stats.offCanvas, 4),
    footprint: roundTo(stats.footprint, 1),
    bbox: {
      x: roundTo(stats.bbox.x, 2),
      y: roundTo(stats.bbox.y, 2),
      width: roundTo(stats.bbox.width, 2),
      height: roundTo(stats.bbox.height, 2),
    },
  };
}
