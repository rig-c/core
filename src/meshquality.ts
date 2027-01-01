/**
 * Geometry measurements for mesh-quality-report/1 (docs/MESH_REDUCTION.md).
 * The entry validates the input and binds raster and skinning readers. The rows
 * measure the caller's declared bounds in part-local drawing pixels, y down.
 * Raster rows carry their own threshold and their drawing-pixel-to-texel grid.
 */
import { MeshError, MeshReductionError } from './mesh/geometry.ts';
import type { AlphaMask } from './mesh/mask.ts';
import { checkHullOrder, traceOutline, type MeshOutline } from './mesh/outline.ts';
import type { AllocationPlant } from './meshallocation/contract.ts';
import { allocationRows } from './meshquality/allocation-rows.ts';
import { nameOf } from './meshquality/attachment.ts';
import {
  MESH_QUALITY_REPORT_SPEC,
  type CandidateReport,
  type EffectiveSettings,
  type MeshCounts,
  type MeshMeasureInput,
  type MeshQualityReport,
  type Termination,
} from './meshquality/contract.ts';
import { checkLines } from './meshquality/line-validation.ts';
import { namedLineRows } from './meshquality/lines.ts';
import { outlineRows, rasterRows } from './meshquality/raster-rows.ts';
import { regionRows } from './meshquality/regions.ts';
import { compareRows, countsOf, measuredRow, sectionOf, unmeasuredRow, type Built, type RowSpec } from './meshquality/rows.ts';
import { triangleRows } from './meshquality/triangle-rows.ts';
import { validateInput, checkMotionAmplitude } from './meshquality/validation.ts';
import { artRastersOf, type ArtRasters, type StepRasters } from './meshrasters.ts';
import { skinningEchoOf, skinningResidual, sourceMeshDigest, type SkinningPlant } from './meshskinning.ts';
import { cropToSpineY } from './transform.ts';

export * from './meshquality/contract.ts';
export { lineDeviation, lineDeviationRows } from './meshquality/lines.ts';
export { BAND_CONTACT_TOLERANCE, closedPolygonCentres, edgeIsHeldByRegion, inClosedPolygon, type ScanlinePlant } from './meshquality/polygon.ts';
export { regionEdgeBound } from './meshquality/regions.ts';
export { writeMeshQualityReport } from './meshquality/write.ts';

function refuse(code: string, message: string): never {
  throw new MeshReductionError(code, message);
}

/** Shared by the measurement, reduction and motion comparison. */
export function validateMotionAmplitude(who: string, amplitude: unknown): void {
  checkMotionAmplitude(refuse, who, amplitude);
}

/** Shared by the measurement and reduction so they refuse a line in the same words. */
export function validateLines(who: string, field: string, lines: unknown, mesh: { points: ReadonlyArray<readonly [number, number]>; triangles: readonly number[]; hull: number }): void {
  checkLines(refuse, who, field, lines, mesh);
}

/**
 * Measure one mesh against the art its attachment draws and the bounds the
 * caller declared — §4's geometry rows, no motion. Throws a
 * `MeshReductionError` for an input §1 refuses; reports a source whose
 * triangles are not one closed loop rather than throwing, with `sourceCounts`
 * null and an `unsupported-topology` termination saying why (correction 3: a
 * count is never invented).
 */
export function measureMeshQuality(input: MeshMeasureInput): MeshQualityReport {
  validateInput(refuse, input);
  return measureValidated(input, artRastersOf(input.art), null, null);
}

/**
 * `measureMeshQuality` with a fault planted in its allocation rows (issue #1280, `AllocationPlant` in
 * `src/meshallocation.ts`) — the `mesh-quality` suite's negative controls, and with `omit-rows` the report without
 * those rows that the opt-out identity is held to. Internal, as `measureMeshQualityWith` is.
 */
export function measureMeshQualityPlanted(input: MeshMeasureInput, plant: AllocationPlant): MeshQualityReport {
  validateInput(refuse, input);
  return measureValidated(input, artRastersOf(input.art), null, plant);
}

/**
 * `measureMeshQuality` with a fault planted in the skinning residual or its report (issue #1294, `SkinningPlant` in
 * `src/meshskinning.ts`) — the `mesh-compare` suite's negative controls. Internal, as `measureMeshQualityWith` is.
 */
export function measureMeshQualitySkinningPlanted(input: MeshMeasureInput, plant: SkinningPlant): MeshQualityReport {
  validateInput(refuse, input);
  return measureValidated(input, artRastersOf(input.art), null, null, plant);
}

/**
 * `measureMeshQuality` over art rasters the caller already holds
 * (`src/meshrasters.ts`) — what `reduceMesh` calls for every measurement of
 * one call, so the quantities of the art alone are computed once per call
 * rather than once per step (issue #1240). The report is the one
 * `measureMeshQuality` returns for the same input, byte for byte; rasters
 * taken from another art are refused (`REDUCE_ART_RASTERS_MISMATCH`), never
 * read.
 *
 * Internal: it is on `rig-c/mesh` only because that entry re-exports this
 * module with `export *`, and a symbol that is merely exported is not promised
 * (RELEASING.md, *The import surface*).
 */
export function measureMeshQualityWith(input: MeshMeasureInput, rasters: ArtRasters): MeshQualityReport {
  validateInput(refuse, input);
  checkArtRasters(input, rasters);
  return measureValidated(input, rasters, null, null);
}

/**
 * `measureMeshQualityWith` carried from the last measurement the same
 * `StepRasters` made (`src/meshrasters.ts`, issue #1246) — what `reduceMesh`
 * calls for each step, so a step redraws only the triangles its removal
 * changed, redoes the distance transform only where the coverage flipped, and
 * reads the outline rows again only when the outline moved. The report is the
 * one `measureMeshQuality` returns for the same input, byte for byte; rasters
 * taken from another art are refused as `measureMeshQualityWith` refuses them.
 *
 * Internal, as `measureMeshQualityWith` is.
 */
export function measureMeshQualityStep(input: MeshMeasureInput, steps: StepRasters): MeshQualityReport {
  validateInput(refuse, input);
  checkArtRasters(input, steps.rasters);
  return measureValidated(input, steps.rasters, steps, null);
}

/**
 * Rasters are read only for the art they were taken from: the same mask
 * array, mask size, threshold and frame. The first field that differs is
 * refused by name, with the value the rasters were taken at and the value the
 * input requires.
 */
function checkArtRasters(input: MeshMeasureInput, rasters: ArtRasters): void {
  const want = input.art;
  const got = rasters.art;
  if (got === want) return;
  const who = `attachment ${nameOf(input.attachment)}`;
  const differs = (field: string, found: string, required: string): never =>
    refuse('REDUCE_ART_RASTERS_MISMATCH', `${who}: the art rasters were taken at ${field} ${found}; required ${field} ${required}, the input's — rasters are read only for the art they were taken from`);
  const size = (m: AlphaMask | undefined): string => (m === undefined ? 'undefined' : `${m.width}x${m.height}`);
  if (size(got.mask) !== size(want.mask)) differs('art.mask size', size(got.mask), size(want.mask));
  if (got.threshold !== want.threshold) differs('art.threshold', JSON.stringify(got.threshold), JSON.stringify(want.threshold));
  for (const field of ['pageScale', 'width', 'height'] as const) {
    if (got.frame?.[field] !== want.frame[field]) differs(`art.frame.${field}`, JSON.stringify(got.frame?.[field]), JSON.stringify(want.frame[field]));
  }
  if (got.mask.alpha !== want.mask.alpha) differs('art.mask.alpha', 'another array', 'the input\'s own array (the same object)');
}

/** The measurement proper, over an input `validateInput` accepted and rasters taken from its art. */
function measureValidated(input: MeshMeasureInput, rasters: ArtRasters, steps: StepRasters | null, plant: AllocationPlant | null, skinningPlant: SkinningPlant | null = null): MeshQualityReport {
  rasters.tally.uses++;
  const { attachment, source } = input;
  const effective = effectiveOf(input, skinningPlant);
  const report = (sourceCounts: MeshCounts | null, candidate: CandidateReport, termination: Termination | null): MeshQualityReport => ({
    spec: MESH_QUALITY_REPORT_SPEC,
    operation: 'measure',
    effective,
    poser: null,
    motionRequired: false,
    sourceCounts,
    reference: null,
    candidates: [candidate],
    termination,
  });

  // The outline the triangles state — or the reason there is none.
  const n = source.points.length;
  let outline: MeshOutline;
  try {
    outline = traceOutline(n, source.triangles);
    if (outline.hull !== source.hull) {
      throw new MeshError(`source.hull says ${source.hull} and the triangles' outline has ${outline.hull} vertices`);
    }
    checkHullOrder(outline, n);
  } catch (err) {
    if (!(err instanceof MeshError)) throw err;
    const detail = `attachment ${nameOf(attachment)}: ${err.message}; required one closed outline listed first, in order (traceOutline, checkHullOrder)`;
    return report(null, { id: input.id, counts: null, geometry: null, motion: null, accepted: false }, { reason: 'unsupported-topology', code: 'REDUCE_SOURCE_NOT_ONE_LOOP', detail });
  }

  const counts = countsOf(source, outline);
  const rows: Built[] = [];
  const hull = outline.walk.map((v) => source.points[v]);

  if (plant === 'mutates-input') {
    const tris = source.triangles;
    for (let t = 0; t + 2 < tris.length; t += 3) [tris[t + 1], tris[t + 2]] = [tris[t + 2], tris[t + 1]];
  }
  // Check the area band before distance searches. An overflowing hull can
  // produce NaN segment distances, for which subdivision cannot prune a branch.
  const world: number[] = [];
  for (const [x, y] of source.points) world.push(x, cropToSpineY(y, input.art.frame.height));
  rows.push(...triangleRows(refuse, input, world));

  // Read the reference before the optional allocation metrics so a bad
  // distance has the same refusal with or without a deviation target.
  rows.push(...outlineRows(input, outline, hull, rasters, steps));
  if (plant !== 'omit-rows') rows.push(...allocationRows(input, outline, rasters, steps, plant));
  if (input.skinning !== undefined || skinningPlant === 'row-when-unset') rows.push(skinningRow(input, rasters, skinningPlant));
  rows.push(...rasterRows(input, rasters, steps));
  rows.push(...namedLineRows(input));
  rows.push(...regionRows(input, outline, hull, rasters, steps));

  const ordered = rows.slice().sort((a, b) => compareRows(a.row, b.row));
  const geometry = sectionOf(ordered);
  const accepted = geometry.verdict === 'pass';
  return report(counts, { id: input.id, counts, geometry, motion: null, accepted }, null);
}

/**
 * `MQ_SKINNING_RESIDUAL` (issue #1294, `src/meshskinning.ts`): a geometry row in drawing px, required when
 * `skinning.maxResidual` is a number. `null` for the field reads `not-measurable` saying it was declared absent;
 * a refusal of the source or the envelope is a `refused` row whose reason opens with its code. The samples are §3's:
 * art pixel centres at `art.threshold` and the source hull's UVs.
 */
function skinningRow(input: MeshMeasureInput, rasters: ArtRasters, plant: SkinningPlant | null): Built {
  const { attachment, art } = input;
  const spec: RowSpec = { code: 'MQ_SKINNING_RESIDUAL', unit: 'px', region: null, attachment };
  const skinning = input.skinning;
  if (skinning === undefined || skinning === null) {
    const why =
      skinning === null
        ? `attachment ${nameOf(attachment)}: skinning is null — the residual is declared absent, so there is no source or envelope to measure against`
        : `attachment ${nameOf(attachment)}: skinning was not set`;
    return unmeasuredRow(spec, 'not-measurable', why, false);
  }
  const bound = skinning.maxResidual === null ? null : { op: '<=' as const, value: skinning.maxResidual };
  const reading = skinningResidual(
    {
      attachment,
      frame: art.frame,
      artBits: rasters.artBits(),
      maskWidth: art.mask.width,
      maskHeight: art.mask.height,
      minArtSamples: input.minArtSamples,
      threshold: art.threshold,
      candidate: input.source,
      skinning,
    },
    plant,
  );
  const sampling = { domain: `art pixel centres at alpha >= ${art.threshold} and the source's hull UVs, on the region UV square, carried by the source's and this mesh's UV triangles`, count: reading.samples };
  const artField = { threshold: art.threshold, connectivity: null, samples: reading.art };
  if (reading.state !== 'measured') {
    const built = unmeasuredRow(spec, reading.state, reading.reason, bound !== null);
    built.row.art = artField;
    built.row.sampling = sampling;
    return built;
  }
  const built = measuredRow(spec, reading.value, bound, reading.worst, true);
  built.row.art = artField;
  built.row.sampling = sampling;
  built.row.skinning = reading.detail;
  return built;
}

function effectiveOf(input: MeshMeasureInput, skinningPlant: SkinningPlant | null = null): EffectiveSettings {
  const { art } = input;
  return {
    preset: input.preset,
    attachments: [
      {
        attachment: input.attachment,
        threshold: art.threshold,
        // A measurement states the threshold it was taken at and claims nothing at any other (Thresholds).
        finalThreshold: art.threshold,
        frame: art.frame,
        maskSize: [art.mask.width, art.mask.height],
        minArtSamples: input.minArtSamples,
        regions: input.targets.regions.map((r) => ({ name: r.name, minArtSamples: input.regionArtSamples.find((f) => f.region === r.name)!.minArtSamples })),
      },
    ],
    sourceBounds: null,
    referenceArtFit: null,
    candidateArtFit: null,
    targets: input.targets,
    referenceHull: input.referenceHull,
    motionBounds: null,
    protect: input.protect,
    influences: input.influences,
    boneOrder: input.boneOrder,
    schedule: null,
    budget: null,
    ...(input.motionAmplitude === undefined ? {} : { motionAmplitude: input.motionAmplitude }),
    ...(input.skinning === undefined ? (skinningPlant === 'echo-when-unset' ? { skinning: null } : {}) : { skinning: skinningEchoOf(input.skinning) }),
    ...(input.lines === undefined ? {} : { lines: input.lines }),
    ...(input.lineSource === undefined ? {} : { lineSource: { id: input.lineSource.id, digest: sourceMeshDigest(input.lineSource.mesh) } }),
  };
}
