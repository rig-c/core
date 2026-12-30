import { Plate, type RGBA } from '../../tools/plate.ts';
import { BACKGROUND, SHEET_COLUMNS, SHEET_GAP, SHEET_LABEL, SHEET_RULE } from './manifest.ts';
import type { Frame, Piece, Viewport } from './pose.ts';
import { blitPiece, rasterisePiece } from './raster.ts';
import { projector } from './viewport.ts';

function channels(label: string, values: readonly number[], count: number, max: number): void {
  if (!Array.isArray(values) || values.length !== count) throw new Error(`${label} is ${String(values)}, expected ${count} channels`);
  for (let i = 0; i < count; i++) {
    const value = values[i];
    if (!Number.isFinite(value) || value < 0 || value > max) throw new Error(`${label}[${i}] is ${value}, expected a finite channel in 0..${max}`);
  }
}

export function fill(plate: Plate, colour: RGBA): void {
  channels('fill RGBA', colour, 4, 255);
  for (let y = 0; y < plate.height; y++) for (let x = 0; x < plate.width; x++) plate.set(x, y, colour);
}

/** Look a page up by name, with a failure that names what the atlas did declare. */
export function pageFor(pages: Map<string, Plate>, piece: Piece): Plate {
  const page = pages.get(piece.page);
  if (!page) {
    throw new Error(
      `slot "${piece.slot}" samples atlas page "${piece.page}", which is not among [${[...pages.keys()].join(', ')}]`,
    );
  }
  return page;
}

/** Check once per piece, before an invalid coordinate can disappear in a raster loop. */
function drawPage(pages: Map<string, Plate>, piece: Piece): Plate {
  const page = pageFor(pages, piece);
  const where = `slot "${piece.slot}"`;
  channels(`${where} tint`, piece.tint, 4, 1);
  if (piece.dark !== undefined) channels(`${where} dark`, piece.dark, 3, 1);
  for (let i = 0; i < piece.world.length; i++) {
    if (!Number.isFinite(piece.world[i])) throw new Error(`${where} world[${i}] is ${piece.world[i]}, expected a finite coordinate`);
  }
  return page;
}

/** One frame, composited over `background`, at the viewport's pixel size. */
export function renderFrame(frame: Frame, pages: Map<string, Plate>, viewport: Viewport, background: RGBA): Plate {
  const project = projector(viewport);
  const plate = new Plate(viewport.width, viewport.height);
  fill(plate, background);
  for (const piece of frame.pieces) blitPiece(plate, drawPage(pages, piece), piece, project);
  return plate;
}

/**
 * Every frame of one animation as one labelled grid, row major.
 *
 * Not decoration: rung 3's subject is *spacing* — how far a thing travels
 * between two consecutive frames — and that is a comparison across frames. A
 * reader flipping through 65 separate files is comparing against memory.
 *
 * ⭐ It lives here rather than beside either caller because the layout is a
 * CONTRACT: `bench/render_reference.ts` writes the grid, `rigc render` writes the
 * same grid for a user's own build, and `src/check.ts` reads a sheet's tiles back
 * out of it (issue #36). Three programs reading one geometry is one definition or
 * it is a bug waiting for the day two of them are edited apart.
 */
export function contactSheet(frames: Frame[], pages: Map<string, Plate>, viewport: Viewport, tile: number): Plate {
  if (frames.length === 0) throw new Error('contact sheet has 0 frames, expected at least one');
  if (!Number.isFinite(tile) || tile <= 0) throw new Error(`contact sheet tile is ${tile}, expected a finite positive size`);
  const base = projector(viewport);
  const tileScale = tile / Math.max(viewport.width, viewport.height);
  const tileW = Math.max(1, Math.round(viewport.width * tileScale));
  const tileH = Math.max(1, Math.round(viewport.height * tileScale));
  const columns = Math.min(SHEET_COLUMNS, frames.length);
  const rows = Math.ceil(frames.length / columns);
  const sheet = new Plate(columns * (tileW + SHEET_GAP) + SHEET_GAP, rows * (tileH + SHEET_GAP) + SHEET_GAP);
  fill(sheet, SHEET_RULE);
  frames.forEach((frame, i) => {
    const col = i % columns;
    const row = Math.floor(i / columns);
    const ox = col * (tileW + SHEET_GAP) + SHEET_GAP;
    const oy = row * (tileH + SHEET_GAP) + SHEET_GAP;
    const plate = new Plate(tileW, tileH);
    fill(plate, BACKGROUND);
    const project = (wx: number, wy: number): [number, number] => {
      const [px, py] = base(wx, wy);
      return [px * tileScale, py * tileScale];
    };
    for (const piece of frame.pieces) blitPiece(plate, drawPage(pages, piece), piece, project);
    plate.text(String(i), 2, 2, 1, SHEET_LABEL);
    for (let y = 0; y < tileH; y++) for (let x = 0; x < tileW; x++) sheet.set(ox + x, oy + y, plate.get(x, y));
  });
  return sheet;
}

/** Where one thing landed in a frame, in frame pixels. */
export interface Footprint {
  /** Alpha-weighted count of covered pixels. 0 means nothing was drawn. */
  pixels: number;
  cx: number;
  cy: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const EMPTY_FOOTPRINT: Footprint = { pixels: 0, cx: 0, cy: 0, minX: 0, minY: 0, maxX: 0, maxY: 0 };

/** Where a frame's pixels went: the coverage mask, and each slot's own footprint. */
export interface FrameGeometry {
  /** 1 where any piece drew, in `viewport.width * viewport.height` row-major order. */
  coverage: Uint8Array;
  footprints: Map<string, Footprint>;
  /**
   * Which owner drew each pixel last, or `-1` — `null` unless `owners` was given.
   *
   * "Last" is the composite's own rule: pieces arrive in draw order, so the owner
   * left in a pixel is the one you would see there. That is deliberately the
   * opposite of `footprints`, which measures each slot on its own pixels
   * *ignoring* what covers it — a footprint answers "where is this part", and
   * this mask answers "whose part is this pixel", and only the second one can be
   * a partition.
   */
  owner: Int32Array | null;
}

/**
 * Rasterise one frame for measurement rather than for looking at: which pixels
 * it covers, and where each slot landed.
 *
 * ⚠️ A slot's footprint is measured on the pixels **that slot draws**, ignoring
 * what is drawn over it. That is deliberate. A slot hidden behind another still
 * has a position, and it is the position the rig gives it; measuring it on the
 * composite would report the occluder's geometry instead and call the rig wrong
 * for being covered up. What the composite costs is on the reference side, where
 * an occluded part merges into its occluder's component — and that is what the
 * matcher reports as ambiguity rather than as drift.
 */
export function frameGeometry(
  frame: Frame,
  pages: Map<string, Plate>,
  viewport: Viewport,
  /** Slot name → owner id, when the caller also wants the per-pixel owner mask. */
  owners?: Map<string, number>,
): FrameGeometry {
  const project = projector(viewport);
  const coverage = new Uint8Array(viewport.width * viewport.height);
  const owner = owners === undefined ? null : new Int32Array(viewport.width * viewport.height).fill(-1);
  const footprints = new Map<string, Footprint>();
  for (const piece of frame.pieces) {
    const owned = owners === undefined ? -1 : (owners.get(piece.slot) ?? -1);
    let weight = 0;
    let sx = 0;
    let sy = 0;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    rasterisePiece(drawPage(pages, piece), piece, project, viewport, (px, py, _r, _g, _b, a) => {
      coverage[py * viewport.width + px] = 1;
      if (owner !== null && owned >= 0) owner[py * viewport.width + px] = owned;
      const w = a / 255;
      weight += w;
      sx += (px + 0.5) * w;
      sy += (py + 0.5) * w;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    });
    const previous = footprints.get(piece.slot);
    const here: Footprint =
      weight === 0
        ? EMPTY_FOOTPRINT
        : { pixels: weight, cx: sx / weight, cy: sy / weight, minX, minY, maxX: maxX + 1, maxY: maxY + 1 };
    // A slot shows one attachment at a time, so this only merges when a caller
    // hands us a frame with two pieces on one slot; merging is still the honest
    // answer, and it keeps the map keyed by slot the way the report reads it.
    footprints.set(piece.slot, previous && previous.pixels > 0 ? mergeFootprints(previous, here) : here);
  }
  return { coverage, footprints, owner };
}

function mergeFootprints(a: Footprint, b: Footprint): Footprint {
  if (b.pixels === 0) return a;
  const pixels = a.pixels + b.pixels;
  return {
    pixels,
    cx: (a.cx * a.pixels + b.cx * b.pixels) / pixels,
    cy: (a.cy * a.pixels + b.cy * b.pixels) / pixels,
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}
