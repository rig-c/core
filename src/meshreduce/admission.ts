import { rasteriseTriangles } from '../mesh/raster.ts';
import type { ArtRasters } from '../meshrasters.ts';
import type { AttachmentRef, SourceMesh } from '../meshquality/contract/geometry.ts';
import type { MeshReductionInput } from '../meshquality/contract/inputs.ts';
import { deformName, layoutOf } from './deform.ts';
import { edgeKey } from './edges.ts';
import { Stop, nameOf, sameRef, type ReductionPlant } from './state.ts';

export type Refuse = (code: string, message: string) => never;

/** The entry supplies the shared validators and the public error class's throwing path. */
interface ReductionChecks {
  refuse: Refuse;
  validateLines: (who: string, field: string, lines: unknown, mesh: SourceMesh) => void;
  validateMotionAmplitude: (who: string, amplitude: unknown) => void;
  validateReductionSkinning: (who: string, skinning: unknown) => void;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isRef(value: unknown): value is AttachmentRef {
  return isObject(value) && typeof value.slot === 'string' && value.slot !== '' && typeof value.attachment === 'string' && value.attachment !== '' && (value.skin === null || typeof value.skin === 'string');
}

// ---------------------------------------------------------------------------
// validation — what is refused by a throw, before anything is measured
// ---------------------------------------------------------------------------

function checkFit(who: string, field: string, fit: unknown, refuse: Refuse): void {
  if (fit === undefined || fit === null || !isObject(fit)) refuse('REDUCE_INPUT_MISSING', `${who}: ${field} is ${JSON.stringify(fit)}; required { minCoverage, maxOvershoot, maxUndercut } — no field has a default`);
  if (!isFiniteNumber(fit.minCoverage) || fit.minCoverage < 0 || fit.minCoverage > 1) refuse('REDUCE_INPUT_MISSING', `${who}: ${field}.minCoverage is ${JSON.stringify(fit.minCoverage)}; required a fraction in 0..1`);
  // `null` is a bound declared absent (issue #1254): measured, reported `undeclared`, never gating. A field left
  // out is not the same thing and stays refused — `JSON.stringify` names it `undefined` in the message.
  for (const k of ['maxOvershoot', 'maxUndercut'] as const) {
    const v = fit[k];
    if (v !== null && (!isFiniteNumber(v) || v < 0)) refuse('REDUCE_INPUT_MISSING', `${who}: ${field}.${k} is ${JSON.stringify(v)}; required a finite number of px, 0 or more, or null (declared absent: measured, reported undeclared)`);
  }
}

/**
 * The fields a reduction reads and a measurement does not, refused by name. The
 * art, the mesh's arrays, the regions' shapes and the sample floors are refused
 * by `measureMeshQuality`'s own validation when the source is first measured,
 * with the same codes.
 */
export function validateReduction(input: MeshReductionInput, checks: ReductionChecks, plant: ReductionPlant | null = null): void {
  const refuse: Refuse = checks.refuse;
  const { validateLines, validateMotionAmplitude, validateReductionSkinning } = checks;
  if (!isObject(input)) refuse('REDUCE_INPUT_MISSING', `the input is ${JSON.stringify(input)}; required a MeshReductionInput object`);
  if (!isRef(input.attachment)) refuse('REDUCE_INPUT_MISSING', `attachment is ${JSON.stringify(input.attachment)}; required { skin: string | null, slot: string, attachment: string }`);
  const who = `attachment ${nameOf(input.attachment)}`;
  checkFit(who, 'sourceBounds', input.sourceBounds, refuse);
  const t = input.targets;
  if (!isObject(t)) refuse('REDUCE_INPUT_MISSING', `${who}: targets is ${JSON.stringify(t)}; required { artFit, maxBoundaryDeviation, regions }`);
  checkFit(who, 'targets.artFit', t.artFit, refuse);
  if (!isFiniteNumber(t.maxBoundaryDeviation) || t.maxBoundaryDeviation < 0) {
    refuse('REDUCE_INPUT_MISSING', `${who}: targets.maxBoundaryDeviation is ${JSON.stringify(t.maxBoundaryDeviation)}; required a finite number of px, 0 or more (P13: the required preservation bound)`);
  }
  if (!Array.isArray(t.regions)) refuse('REDUCE_INPUT_MISSING', `${who}: targets.regions is ${JSON.stringify(t.regions)}; required a list (empty when none)`);
  const b = input.budget;
  if (!isObject(b) || !Number.isInteger(b.maxCandidates) || (b.maxCandidates as number) < 0) {
    refuse('REDUCE_INPUT_MISSING', `${who}: budget is ${JSON.stringify(b)}; required { maxCandidates: a whole number, 0 or more } — the work bound has no default`);
  }
  if ('stopAfterAccepted' in input && input.stopAfterAccepted !== undefined && (!Number.isInteger(input.stopAfterAccepted) || input.stopAfterAccepted < 0)) {
    refuse('REDUCE_INPUT_MISSING', `${who}: stopAfterAccepted is ${JSON.stringify(input.stopAfterAccepted)}; required a whole number of accepted steps, 0 or more, or the field left out (issue #1268: replay to that step)`);
  }
  if ('boundaryRuns' in input && input.boundaryRuns !== undefined) {
    const runs: unknown = input.boundaryRuns;
    if (!isObject(runs) || !Number.isInteger(runs.maxVertices) || (runs.maxVertices as number) < 2) {
      refuse('REDUCE_INPUT_MISSING', `${who}: boundaryRuns is ${JSON.stringify(runs)}; required { maxVertices: a whole number, 2 or more } — the longest run one chord may replace, which has no default — or the field left out (issue #1279: no run is tried)`);
    }
  }
  if ('retriangulate' in input && input.retriangulate !== undefined && input.retriangulate !== 'delaunay') {
    refuse('REDUCE_INPUT_MISSING', `${who}: retriangulate is ${JSON.stringify(input.retriangulate)}; required "delaunay" — the kept vertices re-triangulated by Delaunay edge flips once the reduction ends — or the field left out (issue #1283: the triangles the removals leave)`);
  }
  if ('removalOrder' in input && input.removalOrder !== undefined && input.removalOrder !== 'deformation-load') {
    refuse('REDUCE_INPUT_MISSING', `${who}: removalOrder is ${JSON.stringify(input.removalOrder)}; required "deformation-load" — single removals in ascending predicted deformation load, ties by source index — or the field left out (issue #1283: ascending source index)`);
  }
  if ('explainKept' in input && input.explainKept !== undefined && input.explainKept !== 'by-row' && input.explainKept !== 'by-vertex') {
    refuse('REDUCE_INPUT_MISSING', `${who}: explainKept is ${JSON.stringify(input.explainKept)}; required "by-row" — what refused the kept source vertices in the last removal pass, counted per reason — or "by-vertex" — those counts and every kept source vertex listed — or the field left out (issue #1374: no such block)`);
  }
  // Issue #1287: refused here, before the admission measurement and any step, in the measurement's own words — the
  // admission does not carry the field, and a call whose source is refused never reaches the one measurement that does.
  if (plant !== 'amplitude-unvalidated') validateMotionAmplitude(who, input.motionAmplitude);
  // Issue #1295: refused before any work in the measurement's own words, under `targets.skinning`.
  validateReductionSkinning(who, t.skinning);
  const src = input.source;
  if (!isObject(src) || !Array.isArray(src.points)) refuse('REDUCE_INPUT_MISSING', `${who}: source is not { points, uvs, triangles, hull, weights }`);
  const n = src.points.length;
  // Issue #1326: refused before any work, in the measurement's words. A source too malformed to index is left to the
  // admission measurement, which refuses it by its own code before anything reads a line.
  if ('lines' in input && input.lines !== undefined) {
    const readable =
      src.points.findIndex((q) => !Array.isArray(q) || q.length !== 2 || !isFiniteNumber(q[0]) || !isFiniteNumber(q[1])) === -1 &&
      Array.isArray(src.triangles) &&
      src.triangles.findIndex((v) => !Number.isInteger(v)) === -1 &&
      Number.isInteger(src.hull);
    if (readable || !Array.isArray(input.lines)) validateLines(who, 'lines', input.lines, src);
  }

  const p = input.protect;
  if (p === undefined || p === null || !isObject(p)) refuse('REDUCE_INPUT_MISSING', `${who}: protect is ${JSON.stringify(p)}; required a ProtectedFeatures — a reduction has no default protection (P20)`);
  if (typeof p.hull !== 'boolean') refuse('REDUCE_INPUT_MISSING', `${who}: protect.hull is ${JSON.stringify(p.hull)}; required true or false (P20: no default inside the operation)`);
  if (!Array.isArray(p.vertices) || !Array.isArray(p.edges) || !Array.isArray(p.regionBoundaries) || !Array.isArray(p.influences) || !(p.weightJump === null || (isFiniteNumber(p.weightJump) && p.weightJump >= 0))) {
    refuse('REDUCE_INPUT_MISSING', `${who}: protect is not { hull, vertices, edges, regionBoundaries, weightJump, influences } with lists and a weightJump that is null or 0 or more`);
  }
  // Check indexed entries before a hole can be skipped, copied or read as undefined by the reducer.
  for (const [i, v] of p.vertices.entries()) {
    if (!Number.isInteger(v) || v < 0 || v >= n) refuse('REDUCE_INPUT_MISSING', `${who}: protect.vertices[${i}] is ${JSON.stringify(v)}; required a source vertex index in 0..${n - 1}`);
  }
  const sourceEdges = new Set<string>();
  if (Array.isArray(src.triangles)) {
    for (let i = 0; i + 2 < src.triangles.length; i += 3) {
      const tri = [src.triangles[i], src.triangles[i + 1], src.triangles[i + 2]];
      for (let k = 0; k < 3; k++) sourceEdges.add(edgeKey(tri[k], tri[(k + 1) % 3]));
    }
  }
  for (const [i, e] of p.edges.entries()) {
    if (!Array.isArray(e) || e.length !== 2 || !Number.isInteger(e[0]) || !Number.isInteger(e[1]) || !sourceEdges.has(edgeKey(e[0], e[1]))) {
      refuse('REDUCE_INPUT_MISSING', `${who}: protect.edges[${i}] is ${JSON.stringify(e)}; required a pair of source indices that is an edge of a source triangle`);
    }
  }
  const regionNames = new Set(t.regions.map((r) => (isObject(r) ? r.name : undefined)));
  for (const [i, name] of p.regionBoundaries.entries()) {
    if (typeof name !== 'string' || !regionNames.has(name)) refuse('REDUCE_INPUT_MISSING', `${who}: protect.regionBoundaries[${i}] is ${JSON.stringify(name)}, which no region in targets.regions is; required a declared region's name`);
  }

  const weighted = src.weights !== null && src.weights !== undefined;
  const order = input.boneOrder;
  if (weighted) {
    const lim = input.influences;
    if (lim === undefined || lim === null || !isObject(lim)) refuse('REDUCE_INPUT_MISSING', `${who}: influences is ${JSON.stringify(lim)} on a weighted source; required { maxInfluences, minWeight } — stated on every weighted call, never inherited (P19)`);
    if (!Number.isInteger(lim.maxInfluences) || lim.maxInfluences < 1) refuse('REDUCE_INPUT_MISSING', `${who}: influences.maxInfluences is ${JSON.stringify(lim.maxInfluences)}; required a whole number >= 1`);
    if (!isFiniteNumber(lim.minWeight) || lim.minWeight < 0 || lim.minWeight >= 1) refuse('REDUCE_INPUT_MISSING', `${who}: influences.minWeight is ${JSON.stringify(lim.minWeight)}; required a share in 0..1 (0 drops only shares that are zero on the weight grid)`);
    if (!Array.isArray(order) || order.findIndex((x) => typeof x !== 'string') !== -1) refuse('REDUCE_INPUT_MISSING', `${who}: boneOrder is ${JSON.stringify(order)} on a weighted source; required the skeleton's bone names in order (correction 1: the weight tie-break)`);
    if (new Set(order).size !== order.length) refuse('REDUCE_INPUT_MISSING', `${who}: boneOrder names a bone twice; required each bone once`);
    const known = new Set(order);
    if (Array.isArray(src.weights)) {
      src.weights.forEach((vertex, i) => {
        if (!Array.isArray(vertex)) return;
        for (const bnd of vertex) {
          if (isObject(bnd) && typeof bnd.bone === 'string' && !known.has(bnd.bone)) refuse('REDUCE_INPUT_MISSING', `${who}: source.weights[${i}] binds "${bnd.bone}", which boneOrder does not name; required every bound bone in boneOrder`);
          if (isObject(bnd) && isFiniteNumber(bnd.weight) && bnd.weight < 0) refuse('REDUCE_INPUT_MISSING', `${who}: source.weights[${i}] gives "${String(bnd.bone)}" the weight ${bnd.weight}; required 0 or more`);
        }
      });
    }
    for (const [i, bone] of p.influences.entries()) {
      if (!known.has(bone)) refuse('REDUCE_INPUT_MISSING', `${who}: protect.influences[${i}] is ${JSON.stringify(bone)}, which boneOrder does not name; required a bone of the skeleton`);
    }
  } else if (order !== null && (!Array.isArray(order) || order.findIndex((x) => typeof x !== 'string') !== -1)) {
    refuse('REDUCE_INPUT_MISSING', `${who}: boneOrder is not a list of bone names; required that, or null`);
  }

  for (const field of ['minArtSamples', 'regionArtSamples', 'preset'] as const) {
    if (input[field] === undefined) refuse('REDUCE_INPUT_MISSING', `${who}: ${field} is missing; required a value — no field has a default`);
  }
  if (!Array.isArray(input.linkedMeshes)) refuse('REDUCE_INPUT_MISSING', `${who}: linkedMeshes is ${JSON.stringify(input.linkedMeshes)}; required a list of the source's linked meshes (empty when none)`);
  for (const [i, ref] of input.linkedMeshes.entries()) {
    if (!isRef(ref)) refuse('REDUCE_INPUT_MISSING', `${who}: linkedMeshes[${i}] is ${JSON.stringify(ref)}; required an AttachmentRef`);
  }
  if (!Array.isArray(input.deform)) refuse('REDUCE_INPUT_MISSING', `${who}: deform is ${JSON.stringify(input.deform)}; required a list of the deform timelines keyed on the attachment and its linked meshes (empty when none)`);
  for (const [i, tl] of input.deform.entries()) {
    if (!isObject(tl) || typeof tl.animation !== 'string' || tl.animation === '' || !isRef(tl.attachment) || !Array.isArray(tl.keys)) {
      refuse('REDUCE_INPUT_MISSING', `${who}: deform[${i}] is not { animation, attachment, keys }; required that`);
    }
    if (!sameRef(tl.attachment, input.attachment) && !input.linkedMeshes.some((l) => sameRef(l, tl.attachment))) {
      refuse('REDUCE_INPUT_MISSING', `${who}: deform[${i}] (animation "${tl.animation}") is keyed on ${nameOf(tl.attachment)}, which is neither the attachment nor a listed linked mesh; required one of those`);
    }
    for (const [k, key] of tl.keys.entries()) {
      const at = `${who}: deform[${i}] (animation "${tl.animation}") key ${k}`;
      if (!isObject(key) || !isFiniteNumber(key.time)) refuse('REDUCE_INPUT_MISSING', `${at} has no finite time; required one`);
      if (key.kind === 'vertices') {
        if (!Number.isInteger(key.offset) || key.offset < 0) refuse('REDUCE_INPUT_MISSING', `${at}: offset is ${JSON.stringify(key.offset)}; required a whole index into the deform array, 0 or more`);
        if (!Array.isArray(key.vertices) || key.vertices.findIndex((v) => !isFiniteNumber(v)) !== -1) refuse('REDUCE_INPUT_MISSING', `${at}: vertices is not a list of finite numbers; required the run as the compiler emits it`);
      } else if (key.kind !== 'setup' && key.kind !== 'transform') {
        refuse('REDUCE_INPUT_MISSING', `${at}: kind is ${JSON.stringify((key as { kind: unknown }).kind)}; required "setup", "vertices" or "transform"`);
      }
    }
  }
}

/** Refused before any work (P18): a deform timeline keyed on a linked mesh, whose own keys this remap does not carry; and a run past the source's array (A35). */
export function checkDeformBeforeWork(input: MeshReductionInput, refuse: Refuse): void {
  const layout = layoutOf(input.source.weights, input.source.points.length);
  const length = layout.start.length === 0 ? 0 : layout.start[layout.start.length - 1] + layout.width[layout.width.length - 1];
  for (const tl of input.deform) {
    const linked = !sameRef(tl.attachment, input.attachment);
    tl.keys.forEach((key, k) => {
      if (linked && key.kind !== 'setup') {
        throw new Stop(
          'unsupported-topology',
          'REDUCE_DEFORM_INDEXED',
          `attachment ${nameOf(input.attachment)}: ${deformName(tl.animation, tl.attachment, k, key.time)} is keyed on a linked mesh of ${nameOf(input.attachment)}; required keys on the source attachment only — a linked mesh's own vertex-indexed keys are not remapped by this operation, and a linked mesh that inherits plays the source's remapped keys`,
        );
      }
      if (key.kind === 'vertices' && key.offset + key.vertices.length > length) {
        refuse(
          'REDUCE_INPUT_MISSING',
          `attachment ${nameOf(input.attachment)}: ${deformName(tl.animation, tl.attachment, k, key.time)} writes deform-array entries ${key.offset}..${key.offset + key.vertices.length - 1}; required within the source's ${length} (A35)`,
        );
      }
    });
  }
}

/** §4: full coverage asked of a source that touches no pixel of some art island is refused, never met by deleting art. */
export function checkIslands(input: MeshReductionInput, who: string, rasters: ArtRasters): void {
  if (input.targets.artFit.minCoverage !== 1) return;
  const { mask, frame } = input.art;
  const { label, sizes } = rasters.islands();
  const onGrid = input.source.points.map(([x, y]): [number, number] => [x * frame.pageScale, y * frame.pageScale]);
  const covered = rasteriseTriangles(onGrid, input.source.triangles, mask.width, mask.height);
  const touched = new Set<number>();
  for (let i = 0; i < label.length; i++) if (label[i] && covered[i]) touched.add(label[i]);
  for (let island = 1; island <= sizes.length; island++) {
    if (touched.has(island) || sizes[island - 1] === 0) continue;
    const at = label.indexOf(island);
    throw new Stop(
      'invalid-input',
      'REDUCE_ISLAND_UNREACHED',
      `${who}: the art island of ${sizes[island - 1]} pixel(s) at (${at % mask.width}, ${Math.floor(at / mask.width)}) has no pixel the source covers, and targets.artFit.minCoverage is 1; required a source that reaches every island when full coverage is asked — art is never deleted to meet a bound (§4)`,
    );
  }
}
