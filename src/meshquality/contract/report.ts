import type { EvidenceSection } from './evidence.ts';
import type { ArtFitBounds, AttachmentRef, InfluenceLimits, NamedLine, ProtectedFeatures, SourceFrame } from './geometry.ts';
import type { BoundaryRuns, MeasureTargets, MotionAmplitude, ReductionTargets } from './inputs.ts';
import type { MotionBounds, MotionSchedule, OverBoundReport, OverBoundRequest, ScheduleUsed } from './motion.ts';
import type { ReductionChanges } from './reduction.ts';
import type { SkinningEcho } from './skinning.ts';

export const MESH_QUALITY_REPORT_SPEC = 'mesh-quality-report/1';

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
