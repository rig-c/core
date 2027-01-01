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
