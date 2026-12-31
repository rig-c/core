import { hypot2 } from '../numeric.ts';
import type { Footprint } from '../render_shared.ts';
import { templateFor, type Template, type VisibleField } from './template.ts';
import { MAX_SEARCH_RADIUS, SUBPIXEL_CLAMP } from './track.ts';
import type { SlotSource, SlotTrack } from './types.ts';

/** A rival peak must be at least this far from the winner to count as a rival. */
const RIVAL_GAP = 3;
/**
 * How distinctive a correlation peak must be before its offset is reported.
 *
 * ⭐ It rises with the displacement being claimed, and that is the whole point. A
 * peak sitting where the candidate already drew the slot is only confirming a
 * position, so a weak peak is enough; a peak claiming the part is most of a search
 * radius away is claiming something big, and the bar for it is correspondingly
 * high. Rung 4 is the case that fixed the constant: `chain1` — a 9x27 sliver in a
 * chain of near-identical links — correlated 26 px away at confidence 0.16, and
 * that number went straight into the summary line as the run's worst drift. Under
 * this rule it needs 0.60 and comes back as **no match**, which is the honest
 * answer for a repetitive structure.
 */
const MIN_CONFIDENCE = 0.15;
/** How much more distinctive a peak must be at a full radius out than at zero. */
const CONFIDENCE_SLOPE = 0.45;
/** The residual must be under this fraction of the slot's own contrast. */
const MAX_RESIDUAL_FRACTION = 0.5;

/** Mean absolute RGB difference between the template and the reference at an offset. */
function scoreAt(template: Template, source: SlotSource, dx: number, dy: number): number {
  const { patch, samples, width, ox, oy } = template;
  const reference = source.reference;
  const bg = source.background;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const at = samples[i];
    const x = at % width;
    const y = (at - x) / width;
    const a = patch.get(x, y);
    const rx = ox + x + dx;
    const ry = oy + y + dy;
    const b =
      rx < 0 || ry < 0 || rx >= reference.width || ry >= reference.height ? bg : reference.get(rx, ry);
    sum += (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 3;
  }
  return sum / samples.length;
}

/**
 * The offsets one axis of the coarse sweep visits, in ascending order.
 *
 * ⭐ Anchored on **zero** and symmetric about it, and both halves of that are
 * correctness rather than taste. Zero is the offset that says *the part landed
 * where the candidate drew it*, which is the answer on every frame of a correct
 * rig — so a lattice that does not carry it cannot report a correct rig as
 * correct. And the window this searches is `±radius`, so a lattice reaching one
 * stride further one way than the other is searching a different window from the
 * one the radius names.
 *
 * 🚨 The sweep used to run `for (dx = -radius; dx <= radius; dx += coarse)`,
 * which puts the origin on the lattice only when `coarse` divides `radius`.
 * Issue #678: `gallery/squash` checked against frames rendered from **itself**
 * reported `slot drift worst 3.7 px "ear_r"`. The ear's radius is 26 and its
 * stride 3, so the lattice ran `-26, -23, … -2, 1, 4 …` — the origin missing,
 * and the nearest lattice point below it two whole pixels out. The coarse winner
 * landed at `(1, -2)` scoring 37.33, the halving refinement walked it to
 * `(2, -3)` at 37.28, and the exhaustive field over the same radius has its
 * minimum at `(0, 0)` scoring **35.88**. The refinement cannot recover it: it
 * searches `±1` around the coarse winner, and `dy = -2` is two away from zero.
 */
function sweepOffsets(radius: number, coarse: number): number[] {
  const out = [0];
  for (let d = coarse; d <= radius; d += coarse) {
    out.unshift(-d);
    out.push(d);
  }
  return out;
}

/**
 * Correlate one slot against the reference inside its own search radius.
 *
 * Multi-resolution: a full sweep at a coarse stride, then halving steps around the
 * winner, then a parabolic refinement for the sub-pixel part. That keeps the cost
 * near-constant in the radius — a big part gets a big window without paying its
 * square — and the coarse sweep doubles as the rival field the confidence is read
 * from.
 *
 * ⚠️ What is left over on an identity run is the **sub-pixel step**, and it
 * cannot be zero: the parabola is fitted through three whole-pixel residuals that
 * antialiasing alone makes slightly uneven, so its vertex sits a fraction off the
 * winner. `parabolic` clamps that to `SUBPIXEL_CLAMP` on each axis, which bounds
 * the identity floor **provided the whole-pixel winner is the identity offset** —
 * and `templateFor` masking the occluded samples is what makes that second half
 * true. `track.wholePixel` publishes the winner and `driftBound` turns it into the
 * figure, so a reader never has to assume it. See `docs/AUTHORING.md` §9.2.
 */
export function applyTemplateMatch(track: SlotTrack, foot: Footprint, source: SlotSource, visible: VisibleField): void {
  if (!track.candidate || track.searchRadius === null) return;
  const outcome = templateFor(track.slot, foot, source, visible);
  if (outcome.kind === 'undrawn') return;
  if (outcome.kind === 'covered') {
    track.method = 'none';
    track.ambiguity =
      `${track.ambiguity ?? 'no component of its own'}; its drift is not measurable — every one of the ` +
      `${outcome.ink} px this ${outcome.width}x${outcome.height} px slot draws is covered by something the ` +
      'candidate draws over it, so none of its own ink reaches the picture to be correlated against';
    return;
  }
  const template = outcome.template;
  if (template.contrast <= 0) return;
  const radius = track.searchRadius;
  const cache = new Map<number, number>();
  const score = (dx: number, dy: number): number => {
    const key = (dy + MAX_SEARCH_RADIUS * 2) * 1024 + (dx + MAX_SEARCH_RADIUS * 2);
    const seen = cache.get(key);
    if (seen !== undefined) return seen;
    const value = scoreAt(template, source, dx, dy);
    cache.set(key, value);
    return value;
  };

  const coarse = Math.max(1, Math.round(radius / 8));
  let bestX = 0;
  let bestY = 0;
  let best = Infinity;
  const sweep: Array<{ dx: number; dy: number; s: number }> = [];
  const axis = sweepOffsets(radius, coarse);
  for (const dy of axis) {
    for (const dx of axis) {
      const s = score(dx, dy);
      sweep.push({ dx, dy, s });
      if (s < best) {
        best = s;
        bestX = dx;
        bestY = dy;
      }
    }
  }
  for (let step = coarse; step > 1; ) {
    step = Math.max(1, Math.floor(step / 2));
    for (let dy = bestY - step; dy <= bestY + step; dy += step) {
      for (let dx = bestX - step; dx <= bestX + step; dx += step) {
        if (Math.abs(dx) > radius || Math.abs(dy) > radius) continue;
        const s = score(dx, dy);
        if (s < best) {
          best = s;
          bestX = dx;
          bestY = dy;
        }
      }
    }
  }

  // A winner nobody else came close to is a located part. A winner its neighbours
  // match just as well is a featureless blob, and no offset is evidence.
  const gap = Math.max(RIVAL_GAP, coarse);
  let rival = Infinity;
  for (const { dx, dy, s } of sweep) {
    if (hypot2(dx - bestX, dy - bestY) < gap) continue;
    if (s < rival) rival = s;
  }
  const confidence = Number.isFinite(rival) && rival > 0 ? Math.max(0, Math.min(1, 1 - best / rival)) : 0;

  const reach = Math.min(1, hypot2(bestX, bestY) / radius);
  const required = MIN_CONFIDENCE + reach * CONFIDENCE_SLOPE;
  if (best > template.contrast * MAX_RESIDUAL_FRACTION || confidence < required) {
    track.method = 'none';
    track.confidence = Number.isFinite(confidence) ? confidence : 0;
    track.ambiguity =
      `${track.ambiguity ?? 'no component of its own'}; correlating the slot's own pixels found no match within ` +
      `${radius} px either (best residual ${best.toFixed(1)} against its own ${template.contrast.toFixed(1)} of ` +
      `contrast over the ${template.ink - template.covered} of its ${template.ink} px that reach the picture; ` +
      `confidence ${(Number.isFinite(confidence) ? confidence : 0).toFixed(2)} where ` +
      `${required.toFixed(2)} is needed ${hypot2(bestX, bestY).toFixed(1)} px out)`;
    return;
  }

  const dx = bestX + parabolic(score(bestX - 1, bestY), best, score(bestX + 1, bestY));
  const dy = bestY + parabolic(score(bestX, bestY - 1), best, score(bestX, bestY + 1));
  track.method = 'template';
  track.reference = null;
  track.driftX = dx;
  track.driftY = dy;
  track.drift = hypot2(dx, dy);
  track.widthDrift = null;
  track.heightDrift = null;
  track.confidence = confidence;
  track.wholePixel = { dx: bestX, dy: bestY };
  track.ambiguity = null;
}

/** Sub-pixel minimum of the parabola through three samples one pixel apart. */
function parabolic(before: number, at: number, after: number): number {
  const denominator = before - 2 * at + after;
  if (!Number.isFinite(denominator) || Math.abs(denominator) < 1e-9) return 0;
  return Math.max(-SUBPIXEL_CLAMP, Math.min(SUBPIXEL_CLAMP, (before - after) / (2 * denominator)));
}
