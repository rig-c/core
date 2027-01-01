import { channelAt, keyIndexAt } from '../animation/curves.ts';
import type { CoreKey } from '../animation/timelines.ts';
import type { CoreSliderRecord, CoreSliderTimeline } from './types.ts';

/** What evaluates one channel of a key and finds the key — construct 4's unless a plant passes others. */
export interface SliderTimelinePlant {
  channel?: (keys: readonly CoreKey[], index: number, channel: number, t: number) => number;
  search?: (keys: readonly CoreKey[], t: number) => number;
}

/** A slider record with its timelines' `time` and `mix` at `t` in place of its own (the header's *Its timelines*). */
export function posedSlider(r: CoreSliderRecord, timelines: readonly CoreSliderTimeline[], t: number, plant: SliderTimelinePlant = {}): CoreSliderRecord {
  const tl = timelines.find((x) => x.name === r.name);
  if (tl === undefined) return r;
  const search = plant.search ?? keyIndexAt;
  const channel = plant.channel ?? channelAt;
  // Through the setup blend at alpha 1, `own + (value − own)·1` (issue #991), as the ik, transform and path timelines are: the value as keyed read 351 of 500 of the issue's scratch population bit-exact under --raw, the blend 500 (CZ03).
  const at = (keys: CoreKey[] | null, own: number): number => {
    if (keys === null) return own;
    const i = search(keys, t);
    return i < 0 ? own : own + (channel(keys, i, 0, t) - own) * 1;
  };
  return { ...r, time: at(tl.time, r.time), mix: at(tl.mix, r.mix) };
}

/** The channels of a timeline at `t`, or `null` before its first key — when a slider writes nothing. */
export function valuesAt(keys: readonly CoreKey[], t: number): number[] | null {
  const i = keyIndexAt(keys, t);
  if (i < 0) return null;
  return keys[i].values.map((_v, c) => channelAt(keys, i, c, t));
}
