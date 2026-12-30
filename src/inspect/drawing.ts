import { Plate, type RGBA } from '../../tools/plate.ts';
import { drawText } from '../../tools/font5x7.ts';
import { GRID_MIN_PIXELS, InspectError } from './contract.ts';

// ---------------------------------------------------------------------------
// drawing
// ---------------------------------------------------------------------------

/** One pixel, set outright; off the tile is nothing. */
export function put(plate: Plate, x: number, y: number, rgba: RGBA): void {
  if (x < 0 || y < 0 || x >= plate.width || y >= plate.height) return;
  const i = (y * plate.width + x) * 4;
  plate.data[i] = rgba[0];
  plate.data[i + 1] = rgba[1];
  plate.data[i + 2] = rgba[2];
  plate.data[i + 3] = rgba[3];
}

/** A one-pixel line between two continuous pixel positions: every pixel whose square a dense walk along it enters. */
export function line(plate: Plate, x0: number, y0: number, x1: number, y1: number, rgba: RGBA): void {
  const steps = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2) + 1;
  for (let s = 0; s <= steps; s++) {
    const u = s / steps;
    put(plate, Math.floor(x0 + (x1 - x0) * u), Math.floor(y0 + (y1 - y0) * u), rgba);
  }
}

/** A square of side `2r + 1` centred on pixel (cx, cy): filled, or its border only. */
export function square(plate: Plate, cx: number, cy: number, r: number, hollow: boolean, rgba: RGBA): void {
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (hollow && Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
      put(plate, cx + dx, cy + dy, rgba);
    }
  }
}

export function text(plate: Plate, value: string, x: number, y: number, rgba: RGBA): void {
  drawText(value, x, y, 1, (px, py) => put(plate, px, py, rgba));
}

/** The grid step: the smallest 1, 2 or 5 × 10ⁿ world units whose lines land at least `GRID_MIN_PIXELS` apart. */
export function gridStep(scale: number): number {
  const least = GRID_MIN_PIXELS / scale;
  if (!(scale > 0) || !Number.isFinite(scale) || !Number.isFinite(least)) {
    throw new InspectError(`grid scale ${scale} must be positive and finite with a finite world step`);
  }
  let power = 10 ** Math.floor(Math.log10(least));
  while (Number.isFinite(power)) {
    for (const m of [1, 2, 5]) if (m * power >= least && Number.isFinite(m * power)) return m * power;
    power *= 10;
  }
  throw new InspectError(`grid scale ${scale} needs a step of at least ${least}, beyond the finite grid`);
}

/** A grid value as its label prints it: as many decimals as the step has, no more. */
export function gridLabel(value: number, step: number): string {
  const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const shown = value.toFixed(decimals);
  return /^-0(\.0*)?$/.test(shown) ? shown.slice(1) : shown;
}

/** Whole multiples of `step` from `lo` to `hi`, inclusive. */
export function multiples(lo: number, hi: number, step: number): number[] {
  const out: number[] = [];
  for (let k = Math.ceil(lo / step); k * step <= hi; k++) out.push(k * step === 0 ? 0 : k * step);
  return out;
}

export function filled(width: number, height: number, rgba: RGBA): Plate {
  const plate = new Plate(width, height);
  for (let i = 0; i < plate.data.length; i += 4) plate.data.set(rgba, i);
  return plate;
}
