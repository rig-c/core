import { RUNTIME_DEG as DEG, RUNTIME_PI } from '../../core/world.ts';
import {
  L_ROTATION, L_SCALE_X, L_SCALE_Y, L_SHEAR_Y, L_X, L_Y, LOCALS, RAD,
  W_A, W_B, W_C, W_D, W_X, W_Y, WORLDS, type RuntimeTransform,
} from '../model.ts';

const TWO_PI = 2 * RUNTIME_PI;
// The transform properties, by `TRANSFORM_PROPERTIES` index (src/core/constraints.ts).
const P_ROTATE = 0;
const P_X = 1;
const P_Y = 2;
const P_SCALE_X = 3;
const P_SCALE_Y = 4;
// `applyLocal` in src/core/constraints.ts: the six transform properties' local fields.
const PROPERTY_LOCAL = new Int32Array([L_ROTATION, L_X, L_Y, L_SCALE_X, L_SCALE_Y, L_SHEAR_Y]);

/** Absolute/additive transform, matching `solveTransform` in src/core/constraints.ts:
 * read the source per target/property, edit locals or the scratch world,
 * then repose the union in bone order (`repose` in that module). No read-back for a local target.
 */
export function solveTransform(
  c: RuntimeTransform, k: number, mixes: Float64Array, locals: Float64Array, W: Float64Array,
  w: Float64Array, changed: Int32Array, inWorld: Int32Array,
): number {
  const o6 = k * 6;
  // If all live mixes are zero, the loop only reads the source and copies to scratch.
  if (mixes[o6 + P_ROTATE] === 0 && mixes[o6 + P_X] === 0 && mixes[o6 + P_Y] === 0 &&
      mixes[o6 + P_SCALE_X] === 0 && mixes[o6 + P_SCALE_Y] === 0 && mixes[o6 + 5] === 0) return 0;
  let n = 0;
  for (let bk = 0; bk < c.bones.length; bk++) {
    const bi = c.bones[bk];
    const o = bi * WORLDS;
    w[W_A] = W[o + W_A];
    w[W_B] = W[o + W_B];
    w[W_C] = W[o + W_C];
    w[W_D] = W[o + W_D];
    w[W_X] = W[o + W_X];
    w[W_Y] = W[o + W_Y];
    let applied = false;
    for (let f = 0; f < c.fromProperty.length; f++) {
      const value = sourceValue(c, c.fromProperty[f], locals, W) - c.fromOffset[f];
      for (let q = c.toStart[f]; q < c.toEnd[f]; q++) {
        const property = c.toProperty[q];
        const mix = mixes[o6 + property];
        if (mix === 0) continue;
        let v = value * c.toScale[q] + c.toOffset[q];
        if (c.clamp) {
          const lo = Math.min(c.toOffset[q], c.toMax[q]);
          const hi = Math.max(c.toOffset[q], c.toMax[q]);
          v = v < lo ? lo : v > hi ? hi : v;
        }
        applied = true;
        if (c.localTarget) {
          const at = bi * LOCALS + PROPERTY_LOCAL[property];
          const current = locals[at];
          locals[at] = c.additive
            ? property === P_SCALE_X || property === P_SCALE_Y ? current * (1 + (v - 1) * mix) : current + v * mix
            : current + (v - current) * mix;
        } else applyWorld(w, property, v, mix, c.additive);
      }
    }
    if (!applied) continue;
    if (!c.localTarget) {
      W[o + W_A] = w[W_A];
      W[o + W_B] = w[W_B];
      W[o + W_C] = w[W_C];
      W[o + W_D] = w[W_D];
      W[o + W_X] = w[W_X];
      W[o + W_Y] = w[W_Y];
    }
    changed[n] = bi;
    inWorld[n] = bi;
    n++;
  }
  return n;
}

/** The source's current local or world value (`sourceValue` in src/core/constraints.ts). */
function sourceValue(c: RuntimeTransform, property: number, locals: Float64Array, W: Float64Array): number {
  if (c.localSource) return locals[c.source * LOCALS + PROPERTY_LOCAL[property]] + c.offsets[property];
  const s = c.source * WORLDS;
  const o = c.offsets;
  const a = W[s + W_A];
  const b = W[s + W_B];
  const cc = W[s + W_C];
  const d = W[s + W_D];
  switch (property) {
    case P_ROTATE: {
      const det = a * d - b * cc;
      let r = Math.atan2(cc, a) * DEG + (det > 0 ? o[P_ROTATE] : -o[P_ROTATE]);
      if (r < 0) r += 360;
      return r;
    }
    case P_X:
      return a * o[P_X] + b * o[P_Y] + W[s + W_X];
    case P_Y:
      return cc * o[P_X] + d * o[P_Y] + W[s + W_Y];
    case P_SCALE_X:
      return Math.sqrt(a * a + cc * cc) + o[P_SCALE_X];
    case P_SCALE_Y:
      return Math.sqrt(b * b + d * d) + o[P_SCALE_Y];
    default:
      return (Math.atan2(d, b) - Math.atan2(cc, a)) * DEG - 90 + o[5];
  }
}

/** A world-space absolute/additive property, in `applyWorld` order from src/core/constraints.ts. */
function applyWorld(w: Float64Array, property: number, v: number, mix: number, additive: boolean): void {
  switch (property) {
    case P_ROTATE: {
      let r = additive ? v * RAD : v * RAD - Math.atan2(w[W_C], w[W_A]);
      if (r > RUNTIME_PI) r -= TWO_PI;
      else if (r < -RUNTIME_PI) r += TWO_PI;
      r *= mix;
      const cos = Math.cos(r);
      const sin = Math.sin(r);
      const a = w[W_A];
      const b = w[W_B];
      w[W_A] = cos * a - sin * w[W_C];
      w[W_B] = cos * b - sin * w[W_D];
      w[W_C] = sin * a + cos * w[W_C];
      w[W_D] = sin * b + cos * w[W_D];
      return;
    }
    case P_X:
      w[W_X] = additive ? w[W_X] + v * mix : w[W_X] + (v - w[W_X]) * mix;
      return;
    case P_Y:
      w[W_Y] = additive ? w[W_Y] + v * mix : w[W_Y] + (v - w[W_Y]) * mix;
      return;
    case P_SCALE_X:
    case P_SCALE_Y: {
      const p = property === P_SCALE_X ? W_A : W_B;
      const q = property === P_SCALE_X ? W_C : W_D;
      const s = Math.sqrt(w[p] * w[p] + w[q] * w[q]);
      if (s === 0) return;
      const k = additive ? 1 + (v - 1) * mix : 1 + ((v - s) * mix) / s;
      w[p] *= k;
      w[q] *= k;
      return;
    }
    default: {
      const yAngle = Math.atan2(w[W_D], w[W_B]);
      const xAngle = Math.atan2(w[W_C], w[W_A]);
      // Keep the right-angle subtraction: simplifying it to v * RAD changes bits.
      let r = (v + 90) * RAD - (additive ? 90 * RAD : yAngle - xAngle);
      if (!additive) r = r > RUNTIME_PI ? r - TWO_PI : r < -RUNTIME_PI ? r + TWO_PI : r;
      const angle = yAngle + r * mix;
      const s = Math.sqrt(w[W_B] * w[W_B] + w[W_D] * w[W_D]);
      w[W_B] = Math.cos(angle) * s;
      w[W_D] = Math.sin(angle) * s;
    }
  }
}
