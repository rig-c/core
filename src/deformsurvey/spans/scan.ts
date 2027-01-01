import type { SurveyAnimation, SurveyDeformTimeline, SurveyMesh } from '../../deformstructure.ts';
import type { DeformSpan } from '../types.ts';
import type { PoseOfFrame } from '../dials.ts';
import { measurePosed, type PosedFrame } from '../frame.ts';
import { curveLegs, fractionAt } from './curve.ts';
import { visiblePieces } from './intervals.ts';
import { predictReversals } from './prediction.ts';

/**
 * Scan the interval between two consecutive deform keys (issue #403).
 *
 * ## What it does, in order
 *
 * 1. **Solve.** At each of the span's two key poses, take every triangle's
 *    quadratic (`wrongSignFractions`) and collect the fractions at which it is
 *    reversed. Nothing is measured here and nothing is refused here.
 * 2. **Convert.** Map those fractions to times through the runtime's own curve
 *    polyline (`timesAtFractions`), keep only what is **strictly inside** the
 *    span — the two ends are the keys, and the key survey owns those — and merge
 *    the overlaps.
 * 3. **Split.** Cut each merged window at the slot's own visibility key times, so
 *    no piece straddles a change in what is drawn.
 * 4. **Measure.** Pose the skeleton at one time inside each piece and take this
 *    file's ordinary measurement there, alpha included, in time order. Stop at
 *    the first piece that comes back with a reversal on a frame that draws.
 *
 * ⇒ Nothing is refused on a prediction. What A39 reads is step 4's measurement,
 * at a real time, through the real runtime — the closed form only decides *where
 * to look*, which is exactly the part a subdivision count would have been
 * guessing at.
 *
 * ## Cost — measured, because the multiplier had to be chosen rather than assumed
 *
 * Step 1 is **one** extra `computeWorldVertices` per span per anchor (the other
 * end of the line is the anchor key's own `deformed` array) plus three cross
 * products per triangle; steps 2–3 are interval arithmetic, `O(triangles)`.
 * **Step 4 costs nothing at all on a span nothing is predicted in**, which is
 * every span of every green rig, and that is what keeps the whole figure a
 * fraction rather than a multiple. Against the same survey with this function
 * switched off, same process, alternated, on the `2026-09-05-density` study's
 * own grid ladder and on the four gallery rigs that carry a deform timeline:
 *
 * | fixture | keys | spans | triangle samples | keys only | + spans |
 * | --- | ---: | ---: | ---: | ---: | ---: |
 * | `grid-129`, weighted, 32,768 triangles | 4 | 3 | 131,072 | 5.5 ms | **8.1 ms (×1.47)** |
 * | `grid-97`, weighted, 18,432 triangles | 4 | 3 | 73,728 | 3.4 ms | 4.7 ms (×1.40) |
 * | `gallery/flex`, weighted, 75 triangles | 8 | 6 | 600 | 0.16 ms | 0.30 ms (×1.9) |
 * | `gallery/nod` | 36 | 30 | 624 | 0.34 ms | 0.46 ms (×1.37) |
 * | `gallery/portrait`, unweighted | 8 | 6 | 192 | 0.22 ms | 0.25 ms (×1.12) |
 *
 * ⇒ **The survey costs about half as much again**, and where in that range a rig
 * lands is set by two things and not by the triangle count: how many spans it
 * has per key (a timeline of two keys has one span; `nod`'s 36 keys have 30),
 * and whether the mesh is weighted — an unweighted one takes a single anchor for
 * the reason above and a much cheaper `computeWorldVertices` with it. ⚠️ Read
 * the ratio at `grid-129` and treat the sub-millisecond rows as noisy: they move
 * ±15% between runs, which is the caveat the density study's README already
 * carries about single readings. On a rig that DOES fold, add one posed
 * measurement — the cost of one key — per predicted window, and the build is
 * being refused anyway.
 */
export function scanDeformSpan(
  anim: SurveyAnimation,
  timeline: SurveyDeformTimeline,
  attachment: SurveyMesh,
  triangles: ArrayLike<number>,
  named: { animation: string; skin: string; slot: string; attachment: string; placeholder: string },
  /** The index of the key the span starts at — `frame + 1` is the one it ends at. */
  frame: number,
  from: PosedFrame,
  to: PosedFrame,
  /**
   * The same frame the two keys were posed in, at a time between them (#407).
   * A probe taken on a track while a slider applies the animation elsewhere is
   * the frame that never occurs, one interpolation step further in.
   */
  poseFrame: (time: number) => PoseOfFrame,
): DeformSpan {
  const { kind, legs } = curveLegs(timeline, frame, named);
  const span: DeformSpan = {
    ...named,
    reach: from.measure.reach,
    fromKey: frame,
    toKey: frame + 1,
    fromTime: from.time,
    toTime: to.time,
    curve: kind,
    predicted: 0,
    probed: [],
    fold: null,
    notDrawn: 0,
    unconfirmed: false,
  };
  const v1 = timeline.vertices(frame);
  const v2 = timeline.vertices(frame + 1);
  if (!v1 || !v2) return span;

  const { windows, predicted } = predictReversals(attachment, triangles, timeline.slotIndex, v1, v2, from, to, legs);
  span.predicted = predicted;
  if (windows.length === 0) return span;

  const slots = new Set<number>([timeline.slotIndex, ...attachment.timelineSlots]);
  const pieces = visiblePieces(windows, anim.slotKeyTimes(slots));
  for (const piece of pieces) {
    const time = (piece.lo + piece.hi) / 2;
    const at = poseFrame(time);
    // A probe the dial cannot select is no probe: it would be measuring some
    // other time. Both keys bounding this span were reachable, and the map from
    // dial to time is affine, so this is a shape nothing in the corpus reaches —
    // which is exactly why it must not be recorded as a probe that ran.
    if (at.dial?.unreachable === true) continue;
    span.probed.push(time);
    const probe = measurePosed(
      at.posed,
      time,
      timeline.slotIndex,
      attachment,
      triangles,
      from.measure.reach,
      at.dial,
    );
    if (probe.measure.reversed.length === 0) continue;
    if (probe.measure.draw.blank !== null) {
      span.notDrawn++;
      continue;
    }
    span.fold = { time, percent: fractionAt(legs, time), measure: probe.measure };
    return span;
  }
  span.unconfirmed = span.fold === null && span.notDrawn === 0;
  return span;
}
