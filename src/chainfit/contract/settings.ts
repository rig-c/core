/**
 * Share of a part's own alpha weight that has to survive the occluders before an
 * answer about it is printed rather than refused.
 *
 * ⚠️ Not a pass bar; it is where "this measurement is of that part" stops being
 * true. Below it the residual is a statement about a sliver, and the refusal names
 * the measured share beside this number so a caller who wants the sliver can read
 * past it — the placement is still filled in.
 */
export const DEFAULT_MIN_VISIBLE = 0.25;

/** Default hinge window, in Spine degrees about the bone's setup rotation. */
export const DEFAULT_HINGE_MIN = -180;
export const DEFAULT_HINGE_MAX = 180;

/**
 * Ratio window the stretch degree of freedom is searched over, when it is free.
 *
 * Free means the candidate's own animations key a `scale` timeline on that bone,
 * or the caller named `--stretch`. A rig that never scales a bone is a rig saying
 * that bone does not stretch, and inventing the freedom would hand back a length
 * the spec does not have.
 */
export const DEFAULT_STRETCH_RATIO = 1.25;

/**
 * How many times the masks are rebuilt from the answers and the fit rerun.
 *
 * The first pass freezes each part's visible set at the placement the RIG
 * predicts, which is the only seed available before anything is fitted. Where the
 * fit then moves a limb a long way, that frozen set was measured somewhere the
 * part no longer is — `visibleShareAtFit` is the field that says so. A second pass
 * re-freezes on the first pass's own answers, which is why two is the default and
 * one is a legitimate, faster, less converged choice.
 */
export const DEFAULT_PASSES = 2;

/**
 * What makes a `pose` answer good enough to anchor a chain on.
 *
 * ⭐ These two numbers are the 2026-09-03 measurement run's own "clean frame"
 * criterion, taken rather than invented: that run folded 147 `pose` reports and
 * counted a part as read when its residual was within 0.16, its `unexplained`
 * within 0.45, and it came back unambiguous. Anchoring asks the same question —
 * *is this placement trustworthy enough to hang other placements off?* — so it
 * gets the same line, and a caller who moves it moves a reported field.
 */
export const ANCHOR_MAX_RESIDUAL = 0.16;
export const ANCHOR_MAX_UNEXPLAINED = 0.45;

/** Two hinge answers this close are one answer under two names. */
export const AMBIGUITY_HINGE_DEG = 5;

/**
 * How far apart, in frame pixels, two anchored descendants have to sit before the
 * rotation they determine is worth printing.
 *
 * ⭐ Derived rather than picked. An inward determination reads the bone's rotation
 * off the DIRECTION between two anchored pivots, so a pivot error of ε px across a
 * lever of L px is an angle error of about ε / L radians. The anchor pass's own
 * placements are good to roughly half a pixel at best, and the chain-fit suite's
 * hinge tolerance is 3° = 0.052 rad, so a lever that keeps a half-pixel error
 * inside that tolerance has to be at least 0.5 / 0.052 ≈ 9.5 px. Eight is that
 * arithmetic rounded down to a number a reader can hold, and it is a **reported,
 * movable field** (`--inward-lever`) like every other threshold in this file.
 *
 * ⚠️ It is not a pass bar. Below it the bone is refused `no-bracket` naming the
 * measured lever beside this number, and — unlike `occluded` — nothing is printed,
 * because an angle read across two coincident points is not a placement that got
 * worse, it is not a placement.
 */
export const DEFAULT_MIN_LEVER_PX = 8;

export interface ChainFitOptions {
  /** A compiled candidate: a directory holding `skeleton.json`, or the path to one. */
  candidatePath: string;
  /** Where the candidate's attachment image names resolve to loose PNGs. */
  imagesDir: string;
  /** One pose frame. */
  framePath: string;
  /** A `rigc pose` report for this frame. Without it, one is computed internally. */
  anchorPath?: string;
  hinge?: { minDeg: number; maxDeg: number };
  /** Ratio window for the stretch DOF, and an explicit request to search it everywhere. */
  stretch?: number;
  minVisible?: number;
  maxResidual?: number;
  passes?: number;
  /** The inward step's lever floor, in frame pixels — see `DEFAULT_MIN_LEVER_PX`. */
  minLeverPx?: number;
  /** Sizes the internal anchor pass only; refused together with `anchorPath`. */
  scale?: { min: number; max: number };
  rotation?: { minDeg: number; maxDeg: number };
  anchorMaxResidual?: number;
  anchorMaxUnexplained?: number;
}
