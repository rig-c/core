import type { RuntimeModel } from '../model.ts';
import { sliderDeforms, sliderSlots } from './slots.ts';

interface SlotFrame {
  readonly shown: Int32Array;
  readonly drawOrder: Int32Array;
  readonly light: Float64Array;
  readonly dark: Float64Array;
}

/** Apply slider slot and deform timelines in constraint order after the bone pass. */
export function poseSliderAttachments(
  model: RuntimeModel, frame: SlotFrame, mix: Float64Array, sampledTime: Float64Array,
  deform: Float64Array, deformed: Uint8Array, cursors: Int32Array, prepareDeform: (write: boolean) => void,
): void {
  const cs = model.constraints;
  for (let k = 0; k < cs.length; k++) {
    const c = cs[k], alpha = mix[k];
    if (c.kind !== 'slider' || !c.applied || alpha === 0) continue;
    const t = sampledTime[k];
    sliderSlots(c, model, t, alpha, frame.shown, frame.drawOrder, frame.light, frame.dark, deformed, cursors, prepareDeform);
    sliderDeforms(c, model, t, alpha, frame.shown, deform, deformed, cursors, prepareDeform);
  }
}
