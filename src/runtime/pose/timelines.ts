import { channelValue, keyAt } from '../curves.ts';
import { LOCALS, type RuntimeAnimation, type RuntimeEvent } from '../model.ts';

/** The oracle interval (last,t], tail then head on a wrap; never copies a payload. */
export function collectEvents(fired: RuntimeEvent[], anim: RuntimeAnimation, last: number, t: number, skipWrappedZero: boolean): void {
  const wrapped = t < last;
  const keys = anim.eventKeys;
  let count = 0;
  if (wrapped) for (let i = 0; i < keys.length; i++) if (keys[i].time > last) fired[count++] = keys[i];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key.time <= t && (wrapped ? !skipWrappedZero || key.time > 0 : key.time > last)) fired[count++] = key;
  }
  fired.length = count;
}

/** The setup locals with the bone timelines' values at `t` (`posedBones`): added, or multiplied for a scale; a channel before its timeline's first key at setup plus 0, or times 1. */
export function poseBoneTimelines(L: Float64Array, S: Float64Array, cursors: Int32Array, anim: RuntimeAnimation, t: number): void {
  L.set(S);
  const timelines = anim.bones;
  for (let k = 0; k < timelines.length; k++) {
    const tl = timelines[k];
    const i = keyAt(tl.curve, cursors, tl.cursor, t);
    const o = tl.bone * LOCALS;
    const fields = tl.fields;
    for (let c = 0; c < fields.length; c++) {
      const at = o + fields[c];
      if (tl.multiply[c] === 1) L[at] = S[at] * (i < 0 ? 1 : channelValue(tl.curve, i, c, t));
      else L[at] = S[at] + (i < 0 ? 0 : channelValue(tl.curve, i, c, t));
    }
  }
}
