import type { Plate, RGBA } from '../../../tools/plate.ts';
import { BACKGROUND, type Frame, renderFrame } from '../../render_shared.ts';
import type { Gathered } from '../gather.ts';
import { DIM_KEEP, InspectError, type InspectPlant, type InspectRequest, type LegendPoint, type LegendTile, type PixelBox, colour } from '../contract.ts';
import { filled, gridLabel, gridStep, line, multiples, put, text } from '../drawing.ts';
import { drawBones, drawBoneMarks } from './bones.ts';
import type { TileDrawing, TilePlace } from './coordinates.ts';
import { drawCaption, drawLabels } from './labels.ts';
import { drawMeshViews } from './meshes.ts';

/** One tile: one build at one pose, drawn on its own plate in tile pixels, and its legend in picture pixels. */
export function drawTile(
  build: Gathered,
  pose: { frame: Frame; index: number },
  filtered: Map<string, string>,
  slotsOut: ReadonlySet<string>,
  place: TilePlace,
  request: InspectRequest,
  plant: InspectPlant,
  notes: string[],
): { tile: Plate; legend: LegendTile; weighted: boolean; anyMesh: boolean } {
  const { frame, index } = pose;
  const { x0, y0, viewport } = place;
  const { width, height, scale } = viewport;
  const [shiftX, shiftY] = plant.overlayShift ?? [0, 0];
  const [lieX, lieY] = plant.legendShift ?? [0, 0];
  const refuse = (detail: string): never => {
    const compare = place.compare && build.tag === 'B' ? 'the --compare build: ' : '';
    throw new InspectError(`${compare}inspect tile frame ${index} ${detail}`);
  };
  // ⭐ The one projection both the picture and the legend read: continuous pixels in the whole picture.
  const toPixel = (wx: number, wy: number): [number, number] => [
    x0 + (wx - viewport.minX) * scale,
    y0 + (plant.unflipped ? wy - viewport.minY : viewport.maxY - wy) * scale,
  ];
  const project = (wx: number, wy: number, subject: string): [number, number] => {
    const [px, py] = toPixel(wx, wy);
    if (!Number.isFinite(wx) || !Number.isFinite(wy) || !Number.isFinite(px) || !Number.isFinite(py)) {
      refuse(`${subject}: world (${wx}, ${wy}) projects to (${px}, ${py}); expected finite world and picture coordinates`);
    }
    return [px, py];
  };
  const point = (wx: number, wy: number, subject: string): LegendPoint => {
    const [px, py] = project(wx, wy, subject);
    return { world: [wx, wy], pixel: [px + lieX, py + lieY] };
  };
  const toPicture = (box: PixelBox): PixelBox => ({ x: box.x + x0, y: box.y + y0, width: box.width, height: box.height });
  const tile = request.show.includes('art') ? renderFrame(frame, build.pages, viewport, BACKGROUND) : filled(width, height, BACKGROUND);
  const drawLine = ([ax, ay]: [number, number], [bx, by]: [number, number], rgba: RGBA, subject: string): void => {
    // Use the step count in drawing.line: past the safe integer limit its counter cannot reach the end.
    const steps = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 2) + 1;
    if (!Number.isSafeInteger(steps)) {
      refuse(`${subject}: pixel segment (${ax}, ${ay}) to (${bx}, ${by}) needs ${steps} steps; expected a safe integer line step count`);
    }
    line(tile, ax, ay, bx, by, rgba);
  };
  if (request.dim) {
    for (let p = 0; p < tile.data.length; p += 4) {
      for (let c = 0; c < 3; c++) tile.data[p + c] = Math.round(255 - (255 - tile.data[p + c]) * DIM_KEEP);
    }
  }
  // Drawn on the tile in tile pixels; `tx`/`ty` take a picture pixel back to the tile's.
  const tx = (px: number): number => px - x0;
  const ty = (py: number): number => py - y0;
  const at = (p: [number, number]): [number, number] => [tx(p[0]) + shiftX, ty(p[1]) + shiftY];
  const legendTile: LegendTile = {
    ...(place.compare ? { build: build.tag } : {}),
    animation: request.animation,
    frame: index,
    time: request.animation === null ? 0 : index / request.fps,
    box: { x: x0, y: y0, width, height },
    transform: { minX: viewport.minX, maxY: viewport.maxY, scale, x0, y0 },
    bones: [],
  };
  if (request.show.includes('grid')) {
    const step = plant.gridInPixels ? gridStep(scale) / scale : gridStep(scale);
    const xs = multiples(viewport.minX, viewport.maxX, step);
    const ys = multiples(viewport.minY, viewport.maxY, step);
    for (const gx of xs) {
      const col = Math.floor(tx(toPixel(gx, 0)[0]));
      for (let y = 0; y < height; y++) put(tile, col, y, colour(gx === 0 ? 'gridZero' : 'grid'));
    }
    for (const gy of ys) {
      const row = Math.floor(ty(toPixel(0, gy)[1]));
      for (let x = 0; x < width; x++) put(tile, x, row, colour(gy === 0 ? 'gridZero' : 'grid'));
    }
    for (const gx of xs) text(tile, gridLabel(gx, step), Math.floor(tx(toPixel(gx, 0)[0])) + 2, 2, colour('gridZero'));
    for (const gy of ys) text(tile, gridLabel(gy, step), 2, Math.floor(ty(toPixel(0, gy)[1])) + 2, colour('gridZero'));
    legendTile.grid = { step, x: xs, y: ys };
  }
  const drawing: TileDrawing = { tile, legendTile, request, plant, place, toPixel, project, point, toPicture, tx, ty, at, drawLine };
  const { weighted, anyMesh } = drawMeshViews(drawing, build, frame, slotsOut, notes);
  const drawn = drawBones(drawing, build, frame, filtered, notes);
  drawLabels(drawing, build, frame, drawn, slotsOut);
  drawBoneMarks(drawing, drawn);
  drawCaption(drawing, build, index);
  return { tile, legend: legendTile, weighted, anyMesh };
}
