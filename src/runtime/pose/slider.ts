import { RUNTIME_DEG as DEG } from '../../core/world.ts';
import { channelValue, keyAt } from '../curves.ts';
import {
  L_ROTATION, L_SCALE_X, L_SCALE_Y, L_SHEAR_Y, L_X, L_Y, LOCALS, W_X, W_Y, WORLDS,
  type RuntimeSlider,
} from '../model.ts';

/** Read the dial where previous constraints left it; this value is never track time. */
export function sliderSampleTime(c: RuntimeSlider, time: number, W: Float64Array, locals: Float64Array): number {
  const r = c.setup, a = c.animation;
  if (c.bone >= 0) {
    const b = c.bone, w = b * WORLDS, l = b * LOCALS;
    let value: number;
    if (r.local) {
      const field = c.property === 0 ? L_ROTATION : c.property === 1 ? L_X : c.property === 2 ? L_Y : c.property === 3 ? L_SCALE_X : c.property === 4 ? L_SCALE_Y : L_SHEAR_Y;
      value = locals[l + field] + 0;
    } else {
      const x = W[w], y = W[w + 2], bx = W[w + 1], by = W[w + 3];
      switch (c.property) {
        case 0: value = Math.atan2(y, x) * DEG + (x * by - bx * y > 0 ? 0 : -0); if (value < 0) value += 360; break;
        case 1: value = x * 0 + bx * 0 + W[w + W_X]; break;
        case 2: value = y * 0 + by * 0 + W[w + W_Y]; break;
        case 3: value = Math.sqrt(x * x + y * y) + 0; break;
        case 4: value = Math.sqrt(bx * bx + by * by) + 0; break;
        default: value = (Math.atan2(by, bx) - Math.atan2(y, x)) * DEG - 90 + 0;
      }
    }
    time = r.to + (value - r.from) * r.scale;
    time = r.loop ? a.duration === 0 ? 0 : a.duration + time % a.duration : Math.max(0, time);
  }
  return r.loop && a.duration !== 0 ? time % a.duration : time;
}

export function sliderBones(
  c: RuntimeSlider, at: number, alpha: number, L: Float64Array, S: Float64Array, cursors: Int32Array,
): void {
  const r = c.setup, a = c.animation;
  for (let q = 0; q < a.sliderBones.length; q++) {
    const tl = a.sliderBones[q], i = keyAt(tl.curve, cursors, tl.cursor, at);
    if (i < 0) continue;
    const o = tl.bone * LOCALS;
    for (let f = 0; f < tl.fields.length; f++) {
      const n = o + tl.fields[f], v = channelValue(tl.curve, i, f, at), current = L[n], setup = S[n];
      if (tl.multiply[f]) {
        if (r.additive) L[n] = current + (v * setup - setup) * alpha;
        else {
          const target = setup * v, from = Math.abs(current) * Math.sign(target);
          L[n] = alpha === 1 ? target : from + (target - from) * alpha;
        }
      } else L[n] = r.additive ? current + v * alpha : current + (setup + v - current) * alpha;
    }
  }
}
