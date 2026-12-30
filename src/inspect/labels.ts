import { LABEL_TRIES, type PixelBox } from './contract.ts';
import { GLYPH_H } from '../../tools/font5x7.ts';

/** Two pixel boxes overlap, or sit with no clear pixel between them. */
function crowds(a: PixelBox, b: PixelBox): boolean {
  return a.x < b.x + b.width + 1 && b.x < a.x + a.width + 1 && a.y < b.y + b.height + 1 && b.y < a.y + a.height + 1;
}

/**
 * Where a label goes: `first`, or the first place below it, a text line at a
 * time, that no earlier label crowds — in the order labels are placed, which is
 * declaration order, so one build and one request place every label alike.
 */
export function placeLabel(first: PixelBox, taken: PixelBox[], avoid: boolean): { box: PixelBox; moved: boolean; overlaps: boolean } {
  if (avoid) {
    for (let step = 0; step <= LABEL_TRIES; step++) {
      const box = { ...first, y: first.y + step * (GLYPH_H + 2) };
      if (!taken.some((t) => crowds(t, box))) {
        taken.push(box);
        return { box, moved: step > 0, overlaps: false };
      }
    }
  }
  const overlaps = taken.some((t) => crowds(t, first));
  taken.push(first);
  return { box: first, moved: false, overlaps };
}
