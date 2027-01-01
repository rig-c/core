import { COLLAPSED_X_AXIS_SQ, RUNTIME_DEG } from '../../core/world.ts';
import {
  L_ROTATION,
  L_SCALE_X,
  L_SCALE_Y,
  L_SHEAR_X,
  L_SHEAR_Y,
  L_X,
  L_Y,
  LOCALS,
  MODE_NO_ROTATION_OR_REFLECTION,
  MODE_NO_SCALE,
  MODE_NO_SCALE_OR_REFLECTION,
  MODE_NORMAL,
  MODE_ONLY_TRANSLATION,
  RAD,
  W_A,
  W_B,
  W_C,
  W_D,
  W_X,
  W_Y,
  WORLDS,
  type RuntimeModel,
} from '../model.ts';

// Per bone: x angle, cos, sin, then y angle, cos, sin. An all-NaN
// entry already has the right answer for a NaN angle.
const TRIG_STRIDE = 6;

export function createHierarchyTrig(bones: number): Float64Array {
  return new Float64Array(bones * TRIG_STRIDE).fill(NaN);
}

/**
 * Reuse only the sines and cosines of unchanged local angles. The sign of
 * zero matters to sine. Always reapply scales and the current parent frame.
 * Constraint reposes take the uncached path, leaving the next frame's hints
 * independent of how many times a constraint moved a bone.
 */
export function poseHierarchy(
  m: RuntimeModel, W: Float64Array, L: Float64Array, trig: Float64Array,
): void {
  const active = m.active;
  const parents = m.parents;
  const modes = m.modes;
  const nb = m.boneNames.length;
  for (let i = 0; i < nb; i++) {
    const parent = parents[i];
    if (active[i] === 0 || (parent >= 0 && modes[i] !== MODE_NORMAL)) {
      poseBone(m, W, L, i, true);
      continue;
    }

    const l = i * LOCALS;
    const o = i * WORLDS;
    const t = i * TRIG_STRIDE;
    const rotation = L[l + L_ROTATION];
    const xAngle = (rotation + L[l + L_SHEAR_X]) * RAD;
    const yAngle = (rotation + 90 + L[l + L_SHEAR_Y]) * RAD;
    if (!Object.is(trig[t], xAngle)) {
      trig[t] = xAngle;
      trig[t + 1] = Math.cos(xAngle);
      trig[t + 2] = Math.sin(xAngle);
    }
    if (!Object.is(trig[t + 3], yAngle)) {
      trig[t + 3] = yAngle;
      trig[t + 4] = Math.cos(yAngle);
      trig[t + 5] = Math.sin(yAngle);
    }
    const scaleX = L[l + L_SCALE_X];
    const scaleY = L[l + L_SCALE_Y];
    const la = trig[t + 1] * scaleX;
    const lb = trig[t + 4] * scaleY;
    const lc = trig[t + 2] * scaleX;
    const ld = trig[t + 5] * scaleY;
    const x = L[l + L_X];
    const y = L[l + L_Y];
    if (parent < 0) {
      W[o + W_A] = la;
      W[o + W_B] = lb;
      W[o + W_C] = lc;
      W[o + W_D] = ld;
      W[o + W_X] = x;
      W[o + W_Y] = y;
      continue;
    }
    const q = parent * WORLDS;
    const pa = W[q + W_A];
    const pb = W[q + W_B];
    const pc = W[q + W_C];
    const pd = W[q + W_D];
    const px = W[q + W_X];
    const py = W[q + W_Y];
    W[o + W_A] = pa * la + pb * lc;
    W[o + W_B] = pa * lb + pb * ld;
    W[o + W_C] = pc * la + pd * lc;
    W[o + W_D] = pc * lb + pd * ld;
    W[o + W_X] = pa * x + pb * y + px;
    W[o + W_Y] = pc * x + pd * y + py;
  }
}

/**
 * One bone's world transform from its locals under its parent's current
 * world (`worldTransforms` and the update order's `poseBone`). An inactive
 * bone is zeroed by the hierarchy (`fresh`) and left as it is by a repose.
 */
export function poseBone(m: RuntimeModel, W: Float64Array, L: Float64Array, i: number, fresh: boolean): void {
  const o = i * WORLDS;
  if (m.active[i] === 0) {
    if (fresh) {
      W[o + W_A] = 0;
      W[o + W_B] = 0;
      W[o + W_C] = 0;
      W[o + W_D] = 0;
      W[o + W_X] = 0;
      W[o + W_Y] = 0;
    }
    return;
  }
  const l = i * LOCALS;
  const x = L[l + L_X];
  const y = L[l + L_Y];
  const rotation = L[l + L_ROTATION];
  const scaleX = L[l + L_SCALE_X];
  const scaleY = L[l + L_SCALE_Y];
  const shearX = L[l + L_SHEAR_X];
  const shearY = L[l + L_SHEAR_Y];
  const parent = m.parents[i];
  if (parent < 0) {
    // A root is its own frame at its own x, y.
    const xAngle = (rotation + shearX) * RAD;
    const yAngle = (rotation + 90 + shearY) * RAD;
    W[o + W_A] = Math.cos(xAngle) * scaleX;
    W[o + W_B] = Math.cos(yAngle) * scaleY;
    W[o + W_C] = Math.sin(xAngle) * scaleX;
    W[o + W_D] = Math.sin(yAngle) * scaleY;
    W[o + W_X] = x;
    W[o + W_Y] = y;
    return;
  }
  const q = parent * WORLDS;
  const pa = W[q + W_A];
  const pb = W[q + W_B];
  const pc = W[q + W_C];
  const pd = W[q + W_D];
  const px = W[q + W_X];
  const py = W[q + W_Y];
  switch (m.modes[i]) {
    case MODE_NORMAL: {
      const xAngle = (rotation + shearX) * RAD;
      const yAngle = (rotation + 90 + shearY) * RAD;
      const la = Math.cos(xAngle) * scaleX;
      const lb = Math.cos(yAngle) * scaleY;
      const lc = Math.sin(xAngle) * scaleX;
      const ld = Math.sin(yAngle) * scaleY;
      W[o + W_A] = pa * la + pb * lc;
      W[o + W_B] = pa * lb + pb * ld;
      W[o + W_C] = pc * la + pd * lc;
      W[o + W_D] = pc * lb + pd * ld;
      break;
    }
    case MODE_ONLY_TRANSLATION: {
      const xAngle = (rotation + shearX) * RAD;
      const yAngle = (rotation + 90 + shearY) * RAD;
      W[o + W_A] = Math.cos(xAngle) * scaleX;
      W[o + W_B] = Math.cos(yAngle) * scaleY;
      W[o + W_C] = Math.sin(xAngle) * scaleX;
      W[o + W_D] = Math.sin(yAngle) * scaleY;
      break;
    }
    case MODE_NO_ROTATION_OR_REFLECTION: {
      const xLengthSq = pa * pa + pc * pc;
      let c0: number;
      let c1: number;
      let c2: number;
      let c3: number;
      let r: number;
      if (xLengthSq > COLLAPSED_X_AXIS_SQ) {
        const k = Math.abs(pa * pd - pb * pc) / xLengthSq;
        c0 = pa;
        c1 = -pc * k;
        c2 = pc;
        c3 = pa * k;
        r = rotation - Math.atan2(pc, pa) * RUNTIME_DEG;
      } else {
        c0 = 0;
        c1 = -pb;
        c2 = 0;
        c3 = pd;
        r = rotation - 90 + Math.atan2(pd, pb) * RUNTIME_DEG;
      }
      const xAngle = (r + shearX) * RAD;
      const yAngle = (r + shearY + 90) * RAD;
      const la = Math.cos(xAngle) * scaleX;
      const lb = Math.cos(yAngle) * scaleY;
      const lc = Math.sin(xAngle) * scaleX;
      const ld = Math.sin(yAngle) * scaleY;
      W[o + W_A] = c0 * la + c1 * lc;
      W[o + W_B] = c0 * lb + c1 * ld;
      W[o + W_C] = c2 * la + c3 * lc;
      W[o + W_D] = c2 * lb + c3 * ld;
      break;
    }
    default: {
      // noScale and noScaleOrReflection (`noScaleDirection`, then the frame at rotation 0).
      const rr = rotation * RAD;
      const cos = Math.cos(rr);
      const sin = Math.sin(rr);
      const ux0 = pa * cos + pb * sin;
      const uy0 = pc * cos + pd * sin;
      const inverse = 1 / Math.sqrt(ux0 * ux0 + uy0 * uy0);
      const ux = ux0 * inverse;
      const uy = uy0 * inverse;
      const flip = m.modes[i] === MODE_NO_SCALE && pa * pd - pb * pc < 0 ? -1 : 1;
      const t0 = ux;
      const t1 = -uy * flip;
      const t2 = uy;
      const t3 = ux * flip;
      const xAngle = (0 + shearX) * RAD;
      const yAngle = (0 + 90 + shearY) * RAD;
      const la = Math.cos(xAngle) * scaleX;
      const lb = Math.cos(yAngle) * scaleY;
      const lc = Math.sin(xAngle) * scaleX;
      const ld = Math.sin(yAngle) * scaleY;
      W[o + W_A] = t0 * la + t1 * lc;
      W[o + W_B] = t0 * lb + t1 * ld;
      W[o + W_C] = t2 * la + t3 * lc;
      W[o + W_D] = t2 * lb + t3 * ld;
    }
  }
  W[o + W_X] = pa * x + pb * y + px;
  W[o + W_Y] = pc * x + pd * y + py;
}

/** A bone's locals read back from its world transform (`localFromWorld` in src/core/constraints.ts).
 * All five inherit modes: the no-scale forms read rotation first, rebuild
 * `noScaleDirection`, and retain the x-angle residual as shearX in `decompose`.
 */
export function localFromWorld(m: RuntimeModel, W: Float64Array, L: Float64Array, bi: number): void {
  const w = bi * WORLDS;
  const l = bi * LOCALS;
  const parent = m.parents[bi];
  const mode = parent < 0 ? MODE_NORMAL : m.modes[bi];
  let pa = 1;
  let pb = 0;
  let pc = 0;
  let pd = 1;
  let px = 0;
  let py = 0;
  if (parent >= 0) {
    const q = parent * WORLDS;
    pa = W[q + W_A];
    pb = W[q + W_B];
    pc = W[q + W_C];
    pd = W[q + W_D];
    px = W[q + W_X];
    py = W[q + W_Y];
  }
  const pid = 1 / (pa * pd - pb * pc);
  const dx = W[w + W_X] - px;
  const dy = W[w + W_Y] - py;
  L[l + L_X] = dx * (pd * pid) - dy * (pb * pid);
  L[l + L_Y] = dy * (pa * pid) - dx * (pc * pid);
  L[l + L_SHEAR_X] = 0;
  const wa = W[w + W_A];
  const wb = W[w + W_B];
  const wc = W[w + W_C];
  const wd = W[w + W_D];
  if (mode === MODE_NO_SCALE || mode === MODE_NO_SCALE_OR_REFLECTION) {
    const det = pa * pd - pb * pc;
    const flip = mode === MODE_NO_SCALE && det < 0 ? -1 : 1;
    const sign = det < 0 ? -1 : 1;
    const rotation = Math.atan2((pa * wc - pc * wa) * sign, (pd * wa - pb * wc) * sign) * RUNTIME_DEG;
    const rr = rotation * RAD;
    const cos = Math.cos(rr), sin = Math.sin(rr);
    let ux = pa * cos + pb * sin, uy = pc * cos + pd * sin;
    const length = 1 / Math.sqrt(ux * ux + uy * uy);
    ux *= length; uy *= length;
    decompose(L, l, ux * wa + uy * wc, (ux * wc - uy * wa) * flip, ux * wb + uy * wd, (ux * wd - uy * wb) * flip, true);
    L[l + L_ROTATION] = rotation;
    return;
  }
  if (mode === MODE_ONLY_TRANSLATION) {
    decompose(L, l, wa, wc, wb, wd);
    return;
  }
  if (mode === MODE_NO_ROTATION_OR_REFLECTION) {
    const xLengthInverse = 1 / (pa * pa + pc * pc);
    const detInverse = 1 / Math.abs(pa * pd - pb * pc);
    decompose(L, l, (pa * wa + pc * wc) * xLengthInverse, (pa * wc - pc * wa) * detInverse, (pa * wb + pc * wd) * xLengthInverse, (pa * wd - pc * wb) * detInverse);
    L[l + L_ROTATION] = L[l + L_ROTATION] + Math.atan2(pc, pa) * RUNTIME_DEG;
    return;
  }
  const ia = pd * pid;
  const ib = pb * pid;
  const ic = pc * pid;
  const id = pa * pid;
  decompose(L, l, ia * wa - ib * wc, id * wc - ic * wa, ia * wb - ib * wd, id * wd - ic * wb);
}

/** A local matrix with columns `(la, lc)` and `(lb, ld)` as rotation, scales and shear (`decompose`). */
function decompose(L: Float64Array, l: number, la: number, lc: number, lb: number, ld: number, shearX = false): void {
  const sx = Math.sqrt(la * la + lc * lc);
  const yLength = Math.sqrt(lb * lb + ld * ld);
  if (!(sx > 0.0001)) {
    L[l + L_SCALE_X] = 0;
    L[l + L_SCALE_Y] = yLength;
    L[l + L_SHEAR_Y] = 0;
    L[l + L_ROTATION] = yLength > 0.00001 ? Math.atan2(ld, lb) * RUNTIME_DEG - 90 : 0;
    return;
  }
  const xAngle = Math.atan2(lc, la) * RUNTIME_DEG;
  const det = la * ld - lb * lc;
  const yAngle = Math.atan2(ld, lb) * RUNTIME_DEG;
  L[l + (shearX ? L_SHEAR_X : L_ROTATION)] = xAngle;
  L[l + L_SCALE_X] = sx;
  L[l + L_SCALE_Y] = det < 0 ? -yLength : yLength;
  const right = det < 0 ? -90 : 90;
  let shear = yAngle - ((shearX ? 0 : xAngle) + right);
  shear = shear > 180 ? shear - 360 : shear < -180 ? shear + 360 : shear;
  L[l + L_SHEAR_Y] = yLength > 0.00001 ? shear : 0;
}
