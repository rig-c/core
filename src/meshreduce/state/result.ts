import type { AttachmentRef, MeshCounts, MeshQualityReport, SourceMesh } from '../../meshquality/contract.ts';

/** A `vertices` key after the remap: the run rewritten over the result's vertex order. */
export interface RemappedDeformKey {
  animation: string;
  attachment: AttachmentRef;
  /** The key's position in its timeline's `keys`. */
  key: number;
  time: number;
  /** Into the RESULT's deform array, as the compiler emits it. */
  offset: number;
  vertices: number[];
  /** Source vertices whose offsets the run carried and whose vertex the reduction removed — dropped, never moved onto another vertex. */
  droppedVertices: number[];
}

/** A `transform` key: re-evaluated over the new geometry at compile, so it has no run to rewrite. */
export interface DeformKeyRef {
  animation: string;
  attachment: AttachmentRef;
  key: number;
  time: number;
}

/**
 * The reduced mesh: §1's `SourceMesh` in the canonical output order, plus what a
 * consumer needs to carry anything indexed by the old vertices across.
 */
export interface ReducedMesh extends SourceMesh {
  /** `meshEdges`' list, in the export encoding (index × 2), outline loop first. */
  edges: number[];
  /** Source index → result index; null where the reduction removed the vertex. */
  indexMap: Array<number | null>;
  /** Result indices of the vertices the refinement inserted, ascending. */
  inserted: number[];
  /** Every linked mesh of the source, echoed: each inherits this topology. */
  linkedMeshes: AttachmentRef[];
  /** P18: what happened to every deform key the input listed. */
  deform: { remapped: RemappedDeformKey[]; reevaluated: DeformKeyRef[] };
  counts: MeshCounts;
}

export interface MeshReductionResult {
  /** Null when no mesh is returned: a refusal, or a budget that ran out before any candidate met the targets. */
  mesh: ReducedMesh | null;
  report: MeshQualityReport;
}
