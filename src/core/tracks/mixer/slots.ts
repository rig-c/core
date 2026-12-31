import { keyIndexAt, valuesAt } from '../../animation/curves.ts';
import { SLOT_COLOUR_TIMELINES } from '../../animation/timelines.ts';
import { type CompiledDocument, WHITE } from '../../index.ts';
import type { TracksPlant } from '../contract.ts';
import { ATTACH_RETAIN, ATTACH_SETUP, NO_DARK, type Pose } from '../pose.ts';
import { CURRENT, FIRST, type MixTimeline, SETUP } from '../timelines.ts';

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** `applyAttachmentTimeline`: shown for good when retained, else for the deform timelines only and set back at the end of the apply. */
export function applyAttachment(doc: CompiledDocument, plant: TracksPlant, pose: Pose, tl: Extract<MixTimeline, { type: 'attachment' }>, time: number, from: number, retain: boolean): void {
  if (!pose.slotLive(tl.slot)) return;
  const s = pose.slots[tl.slot];
  if (!retain && s.attachmentState === ATTACH_RETAIN) return;
  const index = (plant.search ?? keyIndexAt)(tl.keys, time);
  let setup = index < 0;
  let name: string | null = null;
  if (!setup) {
    name = tl.keys[index].name ?? null;
    setup = !retain && name === null;
  }
  if (setup) {
    if (from === CURRENT) return;
    name = doc.slots[tl.slot].setup;
  }
  pose.setAttachment(tl.slot, name);
  if (retain) s.attachmentState = ATTACH_RETAIN;
  else if (!setup) s.attachmentState = ATTACH_SETUP;
}

/** `AttachmentTimeline.apply` — the plain timeline, writing no attachment state: only `additiveAttachmentsDirect` reaches it, the reading `CO52` rejects. */
export function applyAttachmentDirect(doc: CompiledDocument, plant: TracksPlant, pose: Pose, tl: Extract<MixTimeline, { type: 'attachment' }>, time: number, from: number, out: boolean): void {
  if (!pose.slotLive(tl.slot)) return;
  const index = (plant.search ?? keyIndexAt)(tl.keys, time);
  if (out || index < 0) {
    if (from !== CURRENT) pose.setAttachment(tl.slot, doc.slots[tl.slot].setup);
  } else pose.setAttachment(tl.slot, tl.keys[index].name ?? null);
}

export function applyColour(doc: CompiledDocument, plant: TracksPlant, pose: Pose, tl: Extract<MixTimeline, { type: 'colour' }>, time: number, alpha: number, from: number): void {
  if (!pose.slotLive(tl.slot)) return;
  const slot = doc.slots[tl.slot];
  const s = pose.slots[tl.slot];
  const l = s.light;
  const d = s.dark;
  // The setup colours, read only: the view's (`viewColours`), or a planted reader's light colour.
  const sl = slot.color === undefined ? WHITE : (plant.colour ?? pose.stated)(slot.color);
  const sd = slot.dark === undefined ? NO_DARK : pose.stated(slot.dark);
  const clampLight = (): void => {
    for (let k = 0; k < 4; k++) l[k] = clamp01(l[k]);
  };
  const v = valuesAt(tl.keys, time, plant);
  const channels = SLOT_COLOUR_TIMELINES[tl.kind].channels.length;
  switch (tl.kind) {
    case 'rgba': {
      if (v === null) {
        if (from === SETUP) for (let k = 0; k < 4; k++) l[k] = sl[k];
        else if (from === FIRST) {
          for (let k = 0; k < 4; k++) l[k] += (sl[k] - l[k]) * alpha;
          clampLight();
        }
        return;
      }
      if (alpha === 1) for (let k = 0; k < 4; k++) l[k] = v[k];
      else if (from === SETUP) for (let k = 0; k < 4; k++) l[k] = sl[k] + (v[k] - sl[k]) * alpha;
      else for (let k = 0; k < 4; k++) l[k] += (v[k] - l[k]) * alpha;
      clampLight();
      return;
    }
    case 'rgb': {
      if (v === null) {
        if (from === SETUP) for (let k = 0; k < 3; k++) l[k] = sl[k];
        else if (from === FIRST) for (let k = 0; k < 3; k++) l[k] += (sl[k] - l[k]) * alpha;
        return;
      }
      const rgb = [v[0], v[1], v[2]];
      if (alpha !== 1) for (let k = 0; k < 3; k++) rgb[k] = from === SETUP ? sl[k] + (rgb[k] - sl[k]) * alpha : l[k] + (rgb[k] - l[k]) * alpha;
      for (let k = 0; k < 3; k++) l[k] = clamp01(rgb[k]);
      return;
    }
    case 'alpha': {
      if (v === null) {
        if (from === SETUP) l[3] = sl[3];
        else if (from === FIRST) l[3] += (sl[3] - l[3]) * alpha;
        return;
      }
      let a = v[0];
      if (alpha !== 1) a = from === SETUP ? sl[3] + (a - sl[3]) * alpha : l[3] + (a - l[3]) * alpha;
      l[3] = clamp01(a);
      return;
    }
    case 'rgba2':
    case 'rgb2': {
      if (d === null) return;
      const withAlpha = tl.kind === 'rgba2';
      const lightN = withAlpha ? 4 : 3;
      if (v === null) {
        if (from === SETUP) {
          for (let k = 0; k < lightN; k++) l[k] = sl[k];
          for (let k = 0; k < 3; k++) d[k] = sd[k];
        } else if (from === FIRST) {
          for (let k = 0; k < lightN; k++) l[k] += (sl[k] - l[k]) * alpha;
          if (withAlpha) clampLight();
          for (let k = 0; k < 3; k++) d[k] += (sd[k] - d[k]) * alpha;
        }
        return;
      }
      const light = v.slice(0, lightN);
      const dark = v.slice(lightN, channels);
      if (withAlpha) {
        if (alpha === 1) for (let k = 0; k < 4; k++) l[k] = light[k];
        else if (from === SETUP) {
          for (let k = 0; k < 4; k++) l[k] = sl[k] + (light[k] - sl[k]) * alpha;
          for (let k = 0; k < 3; k++) dark[k] = sd[k] + (dark[k] - sd[k]) * alpha;
        } else {
          for (let k = 0; k < 4; k++) l[k] += (light[k] - l[k]) * alpha;
          for (let k = 0; k < 3; k++) dark[k] = d[k] + (dark[k] - d[k]) * alpha;
        }
        clampLight();
      } else {
        if (alpha !== 1) {
          for (let k = 0; k < 3; k++) {
            light[k] = from === SETUP ? sl[k] + (light[k] - sl[k]) * alpha : l[k] + (light[k] - l[k]) * alpha;
            dark[k] = from === SETUP ? sd[k] + (dark[k] - sd[k]) * alpha : d[k] + (dark[k] - d[k]) * alpha;
          }
        }
        for (let k = 0; k < 3; k++) l[k] = clamp01(light[k]);
      }
      for (let k = 0; k < 3; k++) d[k] = clamp01(dark[k]);
      return;
    }
  }
}
