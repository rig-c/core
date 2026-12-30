/**
 * The deform survey, with nothing of the runtime in it (issue #1025, cut 4c-3
 * of step 4c of #380): every measurement `src/deformmeasure.ts`'s header
 * describes, the interface its two posers stand behind, the core's poser, and
 * the survey off a model document alone (`surveyOfModel`).
 *
 * ⭐ **Why the survey is its own module.** `A39_DEFORM_KEEPS_TRIANGLE_WINDING`
 * is written once, against the survey as a fact (`src/assertions/bodies/a39.ts`),
 * and its model-side supplier has to reach the survey without reaching
 * spine-core — the condition under which the model side can load at all, held
 * by the selftest's `VF01` over every module `src/assertions/` reaches by value.
 * The survey was always two halves behind one seam (#969): the arithmetic and
 * the interface, which name no runtime class, and spine-core's reader and
 * poser, which are nothing else. This file is the first half, moved out of
 * `src/deformmeasure.ts` unchanged — every statement byte for byte, the ones a
 * caller there reads now exported, and the two comment lines that said where
 * spine-core's half is now saying it — and that file keeps the second half and
 * re-exports every name it exported before, so no caller changed an import.
 *
 * What a survey measures and why is `src/deformmeasure.ts`'s header; it is not
 * restated here.
 *
 * Links nothing from the runtime, directly or through what it imports.
 */

// The area band lives in `src/areaband.ts` (moved unchanged, issue #1224) so the
// geometry entry can read it without reaching the compiler, and
// `stretchSingularValues` joined it (moved unchanged, issue #1230) so the motion
// comparison can too; every name this module exported before is exported from
// here still.
export { DEFORM_AREA_EPSILON, float32AreaNoise, stretchSingularValues, triangleAreas } from './areaband.ts';
export type {
  DeformExtreme,
  DeformReversal,
  DeformKeyDraw,
  DeformReach,
  DialSpan,
  DeformDialTie,
  DeformDialDispute,
  DeformDial,
  DeformFrameMeasure,
  DeformKeyMeasure,
  DeformSpanCurve,
  DeformSpan,
  DeformSurvey,
  DeformSurveyRecord,
  DialField,
  DeformSurveySource,
  ShownReading,
  SurveyPose,
  DialSession,
  SurveyPoser,
  CombinedSurveyPoser,
} from './deformsurvey/types.ts';
export { surveyWith } from './deformsurvey/survey.ts';
export { unreachableWhy } from './deformsurvey/dials.ts';
export { BEZIER_POINTS } from './deformsurvey/spans.ts';
export { type CombinedDeformSurvey, surveyCombinationsWith } from './deformsurvey/combinations.ts';
export { corePoser, surveyOfModel, surveyModelDeformCombinations } from './deformsurvey/model.ts';
