import { hypot2 } from '../numeric.ts';
import type { SlotTrack } from './types.ts';

/** Displacement bounds, in frame pixels: never search less, never search more. */
const MIN_SEARCH_RADIUS = 4;
export const MAX_SEARCH_RADIUS = 32;
/** Search radius as a fraction of the slot's own long side. */
const SEARCH_SPAN = 0.75;

/**
 * How far off the whole-pixel winner the sub-pixel step may place the answer.
 *
 * Half a pixel on each axis, because past that the neighbouring whole pixel is
 * the better winner and the search would have found it. It is what bounds the
 * instrument's identity floor at `hypot(0.5, 0.5)` px, which `docs/AUTHORING.md`
 * §9.2 states as the floor an author reads a drift against.
 */
export const SUBPIXEL_CLAMP = 0.5;

/**
 * The most this match could have read, given the winner it found.
 *
 * `hypot(|dx| + SUBPIXEL_CLAMP, |dy| + SUBPIXEL_CLAMP)`, because the sub-pixel
 * step is clamped to half a pixel on each axis. A reader comparing a drift to a
 * floor needs it beside the figure: 0.44 px under a bound of 0.71 px is the
 * instrument at rest, and 0.44 px under a bound of 1.58 px is a part that moved a
 * whole pixel and came most of the way back. `null` for a component match — a
 * distance between two centroids is bounded by nothing but the search radius.
 *
 * 🔒 **A function and not a field**, and the red-first run is why. It was stored
 * on the track first, and `C29`'s plant — one track's whole-pixel winner forced a
 * pixel off the identity — printed *"bounded by 0.71 px — the correlation moved
 * this slot by (1, 0) whole pixel(s)"*: the sentence and the figure beside it came
 * from two fields that could disagree, which is this repository's own antipattern
 * with a drift figure attached to it. One derivation, one place.
 */
export function driftBound(track: SlotTrack): number | null {
  if (track.method !== 'template' || track.wholePixel === null) return null;
  return hypot2(Math.abs(track.wholePixel.dx) + SUBPIXEL_CLAMP, Math.abs(track.wholePixel.dy) + SUBPIXEL_CLAMP);
}

/**
 * How far this slot may be displaced and still be the same thing in the picture.
 *
 * Tied to the slot's own size, because that is what makes the bound mean
 * something: past about its own long side a part no longer overlaps where it was,
 * and a correlation peak out there is another object, not this one moved.
 */
export function searchRadius(width: number, height: number): number {
  const span = Math.round(Math.max(width, height) * SEARCH_SPAN);
  return Math.max(MIN_SEARCH_RADIUS, Math.min(MAX_SEARCH_RADIUS, span));
}

/** Is this track's drift a measurement of this slot? */
export function isAttributable(track: SlotTrack): boolean {
  return track.drift !== null && track.ambiguity === null;
}
