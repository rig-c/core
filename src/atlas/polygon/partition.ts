import type { PassTally, Rect } from '../packing.ts';
import { splitFree } from './split.ts';

/** `splitFreeByCell`'s near list, kept between calls for the same reason. */
const splitNear: Rect[] = [];

/**
 * Every band of one placed cell split out of the first `length` entries of
 * `free` (`splitFree`, once per band, top to bottom); returns the new length.
 *
 * ⭐ **The list is split near the cell only** (issue #1165). Before a cell's
 * bands are split, the list is parted once into the entries that touch the
 * bands' bounding box — overlapping it or sharing an edge with it — and the
 * rest; every band is then split over the near part alone, and the far part is
 * written back first, the near part after it. Nothing the far part holds could
 * have been read:
 *
 *   * a far entry does not overlap any band (every band lies inside the box),
 *     so every split leaves it untouched — kept as it is, never tested;
 *   * a far entry contains no piece any band cuts. A piece cut from the left of
 *     a band ends at the band's left edge `x` and keeps a row `y` of the band
 *     (its parent overlapped the band), so a container of it holds the texel
 *     `(x − 1, y)` — inside the box or against its left edge, which an entry
 *     that neither overlaps the box nor shares an edge with it cannot hold.
 *     Likewise for the other three sides. And every piece is cut from a near
 *     entry, so it is in the near part for the next band.
 *
 * So every split makes the decisions over the near part that it makes over the
 * whole list, and the far part comes through every split unchanged. ⚠️ What
 * changes is the ORDER of the list: the far entries move ahead of the near ones.
 * That decides nothing, because nothing that reads the list reads its order:
 *
 *   * a split keeps every untouched entry, and keeps a piece unless another
 *     usable entry contains it, the later index losing only between two equal
 *     rectangles — and which of two equal rectangles survives is invisible,
 *     they are the same rectangle — so the SET of rectangles after a split is
 *     a function of the set before it;
 *   * a candidate is chosen by a total order on its score, its free
 *     rectangle's corner and its anchor (`packOnePageByFootprint`); two free
 *     rectangles that tie on all of those put the cell at the same place.
 *
 * So the placements are the ones the whole-list split makes, decision for
 * decision. What it saves: on three production rigs the near part is 10 to 22 %
 * of the list (about 90 entries of 940 on the slowest), and each of a cell's
 * 50 or so bands read the whole list. `partition: false` splits every band over
 * the whole list in order, as before — kept so the selftest can plant the
 * work back (`PK106`) and hold that the pages do not move (`PK94`, through
 * `edgeIndex: false`, which splits the whole list too).
 */
export function splitFreeByCell(
  free: Rect[],
  length: number,
  cellX: number,
  cellY: number,
  rects: readonly Rect[],
  minW: number,
  minH: number,
  edgeIndex: boolean,
  partition: boolean,
  tally?: PassTally,
): number {
  if (!edgeIndex || !partition) {
    let n = length;
    for (const r of rects) n = splitFree(free, n, { x: cellX + r.x, y: cellY + r.y, w: r.w, h: r.h }, minW, minH, edgeIndex, tally);
    return n;
  }
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of rects) {
    x0 = Math.min(x0, cellX + r.x);
    y0 = Math.min(y0, cellY + r.y);
    x1 = Math.max(x1, cellX + r.x + r.w);
    y1 = Math.max(y1, cellY + r.y + r.h);
  }
  const near = splitNear;
  let nNear = 0;
  let nFar = 0;
  for (let k = 0; k < length; k++) {
    const fr = free[k];
    if (fr.x <= x1 && fr.x + fr.w >= x0 && fr.y <= y1 && fr.y + fr.h >= y0) near[nNear++] = fr;
    else free[nFar++] = fr;
  }
  if (tally !== undefined) tally.entriesRead += length;
  for (const r of rects) nNear = splitFree(near, nNear, { x: cellX + r.x, y: cellY + r.y, w: r.w, h: r.h }, minW, minH, true, tally);
  for (let k = 0; k < nNear; k++) free[nFar + k] = near[k];
  return nFar + nNear;
}
