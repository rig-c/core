import type { Plate } from '../../tools/plate.ts';
import type { Piece, Viewport } from '../render_shared/pose.ts';
import { rasterisePiece } from '../render_shared/raster.ts';
import { projector } from '../render_shared/viewport.ts';
import { DRAWN_ALPHA } from './types.ts';

/** The cells `piece` draws at half opacity or more over `viewport`, row major, 1 where drawn. */
export function drawnCells(piece: Piece, page: Plate, viewport: Viewport): Uint8Array {
  const cells = new Uint8Array(viewport.width * viewport.height);
  rasterisePiece(page, piece, projector(viewport), viewport, (px, py, _r, _g, _b, a) => {
    if (a >= DRAWN_ALPHA) cells[py * viewport.width + px] = 1;
  });
  return cells;
}

/**
 * Whether `piece` draws the world point (x, y) at half opacity or more — the
 * renderer's own traversal over a one-cell grid centred on the point, so the
 * test is the frame's pixel test and nothing re-derived beside it.
 */
export function drawsAt(piece: Piece, page: Plate, x: number, y: number, cell: number): boolean {
  const viewport: Viewport = { minX: x - cell / 2, minY: y - cell / 2, maxX: x + cell / 2, maxY: y + cell / 2, scale: 1 / cell, width: 1, height: 1 };
  let drawn = false;
  rasterisePiece(page, piece, projector(viewport), viewport, (_px, _py, _r, _g, _b, a) => {
    if (a >= DRAWN_ALPHA) drawn = true;
  });
  return drawn;
}
