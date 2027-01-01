import { channelValue, keyAt } from '../curves.ts';
import type { RuntimeAnimation, RuntimeConstraint } from '../model.ts';

/** Each constraint's values at `t` (`posedRecords`): its own before its timeline's first key, else the keyed values through the setup blend and the key's flags. */
export function constraintValues(
  cs: readonly RuntimeConstraint[], cursors: Int32Array, anim: RuntimeAnimation | null, t: number,
  ikMix: Float64Array, ikSoftness: Float64Array, ikFlags: Uint8Array, mixes: Float64Array,
  sliderTime: Float64Array, sliderMix: Float64Array, pathValues: Float64Array,
): void {
  for (let k = 0; k < cs.length; k++) {
    const c = cs[k];
    const tl = anim === null ? null : anim.constraints[k];
    const i = tl === null ? -1 : keyAt(tl.curve, cursors, tl.cursor, t);
    if (c.kind === 'ik') {
      if (tl === null || i < 0) {
        ikMix[k] = c.mix;
        ikSoftness[k] = c.softness;
        ikFlags[k] = c.flags;
      } else {
        ikMix[k] = c.mix + (channelValue(tl.curve, i, 0, t) - c.mix) * 1;
        ikSoftness[k] = c.softness + (channelValue(tl.curve, i, 1, t) - c.softness) * 1;
        ikFlags[k] = (tl.flags as Uint8Array)[i];
      }
    } else if (c.kind === 'transform') {
      const o = k * 6;
      for (let p = 0; p < 6; p++) mixes[o + p] = tl === null || i < 0 ? c.mixes[p] : c.mixes[p] + (channelValue(tl.curve, i, p, t) - c.mixes[p]) * 1;
    } else if (c.kind === 'slider') {
      const keyed = anim === null ? null : anim.sliders[k];
      let time = c.setup.time, mix = c.setup.mix;
      if (keyed !== null) {
        if (keyed.time !== null) {
          const q = keyAt(keyed.time, cursors, keyed.timeCursor, t);
          if (q >= 0) time += (channelValue(keyed.time, q, 0, t) - time) * 1;
        }
        if (keyed.mix !== null) {
          const q = keyAt(keyed.mix, cursors, keyed.mixCursor, t);
          if (q >= 0) mix += (channelValue(keyed.mix, q, 0, t) - mix) * 1;
        }
      }
      sliderTime[k] = time;
      sliderMix[k] = mix;
    } else if (c.kind === 'path') {
      const keyed = anim === null ? null : anim.paths[k];
      let position = c.position;
      let spacing = c.spacing;
      let mixRotate = c.mixRotate;
      let mixX = c.mixX;
      let mixY = c.mixY;
      if (keyed !== null) {
        if (keyed.position !== null) {
          const q = keyAt(keyed.position, cursors, keyed.positionCursor, t);
          if (q >= 0) position = c.position + (channelValue(keyed.position, q, 0, t) - c.position) * 1;
        }
        if (keyed.spacing !== null) {
          const q = keyAt(keyed.spacing, cursors, keyed.spacingCursor, t);
          if (q >= 0) spacing = c.spacing + (channelValue(keyed.spacing, q, 0, t) - c.spacing) * 1;
        }
        if (keyed.mix !== null) {
          const q = keyAt(keyed.mix, cursors, keyed.mixCursor, t);
          if (q >= 0) {
            mixRotate = c.mixRotate + (channelValue(keyed.mix, q, 0, t) - c.mixRotate) * 1;
            mixX = c.mixX + (channelValue(keyed.mix, q, 1, t) - c.mixX) * 1;
            mixY = c.mixY + (channelValue(keyed.mix, q, 2, t) - c.mixY) * 1;
          }
        }
      }
      const o = k * 5;
      pathValues[o] = position;
      pathValues[o + 1] = spacing;
      pathValues[o + 2] = mixRotate;
      pathValues[o + 3] = mixX;
      pathValues[o + 4] = mixY;
    }
  }
}
