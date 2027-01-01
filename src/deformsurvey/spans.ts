import type { SurveyAnimation, SurveyDeformTimeline, SurveyMesh } from '../deformstructure.ts';
import { areaBand } from '../areaband.ts';
import type { DeformSpanCurve, DeformSpan } from './types.ts';
import type { PoseOfFrame } from './dials.ts';
import { type PosedFrame, measurePosed, refuseNonfiniteBand } from './frame.ts';

// ---------------------------------------------------------------------------
// Between two keys — issue #403
// ---------------------------------------------------------------------------

/**
 * A closed interval, in whatever the caller is measuring. Empty when `hi < lo`.
 */
interface Interval {
  lo: number;
  hi: number;
}

/** One straight piece of the curve the runtime reads a span's fraction off. */
interface CurveLeg {
  t0: number;
  p0: number;
  t1: number;
  p1: number;
}

/**
 * The runtime's own interpolation fraction over one span, as a polyline in
 * `(time, fraction)`.
 *
 * ⭐ **The points the runtime stores, not the cubic.**
 * `DeformTimeline.getCurvePercent` evaluates a bezier by walking the points the
 * parser sampled into its curve storage and interpolating *linearly* between
 * them — so the polyline below is not an approximation of what the runtime does,
 * it is what the runtime does. A curve that overshoots (a fraction below 0 or
 * above 1, which the format allows and `back`-style easings produce) is therefore
 * inside this rather than assumed away. Which reader supplies the points is the
 * structure's (`SurveyCurve`, issue #1019): spine-core's reads that storage
 * (`curveStorage`); the model document's computes the same nine from the key's
 * handles with the core's deform curve (`../deformstructure.ts`), measured equal
 * point for point on every corpus Bézier.
 */
function curveLegs(timeline: SurveyDeformTimeline, frame: number): { kind: DeformSpanCurve; legs: CurveLeg[] } {
  const t0 = timeline.frames[frame];
  const t1 = timeline.frames[frame + 1];
  const curve = timeline.curve(frame);
  // STEPPED: `getCurvePercent` returns a flat 0 across the whole span, so the
  // runtime holds the earlier key's geometry and interpolates nothing.
  if (curve.kind === 'stepped') return { kind: 'stepped', legs: [{ t0, p0: 0, t1, p1: 0 }] };
  if (curve.kind === 'linear') return { kind: 'linear', legs: [{ t0, p0: 0, t1, p1: 1 }] };
  // BEZIER: nine sampled points are stored; the runtime ramps into the first
  // from (t0, 0) and out of the last to (t1, 1), which is the two legs added
  // either side.
  const points = curve.points;
  const legs: CurveLeg[] = [];
  let x = t0;
  let y = 0;
  for (let i = 0; i < BEZIER_POINTS * 2; i += 2) {
    legs.push({ t0: x, p0: y, t1: points[i], p1: points[i + 1] });
    x = points[i];
    y = points[i + 1];
  }
  legs.push({ t0: x, p0: y, t1, p1: 1 });
  return { kind: 'bezier', legs };
}

/** Points `CurveTimeline.setBezier` stores per curve — `BEZIER_SIZE / 2`. */
export const BEZIER_POINTS = 9;

/** The fractions this span's curve actually reaches, overshoot included. */
function reachedFractions(legs: readonly CurveLeg[]): Interval {
  let lo = Infinity;
  let hi = -Infinity;
  for (const leg of legs) {
    lo = Math.min(lo, leg.p0, leg.p1);
    hi = Math.max(hi, leg.p0, leg.p1);
  }
  return { lo, hi };
}

/**
 * The times at which the curve's fraction is inside `window`, as intervals.
 *
 * Every leg is straight, so each contributes one interval and the answer is
 * exact — a non-monotone curve simply contributes more than one.
 */
function timesAtFractions(legs: readonly CurveLeg[], window: Interval): Interval[] {
  const out: Interval[] = [];
  for (const leg of legs) {
    if (leg.p0 === leg.p1) {
      if (leg.p0 >= window.lo && leg.p0 <= window.hi) out.push({ lo: leg.t0, hi: leg.t1 });
      continue;
    }
    const at = (p: number): number => leg.t0 + ((leg.t1 - leg.t0) * (p - leg.p0)) / (leg.p1 - leg.p0);
    const a = at(window.lo);
    const b = at(window.hi);
    const lo = Math.max(Math.min(leg.t0, leg.t1), Math.min(a, b));
    const hi = Math.min(Math.max(leg.t0, leg.t1), Math.max(a, b));
    if (hi >= lo) out.push({ lo, hi });
  }
  return out;
}

/** The fraction the curve is at, at one time. */
function fractionAt(legs: readonly CurveLeg[], time: number): number {
  for (const leg of legs) {
    if (time < Math.min(leg.t0, leg.t1) || time > Math.max(leg.t0, leg.t1)) continue;
    if (leg.t1 === leg.t0) return leg.p0;
    return leg.p0 + ((leg.p1 - leg.p0) * (time - leg.t0)) / (leg.t1 - leg.t0);
  }
  return legs[legs.length - 1].p1;
}

/** Overlapping intervals folded into the maximal ones they cover. */
function mergeIntervals(intervals: readonly Interval[]): Interval[] {
  const sorted = [...intervals].filter((i) => i.hi > i.lo).sort((a, b) => a.lo - b.lo || a.hi - b.hi);
  const out: Interval[] = [];
  for (const interval of sorted) {
    const last = out[out.length - 1];
    if (last !== undefined && interval.lo <= last.hi) last.hi = Math.max(last.hi, interval.hi);
    else out.push({ ...interval });
  }
  return out;
}

/**
 * Where a triangle's area has the **wrong sign** over one span, in the
 * interpolation fraction — the closed form, and the whole reason this scan needs
 * no subdivision count.
 *
 * ## The arithmetic, in full, because it is four lines
 *
 * `DeformTimeline.applyToSlot` writes `v1 + (v2 − v1)·p` into the slot's deform
 * array, and a world vertex is an **affine** function of that array at a fixed
 * pose — unweighted, the array *is* the local positions; weighted, each pair is
 * added in a bone's bind space and summed with fixed weights. So over one span
 * every vertex travels a straight line, `W(p) = A + p·(B − A)`, and a triangle's
 * doubled signed area is a cross product of two such lines:
 *
 *     2A(p) = (e₁ + p·d₁) × (e₂ + p·d₂)
 *           = e₁×e₂  +  p·(e₁×d₂ + d₁×e₂)  +  p²·(d₁×d₂)
 *
 * — a **quadratic in p, exactly**, with `e` the edges at `p = 0` and `d` the
 * edges of the displacement to `p = 1`. The reversal condition is therefore two
 * roots of a quadratic, not a search, and there is no sample spacing to defend.
 *
 * ⭐ Compare `turnCeiling` in [`src/depth.ts`](../depth.ts), which is the same
 * move on the other side of the wall: there a yaw makes the area linear in
 * `cos t` and `sin t` and the fold angle is `atan(A₀/A_axis)`; here the runtime's
 * own interpolation makes it quadratic in `p` and the fold fraction is a root.
 * Both replace "build, read the refusal, guess again" with arithmetic.
 *
 * 🚨 **What is NOT closed-form is the pose.** `A(p)` above holds the bones still.
 * The bones move across a span too, and on a WEIGHTED mesh their motion changes
 * the map from offsets to world — so this is evaluated at both of the span's own
 * key poses and the union taken, and whatever it names is then *measured* at the
 * real posed time before anything is refused. On an unweighted mesh the question
 * does not arise at all: one bone matrix multiplies every vertex, so its
 * determinant factors out of both sides of the comparison and the reversal is a
 * property of the offsets alone.
 */
function wrongSignFractions(
  c0: number,
  c1: number,
  c2: number,
  plainArea: number,
  band: number,
  reach: Interval,
): Interval[] {
  // g(p) < 0 is "reversed by more than the band", with the sign folded in so the
  // question is the same one whichever way the mesh is wound.
  const s = plainArea > 0 ? 1 : -1;
  const a = s * c2;
  const b = s * c1;
  const c = s * c0 + band;
  const clip = (lo: number, hi: number): Interval[] => {
    const out = { lo: Math.max(lo, reach.lo), hi: Math.min(hi, reach.hi) };
    return out.hi >= out.lo ? [out] : [];
  };
  if (a === 0) {
    // Degenerate to a straight line, which is what a deform that moves one axis
    // only comes to — a `yaw` leaves y alone, so its areas are affine in `p` and
    // two unfolded keys cannot fold between them at all (`DW14`).
    if (b === 0) return c < 0 ? [{ ...reach }] : [];
    const root = -c / b;
    return b > 0 ? clip(-Infinity, root) : clip(root, Infinity);
  }
  const discriminant = b * b - 4 * a * c;
  // No crossing: the sign of `a` is the sign of `g` everywhere.
  if (discriminant <= 0) return a < 0 ? [{ ...reach }] : [];
  const sq = Math.sqrt(discriminant);
  const left = Math.min((-b - sq) / (2 * a), (-b + sq) / (2 * a));
  const right = Math.max((-b - sq) / (2 * a), (-b + sq) / (2 * a));
  // ⚠️ An upward parabola is wrong-signed BETWEEN its roots; a downward one is
  // wrong-signed OUTSIDE them, and those are two disjoint windows with a
  // correctly-wound middle. Merging them into one — which this did until it was
  // read back — would put the probe's midpoint in that middle and report a fold
  // nothing reproduced.
  return a > 0 ? clip(left, right) : [...clip(-Infinity, left), ...clip(right, Infinity)];
}

/*
 * The times at which the slot's **visibility** can change across a span.
 *
 * ⚠️ This is the half of issue #403 that is about the fade rather than the fold,
 * and getting it wrong in either direction is a defect: read the alpha only at
 * the keys and a correct rig that fades out over the fold is refused (undoing
 * issue #401); probe one arbitrary time inside the fold window and a fold that is
 * drawn for only part of that window is missed.
 *
 * ⭐ The way out needs no threshold. A slot's alpha and its attachment are
 * piecewise functions of time whose pieces are **the slot timelines' own key
 * times**, so `alpha == 0` can start or stop only there. Splitting the fold
 * window at those times leaves pieces on which "does this draw?" has one answer,
 * and the probe inside a piece is representative of the whole piece.
 *
 * Every timeline filed under this slot, or under any other slot the deform
 * reaches (`timelineSlots`), counts — `SurveyAnimation.slotKeyTimes`, which each
 * reader answers (`visibilityKeyTimes` for spine-core's; the model
 * document's slot and attachment timelines for the core's).
 */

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
  const { kind, legs } = curveLegs(timeline, frame);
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
  const reach = reachedFractions(legs);
  const v1 = timeline.vertices(frame);
  const v2 = timeline.vertices(frame + 1);
  if (!v1 || !v2) return span;

  const windows: Interval[] = [];
  const flagged = new Set<number>();
  // ⭐ **One anchor on an unweighted attachment, and it costs nothing to be
  // sure of.** Every vertex of one is transformed by the SAME bone matrix `M`,
  // so a triangle's world area is `det M` times its local area on both sides of
  // the comparison and the factor cancels: whether the deform reverses a
  // winding is then a property of the offsets alone, identical at every pose,
  // and the second anchor would recompute the same answer. A WEIGHTED
  // attachment blends a different matrix per vertex, `det` does not factor out,
  // and the fixed-pose quadratic is only exact where the bones hold still — so
  // both of the span's own key poses are taken and the union used. `DW17` is
  // the control for the claim: a bone rotation across the span moves nothing
  // about where an unweighted mesh is found to fold.
  for (const anchor of attachment.weighted ? [from, to] : [from]) {
    // The two ends of the straight line every vertex travels, evaluated at THIS
    // anchor's bones. `measurePosed` has already emptied the slot's deform array
    // to take its plain side, so writing into it is how the two are posed.
    //
    // ⭐ Half of these four are already in hand. At a key's own time the
    // runtime's interpolation fraction is 0, so `applyToSlot` copies that key's
    // array verbatim — which makes the anchor's own `deformed` exactly the end
    // of the line that belongs to it, provided the slot was showing the mesh
    // there for the runtime to have applied anything at all.
    const own = anchor.measure.draw.showsThisMesh;
    const a =
      own && anchor === from ? from.deformed : anchor.posed.withDeform(timeline.slotIndex, attachment, v1);
    const b =
      own && anchor === to ? to.deformed : anchor.posed.withDeform(timeline.slotIndex, attachment, v2);
    // The anchor's own plain areas, taken once when it was measured as a key —
    // the same numbers, so the span cannot disagree with the key about which
    // triangles have a winding to keep.
    const plainAreas = anchor.plainAreas;
    const band = areaBand(plainAreas, anchor.plain, a, b);
    if (!Number.isFinite(band)) refuseNonfiniteBand(attachment, anchor.time, band, anchor.plain, a, b);
    for (let t = 0; t < plainAreas.length; t++) {
      if (Math.abs(plainAreas[t]) <= band) continue; // no winding to keep
      const i0 = triangles[t * 3] * 2;
      const i1 = triangles[t * 3 + 1] * 2;
      const i2 = triangles[t * 3 + 2] * 2;
      const e1x = a[i1] - a[i0];
      const e1y = a[i1 + 1] - a[i0 + 1];
      const e2x = a[i2] - a[i0];
      const e2y = a[i2 + 1] - a[i0 + 1];
      const d1x = b[i1] - b[i0] - e1x;
      const d1y = b[i1 + 1] - b[i0 + 1] - e1y;
      const d2x = b[i2] - b[i0] - e2x;
      const d2y = b[i2 + 1] - b[i0 + 1] - e2y;
      const c0 = 0.5 * (e1x * e2y - e2x * e1y);
      const c1 = 0.5 * (e1x * d2y - d2x * e1y + d1x * e2y - e2x * d1y);
      const c2 = 0.5 * (d1x * d2y - d2x * d1y);
      for (const wrong of wrongSignFractions(c0, c1, c2, plainAreas[t], band, reach)) {
        const inside = timesAtFractions(legs, wrong)
          .map((i) => ({ lo: Math.max(i.lo, from.time), hi: Math.min(i.hi, to.time) }))
          .filter((i) => i.hi > i.lo);
        if (inside.length === 0) continue;
        flagged.add(t);
        windows.push(...inside);
      }
    }
  }
  span.predicted = flagged.size;
  if (windows.length === 0) return span;

  // Split each merged window at the slot's own visibility keys, so no piece
  // straddles a change in what is drawn. Every point of a merged window is
  // inside at least one triangle's window, so its middle is a fold and not a gap.
  const slots = new Set<number>([timeline.slotIndex, ...attachment.timelineSlots]);
  const cuts = anim.slotKeyTimes(slots);
  const pieces: Interval[] = [];
  for (const window of mergeIntervals(windows)) {
    const inner = [...new Set(cuts.filter((t) => t > window.lo && t < window.hi))].sort((x, y) => x - y);
    let lo = window.lo;
    for (const cut of [...inner, window.hi]) {
      if (cut > lo) pieces.push({ lo, hi: cut });
      lo = cut;
    }
  }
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
