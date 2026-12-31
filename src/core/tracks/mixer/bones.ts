import { keyIndexAt, valuesAt } from '../../animation/curves.ts';
import type { CompiledDocument } from '../../index.ts';
import type { TracksPlant } from '../contract.ts';
import type { Pose } from '../pose.ts';
import { CURRENT, FIRST, type MixTimeline, SETUP } from '../timelines.ts';

const signum = (v: number): number => (v > 0 ? 1 : v < 0 ? -1 : 0);

export function applyBone(doc: CompiledDocument, plant: TracksPlant, pose: Pose, tl: Extract<MixTimeline, { type: 'bone' }>, time: number, alpha: number, from: number, out: boolean, add: boolean): void {
  const bone = pose.bone(tl.bone);
  if (bone === null) return;
  const setup = doc.bones[tl.bone];
  if (tl.kind === 'inherit') {
    const restore = (): void => {
      if (setup.inheritMode === undefined) delete bone.inheritMode;
      else bone.inheritMode = setup.inheritMode;
    };
    if (out) {
      if (from !== CURRENT) restore();
      return;
    }
    const index = (plant.search ?? keyIndexAt)(tl.keys, time);
    if (index < 0) {
      if (from !== CURRENT) restore();
    } else bone.inheritMode = tl.keys[index].mode;
    return;
  }
  const v = valuesAt(tl.keys, time, plant);
  const relative = (field: 'x' | 'y' | 'rotation' | 'shearX' | 'shearY', i: number): void => {
    const s = setup[field] ?? 0;
    const c = bone[field] ?? 0;
    // `getRelativeValue`: from the setup pose the same either way; else the keyed value added, or the value over the setup mixed in.
    bone[field] = v === null ? beforeFirstKey(from, alpha, c, s) : from === SETUP ? s + v[i] * alpha : c + (add ? v[i] : v[i] + s - c) * alpha;
  };
  const pair = (fx: 'x' | 'shearX', fy: 'y' | 'shearY'): void => {
    const sx = setup[fx] ?? 0;
    const sy = setup[fy] ?? 0;
    if (v === null) {
      if (from === SETUP) {
        bone[fx] = sx;
        bone[fy] = sy;
      } else if (from === FIRST) {
        bone[fx] = (bone[fx] ?? 0) + (sx - (bone[fx] ?? 0)) * alpha;
        bone[fy] = (bone[fy] ?? 0) + (sy - (bone[fy] ?? 0)) * alpha;
      }
      return;
    }
    if (from === SETUP) {
      bone[fx] = sx + v[0] * alpha;
      bone[fy] = sy + v[1] * alpha;
    } else if (add) {
      bone[fx] = (bone[fx] ?? 0) + v[0] * alpha;
      bone[fy] = (bone[fy] ?? 0) + v[1] * alpha;
    } else {
      bone[fx] = (bone[fx] ?? 0) + (sx + v[0] - (bone[fx] ?? 0)) * alpha;
      bone[fy] = (bone[fy] ?? 0) + (sy + v[1] - (bone[fy] ?? 0)) * alpha;
    }
  };
  const scale = (field: 'scaleX' | 'scaleY', i: number): void => {
    const s = setup[field] ?? 1;
    const c = bone[field] ?? 1;
    bone[field] = v === null ? beforeFirstKey(from, alpha, c, s) : scaleValue(v[i] * s, alpha, from, out, add, c, s);
  };
  switch (tl.kind) {
    case 'rotate': relative('rotation', 0); break;
    case 'translate': pair('x', 'y'); break;
    case 'translatex': relative('x', 0); break;
    case 'translatey': relative('y', 0); break;
    case 'shear': pair('shearX', 'shearY'); break;
    case 'shearx': relative('shearX', 0); break;
    case 'sheary': relative('shearY', 0); break;
    case 'scale':
      if (v === null) {
        const sx = setup.scaleX ?? 1;
        const sy = setup.scaleY ?? 1;
        if (from === SETUP) {
          bone.scaleX = sx;
          bone.scaleY = sy;
        } else if (from === FIRST) {
          bone.scaleX = (bone.scaleX ?? 1) + (sx - (bone.scaleX ?? 1)) * alpha;
          bone.scaleY = (bone.scaleY ?? 1) + (sy - (bone.scaleY ?? 1)) * alpha;
        }
      } else {
        bone.scaleX = scaleValue(v[0] * (setup.scaleX ?? 1), alpha, from, out, add, bone.scaleX ?? 1, setup.scaleX ?? 1);
        bone.scaleY = scaleValue(v[1] * (setup.scaleY ?? 1), alpha, from, out, add, bone.scaleY ?? 1, setup.scaleY ?? 1);
      }
      break;
    case 'scalex': scale('scaleX', 0); break;
    case 'scaley': scale('scaleY', 0); break;
  }
}

/** `applyRotateTimeline`: a rotation mixed below full weight turns the way it first turned. */
export function applyRotate(doc: CompiledDocument, plant: TracksPlant, pose: Pose, tl: Extract<MixTimeline, { type: 'bone' }>, time: number, alpha: number, from: number, rotations: number[], i: number, firstFrame: boolean): void {
  if (firstFrame) rotations[i] = 0;
  if (alpha === 1) {
    applyBone(doc, plant, pose, tl, time, 1, from, false, false);
    return;
  }
  const bone = pose.bone(tl.bone);
  if (bone === null) return;
  const setup = doc.bones[tl.bone].rotation ?? 0;
  const v = valuesAt(tl.keys, time, plant);
  let r1: number;
  let r2: number;
  if (v === null) {
    if (from === SETUP) {
      bone.rotation = setup;
      return;
    }
    if (from === CURRENT) return;
    r1 = bone.rotation ?? 0;
    r2 = setup;
  } else {
    r1 = from === SETUP ? setup : (bone.rotation ?? 0);
    r2 = setup + v[0];
  }
  // Mix between rotations using the direction of the shortest route on the first frame while detecting crosses.
  let total: number;
  let diff = r2 - r1;
  diff -= Math.ceil(diff / 360 - 0.5) * 360;
  if (diff === 0) total = rotations[i];
  else {
    let lastTotal: number;
    let lastDiff: number;
    if (firstFrame) {
      lastTotal = 0;
      lastDiff = diff;
    } else {
      lastTotal = rotations[i];
      // A slot the runtime's array never wrote reads `undefined`, which compares as NaN.
      lastDiff = rotations[i + 1] ?? Number.NaN;
    }
    const loops = lastTotal - (lastTotal % 360);
    total = diff + loops;
    const current = diff >= 0;
    let dir = lastTotal >= 0;
    if (Math.abs(lastDiff) <= 90 && signum(lastDiff) !== signum(diff)) {
      if (Math.abs(lastTotal - loops) > 180) {
        total += 360 * signum(lastTotal);
        dir = current;
      } else if (loops !== 0) total -= 360 * signum(lastTotal);
      else dir = current;
    }
    if (dir !== current) total += 360 * signum(lastTotal);
    rotations[i] = total;
  }
  rotations[i + 1] = diff;
  bone.rotation = r1 + total * alpha;
}

/** `CurveTimeline1.beforeFirstKey`. */
function beforeFirstKey(from: number, alpha: number, current: number, setup: number): number {
  if (from === SETUP) return setup;
  if (from === FIRST) return current + (setup - current) * alpha;
  return current;
}

/** `CurveTimeline1.getScaleValue` past the first key, `value` the curve times the setup scale; added, its offset from the setup scale is added to the base. */
function scaleValue(value: number, alpha: number, from: number, out: boolean, add: boolean, current: number, setup: number): number {
  if (alpha === 1 && !add) return value;
  let base = from === SETUP ? setup : current;
  if (add) return base + (value - setup) * alpha;
  if (out) return base + (Math.abs(value) * Math.sign(base) - base) * alpha;
  base = Math.abs(base) * Math.sign(value);
  return base + (value - base) * alpha;
}
