import type { SlotTrack } from '../slots.ts';
import type { FramingFit } from '../framing.ts';
import type { PoserName, Frame, FrameSet } from '../render_shared.ts';
import type { RGBA } from '../../tools/plate.ts';
import type { BoneChain } from '../chains.ts';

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

/** A world box and the pixel grid it was drawn into. */
export interface Framing {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Frame pixels per world unit. */
  scale: number;
  pixelWidth: number;
  pixelHeight: number;
}

/**
 * How the world box the candidate was rendered into was arrived at.
 *
 * - `derived` — fitted to the candidate's own drawn pixels, from a start taken
 *   from its posed geometry. The default, and the only option without a sidecar.
 * - `declared` — the box `frames.json` records, reached from that same box and
 *   kept because the candidate's own pixels land on the reference's in it. See
 *   `frameByDeclaredBox` for why a measured coincidence licenses it.
 * - `pinned` — `--viewport`, which is a claim by the author and is not checked.
 */
export type FramingSource = 'derived' | 'declared' | 'pinned';

/** The same three, named for the report line rather than for the code path. */
export type FramingHow = 'candidate-pixels' | 'frames-viewport' | 'viewport-flag';

/**
 * Why `frames.json`'s own box was taken for a set, or was not — and the two
 * numbers that decided it.
 *
 * ## 🎯 The clause it exists to state, and the case that made it necessary
 *
 * Taking the frames' own box is the single largest thing `check` decides on its
 * own: it is the difference between measuring in the box the frames were drawn at
 * and measuring in a fit of it, and `frameByDeclaredBox` records the MAE that
 * costs. The decision used to be reported only by its *outcome* — one word on the
 * `framed to` line — so a set that was refused said nothing about how far it
 * missed by or on which of the two grounds.
 *
 * That is issue #194. Rung 7's candidate has its setup box on the reference's to
 * the pixel and is refused on all twelve sets, because the test is on **extent**
 * and its union content box is 15.4 px narrower at the extremes. The refusal cost
 * every set 0.7–1.3 MAE against the declared box, and the run had no way to say
 * whether that was a coordinate error or a silhouette — the two readings the
 * numbers here separate. See `EXTENT_SPREAD` for the clause that now settles it.
 */
export interface DeclaredBoxProbe {
  /**
   * The correction a fit at the declared box asks for, in frame pixels — the
   * worst displacement over the candidate's own content box corners.
   */
  distance: number;
  /** What that same fit leaves over across every edge of every frame, in px rms. */
  rms: number;
  /** How far the correction was allowed to reach — see `EXTENT_SPREAD_REACH`. */
  reach: number;
  /** How many frames the probe was made from. */
  frames: number;
  /** Was the box taken for this set? */
  taken: boolean;
  /**
   * Which clause decided it.
   *
   * - `coincident` — the correction is under `COINCIDENT_PIXELS`. Taken; the
   *   original clause, and unchanged.
   * - `extent-spread` — the correction is larger than that but reaches no further
   *   than `reach`, and `rms` says one similarity still cannot put the two shots on
   *   each other. Both halves are needed — see `EXTENT_SPREAD_REACH`, which records
   *   the fixture that proves it. Taken.
   * - `coordinates` — the correction reaches too far, or the fit explains it to
   *   within a pixel, so the two shots are in different coordinates (a different
   *   origin, or different units). Refused, and framed by the fitted path where the
   *   blindness to units lives.
   * - `no-pixels` — the candidate drew nothing at all in the declared box, which
   *   is the loudest possible "not these coordinates". Refused.
   */
  clause: 'coincident' | 'extent-spread' | 'coordinates' | 'no-pixels';
}

/**
 * Whether the framing is decided per frame set, or once across every set.
 *
 * ## What `per-shot` actually scopes, and why only that
 *
 * A framing is decided over the frames it is measured on, so pointing `check` at a
 * skeleton root used to decide ONE for every set under it — and one badly-framed
 * shot was then paid for by all the others. Measured on the spineboy rung, 8 shots
 * and 147 frames: `idle` read **41.59** MAE at the root against the **18.77** it
 * reads on its own frames, with not one key different (issue #100).
 *
 * `per-shot` moves exactly one decision into the set: **whether the box
 * `frames.json` records is this set's box too.** That decision is a measurement
 * with no floor — either the set's own drawn pixels land in the declared box or
 * they do not — and over the union one shot that does not can put the pooled
 * correction over `COINCIDENT_PIXELS` and take every other shot down with it. Per
 * set, the ones that qualify read exactly what pinning by hand reads.
 *
 * ⚠️ It does NOT fit a separate chain per set, and that is a measured decision
 * rather than a simplification. Per-set FITTING is worse: `fitFraming` registers
 * extent, extent is not alignment, and one shot's frames do not constrain that
 * enough — spineboy's `hit` reads 92.36 fitted on its own against 60.59 in the
 * shared fit, and its two-frame `shoot@30fps` set reads 101.94 against 42.98. So a
 * set that cannot take the declared box is measured in the shared framing, where
 * every frame in the run constrains the answer.
 *
 * `shared` is the old behaviour, and it answers one question well: *does a single
 * box serve every set?* The report prints that fit either way — see
 * `CheckReport.sharedFraming`.
 *
 * ⚠️ The two are different measurements and their absolute numbers are not
 * comparable across builds. The report says which one it did.
 */
export type FramingScope = 'per-shot' | 'shared';

/** What the framing pass concluded, and how sure it is of it. */
export interface FramingReport {
  /**
   * The residual fit measured at the box the framing chain chose.
   *
   * ⚠️ **Before** the MAE-refined pass below it, when that pass moved the box —
   * and deliberately, because the two answer different questions and both are
   * worth printing: this says how far the two *extents* were from registering,
   * `refinement` says how far the *pictures* were from each other after that. Its
   * `settled` / `agrees` / `cycled` words describe the chain that reached the box,
   * which is a fact about the chain and does not change afterwards.
   */
  fit: FramingFit;
  /** How many render/measure/correct passes ran. */
  passes: number;
  /** Did the correction converge to the identity, or was it still moving? */
  settled: boolean;
  /** How the box was chosen — see `FramingSource`. */
  source: FramingSource;
  /**
   * Did the correction fall into a repeating orbit instead of converging?
   *
   * When it did, `settled` is false and **more passes cannot help**: the loop is
   * re-measuring states it has already been in. That is a fact about the fit
   * having no fixed point on this shot, not about the pass budget, and the two
   * used to print the same warning.
   */
  cycled: boolean;
  /**
   * Do the two content boxes agree, at the viewport that was used?
   *
   * `fitDistance` under `COINCIDENT_PIXELS`. This is what separates "the loop
   * fell short of its own target and the two shots are nevertheless in the same
   * place" from "the loop fell short because these are different shapes" — the
   * first is the tool's floor and the second is a finding.
   */
  agrees: boolean;
  /**
   * Whether the fit was APPLIED or only measured.
   *
   * `--viewport` pins the box, so the fit is reported and not used — which is the
   * most useful thing about pinning it: it separates "my keys are wrong" from
   * "my framing is wrong", and those are two different repairs.
   */
  applied: boolean;
  /**
   * The same two content boxes in **world units**, when the sidecar records the
   * reference's scale.
   *
   * ⭐ This is the one place a difference of pure scale can show up at all. The
   * framing deliberately absorbs it — a candidate is authored in its own
   * coordinates, so "twice as big in world units" is a choice of units and not an
   * error, and a tool that reported it as one would be reporting the thing it was
   * built to be blind to. But an author who measured the shot off the frames IS
   * working in the frames' units, and for them these two numbers are directly
   * comparable and a 2 % disagreement is a real finding. So it is printed, with
   * what it does and does not mean attached.
   */
  units: { candidate: Extent; reference: Extent; ratio: number } | null;
  /**
   * What the MAE-refined final pass found, and whether it moved the box.
   *
   * `null` when nothing could be searched (no frame with reference ink). See
   * `FramingRefinement`.
   */
  refinement: FramingRefinement | null;
}

/**
 * The final framing pass, which asks a different question from every pass above
 * it: not *do the two extents register?* but *is a constant pixel of this set's
 * MAE a framing offset?*
 *
 * ## Why it exists, and why it is the last thing that happens
 *
 * Issue #146 measured the answer on the spineboy candidates: a **constant**
 * translation of one or two pixels is worth 12 % of `death`'s headline
 * reference-denominator MAE and up to 30 % of a fitted set's, while what is left
 * after it is taken out is per-frame and small. That is `fitFraming`'s documented
 * "extent is not alignment" floor arriving as a tenth of the number an author is
 * reading as motion. `OffsetScan` searches whole-pixel offsets against the MAE
 * itself, so it cannot walk off the answer the way the extent refinement measured
 * and rejected in `frameByDeclaredBox` did — the figure it minimises is the figure
 * the report prints.
 *
 * ## ⭐ Where it is allowed to move the box, and where it only reports
 *
 * **A fitted box is an estimate and gets corrected. An exact box does not.**
 *
 * - `derived` — the box came from a fit of extents, so a constant pixel in it is
 *   the estimator's own floor. The offset is applied.
 * - `declared` — `frames.json`'s box is not an estimate of where the frames were
 *   drawn, it is where they were drawn (`frameByDeclaredBox`). A constant pixel
 *   *there* is the candidate's own figure sitting a pixel off inside the right
 *   box, which is a finding an author can act on and the framing must not absorb.
 *   Searched, reported, never applied — and measured: over the committed corpus
 *   every declared-box set's best offset is the exact identity, so this branch
 *   has cost nothing so far and would only ever fire on a real offset.
 * - `pinned` — `--viewport` is the author's claim about their own coordinates and
 *   nothing here overrides it, exactly as the fit above is measured and not
 *   applied.
 */
export interface FramingRefinement {
  /** The best whole-pixel offset found, in frame pixels. `0, 0` means none was. */
  dx: number;
  dy: number;
  /** Was it applied to the box the set was measured in? */
  applied: boolean;
  /** The set's mean reference-denominator MAE at the box the framing chose... */
  before: number;
  /** ...and at `dx, dy`, which is the same figure with the constant taken out. */
  after: number;
  /** How far the search looked, and how many frames it pooled. */
  radius: number;
  frames: number;
  /**
   * Why the offset was not applied — `null` when it was.
   *
   * `identity` is the answer this pass gives on a set whose framing is already
   * where the picture is, and it is a measurement rather than a default: the
   * search ran over the whole window and the identity won it.
   */
  declined: 'identity' | 'below-threshold' | 'box-is-exact' | 'pinned' | null;
}

/** A width and a height in world units. */
export interface Extent {
  width: number;
  height: number;
}

/** The substitution `--texture-from` made, and what it could not reach. */
export interface TextureFromReport {
  /** The atlas whose texels stood in, as it was named on the command line. */
  atlas: string;
  /** Every `scale:` its text declares — the line that says a pack is coarser. */
  scales: number[];
  /**
   * The same for the CANDIDATE's own atlas, so the two are read side by side —
   * `null` when the candidate has no atlas beside it to read them off (issue
   * #1020), which is not the same claim as declaring none.
   */
  candidateScales: number[] | null;
  /**
   * Regions the substituting atlas does not have, or the candidate packs rotated
   * so its own corner order cannot be inverted — see `artUvsOf`. Those pieces kept
   * their own texture, so a non-empty list means the floor below is a MIXTURE and
   * is not the whole of the resampling.
   */
  unmatched: string[];
}

export interface CheckReport {
  candidate: { skeleton: string; atlas: string };
  /**
   * Which implementation of the posing seam posed the CANDIDATE, and why
   * (issue #968): `core` — rigc's own, reading the `skeleton.model.json` a
   * build writes beside the pair — or `spine` (spine-core), with the reason the
   * core was not used. `note` is `render`'s `poser` line, word for word.
   *
   * In the report because a figure is only readable beside what produced it:
   * the reference side is pixels either way, and a report that did not say
   * which poser drew the candidate would be a number with two possible
   * subjects. The two are measured to give the same report on every tree row;
   * this field is what lets a reader see which one this is.
   */
  poser: { name: PoserName; note: string };
  framesDir: string;
  framesRoot: string;
  /**
   * The skin the CANDIDATE was posed under, or `null` for no skin at all.
   *
   * ⭐ In the report rather than only in the run's arguments because a figure is
   * only readable beside what produced it: on a multi-skin rig the same
   * candidate and the same frames give a different number per skin, and a
   * `check.json` that did not say which one it was is a number with no subject
   * (issue #571).
   */
  skin: string | null;
  /**
   * The skin `frames.json` records for the reference frames, or `null`.
   *
   * `null` covers two facts that are the same on disk — the frames set no skin,
   * and the frames were rendered before the field existed — which is why a
   * mismatch against it is refused and an absence is only noted. See `notes`.
   */
  referenceSkin: string | null;
  /** One framing per set, or one across every set — see `FramingScope`. */
  framingScope: FramingScope;
  /**
   * How the candidate's own world box was chosen, when ONE box covers the run.
   *
   * `null` under a per-shot scope with more than one set compared: there is no
   * single answer then, and each `AnimationCheck` carries its own. A run that
   * compared exactly one set fills these in whatever the scope, because for one
   * set the two scopes are the same measurement.
   */
  framing: FramingHow | null;
  /** The box the CANDIDATE was rendered into, at the reference's pixel size. */
  viewport: Framing | null;
  /** Where the candidate's drawn pixels ended up against the reference's. */
  framingFit: FramingReport | null;
  /**
   * The declared-box probe over every set pooled — see `DeclaredBoxProbe`.
   *
   * The run-level answer, which is the one a shared scope is measured by. Under a
   * per-shot scope each `AnimationCheck` carries its own and that is the one that
   * decided its framing; this stays reported because it is the figure the shared
   * box on the line beside it came from.
   */
  declaredBox: DeclaredBoxProbe | null;
  /**
   * The framing ONE shared box gives across every set compared.
   *
   * Under `per-shot` it is both reported and used: every set that cannot take the
   * frames' own declared box is measured in it. It is also the figure that says
   * *why* a whole-root run is a different measurement — a set that reads well in
   * the declared box and badly here is a set the old whole-root run was measuring
   * through somebody else's silhouette, which is what `idle` reading 41.59 against
   * 18.77 was (issue #100).
   *
   * `null` when the scope is already shared — `framingFit` is that number then —
   * and when only one set was compared, where the two scopes are the same thing.
   */
  sharedFraming: FramingReport | null;
  /**
   * The box the REFERENCE was rendered into, when the sidecar records one.
   *
   * Informational: the two skeletons do not share a coordinate system, so these
   * numbers are not comparable term by term. The pixel dimensions are — they are
   * the same grid — and a difference between them is the diagnostic.
   */
  referenceViewport: Framing | null;
  background: RGBA;
  /**
   * The candidate's bone tree, cut into chains — the roster the report prints.
   *
   * Printed rather than assumed, because a decomposition an author has to guess at
   * is one they will read wrong: the table says `front-thigh` and the roster says
   * which bones and which slots that name covers. `src/chains.ts` owns the rule.
   */
  chains: BoneChain[];
  animations: AnimationCheck[];
  /** The texture-only substitution, when one was asked for — `null` otherwise. */
  textureFrom: TextureFromReport | null;
  notes: string[];
}

// ---------------------------------------------------------------------------
// posing the candidate against one frame set
// ---------------------------------------------------------------------------

/** One reference frame and the candidate frame that shares its index. */
export interface FramePair {
  index: number;
  file: string;
  frame: Frame;
}

/** One frame set, posed and paired up with the frames on disk. */
export interface PreparedSet {
  set: FrameSet;
  candidateAnimation: string | null;
  candidateFrames: number;
  referenceFrames: number;
  pairs: FramePair[];
  /**
   * Every frame the candidate sampled, in index order — not only the ones a file
   * on disk pairs with.
   *
   * The contact sheet holds a tile for every SAMPLED frame, so a set that commits
   * two stills out of 311 needs all 311 poses to be compared against it
   * (`SheetCheck`). Kept as poses rather than plates: a `Frame` is geometry, and
   * holding 311 rendered plates of a busy shot is a quarter of a gigabyte.
   */
  frames: Frame[];
  notes: string[];
  /** Set when nothing could be compared at all, saying why. */
  missing: string | null;
}
