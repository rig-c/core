import type { Plate } from '../../../../tools/plate.ts';

/** Find alpha inside the intersection with the decoded image. Null means a clear texel was read. */
export function readAlpha(plate: Plate, x: number, y: number, width: number, height: number): number | null {
  // Clip before iterating. A malformed bound can be large enough that adding
  // one does not advance it, while the image has only a finite grid to read.
  // A fractional origin keeps its sampling phase when clipped, just as
  // it would if the walk skipped each out-of-bounds position one by one.
  const left = x < 0 ? x - Math.floor(x) : x;
  const top = y < 0 ? y - Math.floor(y) : y;
  const right = Math.min(plate.width, x + width);
  const bottom = Math.min(plate.height, y + height);
  if (!(left < right && top < bottom)) return 0;
  let read = 0;
  for (let py = top; py < bottom; py++) {
    for (let px = left; px < right; px++) {
      read++;
      if (plate.get(px, py)[3] < 255) return null;
    }
  }
  return read;
}
