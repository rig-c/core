import type { FramingFit } from '../../framing.ts';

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
