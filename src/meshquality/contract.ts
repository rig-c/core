import type { AlphaMask } from '../mesh.ts';
import type { ReductionSkinning, SkinningDetail, SkinningEcho, SkinningResidualInput } from '../meshskinning.ts';

// ---------------------------------------------------------------------------
// §1 — inputs
// ---------------------------------------------------------------------------

/** The art one attachment is measured against. Correction 1: one per attachment, never shared. */
export interface ArtInput {
  /** The art, on the grid it is read off: the plate's pixels, or a `scale:` page's texels. */
  mask: AlphaMask;
  /** Art is `alpha >= threshold`. Required, a whole number in 1..255. Never exchanged. */
  threshold: number;
  /** The frame the caller's distances are in — P3. Echoed in the report, never inferred. */
  frame: SourceFrame;
}

/** P3: the caller authors in drawing pixels, part-local, y down. */
export interface SourceFrame {
  space: 'part-local-drawing-px-y-down';
  /** The part window in drawing pixels. */
  width: number;
  height: number;
  /** The `scale:` the page states (1 when none) — the meaning of `ContourSpecInput.pageScale`. */
  pageScale: number;
  /** The conversion applied, stated rather than implied: texels = drawing px × pageScale. */
  conversion: 'texels = px * pageScale';
}

export interface AttachmentRef {
  skin: string | null;
  slot: string;
  attachment: string;
}

export interface SourceMesh {
  /** Part-local pixels of the drawing, y down. */
  points: Array<[number, number]>;
  /** Region UVs, 0..1, `v` from the top — one pair per point. */
  uvs: number[];
  /** Counter-clockwise in Spine world; hull first, as `checkHullOrder` requires. */
  triangles: number[];
  hull: number;
  /** Per vertex, by bone NAME (`ModelBinding` without the bind coordinates), or null for an unweighted mesh. */
  weights: Array<Array<{ bone: string; weight: number }>> | null;
}

/**
 * All distances in the drawing's pixels; converted to texels by `pageScale`.
 *
 * `maxOvershoot` and `maxUndercut` may be `null` — a bound **declared absent**
 * (issue #1254): the row is measured and reported `undeclared`, with its value
 * and worst sample, and never passes, fails, blocks a step or refuses a source.
 * A field left out (`undefined`) is still refused by name: an omission cannot be
 * told from a caller that forgot, and only the explicit `null` says "measured,
 * not bounded". `minCoverage` has no such form and is always required.
 */
export interface ArtFitBounds {
  /** Share of art pixel centres the triangles cover, 0..1. */
  minCoverage: number;
  /** Furthest a covered pixel may sit outside the filled silhouette, px; null = declared absent. */
  maxOvershoot: number | null;
  /** Furthest an uncovered art pixel may sit from the covered set, px; null = declared absent. */
  maxUndercut: number | null;
}

/** What a reduction's RESULT must satisfy (correction 3). Read by `reduceMesh`, stage B2. */
export interface ReductionTargets {
  artFit: ArtFitBounds;
  /** P13: largest Hausdorff distance between the reduced and the source hull polygons, px. */
  maxBoundaryDeviation: number;
  /** Optional: smallest interior angle any triangle may have, degrees. Undeclared = reported, not gated. */
  minAngle?: number;
  /** Local density requirements — §5. */
  regions: RefinementRegion[];
  /**
   * Issue #1295 (§7 mechanism 1, the reducer half) — opt-in. Left out = no step reads a residual and the call is the
   * one it was before the field existed, byte for byte. Set, every removal, boundary run and triangulation post-pass is
   * taken only when `MQ_SKINNING_RESIDUAL` of its result against the call's own `source` — the original, never a
   * previous step — is within `maxResidual` and every other required row passes; refinement insertions are not vetoed
   * one by one, and the refined mesh is held to it before any removal. The result's measurement carries the row.
   * `null` declares it absent (no row read by a step, the result's row `not-measurable` saying so); anything else that
   * is not `{ envelope, maxResidual }` in full is refused `REDUCE_INPUT_MISSING` naming its path, before any work.
   */
  skinning?: ReductionSkinning | null;
}

/** P16/P17: a local density requirement over a closed polygon. */
export interface RefinementRegion {
  /** Caller's name, echoed in the report; rigc reads nothing into it. */
  name: string;
  /** Closed polygon, part-local drawing pixels, y down — resolved by the caller (P17). */
  polygon: Array<[number, number]>;
  /** L0: every edge that intersects the closed polygon is at most this long, px. */
  maxEdgeLength: number;
  /** Width of the band outside the polygon over which the bound relaxes, px. Finite, >= 0; 0 is a hard edge. */
  transition: number;
  /** In the band, L(d) = L0 + grade × d, d the distance from the polygon, px per px. Finite, >= 0. */
  grade: number;
  /** P17: when the caller approximated another shape by this polygon, how — echoed, never read. */
  approximation: { from: string; policy: string; maxError: number } | null;
}

/** §6, with P19/P20 folded in. Echoed by `measureMeshQuality`; read by `reduceMesh`, stage B2. */
export interface ProtectedFeatures {
  /** P20: keep every source hull vertex. Required — no default inside the operation. */
  hull: boolean;
  /** Source vertex indices that must survive. */
  vertices: number[];
  /** P20: source edges (pairs of source indices) that must survive as edges. */
  edges: Array<[number, number]>;
  /** Region polygons whose boundary vertices must survive. */
  regionBoundaries: string[];
  /** L1 weight-vector difference above which an edge is protected (correction 3). Null = no such protection, reported. */
  weightJump: number | null;
  /** Bones whose binding may not be pruned from any vertex that carries it (P19). */
  influences: string[];
}

/** P19: stated on every weighted call, never inherited. */
export interface InfluenceLimits {
  /** The cap on bindings per vertex. */
  maxInfluences: number;
  /** Shares under this are dropped; 0 drops only shares that are zero on the weight grid. */
  minWeight: number;
}

/**
 * One deform key of a timeline the reduced attachment is keyed under (§6, P18),
 * in the form the compiler emits it: a `vertices` run is the emitted `offset`
 * (an index into the deform array — two numbers per vertex unweighted, two per
 * influence weighted, AUTHORING §4.11) and the numbers copied in from there; a
 * `transform` key is a model the compile evaluates over the attachment's own
 * geometry (§4.11.1), so it has no run to remap; a `setup` key carries no run.
 */
export type DeformKeyInput =
  | { time: number; kind: 'setup' }
  | { time: number; kind: 'vertices'; offset: number; vertices: number[] }
  | { time: number; kind: 'transform' };

/** One deform timeline: the animation, the attachment it is keyed on, and its keys in order. */
export interface DeformTimelineInput {
  animation: string;
  /** The reduced attachment itself, or one of `MeshReductionInput.linkedMeshes`. */
  attachment: AttachmentRef;
  keys: DeformKeyInput[];
}

/** Everything a reduction reads (stage B2, `reduceMesh` in `src/meshreduce.ts`). No field has a default inside the operation. */
export interface MeshReductionInput {
  attachment: AttachmentRef;
  art: ArtInput;
  /** P8: the unreduced, independently gated source. */
  source: SourceMesh;
  /** Correction 3: what the SOURCE must already satisfy to be admissible. */
  sourceBounds: ArtFitBounds;
  /** Correction 3: what the RESULT must satisfy. */
  targets: ReductionTargets;
  protect: ProtectedFeatures;
  /** Required when `source.weights` is non-null — §6, P19. */
  influences: InfluenceLimits | null;
  /** Correction 1: the skeleton's bone order, used for every weight tie-break. Required when weighted. */
  boneOrder: string[] | null;
  /** P5: the preset the caller expanded, if any, echoed and never read. */
  preset: { name: string; version: string } | null;
  /** Work bound — *Termination reasons*. Every refinement insertion and every removal attempted counts one. */
  budget: { maxCandidates: number };
  /** P9: the fewest art samples the attachment's raster rows are taken over. A whole number >= 1. */
  minArtSamples: number;
  /** P9: one floor per region, by region name — every region named once. */
  regionArtSamples: Array<{ region: string; minArtSamples: number }>;
  /** P18: every deform timeline keyed on the attachment or on one of its linked meshes; empty when none. */
  deform: DeformTimelineInput[];
  /** Every linked mesh of the source (they inherit the new topology); empty when none. */
  linkedMeshes: AttachmentRef[];
  /**
   * Replay (issue #1268, §7 mechanism 2): stop after the n-th accepted operation — a refinement insertion, a removal
   * or a boundary run taken, one each, counted as `ReductionChanges.acceptedAt` counts them (issue #1279) — and return
   * the mesh the same call without this field had after it, byte for byte, terminated `replayed-to-accepted-step`.
   * Left out = today's behaviour. A whole number, 0 or more: 0 takes no step. A number the run never reaches leaves
   * the run to end as it would have, and that termination says so (`stopAfterAccepted` on it).
   */
  stopAfterAccepted?: number;
  /**
   * Boundary runs taken as steps (issue #1279, §8 option (iv)) — opt-in. Left out = no run is tried, and the call is
   * the one it was before the field existed. Set, each removal pass first tries to replace a run of 2 to
   * `maxVertices` consecutive surviving source-hull vertices of the outline with one chord, as one step held to every
   * required row exactly as a single removal is, before that pass's single removals. `maxVertices` is a whole number,
   * 2 or more, and has no default; `null` is refused like any value that is not that object.
   */
  boundaryRuns?: BoundaryRuns;
  /**
   * The triangulation post-pass (issue #1283, §8 Q3/Q9) — opt-in. Left out = the returned mesh carries the triangles
   * the removals left, and the call is the one it was before the field existed. `'delaunay'`: once the reduction has
   * ended (or a replay has stopped), the kept vertices are re-triangulated by Delaunay edge flips — no vertex added,
   * moved or removed; no outline edge, protected edge or edge a region holds is flipped, and no flip makes an edge a
   * region holds or one over `protect.weightJump` — and the pass is taken whole only when every required row still
   * passes on its result, else the mesh is returned as the removals left it and the report names the row
   * (`ReductionChanges.retriangulation`). It is not a step: it tries no candidate and is not counted in the budget.
   * Any other value, `null` included, is refused.
   */
  retriangulate?: 'delaunay';
  /**
   * The order single removals are attempted in (issue #1283, §8 Q11) — opt-in. Left out = ascending source index.
   * `'deformation-load'`: at the start of each pass's single removals, every candidate is ranked by the deformation
   * load its removal would add — the largest L · Δshare over the edges the re-triangulated hole adds, L the edge's
   * length in px and Δshare half the L1 difference of its ends' weight vectors — and attempted in ascending load, ties
   * by source index; a removal that cannot be made ranks last. Boundary runs keep their own order. Reads weights only:
   * on an unweighted source every load is 0 and the order is the default's. Any other value, `null` included, is
   * refused.
   */
  removalOrder?: 'deformation-load';
  /**
   * The motion amplitude the two weight-aware allocation rows read (issue #1287) — `MeshMeasureInput.motionAmplitude`,
   * the same shape and the same handling: left out, it is not declared; `null` declares it absent; anything else that
   * is not a `MotionAmplitude` in full is refused `REDUCE_INPUT_MISSING` naming its path, before any work. Set, the
   * result's measurement reads it, so `MQ_ALLOCATION_CONTRAST` and `MQ_DEFORM_LOAD` are measured on the report rather
   * than `not-measurable`; it is echoed in `effective` (`null` included). It declares no bound — both rows stay
   * `undeclared` — and no step reads it: the admission, every step and the post-pass are measured without it, so the
   * mesh, `acceptedAt`, the termination and every other row are the call's without it (docs/MESH_REDUCTION.md §8).
   */
  motionAmplitude?: MotionAmplitude | null;
  /**
   * Named interior feature lines (issue #1326, docs/MESH_REDUCTION.md §11) — opt-in. Left out = no line is declared
   * and the call is the one it was before the field existed, byte for byte. Set, each line's vertices may thin under
   * its own `MQ_LINE_DEVIATION` bound: a line vertex is removed only by a step after which the line's row is within
   * `maxDeviation` and its two kept neighbours are joined by an edge of the result; the triangulation post-pass flips
   * no line edge; and, under `boundaryRuns`, a run of consecutive kept line vertices may be replaced by one chord as
   * one step (`acceptedAt` kind `'line-run'`). An open line's two ends and a vertex two lines list are kept. The
   * result's measurement carries one row per line, in declared order. Refused `REDUCE_INPUT_LINE`, before any work,
   * when a line is not well formed against `source` (`validateLines`); `null` is refused like any value that is not
   * a list. `protect.edges` keeps its meaning: a line held whole is listed there.
   */
  lines?: NamedLine[];
  /**
   * What refused each kept source vertex (issue #1374) — opt-in. Left out = the report is the one it was before the
   * field existed, byte for byte, and no refusal is measured that the run would not measure. Set, `changes` ends in
   * `kept` (`KeptRefusals`): for the last removal pass, the one that took nothing, each kept source vertex's reason
   * counted per reason and split boundary / interior — and with `'by-vertex'` also listed vertex by vertex with the
   * refusal's text. A refusal the deviation floor decided is measured in full to be named, in that pass only, as
   * `blockingConstraint`'s is. No step, order or mesh reads it. Any other value, `null` included, is refused.
   */
  explainKept?: 'by-row' | 'by-vertex';
}

/**
 * Issue #1374: why the kept source vertices are kept — `ReductionChanges.kept`, written last in `changes` and only when
 * the input set `explainKept`. The reasons are read from the last removal pass, the one in which no step was taken, so
 * every kept vertex not protected was attempted there once as a single removal, on the mesh the result carries (before
 * any `retriangulate` post-pass). A vertex is boundary when it is a source-hull vertex — a kept source vertex is on the
 * outline exactly then — and interior otherwise. Vertices the refinement inserted are never candidates and are not
 * listed.
 *
 * A reason is the refusal's constraint without the object an author named: a row's code (`MQ_BOUNDARY_DEVIATION`,
 * `MQ_SKINNING_RESIDUAL`, …, the region or line it names left in `refusal`), or a structural condition as the refusal
 * opens — `retriangulation`, `outline`, `protect (a)`, `weightJump (b)`, `line`. A vertex no attempt in such a pass
 * reached reads why, never an absence: `protected` (`protect`, or a line's end or crossing), and — when the run has no
 * pass that took nothing — `budget-exhausted`, `replayed-to-accepted-step` or `no-removal-pass` (the refined source
 * did not meet its targets, so no removal was tried), the termination it ended in.
 */
export interface KeptRefusals {
  /** The 1-based removal pass the reasons were read from; null when the run had no pass that took nothing. */
  pass: number | null;
  /** One entry per reason that holds a kept source vertex, ascending by reason. `boundary + interior` over the entries is the kept source vertices. */
  rows: KeptRow[];
  /** `explainKept: 'by-vertex'` only: every kept source vertex, ascending by source index. */
  vertices?: KeptVertex[];
}

/** Issue #1374: one reason, and the kept source vertices it holds on the outline and inside it. */
export interface KeptRow {
  reason: string;
  boundary: number;
  interior: number;
}

/** Issue #1374: one kept source vertex, its reason, and the refusal's text as `blockingConstraint` writes it — null for a reason no attempt gave. */
export interface KeptVertex {
  vertex: number;
  boundary: boolean;
  reason: string;
  refusal: string | null;
}

/**
 * Issue #1326: an interior feature line of a source mesh — a chain of source vertices, each consecutive pair (and on a
 * closed line the last–first pair) an edge of a source triangle. It lives on the reduction's and the measurement's
 * input rather than on `SourceMesh`, so no field every measurement and comparison reads (and `sourceMeshDigest`
 * hashes) changes.
 */
export interface NamedLine {
  /** The caller's name, echoed in the row and in every refusal; rigc reads nothing into it. Unique among the input's lines. */
  name: string;
  /** Source vertex indices in order along the line, each once. */
  vertices: number[];
  /** Closed: the last joins the first, and at least 3 vertices. Open: two ends, at least 2 vertices. */
  closed: boolean;
  /** The bound `MQ_LINE_DEVIATION` is held to, drawing px, finite, 0 or more. Required: there is no default and no declared-absent form. */
  maxDeviation: number;
}

/**
 * Issue #1326: the source a measurement reads its lines against — the mesh their indices are into, by the caller's id.
 * The line's kept chain on the measured mesh is read by position: a line vertex is kept when the measured mesh has a
 * vertex at its exact position, as every vertex a reduction keeps does (P19: a survivor is never resampled).
 */
export interface LineSource {
  id: string;
  mesh: SourceMesh;
}

/**
 * Issue #1283: which triangulation a reduced mesh carries, written in `ReductionChanges` only when the input set
 * `retriangulate`.
 */
export interface Retriangulation {
  /** The input's `retriangulate`. */
  method: 'delaunay';
  /** Whether the returned mesh carries the pass's triangles (true) or the removals' (false, `refusedBy` says why). */
  taken: boolean;
  /** Edge flips the pass made — on the returned mesh when taken, on the one it refused otherwise. */
  flips: number;
  /** Sweeps over the interior edges, the last of them flipping none. */
  sweeps: number;
  /** Null when taken; else the first required row that failed on the pass's result, or the bound the pass reached. */
  refusedBy: string | null;
  /** What the operation does not promise about the accepted steps under the pass — the same sentence on every report. */
  monotonicity: string;
}

/** Issue #1279: the opt-in to boundary runs — the most consecutive outline vertices one chord may replace. */
export interface BoundaryRuns {
  /** A whole number, 2 or more: the longest run tried. */
  maxVertices: number;
}

/**
 * Issue #1279: one accepted operation of a reduction, in the order taken — the entry `ReductionChanges.acceptedAt`
 * carries for it and the unit `stopAfterAccepted` counts.
 */
export interface AcceptedOperation {
  /** The attempt number — `candidatesTried` as it stood when the operation was taken, 1-based. */
  step: number;
  /** A refinement insertion, one source vertex removed, a boundary run replaced by one chord, or (issue #1326) a run of a line's kept vertices replaced by one chord. */
  kind: 'insertion' | 'removal' | 'boundary-run' | 'line-run';
  /** Vertices the operation inserted (an insertion: 1) or removed (a removal: 1; a boundary run or a line run: 2 or more). */
  count: number;
  /** The source indices it removed, in outline order for a boundary run and in the line's listed order for a line run — each `null` in `indexMap`; empty for an insertion. */
  sourceVertices: number[];
}

/**
 * What a measurement is held to. `ReductionTargets` with every bound allowed to
 * be undeclared: a measurement is also asked of meshes nobody has set a target
 * for, and a null bound is a row reported `undeclared`, never one given a value.
 */
export interface MeasureTargets {
  artFit: ArtFitBounds | null;
  maxBoundaryDeviation: number | null;
  minAngle?: number;
  regions: RefinementRegion[];
}

/**
 * What `measureMeshQuality` reads: the part of `MeshReductionInput` a
 * measurement needs, plus the three things only a measurement is handed — the
 * caller's id for the mesh, the hull polygon `MQ_BOUNDARY_DEVIATION` is taken
 * against, and the art sample floors (P9). Every field is required; a field the
 * caller has nothing for is `null` (or an empty list), never left out.
 */
export interface MeshMeasureInput {
  /** The caller's id for the mesh measured, echoed as the candidate's id. */
  id: string;
  attachment: AttachmentRef;
  art: ArtInput;
  /** The mesh measured. */
  source: SourceMesh;
  targets: MeasureTargets;
  /** The hull polygon to measure boundary deviation against, drawing px; null makes that row `not-measurable`. */
  referenceHull: Array<[number, number]> | null;
  /** P9: the fewest art samples the attachment's raster rows are taken over. A whole number >= 1. */
  minArtSamples: number;
  /** P9: one floor per region, by region name — every region named once. */
  regionArtSamples: Array<{ region: string; minArtSamples: number }>;
  protect: ProtectedFeatures | null;
  influences: InfluenceLimits | null;
  boneOrder: string[] | null;
  preset: { name: string; version: string } | null;
  /**
   * Issue #1280 (§8, [agreed, rig-parts#126] Q2): the motion amplitude the two weight-aware allocation rows read —
   * `MQ_ALLOCATION_CONTRAST` and `MQ_DEFORM_LOAD`. Left out, it is not declared and those two rows are
   * `not-measurable`, naming this field; `null` declares it absent, with the same result and a reason saying so (as a
   * `null` art bound is declared absent, #1257). It declares no bound: every allocation row stays `undeclared`.
   */
  motionAmplitude?: MotionAmplitude | null;
  /**
   * Issue #1294 (§7, mechanism 1): the skinning-envelope residual of this mesh — the candidate — against the original
   * source it was made from, under a declared envelope (`SkinningResidualInput`, `src/meshskinning.ts`). Left out, it
   * is not asked for: no `MQ_SKINNING_RESIDUAL` row and no echo, so the report is the one written without the field,
   * byte for byte. `null` declares it absent: the row is `not-measurable` saying so, and the echo is `null`. Set, the
   * row is measured over §3's samples at `art.threshold` and is required when `maxResidual` is a number; a source or an
   * envelope the measurement cannot read refuses the row by name. Anything that is not a `SkinningResidualInput` in
   * full is refused `REDUCE_INPUT_MISSING` naming its path, before any work.
   */
  skinning?: SkinningResidualInput | null;
  /**
   * Issue #1326 (docs/MESH_REDUCTION.md §11): named lines over `lineSource`'s vertices — the same `NamedLine` list a
   * reduction takes. Left out, no line row is written and the report is the one written without the field, byte for
   * byte. Set, `lineSource` is required, and the report gains one required `MQ_LINE_DEVIATION` row per line, in
   * declared order: the symmetric Hausdorff distance between the line's kept chain on this mesh and its polyline on
   * `lineSource`. Refused `REDUCE_INPUT_LINE`, before any work, as a reduction refuses it; `null` is refused like any
   * value that is not a list.
   */
  lines?: NamedLine[];
  /** Issue #1326: the mesh `lines` index into, by the caller's id — required with `lines` and refused without it. Echoed by id and digest. */
  lineSource?: LineSource;
}

/**
 * Issue #1280: the amplitude a caller's motion moves a mesh's weight field by, per track, as the allocation rows read
 * it. Nothing in it has a default; nothing in it gates anything.
 */
export interface MotionAmplitude {
  /** One entry per track the caller declares (an animation, a parameter axis — its name is echoed, never read). */
  tracks: TrackAmplitude[];
  /**
   * G, px per px — an author's number, read by `MQ_ALLOCATION_CONTRAST` only (issue #1291). Δ asks of each vertex
   * whether the mesh still meets every declared need without it; a need — a silhouette edge of the B\* outline, a
   * deforming triangle sized by θ and ε, a region — allows edges of its own size h at its source and h + G × d at
   * distance d from it, the form of a region's `grade`. So G is the fastest rate at which the author allows the mesh to
   * coarsen away from what needs density: a larger G lets the need relax sooner, so more dense vertices read as
   * removable and Δ and economy E rise (graded layers read as slack); a smaller G keeps more of them needed, and at 0
   * every point needs the smallest size any source declares, so nothing reads as removable. The value an author
   * declares on a region's `grade` for the same mesh is the same quantity; §8's fixtures used 0.75 because it is the
   * one `grade` any of them declares. Nothing a rig or a reduction declares fixes G — docs/MESH_REDUCTION.md §8
   * measured every candidate derivation, and Δ moves with G on every input there — so none is assumed: left out, it is
   * not declared, and `null` declares it absent; either leaves `MQ_ALLOCATION_CONTRAST` `not-measurable` naming this
   * field, and `MQ_DEFORM_LOAD`, which does not read G, measured. Set, finite and 0 or more.
   */
  gradation?: number | null;
}

/** One track's amplitude: the pairs of bones a share moves between in it, each with θ, and the track's ε. */
export interface TrackAmplitude {
  /** The caller's name for the track; echoed, never read. */
  track: string;
  /**
   * Each pair of bones whose relative transform the track moves, and θ: the largest ‖M − I‖ of the relative linear
   * part M over the track — 2 sin(α / 2) for a rotation by α (≈ α in radians for a small one), |s − 1| for a uniform
   * scale by s. Dimensionless, finite, 0 or more. A pair is unordered; declared twice, the larger θ is read.
   */
  pairs: Array<{ bones: [string, string]; theta: number }>;
  /** ε, drawing px: the chord error the track tolerates — what a deformation need is sized against. Finite, above 0. */
  epsilon: number;
}

// ---------------------------------------------------------------------------
// §2 — the report
// ---------------------------------------------------------------------------

export const MESH_QUALITY_REPORT_SPEC = 'mesh-quality-report/1';

export type MeasureState = 'pass' | 'fail' | 'undeclared' | 'refused' | 'not-measurable';

export interface MeasureRow {
  /** Stable code, e.g. `MQ_COVERAGE`. */
  code: string;
  /** The object measured: attachment always; region when the row is a region's; `line` on `MQ_LINE_DEVIATION` only (issue #1326), the line's name. */
  object: { attachment: AttachmentRef; region: string | null; line?: string };
  state: MeasureState;
  /** The measured value: present on pass, fail and undeclared; null otherwise. */
  value: number | null;
  /** The declared bound, inclusive: present on pass and fail; null on undeclared, refused, not-measurable. */
  bound: { op: '<=' | '>='; value: number } | null;
  unit: 'px' | 'world' | 'fraction' | 'degrees' | 'ratio' | 'count';
  /** Where the worst value was taken: present whenever `value` is. `{ at: {} }` when nothing is worse than ideal. */
  worst: WorstSample | null;
  /** Required on refused and not-measurable: a sentence naming what was missing. */
  reason: string | null;
  /** Raster and sampled rows: the art the row was taken against — never read across thresholds. */
  art?: { threshold: number; connectivity: 4 | 8 | null; samples: number };
  /** Raster rows only — correction 2. */
  raster?: RasterSensitivity;
  /** Sampled rows — correction 2. */
  sampling?: { domain: string; count: number };
  /** Motion rows only (stage C, `src/meshcompare.ts`): how the row's value was taken over the schedule. */
  motion?: MotionRowDetail;
  /** The five allocation rows only (issue #1280): what the value is a reading of, and what it was read from. */
  allocation?: AllocationDetail;
  /** `MQ_SKINNING_RESIDUAL` when measured (issue #1294): the source, the samples, the worst sample's terms and the contract's own figures. */
  skinning?: SkinningDetail;
}

/** Issue #1280: an allocation row's own fields. Written on those five rows, measured or not, and on no other. */
export interface AllocationDetail {
  /** One sentence: what the value is a reading of — and, for `MQ_DEFORM_LOAD`, that it is not predicted motion. */
  reading: string;
  /** `MQ_ALLOCATION_CONTRAST` when measured: economy E, and the counts Δ and E are taken from. */
  contrast?: { economy: number; dense: { vertices: number; removableAlone: number }; rest: { vertices: number; removableAlone: number } };
  /** `MQ_BOUNDARY_NECESSARY` when measured: the shortcuts the search tested, and the bound n × (n − 2) it is held to. */
  search?: { shortcutsTested: number; bound: number };
}

/** Correction 2: the spatial grid and the value's own granularity are two fields. */
export interface RasterSensitivity {
  grid: { width: number; height: number; pageScale: number };
  /** One texel, in the drawing's pixels: 1 / pageScale. */
  spatialQuantum: number;
  /** The smallest step the VALUE can take, in the row's own unit. */
  valueIncrement: number;
  /** A diagnostic: it changes no verdict and bounds no error. */
  nearBound: 'at-bound' | 'within-increment' | 'clear';
}

export interface WorstSample {
  at: { pixel?: [number, number]; triangle?: number; edge?: [number, number]; vertex?: number; uv?: [number, number] };
  /** Motion rows only — P7, P11. */
  frame?: FrameRef;
}

/** P7/P11: a frame named by a stable id carrying animation, phase and time. Stage C. */
export interface FrameRef {
  id: string;
  animation: string | null;
  phase: 'grid' | 'irr' | null;
  time: number | null;
  index: number | null;
  role: 'selection' | 'held-out' | 'baseline';
}

export interface EvidenceSection {
  rows: MeasureRow[];
  /** Counts per state. `measured` = pass + fail. Never summed across sections. */
  summary: { pass: number; fail: number; undeclared: number; refused: number; notMeasurable: number; measured: number };
  /** pass only when every REQUIRED row is pass AND at least one row is pass. */
  verdict: 'pass' | 'fail' | 'not-measured';
}

/** §3's motion bounds. Stage C. */
export interface MotionBounds {
  maxLocalDeformation: number;
  maxStretch?: number;
  minStretch?: number;
}

/** §3's schedule. Stage C. */
export interface MotionSchedule {
  frames: Array<'setup' | { animation: string; times: number[] } | { animation: string; fps: number }>;
  phases: Array<'grid' | 'irr'>;
  physics: { mode: 'none' } | { mode: 'step'; dt: number; warmupSteps: 0 };
  selection: string[];
}

/**
 * The schedule a motion section was measured under. The contract names this
 * type without defining it; stage C (issue #1230) defines it as the schedule as
 * given plus what was walked from it (`ScheduleWalked`, at the end of this file).
 */
export type ScheduleUsed = MotionSchedule & ScheduleWalked;

/** One candidate's evidence — correction 1. `reduce` and `measure` carry exactly one. */
export interface CandidateReport {
  /** The caller's id for the candidate, or `result` for a `reduce`. */
  id: string;
  counts: MeshCounts | null;
  /** Null when no mesh exists to measure (correction 3). */
  geometry: EvidenceSection | null;
  /** Null when no motion was asked for — never an empty PASS (P6). */
  motion: (EvidenceSection & { schedule: ScheduleUsed }) | null;
  /** P6 — declared-contract acceptance. */
  accepted: boolean;
  /** Opt-in (P7): every row's value at every frame. Absent unless asked for. */
  perFrame?: Array<{ code: string; frame: string; value: number | null }>;
  /**
   * Issue #1315, a comparison's candidate only: present exactly when the input set `overBound` — the samples over each
   * declared motion bound with the candidate triangle that carries them, and each triangle's worst value of each motion
   * row over the selection frames. Null when no motion section was measured (no schedule). Absent otherwise.
   */
  overBound?: OverBoundReport | null;
  /** A `reduce` whose result exists: what the operation changed. Absent on a `measure` and when no mesh is returned. */
  changes?: ReductionChanges;
}

/**
 * Issue #1315: what `MotionComparisonInput.overBound` asks for — how many over-bound samples each row lists at most,
 * worst first (a whole number, 1 or more; no default), and which triangles the per-triangle table lists: those over
 * the row's bound, or every triangle that has a reading. Echoed in `effective` when set.
 */
export interface OverBoundRequest {
  maxSamples: number;
  triangles: 'over-bound' | 'all';
}

/**
 * One sample over a motion bound (issue #1315): the sample by §3's id — an art pixel of the mask grid, or a reference
 * hull vertex — with its UV; the frame its worst value over every frame walked was taken at (the first such frame in
 * walk order), whose `role` says selection, held out or baseline; that value; and the candidate's UV triangle that
 * carries the sample, by index and by its three vertex indices.
 */
export interface OverBoundSample {
  at: { pixel?: [number, number]; vertex?: number; uv: [number, number] };
  frame: FrameRef;
  value: number;
  triangle: number;
  corners: [number, number, number];
}

/** One sample-taken motion row with a declared bound (issue #1315): every sample over it counted, the worst listed. */
export interface OverBoundRow {
  code: string;
  attachment: AttachmentRef;
  region: string | null;
  bound: { op: '<=' | '>='; value: number };
  /** Samples whose worst value over every frame walked fails the bound — all of them, whether or not they are listed. */
  total: number;
  /** At most `maxSamples` of them: worst first, then in §3's domain order (art pixels row by row, then hull vertices). */
  samples: OverBoundSample[];
}

/** Each candidate triangle's worst value of one motion row over the selection frames (issue #1315). */
export interface TriangleMaxima {
  code: string;
  attachment: AttachmentRef;
  bound: { op: '<=' | '>='; value: number };
  /** Worst first, then triangle index; over-bound triangles only, or every triangle with a reading, as asked. */
  values: Array<{ triangle: number; value: number }>;
}

/** Issue #1315's report block on a compared candidate. */
export interface OverBoundReport {
  /** How many frames the selection named and the schedule walked — the frames `triangles` reads; 0 leaves every table empty. */
  selectionFrames: number;
  rows: OverBoundRow[];
  triangles: TriangleMaxima[];
}

/**
 * What a reduction changed, counted rather than described — the figures the
 * contract says are reported (§6, P18 and P19) and that no geometry row carries.
 */
export interface ReductionChanges {
  /** Source vertices the reduction removed. */
  removedVertices: number;
  /** Vertices the refinement inserted (§5). */
  insertedVertices: number;
  /** P19: positive interpolated shares that are 0 on the 6-decimal weight grid, dropped rather than written as 0. */
  sharesDroppedOnGrid: number;
  /** Interpolated shares pruned by `InfluenceLimits` — over `maxInfluences`, or under a nonzero `minWeight`. */
  sharesPruned: number;
  /** P18: `vertices` keys remapped, each with the source vertices whose offsets were dropped. */
  deformRemapped: Array<{ animation: string; attachment: AttachmentRef; key: number; droppedVertices: number[] }>;
  /** P18: `transform` keys, re-evaluated over the new geometry at compile rather than remapped. */
  deformReevaluated: Array<{ animation: string; attachment: AttachmentRef; key: number }>;
  /** Every linked mesh of the source: each inherits the new topology. */
  linkedMeshes: AttachmentRef[];
  /**
   * Issue #1268, one entry per accepted operation since issue #1279: each refinement insertion, each removal and each
   * boundary run taken, in order, with the attempt it was taken at (`step`, strictly ascending), its kind, how many
   * vertices it inserted or removed and which source vertices it removed. The counts sum to
   * `insertedVertices + removedVertices`; with no boundary run every count is 1 and the length is that sum.
   * `stopAfterAccepted: k` replays to the operation at `acceptedAt[k - 1]`.
   */
  acceptedAt: AcceptedOperation[];
  /** Issue #1283: which triangulation the mesh carries — present only when the input set `retriangulate`. */
  retriangulation?: Retriangulation;
  /** Issue #1374: what refused each kept source vertex in the last removal pass — present only when the input set `explainKept`, written last. */
  kept?: KeptRefusals;
}

export interface MeshQualityReport {
  spec: typeof MESH_QUALITY_REPORT_SPEC;
  operation: 'reduce' | 'measure' | 'compare';
  /** Correction 1: the inputs echoed with their structure. */
  effective: EffectiveSettings;
  /** P2: which poser ran and its version. Null on geometry-only operations. */
  poser: { kind: 'core'; rigcVersion: string } | null;
  /** Whether the caller required motion evidence (P6). */
  motionRequired: boolean;
  /** Null when the source could not be read as a mesh (correction 3: counts are never invented). */
  sourceCounts: MeshCounts | null;
  reference: CandidateReport | null;
  candidates: CandidateReport[];
  termination: Termination | null;
}

/** Correction 1: every input the text requires, echoed field for field. */
export interface EffectiveSettings {
  preset: { name: string; version: string } | null;
  attachments: Array<{
    attachment: AttachmentRef;
    threshold: number;
    finalThreshold: number;
    frame: SourceFrame;
    maskSize: [number, number];
    minArtSamples: number;
    /** P9: each region's own floor, in the order the regions were given — and, on a `compare`, its polygon. */
    regions: Array<{ name: string; minArtSamples: number; polygon?: Array<[number, number]> }>;
  }>;
  sourceBounds: ArtFitBounds | null;
  referenceArtFit: ArtFitBounds | null;
  candidateArtFit: ArtFitBounds | null;
  targets: ReductionTargets | MeasureTargets | null;
  /** The hull polygon `MQ_BOUNDARY_DEVIATION` was taken against on a `measure`; null when none was given. */
  referenceHull: Array<[number, number]> | null;
  motionBounds: MotionBounds | null;
  protect: ProtectedFeatures | null;
  influences: InfluenceLimits | null;
  boneOrder: string[] | null;
  schedule: MotionSchedule | null;
  budget: { maxCandidates: number } | null;
  /** A reduction's `stopAfterAccepted`, echoed when the input set it (issue #1268); absent otherwise. */
  stopAfterAccepted?: number;
  /** A reduction's `boundaryRuns`, echoed when the input set it (issue #1279); absent otherwise. */
  boundaryRuns?: BoundaryRuns;
  /** A measurement's or a reduction's `motionAmplitude`, echoed when the input set it — `null` included (issues #1280, #1287); absent otherwise. */
  motionAmplitude?: MotionAmplitude | null;
  /** A reduction's `retriangulate`, echoed when the input set it (issue #1283); absent otherwise. */
  retriangulate?: 'delaunay';
  /** A reduction's `removalOrder`, echoed when the input set it (issue #1283); absent otherwise — the order was ascending source index. */
  removalOrder?: 'deformation-load';
  /** A measurement's `skinning`, echoed when the input set it — `null` included (issue #1294): the source by id and digest. Absent otherwise. */
  skinning?: SkinningEcho | null;
  /** A comparison's `overBound`, echoed when the input set it (issue #1315); absent otherwise. */
  overBound?: OverBoundRequest;
  /** A measurement's or a reduction's `lines`, echoed when the input set it (issue #1326); absent otherwise. */
  lines?: NamedLine[];
  /** A measurement's `lineSource`, by id and `sourceMeshDigest`, echoed when the input set it (issue #1326); absent otherwise. */
  lineSource?: { id: string; digest: string };
  /** A reduction's `explainKept`, echoed when the input set it (issue #1374); absent otherwise. */
  explainKept?: 'by-row' | 'by-vertex';
}

export interface MeshCounts {
  boundaryVertices: number;
  interiorVertices: number;
  triangles: number;
  /** Total `{ bone, weight }` entries over all vertices; 0 on an unweighted mesh. */
  bindings: number;
  /** The most entries any one vertex carries; 0 on an unweighted mesh. */
  maxInfluences: number;
}

/**
 * Issue #1268: carried by a run's own termination when the input asked for `stopAfterAccepted` and the run ended
 * before that many steps were accepted — `requested` the input's n, `acceptedSteps` how many the run took.
 */
export interface StopNotReached {
  requested: number;
  acceptedSteps: number;
}

/** *Termination reasons*. Every `reduce` report carries exactly one; a `measure` carries one only when it could not read the mesh. */
export type Termination =
  | { reason: 'no-further-valid-reduction'; candidatesTried: number; blockingConstraint: string; stopAfterAccepted?: StopNotReached }
  | { reason: 'budget-exhausted'; candidatesTried: number; budget: number; result: 'best-meeting-every-bound' | 'none-met-the-targets'; stopAfterAccepted?: StopNotReached }
  | { reason: 'replayed-to-accepted-step'; acceptedSteps: number; candidatesTried: number }
  | { reason: 'invalid-input'; code: string; detail: string }
  | { reason: 'unsupported-topology'; code: string; detail: string };

// ---------------------------------------------------------------------------
// stage C — the motion section's own fields (issue #1230, `src/meshcompare.ts`)
// ---------------------------------------------------------------------------
//
// Additive: nothing above reads these, a `measure` and a `reduce` never write
// them, and every one is written only when present.

/** One group of frames a motion row was also taken over — a phase, or a role (P11). */
export interface MotionReading {
  /** The group's worst value; null when no frame of the group drew the attachment. */
  value: number | null;
  /** The value against the row's bound, by the row's own rule; `undeclared` with no bound, `not-measurable` with no value. */
  state: MeasureState;
  /** The frame the group's worst value was taken at, by `FrameRef.id`. */
  frame: string | null;
}

/**
 * How a motion row's value was taken over the schedule (stage C). The row's own
 * `value` is the worst over every frame measured; these keep apart what the
 * contract says must not be folded together.
 */
export interface MotionRowDetail {
  /** Frames at which the attachment was drawn and measured, and the ids of those at which its slot drew something else or nothing. */
  frames: { measured: number; notDrawn: string[] };
  /**
   * §4 *Transition in time*: the row taken per sample phase — `grid` and `irr`
   * for the frames a rate generated, `null` for the setup frame and for frames
   * the caller gave as explicit times (no phase applies to those).
   */
  byPhase: Array<{ phase: 'grid' | 'irr' | null } & MotionReading>;
  /** When one phase passes and another fails: the worst frame of each, by id, and a sentence naming both. Null otherwise. */
  phasesDisagree: { pass: string; fail: string; sentence: string } | null;
  /** P11: the row per role. `heldOut` is null when no held-out frame was measured — no held-out claim is made. */
  byRole: { baseline: MotionReading | null; selection: MotionReading | null; heldOut: MotionReading | null };
  /**
   * Correction 4, world rows: the declared setup map of the attachment's slot
   * bone — its world 2×2 at the setup pose, `[a, b, c, d]` as the core poses it
   * from the bones' declared fields — and its two singular scales. Never a
   * single world-per-pixel ratio, and never fitted to output vertices.
   */
  setupMap?: { bone: string; linear: [number, number, number, number]; singularScales: [number, number] };
  /** §3: samples no non-degenerate UV triangle carries, listed by UV — in the reference's mesh and in this candidate's. */
  uncarried?: { reference: Array<[number, number]>; candidate: Array<[number, number]> };
  /** §3, `MQ_INVERSION` on a slot `invariants.deformMayFold` names: every reversed triangle with its frame — listed, never zeroed. */
  folds?: Array<{ triangle: number; frame: string }>;
  /** Triangles that have no area at the setup pose (the A39 band), so no sign and no stretch is read off them. */
  degenerateAtSetup?: number;
}

/** What a motion section walked from the schedule it was given (`ScheduleUsed`). */
export interface ScheduleWalked {
  /** Every frame the schedule names, in walk order, each with its role (P11). */
  walked: FrameRef[];
  /** The roles among those frames — what the section has evidence for. */
  roles: Array<FrameRef['role']>;
  /** P11: true only when at least one held-out frame, disjoint from `selection`, was walked. */
  heldOutClaim: boolean;
  /** P10: every walk resets physics at time 0 and steps from there, the same steps for the reference and every candidate. */
  reset: 'physics reset at time 0';
  /** Each walk: the animation, the phase (null for explicit times), and how many steps reached its last frame. */
  walks: Array<{ animation: string; phase: 'grid' | 'irr' | null; steps: number }>;
}
