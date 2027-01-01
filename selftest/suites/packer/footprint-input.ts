import { footprintCell, footprintPass, type CellShape, type FootprintAnchors } from '../../../src/atlas.ts';
import { CompileError } from '../../../src/errors.ts';
import type { PackerContext } from './context.ts';

export function checkFootprintInput(say: PackerContext['say']): void {
  const cell = footprintCell(3, 2, 0);
  const missed: string[] = [];
  function check(shapes: CellShape[], detail: string, w = 6, h = 2, anchors: FootprintAnchors = 'box') {
    try {
      footprintPass(shapes, w, h, anchors);
    } catch (error) {
      if (error instanceof CompileError && error.code === 'CE_ATLAS_FOOTPRINT_INPUT' &&
          error.message === `footprint pass: ${detail}`) return;
    }
    missed.push(detail);
  }
  for (const edge of [NaN, Infinity, -1, 0, 0.5, 1e40, Math.fround(-1e40)]) {
    check([cell], `page is ${edge}x2, expected positive safe integer dimensions`, edge);
    check([cell], `page is 6x${edge}, expected positive safe integer dimensions`, 6, edge);
    check([{ ...cell, width: edge }], `cell[0] is ${edge}x2, expected positive safe integer dimensions`);
  }
  check({} as CellShape[], 'shapes is object, expected an array of footprint cells');
  check(new Array<CellShape>(1), 'cell[0] is undefined, expected a footprint cell');
  check([{ ...cell, bbox: { ...cell.bbox, x: NaN } }], 'cell[0].bbox is 3x2 at NaN,0, expected an integer rectangle inside 3x2');
  check([{ ...cell, rects: [] }], 'cell[0].rects is 0 bands, expected a nonempty array of bands');
  check([{ ...cell, rects: [{ ...cell.bbox, y: 1 }] }], 'cell[0].rects[0] is 3x2 at 0,1, expected an integer rectangle inside 3x2');
  check([{ ...cell, mask: new Uint8Array(5) }], 'cell[0].mask is 5 entries, expected a Uint8Array of length 6');
  for (const key of ['__proto__', 'constructor']) {
    check([cell], `anchors is ${key}, expected box, box-or-cell, box-else-cell, best-of`, 6, 2, key as FootprintAnchors);
  }
  // A band can be in bounds but fail to cover the mask. The independent
  // overlap check still has to catch that after the free list admits it.
  const corner = { x: 0, y: 0, w: 1, h: 1 };
  const broken = { ...cell, rects: [corner], bbox: corner };
  let overlap = false;
  try {
    footprintPass([broken, broken], 6, 2);
  } catch (error) {
    overlap = error instanceof CompileError && error.code === 'CE_ATLAS_INTERNAL_FOOTPRINT_OVERLAP' &&
      error.message === 'internal: the footprint pass placed a 3x2 cell at 1,0 over the footprint of the 3x2 cell at 0,0';
  }
  if (!overlap) missed.push('independent footprint overlap');
  const repeat = footprintPass([cell, cell], 6, 2).rects;
  const valid = repeat[0]?.x === 0 && repeat[1]?.x === 3 && footprintPass([], 6, 2).rects.length === 0 &&
    footprintPass([cell], 2, 2).rects[0] === null;
  say('PK109_FOOTPRINT_PASS_REFUSES_INVALID_GEOMETRY_BEFORE_PLACEMENT', valid && !missed.length,
    `repeated, empty and oversize cells handled: ${valid}, missed refusals: ${missed.join(' / ') || 'none'}`,
    'an unordered comparison can let NaN through both the fit test and the page bounds');
}
