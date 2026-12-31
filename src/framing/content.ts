import type { Plate, RGBA } from '../../tools/plate.ts';
import { backgroundDistance, checkBackground, checkPlate } from './contrast.ts';

/**
 * A content box in frame pixels, with **real** edges rather than pixel indices.
 *
 * The convention is the one a rasteriser uses: pixel `i` covers `[i, i+1)`, so a
 * box `{ left: 3, right: 7 }` is four whole pixels wide and `{ left: 3.5 }` says
 * the edge runs down the middle of pixel 3.
 */
export interface ContentBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const boxWidth = (b: ContentBox): number => b.right - b.left;
export const boxHeight = (b: ContentBox): number => b.bottom - b.top;

export function unionBoxes(a: ContentBox | null, b: ContentBox | null): ContentBox | null {
  if (!a) return b;
  if (!b) return a;
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  };
}

/** An integer scan window, half-open on the far edges. */
export interface ScanWindow {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Where a rendered plate's content stops, to a fraction of a pixel.
 *
 * ## The sub-pixel part, and why it is worth the paragraph
 *
 * A box read off integer pixel indices is quantised to ±0.5 px per edge, and rung
 * 5 measured this shot's MAE moving 1.35 for a **0.065 px** viewport offset. Half
 * a pixel of framing noise would therefore be louder than most of what an author
 * is trying to hear.
 *
 * So each edge is refined by the mass in its outermost row or column. Anti-aliased
 * coverage scales `backgroundDistance` roughly linearly, so if the first column
 * holding content carries half the mass of the column behind it, the true edge
 * runs about half a pixel in. That model is crude for a wedge — a shape that
 * genuinely narrows towards its edge reads as partial coverage — but it is applied
 * **identically to both sides**, so on similar silhouettes the bias is common-mode
 * and on an exact candidate it cancels outright.
 *
 * `level` is the edge threshold — see `EDGE_FRACTION` for why it is not the bare
 * background tolerance. `within` bounds the scan; it must contain every pixel that
 * could be content, and the caller has that for free from the rasteriser's own
 * destination bounds.
 */
export function contentBoxOfPlate(
  plate: Plate,
  background: RGBA,
  level: number,
  within?: ScanWindow,
): ContentBox | null {
  checkPlate('contentBoxOfPlate plate', plate);
  checkBackground(background);
  if (!Number.isFinite(level) || level < 0) {
    throw new Error(`contentBoxOfPlate level is ${level}, expected a finite non-negative contrast threshold`);
  }
  if (within) {
    for (const edge of ['minX', 'minY', 'maxX', 'maxY'] as const) {
      if (!Number.isInteger(within[edge])) throw new Error(`contentBoxOfPlate window ${edge} is ${within[edge]}, expected an integer pixel edge`);
    }
  }
  const x0 = Math.max(0, within?.minX ?? 0);
  const y0 = Math.max(0, within?.minY ?? 0);
  const x1 = Math.min(plate.width, within?.maxX ?? plate.width);
  const y1 = Math.min(plate.height, within?.maxY ?? plate.height);
  if (x1 <= x0 || y1 <= y0) return null;

  const columns = new Float64Array(plate.width);
  const rows = new Float64Array(plate.height);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const d = backgroundDistance(plate, x, y, background);
      if (d <= level) continue;
      columns[x] += d;
      rows[y] += d;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (!Number.isFinite(minX)) return null;
  return {
    left: minX + inset(columns, minX, 1),
    right: maxX + 1 - inset(columns, maxX, -1),
    top: minY + inset(rows, minY, 1),
    bottom: maxY + 1 - inset(rows, maxY, -1),
  };
}

/**
 * How far inside its own pixel an edge sits, from the mass either side of it.
 *
 * `towards` points into the shape. A full outer line (as much mass as the line
 * behind it) insets nothing; an outer line with none of it insets a whole pixel,
 * which is the limit rather than a case that happens — a line with no mass is not
 * the edge.
 */
function inset(mass: Float64Array, edge: number, towards: 1 | -1): number {
  const inner = mass[edge + towards];
  if (!inner || inner <= 0) return 0;
  return Math.max(0, Math.min(1, 1 - mass[edge] / inner));
}
