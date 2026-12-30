import { hypot2 } from '../numeric.ts';

/** One key, with the caller owning the grid and the unrounded peak. */
export interface Samples {
  setup: readonly number[];
  count: number;
  offsets: number[];
  round: (value: number) => number;
  widen: (value: number) => number;
  enveloped: boolean;
}

/** The explanation travels with the arithmetic that produced the offsets. */
export interface ModelReading {
  stated: string;
  formula: string;
  derived: string[];
  identity: boolean;
  identitySpelling: string;
  sampledTo: string;
}

/** Keep the first vertex on ties, including an explicitly stated identity. */
export function largestOffset(
  offsets: readonly number[], round: Samples['round'],
  finite: (value: number, field: string, where: string) => number, where: string,
) {
  let maxOffset = 0;
  let maxOffsetVertex = 0;
  for (let v = 0; v < offsets.length / 2; v++) {
    const m = hypot2(offsets[2 * v], offsets[2 * v + 1]);
    if (m > maxOffset) {
      maxOffset = m;
      maxOffsetVertex = v;
    }
  }
  return { maxOffset: finite(round(maxOffset), 'maxOffset', where), maxOffsetVertex };
}
