import type { PoseBackground } from '../pose.ts';

export class ChainFitError extends Error {}

/**
 * The `spec` field every report carries, so a consumer can refuse a future shape.
 *
 * ⚠️ Bumped from `rigc-chainfit/1` by the inward step, and the bump is the point:
 * a consumer that switched exhaustively on `role` or on `refusal.reason` now has
 * two values it has never seen — `inward` and `no-bracket` — and a bone whose
 * refusal used to read `no-anchor` can now read `no-bracket` instead. Everything
 * `/1` carried is still there and still means the same thing; what changed is the
 * range of two enums, which is exactly what a version exists to announce.
 */
export const CHAINFIT_SPEC = 'rigc-chainfit/2';

// ---------------------------------------------------------------------------
// the constants the search is made of — every one of them is reported
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// the report
// ---------------------------------------------------------------------------

/** One placement of one part, in frame pixels, y down, origin top-left. */
export interface ChainFitPlacement {
  /** Where the part image's own centre — `(width/2, height/2)` — lands. */
  x: number;
  y: number;
  /** Screen degrees: positive turns clockwise on screen. `screenToSpineDegrees` converts. */
  rotationDeg: number;
  /** Uniform, as frame pixels per part pixel. */
  scale: number;
  /**
   * The searched degree of freedom, in **Spine** degrees relative to the bone's
   * setup rotation — the delta a `rotate` key would carry.
   *
   * `null` where the quantity does not exist: an anchored bone whose own parent is
   * unplaced has a placement read straight off the picture and no link above it to
   * measure a local rotation against.
   */
  hingeDeg: number | null;
  /** The bone's local rotation this placement implies, Spine degrees. `null` with `hingeDeg`. */
  localRotationDeg: number | null;
  /** The stretch factor on the bone. `1` where the DOF was not free, `null` with `hingeDeg`. */
  stretch: number | null;
  /**
   * Alpha-weighted mean absolute colour error over the part's **visible** pixels,
   * 0..1 — the objective of `src/pose.ts`, with the covered pixels dropped from
   * both sums rather than charged. Lower is better explained; that is all it means.
   */
  residual: number;
  /**
   * The share of the part's own alpha weight the residual was computed on: what
   * nothing drawn after it covered, at the placement the set was frozen at.
   *
   * ⚠️ Read every residual next to this. Both halves of a low residual on a 0.08
   * visible share are true, and neither is worth much on its own.
   */
  visibleShare: number;
  /** Part pixels behind that share — the count the number actually rests on. */
  scoredPixels: number;
  /**
   * The same share recomputed where the answer LANDED, rather than where the set
   * was frozen. Far from `visibleShare` means the fit moved out of its own
   * measurement; another pass is the repair, and `search.passes` says how many ran.
   */
  visibleShareAtFit: number;
  /** Share of the VISIBLE weight whose per-pixel error clears `UNEXPLAINED_TOLERANCE`. */
  unexplained: number;
  /** Share of the part's WHOLE alpha weight that lands outside the frame canvas. */
  offCanvas: number;
  /** Frame pixels of material this placement accounts for, over its visible set. */
  footprint: number;
  /** Axis-aligned box the placed part occupies, frame pixels. */
  bbox: { x: number; y: number; width: number; height: number };
}

export type ChainFitRefusalReason =
  | 'no-anchor'
  /**
   * The bone has anchored descendants but they do not bracket it: one where two
   * are needed, or two that sit on top of each other, or every path to them
   * crossing a bone whose own hinge or scale is unknown.
   *
   * ⚠️ Distinct from `no-anchor` on purpose. `no-anchor` says *nothing on this
   * limb or below it was trusted*, and the repair is upstream at the anchor pass.
   * `no-bracket` says *something below it was trusted and it was not enough*, and
   * the repair is the rig's own topology or one more anchor on a different
   * sub-chain — a different sentence to a caller who has to act on it.
   */
  | 'no-bracket'
  | 'occluded'
  | 'no-match'
  | 'empty-part'
  | 'no-part-image'
  | 'unsupported-geometry';

export interface ChainFitRefusal {
  reason: ChainFitRefusalReason;
  detail: string;
}

/** One anchored descendant an inward determination was read from. */
export interface ChainFitInwardDeterminant {
  /** The anchored bone whose pivot supplied two of the four equations. */
  bone: string;
  /** The part its anchor was read from — how the anchor pass names it. */
  part: string;
  /** Frame pixels from the determined bone's own pivot to this one's. */
  leverPx: number;
  /**
   * Frame pixels between where the adopted answer predicts this pivot and where
   * this anchor actually put it.
   *
   * ⭐ Zero by construction at `redundancy` 0 — two determinants and four unknowns
   * leave nothing to disagree — and a real measurement above it. Same philosophy
   * as `pivotDisagreementPx`: the number is not an error to be minimised, it is
   * the rig and the picture disagreeing by that much, in the one place the
   * disagreement is visible.
   */
  offsetPx: number;
  /**
   * Bones strictly between the determined bone and this one. They carry no art, so
   * their hinge could not be fitted and their SETUP rotation was composed through —
   * every number in this determination inherits that assumption.
   */
  carried: string[];
}

/** How an `inward` bone was determined, and what prices the determination. */
export interface ChainFitInwardView {
  /**
   * Only one form exists, and naming it is how a future one stays readable beside
   * it: `descendants` = two or more anchored descendants fixed all four numbers.
   */
  form: 'descendants';
  determinants: ChainFitInwardDeterminant[];
  /** Anchored descendants that could NOT be used, named with the reason rather than dropped. */
  rejected: { bone: string; why: string }[];
  /**
   * Equations the solve had beyond the four a similarity needs — `2 × determinants − 4`.
   *
   * 🚨 Read `disagreementPx` next to this and never without it. At `redundancy` 0
   * the disagreement is `null`, because a determination with nothing left over
   * cannot be checked against itself: it fits its own two points exactly whether
   * or not the rig is right. Redundancy is where the diagnostic value lives.
   */
  redundancy: number;
  /** The widest frame-pixel span between two determinant pivots — what the rotation was read across. */
  leverPx: number;
  /** The floor `leverPx` had to clear, so an answer at its edge is visible as one. */
  minLeverPx: number;
  /**
   * The worst `offsetPx` over the determinants: the over-determination residual,
   * in frame pixels. `null` at `redundancy` 0.
   *
   * 🚨 **It says the determination disagrees with itself. It does NOT say which
   * determinant is wrong.** The solve is least squares, so a displacement on one
   * anchor is spread across every determinant near it — measured on the chain-fit
   * fixture, a deliberate 4 px error on `buried` came back as 1.95 px on `arm`
   * and 1.74 px on `buried`, because those two sit 5 bone units apart while the
   * third is 24 away and nothing in the arithmetic can tell a tight pair apart.
   * Read the per-determinant `offsetPx` list as a pattern, and attribute with a
   * second frame or with `pivotDisagreementPx` on the anchors themselves.
   */
  disagreementPx: number | null;
}

/** What the rig says about the bone this part hangs off, and what was searched on it. */
export interface ChainFitBoneView {
  name: string;
  parent: string | null;
  /** The bone's own setup rotation, Spine degrees — what `hingeDeg` is measured from. */
  setupRotationDeg: number;
  /**
   * Chain links from the trunk. `0` means this part's own bone IS the trunk — it
   * was anchored, or it was determined inward — and `-1` means unplaced.
   */
  depth: number;
  /** The bone this part's placement is ultimately hung from, or `null`. */
  anchoredTo: string | null;
  /**
   * What that trunk bone is: an `anchor` read off the picture, or an `inward`
   * determination read off two anchors below it.
   *
   * ⚠️ The field to check before quoting anything hung off it. An `inward` trunk
   * was never seen by the anchor pass, so every placement below it inherits the
   * determination's own uncertainty — `bone.inward.disagreementPx` on that trunk
   * bone is where that uncertainty is priced.
   */
  anchoredToRole: 'anchor' | 'inward' | null;
  /**
   * Non-`null` only on a bone this run determined INWARD, and then it is the whole
   * account of that determination. See `ChainFitInwardView`.
   */
  inward: ChainFitInwardView | null;
  dof: {
    /**
     * Always searched on a chain bone: the hinge is the premise of the instrument.
     * `false` on an anchor and on an inward bone — neither had anything searched.
     */
    rotation: boolean;
    /** Searched only where the candidate leaves scale free — see `DEFAULT_STRETCH_RATIO`. */
    stretch: boolean;
    /**
     * The candidate keys a `translate` timeline on this bone, so the pivot the
     * hinge turned about is itself something the rig moves. The placement is still
     * read off pixels; it is `localRotationDeg` that stops being keyable alone.
     */
    pivotFree: boolean;
  };
  /** The window taken, so an answer at its edge is visible as one. */
  window: { hingeMinDeg: number; hingeMaxDeg: number; hingeStepDeg: number; stretchMin: number; stretchMax: number };
  /** Other parts scored together with this one, because they hang off the same bone. */
  sharedWith: string[];
  /**
   * Bones between the anchor and this one that carry no art. Nothing could fit
   * their hinge, so their setup rotation was carried through and every placement
   * below them inherits that assumption.
   */
  carriedBones: string[];
  /**
   * Anchored bones only: how far the chain's own prediction of this bone's pivot
   * is from where the anchor put it, in frame pixels. It is a measure of the RIG
   * against the picture — a large value says the joint offset the candidate
   * declares is not the joint the frame shows. `null` when the chain had no
   * prediction, which is every anchor whose parent is unplaced.
   */
  pivotDisagreementPx: number | null;
}

/** What the anchor pass said about this part, whether or not it became an anchor. */
export interface ChainFitAnchorVerdict {
  residual: number;
  unexplained: number;
  ambiguous: boolean;
  /** Did it clear `ANCHOR_MAX_RESIDUAL` / `ANCHOR_MAX_UNEXPLAINED` and come back unique? */
  eligible: boolean;
}

export interface ChainFitPart {
  /** The part PNG's file name — how the report names the part everywhere. */
  part: string;
  path: string;
  slot: string;
  attachment: string;
  width: number;
  height: number;
  /**
   * `anchor` = taken from the anchor pass; `chain` = fitted through the rig;
   * `inward` = DETERMINED from two or more anchored descendants, with nothing
   * searched; `unplaced` = none of the three.
   */
  role: 'anchor' | 'chain' | 'inward' | 'unplaced';
  bone: ChainFitBoneView;
  /**
   * Why this answer should not be taken at face value, or `null`.
   *
   * ⚠️ `placement` is still filled in under `occluded` and `no-match`, on purpose:
   * a refusal names why not to trust a number, it does not hide it. The reasons
   * that leave it `null` — `no-anchor`, `no-bracket`, `empty-part`,
   * `no-part-image`, `unsupported-geometry` — are the ones where nothing was
   * placed at all.
   */
  refusal: ChainFitRefusal | null;
  placement: ChainFitPlacement | null;
  /** Other hinge answers inside the ambiguity margin, best first. */
  alternates: ChainFitPlacement[];
  ambiguous: boolean;
  /**
   * What the anchor pass made of this same part on this same frame, or `null` when
   * it had nothing for it.
   *
   * ⭐ The field that makes the two instruments readable together: `eligible` false
   * with a `chain` placement beside it is a part the chain bought.
   */
  anchorVerdict: ChainFitAnchorVerdict | null;
  /** Plain-language versions of everything above, in the order they were found. */
  notes: string[];
}

export interface ChainFitReport {
  spec: string;
  /** The coordinate contract, spelled out in the file rather than assumed. */
  space: string;
  candidate: {
    skeleton: string;
    /** The skins searched for each slot's setup attachment, in the order tried. */
    skins: string[];
    bones: number;
    slots: number;
    /** Slots with a setup attachment this run could resolve to a region. */
    drawn: number;
    /** Setup draw order, back to front — the order the masks were built in. */
    drawOrder: string[];
  };
  images: string;
  frame: { path: string; width: number; height: number; background: PoseBackground };
  anchor: {
    source: 'pose' | 'file';
    path: string | null;
    criterion: { maxResidual: number; maxUnexplained: number; requireUnambiguous: boolean };
    /** The parts whose answer was trusted, and whose bones the walk started from. */
    anchored: string[];
  };
  /**
   * The inward step's own account, beside `anchor` because it is the other way a
   * trunk gets into this report.
   */
  inward: {
    /** Bones this run determined from two or more anchored descendants, in bone order. */
    determined: string[];
    criterion: { minDeterminants: number; minLeverPx: number; determinantsMustBeAnchored: boolean };
  };
  search: {
    hinge: { minDeg: number; maxDeg: number; stepDeg: number; steps: number };
    stretch: { ratio: number; steps: number; freeFrom: string };
    minVisible: number;
    maxResidual: number;
    ambiguity: { absolute: number; relative: number; hingeDeg: number };
    passes: number;
    occluderAlpha: number;
  };
  /** What the numbers above cannot see. Read before consuming them. */
  caveats: string[];
  parts: ChainFitPart[];
}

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
