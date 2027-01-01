/** Shared input and report contracts for mesh measurement, reduction and comparison. */
export type {
  ArtFitBounds,
  ArtInput,
  AttachmentRef,
  DeformKeyInput,
  DeformTimelineInput,
  InfluenceLimits,
  LineSource,
  NamedLine,
  ProtectedFeatures,
  RefinementRegion,
  SourceFrame,
  SourceMesh,
} from './contract/geometry.ts';
export type {
  BoundaryRuns,
  MeasureTargets,
  MeshMeasureInput,
  MeshReductionInput,
  MotionAmplitude,
  ReductionTargets,
  TrackAmplitude,
} from './contract/inputs.ts';
export type {
  AcceptedOperation,
  KeptRefusals,
  KeptRow,
  KeptVertex,
  ReductionChanges,
  Retriangulation,
} from './contract/reduction.ts';
export type {
  FrameRef,
  MotionBounds,
  MotionSchedule,
  OverBoundReport,
  OverBoundRequest,
  OverBoundRow,
  OverBoundSample,
  ScheduleUsed,
  ScheduleWalked,
  TriangleMaxima,
} from './contract/motion.ts';
export type {
  AllocationDetail,
  EvidenceSection,
  MeasureRow,
  MeasureState,
  MotionReading,
  MotionRowDetail,
  RasterSensitivity,
  WorstSample,
} from './contract/evidence.ts';
export {
  MESH_QUALITY_REPORT_SPEC,
  type CandidateReport,
  type EffectiveSettings,
  type MeshCounts,
  type MeshQualityReport,
  type StopNotReached,
  type Termination,
} from './contract/report.ts';
