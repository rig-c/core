export type { ChainFitBoneView, ChainFitInwardDeterminant, ChainFitInwardView } from './contract/bone.ts';
export {
  CHAINFIT_SPEC, ChainFitError, type ChainFitAnchorVerdict, type ChainFitPart, type ChainFitPlacement,
  type ChainFitRefusal, type ChainFitRefusalReason, type ChainFitReport,
} from './contract/report.ts';
export {
  AMBIGUITY_HINGE_DEG, ANCHOR_MAX_RESIDUAL, ANCHOR_MAX_UNEXPLAINED, DEFAULT_HINGE_MAX,
  DEFAULT_HINGE_MIN, DEFAULT_MIN_LEVER_PX, DEFAULT_MIN_VISIBLE, DEFAULT_PASSES, DEFAULT_STRETCH_RATIO,
  type ChainFitOptions,
} from './contract/settings.ts';
