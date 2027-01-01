import type { Plate } from '../../../tools/plate.ts';
import { DEG } from '../coarse.ts';
import type { PosePlacement } from '../legibility.ts';
import type { Level } from '../pixels.ts';
import { UNEXPLAINED_TOLERANCE } from '../settings.ts';
import { normaliseDegrees, roundTo, type Candidate } from './candidate.ts';
import { errBilinear } from './scoring.ts';

/** The reported numbers, taken at full resolution over EVERY part pixel rather than a sample of them. */
export function measure(
  level: Level,
  plate: Plate,
  part: Plate,
  anchorX: number,
  anchorY: number,
  cand: Candidate,
): Omit<PosePlacement, 'x' | 'y' | 'rotationDeg' | 'scale'> {
  const cos = Math.cos(cand.rotDeg * DEG) * cand.scale;
  const sin = Math.sin(cand.rotDeg * DEG) * cand.scale;
  let weight = 0;
  let acc = 0;
  let unexplained = 0;
  let off = 0;
  let onMaterial = 0;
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
      const u = x + 0.5 - anchorX;
      const v = y + 0.5 - anchorY;
      const fx = cand.cx + u * cos - v * sin;
      const fy = cand.cy + u * sin + v * cos;
      weight += w;
      if (fx < minX) minX = fx;
      if (fx > maxX) maxX = fx;
      if (fy < minY) minY = fy;
      if (fy > maxY) maxY = fy;
      const inside = fx >= 0 && fy >= 0 && fx < level.width && fy < level.height;
      if (!inside) off += w;
      const err = errBilinear(level, plate, fx, fy, part.data[i], part.data[i + 1], part.data[i + 2]);
      acc += w * err;
      if (err > UNEXPLAINED_TOLERANCE) unexplained += w;
      if (inside) {
        const ix = Math.min(level.width - 1, Math.floor(fx));
        const iy = Math.min(level.height - 1, Math.floor(fy));
        onMaterial += w * (level.data[(iy * level.width + ix) * 4 + 3] / 255);
      }
    }
  }
  if (weight === 0) {
    return { residual: 1, unexplained: 1, offCanvas: 1, footprint: 0, bbox: { x: 0, y: 0, width: 0, height: 0 } };
  }
  return {
    residual: acc / weight,
    unexplained: unexplained / weight,
    offCanvas: off / weight,
    // One part pixel covers `scale²` frame pixels, so this is the frame area the
    // placement actually accounts for — which is what separates two placements
    // whose per-pixel residuals are the same.
    footprint: onMaterial * cand.scale * cand.scale,
    bbox: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
  };
}

/** A finished candidate, converted into the report's own frame of reference. */
export function toPlacement(part: Plate, anchorX: number, anchorY: number, cand: Candidate, stats: ReturnType<typeof measure>): PosePlacement {
  const cos = Math.cos(cand.rotDeg * DEG) * cand.scale;
  const sin = Math.sin(cand.rotDeg * DEG) * cand.scale;
  const ou = part.width / 2 - anchorX;
  const ov = part.height / 2 - anchorY;
  return {
    x: roundTo(cand.cx + ou * cos - ov * sin, 3),
    y: roundTo(cand.cy + ou * sin + ov * cos, 3),
    rotationDeg: roundTo(normaliseDegrees(cand.rotDeg), 3),
    scale: roundTo(cand.scale, 5),
    residual: roundTo(stats.residual, 5),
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
