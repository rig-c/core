import type { Plate } from '../../tools/plate.ts';
import { SHEET_COLUMNS, SHEET_GAP } from '../render_shared.ts';
import { textWidth, GLYPH_H } from '../../tools/font5x7.ts';

// ---------------------------------------------------------------------------
// the contact sheet — see `SheetCheck`
// ---------------------------------------------------------------------------

/** Counts and pixel dimensions are discrete. NaN bypasses both aspect comparisons. */
export function validGridSize(tiles: number, pixelWidth: number, pixelHeight: number): boolean {
  return [tiles, pixelWidth, pixelHeight].every((value) => Number.isSafeInteger(value) && value > 0);
}

/** A sheet's grid, in the terms the tiles are cut out with. */
interface SheetGeometry {
  columns: number;
  rows: number;
  tileWidth: number;
  tileHeight: number;
  /** Tile pixels per frame pixel. */
  tileScale: number;
}

/**
 * A sheet's grid, **measured off the sheet** rather than taken on trust.
 *
 * `frames.json` records the frame count and the world box; it does not record the
 * tile size, because `--tile` is a per-run choice and the sheet's own dimensions
 * state the answer exactly. With `n` tiles in `c` columns the sheet is
 * `c·(w+1)+1` by `ceil(n/c)·(h+1)+1`, so a column count either divides both
 * dimensions exactly or is wrong — and the surviving candidate has to agree with
 * the frames' own aspect ratio as well, since both tile sides came from one scale.
 *
 * `SHEET_COLUMNS` is tried first because it is the contract
 * `bench/render_reference.ts` writes; the search behind it is what keeps a sheet
 * rendered by something else readable, and what makes a mismatch a **named
 * refusal** rather than a silent misread of somebody's grid.
 */
export function sheetGeometry(
  sheet: Plate,
  tiles: number,
  pixelWidth: number,
  pixelHeight: number,
): SheetGeometry | null {
  if (!validGridSize(tiles, pixelWidth, pixelHeight)) return null;
  const candidates = [SHEET_COLUMNS, ...Array.from({ length: Math.min(tiles, 64) }, (_, i) => i + 1)];
  const slack = 1 / Math.max(pixelWidth, pixelHeight);
  let best: { geometry: SheetGeometry; error: number } | null = null;
  for (const columns of candidates) {
    if (columns > tiles) continue;
    const across = sheet.width - SHEET_GAP;
    const rows = Math.ceil(tiles / columns);
    const down = sheet.height - SHEET_GAP;
    if (across % columns !== 0 || down % rows !== 0) continue;
    const tileWidth = across / columns - SHEET_GAP;
    const tileHeight = down / rows - SHEET_GAP;
    if (tileWidth < 1 || tileHeight < 1) continue;
    // Both tile sides are one scale, rounded — so the two ratios agree to within
    // the rounding, and a grid that does not is a different grid.
    const error = Math.abs(tileWidth / pixelWidth - tileHeight / pixelHeight);
    if (error > slack) continue;
    const geometry = { columns, rows, tileWidth, tileHeight, tileScale: tileWidth / pixelWidth };
    if (best === null || error < best.error) best = { geometry, error };
    if (columns === SHEET_COLUMNS) break;
  }
  return best === null ? null : best.geometry;
}

/**
 * The label burned into a tile's corner, as a box to leave out of the comparison.
 *
 * `bench/render_reference.ts` paints the frame's index at `(2, 2)` in the tile at
 * scale 1, and the candidate does not draw it. Left in, it would add the same
 * constant to every tile and a bigger one to four-digit frames than to one-digit
 * ones — a difference that is a fact about the labeller. The box is derived from
 * the font's own metrics, with a pixel of margin, rather than measured once and
 * written down.
 */
export function labelBox(index: number): { width: number; height: number } {
  return { width: 2 + textWidth(String(index), 1) + 1, height: 2 + GLYPH_H + 1 };
}
