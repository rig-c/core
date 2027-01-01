import { signedArea } from '../mesh/polygon.ts';
import type { MeshMeasureInput, MeshReductionInput } from '../meshquality/contract/inputs.ts';
import type { StopNotReached, Termination } from '../meshquality/contract/report.ts';
import type { ArtRasters, StepRasters } from '../meshrasters.ts';
import { checkDeformBeforeWork, checkIslands, type Refuse } from './admission.ts';
import { canonicalise } from './canonical.ts';
import { keyedSourceVertices } from './deform.ts';
import { edgeKey, pairKey, protectionOf } from './edges.ts';
import { lineRunOf } from './lines.ts';
import { measureAgainstTargets, type ReductionReaders } from './measure.ts';
import { removeVertices } from './prune.ts';
import { refineRegions } from './refine.ts';
import { effectiveOf, reportOf } from './report.ts';
import { finish } from './result.ts';
import { admitSkinning, skinningRunOf, skinningStart } from './skinning.ts';
import { Stop, nameOf, type AttemptObserver, type EdgeSetAudit, type FloorAudit, type MeshReductionResult, type Pt, type ReductionPlant, type Run, type SkinningHooks, type Work } from './state.ts';
import { amplitudeOf, artBoundAbsent, firstBlockingRow, rowName } from './targets.ts';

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

/**
 * The operation, over an input `validateReduction` accepted; the art's rasters are computed at most once, in
 * `rasters`, and every refinement and removal step is measured through `steps` when it is given (issue #1246).
 */
export function reduceValidated(
  readers: ReductionReaders,
  refuse: Refuse,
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
  const admit = readers.quality(admitInput, rasters, steps);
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
    checkDeformBeforeWork(input, refuse);
    const skinningAdmitted = admitSkinning(input, rasters, readers.skinning.contract);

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
    run.skinning = skinningRunOf(run, skinningAdmitted, readers.skinning);
    run.lines = lineRunOf(run);

    // Issue #1268: a replay ends in its own termination, never as an exhausted budget; a stop the run never reaches
    // leaves the run's own termination, which then carries `stopAfterAccepted` saying so.
    const replayed = (): Termination => ({ reason: 'replayed-to-accepted-step', acceptedSteps: run.acceptedAt.length, candidatesTried: run.steps });
    const stop = input.stopAfterAccepted;
    const notReached = (): { stopAfterAccepted?: StopNotReached } => (stop === undefined ? {} : { stopAfterAccepted: { requested: stop, acceptedSteps: run.acceptedAt.length } });
    if (stop === 0) return finish(run, readers, effective, sourceCounts, replayed());
    const refined = refineRegions(run, readers.quality);
    if (refined.kind === 'replayed') return finish(run, readers, effective, sourceCounts, replayed());
    if (refined.kind === 'budget') return noMesh({ reason: 'budget-exhausted', candidatesTried: run.steps, budget: input.budget.maxCandidates, result: 'none-met-the-targets', ...notReached() });
    const startCanon = canonicalise(work, run.sourceTurn, boneRank);
    const startRow = firstBlockingRow(measureAgainstTargets(readers.quality, run, startCanon.mesh, 'start'), input.targets.artFit);
    // Issue #1295: the refined source — the refinement's outcome — held to the residual before any removal; with no
    // region it is the source, which reads 0 against itself.
    const startBlock = startRow !== null ? rowName(startRow) : run.skinning === null ? null : skinningStart(run, () => startCanon.mesh, readers.skinning.residual);
    let termination: Termination;
    if (startBlock !== null) {
      const constraint = refined.kind === 'stuck' ? refined.constraint : startBlock;
      termination = { reason: 'no-further-valid-reduction', candidatesTried: run.steps, blockingConstraint: `${constraint} — before any removal: the refined source does not meet its targets, so no step from it can`, ...notReached() };
    } else {
      const reduced = removeVertices(run, readers);
      if (reduced.kind === 'replayed') return finish(run, readers, effective, sourceCounts, replayed());
      termination =
        reduced.kind === 'budget'
          ? { reason: 'budget-exhausted', candidatesTried: run.steps, budget: input.budget.maxCandidates, result: 'best-meeting-every-bound', ...notReached() }
          : { reason: 'no-further-valid-reduction', candidatesTried: run.steps, blockingConstraint: reduced.kind === 'stuck' ? reduced.constraint : '', ...notReached() };
    }
    return finish(run, readers, effective, sourceCounts, termination);
  } catch (err) {
    if (err instanceof Stop) return noMesh({ reason: err.reason, code: err.code, detail: err.detail });
    throw err;
  }
}
