import { type SkeletonData, MathUtils, type SliderData } from '@esotericsoftware/spine-core';
import { readerSlider, readerValue, type Say } from './fixture.ts';

/** The next representable double above `x`, by incrementing its bit pattern. */
function readerNextDoubleAbove(x: number): number {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  view.setBigUint64(0, view.getBigUint64(0) + 1n);
  return view.getFloat64(0);
}

/**
 * Where `value += 360` starts rounding a negative reading up to exactly 360 —
 * **bisected on the runtime's own expression, never computed.**
 *
 * 🚨 The bisection exists because the arithmetic was wrong. This figure was once
 * `(360 * Number.EPSILON) / 2` = 3.997e-14: `Number.EPSILON` is the ulp of
 * **1.0**, the spacing of the binade `[1, 2)`, and 360 lives in `[256, 512)`
 * where the spacing is `256 · EPSILON`. The interval it supported claimed
 * readings the reader does not produce — the exact failure the suite is about, in
 * the suite. Bisecting `v + 360 === 360` models nothing and cannot be wrong by a
 * binade.
 */
function readerWrapThreshold(): { misses: number; reaches: number; bracketMisses: boolean; bracketReaches: boolean } {
  const reaches360 = (v: number): boolean => v + 360 === 360;
  const from = -1e-13;
  const to = -0;
  let lo = from;
  let hi = to;
  for (let step = 0; step < 4096; step++) {
    const mid = (lo + hi) / 2;
    if (mid === lo || mid === hi) break;
    if (reaches360(mid)) hi = mid;
    else lo = mid;
  }
  // The bracket is asserted rather than assumed: both ends are facts about the
  // arithmetic and either could move under a different engine.
  return { misses: lo, reaches: hi, bracketMisses: !reaches360(from), bracketReaches: reaches360(to) };
}

export function checkBoundaries(
  say: Say,
  data: SkeletonData,
  sliders: Map<string, SliderData>,
  authoring: string,
  negativeScaleWorld: number,
): void {
  // --- RD07: the correction to #417's `[0, 360)` ----------------------------
  const rotateWorld = readerSlider(sliders, 'rotate-world');
  const at360 = readerValue(data, rotateWorld, { rotation: -1e-14 });
  const at0 = readerValue(data, rotateWorld, { rotation: 0 });
  const piDeg = Math.PI * MathUtils.radDeg;
  let holeLow = -Infinity;
  let holeHigh = Infinity;
  for (let i = 0; i <= 20000; i++) {
    const value = readerValue(data, rotateWorld, { rotation: 179.99 + i * 1e-6 });
    if (value <= 180 && value > holeLow) holeLow = value;
    if (value > 180 && value < holeHigh) holeHigh = value;
  }
  // The two exact ends of the hole are the two branches of `atan2` at ±π, and a
  // bone pointing along −x lands on one or the other by the SIGN OF THE ZERO in
  // `c`. Nothing else in this suite needs a signed zero.
  holeLow = Math.max(holeLow, readerValue(data, rotateWorld, { rotation: -0, shearX: -0, scaleX: -1 }));
  holeHigh = Math.min(holeHigh, readerValue(data, rotateWorld, { rotation: 0, shearX: 0, scaleX: -1 }));
  // 🔒 HOW FAR below zero the wrap reaches from, bisected — and compared against
  // the figure the guide prints. This number was narrated in this case's origin
  // string and asserted nowhere, which is #429's shape exactly; it was also
  // WRONG, by a binade. Both halves are fixed here: the threshold is measured,
  // and the doc's copy of it is inside the gate rather than beside it.
  const wrap = readerWrapThreshold();
  const halfUlp = (readerNextDoubleAbove(360) - 360) / 2;
  const statedThreshold = [...authoring.matchAll(/`\[(-[0-9.e-]+)°, 0°\)`/g)].map((found) => Number(found[1]));
  say(
    'RD07_the_rotate_world_wrap_REACHES_360_from_a_MEASURED_threshold_and_leaves_a_hole_at_180',
    at360 === 360 &&
      at0 === 0 &&
      Math.abs(holeLow - piDeg) < 1e-9 &&
      Math.abs(holeHigh - (360 - piDeg)) < 1e-9 &&
      holeHigh - holeLow > 5e-6 &&
      wrap.bracketMisses &&
      wrap.bracketReaches &&
      wrap.reaches === -halfUlp &&
      statedThreshold.length === 1 &&
      statedThreshold[0] === wrap.reaches,
    `a bone at -1e-14° reads ${at360} and at 0° reads ${at0}; the hole runs ${holeLow}..${holeHigh}, ` +
      `${(holeHigh - holeLow).toExponential(3)}° wide (π·radDeg = ${piDeg}); the wrap bisects to ` +
      `[${wrap.reaches}, 0) — largest miss ${wrap.misses} — and half an ulp of 360 off the representation is ` +
      `${halfUlp} (agree: ${wrap.reaches === -halfUlp}); docs/AUTHORING.md prints ` +
      `${statedThreshold.length === 1 ? statedThreshold[0] : `${statedThreshold.length} candidate interval(s)`}`,
    "issue #417 established the reader's range as `[0, 360)` and this measures `[0, 360]`: `if (value < 0) value " +
      '+= 360` on a reading a hair below zero ROUNDS, from -2.842170943040401e-14 up. ⚠️ That threshold was once ' +
      'written `(360 * Number.EPSILON) / 2` = 3.997e-14, which is 360/256 too large — `Number.EPSILON` is the ulp ' +
      'of 1.0 and 360 is in the binade [256, 512) — so the stated interval claimed readings the reader does not ' +
      'produce, which is this suite\'s own subject applied to this suite. It is bisected on `v + 360 === 360` now, ' +
      'cross-checked against the representation, and compared to the guide\'s copy so the figure is gated rather ' +
      'than narrated. Nothing about the compile guard changes — it refuses above 360 + 1e-6, so 360 was already ' +
      'inside the accepted set and this can only strengthen it',
  );

  // --- RD08: the scale floor is 0, attained, and the sign is gone -----------
  const degenerateX = readerValue(data, readerSlider(sliders, 'scaleX-world'), { scaleX: 0, scaleY: 0 });
  const degenerateY = readerValue(data, readerSlider(sliders, 'scaleY-world'), { scaleX: 0, scaleY: 0 });
  const mirrored = readerValue(data, readerSlider(sliders, 'scaleX-world'), { scaleX: -1 });
  const mirroredLocal = readerValue(data, readerSlider(sliders, 'scaleX-local'), { scaleX: -1 });
  say(
    'RD08_the_scale_world_floor_is_0_ATTAINED_and_a_negative_scale_reads_positive',
    degenerateX === 0 &&
      degenerateY === 0 &&
      Math.abs(mirrored - 1) < 1e-9 &&
      Math.abs(mirroredLocal + 1) < 1e-9 &&
      negativeScaleWorld === 0,
    `a zero-scale bone reads exactly ${degenerateX} / ${degenerateY}; \`scaleX: -1\` reads ${mirrored} in world and ` +
      `${mirroredLocal} in local; negative world-scale readings over the sweep: ${negativeScaleWorld}`,
    'issue #420 asked whether the floor is genuinely 0 and whether 0 is ATTAINED or only approached. It is ' +
      'attained — by a degenerate bone, exactly — so the floor is a closed end and a range whose bottom is 0 is ' +
      'legal. The second half is what a refusal has to say instead of "out of range": the sign is not clipped, it ' +
      'is lost to `Math.sqrt`, so the author gets the mirror of their dial rather than a dead half',
  );
}
