import type { SkinningEnvelope } from '../../meshskinning/envelope.ts';
import type { DeformTimelineInput, SourceMesh } from './geometry.ts';

/**
 * `MeshMeasureInput.skinning` (issue #1294): the source the measured mesh is a candidate of, the envelope, and the
 * bound. The measured mesh (`MeshMeasureInput.source`) is the candidate; this `source` is the comparison reference.
 */
export interface SkinningResidualInput {
  /**
   * The original supplied mesh — never a previous candidate — and the caller's id for it. Its sha-256 over the mesh's
   * own fields is reported beside the id (`SkinningEcho.source.digest`), so a report names the bytes it was measured
   * against.
   */
  source: { id: string; mesh: SourceMesh };
  envelope: SkinningEnvelope;
  /** Drawing px: the row's bound, inclusive. `null` declares it absent — the row is measured and `undeclared`. */
  maxResidual: number | null;
  /**
   * Every deform timeline keyed on the attachment or one of its linked meshes, as `MeshReductionInput.deform`; empty
   * when none. A `vertices` or `transform` key moves vertices outside skinning, so any key but `setup` refuses the row
   * (`SKINNING_DEFORM_UNSUPPORTED`, Q10).
   */
  deform: DeformTimelineInput[];
}

// ---------------------------------------------------------------------------
// the report's fields
// ---------------------------------------------------------------------------

/** What `effective.skinning` echoes: the source by id and digest rather than in full, the envelope, the bound and the deform list. */
export interface SkinningEcho {
  source: { id: string; digest: string };
  envelope: SkinningEnvelope;
  maxResidual: number | null;
  deform: DeformTimelineInput[];
}

/** `MeasureRow.skinning`: written on `MQ_SKINNING_RESIDUAL` when it was measured, and on no other row. */
export interface SkinningDetail {
  /** One fixed sentence: what the value is a reading of, and what it is not. */
  reading: string;
  /** The comparison reference: the caller's id and the sha-256 of its mesh. */
  source: { id: string; digest: string };
  /** The envelope's reference bone. */
  reference: string;
  /** Samples carried by both meshes — the ones the value is the largest over — and every sample one mesh does not carry, by UV. */
  samples: { measured: number; uncarried: { source: Array<[number, number]>; candidate: Array<[number, number]> } };
  /**
   * At the worst sample: the value's two sums — `covariance`, Σₖ εₖ |Δsₖ|, and `lever`, Σₖ |Δw̄ₖ| (εₖ |p − cₖ| + τₖ) —
   * and each envelope bone's share of each, in envelope order. Null when the value is 0 (nothing worse than ideal).
   */
  worst: { covariance: number; lever: number; bones: Array<{ bone: string; covariance: number; lever: number }> } | null;
  /**
   * The weight-field difference alone, over every bone the envelope names and its reference — the largest over
   * samples of Σ |Δw̄| (`l1`) and of max |Δw̄| (`lInf`). A diagnostic: it reads 0 wherever the two fields agree, as
   * on a linear ramp, however far the meshes draw apart, so it is never a guard (§7, M2).
   */
  weightField: { l1: number; lInf: number };
  /**
   * The contract's own figures: `vertexGap`, the largest distance of any vertex of either mesh from its UV carried
   * through the frame, against `vertexSlack` per axis; `sampleGap`, the largest |p(candidate) − p(source)| over the
   * measured samples — the term outside the value; `weightSumGap`, the largest |Σ shares − 1| of any vertex.
   */
  setup: { vertexGap: number; vertexSlack: [number, number]; sampleGap: number; weightSumGap: number };
}
