import type { CellShape } from '../cells.ts';
import { FOOTPRINT_ANCHORS, type FootprintAnchors, type Rect } from '../packing.ts';

function invalid(field: string, found: string, required: string) {
  return { field, found, required };
}

function edge(n: number): boolean {
  return Number.isSafeInteger(n) && n > 0;
}

function inside(r: Rect, width: number, height: number): boolean {
  return r != null && Number.isSafeInteger(r.x) && r.x >= 0 && Number.isSafeInteger(r.y) && r.y >= 0 &&
    edge(r.w) && edge(r.h) && r.x + r.w <= width && r.y + r.h <= height;
}

function describe(r: Rect): string {
  return r == null ? String(r) : `${r.w}x${r.h} at ${r.x},${r.y}`;
}

/**
 * The least box any cell needs sets the sliver cutoff in splitFree. Check
 * geometry on this walk, before an unordered NaN comparison can admit a
 * placement. Bands round outwards, so their limit is the cell, not its box.
 */
export function minimumBox(shapes: readonly CellShape[], pageW: number, pageH: number, anchors: FootprintAnchors) {
  if (!edge(pageW) || !edge(pageH)) return invalid('page', `${pageW}x${pageH}`, 'positive safe integer dimensions');
  if (!FOOTPRINT_ANCHORS.includes(anchors)) return invalid('anchors', String(anchors), FOOTPRINT_ANCHORS.join(', '));
  if (!Array.isArray(shapes)) return invalid('shapes', shapes === null ? 'null' : typeof shapes, 'an array of footprint cells');
  let minW = Infinity;
  let minH = Infinity;
  for (let i = 0; i < shapes.length; i++) {
    const shape: CellShape = shapes[i];
    if (shape == null) return invalid(`cell[${i}]`, String(shape), 'a footprint cell');
    const { width, height, bbox, mask, rects } = shape;
    if (!edge(width) || !edge(height)) return invalid(`cell[${i}]`, `${width}x${height}`, 'positive safe integer dimensions');
    if (!inside(bbox, width, height)) return invalid(`cell[${i}].bbox`, describe(bbox), `an integer rectangle inside ${width}x${height}`);
    if (!(mask instanceof Uint8Array) || mask.length !== width * height) {
      return invalid(`cell[${i}].mask`, `${mask?.length} entries`, `a Uint8Array of length ${width * height}`);
    }
    if (!Array.isArray(rects) || rects.length === 0) return invalid(`cell[${i}].rects`, `${rects?.length} bands`, 'a nonempty array of bands');
    for (let j = 0; j < rects.length; j++) {
      if (!inside(rects[j], width, height)) return invalid(`cell[${i}].rects[${j}]`, describe(rects[j]), `an integer rectangle inside ${width}x${height}`);
    }
    minW = Math.min(minW, bbox.w);
    minH = Math.min(minH, bbox.h);
  }
  return { minW, minH };
}
