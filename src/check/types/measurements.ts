import type { SlotTrack } from '../../slots.ts';
import type { DeclaredBoxProbe, Framing, FramingHow, FramingReport } from './framing.ts';

// ---------------------------------------------------------------------------
// the measures
// ---------------------------------------------------------------------------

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

/**
 * The whole shot against the contact sheet beside it — the frames `check` has no
 * file for.
 *
 * ## Why a sheet is a frame set and not a picture of one
 *
 * A long shot does not commit 311 near-duplicate PNGs. It commits a couple of
 * stills and folds every sampled frame into one `contact.png`, and `check` used to
 * read the two stills, say `2 compared`, and mean it — an honest number with a hole
 * behind it: nothing whatever was measured about the other 309 frames, so a clean
 * table said nothing about the shot (issue #36). A sheet is the same thing a frame
 * is, at a smaller scale and with a frame number burned into the corner, and
 * reading it reads no reference skeleton.
 *
 * So the candidate is sampled at the set's own rate, rendered into the same world
 * box the set was framed in at the sheet's own scale, and each frame is compared
 * against its own tile. The prototype this replaces was written in-run by the
 * second rung-2 attempt, which found with it what the two-still table could not:
 * flat MAE 4.85–4.95 over all 1,244 frames of four shots, no spikes — evidence
 * that trajectories, ring rates and attachment swaps land where and when they
 * should.
 *
 * ## What it deliberately does not measure: the per-frame change
 *
 * The tiles are adjacent, so `FrameChange` looks reachable here, and it is not:
 * `CHANGE_EXCESS` is two dozen pixels at frame scale, and a quarter-scale tile has
 * a sixteenth of the pixels to move. The thresholds would have to be re-derived
 * against sheets before that column could mean anything, and a figure printed at
 * the wrong scale is worse than one not printed. MAE only, and the report says so.
 */
export interface SheetCheck {
  /** The sheet itself, so a worst-tile line is openable. */
  file: string;
  /** The grid, measured off the sheet — see `sheetGeometry`. */
  columns: number;
  tileWidth: number;
  tileHeight: number;
  /** Frame pixels per tile pixel: how much smaller a tile is than a frame. */
  tileScale: number;
  /** How many tiles the sheet holds, and how many the candidate could be compared on. */
  tiles: number;
  compared: number;
  /** Mean and worst over the tiles, in the same two denominators the frames use. */
  meanMae: number;
  meanMaeReference: number;
  worstMae: number;
  worstTile: number;
  /** The worst tiles by MAE, worst first — at most `WORST_FRAMES` of them. */
  worst: Array<{ index: number; mae: number }>;
}

export interface AnimationCheck {
  dir: string;
  /** The animation the frames show, per the sidecar. */
  animation: string | null;
  /** The candidate animation played against it. */
  candidateAnimation: string | null;
  fps: number;
  referenceFrames: number;
  candidateFrames: number;
  compared: number;
  meanMae: number;
  /** Mean of the per-frame reference-denominator MAE — see `FrameCheck.maeReference`. */
  meanMaeReference: number;
  /**
   * How much this set draws, against how much the reference draws: the mean over
   * its frames of `candidatePixels / referencePixels`.
   *
   * 1 means the two shots put ink on the same amount of the frame. Above 1 the
   * candidate is drawing more than the reference does, which is the move that
   * makes the union MAE cheaper — see `OVERDRAW_RATIO`, which is where the
   * threshold and the corpus it came from are written down.
   */
  drawnRatio: number;
  /** Mean of the per-frame whole-frame MAE — see `FrameCheck.maeFrame`. */
  meanMaeFrame: number;
  /**
   * The mean over this set's frames of each frame's own decomposition — see
   * `TextureFloor`. `null` without `--texture-from`.
   */
  textureFloor: TextureFloor | null;
  worstMae: number;
  worstMaeFrame: number;
  worstDrift: number;
  worstDriftFrame: number;
  worstDriftSlot: string | null;
  /** Frames in which no slot at all could be attributed — the drift's denominator. */
  framesWithoutDrift: number;
  /** Adjacent frame pairs a frame-to-frame change could be measured across. */
  changePairs: number;
  /** How many of those the candidate's own change disagrees with the reference's. */
  changeDisagreements: number;
  /** The widest of those disagreements, and `-1` when there is none. */
  worstChangeFrame: number;
  /**
   * This set, broken down by the candidate's own bone chains — see `ChainCheck`.
   *
   * Chains that own no slot at all are left out: they have nothing to attribute.
   * They are still in `CheckReport.chains`, so the roster stays a complete account
   * of where every bone went.
   */
  chains: ChainCheck[];
  /**
   * The set's whole difference over the reference's own drawn pixels — the
   * denominator every `ChainCheck.maeShare` divides by.
   *
   * The same numerator `meanMaeReference` averages, kept as a total because a
   * share needs the total and a mean has already divided it away.
   */
  chainDenominator: number;
  /** The part of it no chain could take, because the candidate drew nothing at all. */
  unattributedError: number;
  frames: FrameCheck[];
  /**
   * The box THIS set's candidate frames were rendered into.
   *
   * Under the default per-shot scope every set carries its own, and they are
   * different boxes; under `--framing shared` they are all the same one. Either
   * way it is here rather than only at the top of the report, because it is
   * upstream of every number in this row.
   */
  viewport: Framing;
  /** How this set's box was chosen — see `FramingSource`. */
  framing: FramingHow;
  /** Where this set's drawn pixels ended up against the reference's. */
  framingFit: FramingReport | null;
  /**
   * What the declared-box probe measured for this set, taken or not — see
   * `DeclaredBoxProbe`. Reported either way, because "refused, and by this much,
   * on this ground" is the fact issue #194 found missing.
   */
  declaredBox: DeclaredBoxProbe | null;
  /**
   * The whole shot against the contact sheet, when the set ships one and does not
   * ship every frame — see `SheetCheck`. `null` when there is nothing to add: no
   * sheet, or every sampled frame already on disk as a frame of its own.
   */
  sheet: SheetCheck | null;
  notes: string[];
}
