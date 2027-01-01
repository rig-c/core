import type { AttachmentRef } from './geometry.ts';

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
