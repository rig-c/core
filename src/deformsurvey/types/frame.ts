import type { DeformDial, DeformReach } from './dial.ts';

/** A quantity's worst triangle on one key, and which triangle it was. */
export interface DeformExtreme {
  triangle: number;
  value: number;
}

/** One reversed triangle, with everything A39's message names about it. */
export interface DeformReversal {
  triangle: number;
  ids: [number, number, number];
  before: number;
  after: number;
}

/**
 * What the slot is doing with this mesh at one key's own time (issue #401).
 *
 * ⭐ Read off the SAME posed skeleton the geometry came from, one key at a time,
 * so the two halves cannot disagree about which frame they describe.
 */
export interface DeformKeyDraw {
  /** The attachment the slot shows at that time, or `null` when it shows none. */
  shown: string | null;
  /**
   * Whether `shown` IS this timeline's mesh — compared the way spine-core
   * compares it (`Attachment.timelineAttachment`), so a linked mesh counts as
   * the mesh it links to. When this is false the runtime applies no deform to
   * this slot at all (`DeformTimeline.applyToSlot` returns early), which is why
   * the geometry below is the cleared pose and says nothing about the key.
   */
  showsThisMesh: boolean;
  /**
   * `slot.color.a × attachment.color.a` at that time — the product
   * [`src/render.ts`](../render.ts) tints a piece with, which is what decides
   * whether a texel lands. 0 when the slot shows something else, because then
   * none of this mesh is drawn.
   */
  alpha: number;
  /**
   * The skin the skeleton was **wearing** when all of the above was read, off
   * `Skeleton.skin` itself — the skin that holds this timeline's attachment
   * (issue #583) — or `null` when it wore none.
   *
   * ⭐ Read off the posed skeleton rather than passed in beside it, so it cannot
   * disagree with what was actually set. It is what makes `blank` a statement
   * about a pose instead of a verdict on the rig: "the slot shows nothing" and
   * "the slot shows nothing in the dress this mesh lives in" are different
   * claims, and only the second is measurable.
   */
  under: string | null;
  /**
   * Why this mesh puts no pixels on the screen at that time, in the words the
   * `DEFORM` block and A39's stats line both print — or `null` when it puts some
   * there and every figure below is gated normally.
   *
   * ⚠️ The bar is **exactly** 0 and nothing above it. At alpha 0.5 a reversed
   * triangle is plainly visible at half strength, and a floor above 0 would be
   * this repository picking a visibility policy, which is the thing an archetype
   * rule exists not to do.
   */
  blank: string | null;
}

/**
 * What one deform timeline is doing to one attachment's geometry at **one posed
 * time**, whatever that time is.
 *
 * ⭐ A key and a between-keys probe (issue #403) are the same measurement taken
 * at two kinds of time, so they are one interface and one function
 * (`measurePosed`). Giving the span scan its own arithmetic would be the second
 * derivation this file's opening paragraph exists to forbid — the count A39
 * refuses on between two keys has to be the count it refuses on at one.
 */
export interface DeformFrameMeasure {
  /** Vertices in the attachment. */
  vertices: number;
  /**
   * How many of them this key moves at all, and the largest world displacement.
   *
   * `moved` counts an exact difference rather than one past an epsilon, and can:
   * both sides come off the same `computeWorldVertices` call with the same bones,
   * so a vertex the key does not touch is bit-identical on the two.
   */
  moved: number;
  maxDisplacement: number;
  maxDisplacementVertex: number;
  /** Triangles compared. `reversed` and `collapsed` are A39's own two counts. */
  triangles: number;
  reversed: DeformReversal[];
  collapsed: number;
  /** Triangles with no area at the cleared pose: no winding, no ratio, no stretch. */
  degenerate: number;
  /**
   * `after / before`, signed. **A negative ratio IS a reversal** — the sign is
   * the same fact `reversed` counts, which is why the two can never disagree.
   */
  areaRatioMin: DeformExtreme | null;
  areaRatioMax: DeformExtreme | null;
  /** Worst stretch and worst squash, over the triangles that have a map. */
  stretchMax: DeformExtreme | null;
  stretchMin: DeformExtreme | null;
  /** The dead band every count above was taken against, in px². */
  band: number;
  /** What the slot draws of this mesh at this time (issue #401). */
  draw: DeformKeyDraw;
  /** How the animation was reached, which is the frame this was posed in (#407). */
  reach: DeformReach;
  /** The dial that selected this time, or `null` on a track frame (#407). */
  dial: DeformDial | null;
}

/** What one deform key does to one attachment's geometry. */
export interface DeformKeyMeasure extends DeformFrameMeasure {
  animation: string;
  skin: string;
  slot: string;
  /** The attachment the timeline resolved to — the name A39's message carries. */
  attachment: string;
  /** The placeholder it sits behind in `skin`, which is what the spec wrote. */
  placeholder: string;
  /** Index into the timeline's own frames, which is the index A39's message names. */
  key: number;
  time: number;
}
