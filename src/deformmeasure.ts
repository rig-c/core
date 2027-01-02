/**
 * What a `deform` key does to the geometry, measured once.
 *
 * One survey, two consumers: `A39_DEFORM_KEEPS_TRIANGLE_WINDING` reads the
 * reversals out of it and refuses a build; `explain`'s `DEFORM` block prints
 * the whole of it and refuses nothing.
 *
 * Everything that names no runtime class lives in `./deformsurvey.ts` (issue
 * #1025, cut 4c-3). This file supplies the runtime classes and registers the
 * spine-core survey seam. Structure reading lives in `./deformmeasure/structure.ts`,
 * mesh posing in `./deformmeasure/mesh-pose.ts`, and pose/dial recipes in
 * `./deformmeasure/spine-poser.ts`.
 */
import {
  AnimationState,
  AnimationStateData,
  AtlasAttachmentLoader,
  type CurveTimeline,
  DeformTimeline,
  FromProperty,
  FromRotate,
  FromScaleX,
  FromScaleY,
  FromShearY,
  FromX,
  FromY,
  MeshAttachment,
  Physics,
  Skeleton,
  type SkeletonData,
  SkeletonJson,
  Slider,
  SliderData,
  TextureAtlas,
} from '@esotericsoftware/spine-core';
import { readModel } from './core/index.ts';
import { modelStructure, type SurveyStructure } from './deformstructure.ts';
import { buildSpinePoser } from './deformmeasure/spine-poser.ts';
import { runtimeStructure } from './deformmeasure/structure.ts';
import { corePoser, surveyCombinationsWith, surveyWith, type CombinedSurveyPoser, type DeformSurvey, type DialField } from './deformsurvey.ts';
import type { DeformSliderCombination } from './types.ts';
import type { DeformSurveyInput } from './deformbuild.ts';
import { registerSpineSurvey, SpineRuntimeError, spineRuntimeSentence, SURVEY_RUNTIME_TAIL } from './spine_side.ts';

export { BEZIER_POINTS, DEFORM_AREA_EPSILON, float32AreaNoise, stretchSingularValues, surveyOfModel, triangleAreas, unreachableWhy } from './deformsurvey.ts';
export { surveyOfBuild } from './deformbuild.ts';
export type { DeformSurveyInput } from './deformbuild.ts';
export type {
  DeformDial,
  DeformDialDispute,
  DeformDialTie,
  DeformExtreme,
  DeformFrameMeasure,
  DeformKeyDraw,
  DeformKeyMeasure,
  DeformReach,
  DeformReversal,
  DeformSpan,
  DeformSpanCurve,
  DeformSurvey,
  DeformSurveyRecord,
  DeformSurveySource,
  DialSession,
  DialSpan,
  ShownReading,
  SurveyPose,
  SurveyPoser,
} from './deformsurvey.ts';

/**
 * Load an emitted pair through the real spine-core, without touching the pages.
 * `TextureAtlas` needs only the atlas TEXT, so this runs without `--out`.
 */
export function skeletonDataFromText(skeletonText: string, atlasText: string): SkeletonData {
  const atlas = new TextureAtlas(atlasText);
  return new SkeletonJson(new AtlasAttachmentLoader(atlas)).readSkeletonData(JSON.parse(skeletonText));
}

/**
 * Measure every deform key of every animation.
 * `exempt` holds slot names to pass over (A39 hands `invariants.deformMayFold`;
 * the report hands an empty set so declared folds still show figures).
 */
export function surveyDeformKeys(data: SkeletonData, exempt: ReadonlySet<string> = new Set()): DeformSurvey {
  const side = runtimeSide(data);
  return { ...surveyWith(side.structure, exempt, side.poser), source: { used: 'spine-core', why: null } };
}

export function surveySpineDeformCombinations(data: SkeletonData, combinations: readonly DeformSliderCombination[], exempt: ReadonlySet<string>) {
  const { structure, poser } = runtimeSide(data);
  return surveyCombinationsWith(structure, poser, combinations, exempt);
}

/**
 * Which `BonePose` field spine-core's own reader is named for, or `null` for
 * an unknown reader so a later runtime cannot silently map to a guess.
 */
function readerField(property: FromProperty): DialField | null {
  if (property instanceof FromRotate) return 'rotation';
  if (property instanceof FromX) return 'x';
  if (property instanceof FromY) return 'y';
  if (property instanceof FromScaleX) return 'scaleX';
  if (property instanceof FromScaleY) return 'scaleY';
  if (property instanceof FromShearY) return 'shearY';
  return null;
}

/**
 * `CurveTimeline.curves`, which is `protected` and read directly so span scans
 * inspect the runtime's own polyline breakpoints (issue #752, `DW18`).
 */
export function curveStorage(timeline: CurveTimeline): ArrayLike<number> {
  return (timeline as unknown as { curves: ArrayLike<number> }).curves;
}

function runtimeSide(data: SkeletonData): { structure: SurveyStructure; poser: CombinedSurveyPoser } {
  const { structure, links } = runtimeStructure(data, { MeshAttachment, DeformTimeline, SliderData, curveStorage, readerField });
  return {
    structure,
    poser: buildSpinePoser(data, links, {
      createSkeleton: (d) => new Skeleton(d),
      createState: (d) => new AnimationState(new AnimationStateData(d)),
      isSlider: (c): c is Slider => c instanceof Slider,
      meshConstructor: MeshAttachment,
      physicsReset: Physics.reset,
      physicsUpdate: Physics.update,
    }),
  };
}

/**
 * Both readers and both posers over one build, for measurement (`hooks` and
 * `structure` censuses in `tools/survey_hashes.ts` and the `DM` controls).
 */
export function deformPosers(input: DeformSurveyInput & { modelText: string }): { data: SkeletonData; structure: SurveyStructure; model: SurveyStructure; spine: CombinedSurveyPoser; core: CombinedSurveyPoser } {
  const data = skeletonDataFromText(input.skeletonText, input.atlasText);
  const side = runtimeSide(data);
  const doc = readModel(input.modelText);
  return { data, structure: side.structure, model: modelStructure(doc), spine: side.poser, core: corePoser(side.structure, doc) };
}

/** Touch the runtime once before parsing, and refuse by name when it cannot be used. */
function requireSpineRuntime(label: string, why: string): void {
  try {
    // A property read on the class the parse starts from: no runtime code runs, and a runtime that cannot be used throws here.
    void TextureAtlas.prototype;
  } catch (err) {
    // The sentence an entry that registered no Spine side is refused in too (`./spine_side.ts`), with the runtime's own words as the reason.
    throw new SpineRuntimeError(spineRuntimeSentence(label, why, (err as Error).message, SURVEY_RUNTIME_TAIL));
  }
}

registerSpineSurvey({
  throughSpine: (label, why, input, exempt) => {
    requireSpineRuntime(label, why ?? '--poser spine');
    const side = runtimeSide(skeletonDataFromText(input.skeletonText, input.atlasText));
    return { ...surveyWith(side.structure, exempt, side.poser), source: { used: 'spine-core', why } };
  },
});
