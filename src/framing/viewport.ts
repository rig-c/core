import type { Viewport } from '../render_shared/pose.ts';
import { projector, viewportOfSize } from '../render_shared/viewport.ts';
import type { FramingFit } from './fit.ts';

/** A line is a legal input viewport. A positive pixel grid divided by a
 * finite scale must still span both axes after translation and rounding. */
function transformed(
  viewport: Viewport, scale: number, dx: number, dy: number, pixelWidth: number, pixelHeight: number,
): Viewport {
  // Use the render path's own input checks before discarding the old far edges.
  projector(viewport);
  if (!Number.isFinite(scale) || scale <= 0) throw new Error(`framing scale is ${scale}, expected a finite positive number`);
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
    throw new Error(`framing shift is (${dx}, ${dy}), expected finite pixel offsets`);
  }
  const minX = viewport.minX - dx / scale;
  const maxY = viewport.maxY + dy / scale;
  const width = pixelWidth / scale;
  const height = pixelHeight / scale;
  const result = viewportOfSize(minX, maxY - height, width, height, scale, pixelWidth, pixelHeight);
  if (result.minX === result.maxX || result.minY === result.maxY) {
    throw new Error(`framing viewport spans ${result.maxX - result.minX}x${result.maxY - result.minY}, expected positive world spans for ${pixelWidth}x${pixelHeight} pixels`);
  }
  return result;
}

/**
 * The same box moved by whole frame pixels, at the same scale.
 *
 * `applyFit` with a scale of exactly 1, written out rather than routed through
 * it, because the refined pass changes no scale at all and a fit-shaped argument
 * with `scale: 1` in it would invite one.
 */
export function shiftViewport(
  viewport: Viewport,
  dx: number,
  dy: number,
  pixelWidth: number,
  pixelHeight: number,
): Viewport {
  return transformed(viewport, viewport.scale, dx, dy, pixelWidth, pixelHeight);
}

/**
 * The viewport that renders the candidate where the fit says it belongs.
 *
 * `projector` is `px = (wx − minX)·k`, `py = (maxY − wy)·k`, so asking for
 * `px' = s·px + dx` is asking for `k' = s·k` and an origin moved by `dx/k'`. The
 * pixel size is the frames' own and is never re-derived from the box — rounding it
 * a second time would shift every measurement by up to half a pixel, which on
 * these shots is louder than most of what is being measured.
 */
export function applyFit(
  viewport: Viewport,
  fit: FramingFit,
  pixelWidth: number,
  pixelHeight: number,
): Viewport {
  return transformed(viewport, viewport.scale * fit.scale, fit.dx, fit.dy, pixelWidth, pixelHeight);
}
