import type { Plate } from '../../tools/plate.ts';
import { sameVertices, texelSize } from '../passthrough.ts';
import type { AttachmentRest, Piece } from '../render_shared.ts';
import { checkCoordinates, checkFrame, checkPairs } from './evidence.ts';
import { SeamError, type SeamFrame, type SeamGrid, type SeamPair } from './types.ts';

export const centreX = (g: SeamGrid, px: number): number => g.viewport.minX + (px + 0.5) * g.cell;
export const centreY = (g: SeamGrid, py: number): number => g.viewport.maxY - (py + 0.5) * g.cell;

/** One side of the pair at one frame: its piece as drawn, its setup-pose vertices, its triangles and its page. */
export interface Side {
  piece: Piece;
  rest: readonly number[];
  triangles: readonly number[];
  page: Plate;
}

/** One origin-aligned texel grid, also used when only one named slot draws. */
export function gridOf(sides: readonly Side[], cell: number, extra: readonly Piece[] = []): SeamGrid {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const xy of [...sides.flatMap((side) => [side.rest, side.piece.world]), ...extra.map((piece) => piece.world)]) {
    for (let i = 0; i + 1 < xy.length; i += 2) {
      x0 = Math.min(x0, xy[i]);
      y0 = Math.min(y0, xy[i + 1]);
      x1 = Math.max(x1, xy[i]);
      y1 = Math.max(y1, xy[i + 1]);
    }
  }
  const minX = (Math.floor(x0 / cell) - 1) * cell;
  const maxY = (Math.ceil(y1 / cell) + 1) * cell;
  const width = Math.ceil((x1 - minX) / cell) + 1;
  const height = Math.ceil((maxY - y0) / cell) + 1;
  const viewport = { minX, minY: maxY - height * cell, maxX: minX + width * cell, maxY, scale: 1 / cell, width, height };
  if (!Object.values(viewport).every(Number.isFinite) || width < 1 || height < 1 || !Number.isSafeInteger(width * height)) {
    throw new SeamError(`seam grid ${width} × ${height} at cell ${cell}: expected finite bounds and a positive safe cell count`);
  }
  return { viewport, cell };
}

// Both names can contain arbitrary separators. Keep the tuple unambiguous.
const restKey = (slot: string, attachment: string): string => JSON.stringify([slot, attachment]);

export function restTable(rest: readonly AttachmentRest[]): Map<string, AttachmentRest> {
  const table = new Map<string, AttachmentRest>();
  for (const [i, entry] of rest.entries()) {
    if (entry == null) throw new SeamError(`rest[${i}] is missing: expected an attachment`);
    const key = restKey(entry.slot, entry.attachment);
    if (table.has(key)) throw new SeamError(`rest[${i}] repeats ${key}: expected one setup attachment per slot and name`);
    table.set(key, entry);
  }
  return table;
}

/** Resolve the same whole attachment used by the seam reading. */
function sideOf(frame: SeamFrame, slot: string, restOf: ReadonlyMap<string, AttachmentRest>, pages: ReadonlyMap<string, Plate>): Side | null {
  const piece = frame.pieces.find((p) => p.slot === slot);
  if (piece === undefined) return null;
  const pose = frame.attachments.find((p) => p.slot === slot);
  if (pose === undefined) throw new SeamError(`frame ${frame.index}: slot "${slot}" draws, and the frame records no attachment for it`);
  const label = `frame ${frame.index} slot "${slot}" attachment "${pose.attachment}"`;
  checkCoordinates(`${label} vertices`, pose.vertices);
  if (!sameVertices(piece.world, pose.vertices)) {
    throw new SeamError(`frame ${frame.index}: a clip cuts slot "${slot}" (attachment "${pose.attachment}"), so its drawing is no longer its attachment's and cannot be carried back to its setup pose`);
  }
  const entry = restOf.get(restKey(slot, pose.attachment));
  if (entry === undefined) throw new SeamError(`frame ${frame.index}: the rest table has no entry for slot "${slot}" attachment "${pose.attachment}"`);
  checkCoordinates(`${label} setup vertices`, entry.vertices, piece.world.length);
  const triangles = piece.kind === 'region' ? [0, 1, 2, 2, 3, 0] : piece.triangles;
  if (entry.kind !== piece.kind || !entry.triangles || !sameVertices(entry.triangles, triangles)) {
    throw new SeamError(`${label}: setup ${entry.kind} triangles [${entry.triangles}] must match the drawn ${piece.kind} triangles [${Array.from(triangles)}]`);
  }
  const page = pages.get(piece.page);
  if (page === undefined) throw new SeamError(`slot "${slot}" samples atlas page "${piece.page}", which is not among [${[...pages.keys()].join(', ')}]`);
  return { piece, rest: entry.vertices, triangles: entry.triangles, page };
}

/**
 * The exact origin-aligned raster grid for a pair on one frame, including its
 * setup vertices and all present fragments. Available without a shared band;
 * null only when neither slot draws. Missing attachment/rest/page and collapsed
 * setup art have the same named refusals as seamsOf. viewport holds world bounds
 * (y up), scale and pixel dimensions; its top-left is (minX, maxY). Pixel (x,y)
 * has centre (minX + (x + .5) * cell, maxY - (y + .5) * cell).
 */
export function seamGridOf(pair: SeamPair, rest: readonly AttachmentRest[], frame: SeamFrame, pages: ReadonlyMap<string, Plate>): SeamGrid | null {
  checkPairs([pair]);
  checkFrame(frame);
  return pairGrid(pair, restTable(rest), frame, pages).grid;
}

/** Resolve the sides once so the grid and the reading use the same attachment evidence. */
export function pairGrid(pair: SeamPair, restOf: ReadonlyMap<string, AttachmentRest>, frame: SeamFrame, pages: ReadonlyMap<string, Plate>) {
  const A = sideOf(frame, pair.a, restOf, pages);
  const B = sideOf(frame, pair.b, restOf, pages);
  const sides = [A, B].filter((side): side is Side => side !== null);
  if (sides.length === 0) return { A, B, grid: null };
  const sizes = sides.map(side => {
    const size = texelSize(side.piece, side.rest, side.page);
    if (size === null) throw new SeamError(`frame ${frame.index}: slot "${side.piece.slot}" draws no area at its setup pose, so it has no texel to grid the seam by`);
    if (!Number.isFinite(size) || size <= 0) throw new SeamError(`frame ${frame.index}: slot "${side.piece.slot}" has texel size ${size}, expected a finite positive size`);
    return size;
  });
  const cell = Math.max(...sizes);
  const grid = gridOf(sides, cell, frame.pieces.filter(piece => piece.slot === pair.a || piece.slot === pair.b));
  return { A, B, grid };
}
