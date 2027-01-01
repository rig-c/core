import { indexRuns } from '../folds.ts';
import type { LeverReading } from './lever.ts';
import type { WhirlAnimation } from './turn.ts';
import { WHIRL_HZ } from './walk.ts';

/** The header line `explain` prints above the reading: what was walked and how, and that it decides nothing. */
export const WHIRL_HEADER =
  `turn per step  (a reading, never a gate: each animation walked by rigc's core as a player starts it — from the setup pose, ` +
  `physics reset there, no skin set — in steps of 1/${WHIRL_HZ} s to its duration; the largest change of each physics bone's world ` +
  'direction from one step to the next)';

/** One printed line per constraint per animation. */
export function whirlLines(reading: readonly WhirlAnimation[]): string[] {
  const lines: string[] = [];
  for (const a of reading) {
    for (const t of a.turns) {
      const head = `${JSON.stringify(a.animation)}: physics "${t.constraint}" (bone "${t.bone}")`;
      lines.push(
        t.degrees === null
          ? `${head} not read — ${t.why}`
          : t.step === 0
            ? `${head} does not turn in any of ${a.steps} step(s)`
            : `${head} turns at most ${t.degrees.toFixed(2)}° in one step — step ${t.step} of ${a.steps} (t=${t.time.toFixed(4)}s)`,
      );
    }
  }
  return lines;
}

/** The header line `explain` prints above the lever reading, with the fraction it was taken at. */
export function leverHeader(fraction: number): string {
  return (
    `lever under ${String(fraction)}× setup  (a reading, never a gate: the turn lines' walk; for each physics constraint that drives scaleX, ` +
    `the steps its inertia lever divides by less than ${String(fraction)}× the divisor it takes at the setup pose — length × world x axis, ` +
    "less scaleLag × shown on a drive that does not rotate — and the steps the scale factor it applies moves by more than the bone's setup scale)"
  );
}

/** A figure as the lines print it: four significant figures. */
const fig = (v: number): string => v.toPrecision(4);

/** The printed lines: the constraints with nothing to read, then per animation and scaleX constraint one line, or two when it both collapses and jumps. */
export function leverLines(reading: LeverReading): string[] {
  const lines: string[] = [];
  if (reading.unread.length > 0) {
    const one = reading.unread.length === 1;
    lines.push(`physics ${reading.unread.map((n) => `"${n}"`).join(', ')} drive${one ? 's' : ''} no scaleX, so no inertia lever of ${one ? 'its' : 'theirs'} divides by a length — not read`);
  }
  for (const a of reading.animations) {
    for (const r of a.reads) {
      const head = `${JSON.stringify(a.animation)}: physics "${r.constraint}" (bone "${r.bone}")`;
      if (r.why !== null || r.setup === null) {
        lines.push(`${head} not read — ${r.why ?? 'no setup divisor'}`);
        continue;
      }
      if (r.least === null && r.largest === null) {
        lines.push(`${head} reads nothing in ${a.steps} step(s): no lever divides by less than ${String(reading.fraction)}× its setup divisor ${fig(r.setup)}, and no step moves its scale factor by its setup scale`);
        continue;
      }
      if (r.least !== null) {
        lines.push(
          `${head} lever divides by less than ${String(reading.fraction)}× its setup divisor ${fig(r.setup)} on ${r.folds.length} of ${a.steps} step(s) [${indexRuns(r.folds.map((f) => f.step))}] — ` +
            `least ${fig(r.least.divisor)} (${fig(r.least.divisor / r.setup)}× setup; world x axis ${fig(r.least.world)}× setup) at step ${r.least.step} (t=${r.least.time.toFixed(4)}s)`,
        );
      }
      if (r.largest !== null) {
        lines.push(
          `${head} scale factor moves by more than its setup scale in one step on ${r.jumps.length} of ${a.steps} step(s) [${indexRuns(r.jumps.map((j) => j.step))}] — ` +
            `largest ${fig(r.largest.size)}, scale offset ${fig(r.largest.from)} → ${fig(r.largest.to)} at step ${r.largest.step} (t=${r.largest.time.toFixed(4)}s)`,
        );
      }
    }
  }
  return lines;
}
