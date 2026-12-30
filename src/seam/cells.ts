import type { Plate } from '../../tools/plate.ts';
import { DRAWN_ALPHA } from '../passthrough.ts';
import { type Piece, projector, rasterisePiece, type Viewport } from '../render_shared.ts';
import { checkPieces } from './evidence.ts';
import { centreX, centreY, gridOf } from './grid.ts';
import { SeamError, type SeamBox, type SeamCell, type SeamCellReader, type SeamFrame, type SeamGrid } from './types.ts';

/**
 * Lazy setup raster, once per distinct cell side. Slot occupancy uses the same
 * positive rendered-alpha traversal as gap coverage, without source-over hiding
 * the layer below. Repeated fragments of one slot are one layer.
 */
export function setupCellReader(setup: () => readonly Piece[], pages: ReadonlyMap<string, Plate>): SeamCellReader {
  const cache = new Map<number, { viewport: Viewport; names: string[]; top: Int32Array; under: Int32Array } | null>();
  let pieces: readonly Piece[] | undefined;
  return (cells, side) => {
    if (cells.length === 0) return;
    if (!Number.isFinite(side) || side <= 0) throw new SeamError(`setup cell side ${side}: expected a finite positive length`);
    for (const [i, point] of cells.entries()) {
      if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) throw new SeamError(`setup cells[${i}] at (${point?.x}, ${point?.y}): expected finite coordinates`);
    }
    if (!cache.has(side)) {
      if (pieces === undefined) {
        const sampled = setup();
        checkPieces('setup', sampled);
        pieces = sampled;
      }
      if (pieces.length === 0) cache.set(side, null);
      else {
        const { viewport } = gridOf([], side, pieces);
        const top = new Int32Array(viewport.width * viewport.height).fill(-1);
        const under = new Int32Array(top.length).fill(-1);
        const names = [...new Set(pieces.map(p => p.slot))];
        const ids = new Map(names.map((name, i) => [name, i]));
        const project = projector(viewport);
        for (const piece of pieces) {
          const page = pages.get(piece.page);
          if (page === undefined) throw new SeamError(`setup slot "${piece.slot}" samples missing atlas page "${piece.page}"; available [${[...pages.keys()].join(', ')}]`);
          const id = ids.get(piece.slot)!;
          rasterisePiece(page, piece, project, viewport, (x, y, _r, _g, _b, alpha) => {
            const k = y * viewport.width + x;
            if (alpha > 0 && top[k] !== id) { under[k] = top[k]; top[k] = id; }
          });
        }
        cache.set(side, { viewport, names, top, under });
      }
    }
    const read = cache.get(side);
    for (const cell of cells) {
      cell.setupTop = null; cell.setupUnder = null;
      if (read == null) continue;
      const { viewport, names, top, under } = read;
      const x = Math.round((cell.x - viewport.minX) / side - 0.5);
      const y = Math.round((viewport.maxY - cell.y) / side - 0.5);
      if (x < 0 || y < 0 || x >= viewport.width || y >= viewport.height) continue;
      const k = y * viewport.width + x;
      cell.setupTop = names[top[k]] ?? null;
      cell.setupUnder = names[under[k]] ?? null;
    }
  };
}

/** The cells counted of one kind on one frame, before they become a hit. */
export interface Cells {
  px: number;
  box: SeamBox | null;
  cells?: SeamCell[];
}

/**
 * Positive alpha of the transparent skeleton composite, on the pair's cell grid.
 * The renderer emits rounded alpha bytes through this same traversal, including
 * tint, UV windows and already-clipped pieces. Source-over cannot erase positive
 * alpha: OR of positive emissions is exactly composite alpha > 0. No background
 * enters, and the pair's half-opacity outline is not this test.
 */
export function frameAlphaCells(pieces: readonly Piece[], pages: ReadonlyMap<string, Plate>, viewport: Viewport, half: boolean): Uint8Array {
  const cells = new Uint8Array(viewport.width * viewport.height);
  const project = projector(viewport);
  for (const piece of pieces) {
    const page = pages.get(piece.page);
    if (page === undefined) throw new SeamError(`slot "${piece.slot}" samples atlas page "${piece.page}", which is not among [${[...pages.keys()].join(', ')}]`);
    rasterisePiece(page, piece, project, viewport, (x, y, _r, _g, _b, alpha) => {
      if (half ? alpha >= DRAWN_ALPHA : alpha > 0) cells[y * viewport.width + x] = 1;
    });
  }
  return cells;
}

const emptyCells = (): Cells => ({ px: 0, box: null });
export function takeCell(into: Cells, qx: number, qy: number, cell: number): void {
  into.px++;
  const h = cell / 2;
  into.box ??= [Infinity, Infinity, -Infinity, -Infinity];
  into.box[0] = Math.min(into.box[0], qx - h);
  into.box[1] = Math.min(into.box[1], qy - h);
  into.box[2] = Math.max(into.box[2], qx + h);
  into.box[3] = Math.max(into.box[3], qy + h);
}

/**
 * Symbolic nonzero source-over contribution per named slot. Later alpha 255
 * erases earlier contributions; any positive emission of that slot adds one.
 * Partial alpha cannot erase a nonzero contribution. Traverse EVERY fragment,
 * including multiple pieces of the same slot and clipped source meshes.
 * Exposure asks a separate counterfactual: would removing this slot leave
 * alpha zero? It therefore excludes even faint art of any other slot, before
 * OR after the named slot. No setup comparison or seam band enters.
 */
export function slotCells(frame: SeamFrame, pages: ReadonlyMap<string, Plate>, grid: SeamGrid, slots: readonly string[]): { visible: Uint8Array; exposure: Cells }[] {
  const n = grid.viewport.width * grid.viewport.height;
  const masks = slots.map(() => ({ visible: new Uint8Array(n), own: new Uint8Array(n), other: new Uint8Array(n), exposure: emptyCells() }));
  const project = projector(grid.viewport);
  for (const piece of frame.pieces) {
    const page = pages.get(piece.page);
    if (page === undefined) throw new SeamError(`slot "${piece.slot}" samples atlas page "${piece.page}", which is not among [${[...pages.keys()].join(', ')}]`);
    rasterisePiece(page, piece, project, grid.viewport, (x, y, _r, _g, _b, alpha) => {
      const k = y * grid.viewport.width + x;
      for (let i = 0; i < slots.length; i++) {
        const m = masks[i];
        if (alpha === 255) m.visible[k] = 0;
        if (alpha > 0) {
          if (piece.slot === slots[i]) m.own[k] = m.visible[k] = 1;
          else m.other[k] = 1;
        }
      }
    });
  }
  for (const m of masks) for (let k = 0; k < n; k++) if (m.own[k] && !m.other[k]) {
    takeCell(m.exposure, centreX(grid, k % grid.viewport.width), centreY(grid, Math.floor(k / grid.viewport.width)), grid.cell);
  }
  return masks;
}
