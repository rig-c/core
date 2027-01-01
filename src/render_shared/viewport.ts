import type { Viewport } from './pose.ts';

/** Padding around the union bounding box, as a fraction of its long side. */
export const PAD = 0.04;

/** A line still has a long side. Only a point has no scale. */
function checked(v: Viewport): Viewport {
  for (const key of ['minX', 'minY', 'maxX', 'maxY'] as const) {
    if (!Number.isFinite(v[key])) throw new Error(`viewport ${key} is ${v[key]}, expected a finite coordinate`);
  }
  const w = v.maxX - v.minX;
  const h = v.maxY - v.minY;
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 0 || h < 0 || (w === 0 && h === 0)) {
    throw new Error(`viewport world extent is ${w} by ${h}, expected finite non-negative spans with a positive long side`);
  }
  if (!Number.isFinite(v.scale) || v.scale <= 0) throw new Error(`viewport scale is ${v.scale}, expected a finite positive number`);
  for (const key of ['width', 'height'] as const) {
    if (!Number.isSafeInteger(v[key]) || v[key] <= 0) throw new Error(`viewport pixel ${key} is ${v[key]}, expected a positive safe integer`);
  }
  return v;
}

/** A viewport over an explicit world box, scaled so its long side is `maxSide`. */
export function viewportFor(minX: number, minY: number, maxX: number, maxY: number, maxSide: number): Viewport {
  if (!Number.isFinite(maxSide) || maxSide <= 0) throw new Error(`viewport maxSide is ${maxSide}, expected a finite positive number`);
  const scale = maxSide / Math.max(maxX - minX, maxY - minY);
  return checked({
    minX,
    minY,
    maxX,
    maxY,
    scale,
    width: Math.max(1, Math.round((maxX - minX) * scale)),
    height: Math.max(1, Math.round((maxY - minY) * scale)),
  });
}

/**
 * A viewport over an explicit world box whose pixel size is already known.
 *
 * This is the shape `check` needs: the frames on disk fix the pixel size, and
 * re-deriving it from the box would round to a different integer and silently
 * shift every measurement by up to half a pixel.
 */
export function viewportOfSize(
  minX: number,
  minY: number,
  width: number,
  height: number,
  scale: number,
  pixelWidth: number,
  pixelHeight: number,
): Viewport {
  return checked({ minX, minY, maxX: minX + width, maxY: minY + height, scale, width: pixelWidth, height: pixelHeight });
}

/** World (y up) to frame pixels (y down). The only place that conversion lives. */
export function projector(v: Viewport): (wx: number, wy: number) => [number, number] {
  checked(v);
  return (wx, wy) => {
    const x = (wx - v.minX) * v.scale;
    const y = (v.maxY - wy) * v.scale;
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new Error(`world point (${wx}, ${wy}) projects to (${x}, ${y}), expected finite pixel coordinates`);
    }
    return [x, y];
  };
}
