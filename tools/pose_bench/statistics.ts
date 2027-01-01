// ---------------------------------------------------------------------------
// Statistics & Paired AB / ABAB Runner
// ---------------------------------------------------------------------------

export interface StageStats {
  p50: number;
  p95: number;
  mean: number;
  iqr: number;
}

export interface PairedStageRow {
  stage: string;
  armA: StageStats;
  armB: StageStats;
  delta: StageStats;
  pctP50: number;
}

export function percentile(values: readonly number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function computeStats(values: readonly number[]): StageStats {
  if (values.length === 0) return { p50: 0, p95: 0, mean: 0, iqr: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const p50 = percentile(sorted, 0.5);
  const p95 = percentile(sorted, 0.95);
  const p25 = percentile(sorted, 0.25);
  const p75 = percentile(sorted, 0.75);
  let sum = 0;
  for (let i = 0; i < sorted.length; i++) sum += sorted[i];
  return { p50, p95, mean: sum / sorted.length, iqr: p75 - p25 };
}

export function buildPairedRows<S extends string>(
  stages: readonly S[],
  seriesA: Record<S, number[]>,
  seriesB: Record<S, number[]>,
): PairedStageRow[] {
  return stages.map((stage) => {
    const a = seriesA[stage];
    const b = seriesB[stage];
    const diffs = a.map((va, i) => b[i] - va);
    const armA = computeStats(a);
    const armB = computeStats(b);
    const delta = computeStats(diffs);
    const pctP50 = armA.p50 === 0 ? 0 : (delta.p50 / armA.p50) * 100;
    return { stage, armA, armB, delta, pctP50 };
  });
}
