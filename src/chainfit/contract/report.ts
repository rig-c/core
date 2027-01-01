import type { PoseBackground } from '../../pose/pixels.ts';
import type { ChainFitBoneView } from './bone.ts';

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
