/**
 * One bone chain's slice of a set — the row an author reads before deciding what
 * to re-key.
 *
 * The chains come from the CANDIDATE's bone tree (`src/chains.ts` owns the rule
 * and the reasoning); the reference stays pixels, so this is a decomposition of
 * your own figure and never a reading of the answer.
 */
export interface ChainCheck {
  /** The chain, named as `src/chains.ts` names it. */
  chain: string;
  /** How many slots it owns. */
  slots: number;
  /** How many of those drew anything in at least one compared frame. */
  drewSlots: number;
  /** The worst attributable slot drift anywhere in it, in frame pixels. */
  worstDrift: number;
  /** Which slot that was, and in which frame — `null`/`-1` when none was attributable. */
  worstDriftSlot: string | null;
  worstDriftFrame: number;
  /** The mean of every attributable slot drift in it, over `driftSamples` of them. */
  meanDrift: number;
  driftSamples: number;
  /** How many frames contributed at least one of those samples. */
  driftFrames: number;
  /**
   * The absolute RGB difference attributed to this chain, summed over the
   * REFERENCE's own drawn pixels — never over the union.
   *
   * ⭐ The denominator lesson from issue #119, applied to a share. A reference
   * pixel goes to the chain whose ink is nearest to it, so the chains partition
   * the reference's drawn pixels and the shares add up to the whole. What the
   * candidate controls is only *which* chain a pixel lands in, and growing a
   * chain's ink pulls MORE of the reference's pixels — and their error — into it.
   * There is no move here that makes a chain look better by drawing more, which is
   * exactly what the union MAE could not say.
   */
  error: number;
  /** How many reference-drawn pixels it took, summed over frames. */
  referencePixels: number;
  /**
   * `error` per pixel it took — the MAE *inside* this chain, 0..255.
   *
   * Printed beside the share because the share alone confounds being wrong with
   * being big: spineboy's head, goggles, eye and mouth are one chain covering a
   * lot of the figure, so it can carry a third of the error at a per-pixel figure
   * below the run's own mean. The share says where the error IS; this says whether
   * the chain is actually worse than the rest of the figure.
   */
  mae: number;
  /** `error` over the set's own total, 0..1 — see `AnimationCheck.chainDenominator`. */
  maeShare: number;
}
