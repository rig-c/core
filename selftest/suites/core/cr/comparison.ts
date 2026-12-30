import { seededRandom } from '../../../support/seeded-draws.ts';
import { type OracleOptions } from '../../../../tools/pose_oracle.ts';
import { type CorePlant } from '../../../../src/core/index.ts';
import { type runCc } from '../cc.ts';

export function rawComparison({ ONE_SAMPLE, constraintCompare }: ReturnType<typeof runCc>) {
  // ===========================================================================
  // The raw entry (issue #966, step 3b of issue #380): full doubles, no grid.
  // The populations above re-run through `dump --raw` on both dumpers and
  // compared in ulps at tolerance 0 — the reading the render consumes — and
  // the raw walk (`src/core/raw.ts`) held against spine-core running the two
  // consumers' own recipes.
  // ===========================================================================
  const RAW_ONE: OracleOptions = { ...ONE_SAMPLE, raw: true };
  /** A population compared raw: how many read bit-exact, and the misses `explained` does not account for, the first three named. */
  const rawPopulation = (n: number, seed: number, make: (rnd: () => number) => { spine: string; model: string }, explained: (model: string) => boolean = () => false, options: OracleOptions = RAW_ONE, plant: CorePlant = {}): { exact: number; explainedMisses: number; unexplained: string[] } => {
    const rnd = seededRandom(seed);
    let exact = 0;
    let explainedMisses = 0;
    const unexplained: string[] = [];
    for (let i = 0; i < n; i++) {
      const pair = make(rnd);
      const c = constraintCompare(pair, options, plant);
      if (c.identical) exact++;
      else if (explained(pair.model)) explainedMisses++;
      else if (unexplained.length < 3) unexplained.push(`probe ${i}: ${c.first}`);
    }
    return { exact, explainedMisses, unexplained };
  };

  return { RAW_ONE, rawPopulation };
}
