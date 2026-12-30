import type { ChainFitReport } from '../chainfit.ts';
import { roundTo } from '../pose.ts';

/**
 * The CEILING on the hinge sweep's step, in degrees — not the step itself.
 *
 * `hingeLadder` divides the window into whole steps no coarser than this, so a
 * window whose span this does not divide is walked at an even, finer step, and
 * the step the report states is read off that ladder. The full turn divides it
 * exactly, which is why the default report carries this number.
 *
 * A full turn at this step is 120 evaluations of one bone, which is what a single
 * degree of freedom buys: `pose` cannot afford an exhaustive rotation ladder at
 * every position and every scale, and this has no positions or scales to cross.
 * So the default window is the whole turn. A window that does not contain the
 * truth is the failure `pose`'s §11.4 warns about — it does not reliably refuse,
 * it reports the best thing inside the window — and one degree of freedom is cheap
 * enough not to have to run that risk by default.
 */
export const HINGE_STEP = 3;

/** Rungs the stretch ladder gets across its window. */
export const STRETCH_STEPS = 4;

/** One answer mid-search: the two residual degrees of freedom and what they scored. */
export interface HingeCandidate {
  hingeDeg: number;
  stretch: number;
  residual: number;
}

/**
 * The hinge ladder, with a full turn's duplicate endpoint dropped.
 *
 * ⭐ `pose`'s `rotationLadder` is the shape this follows, and for the same reason
 * (issue #738). This one used to march `HINGE_STEP` off the floor and then append
 * the ceiling, so any window whose span is not a whole number of steps got a
 * short final gap — `--hinge -20,20` walked thirteen gaps of 3° and one of 1° —
 * while the report printed `step 3°` and every part's note said `in 3° steps`.
 * Now the window is divided into `Math.ceil(span / HINGE_STEP)` equal steps,
 * endpoints included, and the step reported is `hingeLadderStep` of what this returns.
 *
 * ⚠️ The count is a CEILING rather than a rounding: rounding down would give a
 * window like 4° one step of 4°, and the constant would stop bounding the step.
 * With the ceiling the rung count is the march's own — `ceil(span / step) + 1`
 * either way — so the repair moves where the rungs sit and never how many there
 * are, and a span the constant divides gets the same rungs it always had.
 *
 * Exported because `CF19` and `CUR82` read the printed step back against it: the
 * run walks exactly this, so it is the ladder a report line is a promise about.
 */
export function hingeLadder(minDeg: number, maxDeg: number): number[] {
  const span = maxDeg - minDeg;
  if (span <= 0) return [minDeg];
  if (span >= 360 - 1e-9) {
    const count = Math.round(360 / HINGE_STEP);
    const out: number[] = [];
    for (let i = 0; i < count; i++) out.push(minDeg + (i * 360) / count);
    return out;
  }
  const steps = Math.ceil(span / HINGE_STEP - 1e-9);
  const out: number[] = [];
  for (let i = 0; i <= steps; i++) out.push(minDeg + (span * i) / steps);
  return out;
}

/** The step a hinge ladder walks, read off the ladder rather than off the constant it was capped at. */
export function hingeLadderStep(degrees: readonly number[]): number {
  return degrees.length > 1 ? degrees[1] - degrees[0] : 0;
}

/** How a chain part's note says the hinge was walked — the same step the `search` line states. */
export function hingeWalkPhrase(stepDeg: number): string {
  // A shut window walks one rung and has no step, so the old `in 3° steps` on a
  // `--hinge 12,12` note was a claim about a ladder that did not exist.
  return stepDeg > 0 ? `in ${roundTo(stepDeg, 3)}° steps` : 'at its one rung';
}

/**
 * The `search` line's hinge clause.
 *
 * ⭐ Exported for the reason `pose`'s `searchRotationClause` is: `docs/AUTHORING.md`
 * quotes this clause, and `CUR82` builds it here over the window the page names
 * and looks for it in the page, so the two go stale together or not at all.
 * Rounded for the console alone — `search.hinge.stepDeg` in the JSON is the
 * ladder's own step, unrounded.
 */
export function searchHingeClause(hinge: ChainFitReport['search']['hinge']): string {
  return `hinge ${hinge.minDeg}°–${hinge.maxDeg}° step ${roundTo(hinge.stepDeg, 3)}° (${hinge.steps} rungs)`;
}

export function stretchLadder(bounds: { min: number; max: number }): number[] {
  if (bounds.max <= bounds.min) return [1];
  const out: number[] = [];
  for (let i = 0; i <= STRETCH_STEPS; i++) out.push(bounds.min * (bounds.max / bounds.min) ** (i / STRETCH_STEPS));
  return out;
}

/**
 * Every basin on the hinge line, best first.
 *
 * 🚨 Local minima rather than the global best alone, and per stretch rung rather
 * than pooled — the same reason `pose` keeps its coarse scale fields apart. A limb
 * that explains the picture pointing forwards and again pointing back is two
 * answers, and an instrument that reports one of them has picked without saying so.
 */
export function hingeMinima(sweep: HingeCandidate[], wraps: boolean): HingeCandidate[] {
  const out: HingeCandidate[] = [];
  const n = sweep.length;
  for (let i = 0; i < n; i++) {
    const prev = i === 0 ? (wraps ? sweep[n - 1] : null) : sweep[i - 1];
    const next = i === n - 1 ? (wraps ? sweep[0] : null) : sweep[i + 1];
    if (prev !== null && prev.residual < sweep[i].residual) continue;
    if (next !== null && next.residual < sweep[i].residual) continue;
    out.push(sweep[i]);
  }
  if (out.length === 0 && n > 0) out.push(sweep.reduce((a, b) => (b.residual < a.residual ? b : a)));
  return out.sort((a, b) => a.residual - b.residual);
}
