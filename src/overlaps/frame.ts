import type { Plate } from '../../tools/plate.ts';
import { DRAWN_ALPHA } from '../passthrough.ts';
import { projector, rasterisePiece, type Viewport } from '../render_shared.ts';
import type { FrameDraw, FramePair, OverlapFrame, OverlapPlant } from './types.ts';

/** A page a piece samples that is not among the pages — said by name. */
export class OverlapError extends Error {}

/** Code-unit order, so one build orders one way on every machine and locale. */
export const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Pairs in one order everywhere: by `under`, then by `over`, in code-unit order. */
export const pairOrder = (a: { under: string; over: string }, b: { under: string; over: string }): number => byCodeUnit(a.under, b.under) || byCodeUnit(a.over, b.over);

export function drawFrame(frame: OverlapFrame, pages: ReadonlyMap<string, Plate>, viewport: Viewport, plant: OverlapPlant): FrameDraw {
  const slots: string[] = [];
  const lists: Array<number[] | null> = new Array<number[] | null>(viewport.width * viewport.height).fill(null);
  const project = projector(viewport);
  const need = plant.anyAlpha ? 1 : DRAWN_ALPHA;
  const pieces = plant.reverse ? [...frame.pieces].reverse() : frame.pieces;
  for (const piece of pieces) {
    const page = pages.get(piece.page);
    if (page === undefined) throw new OverlapError(`frame ${frame.index}: slot "${piece.slot}" samples atlas page "${piece.page}", which is not among [${[...pages.keys()].join(', ')}]`);
    let id = slots.indexOf(piece.slot);
    if (id < 0) id = slots.push(piece.slot) - 1;
    rasterisePiece(page, piece, project, viewport, (px, py, _r, _g, _b, a) => {
      if (a < need) return;
      const at = py * viewport.width + px;
      const list = lists[at];
      if (list === null) lists[at] = [id];
      else if (!list.includes(id)) list.push(id);
    });
  }
  return { slots, lists };
}

/** Every slot's drawn pixel count on one frame, by name. */
export function drawnPx(draw: FrameDraw): Map<string, number> {
  const counts = new Array<number>(draw.slots.length).fill(0);
  for (const list of draw.lists) if (list !== null) for (const id of list) counts[id]++;
  return new Map(draw.slots.map((name, id) => [name, counts[id]]));
}

/** One frame's pairs, off its per-pixel lists: each slot covers every slot listed before it at a pixel. */
export function framePairs(draw: FrameDraw, width: number): FramePair[] {
  // IDs are local to the frame. Keep both IDs as keys so pixels need no string key.
  const found = new Map<number, Map<number, FramePair>>();
  for (let at = 0; at < draw.lists.length; at++) {
    const list = draw.lists[at];
    if (list === null || list.length < 2) continue;
    const x = at % width;
    const y = (at - x) / width;
    for (let j = 1; j < list.length; j++) {
      for (let i = 0; i < j; i++) {
        const under = list[i];
        const over = list[j];
        let byOver = found.get(under);
        if (byOver === undefined) {
          byOver = new Map();
          found.set(under, byOver);
        }
        const pair = byOver.get(over);
        if (pair === undefined) byOver.set(over, { under: draw.slots[under], over: draw.slots[over], px: 1, box: [x, y, x, y] });
        else {
          pair.px++;
          pair.box = [Math.min(pair.box[0], x), Math.min(pair.box[1], y), Math.max(pair.box[2], x), Math.max(pair.box[3], y)];
        }
      }
    }
  }
  return [...found.values()].flatMap((byOver) => [...byOver.values()]).sort(pairOrder);
}
