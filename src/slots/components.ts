import type { Plate, RGBA } from '../../tools/plate.ts';
import { isContent } from '../framing.ts';
import { checkBackground } from './inputs.ts';
import type { Component, ComponentField } from './types.ts';

/** Components smaller than this are antialiasing crumbs, not parts. */
const MIN_COMPONENT_PIXELS = 4;

/**
 * Connected components of "not the background colour", 8-connected.
 *
 * 8-connected rather than 4: a thin diagonal — a bar, a stick, a shadow's edge —
 * breaks into a dotted line under 4-connectivity, and then one part reads as
 * twenty and every match is ambiguous for a reason that is about the labeller.
 */
export function componentsOf(plate: Plate, background: RGBA): Component[] {
  return componentField(plate, background).components;
}

/** The same labelling, with the map kept — see `ComponentField`. */
export function componentField(plate: Plate, background: RGBA): ComponentField {
  checkBackground('reference', background);
  const { width, height } = plate;
  const label = new Int32Array(width * height).fill(-1);
  const out: Component[] = [];
  const stack: number[] = [];
  for (let y0 = 0; y0 < height; y0++) {
    for (let x0 = 0; x0 < width; x0++) {
      const seed = y0 * width + x0;
      if (label[seed] !== -1 || !isContent(plate, x0, y0, background)) continue;
      const id = out.length;
      label[seed] = id;
      stack.push(seed);
      let pixels = 0;
      let sx = 0;
      let sy = 0;
      let minX = width;
      let minY = height;
      let maxX = -1;
      let maxY = -1;
      while (stack.length > 0) {
        const at = stack.pop() as number;
        const x = at % width;
        const y = (at - x) / width;
        pixels++;
        sx += x + 0.5;
        sy += y + 0.5;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            const n = ny * width + nx;
            if (label[n] !== -1 || !isContent(plate, nx, ny, background)) continue;
            label[n] = id;
            stack.push(n);
          }
        }
      }
      out.push({ pixels, cx: sx / pixels, cy: sy / pixels, minX, minY, maxX: maxX + 1, maxY: maxY + 1 });
    }
  }
  // Crumbs out, biggest first — and the label map carried through the reorder, so
  // a label is always an index into the array the caller is handed. Renumbering
  // rather than sorting the map is what keeps the two from drifting apart.
  const keep = out.map((c, id) => ({ c, id })).filter(({ c }) => c.pixels >= MIN_COMPONENT_PIXELS);
  keep.sort((a, b) => b.c.pixels - a.c.pixels);
  const renumbered = new Int32Array(out.length).fill(-1);
  keep.forEach(({ id }, index) => {
    renumbered[id] = index;
  });
  for (let at = 0; at < label.length; at++) label[at] = label[at] < 0 ? -1 : renumbered[label[at]];
  return { components: keep.map(({ c }) => c), labels: label, width, height };
}
