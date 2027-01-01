import type { ArtRasters, StepRasters } from '../meshrasters.ts';
import type { MeasureRow } from '../meshquality/contract/evidence.ts';
import type { AttachmentRef, NamedLine, SourceMesh } from '../meshquality/contract/geometry.ts';
import type { MeshMeasureInput } from '../meshquality/contract/inputs.ts';
import type { MeshQualityReport } from '../meshquality/contract/report.ts';
import { skinningOfResult, type SkinningReaders } from './skinning.ts';
import type { Run } from './state.ts';
import { amplitudeOf } from './targets.ts';

export type ReadQuality = (input: MeshMeasureInput, rasters: ArtRasters, steps: StepRasters | null) => MeshQualityReport;

export interface ReductionReaders {
  quality: ReadQuality;
  lineDeviationRows: (attachment: AttachmentRef, lines: readonly NamedLine[], reference: SourceMesh['points'], keptAt: (v: number) => number | null) => MeasureRow[];
  skinning: SkinningReaders;
}

/**
 * A measurement of a canonical mesh against the result's full contract. `final` marks the result's own measurement —
 * the one whose rows the report carries, and the only one handed the input's `motionAmplitude` (`amplitudeOf`).
 */
export function measureAgainstTargets(read: ReadQuality, run: Run, mesh: SourceMesh, id: string, final = false): MeshQualityReport {
  const { input } = run;
  const targets = input.targets;
  const measureInput: MeshMeasureInput = {
    id,
    attachment: input.attachment,
    art: input.art,
    source: mesh,
    targets: { artFit: targets.artFit, maxBoundaryDeviation: targets.maxBoundaryDeviation, ...(targets.minAngle === undefined ? {} : { minAngle: targets.minAngle }), regions: targets.regions },
    referenceHull: run.sourceHull,
    minArtSamples: input.minArtSamples,
    regionArtSamples: input.regionArtSamples,
    protect: input.protect,
    influences: input.influences,
    boneOrder: input.boneOrder,
    preset: input.preset,
    ...amplitudeOf(run.input, run.plant, final),
    ...(final ? skinningOfResult(run) : {}),
    // Issue #1326: the result's own measurement carries the line rows; every step reads them beside it (`lineRowsOf`).
    ...(final && input.lines !== undefined ? { lines: input.lines, lineSource: { id: 'source', mesh: input.source } } : {}),
  };
  return read(measureInput, run.rasters, run.stepRasters);
}

/**
 * The rows of the touched lines on the chain the operation leaves — the measurement's own rows (`lineDeviationRows`),
 * over the source's points by source index: a line vertex is kept when it is alive and not removed by the operation.
 */
export function lineRowsOf(read: ReductionReaders['lineDeviationRows'], run: Run, vertices: readonly number[], touched: readonly number[]): MeasureRow[] {
  const { work } = run;
  const gone = new Set(vertices);
  return read(
    run.input.attachment,
    touched.map((li) => run.lines!.lines[li]),
    run.input.source.points,
    (v) => (work.alive[v] && !gone.has(v) ? v : null),
  );
}
