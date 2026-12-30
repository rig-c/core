import { hypot2 } from '../numeric.ts';
import { isFiniteNumber, isObject, isPoint, shown, type Refuse } from './declaration.ts';

export type Pt = readonly [number, number];

// ---------------------------------------------------------------------------
// the input
// ---------------------------------------------------------------------------

/**
 * The motion a candidate must stay correct under — declared, never posed. Part-local drawing px, y down (§7, Q3–Q5,
 * rig-parts#126). Nothing in it has a default.
 */
export interface SkinningEnvelope {
  /** D₀: the bone every other bone's deformation is measured against — the slot's bone (Q4). Its own terms are 0. */
  reference: string;
  /** Every bone either mesh binds, other than `reference`, once each. */
  bones: SkinningEnvelopeBone[];
}

/** One bone of a `SkinningEnvelope`: the bound on how its deformation differs from the reference's. */
export interface SkinningEnvelopeBone {
  bone: string;
  /**
   * εₖ ≥ ‖Aₖ − A₀‖₂ over the motion, Aₖ and A₀ the linear parts of the two bones' deformations — dimensionless,
   * finite, 0 or more. A rotation by up to θ relative to the reference is 2 sin(θ / 2); `skinningEnvelopeBone` derives
   * it from declared rotation and scale ranges.
   */
  linear: number;
  /** cₖ, drawing px: the pivot of the lever bound |(Dₖ − D₀) q| ≤ εₖ |q − cₖ| + τₖ — usually the bone's setup joint. */
  pivot: [number, number];
  /** τₖ, drawing px, 0 or more: the lever bound's constant — how far Dₖ and D₀ carry the pivot apart. */
  translation: number;
}

/**
 * `ReductionTargets.skinning` (issue #1295, §7 mechanism 1, the reducer half): the envelope and the bound every step of
 * a reduction is held to, measured against the reduction's own `source` — the original, fixed for the call. A number
 * for `maxResidual` vetoes every removal, boundary run and post-pass whose residual is over it; `null` declares the
 * bound absent — no step reads it and the result's row is `undeclared`.
 */
export interface ReductionSkinning {
  envelope: SkinningEnvelope;
  maxResidual: number | null;
}

/**
 * One bone's declared motion, relative to its setup pose, as `skinningEnvelopeBone` reads it. Every field is required.
 *
 * Coordinates: `pivot` is the bone's setup joint (world origin) in the attachment's drawing frame, px, y down.
 * Rotations and scales are the bone's LOCAL values over the motion relative to its setup values — the keys of its
 * rotate and scale timelines — so a bone that does not move declares `[0, 0]` and `[1, 1]`.
 */
export interface BoneMotionRange {
  bone: string;
  /** Where the range comes from. Only `'keys'` is certified; any other value — `'physics'` — is refused by name. */
  source: 'keys';
  /** The setup joint in drawing px, y down. */
  pivot: [number, number];
  /** Local rotation minus setup rotation over the motion, degrees, [min, max]. */
  rotate: [number, number];
  /** Local scale over setup scale, per axis, [min, max]. */
  scaleX: [number, number];
  scaleY: [number, number];
  /** The most the bone's local translation moves its joint from setup, drawing px, 0 or more. */
  translate: number;
  /** The bone's setup as the rig declares it — checked against the helper's assumptions, never corrected. */
  setup: { scaleX: number; scaleY: number; shearX: number; shearY: number; inherit: 'normal' };
}

/**
 * What `skinningEnvelopeBone` composes: the chain from the skeleton's root to the envelope's reference, and from below
 * the reference down to the bone the entry is for.
 */
export interface EnvelopeBoneRanges {
  /** Root first, ending at the reference bone: every bone the reference's world transform is composed of. */
  referenceChain: BoneMotionRange[];
  /** Parent first, from the reference's child down to the bone the entry is for (its last element). At least one. */
  chain: BoneMotionRange[];
}

/** `skinningEnvelopeBone`'s planted faults, for the helper's negative controls (MQ133): scale ranges ignored, the joints' motion ignored. */
export type EnvelopePlant = 'scale-ignored' | 'translation-ignored';

function rangeOf(refuse: Refuse, who: string, at: string, value: unknown, positive: boolean): [number, number] {
  if (!Array.isArray(value) || value.length !== 2 || !isFiniteNumber(value[0]) || !isFiniteNumber(value[1]) || value[0] > value[1] || (positive && value[0] <= 0)) {
    refuse('REDUCE_INPUT_MISSING', `${who}: ${at} is ${shown(value)}; required [min, max], finite, min <= max${positive ? ', min above 0' : ''}`);
  }
  return [value[0], value[1]];
}

/** e = ‖R(θ) diag(σx, σy) − I‖₂ bounded by 2 sin(θ / 2) + max |σ − 1|, and the scale's norm max |σ|, over a declared range. */
function stepOf(refuse: Refuse, who: string, at: string, r: unknown): { e: number; norm: number; translate: number; pivot: Pt; rotation: number; scale: number } {
  if (!isObject(r) || typeof r.bone !== 'string' || r.bone === '') refuse('REDUCE_INPUT_MISSING', `${who}: ${at} is ${shown(r)}; required a BoneMotionRange`);
  const name = `${at} (bone "${r.bone}")`;
  if (r.source !== 'keys') {
    refuse(
      'SKINNING_RANGE_UNSUPPORTED',
      `${who}: ${name}.source is ${shown(r.source)}; required "keys" — a range not declared by the bone's own keys (a physics swing, a range read off a posed schedule) is not certified by this helper, so it is refused rather than turned into a bound`,
    );
  }
  if (!isPoint(r.pivot)) refuse('REDUCE_INPUT_MISSING', `${who}: ${name}.pivot is ${shown(r.pivot)}; required the setup joint as a pair of finite drawing px`);
  const rotate = rangeOf(refuse, who, `${name}.rotate`, r.rotate, false);
  const sx = rangeOf(refuse, who, `${name}.scaleX`, r.scaleX, true);
  const sy = rangeOf(refuse, who, `${name}.scaleY`, r.scaleY, true);
  if (!isFiniteNumber(r.translate) || r.translate < 0) refuse('REDUCE_INPUT_MISSING', `${who}: ${name}.translate is ${shown(r.translate)}; required a finite number of drawing px, 0 or more`);
  const setup = r.setup;
  if (!isObject(setup) || !isFiniteNumber(setup.scaleX) || !isFiniteNumber(setup.scaleY) || !isFiniteNumber(setup.shearX) || !isFiniteNumber(setup.shearY) || typeof setup.inherit !== 'string') {
    refuse('REDUCE_INPUT_MISSING', `${who}: ${name}.setup is ${shown(setup)}; required { scaleX, scaleY, shearX, shearY, inherit } as the rig declares them`);
  }
  if (Math.abs(setup.scaleX) !== Math.abs(setup.scaleY) || setup.scaleX === 0) {
    refuse('SKINNING_RANGE_UNSUPPORTED', `${who}: ${name}.setup scale is (${setup.scaleX}, ${setup.scaleY}); required a uniform setup scale — under a nonuniform one the bone's deformation is not a rotation and scale of the drawing, and the bound is not proven`);
  }
  if (setup.shearX !== 0 || setup.shearY !== 0) refuse('SKINNING_RANGE_UNSUPPORTED', `${who}: ${name}.setup shear is (${setup.shearX}, ${setup.shearY}); required (0, 0) — a sheared setup is outside the helper's assumptions`);
  if (setup.inherit !== 'normal') refuse('SKINNING_RANGE_UNSUPPORTED', `${who}: ${name}.setup.inherit is ${shown(setup.inherit)}; required "normal" — another inherit mode composes the chain otherwise than the helper does`);
  const theta = Math.min(Math.max(Math.abs(rotate[0]), Math.abs(rotate[1])), 180);
  const rotation = 2 * Math.sin((theta * Math.PI) / 360);
  const scale = Math.max(Math.abs(sx[0] - 1), Math.abs(sx[1] - 1), Math.abs(sy[0] - 1), Math.abs(sy[1] - 1));
  const norm = Math.max(sx[1], sy[1]);
  return { e: rotation + scale, norm, translate: r.translate, pivot: r.pivot, rotation, scale };
}

export function envelopeBoneWith(refuse: Refuse, ranges: EnvelopeBoneRanges, plant: EnvelopePlant | null): SkinningEnvelopeBone {
  const who = 'skinningEnvelopeBone';
  if (!isObject(ranges) || !Array.isArray(ranges.referenceChain) || !Array.isArray(ranges.chain)) refuse('REDUCE_INPUT_MISSING', `${who}: the input is ${shown(ranges)}; required { referenceChain: BoneMotionRange[], chain: BoneMotionRange[] }`);
  if (ranges.referenceChain.length === 0) refuse('REDUCE_INPUT_MISSING', `${who}: referenceChain is empty; required the bones from the skeleton's root to the reference, at least the reference`);
  if (ranges.chain.length === 0) refuse('REDUCE_INPUT_MISSING', `${who}: chain is empty; required the bones below the reference down to the bone the entry is for, at least that bone`);
  const above = Array.from(ranges.referenceChain, (r, i) => stepOf(refuse, who, `referenceChain[${i}]`, r));
  const below = Array.from(ranges.chain, (r, i) => stepOf(refuse, who, `chain[${i}]`, r));
  const S = above.reduce((s, x) => s * (plant === 'scale-ignored' ? 1 : x.norm), 1);
  const eOf = (x: { e: number; rotation: number }): number => (plant === 'scale-ignored' ? x.rotation : x.e);
  const composed = below.reduce((s, x) => s * (1 + eOf(x)), 1) - 1;
  const last = below[below.length - 1];
  const c = last.pivot;
  let delta = plant === 'translation-ignored' ? 0 : last.translate;
  for (let j = below.length - 2; j >= 0; j--) {
    if (plant === 'translation-ignored') break;
    const x = below[j];
    delta = eOf(x) * hypot2(c[0] - x.pivot[0], c[1] - x.pivot[1]) + (1 + eOf(x)) * delta + x.translate;
  }
  const bone = ranges.chain[ranges.chain.length - 1].bone;
  const linear = S * composed;
  const translation = S * delta;
  if (!Number.isFinite(linear) || !Number.isFinite(translation)) {
    refuse('SKINNING_RANGE_UNSUPPORTED', `${who}: bone "${bone}" composes to linear ${linear}, translation ${translation}; required finite bounds`);
  }
  return { bone, linear, pivot: [c[0], c[1]], translation };
}
