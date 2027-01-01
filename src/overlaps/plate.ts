import { GLYPH_H, textWidth } from '../../tools/font5x7.ts';
import { Plate, type RGBA } from '../../tools/plate.ts';
import type { Viewport } from '../render_shared.ts';
import type { LabelledPlate, OverlapPlatePlant, OverlapReading, PlateLabel } from './types.ts';

/** The plate's background: plain white, so every contour colour reads against it. */
export const PLATE_BACKGROUND: RGBA = [255, 255, 255, 255];

/**
 * The contour colours, by a slot's place in its set's participants (every slot
 * in a varying pair, in code-unit order), modulo the table's length — so one
 * slot keeps one colour across a set's plates. Eight saturated hues far apart
 * on the wheel and none near the white background; the table means nothing
 * beyond "a different slot", and the name at each contour says which.
 */
export const PLATE_COLOURS: readonly RGBA[] = [
  [214, 39, 40, 255],
  [31, 119, 180, 255],
  [44, 160, 44, 255],
  [148, 103, 189, 255],
  [255, 127, 14, 255],
  [23, 190, 207, 255],
  [140, 86, 75, 255],
  [227, 119, 194, 255],
];

/**
 * A covered contour pixel is drawn when `(x + y) % 4 < 2`: on two, off two,
 * along the diagonals — a dash the eye and a pixel count both tell from a solid
 * line. An uncovered contour pixel is always drawn.
 */
export const dashOn = (x: number, y: number): boolean => (x + y) % 4 < 2;

/** Whether two label boxes `[x, y, w, h]` touch or sit within one pixel. */
const crowds = (a: [number, number, number, number], b: [number, number, number, number]): boolean =>
  a[0] < b[0] + b[2] + 1 && b[0] < a[0] + a[2] + 1 && a[1] < b[1] + b[3] + 1 && b[1] < a[1] + a[3] + 1;

/** A one-pixel line from (x0, y0) to (x1, y1), integer steps along the longer axis — no antialiasing, one pixel set per step. */
function leaderLine(plate: Plate, x0: number, y0: number, x1: number, y1: number, colour: RGBA): void {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  for (let s = 0; s <= n; s++) {
    const x = n === 0 ? x0 : x0 + Math.round(((x1 - x0) * s) / n);
    const y = n === 0 ? y0 : y0 + Math.round(((y1 - y0) * s) / n);
    if (x >= 0 && y >= 0 && x < plate.width && y < plate.height) plate.set(x, y, colour);
  }
}

/**
 * The outline plate of one frame: on `PLATE_BACKGROUND`, every slot of
 * `participants` that draws on the frame as its mask boundary — a drawn pixel
 * with an undrawn 4-neighbour, or on the plate's edge — in its colour, in the
 * frame's draw order; a boundary pixel some slot drawn later also drew is
 * covered, and drawn dashed (`dashOn`). Each slot's name is printed as the
 * lines print it, in the case it has.
 *
 * ## Where a label goes (issue #1484)
 *
 * Labels are placed one at a time in the frame's draw order; a label is a box
 * of `textWidth(name)` by `GLYPH_H` pixels, and a box is **free** when it does
 * not touch or sit within one pixel of any box placed before it (`crowds`).
 * Every candidate box is clamped into the plate before it is tried, so no label
 * leaves the plate (a name wider than the plate is the one exception: it starts
 * at x 0 and runs off the right edge). The candidates, in this fixed order:
 *
 * 1. for every boundary pixel of the slot's contour in raster order (top row
 *    first, left to right — so the first is the contour's topmost pixel, the
 *    leftmost on a tie, which is the label's anchor), the box above it
 *    (`GLYPH_H + 1` up, left edge on the pixel), then below it (2 down), then to
 *    its left (`2 +` the label's width), then to its right (2 across), the last
 *    two centred on the pixel's row;
 * 2. none free: every in-plate position in raster order, and the one whose box
 *    centre is nearest the anchor (squared distance, the first in raster order
 *    on a tie) wins, joined to the anchor by a one-pixel leader line drawn from
 *    the anchor to the nearest pixel of the box, in the slot's colour;
 * 3. no position free at all: the first candidate of step 1, marked `crowded`.
 *
 * The first free candidate wins. No randomness and no search order that
 * depends on anything but the frame: one frame, one plate, on every machine.
 */
export function overlapPlateLabelled(reading: OverlapReading, index: number, participants: readonly string[], viewport: Viewport, plant: OverlapPlatePlant = {}): LabelledPlate | null {
  const draw = reading.plated.get(index);
  if (draw === undefined) return null;
  const { width, height } = viewport;
  const plate = new Plate(width, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) plate.set(x, y, PLATE_BACKGROUND);
  const contours: Array<{ name: string; colour: RGBA; boundary: Array<[number, number]> }> = [];
  for (let id = 0; id < draw.slots.length; id++) {
    const name = draw.slots[id];
    const place = participants.indexOf(name);
    if (place < 0) continue;
    const colour = PLATE_COLOURS[place % PLATE_COLOURS.length];
    const has = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height && (draw.lists[y * width + x]?.includes(id) ?? false);
    const boundary: Array<[number, number]> = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const list = draw.lists[y * width + x];
        if (list === null) continue;
        const k = list.indexOf(id);
        if (k < 0) continue;
        if (has(x - 1, y) && has(x + 1, y) && has(x, y - 1) && has(x, y + 1)) continue;
        boundary.push([x, y]);
        const covered = k < list.length - 1;
        if (!covered || dashOn(x, y)) plate.set(x, y, colour);
      }
    }
    if (boundary.length > 0) contours.push({ name, colour, boundary });
  }
  const taken: Array<[number, number, number, number]> = [];
  const labels: PlateLabel[] = [];
  const h = GLYPH_H;
  for (const { name, colour, boundary } of contours) {
    const text = plant.upper ? name.toUpperCase() : name;
    const w = textWidth(text, 1);
    const clamp = (x: number, y: number): [number, number, number, number] => [Math.max(0, Math.min(width - w, x)), Math.max(0, Math.min(height - h, y)), w, h];
    const free = (box: [number, number, number, number]): boolean => !taken.some((t) => crowds(t, box));
    const anchor = boundary[0];
    const first = clamp(anchor[0], anchor[1] - h - 1);
    let box: [number, number, number, number] | null = null;
    let leader = false;
    let crowded = false;
    if (plant.atTop) box = first;
    for (let i = 0; box === null && i < boundary.length; i++) {
      const [cx, cy] = boundary[i];
      const mid = cy - Math.floor(h / 2);
      for (const c of [clamp(cx, cy - h - 1), clamp(cx, cy + 2), clamp(cx - w - 2, mid), clamp(cx + 2, mid)]) {
        if (free(c)) {
          box = c;
          break;
        }
      }
    }
    if (box === null) {
      let best: [number, number, number, number] | null = null;
      let bestD = Number.POSITIVE_INFINITY;
      for (let y = 0; y + h <= height; y++) {
        for (let x = 0; x + w <= width; x++) {
          const c: [number, number, number, number] = [x, y, w, h];
          const dx = 2 * x + w - 1 - 2 * anchor[0];
          const dy = 2 * y + h - 1 - 2 * anchor[1];
          const d = dx * dx + dy * dy;
          if (d < bestD && free(c)) {
            best = c;
            bestD = d;
          }
        }
      }
      if (best !== null) {
        box = best;
        leader = true;
        const lx = Math.max(best[0], Math.min(best[0] + w - 1, anchor[0]));
        const ly = Math.max(best[1], Math.min(best[1] + h - 1, anchor[1]));
        leaderLine(plate, anchor[0], anchor[1], lx, ly, colour);
      } else {
        box = first;
        crowded = true;
      }
    }
    taken.push(box);
    plate.text(text, box[0], box[1], 1, colour);
    labels.push({ name: text, box: [box[0], box[1], box[0] + w - 1, box[1] + h - 1], anchor: [anchor[0], anchor[1]], leader, crowded });
  }
  return { plate, labels };
}

/** The outline plate of one frame, without its label list — `overlapPlateLabelled`'s picture. */
export function overlapPlate(reading: OverlapReading, index: number, participants: readonly string[], viewport: Viewport): Plate | null {
  return overlapPlateLabelled(reading, index, participants, viewport)?.plate ?? null;
}
