import { CompileError } from '../errors.ts';
import { type FootprintAnchors, DEFAULT_FOOTPRINT_ANCHORS, type Rect, type PassTally, emptyTally } from './packing.ts';
import type { CellShape } from './cells.ts';
import { minimumBox } from './polygon/geometry.ts';
import { placeFootprints } from './polygon/pass.ts';

/** Keep the compiler error dependency at the boundary of the placement algorithm. */
export function packOnePageByFootprint(
  shapes: readonly CellShape[],
  pageW: number,
  pageH: number,
  maxBottom = Infinity,
  stopAtMiss = false,
  edgeIndex = true,
  tally?: PassTally,
  anchors: FootprintAnchors = DEFAULT_FOOTPRINT_ANCHORS,
  partition = true,
): Array<Rect | null> {
  const box = minimumBox(shapes, pageW, pageH, anchors);
  if ('field' in box) {
    const { field, found, required } = box;
    throw new CompileError(`footprint pass: ${field} is ${found}, expected ${required}`, 'CE_ATLAS_FOOTPRINT_INPUT');
  }
  const result = placeFootprints(shapes, pageW, pageH, { ...box, maxBottom, stopAtMiss, edgeIndex, tally, anchors, partition });
  if (Array.isArray(result)) return result;
  const { shape, put, other } = result;
  throw new CompileError(
    `internal: the footprint pass placed a ${shape.width}x${shape.height} cell at ${put.x},${put.y} over ` +
      `the footprint of the ${other.shape.width}x${other.shape.height} cell at ${other.x},${other.y}`, 'CE_ATLAS_INTERNAL_FOOTPRINT_OVERLAP',
  );
}

/**
 * One footprint pass on an empty `pageW x pageH` page, run to its end, with
 * what it counted — exported for `tools/pack_anchor.ts` (issue #1104).
 */
export function footprintPass(
  shapes: readonly CellShape[],
  pageW: number,
  pageH: number,
  anchors: FootprintAnchors = DEFAULT_FOOTPRINT_ANCHORS,
): { rects: Array<{ x: number; y: number; w: number; h: number } | null>; tally: PassTally } {
  const tally = emptyTally();
  const rects = packOnePageByFootprint(shapes, pageW, pageH, Infinity, false, true, tally, anchors);
  return { rects, tally };
}
