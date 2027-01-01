import type { MeshOutline } from '../mesh/outline.ts';
import type { AttachmentRef, EvidenceSection, MeasureRow, MeshCounts, RasterSensitivity, SourceMesh, WorstSample } from './contract.ts';

// ---------------------------------------------------------------------------
// rows
// ---------------------------------------------------------------------------

/** A row as it is being built: the report's row, and whether the caller's declared contract requires it (P6). */
export interface Built {
  row: MeasureRow;
  required: boolean;
}

function nearBoundOf(value: number | null, bound: MeasureRow['bound'], increment: number): RasterSensitivity['nearBound'] {
  if (value === null || bound === null) return 'clear';
  const gap = Math.abs(value - bound.value);
  if (gap === 0) return 'at-bound';
  return gap <= increment ? 'within-increment' : 'clear';
}

/** Pass or fail against an inclusive bound — equality passes. */
export function judged(value: number, bound: { op: '<=' | '>='; value: number }): 'pass' | 'fail' {
  return (bound.op === '<=' ? value <= bound.value : value >= bound.value) ? 'pass' : 'fail';
}

export const NOTHING_WORSE: WorstSample = { at: {} };

export interface RowSpec {
  code: string;
  region: string | null;
  unit: MeasureRow['unit'];
  attachment: AttachmentRef;
}

export function measuredRow(spec: RowSpec, value: number, bound: MeasureRow['bound'], worst: WorstSample, required: boolean): Built {
  return {
    row: {
      code: spec.code,
      object: { attachment: spec.attachment, region: spec.region },
      state: bound === null ? 'undeclared' : judged(value, bound),
      value,
      bound,
      unit: spec.unit,
      worst,
      reason: null,
    },
    required: required && bound !== null,
  };
}

export function unmeasuredRow(spec: RowSpec, state: 'refused' | 'not-measurable', reason: string, required: boolean): Built {
  return {
    row: { code: spec.code, object: { attachment: spec.attachment, region: spec.region }, state, value: null, bound: null, unit: spec.unit, worst: null, reason },
    required,
  };
}

/** The raster fields of a row: its art, and the grid and increment its value is quantised on (correction 2). */
export function withRaster(built: Built, art: NonNullable<MeasureRow['art']>, grid: RasterSensitivity['grid'], increment: number): Built {
  const row = built.row;
  row.art = art;
  row.raster = {
    grid,
    spatialQuantum: 1 / grid.pageScale,
    valueIncrement: increment,
    nearBound: nearBoundOf(row.value, row.bound, increment),
  };
  return built;
}

/** Row order (§2): code, then region (the attachment's own row first), then the gated fill before the labelled legacy one. */
export function compareRows(a: MeasureRow, b: MeasureRow): number {
  if (a.code !== b.code) return a.code < b.code ? -1 : 1;
  const ra = a.object.region;
  const rb = b.object.region;
  if (ra !== rb) {
    if (ra === null) return -1;
    if (rb === null) return 1;
    return ra < rb ? -1 : 1;
  }
  const ca = a.art?.connectivity ?? 0;
  const cb = b.art?.connectivity ?? 0;
  return cb - ca;
}

/** What one source states about itself: hull and interior from the outline, bindings from the weights. */
export function countsOf(source: SourceMesh, outline: MeshOutline): MeshCounts {
  const bindings = source.weights === null ? 0 : source.weights.reduce((s, v) => s + v.length, 0);
  const maxInfluences = source.weights === null ? 0 : source.weights.reduce((m, v) => Math.max(m, v.length), 0);
  return {
    boundaryVertices: outline.hull,
    interiorVertices: source.points.length - outline.hull,
    triangles: source.triangles.length / 3,
    bindings,
    maxInfluences,
  };
}

/**
 * The section's figures and verdict (§2, P6): `measured` is pass + fail; the
 * verdict is `fail` when a required row failed, `pass` only when every required
 * row passed and at least one row did, and `not-measured` otherwise — which is
 * what a required row that could not be measured, or was refused, leaves.
 */
export function sectionOf(built: readonly Built[]): EvidenceSection {
  const summary = { pass: 0, fail: 0, undeclared: 0, refused: 0, notMeasurable: 0, measured: 0 };
  for (const { row } of built) {
    if (row.state === 'pass') summary.pass++;
    else if (row.state === 'fail') summary.fail++;
    else if (row.state === 'undeclared') summary.undeclared++;
    else if (row.state === 'refused') summary.refused++;
    else summary.notMeasurable++;
  }
  summary.measured = summary.pass + summary.fail;
  const required = built.filter((b) => b.required);
  let verdict: EvidenceSection['verdict'];
  if (required.some((b) => b.row.state === 'fail')) verdict = 'fail';
  else if (required.every((b) => b.row.state === 'pass') && summary.pass > 0) verdict = 'pass';
  else verdict = 'not-measured';
  return { rows: built.map((b) => b.row), summary, verdict };
}
