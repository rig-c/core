import { areaBand } from '../../areaband.ts';
import type { SurveyMesh } from '../../deformstructure.ts';
import { refuseNonfiniteBand, type PosedFrame } from '../frame.ts';
import { reachedFractions, timesAtFractions, type CurveLeg } from './curve.ts';
import type { Interval } from './intervals.ts';

export function predictReversals(
  attachment: SurveyMesh,
  triangles: ArrayLike<number>,
  slotIndex: number,
  v1: ArrayLike<number>,
  v2: ArrayLike<number>,
  from: PosedFrame,
  to: PosedFrame,
  legs: readonly CurveLeg[],
): { windows: Interval[]; predicted: number } {
  const reach = reachedFractions(legs);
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
      own && anchor === from ? from.deformed : anchor.posed.withDeform(slotIndex, attachment, v1);
    const b =
      own && anchor === to ? to.deformed : anchor.posed.withDeform(slotIndex, attachment, v2);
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
  return { windows, predicted: flagged.size };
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
 * ⭐ Compare `turnCeiling` in [`src/depth.ts`](../../depth.ts), which is the same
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
