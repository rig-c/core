import { ORACLE_GRID, type Num } from './document.ts';

/** The distance between two doubles in units in the last place — 0 for equal values (`0` and `-0` included), the count of representable doubles between them otherwise. */
export function ulpDistance(a: number, b: number): number {
  if (a === b) return 0;
  const f = new Float64Array(2);
  const i = new BigInt64Array(f.buffer);
  f[0] = a;
  f[1] = b;
  // Map the sign-magnitude bit patterns onto one ordered integer line.
  const ordered = (x: bigint): bigint => (x < 0n ? -(x & 0x7fffffffffffffffn) : x);
  const d = ordered(i[0]) - ordered(i[1]);
  return Number(d < 0n ? -d : d);
}

/** Integer millionths — the grid every number was rounded to. */
const units = (v: number): number => Math.round(v * ORACLE_GRID);

/**
 * How two numbers are measured apart: on the grid, in integer millionths; on
 * two raw documents (issue #966), in ulps (`ulpDistance`), with every
 * tolerance 0. Each comparison passes its metric to every row.
 */
export interface Metric {
  raw: boolean;
  delta: (a: number, b: number) => number;
  fmt: (d: number) => string;
  /** What a tolerance in the document's units is multiplied by to read in the metric's. */
  scale: number;
}
export const GRID_METRIC: Metric = { raw: false, delta: (a, b) => Math.abs(units(a) - units(b)), fmt: (u) => (u / ORACLE_GRID).toFixed(6), scale: ORACLE_GRID };
export const RAW_METRIC: Metric = { raw: true, delta: ulpDistance, fmt: (u) => `${u} ulp`, scale: 1 };

export function numDelta(metric: Metric, a: Num, b: Num): number | 'nonfinite' {
  if (a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b)) return 'nonfinite';
  if (a === b) return 0;
  const delta = metric.delta(a, b);
  return Number.isFinite(delta) ? delta : 'nonfinite';
}
