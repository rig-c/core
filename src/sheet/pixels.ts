import { Plate } from '../../tools/plate.ts';
import { projector, type Viewport } from '../render_shared.ts';
import { SheetInvariantError, SheetUsageError, type SheetJsonFrameEntry } from './contract.ts';

/** Normalize `-0` to `0` so JSON serialization never carries sign noise. */
export function cleanZero(n: number): number {
  return n === 0 ? 0 : n;
}

function pixelSize(w: number, h: number): boolean {
  return Number.isSafeInteger(w) && w > 0 && Number.isSafeInteger(h) && h > 0;
}

/** Result of alpha-byte `> 0` minimal bounding-box trimming on one rendered frame. */
export interface TrimmedFrame {
  plate: Plate;
  trimX: number;
  trimY: number;
  width: number;
  height: number;
  trimmed: boolean;
  empty: boolean;
}

/**
 * Compute the minimal bounding box of pixels with `alpha > 0` (straight RGBA8
 * alpha byte `>= 1`).
 *
 * When every pixel has `alpha === 0`, returns a `1x1` transparent `[0, 0, 0, 0]`
 * sentinel at `(0, 0)` with `empty: true` and `trimmed: true` so the frame's
 * index, timestamp, and original `sourceSize` stay intact in the animation
 * sequence without wasting atlas area.
 */
export function trimTransparentFrame(source: Plate): TrimmedFrame {
  const sw = source.width;
  const sh = source.height;
  if (!pixelSize(sw, sh)) {
    throw new SheetUsageError(`sheet trim source is ${sw}x${sh}, required positive safe integer pixel dimensions`);
  }
  const data = source.data;
  let minX = sw;
  let minY = sh;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < sh; y++) {
    const rowOffset = y * sw * 4;
    for (let x = 0; x < sw; x++) {
      if (data[rowOffset + x * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    const sentinel = new Plate(1, 1);
    return {
      plate: sentinel,
      trimX: 0,
      trimY: 0,
      width: 1,
      height: 1,
      trimmed: true,
      empty: true,
    };
  }

  const width = maxX - minX + 1;
  const height = maxY - minY + 1;
  const trimmed = minX !== 0 || minY !== 0 || width !== sw || height !== sh;
  const cropped = new Plate(width, height);
  for (let y = 0; y < height; y++) {
    const srcStart = ((minY + y) * sw + minX) * 4;
    const dstStart = y * width * 4;
    cropped.data.set(data.subarray(srcStart, srcStart + width * 4), dstStart);
  }
  return {
    plate: cropped,
    trimX: minX,
    trimY: minY,
    width,
    height,
    trimmed,
    empty: false,
  };
}

/**
 * Project world origin `(0, 0)` into the untrimmed `viewport` canvas and return
 * both its pixel coordinates and normalized `anchor` (`{ x, y }`).
 *
 * Values are never clamped to `[0, 1]`, so a viewport that does not contain
 * world `(0, 0)` still places the rig's world origin at the exact same point.
 */
export function sheetPivotOf(viewport: Viewport): {
  canvasPx: { x: number; y: number };
  anchor: { x: number; y: number };
} {
  const [px, py] = projector(viewport)(0, 0);
  const canvasX = cleanZero(px);
  const canvasY = cleanZero(py);
  return {
    canvasPx: { x: canvasX, y: canvasY },
    anchor: {
      x: cleanZero(canvasX / viewport.width),
      y: cleanZero(canvasY / viewport.height),
    },
  };
}

// Check before iterating the cell. A zero-width copy can reconstruct a
// transparent canvas perfectly while carrying an unusable descriptor.
export function frameGeometryFault(entry: SheetJsonFrameEntry): string | undefined {
  const { frame, spriteSourceSize, sourceSize } = entry;
  for (const [name, rect] of [['frame', frame], ['spriteSourceSize', spriteSourceSize]] as const) {
    if (!pixelSize(rect?.w, rect?.h) || !Number.isSafeInteger(rect.x) || !Number.isSafeInteger(rect.y)) {
      return `${name} is (${rect?.x}, ${rect?.y}) ${rect?.w}x${rect?.h}, required integer coordinates and positive safe integer pixel dimensions`;
    }
  }
  if (!pixelSize(sourceSize?.w, sourceSize?.h)) {
    return `sourceSize is ${sourceSize?.w}x${sourceSize?.h}, required positive safe integer pixel dimensions`;
  }
  return undefined;
}

/**
 * Reconstruct the full `sourceSize.w x sourceSize.h` transparent frame `Plate`
 * from a packed page `Plate` and a `SheetJsonFrameEntry`.
 */
export function reconstructSheetFrame(page: Plate, entry: SheetJsonFrameEntry): Plate {
  const fault = frameGeometryFault(entry);
  if (fault !== undefined) throw new SheetInvariantError(`sheet frame reconstruction: ${fault}`);
  const out = new Plate(entry.sourceSize.w, entry.sourceSize.h);
  const { x: fx, y: fy, w: fw, h: fh } = entry.frame;
  const { x: sx, y: sy } = entry.spriteSourceSize;
  for (let dy = 0; dy < fh; dy++) {
    const py = fy + dy;
    const ty = sy + dy;
    if (py < 0 || py >= page.height || ty < 0 || ty >= out.height) continue;
    for (let dx = 0; dx < fw; dx++) {
      const px = fx + dx;
      const tx = sx + dx;
      if (px < 0 || px >= page.width || tx < 0 || tx >= out.width) continue;
      const srcIdx = (py * page.width + px) * 4;
      const dstIdx = (ty * out.width + tx) * 4;
      out.data[dstIdx] = page.data[srcIdx];
      out.data[dstIdx + 1] = page.data[srcIdx + 1];
      out.data[dstIdx + 2] = page.data[srcIdx + 2];
      out.data[dstIdx + 3] = page.data[srcIdx + 3];
    }
  }
  return out;
}

export function rgbaString(data: Uint8Array, idx: number): string {
  return `[${data[idx]}, ${data[idx + 1]}, ${data[idx + 2]}, ${data[idx + 3]}]`;
}
