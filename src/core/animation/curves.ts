import type { CoreKey } from './timelines.ts';
import type { CorePlant } from '../index.ts';

// ---------------------------------------------------------------------------
// evaluation
// ---------------------------------------------------------------------------

/**
 * The one-sixth of the third forward difference, as the header measured it:
 * the eight-digit decimal, which alone of the spellings tried reproduced
 * 82,731 samples of 60 random Bézier segments and 18,430 of 300 corpus
 * segments at the oracle's rounding.
 */
export const BEZIER_SIXTH = 0.16666667;
/** Pieces of the runtime's polyline per Bézier segment — the header's ten slope runs. */
export const BEZIER_PIECES = 10;

/**
 * The nine interior points of one channel's Bézier segment, `[t1, v1, …, t9,
 * v9]`, each float32: the cubic from `(t0, v0)` through the handles to `(t3,
 * v3)` — every one of the eight the number the document states, not its
 * float32 (the header's second measurement) — at its parameter `u = 0.1 …
 * 0.9`, by forward differences at the step
 * h = 1/10. With `p` the four control numbers of one coordinate, the second
 * difference is `3h²(p0 − 2p1 + p2)` and the third `6h³(3(p1 − p2) − p0 + p3)`;
 * the first starts at `3h(p1 − p0)` plus the second plus the third times
 * `BEZIER_SIXTH`; each step adds the first to the point, the second to the
 * first and the third to the second (the header's measurement fixes the
 * order of those additions and the constant).
 */
export function bezierPolyline(t0: number, v0: number, cx1: number, cy1: number, cx2: number, cy2: number, t3: number, v3: number): number[] {
  const walk = (p0: number, p1: number, p2: number, p3: number): number[] => {
    const second = (p0 - 2 * p1 + p2) * 0.03;
    const third = ((p1 - p2) * 3 - p0 + p3) * 0.006;
    let first = (p1 - p0) * 0.3 + second + third * BEZIER_SIXTH;
    let d2 = second * 2 + third;
    let at = p0;
    const out: number[] = [];
    for (let i = 1; i < BEZIER_PIECES; i++) {
      at += first;
      first += d2;
      d2 += third;
      out.push(Math.fround(at));
    }
    return out;
  };
  const ts = walk(t0, cx1, cx2, t3);
  const vs = walk(v0, cy1, cy2, v3);
  const out: number[] = [];
  for (let i = 0; i < ts.length; i++) out.push(ts[i], vs[i]);
  return out;
}

/** What evaluates one channel of a segment: `channelAt` unless a plant passes another. */
export type ChannelEvaluator = (keys: readonly CoreKey[], index: number, channel: number, t: number) => number;

/** What finds the key a time falls on: `keyIndexAt` unless a plant passes another. */
export type KeySearch = (keys: readonly CoreKey[], t: number) => number;

/** The last key at or before `t`, or −1 before the first — the header's key search. */
export function keyIndexAt(keys: ReadonlyArray<{ time: number }>, t: number): number {
  let found = -1;
  for (let i = 0; i < keys.length; i++) {
    if (keys[i].time <= t) found = i;
    else break;
  }
  return found;
}

/**
 * Each Bézier segment's polylines, one per channel, kept with the key that
 * starts the segment and the key that ends it (issue #1134): a polyline is a
 * function of those two keys' stated numbers and handles only, and a walk
 * evaluated the same segment's on every step. A key read is never written; a
 * plant that changes a key passes a copy, which keeps polylines of its own.
 */
const segmentPolylines = new WeakMap<CoreKey, { end: CoreKey; channels: Array<number[] | undefined> }>();

/** Channel `channel` of the segment starting at key `index` (not the last), at `t` — the header's three curves. */
export function channelAt(keys: readonly CoreKey[], index: number, channel: number, t: number): number {
  const a = keys[index];
  const b = keys[index + 1];
  if (b === undefined || a.curve === 'stepped') return a.values[channel];
  if (a.curve === 'linear') return a.values[channel] + ((t - a.time) / (b.time - a.time)) * (b.values[channel] - a.values[channel]);
  let kept = segmentPolylines.get(a);
  if (kept === undefined || kept.end !== b) {
    kept = { end: b, channels: [] };
    segmentPolylines.set(a, kept);
  }
  let points = kept.channels[channel];
  if (points === undefined) {
    const c = a.curve.slice(channel * 4, channel * 4 + 4);
    const inner = bezierPolyline(a.stated.time, a.stated.values[channel], c[0], c[1], c[2], c[3], b.stated.time, b.stated.values[channel]);
    points = [a.time, a.values[channel], ...inner, b.time, b.values[channel]];
    kept.channels[channel] = points;
  }
  let i = 2;
  while (i < points.length - 2 && points[i] < t) i += 2;
  const [x0, y0, x1, y1] = [points[i - 2], points[i - 1], points[i], points[i + 1]];
  return y0 + ((t - x0) / (x1 - x0)) * (y1 - y0);
}

/** Every plant this construct takes, beside the setup constructs' own (`CorePlant`). */
export interface TimelinePlant extends CorePlant {
  channel?: ChannelEvaluator;
  search?: KeySearch;
}

/** A timeline's channels at `t`, or `null` before its first key (the channels are then at setup). */
export function valuesAt(keys: readonly CoreKey[], t: number, plant: TimelinePlant): number[] | null {
  const index = (plant.search ?? keyIndexAt)(keys, t);
  if (index < 0) return null;
  const channel = plant.channel ?? channelAt;
  return keys[index].values.map((_v, c) => channel(keys, index, c, t));
}

/** The key a stepped-by-nature timeline (attachment, inherit) shows at `t`, or `null` before its first key. */
export function keyAt(keys: readonly CoreKey[], t: number, plant: TimelinePlant): CoreKey | null {
  const index = (plant.search ?? keyIndexAt)(keys, t);
  return index < 0 ? null : keys[index];
}
