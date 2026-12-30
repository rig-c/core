import { normaliseDegrees } from '../pose.ts';
import { DEG, type BonePlace } from './similarity.ts';
import type { PartPlace } from './visibility.ts';

// Only these setup fields survive the reader's check for a uniform similarity.
export interface BoneSetup {
  parent?: string;
  x?: number;
  y?: number;
  rotation?: number;
  scaleX?: number;
}

export interface Rig {
  bones: ReadonlyMap<string, BoneSetup>;
  boneOrder: string[];
  unsupported: Map<string, string>;
  keyed: Map<string, Set<string>>;
}

/** A region attachment's own geometry, defaulted, in the bone's local space. */
export interface AttachmentGeometry {
  x: number;
  y: number;
  /** Spine degrees, CCW — the attachment's own rotation inside the bone. */
  rotation: number;
  scaleX: number;
  scaleY: number;
  width: number;
  height: number;
}

/** One drawable this run will place. */
export interface DrawnSlot {
  slot: string;
  bone: string;
  attachment: string;
  /** The image name the attachment resolves against `--images`. */
  image: string;
  geometry: AttachmentGeometry;
}

/**
 * A bone-local point (Spine's y-up local space) into frame pixels.
 *
 * ⭐ The whole y flip, in one place. Spine composes in a y-up world with CCW
 * rotations; a frame is y-down with clockwise ones. Negating the local `y` and the
 * rotation together turns the composition into a plain screen-space similarity,
 * which is what lets every step below be one multiply — and it is verified rather
 * than argued: this reproduces `src/render.ts`'s own posed quads to 1e-5 px across
 * a 17-bone candidate, which is the check the selftest keeps.
 */
export function applyBoneLocal(p: BonePlace, u: number, v: number): [number, number] {
  const cos = Math.cos(p.rotDeg * DEG);
  const sin = Math.sin(p.rotDeg * DEG);
  const sv = -v;
  return [p.x + p.unit * (cos * u - sin * sv), p.y + p.unit * (sin * u + cos * sv)];
}

/** The child's placement, given the parent's and the two residual degrees of freedom. */
export function childPlace(parent: BonePlace, bone: BoneSetup, hingeDeg: number, stretch: number): BonePlace {
  const [x, y] = applyBoneLocal(parent, bone.x ?? 0, bone.y ?? 0);
  return {
    x,
    y,
    rotDeg: parent.rotDeg - ((bone.rotation ?? 0) + hingeDeg),
    unit: parent.unit * (bone.scaleX ?? 1) * stretch,
  };
}

/** Where the part image lands, given its bone's placement. */
export function partPlaceOf(bp: BonePlace, geometry: AttachmentGeometry, pngWidth: number): PartPlace {
  const [cx, cy] = applyBoneLocal(bp, geometry.x, geometry.y);
  return {
    cx,
    cy,
    rotDeg: bp.rotDeg - geometry.rotation,
    scale: (bp.unit * geometry.scaleX * geometry.width) / pngWidth,
  };
}

/** The inverse: one known part placement fixes its bone's, all four numbers of it. */
export function bonePlaceFromPart(pl: PartPlace, geometry: AttachmentGeometry, pngWidth: number): BonePlace {
  const unit = (pl.scale * pngWidth) / (geometry.width * geometry.scaleX);
  const rotDeg = pl.rotDeg + geometry.rotation;
  const cos = Math.cos(rotDeg * DEG);
  const sin = Math.sin(rotDeg * DEG);
  const sv = -geometry.y;
  return {
    x: pl.cx - unit * (cos * geometry.x - sin * sv),
    y: pl.cy - unit * (sin * geometry.x + cos * sv),
    rotDeg,
    unit,
  };
}

/** The link an already-placed pair of bones implies — the inverse of `childPlace`. */
export function linkOf(parent: BonePlace, child: BonePlace, bone: BoneSetup): { hingeDeg: number; stretch: number } {
  return {
    hingeDeg: normaliseDegrees(parent.rotDeg - child.rotDeg - (bone.rotation ?? 0)),
    stretch: child.unit / Math.max(1e-9, parent.unit * (bone.scaleX ?? 1)),
  };
}
