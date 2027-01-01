import type { ReductionSkinning } from '../../meshskinning/envelope.ts';
import type { ArtFitBounds, ArtInput, AttachmentRef, DeformTimelineInput, InfluenceLimits, LineSource, NamedLine, ProtectedFeatures, RefinementRegion, SourceMesh } from './geometry.ts';
import type { SkinningResidualInput } from './skinning.ts';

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

/** Issue #1279: the opt-in to boundary runs — the most consecutive outline vertices one chord may replace. */
export interface BoundaryRuns {
  /** A whole number, 2 or more: the longest run tried. */
  maxVertices: number;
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
