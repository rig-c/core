import type { CompiledImage } from '../../types.ts';
import type { Plate } from '../../../tools/plate.ts';

/**
 * The grid a mesh's vertices are in, and the grid a sheet made for its part is in.
 *
 * The vertices are in the PLATE's grid — the texels the part's alpha is read
 * off (`partPlate`). A sheet is made beside the art, at the drawing's size,
 * which is what `CompiledImage.width/height` are on every route. The two are
 * one grid on a loose part and on a page at scale 1; on a page that declares a
 * `scale:` other than 1 the plate is the drawing times that scale, and `scaled`
 * carries the drawing's size and the stated scale (issue #762).
 */
export interface SheetGrid {
  /** The plate's size, in the grid the vertices are in. */
  partWidth: number;
  partHeight: number;
  /** The drawing's size and the page's stated `scale:`, when that is not 1. */
  scaled?: { width: number; height: number; scale: number };
}

/** The grid a sheet for this part is read in: the plate's, and the drawing's beside it on a `scale:` page. */
export function sheetGridOf(img: CompiledImage, plate: Plate): SheetGrid {
  return img.atlasScale === undefined
    ? { partWidth: plate.width, partHeight: plate.height }
    : { partWidth: plate.width, partHeight: plate.height, scaled: { width: img.width, height: img.height, scale: img.atlasScale } };
}

/**
 * Where a vertex at a plate position lands on a sheet read in `grid` — the
 * position itself, or on a `scale:` page the same point of the drawing: the
 * texel position times the ratio of the drawing to the plate, which is the
 * atlas's stated scale undone. Two numbers the compiler was handed, divided;
 * nothing resampled, nothing chosen.
 */
export function sheetRatio(grid: SheetGrid): readonly [number, number] {
  return grid.scaled === undefined
    ? [1, 1]
    : [grid.scaled.width / grid.partWidth, grid.scaled.height / grid.partHeight];
}
