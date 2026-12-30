import type { Plate } from '../../tools/plate.ts';
import { drawnCells, drawsAt } from '../passthrough.ts';
import type { Piece } from '../render_shared.ts';
import { type Cells, frameAlphaCells, takeCell } from './cells.ts';
import { carryPoint, hullOf, inHull, markHull, triangleIds } from './geometry.ts';
import { centreX, centreY, type Side } from './grid.ts';
import type { SeamContactFrame, SeamFrame, SeamGrid, SeamOptions, SeamPlant } from './types.ts';

const restPiece = (side: Side): Piece => ({ ...side.piece, world: Array.from(side.rest) });

/** Count edge-connected components, stopping after the second: only exactly one is supported. */
function components(cells: Uint8Array, width: number): number {
  const seen = new Uint8Array(cells.length);
  const queue = new Int32Array(cells.length);
  let count = 0;
  for (let k = 0; k < cells.length; k++) {
    if (!cells[k] || seen[k]) continue;
    if (++count === 2) return count;
    let head = 0, tail = 1;
    queue[0] = k; seen[k] = 1;
    while (head < tail) {
      const i = queue[head++];
      const visit = (j: number): void => {
        if (j >= 0 && j < cells.length && cells[j] && !seen[j]) { seen[j] = 1; queue[tail++] = j; }
      };
      if (i % width > 0) visit(i - 1);
      if (i % width < width - 1) visit(i + 1);
      visit(i - width); visit(i + width);
    }
  }
  return count;
}

export type Contact = Pick<SeamContactFrame, 'status' | 'reason'>;
export const unavailableContact = (reason: string): Contact => ({ status: 'unavailable', reason });

/** Four neighbours mean a shared cell edge; diagonals alone do not connect material. No distance parameter. */
function contactOf(restA: Uint8Array, restB: Uint8Array, drawnA: Uint8Array, drawnB: Uint8Array, width: number, plant: SeamPlant): Contact {
  for (const [name, cells] of [['a setup', restA], ['b setup', restB], ['a frame', drawnA], ['b frame', drawnB]] as const) {
    const n = components(cells, width);
    if (n !== 1) return unavailableContact(`${name}: ${n === 0 ? 'no' : 'multiple'} edge-connected half-opacity material components; exactly one is required`);
  }
  const union = drawnA.map((v, k) => v || drawnB[k]);
  return { status: plant.contact ?? (components(union, width) === 1 ? 'joined' : 'separated'), reason: null };
}

/** One frame's counts, or `null` when the two drawings share no cell at the setup pose. See the seam entry point. */
export function readFrame(A: Side, B: Side, cell: number, plant: SeamPlant, frame: SeamFrame, pages: ReadonlyMap<string, Plate>, grid: SeamGrid, visibility: readonly Uint8Array[], options: SeamOptions): { gap: Cells; ghost: Cells; ghostA: Cells; ghostB: Cells; gapOpen: Cells; gapCovered: Cells; contact: Contact } | null {
  const { width, height } = grid.viewport;
  const restA = restPiece(A);
  const restB = restPiece(B);
  const bandA = drawnCells(restA, A.page, grid.viewport);
  const bandB = drawnCells(restB, B.page, grid.viewport);
  // The band: both drawings at the setup pose. Carried to the frame by each piece, its centres span the joint's hull.
  const restIdsA = triangleIds(A.triangles, A.rest, grid);
  const restIdsB = triangleIds(B.triangles, B.rest, grid);
  // The corner lattice is offset by half a cell. Reuse the same lowest-index
  // containing-triangle rule as centres, including overlapping setup meshes.
  const corners: SeamGrid = { cell, viewport: { ...grid.viewport, minX: grid.viewport.minX - cell / 2, minY: grid.viewport.minY - cell / 2, maxX: grid.viewport.maxX + cell / 2, maxY: grid.viewport.maxY + cell / 2, width: width + 1, height: height + 1 } };
  const cornerIdsA = triangleIds(A.triangles, A.rest, corners);
  const cornerIdsB = triangleIds(B.triangles, B.rest, corners);
  const carried: Array<[number, number]> = [];
  const joint = new Uint8Array(width * height);
  let band = 0;
  let [bx0, by0, bx1, by1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const k = py * width + px;
      if (bandA[k] === 0 || bandB[k] === 0) continue;
      band++;
      const qx = centreX(grid, px);
      const qy = centreY(grid, py);
      [bx0, by0, bx1, by1] = [Math.min(bx0, qx), Math.min(by0, qy), Math.max(bx1, qx), Math.max(by1, qy)];
      const local: Array<[number, number]> = [];
      for (const [side, ids, cornerIds] of [[A, restIdsA, cornerIdsA], [B, restIdsB, cornerIdsB]] as const) {
        const p = plant.world ? ([qx, qy] as [number, number]) : carryPoint(side.triangles, side.rest, side.piece.world, ids[k], qx, qy);
        if (p !== null) carried.push(p);
        // The same material cell through BOTH attachment maps. Corners use
        // their own triangle when the cell crosses a skinned mesh edge.
        for (const ox of [0, 1]) for (const oy of [0, 1]) {
          const x = grid.viewport.minX + (px + ox) * cell, y = grid.viewport.maxY - (py + oy) * cell;
          const id = cornerIds[(py + oy) * (width + 1) + px + ox];
          const corner = plant.world ? [x, y] as [number, number] : carryPoint(side.triangles, side.rest, side.piece.world, id, x, y);
          if (corner !== null) local.push(corner);
        }
      }
      markHull(hullOf(local), grid, joint);
    }
  }
  if (band === 0) return null;
  const hull = hullOf(carried);
  const drawnA = drawnCells(A.piece, A.page, grid.viewport);
  const drawnB = drawnCells(B.piece, B.page, grid.viewport);
  const contact = contactOf(bandA, bandB, drawnA, drawnB, width, plant);
  const [visibleA, visibleB] = visibility;
  const posedIdsA = triangleIds(A.triangles, A.piece.world, grid);
  const posedIdsB = triangleIds(B.triangles, B.piece.world, grid);
  // A frame point carried back into a side's setup pose.
  const back = (side: Side, ids: Int32Array, k: number, qx: number, qy: number): [number, number] | null =>
    plant.world ? [qx, qy] : carryPoint(side.triangles, side.piece.world, side.rest, ids[k], qx, qy);
  const drawnAtRest = (p: [number, number] | null, which: Piece, page: Plate): boolean => p !== null && drawsAt(which, page, p[0], p[1], cell);
  const composite = (p: [number, number] | null): boolean => drawnAtRest(p, restA, A.page) || drawnAtRest(p, restB, B.page);
  const gap: Cells = { px: 0, box: null };
  const ghost: Cells = { px: 0, box: null };
  const ghostA: Cells = { px: 0, box: null };
  const ghostB: Cells = { px: 0, box: null };
  const gapOpen: Cells = { px: 0, box: null, ...(options.cells ? { cells: [] } : {}) };
  const gapCovered: Cells = { px: 0, box: null, ...(options.cells ? { cells: [] } : {}) };
  let alphaCells: Uint8Array | null = null;
  const take = (into: Cells, qx: number, qy: number): void => takeCell(into, qx, qy, cell);
  if (plant.never) return { gap, ghost, ghostA, ghostB, gapOpen, gapCovered, contact };
  const inBand = (p: [number, number] | null): boolean => p !== null && p[0] >= bx0 - cell / 2 && p[0] <= bx1 + cell / 2 && p[1] >= by0 - cell / 2 && p[1] <= by1 + cell / 2;
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const k = py * width + px;
      const qx = centreX(grid, px);
      const qy = centreY(grid, py);
      const a = drawnA[k] !== 0;
      const b = drawnB[k] !== 0;
      if (!a && !b) {
        if (!plant.noHull && (!inHull(hull, qx, qy) || (!plant.globalHull && !joint[k]))) continue;
        const fromA = composite(back(A, posedIdsA, k, qx, qy));
        const fromB = composite(back(B, posedIdsB, k, qx, qy));
        if (plant.bothViews ? fromA && fromB : fromA || fromB) {
          take(gap, qx, qy);
          const covered = plant.gapCoverage === 'covered' || (plant.gapCoverage !== 'open' &&
            (alphaCells ??= frameAlphaCells(plant.gapCoverage === 'pair' ? [A.piece, B.piece] : frame.pieces, pages, grid.viewport, plant.gapCoverage === 'half'))[k] !== 0);
          const into = covered ? gapCovered : gapOpen;
          take(into, qx, qy);
          into.cells?.push({ x: qx, y: qy, setupTop: null, setupUnder: null });
        }
        continue;
      }
      if (a && b) continue;
      if (!plant.hiddenGhost && !(a ? visibleA[k] : visibleB[k])) continue;
      // One piece draws the cell and its partner does not.
      const [mine, myIds, myRest, other, otherIds] = a ? [A, posedIdsA, restA, B, posedIdsB] : [B, posedIdsB, restB, A, posedIdsA];
      const otherRest = a ? restB : restA;
      const p = back(mine, myIds, k, qx, qy);
      if (!plant.ghostAnyArt && !(inBand(p) && drawnAtRest(p, myRest, mine.page) && drawnAtRest(p, otherRest, other.page))) continue;
      if (!composite(back(other, otherIds, k, qx, qy))) {
        take(ghost, qx, qy);
        take(a || plant.ghostOnlyA ? ghostA : ghostB, qx, qy);
      }
    }
  }
  return { gap, ghost, ghostA, ghostB, gapOpen, gapCovered, contact };
}
