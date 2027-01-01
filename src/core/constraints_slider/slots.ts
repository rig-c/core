import { keyIndexAt } from '../animation/curves.ts';
import { valuesAt } from './timelines.ts';
import type { SliderApplication } from './types.ts';

/** A slot's pose as the sliders move it: what it shows, its light colour and its dark colour (`null` when it states none). */
export interface SlotPoseState {
  placeholder: string | null;
  light: number[];
  dark: number[] | null;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Each colour timeline's channels, as indices into `light` (0–3) and `dark` (4–6). */
const COLOUR_CHANNELS: Record<string, readonly number[]> = { rgba: [0, 1, 2, 3], rgb: [0, 1, 2], alpha: [3], rgba2: [0, 1, 2, 3, 4, 5, 6], rgb2: [0, 1, 2, 4, 5, 6] };

/** Every slider application's slot timelines on one slot, in order (the header's slot rules). */
export function applySliderSlots(slot: string, pose: SlotPoseState, applications: readonly SliderApplication[]): void {
  for (const app of applications) {
    for (const target of app.timelines.slots) {
      if (target.name !== slot) continue;
      for (const tl of target.timelines) {
        if (tl.kind === 'attachment') {
          const i = keyIndexAt(tl.keys, app.at);
          if (i >= 0) pose.placeholder = tl.keys[i].name ?? null;
          continue;
        }
        const v = valuesAt(tl.keys, app.at);
        if (v === null) continue;
        COLOUR_CHANNELS[tl.kind].forEach((at, i) => {
          // #969: at mix 1 the key's value itself, not `current + (v − current)·1`, which is last-bit off it (measured, below).
          if (at < 4) pose.light[at] = app.alpha === 1 ? clamp01(v[i]) : clamp01(pose.light[at] + (v[i] - pose.light[at]) * app.alpha);
          else if (pose.dark !== null) pose.dark[at - 4] = app.alpha === 1 ? clamp01(v[i]) : clamp01(pose.dark[at - 4] + (v[i] - pose.dark[at - 4]) * app.alpha);
        });
      }
    }
  }
}
