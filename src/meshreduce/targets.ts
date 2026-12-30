import type { ArtFitBounds, MeasureRow, MeshQualityReport, MeshReductionInput, MotionAmplitude } from '../meshquality.ts';
import type { ReductionPlant } from './state.ts';

/**
 * Whether `fit` declares the bound of an art row absent (issue #1254): the
 * 8-connected `MQ_OVERSHOOT` under `maxOvershoot: null`, `MQ_UNDERCUT` under
 * `maxUndercut: null`. Such a row is `undeclared` when measured and is never
 * required — not for admission, not for a step, not when it could not be
 * measured. Every other row answers false.
 */
export function artBoundAbsent(fit: ArtFitBounds, row: MeasureRow): boolean {
  if (row.code === 'MQ_OVERSHOOT') return fit.maxOvershoot === null;
  if (row.code === 'MQ_UNDERCUT') return fit.maxUndercut === null;
  return false;
}

/**
 * Issue #1287: what one measurement of a reduction is handed as `motionAmplitude` — the input's, on the result's own
 * measurement (`final`) only. The admission, every refinement and removal step and the post-pass are measured without
 * it: no row it adds is read by a step (both are `undeclared`, so `firstBlockingRow` never names one) and no report
 * carries those measurements' rows, so carrying it there would buy nothing and cost Δ's own silhouette search at every
 * step (docs/MESH_REDUCTION.md §8, *Stage B — the amplitude on a reduction*, measured). A field left out is passed as
 * left out and `null` as `null`, so the rows' reasons say which.
 */
export function amplitudeOf(input: MeshReductionInput, plant: ReductionPlant | null, final: boolean): { motionAmplitude?: MotionAmplitude | null } {
  const amplitude = input.motionAmplitude;
  if (!final && plant !== 'amplitude-every-measurement' && plant !== 'amplitude-gates-steps') return {};
  if (plant === 'amplitude-not-carried') return {};
  if (plant === 'amplitude-invented' && (amplitude === undefined || amplitude === null)) {
    const bones = [...new Set((input.source.weights ?? []).flatMap((v) => v.map((b) => b.bone)))].sort();
    const pairs: Array<{ bones: [string, string]; theta: number }> = [];
    for (let i = 0; i < bones.length; i++) for (let j = i + 1; j < bones.length; j++) pairs.push({ bones: [bones[i], bones[j]], theta: 1 });
    return { motionAmplitude: { tracks: [{ track: 'invented', pairs, epsilon: 1 }], gradation: 0 } };
  }
  if (plant === 'null-read-as-left-out' && amplitude === null) return {};
  return amplitude === undefined ? {} : { motionAmplitude: amplitude };
}

/** The order constraints are named in when several fail on one step: structure, then shape, then art, then density. */
const BLOCKING_ORDER = ['MQ_ORIENTATION', 'MQ_DEGENERATE', 'MQ_BOUNDARY_DEVIATION', 'MQ_LINE_DEVIATION', 'MQ_COVERAGE', 'MQ_OVERSHOOT', 'MQ_UNDERCUT', 'MQ_MIN_ANGLE', 'MQ_MAX_EDGE', 'MQ_TRANSITION'];

export function rowName(row: MeasureRow): string {
  const region = row.object.region !== null ? `[${row.object.region}]` : row.object.line === undefined ? '' : `[line ${row.object.line}]`;
  if (row.state === 'fail') return `${row.code}${region}: ${row.value} against ${row.bound!.op} ${row.bound!.value}`;
  return `${row.code}${region}: ${row.state} — ${row.reason ?? ''}`;
}

/**
 * The first required row that is not `pass`, in `BLOCKING_ORDER`, or null when
 * every one passes. A row is required exactly when its bound is declared — an
 * art bound declared `null` is not (`artBoundAbsent`, issue #1254); the
 * overshoot row gated is the 8-connected one (P12).
 */
export function firstBlockingRow(report: MeshQualityReport, artFit: ArtFitBounds, lineRows: readonly MeasureRow[] = []): MeasureRow | null {
  // Issue #1326: a step's line rows are read beside the measurement's (`lineRowsOf`), never by it — the rows of the lines
  // the step touches; every other line's row is unchanged and passed when its last step was taken.
  const measured = report.candidates[0]?.geometry?.rows ?? [];
  const rows = lineRows.length === 0 ? measured : [...measured, ...lineRows];
  const required = (r: MeasureRow): boolean => {
    if (artBoundAbsent(artFit, r)) return false;
    if (r.code === 'MQ_OVERSHOOT') return r.art?.connectivity === 8;
    if (r.code === 'MQ_MIN_ANGLE') return r.bound !== null;
    if (r.code === 'MQ_HOLES' || r.code === 'MQ_ISLANDS' || r.code === 'MQ_TRACE_DEVIATION' || r.code === 'MQ_FILL_DISTANCE') return false;
    return true;
  };
  for (const code of BLOCKING_ORDER) {
    const hit = rows.find((r) => r.code === code && required(r) && r.state !== 'pass');
    if (hit !== undefined) return hit;
  }
  return null;
}
