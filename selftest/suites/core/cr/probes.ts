import { compareDumps, dumpSkeleton, loadOracleData, type OracleOptions, coreDump } from '../../../../tools/pose_oracle.ts';
import { readModel, type CorePlant } from '../../../../src/core/index.ts';
import { type CoreConstraintRecord, type CoreTransformRecord } from '../../../../src/core/constraints.ts';

// ===========================================================================
// The raw populations (issue #993): every population-style control of this
// suite compared on the r6 grid, read again through `dump --raw` on both
// dumpers at tolerance 0 — the reading #984, #989 and #991 each needed a
// population for, where a 1–2 ulp mix cannot show on the grid. A population
// whose generator is inline in its grid control is drawn again here from the
// same seed in the same order, and held to the models that control kept
// (`drewTheSame`), so a copy that no longer draws the same rigs is a named
// failure rather than a different population read in silence. Each reading
// carries a plant only the raw reading sees.
// ===========================================================================
/** A redrawn population's models against the models its grid control kept: the redrawn run must sit, in order, inside the kept one. */
export const drewTheSame = (kept: readonly string[], mine: readonly string[], what: string): string | null => {
  if (mine.length === 0) return `${what}: the copy drew nothing`;
  const at = kept.indexOf(mine[0]);
  if (at < 0) return `${what}: the copy's first rig is none its grid control drew — the copy has drifted from the generator`;
  const k = mine.findIndex((m, j) => kept[at + j] !== m);
  return k < 0 ? null : `${what}: the copy's rig ${k} is not its grid control's — the copy has drifted from the generator`;
};
/** One unit in the last place away from zero (0 to the smallest subnormal). */
export const ulpOut = (v: number): number => {
  if (v === 0) return Number.MIN_VALUE;
  const f = new Float64Array([v]);
  const i = new BigInt64Array(f.buffer);
  i[0] += 1n;
  return f[0];
};
/** Planted: every mix a record carries moved one ulp away from zero — ik, transform, path and slider. */
export const MIX_ULP: CorePlant = {
  constraints: (records) => records.map((r): CoreConstraintRecord => {
    if (r.kind === 'ik' || r.kind === 'slider') return { ...r, mix: ulpOut(r.mix) };
    if (r.kind === 'path') return { ...r, mixRotate: ulpOut(r.mixRotate), mixX: ulpOut(r.mixX), mixY: ulpOut(r.mixY) };
    if (r.kind === 'transform') return { ...r, mixes: Object.fromEntries(Object.entries(r.mixes).map(([k, m]) => [k, ulpOut(m)])) as CoreTransformRecord['mixes'] };
    return r;
  }),
};
/** A path pair compared raw — through the same two dumpers as `pathCompare`, without adding its model to CP11's census. */
export const pathExact = (pair: { spine: string; model: string }, options: OracleOptions, plant: CorePlant = {}): { exact: boolean; first: string } => {
  const c = compareDumps(dumpSkeleton(loadOracleData(pair.spine, '', 'the raw path probe'), { ...options, raw: true }), coreDump(readModel(pair.model, 'the raw path probe'), { ...options, raw: true }, plant), { xy: 0, m: 0 });
  return { exact: c.identical, first: c.first ?? '' };
};
/** How many of the first `n` pairs a plant turns red. */
export const PLANT_PREFIX = 40;
