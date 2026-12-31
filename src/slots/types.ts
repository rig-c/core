import type { Plate, RGBA } from '../../tools/plate.ts';
import type { Frame, Viewport } from '../render_shared.ts';

export interface Component {
  pixels: number;
  cx: number;
  cy: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * The reference frame's components, and which one each pixel belongs to.
 *
 * The label map is what makes "is anything ELSE inside this blob?" a measurement
 * rather than a guess from bounding boxes — see `occupantsOf`. It is indexed
 * row-major on the frame's own grid, and `-1` is background or a component too
 * small to be a part.
 */
export interface ComponentField {
  components: Component[];
  labels: Int32Array;
  width: number;
  height: number;
}

/** How the drift beside a slot was arrived at. `none` means it could not be. */
export type MatchMethod = 'component' | 'template' | 'none';

export interface SlotTrack {
  slot: string;
  candidate: { cx: number; cy: number; width: number; height: number; pixels: number } | null;
  method: MatchMethod;
  /** The reference component this slot was matched to — component matches only. */
  reference: { cx: number; cy: number; width: number; height: number; pixels: number } | null;
  /** Centroid distance in frame pixels, or the correlation offset's length. */
  drift: number | null;
  /** The same displacement with its direction, reference minus candidate. */
  driftX: number | null;
  driftY: number | null;
  /** Bounding-box differences — component matches only, where a bbox is known. */
  widthDrift: number | null;
  heightDrift: number | null;
  /** 0..1 for a template match: how much better the winner is than its best rival. */
  confidence: number | null;
  /** How far the match was allowed to look, in frame pixels. */
  searchRadius: number | null;
  /**
   * The whole-pixel offset the sub-pixel step refined — template matches only.
   *
   * It is the half of the answer that is a *displacement*: `(0, 0)` says the
   * correlation put the part where the candidate drew it and everything in
   * `drift` is the parabola's own residue.
   */
  wholePixel: { dx: number; dy: number } | null;
  /** Set when the drift is not a measurement of this slot, saying why. */
  ambiguity: string | null;
}

/** What the template matcher needs to draw one slot on its own. */
export interface SlotSource {
  frame: Frame;
  pages: Map<string, Plate>;
  viewport: Viewport;
  background: RGBA;
  reference: Plate;
}
