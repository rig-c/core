/** IK writes only the caller's local values. The pose owns the subsequent hierarchy update. */
import { RUNTIME_DEG as DEG, RUNTIME_PI } from '../../core/world.ts';
import {
  IK_BEND_POSITIVE,
  IK_STRETCH,
  L_ROTATION,
  L_SCALE_X,
  L_SCALE_Y,
  L_SHEAR_X,
  L_X,
  L_Y,
  LOCALS,
  MODE_NO_ROTATION_OR_REFLECTION,
  MODE_NO_SCALE,
  MODE_NO_SCALE_OR_REFLECTION,
  MODE_NORMAL,
  MODE_ONLY_TRANSLATION,
  SCALE_Y_UNIFORM,
  SCALE_Y_VOLUME,
  W_A,
  W_B,
  W_C,
  W_D,
  W_X,
  W_Y,
  WORLDS,
  type RuntimeIk,
  type RuntimeModel,
} from '../model.ts';

/** A change brought once into (−180, 180] — −180 goes to 180 (src/core/constraints.ts). */
function wrap180(r: number): number {
  return r > 180 ? r - 360 : r <= -180 ? r + 360 : r;
}

/** The runtime's `scaleY` for a bone an ik scaled by `s` along its length (src/core/constraints.ts, the `volume` measurement). */
function volumeScaleY(scaleY: number, s: number): number {
  return scaleY / (s < 0.7 ? 0.25 + s * 0.642857 : s);
}

/** A one-bone ik (`solveOne`). */
export function solveOne(
  m: RuntimeModel, L: Float64Array, W: Float64Array,
  bi: number, ti: number, mix: number, compress: boolean, stretch: boolean, scaleYMode: number,
): void {
  const parent = m.parents[bi];
  const q = parent * WORLDS;
  let pa = 1;
  let pb = 0;
  let pc = 0;
  let pd = 1;
  let pwx = 0;
  let pwy = 0;
  if (parent >= 0) {
    pa = W[q + W_A];
    pb = W[q + W_B];
    pc = W[q + W_C];
    pd = W[q + W_D];
    pwx = W[q + W_X];
    pwy = W[q + W_Y];
  }
  const bw = bi * WORLDS;
  const tw = ti * WORLDS;
  const l = bi * LOCALS;
  const mode = m.modes[bi];
  let turn = 0;
  let lx: number;
  let ly: number;
  if (mode === MODE_NO_ROTATION_OR_REFLECTION) {
    const k = Math.abs(pa * pd - pb * pc) / Math.max(0.00001, pa * pa + pc * pc);
    pb = -pc * k;
    pd = pa * k;
    turn = Math.atan2(pc, pa) * DEG;
    const det = pa * pd - pb * pc;
    const x = W[tw + W_X] - pwx;
    const y = W[tw + W_Y] - pwy;
    if (Math.abs(det) <= 0.00001) {
      lx = 0;
      ly = 0;
    } else {
      lx = (x * pd - y * pb) / det - L[l + L_X];
      ly = (y * pa - x * pc) / det - L[l + L_Y];
    }
  } else if (mode === MODE_ONLY_TRANSLATION) {
    lx = W[tw + W_X] - W[bw + W_X];
    ly = W[tw + W_Y] - W[bw + W_Y];
  } else {
    const det = pa * pd - pb * pc;
    const x = W[tw + W_X] - pwx;
    const y = W[tw + W_Y] - pwy;
    if (Math.abs(det) <= 0.00001) {
      lx = 0;
      ly = 0;
    } else {
      lx = (x * pd - y * pb) / det - L[l + L_X];
      ly = (y * pa - x * pc) / det - L[l + L_Y];
    }
  }
  const rotation = L[l + L_ROTATION];
  const scaleX = L[l + L_SCALE_X];
  let r = -L[l + L_SHEAR_X] - rotation + turn + Math.atan2(ly, lx) * DEG;
  if (scaleX < 0) r += 180;
  L[l + L_ROTATION] = rotation + wrap180(r) * mix;
  const len = m.lengths[bi] * scaleX;
  if ((compress || stretch) && len > 0.00001) {
    const wx = W[tw + W_X] - W[bw + W_X];
    const wy = W[tw + W_Y] - W[bw + W_Y];
    const d = mode === MODE_NO_SCALE || mode === MODE_NO_SCALE_OR_REFLECTION ? Math.sqrt(wx * wx + wy * wy) : Math.sqrt(lx * lx + ly * ly);
    if ((compress && d < len) || (stretch && d > len)) {
      const s = (d / len - 1) * mix + 1;
      L[l + L_SCALE_X] = scaleX * s;
      if (scaleYMode === SCALE_Y_UNIFORM) L[l + L_SCALE_Y] = L[l + L_SCALE_Y] * s;
      else if (scaleYMode === SCALE_Y_VOLUME) L[l + L_SCALE_Y] = volumeScaleY(L[l + L_SCALE_Y], s);
    }
  }
}

/** A two-bone ik (`solveTwo`): whether it changed the parent. */
export function solveTwo(
  m: RuntimeModel, L: Float64Array, W: Float64Array,
  c: RuntimeIk, mix: number, softness: number, flags: number,
): boolean {
  const pi = c.bones[0];
  const ci = c.bones[1];
  if (m.modes[pi] !== MODE_NORMAL || m.modes[ci] !== MODE_NORMAL) return false;
  const stretch = (flags & IK_STRETCH) !== 0;
  const g = m.parents[pi] * WORLDS;
  const pw = pi * WORLDS;
  const tw = c.target * WORLDS;
  const pl = pi * LOCALS;
  const cl = ci * LOCALS;
  const ga = W[g + W_A];
  const gb = W[g + W_B];
  const gc = W[g + W_C];
  const gd = W[g + W_D];
  const gx = W[g + W_X];
  const gy = W[g + W_Y];
  const gdet = ga * gd - gb * gc;
  const gid = Math.abs(gdet) <= 0.00001 ? 0 : 1 / gdet;
  const px = L[pl + L_X];
  const py = L[pl + L_Y];
  const psx = L[pl + L_SCALE_X];
  const psy = L[pl + L_SCALE_Y];
  const csx = L[cl + L_SCALE_X];
  let sx = psx;
  let sy = psy;
  const cx = L[cl + L_X];
  let cy = L[cl + L_Y];
  const uniform = Math.abs(Math.abs(psx) - Math.abs(psy)) <= 0.00001;
  if (!uniform || stretch) cy = 0;
  let x = W[pw + W_A] * cx + W[pw + W_B] * cy + W[pw + W_X] - gx;
  let y = W[pw + W_C] * cx + W[pw + W_D] * cy + W[pw + W_Y] - gy;
  const ox = (x * gd - y * gb) * gid;
  const oy = (y * ga - x * gc) * gid;
  const dx = ox - px;
  const dy = oy - py;
  const l1 = Math.sqrt(dx * dx + dy * dy);
  let l2 = m.lengths[ci] * Math.abs(csx);
  if (l1 < 0.00001) {
    solveOne(m, L, W, pi, c.target, mix, false, stretch, 0);
    L[cl + L_ROTATION] = 0;
    L[cl + L_Y] = cy;
    return true;
  }
  x = W[tw + W_X] - gx;
  y = W[tw + W_Y] - gy;
  let tx = (x * gd - y * gb) * gid;
  let ty = (y * ga - x * gc) * gid;
  tx -= px;
  ty -= py;
  let d2 = tx * tx + ty * ty;
  const bend = (flags & IK_BEND_POSITIVE) !== 0 ? 1 : -1;
  if (softness !== 0) {
    const soft = softness * (Math.abs(psx) * (Math.abs(csx) + 1) * 0.5);
    const d = Math.sqrt(d2);
    const sd = d - l1 - l2 * Math.abs(psx) + soft;
    if (sd > 0) {
      const q = Math.min(1, sd / (soft * 2)) - 1;
      const pull = (sd - soft * (1 - q * q)) / d;
      tx -= pull * tx;
      ty -= pull * ty;
      d2 = tx * tx + ty * ty;
    }
  }
  let a1: number;
  let a2: number;
  if (uniform) {
    l2 *= Math.abs(psx);
    let cos = (d2 - l1 * l1 - l2 * l2) / (2 * l1 * l2);
    if (cos < -1) {
      cos = -1;
      a2 = Math.PI * bend;
    } else if (cos > 1) {
      cos = 1;
      a2 = 0;
      if (stretch) {
        const f = (Math.sqrt(d2) / (l1 + l2) - 1) * mix + 1;
        sx *= f;
        if (c.scaleY === SCALE_Y_UNIFORM) sy *= f;
        else if (c.scaleY === SCALE_Y_VOLUME) sy = volumeScaleY(sy, f);
      }
    } else a2 = Math.acos(cos) * bend;
    const along = l1 + l2 * cos;
    const across = l2 * Math.sin(a2);
    a1 = Math.atan2(ty * along - tx * across, tx * along + ty * across);
  } else {
    const ea = Math.abs(psx) * l2;
    const eb = Math.abs(psy) * l2;
    const aa = ea * ea;
    const bb = eb * eb;
    const qa = bb - aa;
    const qb = -2 * bb * l1;
    const qc = bb * l1 * l1 + aa * d2 - aa * bb;
    const disc = qb * qb - 4 * qa * qc;
    let solved = false;
    a1 = 0;
    a2 = 0;
    if (disc >= 0) {
      let q = Math.sqrt(disc);
      if (qb < 0) q = -q;
      q = -(qb + q) * 0.5;
      const r0 = q / qa;
      const r1 = qc / q;
      const X = Math.abs(r0) < Math.abs(r1) ? r0 : r1;
      const y2 = d2 - X * X;
      if (y2 >= 0) {
        const Y = Math.sqrt(y2) * bend;
        a1 = Math.atan2(ty, tx) - Math.atan2(Y, X);
        a2 = Math.atan2(Y / Math.abs(psy), (X - l1) / Math.abs(psx));
        solved = true;
      }
    }
    if (!solved) {
      let nearAngle = RUNTIME_PI;
      let nearX = l1 - ea;
      let nearY = 0;
      let nearDist = (l1 - ea) * (l1 - ea);
      let farAngle = 0;
      let farX = l1 + ea;
      let farY = 0;
      let farDist = (l1 + ea) * (l1 + ea);
      const vertex = (-ea * l1) / (aa - bb);
      if (vertex >= -1 && vertex <= 1) {
        const angle = Math.acos(vertex);
        const vx = ea * Math.cos(angle) + l1;
        const vy = eb * Math.sin(angle);
        const dist = vx * vx + vy * vy;
        if (dist < nearDist) {
          nearAngle = angle;
          nearX = vx;
          nearY = vy;
          nearDist = dist;
        }
        if (dist > farDist) {
          farAngle = angle;
          farX = vx;
          farY = vy;
          farDist = dist;
        }
      }
      if (d2 <= (nearDist + farDist) * 0.5) {
        a1 = Math.atan2(ty, tx) - Math.atan2(nearY * bend, nearX);
        a2 = nearAngle * bend;
      } else {
        a1 = Math.atan2(ty, tx) - Math.atan2(farY * bend, farX);
        a2 = farAngle * bend;
      }
    }
  }
  const signs = (psx < 0 ? -1 : 1) * (psy < 0 ? -1 : 1);
  // atan2 keeps the sign of zero on the positive x axis.
  const offset = cy === 0 && cx > 0 ? cy : Math.atan2(cy, cx);
  const parentRotation = L[pl + L_ROTATION];
  const parentChange = (a1 - signs * offset) * DEG + (psx < 0 ? 180 : 0) - parentRotation;
  L[pl + L_ROTATION] = parentRotation + wrap180(parentChange) * mix;
  L[pl + L_SCALE_X] = sx;
  L[pl + L_SCALE_Y] = sy;
  const childTarget = ((a2 + signs * offset) * DEG - L[cl + L_SHEAR_X]) * signs + (csx < 0 ? 180 : 0);
  const childRotation = L[cl + L_ROTATION];
  L[cl + L_Y] = cy;
  L[cl + L_ROTATION] = childRotation + wrap180(childTarget - childRotation) * mix;
  return true;
}
