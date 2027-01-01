/**
 * Mesh quality, measured without posing anything — the geometry half of the
 * contract in docs/MESH_REDUCTION.md (issue #1221, stage B1: issue #1224).
 *
 * One operation lives here today, `measureMeshQuality`: a mesh, the art one
 * attachment draws, and the bounds the caller declared, measured into one
 * `mesh-quality-report/1` document (`writeMeshQualityReport` writes its text).
 * The shared types live in meshquality/contract.ts, including the ones
 * only the reduction (`reduceMesh`, stage B2, in `src/meshreduce.ts`) and the
 * motion comparison (stage C) fill, so that those stages build on one set of
 * types rather than restating them.
 *
 * ## What it is for
 *
 * An agent that cannot see a mesh cannot tell a mesh that drops art from one
 * that does not, a spanned hole from overshoot, or a sliver from a fold. Each of
 * those is a row here with its value, where the worst value was taken, the bound
 * the caller declared, and a state that keeps "measured and failed" apart from
 * "nothing was declared" and from "could not be measured". The five states are
 * §2's; nothing folds one into another, and an informational row never counts
 * towards a pass.
 *
 * ## What it never does
 *
 * - **Invent a bound.** A row whose bound the caller did not declare is
 *   `undeclared`: measured, reported, and out of the pass count. The two rows
 *   with a bound of their own — `MQ_ORIENTATION` and `MQ_DEGENERATE`, both 0 —
 *   take it from the input's own definition (`SourceMesh.triangles` is
 *   counter-clockwise in Spine world, and a triangle whose sign the A39 band
 *   cannot read cannot be shown to be), not from a guess.
 * - **Exchange thresholds.** Every raster row records the threshold it was
 *   taken at (`MeasureRow.art.threshold`); a measurement claims nothing at any
 *   other.
 * - **Change the legacy fit.** `measureAuthoredMeshFit` (`src/mesh.ts`) keeps
 *   its 4-connected fill for every existing caller (its `connectivity: 8`,
 *   issue #1262, is the fill the rows read). The rows here fill with the
 *   tracer's 8-connected background flood over all art (P12), and where the two
 *   fills differ — a diagonal pinch — both labelled results are rows.
 * - **Pose, or link the runtime.** Pure: no clock, no randomness, no network,
 *   no spine-core, nothing from the compiler.
 *
 * ## Coordinates
 *
 * Every caller distance is in the drawing's part-local pixels, y down (P3). The
 * mask is read on its own grid — the plate's pixels, or a `scale:` page's
 * texels — so a point is carried to the grid as `px × pageScale`, and a raster
 * distance comes back as `texels / pageScale`. A pixel named in a `worst` is a
 * cell of the mask's grid, `[x, y]`, y down. Orientation is read in Spine world,
 * through `cropToSpineY` (`src/transform.ts`), the one place that conversion
 * lives.
 *
 * ⚠️ `src/mesh.ts` re-exports this module and this module imports helpers from
 * it, which is an import cycle. It is safe only because nothing at the top
 * level of either reads the other's bindings: every use is inside a function.
 * `MeshReductionError` is defined in `src/mesh.ts` for exactly that reason.
 */
import { areaBand, triangleAreas } from './areaband.ts';
import {
  MeshError,
  MeshReductionError,
  checkHullOrder,
  distanceToSegment,
  findSelfIntersection,
  meshEdges,
  r6,
  segmentsMeet,
  traceOutline,
  type AlphaMask,
  type MeshOutline,
} from './mesh.ts';
import {
  allocationContrast,
  boundaryNecessityOnce,
  deformLoad,
  gradeMax,
  minAngleP10,
  type AllocationArt,
  type AllocationPlant,
} from './meshallocation.ts';
import {
  MESH_QUALITY_REPORT_SPEC,
  type AllocationDetail,
  type AttachmentRef,
  type CandidateReport,
  type EffectiveSettings,
  type MeasureRow,
  type MeshCounts,
  type MeshMeasureInput,
  type MeshQualityReport,
  type NamedLine,
  type RefinementRegion,
  type Termination,
  type WorstSample,
} from './meshquality/contract.ts';
import { coverageOf } from './meshquality/coverage.ts';
import { hausdorff } from './meshquality/hausdorff.ts';
import { hausdorffCarried, pointKey } from './meshquality/outline.ts';
import { closedPolygonCentres, heldDistance, inClosedPolygon, segmentLeavesPolygon, segmentMeetsPolygon, type Pt } from './meshquality/polygon.ts';
import {
  NOTHING_WORSE,
  compareRows,
  countsOf,
  judged,
  measuredRow,
  sectionOf,
  unmeasuredRow,
  withRaster,
  type Built,
  type RowSpec,
} from './meshquality/rows.ts';
import { artRastersOf, type ArtRasters, type RegionEdgeReading, type StepRasters } from './meshrasters.ts';
import { skinningEchoOf, skinningResidual, sourceMeshDigest, validateSkinning, type SkinningPlant } from './meshskinning.ts';
import { hypot2 } from './numeric.ts';
import { cropToSpineY } from './transform.ts';

export * from './meshquality/contract.ts';
export { BAND_CONTACT_TOLERANCE, closedPolygonCentres, edgeIsHeldByRegion, inClosedPolygon, type ScanlinePlant } from './meshquality/polygon.ts';
export { writeMeshQualityReport } from './meshquality/write.ts';

// ---------------------------------------------------------------------------
// fixed tolerances
// ---------------------------------------------------------------------------

/** A22's slack on a region UV (`src/assertions/bodies/a22.ts`): outside 0..1 by more than this is refused. */
const UV_RANGE_SLACK = 1e-6;

// ---------------------------------------------------------------------------
// refusals
// ---------------------------------------------------------------------------

/** `skin/slot/attachment`, the way every message names the attachment. */
function nameOf(ref: AttachmentRef): string {
  return `${ref.skin ?? '(no skin)'}/${ref.slot}/${ref.attachment}`;
}

function refuse(code: string, message: string): never {
  throw new MeshReductionError(code, message);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPoint(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length === 2 && isFiniteNumber(value[0]) && isFiniteNumber(value[1]);
}

/** A field that has to be present: `undefined` is a refusal naming it. */
function present(owner: string, field: string, value: unknown, required: string): void {
  if (value === undefined) refuse('REDUCE_INPUT_MISSING', `${owner}: ${field} is missing; required ${required} — no field has a default`);
}

/**
 * Everything §1 refuses before a pixel is read, by code. The order is the order
 * a fix has to happen in: the attachment's identity, then the art, then the
 * mesh, then the bounds.
 */
function validateInput(input: MeshMeasureInput): void {
  if (!isObject(input)) refuse('REDUCE_INPUT_MISSING', `the input is ${JSON.stringify(input)}; required a MeshMeasureInput object`);
  const ref = input.attachment;
  if (!isObject(ref) || typeof ref.slot !== 'string' || ref.slot === '' || typeof ref.attachment !== 'string' || ref.attachment === '' || !(ref.skin === null || typeof ref.skin === 'string')) {
    refuse('REDUCE_INPUT_MISSING', `attachment is ${JSON.stringify(ref)}; required { skin: string | null, slot: string, attachment: string } with a slot and an attachment name`);
  }
  const who = `attachment ${nameOf(ref)}`;
  if (typeof input.id !== 'string' || input.id === '') refuse('REDUCE_INPUT_MISSING', `${who}: id is ${JSON.stringify(input.id)}; required a non-empty string naming the mesh measured`);

  // The art.
  const art = input.art;
  present(who, 'art', art, '{ mask, threshold, frame }');
  if (!isObject(art)) refuse('REDUCE_INPUT_MISSING', `${who}: art is ${JSON.stringify(art)}; required { mask, threshold, frame }`);
  present(who, 'art.threshold', art.threshold, 'a whole number in 1..255');
  if (!Number.isInteger(art.threshold) || art.threshold < 1 || art.threshold > 255) {
    refuse('REDUCE_THRESHOLD_RANGE', `${who}: art.threshold is ${JSON.stringify(art.threshold)}; required a whole number in 1..255 (art is alpha >= threshold)`);
  }
  const frame = art.frame;
  present(who, 'art.frame', frame, '{ space, width, height, pageScale, conversion }');
  if (!isObject(frame)) refuse('REDUCE_INPUT_MISSING', `${who}: art.frame is ${JSON.stringify(frame)}; required { space, width, height, pageScale, conversion }`);
  if (frame.space !== 'part-local-drawing-px-y-down') refuse('REDUCE_INPUT_MISSING', `${who}: art.frame.space is ${JSON.stringify(frame.space)}; required "part-local-drawing-px-y-down"`);
  if (frame.conversion !== 'texels = px * pageScale') refuse('REDUCE_INPUT_MISSING', `${who}: art.frame.conversion is ${JSON.stringify(frame.conversion)}; required "texels = px * pageScale"`);
  for (const field of ['width', 'height', 'pageScale'] as const) {
    const v = frame[field];
    if (!isFiniteNumber(v) || v <= 0) refuse('REDUCE_INPUT_MISSING', `${who}: art.frame.${field} is ${JSON.stringify(v)}; required a finite number above 0`);
  }
  const mask = art.mask;
  present(who, 'art.mask', mask, '{ width, height, alpha }');
  if (!isObject(mask) || !(mask.alpha instanceof Uint8Array)) refuse('REDUCE_INPUT_MISSING', `${who}: art.mask is not { width, height, alpha: Uint8Array }; required an AlphaMask`);
  if (!Number.isInteger(mask.width) || !Number.isInteger(mask.height) || mask.width < 1 || mask.height < 1) {
    refuse('REDUCE_MASK_SIZE', `${who}: the mask is ${mask.width}x${mask.height}; required whole dimensions of at least 1x1`);
  }
  if (mask.alpha.length !== mask.width * mask.height) {
    refuse('REDUCE_MASK_SIZE', `${who}: the mask holds ${mask.alpha.length} bytes for ${mask.width}x${mask.height}; required width × height = ${mask.width * mask.height}`);
  }
  // Correction 1: the mask has to be THIS attachment's — its grid is the frame's, by the stated scale.
  const wantW = r6(frame.width * frame.pageScale);
  const wantH = r6(frame.height * frame.pageScale);
  if (mask.width !== wantW || mask.height !== wantH) {
    refuse(
      'REDUCE_MASK_SIZE',
      `${who}: the mask is ${mask.width}x${mask.height} and the frame is ${frame.width}x${frame.height} px at pageScale ${frame.pageScale}; ` +
        `required a ${wantW}x${wantH} mask (frame × pageScale) — a mask is one attachment's and is never shared with another of a different size`,
    );
  }

  // The mesh.
  const src = input.source;
  present(who, 'source', src, '{ points, uvs, triangles, hull, weights }');
  if (!isObject(src) || !Array.isArray(src.points) || !Array.isArray(src.uvs) || !Array.isArray(src.triangles)) {
    refuse('REDUCE_INPUT_MISSING', `${who}: source is not { points, uvs, triangles, hull, weights } with three arrays`);
  }
  // Read every index, including holes, without allocating an entry pair per coordinate on every step.
  for (let i = 0; i < src.points.length; i++) {
    const p = src.points[i];
    if (!isPoint(p)) refuse('REDUCE_INPUT_MISSING', `${who}: source.points[${i}] is ${JSON.stringify(p)}; required a pair of finite numbers`);
  }
  if (src.uvs.length !== 2 * src.points.length) {
    refuse('REDUCE_INPUT_MISSING', `${who}: source.uvs holds ${src.uvs.length} numbers for ${src.points.length} points; required one u, v pair per point (${2 * src.points.length})`);
  }
  for (let i = 0; i < src.uvs.length; i++) {
    const u = src.uvs[i];
    if (!isFiniteNumber(u) || u < -UV_RANGE_SLACK || u > 1 + UV_RANGE_SLACK) {
      refuse('REDUCE_UV_RANGE', `${who}: source.uvs[${i}] (vertex ${Math.floor(i / 2)}, ${i % 2 === 0 ? 'u' : 'v'}) is ${u}; required 0..1 within ${UV_RANGE_SLACK} (A22)`);
    }
  }
  if (!Number.isInteger(src.hull)) refuse('REDUCE_INPUT_MISSING', `${who}: source.hull is ${JSON.stringify(src.hull)}; required the whole number of hull vertices`);
  if (src.weights !== null) {
    if (!Array.isArray(src.weights) || src.weights.length !== src.points.length) {
      refuse('REDUCE_INPUT_MISSING', `${who}: source.weights is not one binding list per point (${src.points.length}); required that, or null for an unweighted mesh`);
    }
    for (let i = 0; i < src.weights.length; i++) {
      const vertex = src.weights[i];
      if (!Array.isArray(vertex) || vertex.findIndex((b) => !isObject(b) || typeof b.bone !== 'string' || !isFiniteNumber(b.weight)) !== -1) {
        refuse('REDUCE_INPUT_MISSING', `${who}: source.weights[${i}] is not a list of { bone, weight }; required that`);
      }
    }
  }

  // The bounds.
  const targets = input.targets;
  present(who, 'targets', targets, '{ artFit, maxBoundaryDeviation, regions }');
  if (!isObject(targets)) refuse('REDUCE_INPUT_MISSING', `${who}: targets is ${JSON.stringify(targets)}; required { artFit, maxBoundaryDeviation, regions }`);
  present(who, 'targets.artFit', targets.artFit, 'an ArtFitBounds or null');
  if (targets.artFit !== null) {
    const fit = targets.artFit;
    const coverage = fit.minCoverage;
    if (!isFiniteNumber(coverage) || coverage < 0 || coverage > 1) refuse('REDUCE_INPUT_MISSING', `${who}: targets.artFit.minCoverage is ${JSON.stringify(coverage)}; required a fraction in 0..1`);
    for (const field of ['maxOvershoot', 'maxUndercut'] as const) {
      const v = fit[field];
      if (v !== null && (!isFiniteNumber(v) || v < 0)) refuse('REDUCE_INPUT_MISSING', `${who}: targets.artFit.${field} is ${JSON.stringify(v)}; required a finite number of px, 0 or more, or null (declared absent: measured, reported undeclared)`);
    }
  }
  present(who, 'targets.maxBoundaryDeviation', targets.maxBoundaryDeviation, 'a number of px or null');
  if (targets.maxBoundaryDeviation !== null && (!isFiniteNumber(targets.maxBoundaryDeviation) || targets.maxBoundaryDeviation < 0)) {
    refuse('REDUCE_INPUT_MISSING', `${who}: targets.maxBoundaryDeviation is ${JSON.stringify(targets.maxBoundaryDeviation)}; required a finite number of px, 0 or more, or null`);
  }
  if (targets.minAngle !== undefined && (!isFiniteNumber(targets.minAngle) || targets.minAngle < 0)) {
    refuse('REDUCE_INPUT_MISSING', `${who}: targets.minAngle is ${JSON.stringify(targets.minAngle)}; required a finite number of degrees, 0 or more, or the field left out`);
  }
  present(who, 'targets.regions', targets.regions, 'a list of regions (empty when none)');
  if (!Array.isArray(targets.regions)) refuse('REDUCE_INPUT_MISSING', `${who}: targets.regions is ${JSON.stringify(targets.regions)}; required a list (empty when none)`);
  present(who, 'referenceHull', input.referenceHull, 'a polygon or null');
  if (input.referenceHull !== null) {
    if (!Array.isArray(input.referenceHull) || input.referenceHull.length < 3 || !input.referenceHull.every(isPoint)) {
      refuse('REDUCE_INPUT_MISSING', `${who}: referenceHull is not a polygon of at least 3 finite points; required that, or null`);
    }
  }

  // P9: the sample floors.
  present(who, 'minArtSamples', input.minArtSamples, 'a whole number >= 1');
  if (!Number.isInteger(input.minArtSamples) || input.minArtSamples < 1) {
    refuse('REDUCE_INPUT_MISSING', `${who}: minArtSamples is ${JSON.stringify(input.minArtSamples)}; required a whole number >= 1 (P9, no hidden constant)`);
  }
  present(who, 'regionArtSamples', input.regionArtSamples, 'one { region, minArtSamples } per region');
  if (!Array.isArray(input.regionArtSamples)) refuse('REDUCE_INPUT_MISSING', `${who}: regionArtSamples is not a list; required one { region, minArtSamples } per region`);
  for (let i = 0; i < input.regionArtSamples.length; i++) {
    if (!Object.hasOwn(input.regionArtSamples, i)) {
      refuse('REDUCE_INPUT_MISSING', `${who}: regionArtSamples[${i}] is missing; required a { region, minArtSamples } entry for a declared region`);
    }
  }
  const names = new Set<string>();
  for (let i = 0; i < targets.regions.length; i++) {
    if (!Object.hasOwn(targets.regions, i)) {
      refuse('REDUCE_INPUT_MISSING', `${who}: targets.regions[${i}] is missing; required a refinement region with a non-empty name`);
    }
    const region = targets.regions[i];
    if (!isObject(region) || typeof region.name !== 'string' || region.name === '') {
      refuse('REDUCE_INPUT_MISSING', `${who}: targets.regions[${i}] has no name; required a non-empty name, which every row of the region is keyed by`);
    }
    if (names.has(region.name)) refuse('REDUCE_INPUT_MISSING', `${who}: region "${region.name}" is named twice; required one name per region, which its rows and its sample floor are keyed by`);
    names.add(region.name);
    if (!Array.isArray(region.polygon) || region.polygon.length < 3) {
      refuse('REDUCE_INPUT_MISSING', `${who}: region "${region.name}" has a polygon of ${Array.isArray(region.polygon) ? region.polygon.length : 'no'} vertices; required at least 3`);
    }
    for (const field of ['maxEdgeLength', 'transition', 'grade'] as const) present(`${who}, region "${region.name}"`, field, region[field], 'a finite number');
    const approximation = region.approximation;
    present(`${who}, region "${region.name}"`, 'approximation', approximation, 'an approximation or null');
    if (approximation !== null && !isFiniteNumber(approximation.maxError)) {
      refuse('REDUCE_INPUT_MISSING', `${who}, region "${region.name}": approximation.maxError is ${String(approximation.maxError)}; required a finite number`);
    }
    const floors = input.regionArtSamples.filter((f) => isObject(f) && f.region === region.name);
    if (floors.length !== 1 || !Number.isInteger(floors[0].minArtSamples) || floors[0].minArtSamples < 1) {
      refuse('REDUCE_INPUT_MISSING', `${who}: region "${region.name}" has ${floors.length} sample floor(s) in regionArtSamples; required exactly one, a whole number >= 1 (P9)`);
    }
  }
  input.regionArtSamples.forEach((f, i) => {
    if (!isObject(f) || !names.has(f.region)) refuse('REDUCE_INPUT_MISSING', `${who}: regionArtSamples[${i}] names ${JSON.stringify(isObject(f) ? f.region : f)}, which no region is; required a floor for a declared region`);
  });

  // Echoed, never read — but present, since nothing has a default.
  for (const field of ['protect', 'influences', 'boneOrder', 'preset'] as const) present(who, field, input[field], 'a value or null');
  if (input.protect !== null) {
    const p = input.protect;
    const ok =
      isObject(p) &&
      typeof p.hull === 'boolean' &&
      Array.isArray(p.vertices) &&
      Array.isArray(p.edges) &&
      Array.isArray(p.regionBoundaries) &&
      (p.weightJump === null || isFiniteNumber(p.weightJump)) &&
      Array.isArray(p.influences);
    if (!ok) refuse('REDUCE_INPUT_MISSING', `${who}: protect is not a ProtectedFeatures with every field; required { hull, vertices, edges, regionBoundaries, weightJump, influences }, or null`);
  }
  if (input.influences !== null && (!isObject(input.influences) || !isFiniteNumber(input.influences.maxInfluences) || !isFiniteNumber(input.influences.minWeight))) {
    refuse('REDUCE_INPUT_MISSING', `${who}: influences is not { maxInfluences, minWeight }; required that, or null`);
  }
  if (input.boneOrder !== null && (!Array.isArray(input.boneOrder) || input.boneOrder.some((b) => typeof b !== 'string'))) {
    refuse('REDUCE_INPUT_MISSING', `${who}: boneOrder is not a list of bone names; required that, or null`);
  }
  if (input.preset !== null && (!isObject(input.preset) || typeof input.preset.name !== 'string' || typeof input.preset.version !== 'string')) {
    refuse('REDUCE_INPUT_MISSING', `${who}: preset is not { name, version }; required that, or null`);
  }
  validateMotionAmplitude(who, input.motionAmplitude);
  validateSkinning(who, input.skinning);
  validateMeasureLines(who, input);
}

/**
 * Issue #1326: a measurement's `lines` and `lineSource`, refused `REDUCE_INPUT_LINE` before any work — the two together
 * or neither, the source well formed enough to index, then the lines against it (`validateLines`).
 */
function validateMeasureLines(who: string, input: MeshMeasureInput): void {
  const { lines, lineSource } = input;
  if (lines === undefined) {
    if (lineSource !== undefined) refuse('REDUCE_INPUT_LINE', `${who}: lineSource is set and lines is left out; required lines with it, or neither — a source no line reads is not an input`);
    return;
  }
  const mesh: unknown = isObject(lineSource) ? lineSource.mesh : undefined;
  const ok =
    isObject(lineSource) &&
    typeof lineSource.id === 'string' &&
    lineSource.id !== '' &&
    isObject(mesh) &&
    Array.isArray(mesh.points) &&
    mesh.points.every(isPoint) &&
    Array.isArray(mesh.triangles) &&
    mesh.triangles.every((v: unknown) => Number.isInteger(v)) &&
    Number.isInteger(mesh.hull);
  if (!ok) {
    refuse('REDUCE_INPUT_LINE', `${who}: lineSource is ${lineSource === undefined ? 'missing (undefined)' : JSON.stringify(isObject(lineSource) ? { id: lineSource.id, mesh: isObject(mesh) ? '{…}' : mesh } : lineSource)}; required { id: a non-empty string, mesh: the SourceMesh the lines index into } whenever lines is set`);
  }
  validateLines(who, 'lines', lines, lineSource!.mesh);
}

/**
 * Issue #1280: `motionAmplitude` left out or `null` is accepted as it stands; anything else is a `MotionAmplitude` in
 * full, else refused `REDUCE_INPUT_MISSING` naming the path. `reduceMesh` refuses its own field with it before any work
 * (issue #1287), so a reduction and a measurement refuse one value in the same words. Internal, as
 * `measureMeshQualityWith` is: on `rig-c/mesh` only through `export *`.
 */
export function validateMotionAmplitude(who: string, amplitude: unknown): void {
  if (amplitude === undefined || amplitude === null) return;
  const shape = '{ tracks: [{ track, pairs: [{ bones: [a, b], theta }], epsilon }], gradation }';
  if (!isObject(amplitude) || !Array.isArray(amplitude.tracks)) refuse('REDUCE_INPUT_MISSING', `${who}: motionAmplitude is ${JSON.stringify(amplitude)}; required ${shape}, null, or the field left out`);
  // Issue #1291: `gradation` left out or `null` is accepted — MQ_ALLOCATION_CONTRAST then reads not-measurable naming it.
  if (amplitude.gradation !== undefined && amplitude.gradation !== null && (!isFiniteNumber(amplitude.gradation) || amplitude.gradation < 0)) {
    // A non-finite number is named as itself: JSON would print NaN as null, which this field now accepts.
    const found = typeof amplitude.gradation === 'number' ? String(amplitude.gradation) : JSON.stringify(amplitude.gradation);
    refuse('REDUCE_INPUT_MISSING', `${who}: motionAmplitude.gradation is ${found}; required a finite number of px per px, 0 or more, null, or the field left out — no gradation is assumed`);
  }
  amplitude.tracks.forEach((track: unknown, i: number) => {
    const at = `motionAmplitude.tracks[${i}]`;
    if (!isObject(track) || typeof track.track !== 'string' || track.track === '' || !Array.isArray(track.pairs)) {
      refuse('REDUCE_INPUT_MISSING', `${who}: ${at} is ${JSON.stringify(track)}; required { track: a non-empty name, pairs: a list, epsilon }`);
    }
    if (!isFiniteNumber(track.epsilon) || track.epsilon <= 0) refuse('REDUCE_INPUT_MISSING', `${who}: ${at}.epsilon is ${JSON.stringify(track.epsilon)}; required a finite number of px above 0`);
    track.pairs.forEach((pair: unknown, j: number) => {
      const here = `${at}.pairs[${j}]`;
      const bones = isObject(pair) ? pair.bones : undefined;
      if (!Array.isArray(bones) || bones.length !== 2 || bones.some((b) => typeof b !== 'string' || b === '') || bones[0] === bones[1]) {
        refuse('REDUCE_INPUT_MISSING', `${who}: ${here}.bones is ${JSON.stringify(bones)}; required two different bone names`);
      }
      const theta = (pair as Record<string, unknown>).theta;
      if (!isFiniteNumber(theta) || theta < 0) refuse('REDUCE_INPUT_MISSING', `${who}: ${here}.theta is ${JSON.stringify(theta)}; required a finite number, 0 or more (‖M − I‖ of the pair's relative linear part)`);
    });
  });
}

/**
 * Issue #1326 (docs/MESH_REDUCTION.md §11): `lines` refused `REDUCE_INPUT_LINE` before any work, against the mesh the
 * indices are into — `MeshReductionInput.source`, or `MeshMeasureInput.lineSource.mesh`. `field` is the path the
 * messages name. Each refusal names the line (its index and name), the index or pair, and the rule, in this order:
 * the list and each line's shape (a non-empty name, `closed` a boolean, `maxDeviation` a finite number 0 or more —
 * left out and `null` each named as itself, since neither is a bound), its vertex count (closed 3 or more, open 2 or
 * more), each index a source vertex, no vertex twice, each consecutive pair (closed: and the last–first) an edge of a
 * source triangle, no line vertex whose position another source vertex shares (the measurement reads a kept vertex by
 * its position); then names unique across the lines; then each segment inside the source's outline (its hull
 * polygon, the boundary counting as inside); then no two segments meeting other than at a vertex both list — two
 * lines that cross list the crossing as one shared vertex, and two that run together list every vertex of the run.
 * Nothing is resolved here or later: a crossing is the caller's to list. Shared by the reduction and the measurement,
 * so both refuse one value in the same words; merely exported, as `validateMotionAmplitude` is.
 */
export function validateLines(who: string, field: string, lines: unknown, mesh: { points: ReadonlyArray<readonly [number, number]>; triangles: readonly number[]; hull: number }): void {
  function no(message: string): never {
    return refuse('REDUCE_INPUT_LINE', `${who}: ${message}`);
  }
  if (!Array.isArray(lines)) no(`${field} is ${JSON.stringify(lines)}; required a list of { name, vertices, closed, maxDeviation }, or the field left out (issue #1326: no line is declared)`);
  const list = lines as unknown[];
  const n = mesh.points.length;
  const edges = new Set<number>();
  for (let t = 0; t + 2 < mesh.triangles.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = mesh.triangles[t + k];
      const b = mesh.triangles[t + ((k + 1) % 3)];
      edges.add(a < b ? a * n + b : b * n + a);
    }
  }
  const at = new Map<string, number[]>();
  mesh.points.forEach((p, v) => {
    const key = `${p[0]},${p[1]}`;
    const here = at.get(key);
    if (here === undefined) at.set(key, [v]);
    else here.push(v);
  });
  const named: NamedLine[] = [];
  list.forEach((line, i) => {
    const it = `${field}[${i}]`;
    if (!isObject(line)) no(`${it} is ${JSON.stringify(line)}; required { name, vertices, closed, maxDeviation }`);
    if (typeof line.name !== 'string' || line.name === '') no(`${it}.name is ${JSON.stringify(line.name)}; required a non-empty string, unique among the lines — the row and every refusal name the line by it`);
    const said = `${it} ("${line.name}")`;
    if (typeof line.closed !== 'boolean') no(`${said}.closed is ${JSON.stringify(line.closed)}; required true (the last vertex joins the first) or false (two ends)`);
    const bound = line.maxDeviation;
    if (bound === undefined) no(`${said}.maxDeviation is missing (undefined); required a finite number of drawing px, 0 or more — the bound MQ_LINE_DEVIATION is held to, which has no default`);
    if (bound === null) no(`${said}.maxDeviation is null; required a finite number of drawing px, 0 or more — a line declares its own bound and has no declared-absent form (a line held whole is protect.edges; a line with no bound is not declared)`);
    if (!isFiniteNumber(bound) || bound < 0) no(`${said}.maxDeviation is ${typeof bound === 'number' ? String(bound) : JSON.stringify(bound)}; required a finite number of drawing px, 0 or more`);
    const vs = line.vertices;
    if (!Array.isArray(vs)) no(`${said}.vertices is ${JSON.stringify(vs)}; required a list of source vertex indices in order along the line`);
    const vertices = vs as unknown[];
    const least = line.closed ? 3 : 2;
    if (vertices.length < least) no(`${said} is ${line.closed ? 'closed' : 'open'} with ${vertices.length} vertex(es); required at least ${least} — ${line.closed ? 'a closed line is a polygon' : 'an open line has two ends'}`);
    vertices.forEach((v, k) => {
      if (!Number.isInteger(v) || (v as number) < 0 || (v as number) >= n) no(`${said}.vertices[${k}] is ${JSON.stringify(v)}; required a source vertex index in 0..${n - 1}`);
    });
    const ids = vertices as number[];
    const first = new Map<number, number>();
    ids.forEach((v, k) => {
      const was = first.get(v);
      if (was !== undefined) no(`${said} lists vertex ${v} twice (vertices[${was}] and vertices[${k}]); required each vertex once — a line that touches itself is refused, never split`);
      first.set(v, k);
    });
    const pairs = line.closed ? ids.length : ids.length - 1;
    for (let k = 0; k < pairs; k++) {
      const a = ids[k];
      const b = ids[(k + 1) % ids.length];
      if (!edges.has(a < b ? a * n + b : b * n + a)) {
        no(`${said}: the pair ${a}–${b} (vertices[${k}], vertices[${(k + 1) % ids.length}]) is not an edge of a source triangle; required each consecutive pair${line.closed ? ', and the last–first pair,' : ''} to be one — the same test protect.edges applies`);
      }
    }
    for (const v of ids) {
      const p = mesh.points[v];
      const all = at.get(`${p[0]},${p[1]}`)!;
      if (all.length > 1) no(`${said}: vertex ${v} at (${p[0]}, ${p[1]}) shares its position with source vertex ${all.find((u) => u !== v)}; required a line vertex at a position no other source vertex has — a measurement reads a kept line vertex by its position`);
    }
    named.push({ name: line.name, vertices: ids, closed: line.closed, maxDeviation: bound as number });
  });
  const byName = new Map<string, number>();
  named.forEach((line, i) => {
    const was = byName.get(line.name);
    if (was !== undefined) no(`${field}[${i}] is named "${line.name}", as ${field}[${was}] is; required one name per line — its row is keyed by it`);
    byName.set(line.name, i);
  });
  const hull = mesh.points.slice(0, Math.max(0, mesh.hull));
  type Segment = { line: number; a: number; b: number; lo: [number, number]; hi: [number, number] };
  const segments: Segment[] = [];
  named.forEach((line, i) => {
    const pairs = line.closed ? line.vertices.length : line.vertices.length - 1;
    for (let k = 0; k < pairs; k++) {
      const a = line.vertices[k];
      const b = line.vertices[(k + 1) % line.vertices.length];
      if (hull.length >= 3) {
        const off = segmentLeavesPolygon(mesh.points[a], mesh.points[b], hull);
        if (off !== null) no(`${field}[${i}] ("${line.name}"): the segment ${a}–${b} leaves the source's outline at (${r6(off[0])}, ${r6(off[1])}); required every segment inside the hull polygon — a hull vertex on a line is allowed, a segment off the art is not`);
      }
      const p = mesh.points[a];
      const q = mesh.points[b];
      segments.push({ line: i, a, b, lo: [Math.min(p[0], q[0]), Math.min(p[1], q[1])], hi: [Math.max(p[0], q[0]), Math.max(p[1], q[1])] });
    }
  });
  const slack = 1e-9;
  for (let s = 0; s < segments.length; s++) {
    const u = segments[s];
    for (let t = s + 1; t < segments.length; t++) {
      const w = segments[t];
      // A shared endpoint is a vertex both lines list (each segment's ends are its own line's vertices): a meeting there is the crossing or the run, declared.
      if (u.a === w.a || u.a === w.b || u.b === w.a || u.b === w.b) continue;
      if (u.hi[0] < w.lo[0] - slack || w.hi[0] < u.lo[0] - slack || u.hi[1] < w.lo[1] - slack || w.hi[1] < u.lo[1] - slack) continue;
      if (segmentsMeet(mesh.points[u.a], mesh.points[u.b], mesh.points[w.a], mesh.points[w.b])) {
        const lu = named[u.line];
        const lw = named[w.line];
        no(
          `${field}[${u.line}] ("${lu.name}")'s segment ${u.a}–${u.b} meets ${u.line === w.line ? 'its own' : `${field}[${w.line}] ("${lw.name}")'s`} segment ${w.a}–${w.b} other than at a vertex both list; required two lines that cross to list the crossing as one shared source vertex, and a line not to cross itself — rig-c resolves no crossing`,
        );
      }
    }
  }
}

/**
 * The density bound the regions hold the segment `a`–`b` to, as `regionRows` reads it for a mesh edge — the
 * smallest over every region that holds it (`edgeIsHeldByRegion`): `L0` where it meets the closed polygon, else
 * `L0 + grade·d` on the `r6` grid — or null when no region holds it. Read by `MQ_ALLOCATION_CONTRAST` (issue #1280)
 * for the edges a collapse would create. The regions are taken as given: the caller has refused any that
 * `regionRefusal` refuses. Internal, as `measureMeshQualityWith` is: on `rig-c/mesh` only through `export *`.
 */
export function regionEdgeBound(a: readonly [number, number], b: readonly [number, number], regions: readonly RefinementRegion[]): number | null {
  let bound: number | null = null;
  for (const region of regions) {
    const d = heldDistance(a, b, region);
    if (d === null) continue;
    const here = d === 0 ? region.maxEdgeLength : r6(region.maxEdgeLength + region.grade * d);
    if (bound === null || here < bound) bound = here;
  }
  return bound;
}

/**
 * Issue #1326: `MQ_LINE_DEVIATION`'s distance — the symmetric Hausdorff distance between a line's kept chain and its
 * source polyline, by the outline rows' own function (`hausdorff`, exact to `HAUSDORFF_TOLERANCE`), a closed line as
 * two polygons and an open one as two open polylines, with the chain edge the worst value belongs to. The reduction
 * reads it on the chain an attempt would leave before it builds anything, and the row reads it on the measured mesh:
 * one function of the same points in the same order, so the two are the same number.
 */
export function lineDeviation(kept: ReadonlyArray<readonly [number, number]>, reference: ReadonlyArray<readonly [number, number]>, closed: boolean): { d: number; chainEdge: number } {
  const hd = hausdorff(distanceToSegment, kept, reference, null, closed);
  return { d: hd.d, chainEdge: hd.candidateEdge };
}

/**
 * Issue #1326: one `MQ_LINE_DEVIATION` row per line, in declared order. `reference` holds the points the lines' indices
 * are into; `keptAt(v)` is the measured mesh's index of line vertex v, or null when the mesh does not keep it. The row:
 * `object.line` the name and `object.region` null, drawing px, bound `<= maxDeviation`, required; the value the
 * distance on the `r6` grid; the worst sample the chain edge it belongs to (as the measured mesh's indices; one kept
 * vertex is its own `vertex`), nothing when the value is 0; `not-measurable` when the mesh keeps no vertex of the line.
 * Merely exported — the reduction reads its steps' rows through it, so no row is written twice.
 */
export function lineDeviationRows(attachment: AttachmentRef, lines: readonly NamedLine[], reference: ReadonlyArray<readonly [number, number]>, keptAt: (v: number) => number | null): MeasureRow[] {
  return lines.map((line): MeasureRow => {
    const object = { attachment, region: null, line: line.name };
    const chain = line.vertices.filter((v) => keptAt(v) !== null);
    if (chain.length === 0) {
      const reason = `attachment ${nameOf(attachment)}: line "${line.name}" has no vertex the measured mesh keeps (none of its ${line.vertices.length} source positions is a vertex of it), so there is no chain to measure`;
      return { code: 'MQ_LINE_DEVIATION', object, state: 'not-measurable', value: null, bound: null, unit: 'px', worst: null, reason };
    }
    const hd = lineDeviation(
      chain.map((v) => reference[v]),
      line.vertices.map((v) => reference[v]),
      line.closed,
    );
    const value = r6(hd.d);
    const bound = { op: '<=' as const, value: line.maxDeviation };
    let worst: WorstSample = NOTHING_WORSE;
    if (hd.d !== 0) {
      worst = chain.length === 1 ? { at: { vertex: keptAt(chain[0])! } } : { at: { edge: [keptAt(chain[hd.chainEdge])!, keptAt(chain[(hd.chainEdge + 1) % chain.length])!] } };
    }
    return { code: 'MQ_LINE_DEVIATION', object, state: judged(value, bound), value, bound, unit: 'px', worst, reason: null };
  });
}

// ---------------------------------------------------------------------------
// the operation
// ---------------------------------------------------------------------------

/**
 * Measure one mesh against the art its attachment draws and the bounds the
 * caller declared — §4's geometry rows, no motion. Throws a
 * `MeshReductionError` for an input §1 refuses; reports a source whose
 * triangles are not one closed loop rather than throwing, with `sourceCounts`
 * null and an `unsupported-topology` termination saying why (correction 3: a
 * count is never invented).
 */
export function measureMeshQuality(input: MeshMeasureInput): MeshQualityReport {
  validateInput(input);
  return measureValidated(input, artRastersOf(input.art), null, null);
}

/**
 * `measureMeshQuality` with a fault planted in its allocation rows (issue #1280, `AllocationPlant` in
 * `src/meshallocation.ts`) — the `mesh-quality` suite's negative controls, and with `omit-rows` the report without
 * those rows that the opt-out identity is held to. Internal, as `measureMeshQualityWith` is.
 */
export function measureMeshQualityPlanted(input: MeshMeasureInput, plant: AllocationPlant): MeshQualityReport {
  validateInput(input);
  return measureValidated(input, artRastersOf(input.art), null, plant);
}

/**
 * `measureMeshQuality` with a fault planted in the skinning residual or its report (issue #1294, `SkinningPlant` in
 * `src/meshskinning.ts`) — the `mesh-compare` suite's negative controls. Internal, as `measureMeshQualityWith` is.
 */
export function measureMeshQualitySkinningPlanted(input: MeshMeasureInput, plant: SkinningPlant): MeshQualityReport {
  validateInput(input);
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
  validateInput(input);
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
  validateInput(input);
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
  const { attachment, art, source, targets } = input;
  const { mask, threshold, frame } = art;
  const scale = frame.pageScale;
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
  const spec = (code: string, unit: MeasureRow['unit'], region: string | null = null): RowSpec => ({ code, unit, region, attachment });
  const points: Pt[] = source.points;
  const hullPolygon: Pt[] = outline.walk.map((v) => points[v]);

  // --- allocation rows (issue #1280): undeclared or not-measurable, never required ------------
  if (plant !== 'omit-rows') rows.push(...allocationRows(input, outline, rasters, steps, plant));

  // --- the skinning residual (issue #1294): only when the input asked for it ------------------
  if (input.skinning !== undefined || skinningPlant === 'row-when-unset') rows.push(skinningRow(input, rasters, skinningPlant));

  // --- raster rows ---------------------------------------------------------
  const w = mask.width;
  const h = mask.height;
  const grid = { width: w, height: h, pageScale: scale };
  const artCount = rasters.artCount();
  const onGrid: Array<[number, number]> = source.points.map(([x, y]) => [x * scale, y * scale]);
  const fit = targets.artFit;
  const pxIncrement = 1 / scale;
  const rasterArt = (connectivity: 4 | 8 | null): NonNullable<MeasureRow['art']> => ({ threshold, connectivity, samples: artCount });
  const pixelOf = (i: number): [number, number] => [i % w, Math.floor(i / w)];
  if (artCount < input.minArtSamples) {
    const why = `attachment ${nameOf(attachment)} has ${artCount} art sample(s) at alpha >= ${threshold}; required at least ${input.minArtSamples} (minArtSamples, P9) — a row over fewer is not a measurement`;
    rows.push(withRaster(unmeasuredRow(spec('MQ_COVERAGE', 'fraction'), 'not-measurable', why, fit !== null), rasterArt(null), grid, artCount === 0 ? 1 : 1 / artCount));
    rows.push(withRaster(unmeasuredRow(spec('MQ_OVERSHOOT', 'px'), 'not-measurable', why, fit !== null && fit.maxOvershoot !== null), rasterArt(8), grid, pxIncrement));
    rows.push(withRaster(unmeasuredRow(spec('MQ_UNDERCUT', 'px'), 'not-measurable', why, fit !== null && fit.maxUndercut !== null), rasterArt(null), grid, pxIncrement));
    rows.push(withRaster(unmeasuredRow(spec('MQ_HOLES', 'count'), 'not-measurable', why, false), rasterArt(8), grid, 1));
    rows.push(withRaster(unmeasuredRow(spec('MQ_ISLANDS', 'count'), 'not-measurable', why, false), rasterArt(4), grid, 1));
  } else {
    // Coverage — `measureAuthoredMeshFit`'s, unchanged: art pixel centres a triangle covers. A reduction step
    // carries it from its last measurement (`StepRasters`), which reads the same values.
    const reading = steps === null ? coverageOf(onGrid, source.triangles, w, h, rasters) : steps.coverage(onGrid, source.triangles);
    const { coveredArt, anyCovered } = reading;
    // Undercut: the furthest uncovered art pixel from the covered set. Its pixel is coverage's worst too.
    const { at: undercutAt, sq: undercutSq } = reading.undercut;
    const missingWorst: WorstSample = undercutAt === -1 ? NOTHING_WORSE : { at: { pixel: pixelOf(undercutAt) } };
    rows.push(
      withRaster(
        measuredRow(spec('MQ_COVERAGE', 'fraction'), coveredArt / artCount, fit === null ? null : { op: '>=', value: fit.minCoverage }, missingWorst, true),
        rasterArt(null),
        grid,
        1 / artCount,
      ),
    );
    const undercutSpec = spec('MQ_UNDERCUT', 'px');
    rows.push(
      withRaster(
        !anyCovered
          ? unmeasuredRow(undercutSpec, 'not-measurable', `attachment ${nameOf(attachment)}: the triangles cover no pixel centre of the ${w}x${h} grid, so no art pixel has a distance to a covered one`, fit !== null && fit.maxUndercut !== null)
          : measuredRow(undercutSpec, r6(Math.sqrt(undercutSq) / scale), fit === null || fit.maxUndercut === null ? null : { op: '<=', value: fit.maxUndercut }, missingWorst, true),
        rasterArt(null),
        grid,
        pxIncrement,
      ),
    );

    // Overshoot and holes against the filled silhouette: 8-connected background over ALL art (P12) — and,
    // where the legacy 4-connected fill differs (a diagonal pinch), the labelled 4-connected reading beside it.
    const fillsDiffer = rasters.fills().differ;
    const silhouetteRows = (connectivity: 4 | 8, gated: boolean): void => {
      const { overAt, overSq, holes, holeAt } = reading.silhouette(connectivity);
      const bound = gated && fit !== null && fit.maxOvershoot !== null ? { op: '<=' as const, value: fit.maxOvershoot } : null;
      rows.push(
        withRaster(
          measuredRow(spec('MQ_OVERSHOOT', 'px'), r6(Math.sqrt(overSq) / scale), bound, overAt === -1 ? NOTHING_WORSE : { at: { pixel: pixelOf(overAt) } }, gated),
          rasterArt(connectivity),
          grid,
          pxIncrement,
        ),
      );
      rows.push(withRaster(measuredRow(spec('MQ_HOLES', 'count'), holes, null, holeAt === -1 ? NOTHING_WORSE : { at: { pixel: pixelOf(holeAt) } }, false), rasterArt(connectivity), grid, 1));
    };
    silhouetteRows(8, true);
    if (fillsDiffer) silhouetteRows(4, false);

    // Islands: the 4-connected art islands (the tracer's, `labelIslands`) the triangles cover a pixel of.
    const { label } = rasters.islands();
    const joinedAt = reading.islandsTouched >= 2 ? label.indexOf(reading.secondIsland) : -1;
    rows.push(
      withRaster(
        measuredRow(spec('MQ_ISLANDS', 'count'), reading.islandsTouched, null, joinedAt === -1 ? NOTHING_WORSE : { at: { pixel: pixelOf(joinedAt) } }, false),
        { threshold, connectivity: 4, samples: artCount },
        grid,
        1,
      ),
    );
  }

  // --- the outline against a reference, and against the traced art -------------------------
  const boundarySpec = spec('MQ_BOUNDARY_DEVIATION', 'px');
  const edgeOfHull = (i: number): [number, number] => [outline.walk[i], outline.walk[(i + 1) % outline.walk.length]];
  if (input.referenceHull === null) {
    rows.push(unmeasuredRow(boundarySpec, 'not-measurable', `attachment ${nameOf(attachment)}: no referenceHull was given, so there is no polygon to measure the hull's deviation from`, targets.maxBoundaryDeviation !== null));
  } else {
    const reference = input.referenceHull;
    const hd = steps === null ? hausdorff(distanceToSegment, hullPolygon, reference) : steps.outline('reference', hullPolygon, reference, (memo) => hausdorffCarried(memo, hullPolygon, reference, steps));
    const bound = targets.maxBoundaryDeviation === null ? null : { op: '<=' as const, value: targets.maxBoundaryDeviation };
    rows.push(measuredRow(boundarySpec, r6(hd.d), bound, hd.d === 0 ? NOTHING_WORSE : { at: { edge: edgeOfHull(hd.candidateEdge) } }, true));
  }
  const traceSpec = spec('MQ_TRACE_DEVIATION', 'px');
  const traced = rasters.traced();
  if ('outline' in traced) {
    const tracedOutline = traced.outline;
    const hd = steps === null ? hausdorff(distanceToSegment, hullPolygon, tracedOutline) : steps.outline('traced', hullPolygon, tracedOutline, (memo) => hausdorffCarried(memo, hullPolygon, tracedOutline, steps));
    rows.push(measuredRow(traceSpec, r6(hd.d), null, hd.d === 0 ? NOTHING_WORSE : { at: { edge: edgeOfHull(hd.candidateEdge) } }, false));
  } else {
    rows.push(unmeasuredRow(traceSpec, 'not-measurable', `attachment ${nameOf(attachment)}: the tracer refused the art at alpha >= ${threshold}: ${traced.refused}`, false));
  }

  // --- named lines (issue #1326): only when the input declared them, one row per line in declared order ---------
  // `compareRows` ties them (one code, region null, no connectivity) and the sort is stable, so the order is the input's.
  if (input.lines !== undefined) {
    const lineSourceMesh = input.lineSource!.mesh;
    const byPosition = new Map<string, number>();
    points.forEach((p, v) => {
      const key = `${p[0]},${p[1]}`;
      if (!byPosition.has(key)) byPosition.set(key, v);
    });
    const keptAt = (v: number): number | null => byPosition.get(`${lineSourceMesh.points[v][0]},${lineSourceMesh.points[v][1]}`) ?? null;
    for (const row of lineDeviationRows(attachment, input.lines, lineSourceMesh.points, keptAt)) rows.push({ row, required: true });
  }

  // --- triangles: sign, degeneracy, angle --------------------------------------------------
  const world: number[] = [];
  for (const [x, y] of points) world.push(x, cropToSpineY(y, frame.height));
  const areas = triangleAreas(world, source.triangles);
  const band = areaBand(areas, world);
  // Overflow would make the sign test vacuous and can turn the angle percentile into NaN.
  if (!Number.isFinite(band)) {
    refuse('REDUCE_INPUT_MISSING', `attachment ${nameOf(attachment)}: source.points gives a triangle area band of ${band}; required coordinates with a finite area band in Spine world`);
  }
  let flipped = 0;
  let flippedWorst = -1;
  let degenerate = 0;
  let degenerateWorst = -1;
  areas.forEach((a, t) => {
    if (Math.abs(a) <= band) {
      degenerate++;
      if (degenerateWorst === -1 || Math.abs(a) < Math.abs(areas[degenerateWorst])) degenerateWorst = t;
    } else if (a < 0) {
      flipped++;
      if (flippedWorst === -1 || a < areas[flippedWorst]) flippedWorst = t;
    }
  });
  rows.push(measuredRow(spec('MQ_ORIENTATION', 'count'), flipped, { op: '<=', value: 0 }, flippedWorst === -1 ? NOTHING_WORSE : { at: { triangle: flippedWorst } }, true));
  rows.push(measuredRow(spec('MQ_DEGENERATE', 'count'), degenerate, { op: '<=', value: 0 }, degenerateWorst === -1 ? NOTHING_WORSE : { at: { triangle: degenerateWorst } }, true));
  let smallest = Infinity;
  let smallestAt = 0;
  for (let t = 0; t * 3 + 2 < source.triangles.length; t++) {
    const corner = [points[source.triangles[t * 3]], points[source.triangles[t * 3 + 1]], points[source.triangles[t * 3 + 2]]];
    for (let k = 0; k < 3; k++) {
      const o = corner[k];
      const p = corner[(k + 1) % 3];
      const q = corner[(k + 2) % 3];
      const ux = p[0] - o[0];
      const uy = p[1] - o[1];
      const vx = q[0] - o[0];
      const vy = q[1] - o[1];
      const angle = (Math.atan2(Math.abs(ux * vy - uy * vx), ux * vx + uy * vy) * 180) / Math.PI;
      if (angle < smallest) {
        smallest = angle;
        smallestAt = t;
      }
    }
  }
  rows.push(
    measuredRow(spec('MQ_MIN_ANGLE', 'degrees'), r6(smallest), targets.minAngle === undefined ? null : { op: '>=', value: targets.minAngle }, { at: { triangle: smallestAt } }, true),
  );

  // --- regions (§5) ------------------------------------------------------------------------
  rows.push(...regionRows(input, outline, hullPolygon, rasters, steps));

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

/** What each allocation row is a reading of — `AllocationDetail.reading`, one fixed sentence per code. */
const ALLOCATION_READINGS: Record<string, string> = {
  MQ_GRADE:
    'the largest |h_u − h_v| / L over the edges, h a vertex\'s mean incident edge length: how abruptly the local size changes, whether or not the density is justified',
  MQ_MIN_ANGLE_P10: 'the tenth percentile, nearest rank, of the triangles\' smallest angles: sliver fans, where MQ_MIN_ANGLE reads the single worst triangle',
  MQ_ALLOCATION_CONTRAST:
    'Δ: the share of the dense vertices removable alone against the declared needs (silhouette, deformation under motionAmplitude, regions) minus that share among the rest; economy E is the share of all',
  MQ_DEFORM_LOAD:
    'the largest L · Δshare · θ / 4 over the edges, Δshare the share of weight that moves across the edge: a bound on the chord error of the mesh\'s own weight field under motionAmplitude, read to locate the edge; it is not predicted motion and no difference to any reference (docs/MESH_REDUCTION.md §8)',
  MQ_BOUNDARY_NECESSARY:
    'B*: the fewest vertices of the reference hull a closed outline can keep with every skipped run within maxBoundaryDeviation of its chord both ways and no art pixel centre cut off (overshoot is not tested); worst is the first hull vertex of this mesh not on that outline',
};

/**
 * The five allocation rows (issue #1280; docs/MESH_REDUCTION.md §8): each `undeclared` with its value and worst
 * sample, or `not-measurable` with the sentence naming what is missing — never required, so none can block a step,
 * refuse a source, or count towards acceptance. `MQ_BOUNDARY_NECESSARY` is read against the reference hull once per
 * art rasters object (`boundaryNecessityOnce`), so a reduction computes it once per call.
 */
function allocationRows(input: MeshMeasureInput, outline: MeshOutline, rasters: ArtRasters, steps: StepRasters | null, plant: AllocationPlant | null): Built[] {
  const { attachment, source, targets, art } = input;
  const who = `attachment ${nameOf(attachment)}`;
  if (plant === 'mutates-input') {
    const tris = source.triangles;
    for (let t = 0; t + 2 < tris.length; t += 3) [tris[t + 1], tris[t + 2]] = [tris[t + 2], tris[t + 1]];
  }
  const points: Pt[] = source.points;
  const out: Built[] = [];
  const row = (code: string, _unit: MeasureRow['unit'], built: Built, detail: Omit<AllocationDetail, 'reading'> = {}): void => {
    built.row.allocation = { reading: ALLOCATION_READINGS[code], ...detail };
    if (plant === 'rows-required') built.required = true;
    out.push(built);
  };
  const spec = (code: string, unit: MeasureRow['unit']): RowSpec => ({ code, unit, region: null, attachment });
  const measured = (code: string, unit: MeasureRow['unit'], value: number, worst: WorstSample): Built => measuredRow(spec(code, unit), value, null, worst, false);
  const missing = (code: string, unit: MeasureRow['unit'], reason: string): Built => unmeasuredRow(spec(code, unit), 'not-measurable', reason, false);

  // Geometry alone.
  const grade = gradeMax(points, source.triangles, plant);
  row('MQ_GRADE', 'ratio', grade.measured ? measured('MQ_GRADE', 'ratio', grade.value.value, { at: { edge: grade.value.edge } }) : missing('MQ_GRADE', 'ratio', `${who}: ${grade.reason}`));
  const p10 = minAngleP10(points, source.triangles, plant);
  row(
    'MQ_MIN_ANGLE_P10',
    'degrees',
    p10.measured ? measured('MQ_MIN_ANGLE_P10', 'degrees', p10.value.value, { at: { triangle: p10.value.triangle } }) : missing('MQ_MIN_ANGLE_P10', 'degrees', `${who}: ${p10.reason}`),
  );

  // What the weight-aware and art-reading rows need.
  const amplitude = input.motionAmplitude;
  const amplitudeMissing =
    amplitude === undefined
      ? `${who}: motionAmplitude is not declared (the field is left out), so no motion amplitude sizes a deformation need; required { tracks, gradation } — no amplitude is assumed, and without one no reading of justification separates anything (§8)`
      : amplitude === null
        ? `${who}: motionAmplitude is declared absent (null), so no motion amplitude sizes a deformation need; required { tracks, gradation } for this row — no amplitude is assumed`
        : null;
  const unweighted = source.weights === null ? `${who}: source.weights is null — an unweighted mesh has no weight field for a motion to move` : null;
  const delta = targets.maxBoundaryDeviation;
  const noDelta = delta === null ? `${who}: targets.maxBoundaryDeviation is null, so no skip of the outline has a deviation to be held to` : null;
  const artCount = rasters.artCount();
  const fewArt =
    artCount < input.minArtSamples
      ? `${who} has ${artCount} art sample(s) at alpha >= ${art.threshold}; required at least ${input.minArtSamples} (minArtSamples, P9) — a row over fewer is not a measurement`
      : null;
  const allocationArt: AllocationArt = { mask: art.mask, bits: rasters.artBits(), scale: art.frame.pageScale };

  // MQ_DEFORM_LOAD.
  const loadWhy = amplitudeMissing ?? unweighted ?? (plant === 'load-needs-gradation' && (amplitude?.gradation === undefined || amplitude.gradation === null) ? `${who}: planted — the load refused for want of a gradation it does not read` : null);
  if (loadWhy !== null || amplitude === undefined || amplitude === null || source.weights === null) {
    row('MQ_DEFORM_LOAD', 'px', missing('MQ_DEFORM_LOAD', 'px', loadWhy ?? ''));
  } else {
    const load = deformLoad(points, source.triangles, source.weights, amplitude, plant);
    row(
      'MQ_DEFORM_LOAD',
      'px',
      load.measured
        ? measured('MQ_DEFORM_LOAD', 'px', load.value.value, load.value.edge === null ? NOTHING_WORSE : { at: { edge: load.value.edge } })
        : missing('MQ_DEFORM_LOAD', 'px', `${who}: ${load.reason}`),
    );
  }

  // MQ_ALLOCATION_CONTRAST.
  const planted = plant === 'contrast-without-amplitude' && (amplitude === undefined || amplitude === null) ? { tracks: [], gradation: 0 } : null;
  const declared = planted ?? amplitude;
  // Issue #1291: G is the author's; an amplitude without it measures the load and leaves Δ unread, naming the field.
  const declaredGradation = declared === undefined || declared === null ? undefined : declared.gradation;
  const gradation = plant === 'gradation-defaulted' && (declaredGradation === undefined || declaredGradation === null) ? 0.75 : declaredGradation;
  const gradationMissing =
    declared === undefined || declared === null || (gradation !== undefined && gradation !== null)
      ? null
      : gradation === undefined
        ? `${who}: motionAmplitude.gradation is not declared (the field is left out), so no rate says how fast a declared need relaxes away from its source; required G, px per px, 0 or more — none is assumed, because Δ moves with G and nothing a rig declares fixes it (docs/MESH_REDUCTION.md §8)`
        : `${who}: motionAmplitude.gradation is declared absent (null), so no rate says how fast a declared need relaxes away from its source; required G, px per px, 0 or more, for this row — none is assumed`;
  let regionWhy: string | null = null;
  for (const region of targets.regions) {
    const refusal = regionRefusal(region, art.frame.pageScale, who, steps);
    if (refusal !== null) {
      regionWhy = `${who}: region "${region.name}" is refused (${refusal.code}), so its density cannot be read as a declared need`;
      break;
    }
  }
  const contrastWhy = (planted === null ? amplitudeMissing : null) ?? gradationMissing ?? unweighted ?? noDelta ?? fewArt ?? regionWhy;
  if (contrastWhy !== null || declared === undefined || declared === null || gradation === undefined || gradation === null || source.weights === null || delta === null) {
    row('MQ_ALLOCATION_CONTRAST', 'fraction', missing('MQ_ALLOCATION_CONTRAST', 'fraction', contrastWhy ?? ''));
  } else {
    const ownHull = points.slice(0, outline.hull);
    const silhouette = boundaryNecessityOnce(rasters, ownHull, delta, allocationArt, null).path;
    const contrast = allocationContrast(points, source.triangles, outline.hull, source.weights, delta, allocationArt, targets.regions, declared, gradation, silhouette, plant);
    if (contrast.measured) {
      const c = contrast.value;
      row('MQ_ALLOCATION_CONTRAST', 'fraction', measured('MQ_ALLOCATION_CONTRAST', 'fraction', c.contrast, { at: { vertex: c.worstVertex } }), {
        contrast: { economy: c.economy, dense: c.dense, rest: c.rest },
      });
    } else {
      row('MQ_ALLOCATION_CONTRAST', 'fraction', missing('MQ_ALLOCATION_CONTRAST', 'fraction', `${who}: ${contrast.reason}`));
    }
  }

  // MQ_BOUNDARY_NECESSARY.
  const reference = input.referenceHull;
  const noReference = reference === null ? `${who}: no referenceHull was given, so there is no source hull to find the necessary outline of` : null;
  const necessaryWhy = noReference ?? noDelta ?? fewArt;
  if (necessaryWhy !== null || reference === null || delta === null) {
    row('MQ_BOUNDARY_NECESSARY', 'count', missing('MQ_BOUNDARY_NECESSARY', 'count', necessaryWhy ?? ''));
  } else {
    const found = boundaryNecessityOnce(rasters, reference, delta, allocationArt, plant);
    const kept = new Set(found.path.map((i) => pointKey(reference[i])));
    const beyond = outline.walk.find((v) => !kept.has(pointKey(points[v])));
    row('MQ_BOUNDARY_NECESSARY', 'count', measured('MQ_BOUNDARY_NECESSARY', 'count', found.count, beyond === undefined ? NOTHING_WORSE : { at: { vertex: beyond } }), {
      search: { shortcutsTested: found.tests, bound: found.bound },
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// §5 — regions
// ---------------------------------------------------------------------------

/** A region's own refusal (§2's `refused`: this measurement's input is invalid), or null when it is measurable. */
function regionRefusal(region: RefinementRegion, pageScale: number, who: string, steps: StepRasters | null): { code: string; message: string } | null {
  const numbers: Array<[string, unknown]> = [
    ['maxEdgeLength', region.maxEdgeLength],
    ['transition', region.transition],
    ['grade', region.grade],
    ...region.polygon.flatMap((p, i): Array<[string, unknown]> => (Array.isArray(p) ? [[`polygon[${i}][0]`, p[0]], [`polygon[${i}][1]`, p[1]]] : [[`polygon[${i}]`, p]])),
  ];
  for (const [field, value] of numbers) {
    if (!isFiniteNumber(value)) return { code: 'REGION_NOT_FINITE', message: `${who}, region "${region.name}": ${field} is ${String(value)}; required a finite number` };
  }
  if (region.transition < 0) return { code: 'REGION_TRANSITION_NEGATIVE', message: `${who}, region "${region.name}": transition is ${region.transition} px; required 0 or more (0 is a hard edge)` };
  if (region.grade < 0) return { code: 'REGION_GRADE_NEGATIVE', message: `${who}, region "${region.name}": grade is ${region.grade} px per px; required 0 or more` };
  if (region.maxEdgeLength < 1 / pageScale) {
    return {
      code: 'REGION_BOUND_BELOW_GRID',
      message: `${who}, region "${region.name}": maxEdgeLength is ${region.maxEdgeLength} px; required at least one texel, ${r6(1 / pageScale)} px at pageScale ${pageScale}`,
    };
  }
  // A function of the polygon alone: a reduction step has it handed back by its `StepRasters` (issue #1253).
  const crossing = steps === null ? findSelfIntersection(region.polygon) : steps.polygonCrossing(region.polygon, () => findSelfIntersection(region.polygon));
  if (crossing !== null) {
    return {
      code: 'REGION_SELF_INTERSECTS',
      message: `${who}, region "${region.name}": polygon edges ${crossing[0]} and ${crossing[1]} meet; required a strictly simple polygon (findSelfIntersection)`,
    };
  }
  return null;
}

interface Edge {
  a: number;
  b: number;
  length: number;
}

/**
 * The rows of every region: `MQ_MAX_EDGE` (§5's `L(R)`), `MQ_TRANSITION` (its
 * graded band, only where the band has width) and `MQ_FILL_DISTANCE` (`h(R)`,
 * sampled, informational).
 *
 * Which edges a region holds is `edgeIsHeldByRegion`'s answer and nothing
 * else's: an edge that only touches the band's outer boundary at one point,
 * from outside, is not held (rig-parts#126). One bound per edge, the smallest
 * applicable anywhere on it (P16): `L0` of every region whose closed polygon it
 * meets, and `L0 + grade·d` of every other region that holds it, `d` its
 * distance from that region. A row's value is the edge whose
 * length most exceeds its own bound — so the row fails exactly when some edge
 * it covers is over — and the row names that edge and that bound.
 *
 * `MQ_FILL_DISTANCE` reads the art pixels whose centre lies in the region's
 * closed polygon, a function of the art and the polygon alone: a reduction
 * step has it handed back by its `StepRasters` (`regionPixels`, issue #1253)
 * rather than testing every art pixel against the polygon again.
 */
function regionRows(input: MeshMeasureInput, outline: MeshOutline, hullPolygon: readonly Pt[], rasters: ArtRasters, steps: StepRasters | null): Built[] {
  const { attachment, source, art } = input;
  const who = `attachment ${nameOf(attachment)}`;
  const scale = art.frame.pageScale;
  const points: Pt[] = source.points;
  const out: Built[] = [];
  const spec = (code: string, unit: MeasureRow['unit'], region: string): RowSpec => ({ code, unit, region, attachment });
  const encoded = meshEdges(points.length, source.triangles, outline.hull);
  const edges: Edge[] = [];
  for (let i = 0; i < encoded.length; i += 2) {
    const a = encoded[i] / 2;
    const b = encoded[i + 1] / 2;
    edges.push({ a: Math.min(a, b), b: Math.max(a, b), length: hypot2(points[b][0] - points[a][0], points[b][1] - points[a][1]) });
  }
  edges.sort((p, q) => p.a - q.a || p.b - q.b);

  // Each edge's answers for a region: computed here, or — on a reduction step — carried by its `StepRasters` from
  // the last reading of the region for an edge with the same two ends (`regionEdges`, issue #1253).
  const readings = new Map<RefinementRegion, RegionEdgeReading | null>();
  const readingOf = (region: RefinementRegion): RegionEdgeReading | null => {
    if (!readings.has(region)) readings.set(region, steps === null ? null : steps.regionEdges(region.polygon, region.transition));
    return readings.get(region)!;
  };
  const meetsOf = (region: RefinementRegion, e: Edge): boolean => {
    const record = readingOf(region)?.entry(points[e.a], points[e.b]);
    if (record === undefined) return segmentMeetsPolygon(points[e.a], points[e.b], region.polygon);
    if (record.meets === undefined) record.meets = segmentMeetsPolygon(points[e.a], points[e.b], region.polygon);
    return record.meets;
  };
  const heldOf = (region: RefinementRegion, e: Edge): number | null => {
    const held = (): number | null => heldDistance(points[e.a], points[e.b], region);
    const record = readingOf(region)?.entry(points[e.a], points[e.b]);
    if (record === undefined) return held();
    if (record.held === undefined) record.held = held();
    return record.held;
  };

  // Which regions are measurable, and the one refusal of each that is not.
  const live: RefinementRegion[] = [];
  const refusals = new Map<string, string>();
  for (const region of input.targets.regions) {
    let refusal = regionRefusal(region, scale, who, steps);
    if (refusal === null) {
      const poly: Pt[] = region.polygon;
      const meets = edges.some((e) => meetsOf(region, e)) || poly.some((p) => inClosedPolygon(p, hullPolygon));
      if (!meets) {
        refusal = {
          code: 'REGION_OUTSIDE_ART',
          message: `${who}, region "${region.name}": the polygon does not meet the mesh's hull anywhere, so clipped to it the region is empty; required a region that meets the hull`,
        };
      }
    }
    if (refusal === null) live.push(region);
    else refusals.set(region.name, `${refusal.code}: ${refusal.message}`);
  }

  /**
   * Per measurable region, per edge (in `edges` order): the edge's distance
   * from the closed polygon when the region holds it (`edgeIsHeldByRegion`,
   * the one definition the refinement reads too), null when it does not.
   */
  const holds = new Map<RefinementRegion, Array<number | null>>();
  for (const region of live) {
    holds.set(
      region,
      edges.map((e) => heldOf(region, e)),
    );
  }
  const edgeIndex = new Map(edges.map((e, i) => [e, i]));

  /** Every bound that applies to an edge, from every measurable region that holds it, and the smallest. */
  const boundOf = (e: Edge): number | null => {
    let bound: number | null = null;
    const i = edgeIndex.get(e)!;
    for (const region of live) {
      const d = holds.get(region)![i];
      if (d === null) continue;
      const here = d === 0 ? region.maxEdgeLength : r6(region.maxEdgeLength + region.grade * d);
      if (bound === null || here < bound) bound = here;
    }
    return bound;
  };

  /** The worst edge of a set: the largest length over its own bound, ties to the smaller (a, b). */
  const worstOf = (set: readonly Edge[]): { edge: Edge; bound: number } | null => {
    let best: { edge: Edge; bound: number; excess: number } | null = null;
    for (const e of set) {
      const bound = boundOf(e);
      if (bound === null) continue;
      const excess = r6(e.length) - bound;
      if (best === null || excess > best.excess) best = { edge: e, bound, excess };
    }
    return best === null ? null : { edge: best.edge, bound: best.bound };
  };

  const floorOf = (name: string): number => input.regionArtSamples.find((f) => f.region === name)!.minArtSamples;
  const { mask, threshold } = art;
  const artBits = rasters.artBits();

  for (const region of input.targets.regions) {
    const refused = refusals.get(region.name);
    if (refused !== undefined) {
      out.push(unmeasuredRow(spec('MQ_MAX_EDGE', 'px', region.name), 'refused', refused, true));
      out.push(unmeasuredRow(spec('MQ_TRANSITION', 'px', region.name), 'refused', refused, true));
      out.push(unmeasuredRow(spec('MQ_FILL_DISTANCE', 'px', region.name), 'refused', refused, false));
      continue;
    }
    const poly: Pt[] = region.polygon;
    const held = holds.get(region)!;
    const inside = edges.filter((_, i) => held[i] === 0);
    const maxSpec = spec('MQ_MAX_EDGE', 'px', region.name);
    const inWorst = worstOf(inside);
    if (inWorst === null) {
      out.push(unmeasuredRow(maxSpec, 'not-measurable', `${who}, region "${region.name}": no triangle edge meets the closed polygon — it lies inside one triangle — so L(R) is a maximum over no edge`, true));
    } else {
      out.push(measuredRow(maxSpec, r6(inWorst.edge.length), { op: '<=', value: inWorst.bound }, { at: { edge: [inWorst.edge.a, inWorst.edge.b] } }, true));
    }
    if (region.transition > 0) {
      const banded = edges.filter((_, i) => held[i] !== null && held[i]! > 0);
      const bandWorst = worstOf(banded);
      const transitionSpec = spec('MQ_TRANSITION', 'px', region.name);
      if (bandWorst === null) {
        out.push(unmeasuredRow(transitionSpec, 'not-measurable', `${who}, region "${region.name}": no triangle edge lies in the ${region.transition} px band outside the polygon`, true));
      } else {
        out.push(measuredRow(transitionSpec, r6(bandWorst.edge.length), { op: '<=', value: bandWorst.bound }, { at: { edge: [bandWorst.edge.a, bandWorst.edge.b] } }, true));
      }
    }

    // h(R): art pixel centres inside the region clipped to the hull, each to its nearest mesh vertex. The art
    // pixels inside the region come in ascending order, so the scan below visits what a scan of every art pixel
    // would keep, in the same order.
    const centreOf = (i: number): Pt => [((i % mask.width) + 0.5) / scale, (Math.floor(i / mask.width) + 0.5) / scale];
    const inRegion = (): Int32Array => {
      // `inClosedPolygon` of every art pixel centre, by scanline (`closedPolygonCentres`, issue #1263).
      const inside = closedPolygonCentres(poly, mask.width, mask.height, scale);
      const kept: number[] = [];
      for (let i = 0; i < artBits.length; i++) if (artBits[i] && inside[i]) kept.push(i);
      return Int32Array.from(kept);
    };
    const regionPixels = steps === null ? inRegion() : steps.regionPixels(poly, inRegion);
    let count = 0;
    let worst = -1;
    let worstAt = -1;
    const visit = (i: number, nearest: number): void => {
      count++;
      if (nearest > worst) {
        worst = nearest;
        worstAt = i;
      }
    };
    const distance = (i: number, p: Pt): number => {
      const centre = centreOf(i);
      return hypot2(p[0] - centre[0], p[1] - centre[1]);
    };
    if (steps === null) {
      for (const i of regionPixels) {
        const centre = centreOf(i);
        if (!inClosedPolygon(centre, hullPolygon)) continue;
        let nearest = Infinity;
        for (const p of points) nearest = Math.min(nearest, hypot2(p[0] - centre[0], p[1] - centre[1]));
        visit(i, nearest);
      }
    } else {
      // A reduction step: the pixels in the hull and their nearest distances carried from the last reading (issue #1253).
      const carried = steps.regionFill(poly, { pixels: regionPixels, centre: centreOf, hull: hullPolygon, points, inHull: (i) => inClosedPolygon(centreOf(i), hullPolygon), distance });
      for (let j = 0; j < carried.inside.length; j++) visit(carried.inside[j], carried.nearest[j]);
    }
    const fillSpec = spec('MQ_FILL_DISTANCE', 'px', region.name);
    const floor = floorOf(region.name);
    const sampled = { threshold, connectivity: null, samples: count };
    const sampling = { domain: 'art pixel centres inside the region and the hull', count };
    let fill: Built;
    if (count < floor) {
      fill = unmeasuredRow(fillSpec, 'not-measurable', `${who}, region "${region.name}" holds ${count} art sample(s) inside the hull at alpha >= ${threshold}; required at least ${floor} (P9)`, false);
    } else {
      fill = measuredRow(fillSpec, r6(worst), null, { at: { pixel: [worstAt % mask.width, Math.floor(worstAt / mask.width)] } }, false);
    }
    fill.row.art = sampled;
    fill.row.sampling = sampling;
    out.push(fill);
  }
  return out;
}

// ---------------------------------------------------------------------------
// the echo, and the document's text
// ---------------------------------------------------------------------------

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
