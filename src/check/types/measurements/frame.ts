import type { SlotTrack } from '../../../slots.ts';

/**
 * How much a frame moved since the frame before it — on **each side separately**.
 *
 * ## Why this is not the MAE again
 *
 * Every other measure here compares the candidate against the reference *at one
 * moment*. This one compares each side against **itself** a frame earlier, and
 * then compares those two numbers. What that catches is a class of defect the
 * aggregate MAE is structurally blind to, because it is small in every single
 * frame and wrong in the relationship between them:
 *
 * - **A held pose that is not held.** Rung 6's reference is pixel-identical across
 *   f64–f67. A greedy key reduction had sloped a line through that plateau —
 *   legal under its own per-key tolerance, invisible to `validate`, invisible to
 *   `diff`, and worth so little MAE per frame that nothing flagged it. Re-rendering
 *   the candidate and diffing **its own** f67 against **its own** f68 showed 91 px
 *   moving where the reference moves 3.
 * - **A one-frame event that never fires.** The same run's tracker reveal landed a
 *   fraction of a millisecond past the animation's last sample, so it never
 *   happened. `diff` read `animations.deform` and `draw_order` as matching, the
 *   gate was green, and only looking at the last two frames found it.
 *
 * Both were found by that run building its own render-diff outside the tool
 * (`bench/runs/2026-08-23-rung6-1/LOOP.md` §10, issue #53). `check` has both frame
 * sequences in hand already, so it is the tool's job and not the author's.
 *
 * ⚠️ Only between **adjacent** frames. A set that commits stills rather than every
 * frame — rung 2's contact sheets ship `f0000` and `f0310` — has no frame-to-frame
 * delta to report, and the difference between two frames 310 apart is not one. That
 * is `null` here rather than a number about the wrong thing.
 */
export interface FrameChange {
  /** The frame this one is measured against; always `index - 1`. */
  previous: number;
  /** Pixels the candidate moved since its own previous frame. */
  candidate: number;
  /** Pixels the reference moved since its own previous frame. */
  reference: number;
  /** The same two as a mean absolute RGB difference over the whole frame, 0..255. */
  candidateMae: number;
  referenceMae: number;
  /**
   * How the two compare — see `CHANGE_RATIO`.
   *
   * `moves` means the candidate changed materially more than the reference did
   * here, `holds` materially less. Both are diagnoses the per-frame MAE cannot
   * give: a frame that is merely off by a constant offset agrees on this measure.
   */
  verdict: 'agrees' | 'moves' | 'holds';
}

/**
 * How much of a difference is the **texture** rather than the rig — the
 * decomposition `--texture-from` measures, and the hole issue #171 filed.
 *
 * ## What was unattributed, and what it was worth
 *
 * The reference frames are rendered through the example's own **packed** atlas,
 * which may carry a `scale:` line — the ladder's examples are packed at 0.4 and
 * 0.5 — while a candidate samples the art at its own resolution. That stays true
 * of a `--pack`ed candidate (issue #4): rigc's packer is lossless and writes no
 * `scale:` line, so it rearranges texels without resampling one and the constant
 * measured here is unchanged by it.
 * Every edge of every part is then filtered from a different source.
 * That difference is a constant of the *pipeline*: it is invisible to the content
 * box, to the fit residual and to the whole-pixel refinement (a resampling
 * difference is not an offset), and **no key an author writes can move it**.
 *
 * It was measured twice by hand before it was measured here — rung 3 read MAE
 * 6.13/6.01 from the loose art against 2.25/2.30 through the supplied pack, and
 * rung 5's re-climb found the same mechanism — so about two thirds of those
 * figures was texture. Nothing in the report said so, which is the part that
 * matters: a run that does not know it spends its budget hunting a rig that is
 * already right, and two runs whose atlases differ cannot be compared at all.
 *
 * ## The three figures, and what relates them
 *
 * Everything here is measured over **the same pixels** `mae` and `maeReference`
 * average, in the same box, from the same pose — the substitution changes texels
 * and nothing else (`substituteTexture`). Writing `a` for the candidate's own
 * render, `f` for its substituted render and `b` for the reference frame:
 *
 * - `mae` is `mean|a − b|` and is **unchanged** by any of this;
 * - `floor` is `mean|a − f|` — the resampling on its own. Same geometry, same
 *   pose, same rasteriser: there is no rig content in it at all;
 * - `aboveFloor` is `mean|f − b|` — the figure with the texture difference taken
 *   out, which is what the hand-run diagnostic was reporting.
 *
 * ⭐ **The floor bounds the claim rather than subtracting from it.** Absolute
 * errors do not add, so `mae = floor + aboveFloor` would be false. What is true,
 * per pixel and therefore of the means, is the triangle inequality:
 *
 *     |mae − aboveFloor| ≤ floor
 *
 * so the floor is an upper bound on how much of the MAE the texture can explain,
 * and `mae − aboveFloor` is what it actually explained on these frames. A
 * `floor` near zero is a proof that the texture is *not* the story here; a
 * `floor` that accounts for most of `mae` says the rest of the report is being
 * read at the wrong scale.
 *
 * ⚠️ **`aboveFloor` is not a better number and must not be recorded as one.** The
 * artifact under measurement ships its own atlas, so `mae` is the figure that
 * belongs in a record and this is the explanation of where it went. And the
 * coarser texture **loses** detail the finer one has: on rung 3 a one-pixel move
 * the reference makes stops being visible through the half-scale pack, so a
 * substituted run can miss a frame-change disagreement the graded run reports.
 */
export interface TextureFloor {
  /** `mean|own − substituted|` over the union alpha — the resampling alone. */
  floor: number;
  /** `mean|substituted − reference|` over the same pixels — the MAE without it. */
  aboveFloor: number;
  /** The same two over the REFERENCE's own drawn pixels — `maeReference`'s denominator. */
  floorReference: number;
  aboveFloorReference: number;
}

export interface FrameCheck {
  index: number;
  /** The reference PNG, so a worst-frame line is directly openable. */
  file: string;
  /** Mean absolute RGB difference over the union alpha, 0..255. */
  mae: number;
  /**
   * The same total difference over the REFERENCE's own drawn pixels alone.
   *
   * ⭐ The figure to optimise against, and the reason is the denominator. `mae`
   * divides by the pixels either side drew, and the candidate owns half of that:
   * drawing something large and mostly transparent adds many cheap pixels to the
   * union and the *mean falls*, so an optimiser can buy a better score by growing
   * (issue #119 — a muzzle flare walked its own scale to 13x doing exactly this).
   * This denominator is the reference's, which nothing the candidate does can
   * move, so the only way down is to draw the reference's picture.
   *
   * ⚠️ Not bounded by 255, and deliberately: a candidate that draws far more than
   * the reference has more absolute error than the reference has pixels to carry
   * it, and the figure says so instead of saturating.
   *
   * `mae` is still the right figure for comparing two builds of the same rig,
   * where the union is near enough the same on both sides.
   */
  maeReference: number;
  /**
   * The same difference averaged over the WHOLE frame, background included.
   *
   * Reported beside `mae` and never instead of it. Most of a frame is background
   * on both sides, so this number is small for every candidate and the gap
   * between a good one and a bad one is smaller still — but it is the number an
   * ad-hoc re-render check naturally computes, so a run comparing itself against
   * an older log needs it to be able to.
   */
  maeFrame: number;
  unionPixels: number;
  candidatePixels: number;
  referencePixels: number;
  components: number;
  /** Components no slot reached — something in the shot the candidate has not drawn. */
  unmatchedComponents: number;
  worstSlot: string | null;
  worstDrift: number | null;
  /** How many slots got an attributable drift, out of how many drew anything. */
  attributed: number;
  drawn: number;
  slots: SlotTrack[];
  /** This frame against the one before it, on each side — `null` unless adjacent. */
  change: FrameChange | null;
  /** What of this frame's difference is texture — `null` without `--texture-from`. */
  textureFloor: TextureFloor | null;
}
