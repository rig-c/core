import { ChainFitError } from './contract.ts';
import type { Sweep } from './objective.ts';
import {
  HINGE_STEP, type HingeCandidate, hingeLadder as ladder, hingeMinima, stretchLadder,
} from './search.ts';

/** Basins each stretch rung sends to the polish, and how many survive to it in all. */
const MINIMA_PER_RUNG = 6;
const POLISH_CANDIDATES = 12;

/** The public ladder and the fit accept the same windows, including a single pinned angle. */
export function hingeLadder(minDeg: number, maxDeg: number): number[] {
  const span = maxDeg - minDeg;
  if (!Number.isFinite(minDeg) || !Number.isFinite(maxDeg) || span < 0 || span > 360) {
    throw new ChainFitError(
      `hinge window [${minDeg}, ${maxDeg}]: expected finite endpoints with 0 <= max - min <= 360 degrees`,
    );
  }
  // A positive interval below the ladder's step-count tolerance still has two endpoints.
  if (span > 0 && span / HINGE_STEP <= 1e-9) return [minDeg, maxDeg];
  return ladder(minDeg, maxDeg);
}

/** Build a fitter sweep over the exact hinge rungs the report describes. */
export function hingeSweep(min: number, max: number, hinges: number[]): Sweep {
  const wraps = max - min >= 360 - 1e-9;
  return {
    min, max, wraps, stepCeiling: HINGE_STEP,
    seeds(bounds, score) {
      const seeds: HingeCandidate[] = [];
      for (const stretch of stretchLadder(bounds)) {
        const rung = hinges.map((hingeDeg) => ({ hingeDeg, stretch, residual: score(hingeDeg, stretch) }));
        seeds.push(...hingeMinima(rung, wraps).slice(0, MINIMA_PER_RUNG));
      }
      return seeds.sort((a, b) => a.residual - b.residual).slice(0, POLISH_CANDIDATES);
    },
  };
}
