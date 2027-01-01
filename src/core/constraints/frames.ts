/**
 * ## Reading local values back from a world transform (`localFromWorld`)
 *
 * The runtime's re-derived values were read directly: a second transform
 * constraint with `localSource` reading the bone's `rotate`, `x`, `y`,
 * `scaleX`, `scaleY`, `shearY` onto an unrelated bone's `x` at scale 10000
 * gave each to 1e-10, and they agree with these rules on every probe:
 *
 * - `normal`: the local matrix is the parent's inverse (1 over its
 *   determinant, multiplied in) times the world matrix, and the local
 *   position the same inverse applied to the world origin's offset. Then
 *   `scaleX` is the x column's length and `shearX` is 0; ⚠️ **a local x
 *   column shorter than 0.0001 is read as `scaleX` 0**, `shearY` 0, `scaleY`
 *   the y column's length and `rotation` the y column's angle less 90 —
 *   measured on a column collapsed to 1.8e-6 by two `scaleX` properties, where
 *   the runtime read `rotation` −248.958 (the unwrapped y angle less 90) and
 *   `scaleX` 0. Otherwise `rotation` is the x column's angle, `scaleY` the y
 *   column's length — NEGATIVE when the determinant is — and `shearY` the y
 *   column's angle less `rotation + 90`, or less `rotation − 90` when the
 *   determinant is negative, brought once into (−180, 180]. The negative
 *   `scaleY` and the right angle taken off the other way are what reproduce
 *   the runtime's ±2.66e-6° residual on a reflected bone: 138 of 400
 *   reflected and sheared probes missed with a positive `scaleY`; turning the
 *   y angle by 180 first agrees to 1e-10 and not to the bit
 *   (`../constraints.ts`, *To the bit*).
 * - `onlyTranslation`: the world matrix is the local matrix.
 * - `noRotationOrReflection`: the local matrix is taken against the parent's
 *   conformal matrix (the frame `../world.ts` builds for that mode), and the
 *   parent's x-axis angle is added to the rotation.
 * - `noScale`, `noScaleOrReflection`: `rotation` is the angle of the parent's
 *   inverse applied to the world x column; the frame the forward pose builds
 *   from that rotation (`noScaleDirection` in `../world.ts`) is formed, both
 *   world columns are read in it (flipped when the parent reflects, for
 *   `noScale`), and that local matrix is decomposed with its x column's
 *   angle — a residual of rounding — kept as `shearX`, and `shearY` measured
 *   from 0, as the forward frame `frame(0, shearX, shearY, …)` reads them.
 *
 * Each of the five held on 300 probes at the million-unit amplifier: a world
 * edit on the bone, then a translation-only edit on its parent that makes the
 * bone re-posed from its re-derived values (`CC06`).
 */
import { type CoreInheritMode, type CoreWorld, RUNTIME_PI, modeMatrix, noScaleDirection, worldTransforms } from '../world.ts';
import type { ModelBone } from '../../model.ts';

export const DEG = 180 / RUNTIME_PI;

export const RAD = RUNTIME_PI / 180;

// ---------------------------------------------------------------------------
// solving
// ---------------------------------------------------------------------------

/** A change brought once into (−180, 180] — the wrap measured in `./ik.ts` (−180 goes to 180). */
export function wrap180(r: number): number {
  return r > 180 ? r - 360 : r <= -180 ? r + 360 : r;
}

const IDENTITY: CoreWorld = { a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0 };

export function modeOf(bone: ModelBone): CoreInheritMode {
  const m = bone.inheritMode;
  if (m === undefined || m.length === 0) return 'normal';
  const folded = m[0].toLowerCase() + m.slice(1);
  return folded === 'onlyTranslation' || folded === 'noRotationOrReflection' || folded === 'noScale' || folded === 'noScaleOrReflection' ? folded : 'normal';
}

/**
 * The rules issue #979 measured on collapsed frames and on bones the posed
 * skin leaves unposed (`../constraints.ts`'s *Unposed bones and collapsed frames*),
 * as one object so that a control can plant each one back to the reading
 * before it (`CorePlant.solver`); nothing else passes another.
 */
export interface SolverRules {
  /** An ik frame whose determinant is at most this in magnitude is collapsed: a one-bone ik reads the target at the frame's origin, a two-bone ik reads its grandparent's inverse as zero. */
  ikCollapsedDet: number;
  /** A one-bone ik under a `noRotationOrReflection` parent: the floor under the parent x axis's squared length. */
  ikXAxisFloor: number;
  /** `localFromWorld`: a local x column that is not above 0.0001 — NaN included — reads as collapsed, and a y column no longer than 0.00001 reads rotation 0 (x collapsed too) or shearY 0. */
  readBackCollapsed: boolean;
  /** A world-space `rotate` source negates the constraint's `rotation` unless its determinant is above 0 — at 0 too. */
  offsetNegatedAtZeroDet: boolean;
  /** An inactive bone is never posed again, and the bones below it are posed again only when a constraint moved it. */
  inactiveHoldsItsWorld: boolean;
  /** A transform constraint is applied when its source is active, to every bone it names. */
  transformIgnoresBoneActivity: boolean;
  /** A pose in which a posed bone reads a bone whose value depends on the runtime's previous pass is refused by name (`unposedLeakWhy`). */
  refuseHistoryLeak: boolean;
  /** An ik naming an inactive bone is applied when its target is active, reading the frame above its first bone as a fresh skeleton holds it: zeros unless the pass brought that bone up to date before the ik (`frameUpdatedBefore`). */
  ikOverInactiveFresh: boolean;
  /** `localFromWorld`, a reflected local matrix: `shearY` is the y angle less `rotation − 90` (issue #966), not the y angle turned by 180 less `rotation + 90`. */
  readBackReflectedShear: boolean;
  /** `localFromWorld` in `noRotationOrReflection`: the conformal frame's inverse applied as the parent x axis over its squared length and its y axis over |det| (issue #966), not divided by the conformal determinant. */
  readBackConformalInverse: boolean;
  /** `localFromWorld` in the two `noScale` modes: the world columns read in the frame the forward pose builds from the rotation just read, the x column's residual angle kept as `shearX` (issue #966), not the x column's length with `shearX` 0. */
  readBackNoScaleFrame: boolean;
  /** An additive world-space `shearY`: `(v + 90)·RAD − 90·RAD` (issue #966), not `v·RAD`. */
  additiveShearRightAngle: boolean;
  /** A two-bone ik: a parent scale of 0 counts as positive in the product of the scale signs (issue #966), not as 0. */
  ikZeroScaleSignPositive: boolean;
  /** A one-bone ik compresses or stretches only a bone whose length times scaleX is above this (issue #966; the reading before, 0.0001, left bones between the two unscaled). */
  ikStretchMinLength: number;
  /** A two-bone ik whose child's origin is nearer the parent's than this, in the grandparent frame, is a one-bone ik on the parent with the child at rotation 0 (issue #966); negative, never. */
  ikTwoBoneNearChild: number;
  /** A slider poses again every bone its animation keys, whether or not a timeline wrote it — before its first key too (issue #989) — not only the bones a timeline wrote. */
  sliderReposesKeyedBones: boolean;
  /** A slider's additive scale key: `current + (v·setup − setup)·mix` (issue #989), not `current + (v − 1)·setup·mix`. */
  sliderAdditiveScaleProduct: boolean;
  /** A slider's scale key at mix exactly 1 writes `setup·v` itself (issue #989), not `from + (setup·v − from)·1`. */
  sliderScaleMixOneIsTarget: boolean;
  /**
   * Issue #1049, each the rule `../constraints_slider.ts` *Physics timelines* states — `false` (or the named reading)
   * plants the reading it rejected: a slider's physics keys write the pass's physics records (`false`: write nothing);
   * a non-additive one blends from the CURRENT value (`false`: from the setup value); only `wind` and `gravity` add
   * (`false`: every value kind adds); a `mass` key blends the mass (`false`: the inverse); the write lasts one pass
   * (`false`: what a slider wrote stands on the next step wherever the step's own animation does not key it); a
   * `reset` key fires nothing (`false`: a key at or before the slider's time resets its constraints on every pass).
   */
  sliderWritesPhysics: boolean;
  sliderPhysicsFromCurrent: boolean;
  sliderPhysicsAddsWindGravityOnly: boolean;
  sliderPhysicsBlendsMass: boolean;
  sliderPhysicsLastsOnePass: boolean;
  sliderPhysicsResetIsDead: boolean;
}

/** The runtime's rules, as measured. */
export const RUNTIME_SOLVER_RULES: Readonly<SolverRules> = {
  ikCollapsedDet: 0.00001,
  ikXAxisFloor: 0.00001,
  readBackCollapsed: true,
  offsetNegatedAtZeroDet: true,
  inactiveHoldsItsWorld: true,
  transformIgnoresBoneActivity: true,
  ikOverInactiveFresh: true,
  refuseHistoryLeak: true,
  readBackReflectedShear: true,
  readBackConformalInverse: true,
  readBackNoScaleFrame: true,
  additiveShearRightAngle: true,
  ikZeroScaleSignPositive: true,
  ikStretchMinLength: 0.00001,
  ikTwoBoneNearChild: 0.00001,
  sliderReposesKeyedBones: true,
  sliderAdditiveScaleProduct: true,
  sliderScaleMixOneIsTarget: true,
  sliderWritesPhysics: true,
  sliderPhysicsFromCurrent: true,
  sliderPhysicsAddsWindGravityOnly: true,
  sliderPhysicsBlendsMass: true,
  sliderPhysicsLastsOnePass: true,
  sliderPhysicsResetIsDead: true,
};

/** The runtime's rules with a plant's over them. */
export function solverRules(plant: Partial<SolverRules> | undefined): Readonly<SolverRules> {
  return plant === undefined ? RUNTIME_SOLVER_RULES : { ...RUNTIME_SOLVER_RULES, ...plant };
}

/** The runtime's `scaleY` for a bone an ik scaled by `s` along its length (the `volume` measurement in `./ik.ts`). */
export function volumeScaleY(scaleY: number, s: number): number {
  return scaleY / (s < 0.7 ? 0.25 + s * 0.642857 : s);
}

/** The state the solvers work on: every bone's local values, its world transform, and which bones are active. */
export interface SolverState {
  bones: ModelBone[];
  index: Map<string, number>;
  world: Map<string, CoreWorld>;
  active: ReadonlySet<string>;
  /** `RUNTIME_SOLVER_RULES` unless a plant passes others. */
  rules: Readonly<SolverRules>;
}

export function bone(state: SolverState, name: string): ModelBone {
  return state.bones[state.index.get(name) as number];
}

export function parentWorld(state: SolverState, b: ModelBone): CoreWorld {
  return b.parent === undefined ? IDENTITY : (state.world.get(b.parent) as CoreWorld);
}

/** One bone's world transform from its local values under its parent's current world transform — `../world.ts`'s arithmetic. */
export function poseBone(state: SolverState, b: ModelBone): void {
  // An inactive bone is not posed again: it keeps its zeros, or what a constraint wrote into them (issue #979).
  if (!state.active.has(b.name)) {
    if (!state.rules.inactiveHoldsItsWorld) state.world.set(b.name, { a: 0, b: 0, c: 0, d: 0, worldX: 0, worldY: 0 });
    return;
  }
  if (b.parent === undefined) {
    state.world.set(b.name, worldTransforms([b]).get(b.name) as CoreWorld);
    return;
  }
  const p = state.world.get(b.parent) as CoreWorld;
  const [a, bb, c, d] = modeMatrix(modeOf(b), p, b);
  const x = b.x ?? 0;
  const y = b.y ?? 0;
  state.world.set(b.name, { a, b: bb, c, d, worldX: p.a * x + p.b * y + p.worldX, worldY: p.c * x + p.d * y + p.worldY });
}

/** The bone's local values read back from its world transform, as measured above. */
export function localFromWorld(b: ModelBone, p: CoreWorld, w: CoreWorld, rules: Readonly<SolverRules> = RUNTIME_SOLVER_RULES): void {
  const mode = b.parent === undefined ? 'normal' : modeOf(b);
  const pid = 1 / (p.a * p.d - p.b * p.c);
  const dx = w.worldX - p.worldX;
  const dy = w.worldY - p.worldY;
  // The inverse's entries are formed first, then applied (issue #966): `dx·d·pid` reads last-bit off where `dx·(d·pid)` does not.
  b.x = dx * (p.d * pid) - dy * (p.b * pid);
  b.y = dy * (p.a * pid) - dx * (p.c * pid);
  b.shearX = 0;
  if (mode === 'noScale' || mode === 'noScaleOrReflection') {
    const det = p.a * p.d - p.b * p.c;
    const flip = mode === 'noScale' && det < 0 ? -1 : 1;
    if (!rules.readBackNoScaleFrame) {
      // The reading before issue #966's second cut, kept for the control that plants it back (CW03).
      const length = Math.sqrt(w.a * w.a + w.c * w.c);
      const [ux, uy] = [w.a / length, w.c / length];
      decompose(b, length, 0, ux * w.b + uy * w.d, (ux * w.d - uy * w.b) * flip, rules);
      b.rotation = Math.atan2((uy * p.a - ux * p.c) / det, (ux * p.d - uy * p.b) / det) * DEG;
      return;
    }
    // The rotation first: the angle of the parent's adjugate applied to the world x column, both parts negated when the parent reflects (issue #966).
    const sign = det < 0 ? -1 : 1;
    const rotation = Math.atan2((p.a * w.c - p.c * w.a) * sign, (p.d * w.a - p.b * w.c) * sign) * DEG;
    // Then the frame the forward pose builds from that rotation, and the world columns read in it — its transpose, flipped for noScale under a reflecting parent.
    const [ux, uy] = noScaleDirection([p.a, p.b, p.c, p.d], rotation);
    decompose(b, ux * w.a + uy * w.c, (ux * w.c - uy * w.a) * flip, ux * w.b + uy * w.d, (ux * w.d - uy * w.b) * flip, rules, 'shearX');
    b.rotation = rotation;
    return;
  }
  let la: number;
  let lb: number;
  let lc: number;
  let ld: number;
  if (mode === 'onlyTranslation') {
    [la, lb, lc, ld] = [w.a, w.b, w.c, w.d];
  } else if (mode === 'noRotationOrReflection') {
    if (rules.readBackConformalInverse) {
      // The conformal frame's inverse as its axes over their lengths (issue #966): the x axis over its squared length, the y axis over |det|, each reciprocal multiplied in.
      const xLengthInverse = 1 / (p.a * p.a + p.c * p.c);
      const detInverse = 1 / Math.abs(p.a * p.d - p.b * p.c);
      [la, lb, lc, ld] = [(p.a * w.a + p.c * w.c) * xLengthInverse, (p.a * w.b + p.c * w.d) * xLengthInverse, (p.a * w.c - p.c * w.a) * detInverse, (p.a * w.d - p.c * w.b) * detInverse];
    } else {
      // The reading before issue #966's second cut, kept for the control that plants it back (CW02).
      const k = Math.abs(p.a * p.d - p.b * p.c) / (p.a * p.a + p.c * p.c);
      const [ca, cb, cc, cd] = [p.a, -p.c * k, p.c, p.a * k];
      const cdet = ca * cd - cb * cc;
      [la, lb, lc, ld] = [(cd * w.a - cb * w.c) / cdet, (cd * w.b - cb * w.d) / cdet, (ca * w.c - cc * w.a) / cdet, (ca * w.d - cc * w.b) / cdet];
    }
    decompose(b, la, lc, lb, ld, rules);
    b.rotation = (b.rotation ?? 0) + Math.atan2(p.c, p.a) * DEG;
    return;
  } else {
    const [ia, ib, ic, id] = [p.d * pid, p.b * pid, p.c * pid, p.a * pid];
    [la, lb, lc, ld] = [ia * w.a - ib * w.c, ia * w.b - ib * w.d, id * w.c - ic * w.a, id * w.d - ic * w.b];
  }
  decompose(b, la, lc, lb, ld, rules);
}

/**
 * A local matrix `[la lb; lc ld]` (columns `(la, lc)` and `(lb, ld)`) as rotation, scales and shears — the header's rule.
 * `xAngleIn` says which field takes the x column's angle: `rotation` (every mode but the two `noScale` ones), or `shearX`
 * — the two `noScale` modes, whose rotation is read first (issue #966: the runtime keeps the residual angle of the x
 * column, in the frame built from that rotation, as `shearX`, and measures `shearY` from 0, as the forward frame
 * `frame(0, shearX, shearY, …)` reads them).
 */
function decompose(b: ModelBone, la: number, lc: number, lb: number, ld: number, rules: Readonly<SolverRules>, xAngleIn: 'rotation' | 'shearX' = 'rotation'): void {
  const sx = Math.sqrt(la * la + lc * lc);
  const yLength = Math.sqrt(lb * lb + ld * ld);
  // Not above the bound, NaN included (issue #979: a collapsed parent's inverse is NaN, and the runtime reads scaleX 0 and shearY 0 from it); a y column no longer than 0.00001 reads rotation 0.
  if (rules.readBackCollapsed ? !(sx > 0.0001) : sx <= 0.0001) {
    b.scaleX = 0;
    b.scaleY = yLength;
    b.shearY = 0;
    b.rotation = !rules.readBackCollapsed || yLength > 0.00001 ? Math.atan2(ld, lb) * DEG - 90 : 0;
    return;
  }
  const xAngle = Math.atan2(lc, la) * DEG;
  const det = la * ld - lb * lc;
  let yAngle = Math.atan2(ld, lb) * DEG;
  if (xAngleIn === 'rotation') b.rotation = xAngle;
  else b.shearX = xAngle;
  b.scaleX = sx;
  b.scaleY = det < 0 ? -yLength : yLength;
  // The inverse of the forward frame's `rotation + 90 + shearY` (issue #966): the y angle less `rotation + 90`, or, when the determinant is negative (the
  // reflection carried by the negative scaleY), less `rotation − 90` — the reading before turned the y angle by 180 first and then took `rotation + 90` off.
  const from = xAngleIn === 'rotation' ? xAngle : 0;
  let right = 90;
  if (det < 0) {
    if (rules.readBackReflectedShear) right = -90;
    else yAngle += 180;
  }
  let shear = yAngle - (from + right);
  shear = shear > 180 ? shear - 360 : shear < -180 ? shear + 360 : shear;
  // A y column no longer than 0.00001 reads shearY 0 (issue #979), as it reads rotation 0 when the x column is collapsed too.
  b.shearY = !rules.readBackCollapsed || yLength > 0.00001 ? shear : 0;
}
