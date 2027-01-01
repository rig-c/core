import { channelValue, keyAt, deformFraction, CURVE_STEPPED } from '../curves.ts';
import { DRAW_MESH, type RuntimeAnimation, type RuntimeModel, type RuntimeSlider } from '../model.ts';

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Advance the instance's once-per-pose reset, optionally recording a write. */
type PrepareDeform = (write: boolean) => void;

/** Every slot's colour and what it shows (`posedSlots`): the setup's, then each of its timelines at `t` in order. */
export function slotValues(
  model: RuntimeModel, light: Float64Array, dark: Float64Array, shown: Int32Array, drawOrder: Int32Array, cursors: Int32Array,
  anim: RuntimeAnimation | null, t: number, needsAttachmentCheck: boolean, previous: Int32Array | null,
): boolean {
  const slots = model.slots;
  // A timeline can restore the previous attachment after setup, so compare its final result.
  if (previous !== null) previous.set(shown);
  let checkSetup = needsAttachmentCheck && previous === null;
  let attachmentsChanged = false;
  for (let s = 0; s < slots.length; s++) {
    const slot = slots[s];
    const setupAttachment = slot.setupAttachment;
    if (checkSetup && shown[s] !== setupAttachment) {
      attachmentsChanged = true;
      checkSetup = false;
    }
    shown[s] = setupAttachment;
    drawOrder[s] = s;
    const o = s * 4;
    light[o] = slot.light[0];
    light[o + 1] = slot.light[1];
    light[o + 2] = slot.light[2];
    light[o + 3] = slot.light[3];
    const setupDark = slot.dark;
    if (setupDark !== null) {
      const d = s * 3;
      dark[d] = setupDark[0];
      dark[d + 1] = setupDark[1];
      dark[d + 2] = setupDark[2];
    }
  }
  if (anim === null) return attachmentsChanged;
  if (!model.omitDrawOrder && anim.drawOrder !== null) {
    const di = keyAt(anim.drawOrder.curve, cursors, anim.drawOrder.cursor, t);
    if (di >= 0) {
      const ns = slots.length, orders = anim.drawOrder.orders, base = di * ns;
      for (let s = 0; s < ns; s++) drawOrder[s] = orders[base + s];
    }
  }
  const timelines = anim.slots;
  for (let k = 0; k < timelines.length; k++) {
    const tl = timelines[k];
    const i = keyAt(tl.curve, cursors, tl.cursor, t);
    const attachments = tl.attachments;
    if (attachments !== null) {
      shown[tl.slot] = i < 0 ? slots[tl.slot].setupAttachment : attachments[i];
      continue;
    }
    const channels = tl.channels as Int32Array;
    const slot = slots[tl.slot];
    const setup = slot.light;
    const setupDark = slot.dark;
    const o = tl.slot * 4;
    const d = tl.slot * 3;
    for (let c = 0; c < channels.length; c++) {
      const at = channels[c];
      if (at < 4) {
        light[o + at] = i < 0 ? setup[at] : clamp01(channelValue(tl.curve, i, c, t));
      } else if (setupDark !== null && !model.omitDarkColour) {
        dark[d + (at - 4)] = i < 0 ? setupDark[at - 4] : clamp01(channelValue(tl.curve, i, c, t));
      }
    }
  }
  if (previous !== null) {
    for (let s = 0; s < slots.length; s++) if (previous[s] !== shown[s]) return true;
  }
  return attachmentsChanged;
}

export function deformValues(
  model: RuntimeModel, shown: Int32Array, deform: Float64Array, deformed: Uint8Array, cursors: Int32Array,
  anim: RuntimeAnimation | null, t: number, prepareDeform: PrepareDeform,
): void {
  if (anim === null || model.omitDeform) return;
  for (let k = 0; k < anim.deforms.length; k++) {
    const tl = anim.deforms[k];
    const i = keyAt(tl.curve, cursors, tl.cursor, t);
    if (i < 0) continue;
    const held = i + 1 === tl.curve.keys || tl.curve.kinds[i] === CURVE_STEPPED;
    const p = held ? 0 : deformFraction(tl.curve, i, t);
    const start = i * tl.count;
    for (let s = 0; s < shown.length; s++) {
      const index = shown[s];
      if (index < 0 || !model.slots[s].live) continue;
      const at = model.attachments[index];
      if (at.timeline !== tl.identity || at.deformCount === 0) continue;
      prepareDeform(true);
      deformed[index] = 1;
      for (let q = 0; q < tl.count; q++) {
        const v = tl.held[start + q];
        deform[at.deformOffset + q] = held ? v : v + (tl.held[start + tl.count + q] - v) * p;
      }
    }
  }
}

export function sliderSlots(
  c: RuntimeSlider, model: RuntimeModel, t: number, alpha: number, shown: Int32Array, drawOrder: Int32Array,
  light: Float64Array, dark: Float64Array, deformed: Uint8Array, cursors: Int32Array, prepareDeform: PrepareDeform,
): void {
  const a = c.animation;
  if (!model.omitDrawOrder && a.drawOrder !== null) {
    const di = keyAt(a.drawOrder.curve, cursors, a.drawOrder.cursor, t);
    if (di >= 0) {
      const ns = drawOrder.length, orders = a.drawOrder.orders, base = di * ns;
      for (let s = 0; s < ns; s++) drawOrder[s] = orders[base + s];
    }
  }
  for (let q = 0; q < a.slots.length; q++) {
    const tl = a.slots[q], i = keyAt(tl.curve, cursors, tl.cursor, t);
    if (i < 0) continue;
    if (tl.attachments !== null) {
      const next = tl.attachments[i];
      if (next !== shown[tl.slot]) {
        prepareDeform(false);
        if (next >= 0) deformed[next] = 0;
      }
      shown[tl.slot] = next;
    } else {
      const channels = tl.channels!;
      const slot = model.slots[tl.slot];
      const o = tl.slot * 4, d = tl.slot * 3;
      for (let f = 0; f < channels.length; f++) {
        const at = channels[f], v = channelValue(tl.curve, i, f, t);
        if (at < 4) {
          const n = o + at;
          light[n] = clamp01(alpha === 1 ? v : light[n] + (v - light[n]) * alpha);
        } else if (slot.dark !== null && !model.omitDarkColour) {
          const n = d + (at - 4);
          dark[n] = clamp01(alpha === 1 ? v : dark[n] + (v - dark[n]) * alpha);
        }
      }
    }
  }
}

export function sliderDeforms(
  c: RuntimeSlider, model: RuntimeModel, t: number, alpha: number, shown: Int32Array, deform: Float64Array,
  deformed: Uint8Array, cursors: Int32Array, prepareDeform: PrepareDeform,
): void {
  if (model.omitDeform) return;
  const a = c.animation;
  for (let q = 0; q < a.deforms.length; q++) {
    const tl = a.deforms[q], i = keyAt(tl.curve, cursors, tl.cursor, t);
    if (i < 0) continue;
    const held = i + 1 === tl.curve.keys || tl.curve.kinds[i] === CURVE_STEPPED;
    const p = held ? 0 : deformFraction(tl.curve, i, t), start = i * tl.count;
    for (let slot = 0; slot < shown.length; slot++) {
      const index = shown[slot];
      if (index < 0 || !model.slots[slot].live) continue;
      const at = model.attachments[index];
      if (at.timeline !== tl.identity || at.deformCount === 0) continue;
      prepareDeform(true);
      const current = deformed[index] !== 0;
      for (let f = 0; f < tl.count; f++) {
        const v = tl.held[start + f], target = held ? v : v + (tl.held[start + tl.count + f] - v) * p;
        const setup = at.draw === DRAW_MESH ? at.local[f] : 0, n = at.deformOffset + f;
        const from = current ? deform[n] : setup;
        deform[n] = alpha === 1 && (!c.setup.additive || !current) ? target : c.setup.additive ? from + (target - setup) * alpha : from + (target - from) * alpha;
      }
      deformed[index] = 1;
    }
  }
}
