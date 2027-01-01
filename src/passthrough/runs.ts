import { hypot2 } from '../numeric.ts';
import type { Viewport } from '../render_shared/pose.ts';
import { drawnCells, drawsAt } from './coverage.ts';
import type { PassDrawing } from './evidence.ts';
import { boxOf, mapAt, trianglesOf } from './geometry.ts';
import { type PassBox, type PassPlant, type PassSide, PassThroughError } from './types.ts';

/** What one read frame found: its longest run, its side, and the runs that reach the line. */
interface FrameRuns {
  cells: number;
  side: PassSide;
  rows: number;
  box: PassBox | null;
}

/**
 * One frame's runs: `cloth` drawn over `leg`, on the cloth's setup-pose rows.
 * See the definition in the frame reader.
 */
export function runsAt(
  clothDrawing: PassDrawing,
  legDrawing: PassDrawing,
  stepSize: number,
  need: number,
  plant: PassPlant,
  frame: number,
): FrameRuns {
  const { piece: cloth, page: clothPage, rest, cell } = clothDrawing;
  const { piece: leg, page: legPage } = legDrawing;
  const [x0, y0, x1, y1] = boxOf(rest);
  // On multiples of the cell from the world origin, one cell of margin all round, so one build grids one way.
  const minX = (Math.floor(x0 / cell) - 1) * cell;
  const maxY = (Math.ceil(y1 / cell) + 1) * cell;
  const width = Math.ceil((x1 - minX) / cell) + 1;
  const height = Math.ceil((maxY - y0) / cell) + 1;
  const viewport: Viewport = { minX, minY: maxY - height * cell, maxX: minX + width * cell, maxY, scale: 1 / cell, width, height };
  const where = `frame ${frame}: cloth slot "${cloth.slot}" (attachment "${clothDrawing.attachment}")`;
  const grid = `${where} setup grid ${width} × ${height} at cell ${cell}`;
  if (!Object.values(viewport).every(Number.isFinite) || viewport.minX >= viewport.maxX || viewport.minY >= viewport.maxY ||
      width < 1 || height < 1 || !Number.isSafeInteger(width * height)) {
    throw new PassThroughError(`${grid}: expected finite bounds with positive spans and a positive safe cell count`);
  }
  let drawn: Uint8Array;
  try {
    drawn = drawnCells({ ...cloth, world: Array.from(rest) }, clothPage, viewport);
  } catch (err) {
    if (err instanceof RangeError) throw new PassThroughError(`${grid}: cell buffer could not be allocated`);
    throw err;
  }
  const extent: Array<[number, number] | null> = [];
  let top = -1;
  let bottom = -1;
  for (let py = 0; py < height; py++) {
    let lo = -1;
    let hi = -1;
    for (let px = 0; px < width; px++) {
      if (drawn[py * width + px] === 0) continue;
      if (lo < 0) lo = px;
      hi = px;
    }
    extent.push(lo < 0 ? null : [lo, hi]);
    if (lo >= 0) {
      if (top < 0) top = py;
      bottom = py;
    }
  }
  const found: FrameRuns = { cells: 0, side: 'left', rows: 0, box: null };
  if (top < 0) return found;
  const triangles = trianglesOf(cloth);
  const legBox = boxOf(leg.world);
  const reach = hypot2(legBox[2] - legBox[0], legBox[3] - legBox[1]);
  let box: PassBox | null = null;
  const take = (p: [number, number]): void => {
    box ??= [Infinity, Infinity, -Infinity, -Infinity];
    box[0] = Math.min(box[0], p[0]);
    box[1] = Math.min(box[1], p[1]);
    box[2] = Math.max(box[2], p[0]);
    box[3] = Math.max(box[3], p[1]);
  };
  const runs: Record<PassSide, Array<{ cells: number; ends: [[number, number], [number, number]] }>> = { left: [], right: [] };
  for (const side of ['left', 'right'] as const) {
    const out = side === 'left' ? -1 : 1;
    // The corner: the outermost drawn cell in the lower half of the drawn rows, the lowest on a tie.
    const half = bottom - 0.5 * (bottom - top);
    let corner = -1;
    for (let py = bottom; py >= top && py >= half; py--) {
      const row = extent[py];
      if (row === null) continue;
      const edge = side === 'left' ? row[0] : row[1];
      const best = corner < 0 ? null : (extent[corner] as [number, number]);
      if (best === null || (side === 'left' ? edge < best[0] : edge > best[1])) corner = py;
    }
    for (let py = corner; py >= top; py--) {
      const row = extent[py];
      if (row === null) continue;
      const cx = minX + ((side === 'left' ? row[0] : row[1]) + 0.5) * cell;
      const cy = maxY - (py + 0.5) * cell;
      const map = mapAt(triangles, rest, cloth.world, cx, cy);
      if (map === null) continue;
      const [ox, oy] = map(cx, cy);
      const [sx, sy] = map(cx + out * cell, cy);
      const length = hypot2(sx - ox, sy - oy);
      if (!Number.isFinite(length) || !Number.isFinite(ox) || !Number.isFinite(oy)) {
        throw new PassThroughError(`${where} ${side} row ${py} maps to (${ox}, ${oy}) with outward length ${length}: expected finite geometry`);
      }
      if (length === 0) continue;
      // Step k's world point: `stepSize` world units at a time along the outward direction, normalised — or, planted,
      // one setup-pose cell at a time through the triangle's map, which a squashed cloth shortens.
      const at = (k: number): [number, number] =>
        plant.cellSteps ? map(cx + out * k * cell, cy) : [ox + ((sx - ox) / length) * k * stepSize, oy + ((sy - oy) / length) * k * stepSize];
      const stride = plant.cellSteps ? length : stepSize;
      const limit = Math.ceil(reach / stride) + 1;
      if (!Number.isSafeInteger(limit)) {
        throw new PassThroughError(`frame ${frame}: leg slot "${leg.slot}" (attachment "${legDrawing.attachment}") has run limit ${limit} at stride ${stride}: expected a safe integer step count`);
      }
      let k = 0;
      while (k < limit) {
        const [wx, wy] = at(k + 1);
        if (!drawsAt(leg, legPage, wx, wy, stride)) break;
        k++;
      }
      runs[side].push({ cells: k, ends: [map(cx + out * 0.5 * cell, cy), at(k + 0.5)] });
    }
  }
  for (const side of ['left', 'right'] as const) {
    for (const run of runs[side]) {
      if (run.cells > found.cells) {
        found.cells = run.cells;
        found.side = side;
      }
      if (run.cells >= need) {
        found.rows++;
        take(run.ends[0]);
        take(run.ends[1]);
      }
    }
  }
  found.box = box;
  return found;
}
