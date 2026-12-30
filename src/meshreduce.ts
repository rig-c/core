/**
 * Mesh reduction and local refinement — stage B2 of the contract in
 * docs/MESH_REDUCTION.md (issue #1221, stage B: issue #1224).
 *
 * One operation is exported, `reduceMesh` — `reduceMeshWith` is the same
 * operation over art rasters the caller made — and it is two operations
 * composed:
 *
 * 1. **Refinement** (`refineRegions`) inserts vertices inside the union of the
 *    declared regions and their bands until §5's `L(R)` holds on every edge
 *    that meets each region — a coarse source is refined, never refused
 *    (correction 3).
 * 2. **Reduction** (`removeVertices`) then removes source vertices one at a
 *    time, retriangulating the hole each leaves, and takes a step only when
 *    every bound the caller declared still holds after it — the region bounds
 *    included, so the reduction cannot undo the refinement.
 *
 * Each is its own function with its own entry and exit, so a control can run
 * one with the other idle — regions empty, or every source vertex protected —
 * which is the shape the consumer asked for (rig-parts#126, comment
 * 6042150608: "separate composed operations … with independently passing
 * controls for each").
 *
 * ## What every step is held to
 *
 * Each candidate step is measured by `measureMeshQuality` (`src/meshquality.ts`)
 * — no row is re-implemented here; the call reads it as `measureMeshQualityWith`
 * over the art's rasters taken once at admission (`src/meshrasters.ts`, issue
 * #1240), and as `measureMeshQualityStep` carried from the last step's
 * measurement (`StepRasters`, issue #1246), each of which returns the same
 * report — and taken only when every row the caller's
 * contract requires is `pass`: the art fit at `targets.artFit` (an overshoot or
 * undercut bound declared `null` is measured and never required), the boundary
 * deviation from the source hull at `targets.maxBoundaryDeviation`, the minimum
 * angle when declared, orientation and degeneracy at 0, and every region's
 * `MQ_MAX_EDGE` and `MQ_TRANSITION`. Before the measurement, the structural
 * conditions a row cannot see: the hole's link polygon is strictly simple and
 * ear-clips, the outline is still one loop, every protected source edge is
 * still an edge, and no new edge joins two vertices whose weight vectors differ
 * by more than `weightJump` (§6, conditions (a) and (b)).
 *
 * ## The order, which is the determinism (A18)
 *
 * The reduction sweeps the surviving SOURCE vertices in ascending source index,
 * one removal attempted per vertex per pass; a step taken stays taken and the
 * sweep continues with the next index. A pass in which no step is taken ends
 * the reduction (`no-further-valid-reduction`, naming the constraint that
 * blocked the last attempt). Inserted vertices are never candidates: they exist
 * to meet `L(R)`, and removing one is undoing the refinement.
 *
 * With `boundaryRuns` (issue #1279, opt-in) each pass first sweeps boundary
 * runs — 2 to `maxVertices` consecutive source-hull vertices of the outline
 * replaced by one chord, as one step held to every row a single removal is —
 * and then the single removals as above (`removeVertices` states the order).
 * Every accepted operation is one `acceptedAt` entry and one unit of
 * `stopAfterAccepted`.
 *
 * With `removalOrder: 'deformation-load'` (issue #1283, opt-in) each pass's
 * single removals are attempted in ascending predicted deformation load, ties
 * by source index, ranked once at the start of those singles (`loadOrder`);
 * every attempt is still a candidate, held exactly as before.
 *
 * ## The triangulation post-pass (issue #1283, opt-in)
 *
 * With `retriangulate: 'delaunay'`, once the reduction ends — a replay's stop
 * included — the kept vertices are re-triangulated by Delaunay edge flips that
 * never touch the outline, a protected edge or an edge a region holds
 * (`delaunayFlips`), and the result is taken whole only when every required
 * row passes on it, else refused whole and named (`retriangulateResult`). It
 * is not a step: no candidate, no `acceptedAt` entry, so a replay and the
 * budget cut at the same step end on the same state and the same pass.
 *
 * ## The amplitude (issue #1287, opt-in)
 *
 * With `motionAmplitude`, the result's own measurement reads it, so the
 * report's `MQ_ALLOCATION_CONTRAST` and `MQ_DEFORM_LOAD` are measured rather
 * than `not-measurable`. No other measurement of the call is handed it — no
 * step is decided by either row, and no report carries the other
 * measurements' rows (`amplitudeOf`) — so the mesh and every step are the
 * call's without it.
 *
 * ## The skinning residual (issue #1295, opt-in)
 *
 * With `targets.skinning` and a number for its `maxResidual`, every removal,
 * boundary run and post-pass whose required rows all pass is also held to
 * `MQ_SKINNING_RESIDUAL` against the call's own source — the original, never a
 * previous step — and refused by name when it is over; the refinement's outcome
 * is held to it before any removal. The value is carried per sample
 * (`SkinningCarry`, `src/meshskinning.ts`), so a step recomputes only the samples
 * of the triangles it changed; the result's own measurement reads the row in
 * full. Left out, nothing here reads it and the call is the one it was.
 *
 * ## What refused each kept vertex (issue #1374, opt-in)
 *
 * With `explainKept`, the pass that ends the reduction having taken nothing
 * keeps each single removal's refusal and names it once the pass is over — the
 * working mesh is then the one every attempt in it was tried on, so a refusal
 * the deviation floor decided is measured as `blockingConstraint`'s is — and the
 * result's `changes.kept` counts the kept source vertices per reason, boundary
 * and interior (`keptOf`). No step, order or mesh reads it.
 *
 * A removal whose deviation floor — the furthest removed source-hull vertex
 * from the candidate's outline, which `MQ_BOUNDARY_DEVIATION` can only exceed —
 * is over the bound is refused without the measurement; its name, when read,
 * is the measurement's (`tryOperation`). No result reads differently.
 *
 * The refinement measures, takes the first failing region row in report order
 * (code, then region name) and splits that row's worst edge. When an end of
 * the edge lies outside the region and its band, the split is where the edge
 * leaves the band, so the piece to that end only touches the band's outer
 * boundary and `edgeIsHeldByRegion` — the one definition the rows read —
 * exempts it (rig-parts#126). Otherwise the split is at the midpoint when
 * the midpoint lies in the region or its band, else at the point of the edge
 * inside them nearest the midpoint. A region no edge meets — one
 * inside a single triangle — gets the first vertex of its polygon inserted into
 * the triangle that holds it. Every inserted position is on the `r6` grid.
 *
 * ## What it never does
 *
 * - **Invent a value.** Every bound, floor, limit and the budget are inputs; a
 *   missing one is `REDUCE_INPUT_MISSING`, thrown.
 * - **Resample a survivor.** A surviving vertex keeps its position, UV and
 *   bindings bit for bit (P19); only the order of its bindings is the canonical
 *   one (strongest first, `boneOrder` on a tie).
 * - **Bind.** A `SourceMesh` names bones and carries no bind coordinates, and
 *   the input carries no bone transforms, so an inserted vertex's weights are
 *   by bone name exactly as a source vertex's are; the compiler binds them, as
 *   `bindWeightedVertices` binds every generated mesh.
 * - **Claim a minimum.** A local stop is reported as one.
 * - Pose, or link the runtime. Pure: no clock, no randomness, nothing from the
 *   compiler.
 */
import {
  MeshError,
  MeshReductionError,
  checkHullOrder,
  distanceToSegment,
  earClip,
  meshEdges,
  r6,
  rasteriseTriangles,
  signedArea,
  traceOutline,
} from './mesh.ts';
import {
  lineDeviationRows,
  measureMeshQualityStep,
  measureMeshQualityWith,
  validateLines,
  validateMotionAmplitude,
  type AcceptedOperation,
  type AttachmentRef,
  type EffectiveSettings,
  type MeasureRow,
  type MeshCounts,
  type MeshMeasureInput,
  type MeshQualityReport,
  type MeshReductionInput,
  type ReductionChanges,
  type RefinementRegion,
  type Retriangulation,
  type SourceMesh,
  type StopNotReached,
  type Termination,
} from './meshquality.ts';
import { artRastersOf, stepRastersOf, type ArtRasters, type StepRasters } from './meshrasters.ts';
import { deformName, keyedSourceVertices, layoutOf, remapDeform } from './meshreduce/deform.ts';
import { NEW_VERTEX, degenerateInsertion, degenerateSplit } from './meshreduce/degeneracy.ts';
import { auditEdgeSet, edgeKey, pairKey, protectionOf } from './meshreduce/edges.ts';
import { MONOTONICITY_NOT_PROMISED, delaunayFlips } from './meshreduce/flips.ts';
import { chordsForRun, lineRunOf, lineStructure, touchedLines } from './meshreduce/lines.ts';
import { distanceToBoundary, inClosedPolygon, inRegionOrBand } from './meshreduce/polygon.ts';
import { removalOf, runRemovalOf } from './meshreduce/removal.ts';
import { effectiveOf, keptOf, reportOf } from './meshreduce/report.ts';
import { outerSplit, splitPoint } from './meshreduce/split.ts';
import {
  Stop,
  nameOf,
  refusalText,
  sameRef,
  type AttemptObserver,
  type AttemptRecord,
  type Canonical,
  type DeformKeyRef,
  type DegenerateWrite,
  type EdgeSetAudit,
  type FloorAudit,
  type FloorRefusal,
  type MeshReductionResult,
  type PhaseEnd,
  type Placement,
  type Pt,
  type ReducedMesh,
  type ReductionPlant,
  type Refusal,
  type RemappedDeformKey,
  type Run,
  type SkinningHooks,
  type SkinningInspection,
  type SkinningRun,
  type Work,
} from './meshreduce/state.ts';
import { amplitudeOf, artBoundAbsent, firstBlockingRow, rowName } from './meshreduce/targets.ts';
import { barycentric, fanPieces, splitPieces } from './meshreduce/triangles.ts';
import { edgeLoad, interpolate, sortBindings, weightJump } from './meshreduce/weights.ts';
import {
  SkinningCarry,
  skinningContract,
  skinningResidual,
  validateReductionSkinning,
  type CarryPlant,
  type CarryReading,
  type SkinningMeasureArgs,
  type SkinningResidualInput,
} from './meshskinning.ts';

export type {
  AmplitudePlant,
  AttemptObserver,
  AttemptRecord,
  DeformKeyRef,
  EdgeSetAudit,
  FloorAudit,
  KeptPlant,
  LinePlant,
  MeshReductionResult,
  OrderPlant,
  ReducedMesh,
  ReductionPlant,
  RefinementPlant,
  RemappedDeformKey,
  ReplayPlant,
  RetriangulationPlant,
  SkinningHooks,
  SkinningInspection,
  SkinningVetoPlant,
} from './meshreduce/state.ts';

function refuse(code: string, message: string): never {
  throw new MeshReductionError(code, message);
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

function checkFit(who: string, field: string, fit: unknown): void {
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
function validateReduction(input: MeshReductionInput, plant: ReductionPlant | null = null): void {
  if (!isObject(input)) refuse('REDUCE_INPUT_MISSING', `the input is ${JSON.stringify(input)}; required a MeshReductionInput object`);
  if (!isRef(input.attachment)) refuse('REDUCE_INPUT_MISSING', `attachment is ${JSON.stringify(input.attachment)}; required { skin: string | null, slot: string, attachment: string }`);
  const who = `attachment ${nameOf(input.attachment)}`;
  checkFit(who, 'sourceBounds', input.sourceBounds);
  const t = input.targets;
  if (!isObject(t)) refuse('REDUCE_INPUT_MISSING', `${who}: targets is ${JSON.stringify(t)}; required { artFit, maxBoundaryDeviation, regions }`);
  checkFit(who, 'targets.artFit', t.artFit);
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
    const readable = src.points.every((q) => Array.isArray(q) && q.length === 2 && isFiniteNumber(q[0]) && isFiniteNumber(q[1])) && Array.isArray(src.triangles) && src.triangles.every((v) => Number.isInteger(v)) && Number.isInteger(src.hull);
    if (readable || !Array.isArray(input.lines)) validateLines(who, 'lines', input.lines, src);
  }

  const p = input.protect;
  if (p === undefined || p === null || !isObject(p)) refuse('REDUCE_INPUT_MISSING', `${who}: protect is ${JSON.stringify(p)}; required a ProtectedFeatures — a reduction has no default protection (P20)`);
  if (typeof p.hull !== 'boolean') refuse('REDUCE_INPUT_MISSING', `${who}: protect.hull is ${JSON.stringify(p.hull)}; required true or false (P20: no default inside the operation)`);
  if (!Array.isArray(p.vertices) || !Array.isArray(p.edges) || !Array.isArray(p.regionBoundaries) || !Array.isArray(p.influences) || !(p.weightJump === null || (isFiniteNumber(p.weightJump) && p.weightJump >= 0))) {
    refuse('REDUCE_INPUT_MISSING', `${who}: protect is not { hull, vertices, edges, regionBoundaries, weightJump, influences } with lists and a weightJump that is null or 0 or more`);
  }
  p.vertices.forEach((v, i) => {
    if (!Number.isInteger(v) || v < 0 || v >= n) refuse('REDUCE_INPUT_MISSING', `${who}: protect.vertices[${i}] is ${JSON.stringify(v)}; required a source vertex index in 0..${n - 1}`);
  });
  const sourceEdges = new Set<string>();
  if (Array.isArray(src.triangles)) {
    for (let i = 0; i + 2 < src.triangles.length; i += 3) {
      const tri = [src.triangles[i], src.triangles[i + 1], src.triangles[i + 2]];
      for (let k = 0; k < 3; k++) sourceEdges.add(edgeKey(tri[k], tri[(k + 1) % 3]));
    }
  }
  p.edges.forEach((e, i) => {
    if (!Array.isArray(e) || e.length !== 2 || !sourceEdges.has(edgeKey(e[0], e[1]))) {
      refuse('REDUCE_INPUT_MISSING', `${who}: protect.edges[${i}] is ${JSON.stringify(e)}; required a pair of source indices that is an edge of a source triangle`);
    }
  });
  const regionNames = new Set(t.regions.map((r) => (isObject(r) ? r.name : undefined)));
  p.regionBoundaries.forEach((name, i) => {
    if (!regionNames.has(name)) refuse('REDUCE_INPUT_MISSING', `${who}: protect.regionBoundaries[${i}] is ${JSON.stringify(name)}, which no region in targets.regions is; required a declared region's name`);
  });

  const weighted = src.weights !== null && src.weights !== undefined;
  if (weighted) {
    const lim = input.influences;
    if (lim === undefined || lim === null || !isObject(lim)) refuse('REDUCE_INPUT_MISSING', `${who}: influences is ${JSON.stringify(lim)} on a weighted source; required { maxInfluences, minWeight } — stated on every weighted call, never inherited (P19)`);
    if (!Number.isInteger(lim.maxInfluences) || lim.maxInfluences < 1) refuse('REDUCE_INPUT_MISSING', `${who}: influences.maxInfluences is ${JSON.stringify(lim.maxInfluences)}; required a whole number >= 1`);
    if (!isFiniteNumber(lim.minWeight) || lim.minWeight < 0 || lim.minWeight >= 1) refuse('REDUCE_INPUT_MISSING', `${who}: influences.minWeight is ${JSON.stringify(lim.minWeight)}; required a share in 0..1 (0 drops only shares that are zero on the weight grid)`);
    const order = input.boneOrder;
    if (!Array.isArray(order) || order.some((x) => typeof x !== 'string')) refuse('REDUCE_INPUT_MISSING', `${who}: boneOrder is ${JSON.stringify(order)} on a weighted source; required the skeleton's bone names in order (correction 1: the weight tie-break)`);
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
    p.influences.forEach((bone, i) => {
      if (!known.has(bone)) refuse('REDUCE_INPUT_MISSING', `${who}: protect.influences[${i}] is ${JSON.stringify(bone)}, which boneOrder does not name; required a bone of the skeleton`);
    });
  }

  for (const field of ['minArtSamples', 'regionArtSamples', 'preset'] as const) {
    if (input[field] === undefined) refuse('REDUCE_INPUT_MISSING', `${who}: ${field} is missing; required a value — no field has a default`);
  }
  if (!Array.isArray(input.linkedMeshes)) refuse('REDUCE_INPUT_MISSING', `${who}: linkedMeshes is ${JSON.stringify(input.linkedMeshes)}; required a list of the source's linked meshes (empty when none)`);
  input.linkedMeshes.forEach((ref, i) => {
    if (!isRef(ref)) refuse('REDUCE_INPUT_MISSING', `${who}: linkedMeshes[${i}] is ${JSON.stringify(ref)}; required an AttachmentRef`);
  });
  if (!Array.isArray(input.deform)) refuse('REDUCE_INPUT_MISSING', `${who}: deform is ${JSON.stringify(input.deform)}; required a list of the deform timelines keyed on the attachment and its linked meshes (empty when none)`);
  input.deform.forEach((tl, i) => {
    if (!isObject(tl) || typeof tl.animation !== 'string' || tl.animation === '' || !isRef(tl.attachment) || !Array.isArray(tl.keys)) {
      refuse('REDUCE_INPUT_MISSING', `${who}: deform[${i}] is not { animation, attachment, keys }; required that`);
    }
    if (!sameRef(tl.attachment, input.attachment) && !input.linkedMeshes.some((l) => sameRef(l, tl.attachment))) {
      refuse('REDUCE_INPUT_MISSING', `${who}: deform[${i}] (animation "${tl.animation}") is keyed on ${nameOf(tl.attachment)}, which is neither the attachment nor a listed linked mesh; required one of those`);
    }
    tl.keys.forEach((key, k) => {
      const at = `${who}: deform[${i}] (animation "${tl.animation}") key ${k}`;
      if (!isObject(key) || !isFiniteNumber(key.time)) refuse('REDUCE_INPUT_MISSING', `${at} has no finite time; required one`);
      if (key.kind === 'vertices') {
        if (!Number.isInteger(key.offset) || key.offset < 0) refuse('REDUCE_INPUT_MISSING', `${at}: offset is ${JSON.stringify(key.offset)}; required a whole index into the deform array, 0 or more`);
        if (!Array.isArray(key.vertices) || key.vertices.some((v) => !isFiniteNumber(v))) refuse('REDUCE_INPUT_MISSING', `${at}: vertices is not a list of finite numbers; required the run as the compiler emits it`);
      } else if (key.kind !== 'setup' && key.kind !== 'transform') {
        refuse('REDUCE_INPUT_MISSING', `${at}: kind is ${JSON.stringify((key as { kind: unknown }).kind)}; required "setup", "vertices" or "transform"`);
      }
    });
  });
}

/**
 * §1's canonical order, read off a working mesh — or a `MeshError` naming why
 * its triangles are not one closed outline.
 *
 * 1. hull vertices in walk order, from the surviving hull vertex with the
 *    smallest source index (an inserted one only when no source vertex is on
 *    the hull), turning the way the source's own hull listing turns;
 * 2. surviving interior source vertices, ascending source index;
 * 3. inserted interior vertices, ascending by (y, x) on the `r6` grid;
 * 4. triangles rotated to start at their smallest index, winding kept, sorted;
 * 5. bindings strongest first, ties by the bone's position in `boneOrder`.
 */
function canonicalise(work: Work, sourceTurn: number, boneRank: Map<string, number>): Canonical {
  const { ids, walk } = canonicalWalk(work, sourceTurn);
  const onHull = new Set(walk);
  const interiorSource = ids.filter((id) => !onHull.has(id) && id < work.nSource);
  const interiorInserted = ids
    .filter((id) => !onHull.has(id) && id >= work.nSource)
    .sort((a, b) => work.pos[a][1] - work.pos[b][1] || work.pos[a][0] - work.pos[b][0] || a - b);
  const order = [...walk, ...interiorSource, ...interiorInserted];
  const indexOf = new Map<number, number>();
  order.forEach((id, i) => indexOf.set(id, i));
  const tris = work.triangles.map(([a, b, c]): [number, number, number] => {
    const t: [number, number, number] = [indexOf.get(a)!, indexOf.get(b)!, indexOf.get(c)!];
    const k = t.indexOf(Math.min(...t));
    return [t[k], t[(k + 1) % 3], t[(k + 2) % 3]];
  });
  tris.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
  const mesh: SourceMesh = {
    points: order.map((id): [number, number] => [work.pos[id][0], work.pos[id][1]]),
    uvs: order.flatMap((id) => work.uv[id]),
    triangles: tris.flat(),
    hull: walk.length,
    weights: work.weights === null ? null : order.map((id) => sortBindings(work.weights![id], boneRank)),
  };
  checkHullOrder({ hull: mesh.hull, walk: [...Array(mesh.hull).keys()] }, order.length);
  return { mesh, order, indexOf };
}

/**
 * Step 1 of the canonical order alone: the surviving ids, and the outline walked from its smallest id the way the
 * source's own hull listing turns — `canonicalise`'s hull, and the walk the early deviation floor (issue #1309) reads
 * the current outline as. A `MeshError` when the triangles are not one closed outline.
 */
function canonicalWalk(work: Work, sourceTurn: number): { ids: number[]; walk: number[] } {
  const ids: number[] = [];
  for (let id = 0; id < work.alive.length; id++) if (work.alive[id]) ids.push(id);
  const compact = new Map<number, number>();
  ids.forEach((id, i) => compact.set(id, i));
  const flat: number[] = [];
  for (const tri of work.triangles) for (const id of tri) flat.push(compact.get(id)!);
  const outline = traceOutline(ids.length, flat);
  return { ids, walk: turnedFromSmallest(work, outline.walk.map((i) => ids[i]), sourceTurn) };
}

/**
 * A closed walk of working ids rotated to start at its smallest id and, when its signed area does not turn the way
 * `sourceTurn` does, walked the other way from that id — the one rule `canonicalise` orders its hull by, and the one
 * the early deviation floor turns its predicted outline by (issue #1309), so the two read one polygon.
 */
function turnedFromSmallest(work: Work, loop: readonly number[], sourceTurn: number): number[] {
  const start = loop.indexOf(Math.min(...loop));
  const walk = [...loop.slice(start), ...loop.slice(0, start)];
  const turn = Math.sign(signedArea(walk.map((id) => [work.pos[id][0], work.pos[id][1]])));
  return turn !== sourceTurn ? [walk[0], ...walk.slice(1).reverse()] : walk;
}

/** Refused before any work (P18): a deform timeline keyed on a linked mesh, whose own keys this remap does not carry; and a run past the source's array (A35). */
function checkDeformBeforeWork(input: MeshReductionInput): void {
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

/**
 * A measurement of a canonical mesh against the result's full contract. `final` marks the result's own measurement —
 * the one whose rows the report carries, and the only one handed the input's `motionAmplitude` (`amplitudeOf`).
 */
function measureAgainstTargets(run: Run, mesh: SourceMesh, id: string, final = false): MeshQualityReport {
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
  return run.stepRasters === null ? measureMeshQualityWith(measureInput, run.rasters) : measureMeshQualityStep(measureInput, run.stepRasters);
}

/**
 * Issue #1295: what the result's own measurement is handed as `skinning` — the input's envelope and bound against the
 * call's own source, so the report's row is the measurement's, written as `measureMeshQuality` writes it; `null` as
 * `null`; nothing when the field was left out. No other measurement of the call carries it: the steps read the
 * carried state.
 */
function skinningOfResult(run: Run): { skinning?: SkinningResidualInput | null } {
  const declared = run.input.targets.skinning;
  if (declared === undefined) return {};
  if (declared === null) return { skinning: null };
  return { skinning: skinningInputOf(run.input) };
}

function skinningInputOf(input: MeshReductionInput): SkinningResidualInput {
  const declared = input.targets.skinning!;
  return { source: { id: 'source', mesh: input.source }, envelope: declared.envelope, maxResidual: declared.maxResidual, deform: input.deform };
}

/**
 * Issue #1295: the residual of the working mesh as it now stands — a carried trial, left pending until `settleSkinning`;
 * under the full-recompute control, the measurement over the canonical candidate; or the admission's reading when it
 * could not measure.
 */
function skinningTrial(run: Run, canonical: () => SourceMesh): CarryReading {
  const sk = run.skinning!;
  if (sk.unmeasured !== null) return sk.unmeasured;
  if (sk.carry === null) {
    const reading = skinningResidual({ ...sk.args, candidate: canonical() });
    return reading.state === 'measured' ? { state: 'measured', value: reading.value } : { state: reading.state, reason: reading.reason };
  }
  return sk.carry.trial(run.work.triangles);
}

/** Issue #1295: the residual's reading as the name a refusal carries — `rowName`'s form — or null when it is within the bound. */
function skinningVeto(sk: SkinningRun, reading: CarryReading): string | null {
  if (reading.state === 'measured') return reading.value <= sk.bound ? null : `MQ_SKINNING_RESIDUAL: ${reading.value} against <= ${sk.bound}`;
  return `MQ_SKINNING_RESIDUAL: ${reading.state} — ${reading.reason}`;
}

/** Issue #1295: keep or undo a pending trial, then let a control read the decision. The working mesh is already the one decided on. */
function settleSkinning(run: Run, keep: boolean, phase: SkinningInspection['phase'], reading: CarryReading): void {
  const carry = run.skinning?.carry ?? null;
  if (carry !== null && run.skinning!.unmeasured === null) {
    if (keep) carry.commit();
    else carry.rollback();
  }
  const inspect = run.hooks?.inspect;
  if (inspect === undefined) return;
  inspect({
    phase,
    step: run.steps,
    accepted: keep,
    reading,
    tally: carry === null ? null : { ...carry.tally },
    memoryBytes: () => (carry === null ? 0 : carry.memoryBytes()),
    check: () => (carry === null ? null : carry.compareWithFull(canonicalise(run.work, run.sourceTurn, run.boneRank).mesh)),
  });
}

/** Issue #1295: an operation the residual does not decide — a refinement insertion, or a step a plant takes unmeasured — carried so the state follows the working mesh. */
function followSkinning(run: Run, phase: SkinningInspection['phase']): void {
  if (run.skinning === null || run.skinning.carry === null || run.skinning.unmeasured !== null) return;
  settleSkinning(run, true, phase, run.skinning.carry.trial(run.work.triangles));
}

/** Add a vertex at `p` with what interpolation gives it, refusing it under a deform run (P18). */
function addVertex(run: Run, p: Pt): number {
  const got = interpolate(r6, p, run.input, run.boneRank, run.tally, run.who);
  const src = run.input.source;
  for (let k = 0; k < 3; k++) {
    const corner = src.triangles[got.sourceTriangle * 3 + k];
    const key = run.keyed.get(corner);
    if (key !== undefined) {
      throw new Stop(
        'unsupported-topology',
        'REDUCE_DEFORM_INDEXED',
        `${run.who}: ${deformName(key.animation, key.ref, key.key, key.time)} keys source vertex ${corner}, and the refinement would insert a vertex at (${p[0]}, ${p[1]}) in source triangle ${got.sourceTriangle} beside it, under the run; required no insertion under a vertices run — the inserted vertex has no offset in any key`,
      );
    }
  }
  const id = run.work.pos.length;
  run.work.pos.push(p);
  run.work.uv.push(got.uv);
  if (run.work.weights !== null) run.work.weights.push(got.weights!);
  run.work.alive.push(true);
  run.work.sourceTriangle.set(id, got.sourceTriangle);
  return id;
}

/** Split the edge between working ids a and b at `p`: each triangle on it becomes two, winding kept. */
function splitEdge(run: Run, a: number, b: number, p: Pt): void {
  const m = addVertex(run, p);
  const next: Array<[number, number, number]> = [];
  for (const tri of run.work.triangles) {
    const pieces = splitPieces(tri, a, b, m);
    if (pieces === null) next.push(tri);
    else next.push(...pieces);
  }
  run.work.triangles = next;
}

function placementOf(run: Run, p: Pt): Placement {
  const { work } = run;
  for (const tri of work.triangles) {
    const l = barycentric(p, work.pos[tri[0]], work.pos[tri[1]], work.pos[tri[2]]);
    if (l === null || Math.min(...l) < -1e-9) continue;
    const onEdge = l.findIndex((v) => Math.abs(v) <= 1e-9);
    if (onEdge !== -1) return { kind: 'edge', a: tri[(onEdge + 1) % 3], b: tri[(onEdge + 2) % 3] };
    return { kind: 'inside', tri };
  }
  return null;
}

/** Insert `p` where `placementOf` put it: on an edge, that edge is split; inside, the triangle becomes three. */
function insertPoint(run: Run, p: Pt, at: Exclude<Placement, null>): void {
  const { work } = run;
  if (at.kind === 'edge') {
    splitEdge(run, at.a, at.b, p);
    return;
  }
  const m = addVertex(run, p);
  work.triangles = work.triangles.flatMap((t): Array<[number, number, number]> => (t === at.tri ? fanPieces(at.tri, m) : [t]));
}

/**
 * Issue #1311: the refinement's stop when the insertion its rule chose would write a triangle `MQ_DEGENERATE` refuses —
 * by name: the target row, the region, the insertion, the triangle's corners with their distance from the region's
 * polygon, its area and the band required. The refinement writes no triangle the row refuses: a refined source that
 * failed that row could take no step at all, and the failure would name a triangle rather than the insertion that made
 * it.
 */
function degenerateStop(run: Run, canon: Canonical, target: MeasureRow, region: RefinementRegion, what: string, p: Pt, found: DegenerateWrite): PhaseEnd {
  const corner = (id: number): string => {
    const at = id === NEW_VERTEX ? p : run.work.pos[id];
    const name = id === NEW_VERTEX ? 'the inserted vertex' : `vertex ${canon.indexOf.get(id)!}`;
    const where = inClosedPolygon(at, region.polygon) ? 'in the polygon' : `${r6(distanceToBoundary(at, region.polygon))} px from the polygon`;
    return `${name} (${at[0]}, ${at[1]}), ${where}`;
  };
  return {
    kind: 'stuck',
    constraint:
      `${rowName(target)} (${what} at (${p[0]}, ${p[1]}) would write the triangle of ${found.corners.map(corner).join('; ')} — ` +
      `area ${r6(found.area)} px², which MQ_DEGENERATE reads as degenerate: required an area above the row's band ${r6(found.band)} px² ` +
      `(the larger of the float32 noise bound of the mesh's coordinates and 1e-6 of its largest triangle); ` +
      `region "${region.name}" has a ${region.transition} px band, and the refinement writes no triangle the row refuses)`,
  };
}

/**
 * Record an accepted step (issue #1268) and say whether the call's `stopAfterAccepted` is now reached — checked
 * straight after the step, before the budget is read again, so the replay stops in exactly the state the
 * unreplayed run held after that step.
 */
function accept(run: Run, kind: AcceptedOperation['kind'], sourceVertices: number[]): boolean {
  if ((kind === 'boundary-run' || kind === 'line-run') && run.plant === 'run-split-per-vertex') {
    for (const v of sourceVertices) run.acceptedAt.push({ step: run.steps, kind: 'removal', count: 1, sourceVertices: [v] });
  } else {
    run.acceptedAt.push({ step: run.steps, kind, count: kind === 'insertion' ? 1 : sourceVertices.length, sourceVertices: [...sourceVertices] });
  }
  const stop = run.input.stopAfterAccepted;
  if (stop === undefined) return false;
  const at = run.plant === 'stop-one-early' ? stop - 1 : run.plant === 'stop-one-late' ? stop + 1 : stop;
  return run.acceptedAt.length >= at;
}

/**
 * Refine the working mesh until every region's `MQ_MAX_EDGE` and
 * `MQ_TRANSITION` that the refinement can act on passes. One insertion per
 * measurement: the first failing region row in report order has its worst edge
 * split. A band no edge lies in leaves `MQ_TRANSITION` not-measurable (B1's
 * definition) and is not something an insertion is aimed at. An insertion that
 * would write a triangle `MQ_DEGENERATE` refuses is not made: the refinement
 * stops there by name (issue #1311, `degenerateStop`).
 */
function refineRegions(run: Run): PhaseEnd {
  const regions = new Map(run.input.targets.regions.map((r) => [r.name, r]));
  if (regions.size === 0) return { kind: 'done' };
  for (;;) {
    const canon = canonicalise(run.work, run.sourceTurn, run.boneRank);
    const report = measureAgainstTargets(run, canon.mesh, 'refinement');
    const rows = report.candidates[0]?.geometry?.rows ?? [];
    const target = rows.find((r) => (r.code === 'MQ_MAX_EDGE' || r.code === 'MQ_TRANSITION') && r.state === 'fail') ?? rows.find((r) => r.code === 'MQ_MAX_EDGE' && r.state === 'not-measurable' && (r.reason ?? '').includes('no triangle edge meets'));
    if (target === undefined) return { kind: 'done' };
    if (run.steps >= run.input.budget.maxCandidates) return { kind: 'budget' };
    run.steps++;
    const region = regions.get(target.object.region!)!;
    if (target.state === 'not-measurable') {
      const p: Pt = [r6(region.polygon[0][0]), r6(region.polygon[0][1])];
      const at = placementOf(run, p);
      if (at === null) return { kind: 'stuck', constraint: `${rowName(target)} (the refinement found no triangle holding the region's first vertex)` };
      const found =
        run.plant === 'refinement-writes-degenerate'
          ? null
          : at.kind === 'edge'
            ? degenerateSplit(run, at.a, at.b, p)
            : degenerateInsertion(run, p, new Set([at.tri]), fanPieces(at.tri, NEW_VERTEX));
      if (found !== null) return degenerateStop(run, canon, target, region, `inserting region "${region.name}"'s first vertex`, p, found);
      insertPoint(run, p, at);
      followSkinning(run, 'insertion');
      if (accept(run, 'insertion', [])) return { kind: 'replayed' };
      continue;
    }
    const [ra, rb] = target.worst!.at.edge!;
    const a = canon.order[ra];
    const b = canon.order[rb];
    // An end outside the region and its band: split where the edge leaves the band, so the piece to that
    // end only touches the band's outer boundary and is exempt (rig-parts#126) — the same predicate the
    // measurement reads decides it, so the next measurement agrees.
    let exited = false;
    for (const [inner, outer] of [[b, a], [a, b]] as const) {
      if (inRegionOrBand(run.work.pos[outer], region)) continue;
      const q = outerSplit(r6, run.work.pos[inner], run.work.pos[outer], region);
      if (q === null) continue;
      const found = degenerateSplit(run, a, b, q);
      if (found !== null) return degenerateStop(run, canon, target, region, `splitting edge ${ra}–${rb} where it leaves region "${region.name}"'s band`, q, found);
      splitEdge(run, a, b, q);
      followSkinning(run, 'insertion');
      exited = true;
      break;
    }
    if (exited) {
      if (accept(run, 'insertion', [])) return { kind: 'replayed' };
      continue;
    }
    // An end outside the region and its band further beyond it than the edge's own bound, with no split on
    // the band's outer boundary that frees the piece to it — always so with transition 0, where a contact
    // with the authored boundary stays held: every split keeps a held edge from a vertex inside the region
    // and its band to that end, so no insertion P16 allows can meet it.
    for (const [end, id] of [[ra, a], [rb, b]] as const) {
      const at = run.work.pos[id];
      if (inRegionOrBand(at, region)) continue;
      const beyond = distanceToBoundary(at, region.polygon) - region.transition;
      if (beyond > target.bound!.value) {
        const why =
          region.transition > 0
            ? 'no point of the edge on the band\'s outer boundary leaves the piece to it exempt, so an edge from inside the region and its band to it stays over the bound'
            : 'with no band, an edge from the region to it touches the authored boundary and stays held (rig-parts#126), so it stays over the bound';
        return {
          kind: 'stuck',
          constraint: `${rowName(target)} (vertex ${end} of edge ${ra}–${rb} lies ${r6(beyond)} px beyond region "${region.name}"'s ${region.transition} px band, further than the edge's bound ${target.bound!.value}: ${why}, and the refinement inserts only inside them — P16)`,
        };
      }
    }
    const p = splitPoint(r6, run.work.pos[a], run.work.pos[b], region);
    if (p === null) return { kind: 'stuck', constraint: `${rowName(target)} (the refinement found no point of edge ${ra}–${rb} strictly between its ends inside region "${region.name}" or its band)` };
    const found = degenerateSplit(run, a, b, p);
    if (found !== null) return degenerateStop(run, canon, target, region, `splitting edge ${ra}–${rb} inside region "${region.name}" or its band`, p, found);
    splitEdge(run, a, b, p);
    followSkinning(run, 'insertion');
    if (accept(run, 'insertion', [])) return { kind: 'replayed' };
  }
}

function clipHole(polygon: Array<[number, number]>): number[] | string {
  try {
    return earClip(polygon);
  } catch (err) {
    if (!(err instanceof MeshError)) throw err;
    return err.message;
  }
}

/**
 * Issue #1283 (`removalOrder: 'deformation-load'`): the surviving, unprotected source vertices in the order a pass
 * attempts their single removals — ascending by the predicted load of each removal, the largest `edgeLoad` over the
 * edges its re-triangulated hole adds (0 when it adds none), a removal `removalOf` cannot make ranked Infinity; ties
 * by source index. Nothing is measured and nothing is counted as a candidate: one `removalOf` per vertex and one
 * sort. The plant `order-descending` ranks the loads the other way.
 */
function loadOrder(run: Run): { order: number[]; load: Map<number, number> } {
  const { work } = run;
  const load = new Map<number, number>();
  const order: number[] = [];
  for (let v = 0; v < work.nSource; v++) {
    if (!work.alive[v] || run.protectedVertices.has(v)) continue;
    const step = removalOf(clipHole, work, v, run.edgeAudit, chordsForRun(run, [v]));
    let most = 0;
    if ('blocked' in step) most = Infinity;
    else for (const [a, b] of step.added()) most = Math.max(most, edgeLoad(work, a, b));
    load.set(v, most);
    order.push(v);
  }
  const sign = run.plant === 'order-descending' ? -1 : 1;
  order.sort((p, q) => {
    const lp = load.get(p)!;
    const lq = load.get(q)!;
    if (lp !== lq) return lp < lq ? -sign : sign;
    return p - q;
  });
  return { order, load };
}

/**
 * The surviving source vertices on the current outline, walked the way the source's own hull listing turns (the
 * canonical order's hull) — the order a boundary run follows.
 */
function outlineWalk(run: Run): number[] {
  const canon = canonicalise(run.work, run.sourceTurn, run.boneRank);
  return canon.order.slice(0, canon.mesh.hull);
}

/**
 * Remove surviving source vertices in ascending source index, pass after pass,
 * taking a step only when every structural condition and every required row
 * holds after it. Ends when a pass takes no step, or when the budget is spent.
 *
 * With `boundaryRuns` (issue #1279) each pass first sweeps the boundary runs:
 * for each surviving, unprotected source-hull vertex in ascending source index,
 * the runs starting at it and following the outline the way the source hull is
 * listed, longest first — `maxVertices` down to 2, never leaving fewer than three
 * outline vertices, every member a surviving, unprotected source-hull vertex —
 * each one candidate; the first taken ends that start's sweep, and the sweep
 * goes on to the next index over the outline the run left. Then the pass's
 * single removals, exactly as without the field.
 */
function removeVertices(run: Run): PhaseEnd {
  const { work, input } = run;
  const runs = run.plant === 'runs-without-opt-in' ? { maxVertices: 2 } : input.boundaryRuns;
  const byLoad = input.removalOrder === 'deformation-load' || run.plant === 'order-without-opt-in';
  const hull = input.source.hull;
  let lastBlock: { refusal: Refusal; what: string } | null = null;
  const lastName = (): string => (lastBlock === null ? '' : `${refusalText(lastBlock.refusal)}, ${lastBlock.what}`);
  let pass = 0;
  for (;;) {
    let taken = 0;
    let tried = 0;
    pass++;
    if (run.kept !== null) run.kept.attempts = new Map();
    if (runs !== undefined) {
      let walk: number[] | null = null;
      for (let s = 0; s < hull; s++) {
        if (!work.alive[s] || run.protectedVertices.has(s)) continue;
        walk ??= outlineWalk(run);
        const at = walk.indexOf(s);
        if (at === -1) continue;
        for (let r = Math.min(runs.maxVertices, walk.length - 3); r >= 2; r--) {
          const members: number[] = [];
          for (let i = 0; i < r; i++) {
            const v = walk[(at + i) % walk.length];
            if (v >= hull || !work.alive[v] || run.protectedVertices.has(v)) break;
            members.push(v);
          }
          if (members.length < r) continue;
          if (run.steps >= input.budget.maxCandidates) return { kind: 'budget' };
          run.steps++;
          tried++;
          const block = tryOperation(run, members, false);
          if (run.observe !== null) run.observe({ step: run.steps, kind: 'boundary-run', sourceVertices: [...members], refusedBy: block === null ? null : () => refusalText(block), decidedByFloor: typeof block === 'function' && block.decidedByFloor, pass, predictedLoad: null });
          if (block === null) {
            taken++;
            walk = null;
            if (accept(run, 'boundary-run', members)) return { kind: 'replayed' };
            break;
          }
          lastBlock = { refusal: block, what: `removing source vertices ${members.join(', ')} as one boundary run` };
        }
      }
    }
    // Issue #1326: line runs, under the same opt-in — each line in declared order, each start in its listed order, the
    // runs of 2 to `maxVertices` consecutive kept line vertices from it, longest first, never an open line's end or a
    // protected vertex, never leaving a closed line fewer than three. The first taken ends that start's sweep.
    if (runs !== undefined && run.lines !== null) {
      for (const line of run.lines.lines) {
        for (const s of line.vertices) {
          if (run.plant === 'line-sweep-counts-steps') run.steps++;
          if (!work.alive[s] || run.protectedVertices.has(s)) continue;
          const chain = line.vertices.filter((v) => work.alive[v]);
          const at = chain.indexOf(s);
          const most = line.closed ? Math.min(runs.maxVertices, chain.length - 3) : Math.min(runs.maxVertices, chain.length - 1 - at);
          for (let r = most; r >= 2; r--) {
            const members: number[] = [];
            for (let i = 0; i < r; i++) {
              const v = chain[(at + i) % chain.length];
              if (run.protectedVertices.has(v)) break;
              members.push(v);
            }
            if (members.length < r) continue;
            if (run.steps >= input.budget.maxCandidates) return { kind: 'budget' };
            run.steps++;
            tried++;
            const block = tryOperation(run, members, false, 'line-run');
            if (run.observe !== null) run.observe({ step: run.steps, kind: 'line-run', sourceVertices: [...members], refusedBy: block === null ? null : () => refusalText(block), decidedByFloor: typeof block === 'function' && block.decidedByFloor, pass, predictedLoad: null });
            if (block === null) {
              taken++;
              if (accept(run, 'line-run', members)) return { kind: 'replayed' };
              break;
            }
            lastBlock = { refusal: block, what: `removing source vertices ${members.join(', ')} of line "${line.name}" as one line run` };
          }
        }
      }
    }
    // Issue #1283: with the load order the pass's singles are ranked once, here, over the mesh the runs left; without
    // it they are every source index ascending, exactly as before the field.
    const ranked = byLoad ? loadOrder(run) : null;
    const singles = ranked === null ? null : ranked.order;
    for (let i = 0, end = singles === null ? work.nSource : singles.length; i < end; i++) {
      const v = singles === null ? i : singles[i];
      if (!work.alive[v] || run.protectedVertices.has(v)) continue;
      if (run.steps >= input.budget.maxCandidates) return { kind: 'budget' };
      run.steps++;
      tried++;
      const block = tryOperation(run, [v], false);
      if (run.observe !== null) run.observe({ step: run.steps, kind: 'removal', sourceVertices: [v], refusedBy: block === null ? null : () => refusalText(block), decidedByFloor: typeof block === 'function' && block.decidedByFloor, pass, predictedLoad: ranked === null ? null : ranked.load.get(v)! });
      if (block === null) {
        taken++;
        if (accept(run, 'removal', [v])) return { kind: 'replayed' };
      } else {
        lastBlock = { refusal: block, what: `removing source vertex ${v}` };
        if (run.kept !== null) run.kept.attempts.set(v, block);
        if (run.hooks?.plant === 'veto-ends-search' && typeof block === 'string' && block.startsWith('MQ_SKINNING_RESIDUAL')) return { kind: 'stuck', constraint: lastName() };
      }
    }
    if (taken === 0) {
      // A pass that took nothing left the working mesh as it found it, so a refusal the floor decided is measured
      // now in the state it was decided in.
      if (run.kept !== null) run.kept.final = { pass, refusals: new Map([...run.kept.attempts].map(([v, r]) => [v, refusalText(r)])) };
      const kept = run.lines === null ? '' : ", or an open line's end or a vertex two lines list";
      const constraint = tried === 0 ? `protect: every surviving source vertex is protected (protect.hull, protect.vertices, protect.edges, protect.regionBoundaries or a weightJump edge${kept})` : lastName();
      return { kind: 'stuck', constraint };
    }
  }
}

/**
 * Issue #1309: the current outline's canonical walk (`canonicalWalk`), read once per working mesh — the triangles are
 * replaced, never edited in place, whenever the mesh changes, so the array read off is what the cache is keyed by.
 */
function currentWalk(run: Run): number[] {
  if (run.walk === null || run.walk.triangles !== run.work.triangles) run.walk = { triangles: run.work.triangles, walk: canonicalWalk(run.work, run.sourceTurn).walk };
  return run.walk.walk;
}

/**
 * The deviation floor read before any structure is built for the attempt (issue #1309): `deviationFloor` over the
 * outline the candidate would have — the current walk less the removed vertices, turned as `canonicalise` turns it
 * (`turnedFromSmallest`) — rather than over the canonical candidate. Whenever the structure passes, the candidate's
 * outline is that walk, so the two are the same polygon in the same order and the same number; when it does not, the
 * attempt is refused whatever the floor reads, and the reader is shown the structure's reason (`floorRefusal`). 0, the
 * floor of nothing, when no removed vertex is a source-hull vertex (the walk is then not read) or when fewer than three
 * would remain, which no passing structure leaves. `turned` reports whether the walk was walked the other way.
 */
function earlyFloor(run: Run, vertices: readonly number[]): { floor: number; turned: boolean } {
  const hull = run.input.source.hull;
  if (!vertices.some((v) => v < hull)) return { floor: 0, turned: false };
  const rest = currentWalk(run).filter((id) => !vertices.includes(id));
  if (rest.length < 3) return { floor: 0, turned: false };
  const outline = turnedFromSmallest(run.work, rest, run.sourceTurn);
  const turned = outline.length > 2 && outline[1] !== rest[(rest.indexOf(outline[0]) + 1) % rest.length];
  return { floor: floorOver(run, outline.map((id) => run.work.pos[id]), vertices), turned };
}

/**
 * The deviation floor (issue #1279): the furthest any removed source-hull vertex lies from the candidate's outline.
 * `MQ_BOUNDARY_DEVIATION` is the symmetric Hausdorff distance between that outline and the source hull, and its
 * backward half evaluates every source-hull vertex's distance to the outline exactly, so the row's value is at least
 * this — a step whose floor is over the bound fails that row whatever else it measures. The distance is
 * `distanceToSegment` over the candidate's hull edges, the function and polygon the row reads.
 */
function deviationFloor(run: Run, mesh: SourceMesh, vertices: readonly number[]): number {
  return floorOver(run, mesh.points.slice(0, mesh.hull), vertices);
}

/** `deviationFloor` over an outline given as its points in walk order — the one loop both floors read. */
function floorOver(run: Run, poly: readonly Pt[], vertices: readonly number[]): number {
  let floor = 0;
  for (const v of vertices) {
    if (v >= run.input.source.hull) continue;
    const p = run.work.pos[v];
    let d = Infinity;
    for (let i = 0; i < poly.length; i++) d = Math.min(d, distanceToSegment(p, poly[i], poly[(i + 1) % poly.length]));
    floor = Math.max(floor, d);
  }
  return floor;
}

/**
 * The margin the floor has to clear the bound by before it refuses without measuring: ten units of the `r6` grid
 * the row's value is put on, far above any difference the order the row walks an edge in can make to a distance.
 */
const FLOOR_MARGIN = 1e-5;

/**
 * The structure of one operation, as every attempt builds it: the removal or run made (or its structural reason),
 * condition (b) over the edges it adds, the working mesh set to it, the protected edges looked up, and the canonical
 * candidate. Null-free: either the reason the structure refuses the operation — the working mesh as it was — or the
 * canonical candidate with the working mesh holding it and the `undo` that restores it.
 */
function structureOf(run: Run, vertices: readonly number[]): string | { canon: Canonical; undo: () => void } {
  const { work, input } = run;
  // Issue #1326: what a line asks of the structure — enough of it kept, its chord through each removed vertex an edge
  // of the hole's triangulation, and every consecutive pair of its kept vertices an edge after the step.
  const touched = run.lines === null ? [] : touchedLines(run, vertices);
  if (touched.length > 0) {
    const structural = lineStructure(run, vertices, touched);
    if (structural !== null) return structural;
  }
  const chordsFor = touched.length === 0 ? null : chordsForRun(run, vertices);
  const step = vertices.length === 1 ? removalOf(clipHole, work, vertices[0], run.edgeAudit, chordsFor) : runRemovalOf(clipHole, work, vertices, run.edgeAudit, chordsFor);
  if ('blocked' in step) return step.blocked;
  const jump = input.protect.weightJump;
  if (jump !== null) {
    for (const [a, b] of step.added()) {
      if (a < work.nSource && b < work.nSource && run.sourceEdges.has(pairKey(a, b, work.nSource))) continue;
      const d = weightJump(work, a, b);
      if (d > jump) return `weightJump (b): the new edge ${a}–${b} joins weight vectors ${r6(d)} apart, over ${jump}`;
    }
  }
  const was = { triangles: work.triangles };
  work.triangles = step.triangles;
  for (const v of vertices) work.alive[v] = false;
  const undo = (): void => {
    work.triangles = was.triangles;
    for (const v of vertices) work.alive[v] = true;
  };
  // Issue #1307: the triangulation's edge set is built only when a protected edge is looked up in it, keyed by number.
  if (run.protectedEdges.length > 0) {
    const n = work.alive.length;
    const edges = new Set<number>();
    for (const t of work.triangles) for (let k = 0; k < 3; k++) edges.add(pairKey(t[k], t[(k + 1) % 3], n));
    if (run.edgeAudit !== null) auditEdgeSet(run.edgeAudit, edges, work.triangles, n, vertices);
    for (const [a, b] of run.protectedEdges) {
      if (!edges.has(pairKey(a, b, n))) {
        undo();
        return `protect (a): the protected source edge ${a}–${b} is no longer an edge`;
      }
    }
  }
  if (touched.length > 0 && run.plant !== 'line-join-unchecked') {
    const n = work.alive.length;
    const edges = new Set<number>();
    for (const t of work.triangles) for (let k = 0; k < 3; k++) edges.add(pairKey(t[k], t[(k + 1) % 3], n));
    for (const li of touched) {
      const line = run.lines!.lines[li];
      const chain = line.vertices.filter((v) => work.alive[v]);
      const pairs = line.closed ? chain.length : chain.length - 1;
      for (let k = 0; k < pairs; k++) {
        const a = chain[k];
        const b = chain[(k + 1) % chain.length];
        if (!edges.has(pairKey(a, b, n))) {
          undo();
          return `line "${line.name}" (a): the consecutive kept line vertices ${a}–${b} are no longer joined by an edge`;
        }
      }
    }
  }
  try {
    return { canon: canonicalise(work, run.sourceTurn, run.boneRank), undo };
  } catch (err) {
    if (!(err instanceof MeshError)) throw err;
    undo();
    return `outline: ${err.message}`;
  }
}

/**
 * The refusal the early floor makes (issue #1309), through #1279's thunk: read, it measures the attempt in full in the
 * state it was tried in and returns that path's name — the structure's reason when the structure refuses it, else the
 * rows'. `late`, when an observer or the floor audit asked for it, is what the structure and the floor read off the
 * canonical candidate gave: it decides `decidedByFloor` as the path before the issue decided it, and — with an
 * observer and no floor audit — its structural reason is the name returned, built once rather than twice (the edge
 * audit counts every list it builds). Under the floor audit the thunk always runs the full path, which is what the
 * audit holds equal to the structure's reason.
 */
function floorRefusal(run: Run, vertices: readonly number[], floor: number, limit: number, late: { structural: string } | { floor: number } | null): FloorRefusal {
  const members = [...vertices];
  const said = late !== null && 'structural' in late && run.floorAudit === null ? late.structural : null;
  const refusal = (() => {
    if (run.floorAudit?.plant === 'refusal-named-by-the-floor') return `MQ_BOUNDARY_DEVIATION: the deviation floor ${r6(floor)} is over ${run.input.targets.maxBoundaryDeviation}`;
    if (said !== null) return said;
    const measured = tryOperation(run, members, true);
    if (measured === null) {
      // Unreachable while the floor is a floor: the step was refused on a bound its own rows then pass. Loud,
      // because the run already went on as if it had been refused.
      throw new Error(`the deviation floor refused removing ${members.join(', ')}, which the rows accept`);
    }
    return refusalText(measured);
  }) as FloorRefusal;
  refusal.decidedByFloor = late === null || ('floor' in late && late.floor > limit);
  return refusal;
}

/** The path before issue #1309 for one attempt, read beside the early floor: the structure's reason, or the floor read off the canonical candidate. The working mesh is left as it was. */
function lateOf(run: Run, vertices: readonly number[]): { structural: string } | { floor: number } {
  const built = structureOf(run, vertices);
  if (typeof built === 'string') return { structural: built };
  const floor = deviationFloor(run, built.canon.mesh, vertices);
  built.undo();
  return { floor };
}

/** The floor audit's comparison where the structure passes: the two floors bit for bit, and the decision at `FLOOR_MARGIN`. */
function auditFloors(audit: FloorAudit, run: Run, vertices: readonly number[], early: { floor: number; turned: boolean }, late: number, refusedEarly: boolean): void {
  audit.compared++;
  if (early.turned) audit.turned++;
  const lateRefuses = late > run.input.targets.maxBoundaryDeviation + FLOOR_MARGIN;
  if (!Object.is(early.floor, late)) audit.differences.push(`removing ${vertices.join(', ')}: the early floor reads ${early.floor} and the floor off the canonical candidate ${late}`);
  else if (refusedEarly !== lateRefuses) audit.differences.push(`removing ${vertices.join(', ')}: the early floor ${refusedEarly ? 'refused' : 'passed'} at ${early.floor}, which the floor off the canonical candidate ${lateRefuses ? 'refuses' : 'passes'} at the bound ${run.input.targets.maxBoundaryDeviation} + FLOOR_MARGIN`);
}

/**
 * One operation — a single removal, or a boundary run of two or more — tried: null when it was taken (the working
 * mesh then holds it), else what refused it (the working mesh as it was). `full` measures every candidate that
 * reaches the rows; otherwise a candidate whose deviation floor is over the bound by `FLOOR_MARGIN` is refused
 * without the measurement, by a thunk that measures it when its name is read. Since issue #1309 the floor is read
 * before the structure is built (`earlyFloor`); an attempt it refuses is not built at all unless an observer or the
 * floor audit asks what the path before would have decided.
 */
function tryOperation(run: Run, vertices: readonly number[], full: boolean, kind: AttemptRecord['kind'] = vertices.length > 1 ? 'boundary-run' : 'removal'): Refusal | null {
  const { input } = run;
  const floored = !full && run.plant !== 'measure-every-candidate' && !(vertices.length > 1 && run.plant === 'run-skips-rows');
  const audit = run.floorAudit;
  let early: { floor: number; turned: boolean } | null = null;
  if (floored) {
    const limit = input.targets.maxBoundaryDeviation + (run.plant === 'floor-half-a-pixel-short' ? -0.5 : FLOOR_MARGIN);
    early = earlyFloor(run, vertices);
    if (audit !== null) audit.attempts++;
    if (early.floor > limit) {
      const late = run.observe !== null || audit !== null ? lateOf(run, vertices) : null;
      const refusal = floorRefusal(run, vertices, early.floor, limit, late);
      if (audit !== null && late !== null) {
        audit.refused++;
        if ('structural' in late) {
          audit.refusedStructurally++;
          const said = refusal();
          if (said !== late.structural) audit.differences.push(`removing ${vertices.join(', ')}: the early refusal reads "${said.slice(0, 80)}" where the structure refuses first with "${late.structural.slice(0, 80)}"`);
          if (refusal.decidedByFloor) audit.differences.push(`removing ${vertices.join(', ')}: refused by the structure first, yet the observer would read decidedByFloor`);
        } else {
          auditFloors(audit, run, vertices, early, late.floor, true);
        }
      }
      return refusal;
    }
  }
  // Issue #1326: the rows of the lines the operation touches, read before any structure is built — they read nothing
  // but the line vertices' positions, which the operation fixes, so this is the row itself and not a bound on it, and
  // a refusal here is the one the measurement would make. Read, the refusal names what the full path names.
  const touched = run.lines === null || run.plant === 'line-rows-unread' ? [] : touchedLines(run, vertices);
  let lineRows: MeasureRow[] = [];
  if (floored && touched.length > 0) {
    const structural = lineStructure(run, vertices, touched);
    if (structural !== null) return structural;
    lineRows = lineRowsOf(run, vertices, touched);
    const short = run.plant === 'line-early-short' ? 0.5 : 0;
    if (lineRows.some((r) => r.state !== 'pass' || (short > 0 && r.value! > r.bound!.value - short))) {
      const members = [...vertices];
      const refusal = (() => {
        const measured = tryOperation(run, members, true, kind);
        if (measured === null) throw new Error(`a line row refused removing ${members.join(', ')}, which the full path accepts`);
        return refusalText(measured);
      }) as FloorRefusal;
      refusal.decidedByFloor = true;
      return refusal;
    }
  }
  const built = structureOf(run, vertices);
  if (typeof built === 'string') return built;
  const { canon, undo } = built;
  if (audit !== null && early !== null) auditFloors(audit, run, vertices, early, deviationFloor(run, canon.mesh, vertices), false);
  const phase: SkinningInspection['phase'] = kind;
  if (vertices.length > 1 && run.plant === 'run-skips-rows') {
    followSkinning(run, phase);
    return null;
  }
  const measured = measureAgainstTargets(run, canon.mesh, 'candidate');
  if (touched.length > 0 && lineRows.length === 0) lineRows = lineRowsOf(run, vertices, touched);
  const blocking =
    firstBlockingRow(measured, run.input.targets.artFit, lineRows) ??
    (run.plant === 'amplitude-gates-steps' ? ((measured.candidates[0]?.geometry?.rows ?? []).find((r) => (r.code === 'MQ_DEFORM_LOAD' || r.code === 'MQ_ALLOCATION_CONTRAST') && r.state === 'undeclared') ?? null) : null);
  if (blocking !== null) {
    undo();
    return rowName(blocking);
  }
  // Issue #1295: every required row passes, so the candidate has no reversed or degenerate triangle; now the residual
  // against the original source. A veto is a refusal like any other: the mesh and the carried state as they were.
  if (run.skinning !== null) {
    const reading = skinningTrial(run, () => canon.mesh);
    const veto = skinningVeto(run.skinning, reading);
    if (veto !== null) {
      undo();
      settleSkinning(run, false, phase, reading);
      return veto;
    }
    settleSkinning(run, true, phase, reading);
  }
  return null;
}

/**
 * Issue #1283: the post-pass on the working mesh the reduction ended on, taken whole or refused whole — the working
 * triangles are the pass's only when every required row passes on its result (the measurement reads the canonical
 * mesh exactly as the result's own does). Undefined when the call did not opt in. One flip pass and at most one
 * measurement, never counted as a candidate: a replay and the budget cut at the same step end on the same state and
 * both are followed by it.
 *
 * Why whole rather than flip by flip: the rows a flip can move are the region rows (held edges, which the pass never
 * flips nor makes) and the minimum angle, which a Delaunay flip only raises; the art rows and the boundary deviation
 * read the outline and the union of the triangles, which no flip changes. A measurement per flip would buy nothing a
 * row can see and cost one measurement per flip — up to n(n − 1)/2 — where the whole pass costs one.
 */
function retriangulateResult(run: Run, termination: Termination): Retriangulation | undefined {
  const plant = run.plant;
  if (run.input.retriangulate === undefined && plant !== 'flips-without-opt-in') return undefined;
  if (plant === 'flips-not-on-replay' && termination.reason === 'replayed-to-accepted-step') return undefined;
  const result = delaunayFlips(run, plant);
  const out = (taken: boolean, refusedBy: string | null): Retriangulation => ({ method: 'delaunay', taken, flips: result.flips, sweeps: result.sweeps, refusedBy, monotonicity: MONOTONICITY_NOT_PROMISED });
  if (!('triangles' in result)) return out(false, result.bound);
  if (result.flips === 0) return out(true, null);
  const was = run.work.triangles;
  run.work.triangles = result.triangles;
  if (plant === 'flips-against-delaunay-unmeasured') {
    followSkinning(run, 'delaunay');
    return out(true, null);
  }
  const canon = canonicalise(run.work, run.sourceTurn, run.boneRank);
  const blocking = firstBlockingRow(measureAgainstTargets(run, canon.mesh, 'retriangulated'), run.input.targets.artFit);
  if (blocking !== null) {
    run.work.triangles = was;
    return out(false, rowName(blocking));
  }
  // Issue #1295: the returned triangulation is held to the residual as every step was — it is not in acceptedAt, and
  // that is no reason for it to escape the bound. Refused whole, naming the row.
  if (run.skinning !== null) {
    const reading = skinningTrial(run, () => canon.mesh);
    const veto = run.hooks?.plant === 'post-pass-unchecked' ? null : skinningVeto(run.skinning, reading);
    if (veto !== null) {
      run.work.triangles = was;
      settleSkinning(run, false, 'delaunay', reading);
      return out(false, veto);
    }
    settleSkinning(run, true, 'delaunay', reading);
  }
  return out(true, null);
}

// ---------------------------------------------------------------------------
// the operation
// ---------------------------------------------------------------------------

/**
 * Reduce one mesh towards the caller's targets, refining it first where a
 * region asks for density — §1, §5 and §6 of docs/MESH_REDUCTION.md, geometry
 * only. Throws a `MeshReductionError` for a malformed input (a missing or
 * out-of-range field, a threshold, a mask or a UV out of range); reports
 * everything else, with exactly one `Termination`:
 *
 * - `invalid-input`: the source fails its own art bounds
 *   (`REDUCE_SOURCE_FAILS_ITS_ART_BOUNDS`, `sourceBounds` only — correction 3),
 *   a region is refused (`REGION_*`), full coverage is asked of a source that
 *   leaves an art island untouched (`REDUCE_ISLAND_UNREACHED`), or an inserted
 *   vertex's protected influences cannot be written
 *   (`REDUCE_PROTECTED_INFLUENCES_OVER_CAP`, `REDUCE_PROTECTED_INFLUENCE_BELOW_GRID`);
 * - `unsupported-topology`: the source is not one loop
 *   (`REDUCE_SOURCE_NOT_ONE_LOOP`) or a deform key cannot be carried
 *   (`REDUCE_DEFORM_INDEXED`);
 * - `budget-exhausted`: `budget.maxCandidates` steps were tried — the result is
 *   returned when it meets every required bound, and none is when it does not;
 * - `no-further-valid-reduction`: a pass took no step, naming what blocked the
 *   last one. A local stop: nothing here says the result is the smallest.
 * - `replayed-to-accepted-step`: the input's `stopAfterAccepted` was reached —
 *   the mesh is the one the same call without it held after that many accepted
 *   steps, byte for byte (issue #1268). Never reported as an exhausted budget; a
 *   stop the run does not reach leaves the run's own termination, which then
 *   carries `stopAfterAccepted: { requested, acceptedSteps }`.
 */
export function reduceMesh(input: MeshReductionInput): MeshReductionResult {
  validateReduction(input);
  const rasters = artRastersOf(input.art);
  return reduceValidated(input, rasters, stepRastersOf(rasters));
}

/**
 * `reduceMesh` over art rasters the caller made (`artRastersOf`,
 * `src/meshrasters.ts`) — the result is `reduceMesh`'s for the same input, byte
 * for byte, and every measurement of the call reads the one object, so its
 * `tally` is the count of what the call computed. Rasters taken from another
 * art are refused at admission (`REDUCE_ART_RASTERS_MISMATCH`). Each step is
 * measured through `steps` (`stepRastersOf(rasters)` unless given), carried
 * from the last measurement (issue #1246); `null` measures every step in full,
 * which is the path the carried one is held equal to. Step rasters made over
 * another rasters object are refused by the same code.
 *
 * Internal: it is on `rig-c/mesh` only because that entry re-exports this
 * module with `export *`, and a symbol that is merely exported is not promised
 * (RELEASING.md, *The import surface*).
 */
export function reduceMeshWith(
  input: MeshReductionInput,
  rasters: ArtRasters,
  steps: StepRasters | null = stepRastersOf(rasters),
  plant: ReductionPlant | null = null,
  observe: AttemptObserver | null = null,
  skinning: SkinningHooks | null = null,
  edgeAudit: EdgeSetAudit | null = null,
  floorAudit: FloorAudit | null = null,
): MeshReductionResult {
  validateReduction(input, plant);
  if (steps !== null && steps.rasters !== rasters) {
    refuse('REDUCE_ART_RASTERS_MISMATCH', `attachment ${nameOf(input.attachment)}: the step rasters were made over another rasters object; required step rasters made over the rasters passed beside them (stepRastersOf(rasters))`);
  }
  return reduceValidated(input, rasters, steps, plant, observe, skinning, edgeAudit, floorAudit);
}

/**
 * The operation, over an input `validateReduction` accepted; the art's rasters are computed at most once, in
 * `rasters`, and every refinement and removal step is measured through `steps` when it is given (issue #1246).
 */
function reduceValidated(
  input: MeshReductionInput,
  rasters: ArtRasters,
  steps: StepRasters | null,
  plant: ReductionPlant | null = null,
  observe: AttemptObserver | null = null,
  hooks: SkinningHooks | null = null,
  edgeAudit: EdgeSetAudit | null = null,
  floorAudit: FloorAudit | null = null,
): MeshReductionResult {
  const who = `attachment ${nameOf(input.attachment)}`;
  const src = input.source;

  // The source, measured against its own admissibility bounds (correction 3) — this is also what refuses a
  // malformed art, mesh, region list or sample floor, by measureMeshQuality's own codes. Through the step
  // rasters when the call carries them, so what a region reads of the art alone is computed once (issue #1253).
  const admitInput: MeshMeasureInput = {
    id: 'source',
    attachment: input.attachment,
    art: input.art,
    source: src,
    targets: { artFit: input.sourceBounds, maxBoundaryDeviation: null, regions: input.targets.regions },
    referenceHull: null,
    minArtSamples: input.minArtSamples,
    regionArtSamples: input.regionArtSamples,
    protect: input.protect,
    influences: input.influences,
    boneOrder: input.boneOrder,
    preset: input.preset,
    ...amplitudeOf(input, plant, false),
  };
  const admit = steps === null ? measureMeshQualityWith(admitInput, rasters) : measureMeshQualityStep(admitInput, steps);
  // Admission validates every point before the hull copy destructures it.
  const sourceHull: Array<[number, number]> = src.points.slice(0, Math.max(0, src.hull)).map(([x, y]): [number, number] => [x, y]);
  const effective = effectiveOf(input, admit.effective, sourceHull, plant, hooks);
  const sourceCounts = admit.sourceCounts;
  const noMesh = (termination: Termination): MeshReductionResult => ({
    mesh: null,
    report: reportOf(effective, sourceCounts, { id: 'result', counts: null, geometry: null, motion: null, accepted: false }, termination),
  });
  if (admit.termination !== null) return noMesh(admit.termination);

  try {
    const admitRows = admit.candidates[0]?.geometry?.rows ?? [];
    for (const row of admitRows) {
      if (row.state === 'refused') {
        const reason = row.reason ?? '';
        const code = reason.slice(0, reason.indexOf(':'));
        throw new Stop('invalid-input', code, reason.slice(code.length + 2));
      }
    }
    for (const code of ['MQ_ORIENTATION', 'MQ_DEGENERATE', 'MQ_COVERAGE', 'MQ_OVERSHOOT', 'MQ_UNDERCUT']) {
      const row = admitRows.find((r) => r.code === code && (code !== 'MQ_OVERSHOOT' || r.art?.connectivity === 8));
      if (row !== undefined && row.state !== 'pass' && !artBoundAbsent(input.sourceBounds, row)) {
        const found = row.state === 'fail' ? `${row.value} against ${row.bound!.op} ${row.bound!.value}` : `${row.state} (${row.reason ?? ''})`;
        throw new Stop(
          'invalid-input',
          'REDUCE_SOURCE_FAILS_ITS_ART_BOUNDS',
          `${who}: the source's ${code} is ${found}; required the source to pass its own art bounds (sourceBounds) and its own winding — a source that does not is not a reference to reduce from (correction 3)`,
        );
      }
    }
    checkIslands(input, who, rasters);
    checkDeformBeforeWork(input);
    const skinningAdmitted = admitSkinning(input, rasters);

    const boneRank = new Map((input.boneOrder ?? []).map((b, i) => [b, i]));
    const work: Work = {
      nSource: src.points.length,
      pos: src.points.map((p): Pt => p),
      uv: src.points.map((_, i): [number, number] => [src.uvs[i * 2], src.uvs[i * 2 + 1]]),
      weights: src.weights === null ? null : src.weights.map((v) => v.map((b) => ({ bone: b.bone, weight: b.weight }))),
      alive: src.points.map(() => true),
      triangles: [],
      sourceTriangle: new Map(),
    };
    for (let i = 0; i + 2 < src.triangles.length; i += 3) work.triangles.push([src.triangles[i], src.triangles[i + 1], src.triangles[i + 2]]);
    // The string-keyed set is read once, by `protectionOf`, whose weightJump edges follow its sorted keys; every step
    // reads the numeric one (issue #1307).
    const sourceEdgeNames = new Set<string>();
    for (const t of work.triangles) for (let k = 0; k < 3; k++) sourceEdgeNames.add(edgeKey(t[k], t[(k + 1) % 3]));
    const sourceEdges = new Set<number>();
    for (const t of work.triangles) for (let k = 0; k < 3; k++) sourceEdges.add(pairKey(t[k], t[(k + 1) % 3], work.nSource));
    const run: Run = {
      input,
      who,
      work,
      boneRank,
      sourceTurn: Math.sign(signedArea(sourceHull)),
      sourceHull,
      steps: 0,
      acceptedAt: [],
      plant,
      observe,
      tally: { sharesDroppedOnGrid: 0, sharesPruned: 0 },
      keyed: keyedSourceVertices(input),
      ...protectionOf(input, work, sourceEdgeNames),
      sourceEdges,
      edgeAudit,
      floorAudit,
      walk: null,
      rasters,
      stepRasters: steps,
      skinning: null,
      hooks,
      lines: null,
      kept: input.explainKept === undefined ? null : { attempts: new Map(), final: null },
    };
    run.skinning = skinningRunOf(run, skinningAdmitted);
    run.lines = lineRunOf(run);

    // Issue #1268: a replay ends in its own termination, never as an exhausted budget; a stop the run never reaches
    // leaves the run's own termination, which then carries `stopAfterAccepted` saying so.
    const replayed = (): Termination => ({ reason: 'replayed-to-accepted-step', acceptedSteps: run.acceptedAt.length, candidatesTried: run.steps });
    const stop = input.stopAfterAccepted;
    const notReached = (): { stopAfterAccepted?: StopNotReached } => (stop === undefined ? {} : { stopAfterAccepted: { requested: stop, acceptedSteps: run.acceptedAt.length } });
    if (stop === 0) return finish(run, effective, sourceCounts, replayed());
    const refined = refineRegions(run);
    if (refined.kind === 'replayed') return finish(run, effective, sourceCounts, replayed());
    if (refined.kind === 'budget') return noMesh({ reason: 'budget-exhausted', candidatesTried: run.steps, budget: input.budget.maxCandidates, result: 'none-met-the-targets', ...notReached() });
    const startCanon = canonicalise(work, run.sourceTurn, boneRank);
    const startRow = firstBlockingRow(measureAgainstTargets(run, startCanon.mesh, 'start'), input.targets.artFit);
    // Issue #1295: the refined source — the refinement's outcome — held to the residual before any removal; with no
    // region it is the source, which reads 0 against itself.
    const startBlock = startRow !== null ? rowName(startRow) : run.skinning === null ? null : skinningStart(run, () => startCanon.mesh);
    let termination: Termination;
    if (startBlock !== null) {
      const constraint = refined.kind === 'stuck' ? refined.constraint : startBlock;
      termination = { reason: 'no-further-valid-reduction', candidatesTried: run.steps, blockingConstraint: `${constraint} — before any removal: the refined source does not meet its targets, so no step from it can`, ...notReached() };
    } else {
      const reduced = removeVertices(run);
      if (reduced.kind === 'replayed') return finish(run, effective, sourceCounts, replayed());
      termination =
        reduced.kind === 'budget'
          ? { reason: 'budget-exhausted', candidatesTried: run.steps, budget: input.budget.maxCandidates, result: 'best-meeting-every-bound', ...notReached() }
          : { reason: 'no-further-valid-reduction', candidatesTried: run.steps, blockingConstraint: reduced.kind === 'stuck' ? reduced.constraint : '', ...notReached() };
    }
    return finish(run, effective, sourceCounts, termination);
  } catch (err) {
    if (err instanceof Stop) return noMesh({ reason: err.reason, code: err.code, detail: err.detail });
    throw err;
  }
}

/**
 * Issue #1295: the residual's admission — what the source itself reads under the declared envelope, before any step.
 * Null when no step reads a residual (the field left out, `null`, or a bound declared absent). A source the
 * measurement refuses — a deform key that moves vertices outside skinning, a bone the envelope does not declare, an
 * envelope bone the source does not bind, shares that do not close, a vertex off its UV, one mesh weighted and not the
 * other — is refused here, `invalid-input` with the measurement's code and words; what it cannot measure (both meshes
 * unweighted, fewer art samples than the floor) is kept as the reading every step is then blocked by.
 */
function admitSkinning(input: MeshReductionInput, rasters: ArtRasters): { input: SkinningResidualInput; args: Omit<SkinningMeasureArgs, 'candidate'>; unmeasured: CarryReading | null } | null {
  const declared = input.targets.skinning;
  if (declared === undefined || declared === null || declared.maxResidual === null) return null;
  const skinning = skinningInputOf(input);
  const args: Omit<SkinningMeasureArgs, 'candidate'> = {
    attachment: input.attachment,
    frame: input.art.frame,
    artBits: rasters.artBits(),
    maskWidth: input.art.mask.width,
    maskHeight: input.art.mask.height,
    minArtSamples: input.minArtSamples,
    threshold: input.art.threshold,
    skinning,
  };
  const contract = skinningContract({ ...args, candidate: input.source });
  if (!('state' in contract) || contract.state === 'measured') return { input: skinning, args, unmeasured: null };
  if (contract.state === 'refused') {
    const code = contract.reason.slice(0, contract.reason.indexOf(':'));
    throw new Stop('invalid-input', code, contract.reason.slice(code.length + 2));
  }
  return { input: skinning, args, unmeasured: { state: 'not-measurable', reason: contract.reason } };
}

/** Issue #1295: the run's residual — the carried state over the working mesh as the reduction starts, or what stands in for it. */
function skinningRunOf(run: Run, admitted: ReturnType<typeof admitSkinning>): SkinningRun | null {
  if (admitted === null) return null;
  const bound = admitted.input.maxResidual!;
  const base = { bound, input: admitted.input, args: admitted.args };
  if (admitted.unmeasured !== null) return { ...base, carry: null, unmeasured: admitted.unmeasured };
  const plant = run.hooks?.plant;
  if (plant === 'full-recompute') {
    const reading = skinningResidual({ ...admitted.args, candidate: run.input.source });
    if (reading.state === 'refused') {
      const code = reading.reason.slice(0, reading.reason.indexOf(':'));
      throw new Stop('invalid-input', code, reading.reason.slice(code.length + 2));
    }
    return { ...base, carry: null, unmeasured: null };
  }
  const carryPlant: CarryPlant | null = plant === 'stale-carrier' || plant === 'lost-maximum' || plant === 'no-rollback' || plant === 'previous-candidate' ? plant : null;
  try {
    const carry = new SkinningCarry(
      run.who,
      { pos: run.work.pos, uv: run.work.uv, weights: run.work.weights! },
      run.work.nSource,
      run.work.triangles,
      run.input.source,
      admitted.input.envelope,
      admitted.args.artBits,
      admitted.args.maskWidth,
      admitted.args.maskHeight,
      run.input.art.frame,
      carryPlant,
    );
    return { ...base, carry, unmeasured: null };
  } catch (err) {
    if (err instanceof MeshReductionError && err.code === 'COMPARE_UV_CARRIER_NOT_UNIQUE') throw new Stop('invalid-input', 'SKINNING_UV_CARRIER_NOT_UNIQUE', err.message);
    throw err;
  }
}

/** Issue #1295: the residual's verdict on the mesh the removals start from — the refinement's outcome — as a refusal name, or null. */
function skinningStart(run: Run, canonical: () => SourceMesh): string | null {
  const sk = run.skinning!;
  let reading: CarryReading;
  if (sk.unmeasured !== null) reading = sk.unmeasured;
  else if (sk.carry !== null) reading = sk.carry.reading();
  else {
    const r = skinningResidual({ ...sk.args, candidate: canonical() });
    reading = r.state === 'measured' ? { state: 'measured', value: r.value } : { state: r.state, reason: r.reason };
  }
  return skinningVeto(sk, reading);
}

/** §4: full coverage asked of a source that touches no pixel of some art island is refused, never met by deleting art. */
function checkIslands(input: MeshReductionInput, who: string, rasters: ArtRasters): void {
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

/** The result, canonical, with its deform keys carried and its own measurement as the report's one candidate. */
function finish(run: Run, effective: EffectiveSettings, sourceCounts: MeshCounts | null, termination: Termination): MeshReductionResult {
  const { input, work } = run;
  const retriangulation = retriangulateResult(run, termination);
  const canon = canonicalise(work, run.sourceTurn, run.boneRank);
  const indexMap: Array<number | null> = [];
  for (let v = 0; v < work.nSource; v++) indexMap.push(work.alive[v] ? canon.indexOf.get(v)! : null);
  const inserted = [...canon.indexOf.entries()].filter(([id]) => id >= work.nSource).map(([, r]) => r).sort((a, b) => a - b);
  let deform: { remapped: RemappedDeformKey[]; reevaluated: DeformKeyRef[] };
  try {
    deform = remapDeform(input, canon.mesh, indexMap);
  } catch (err) {
    if (err instanceof Stop) {
      return { mesh: null, report: reportOf(effective, sourceCounts, { id: 'result', counts: null, geometry: null, motion: null, accepted: false }, { reason: err.reason, code: err.code, detail: err.detail }) };
    }
    throw err;
  }
  const measured = measureAgainstTargets(run, canon.mesh, 'result', true);
  const candidate = measured.candidates[0];
  const changes: ReductionChanges = {
    removedVertices: indexMap.filter((r) => r === null).length,
    insertedVertices: inserted.length,
    sharesDroppedOnGrid: run.tally.sharesDroppedOnGrid,
    sharesPruned: run.tally.sharesPruned,
    deformRemapped: deform.remapped.map((d) => ({ animation: d.animation, attachment: d.attachment, key: d.key, droppedVertices: d.droppedVertices })),
    deformReevaluated: deform.reevaluated.map((d) => ({ animation: d.animation, attachment: d.attachment, key: d.key })),
    linkedMeshes: input.linkedMeshes,
    acceptedAt: run.acceptedAt.map((a) => ({ step: a.step, kind: a.kind, count: a.count, sourceVertices: [...a.sourceVertices] })),
    ...(retriangulation === undefined ? {} : { retriangulation }),
    ...(run.kept === null ? {} : { kept: keptOf(run, termination) }),
  };
  const counts = candidate.counts!;
  const mesh: ReducedMesh = {
    ...canon.mesh,
    edges: meshEdges(canon.mesh.points.length, canon.mesh.triangles, canon.mesh.hull),
    indexMap,
    inserted,
    linkedMeshes: input.linkedMeshes,
    deform,
    counts,
  };
  return { mesh, report: reportOf(effective, sourceCounts, { ...candidate, changes }, termination) };
}

/**
 * The rows of the touched lines on the chain the operation leaves — the measurement's own rows (`lineDeviationRows`),
 * over the source's points by source index: a line vertex is kept when it is alive and not removed by the operation.
 */
function lineRowsOf(run: Run, vertices: readonly number[], touched: readonly number[]): MeasureRow[] {
  const { work } = run;
  const gone = new Set(vertices);
  return lineDeviationRows(
    run.input.attachment,
    touched.map((li) => run.lines!.lines[li]),
    run.input.source.points,
    (v) => (work.alive[v] && !gone.has(v) ? v : null),
  );
}
