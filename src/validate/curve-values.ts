import { BEZIER_POINTS, curveStorage } from '../deformmeasure.ts';

/**
 * Every value one channel of a curve timeline can pose while it plays: each
 * key's own value, and every sample of each Bezier segment the parser built
 * between two keys (issue #752).
 *
 * ⚠️ The samples are the half a reading of the keys alone misses. The runtime
 * interpolates a Bezier segment between the points `setBezier` stored
 * (`Animation.js:257-298`), not between the two keys, so two keys of 0 joined
 * by a curve whose handles lie above 0 pose values above 0 in between.
 * [measured] on generated fixtures, a `mix` pair of 0 → 0 with its handles at
 * 0.8 poses a path constraint's bone up to 32.69 away from the flat pair, a
 * slider's by 0.54 and a physics constraint's by 3.81. Between two stored
 * points the runtime is linear, so nothing it poses lies outside this list's
 * range — which is what makes "is any of these above 0" the whole question.
 *
 * Channel `c` of frame `f` is `frames[f * entries + 1 + c]`. `curves[f]` is 0
 * for linear, 1 for stepped and `2 + i` for a Bezier whose points start at `i`
 * (`Animation.js:259-261`); `readCurve` stores one segment per channel in
 * order, so channel `c`'s points start `2 * BEZIER_POINTS * c` further on, as
 * `(time, value)` pairs. The storage is read through `curveStorage`, the one
 * reach into that protected array, which `deformmeasure.ts` owns.
 */
export function curveChannelValues(timeline: Parameters<typeof curveStorage>[0], channel: number): number[] {
  const entries = timeline.getFrameEntries();
  const curves = curveStorage(timeline);
  const values: number[] = [];
  for (let i = 0, frame = 0; i < timeline.frames.length; i += entries, frame++) {
    values.push(timeline.frames[i + 1 + channel]);
    const code = curves[frame];
    if (!(code >= 2)) continue;
    const start = code - 2 + 2 * BEZIER_POINTS * channel;
    for (let point = 0; point < BEZIER_POINTS; point++) values.push(curves[start + 2 * point + 1]);
  }
  return values;
}
