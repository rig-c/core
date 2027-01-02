import { a09AnimationDurationMatchesSpec } from '../../src/assertions/bodies/a09.ts';
import { a10NoNanAfterStepping } from '../../src/assertions/bodies/a10.ts';
import { a34ConstraintTimelineTargets } from '../../src/assertions/bodies/a34.ts';
import { a39DeformKeepsTriangleWinding } from '../../src/assertions/bodies/a39.ts';
import { a40SlidersComposeOnASharedTarget } from '../../src/assertions/bodies/a40.ts';
import { a43TwoColorTintLoadsAndPosesAsWritten } from '../../src/assertions/bodies/a43.ts';
import { a46SequenceAttachmentsShowTheFrameTheFileStates } from '../../src/assertions/bodies/a46.ts';
import type { AnimationDurationFacts } from '../../src/assertions/facts/animation_durations.ts';
import type { BoneTimelineFacts } from '../../src/assertions/facts/bone_timelines.ts';
import type { ConstraintTargetFacts } from '../../src/assertions/facts/constraint_targets.ts';
import type { DeformSurveyFacts } from '../../src/assertions/facts/deform_survey.ts';
import type { SequenceFacts } from '../../src/assertions/facts/sequences.ts';
import type { SliderCompositionFacts } from '../../src/assertions/facts/slider_composition.ts';
import type { SteppedFrame, SteppedPoseFacts } from '../../src/assertions/facts/stepped_poses.ts';
import type { TwoColourFacts } from '../../src/assertions/facts/two_colour.ts';
import { MODEL_SUPPLY, type ModelSupply } from '../../src/assertions/model/index.ts';
import type { ReadDocument } from '../../src/assertions/model/parse.ts';
import { CoreInputError, readModel } from '../../src/core/index.ts';
import { walkHistory } from '../../src/core/walk.ts';
import { noSkinView } from '../../src/render_core.ts';
import type { RigInfo } from '../../src/types.ts';
import { runtimeCut4c5Facts, runtimeFacts, runtimePosedFacts } from '../../src/validate.ts';
import { RIG_FACT_FAMILIES, rigFactsDerivationsOf, rigFactsSpelling, spineRigFacts, type RigFactFamily } from '../rig_facts.ts';
import { type AskedFamily, askFamilies, silentVerdicts } from './ask.ts';
import { modelGivenOf } from './inputs.ts';
import { askedAnimations, factSpellings, modelFactSet, wholeFamilyReading } from './spellings.ts';
import { CUT_4C1_FAMILIES, FACT_CUTS, type FactCut, type FactFamily, type FamilyTally, type VerdictRow } from './types.ts';

/** Both sides' `factSpellings` over one build. */
export function compareFacts(
  skeletonText: string,
  atlasText: string,
  modelText: string,
): Array<{ family: string; spine: string; model: string; identical: boolean }> | null {
  const walked = compareFactFamilies(skeletonText, atlasText, modelText, {}, {}, ['4c-1']);
  return walked === null ? null : walked.map(wholeFamilyReading);
}

/** The one walk (issue #1054): every fact family the moved bodies read, over one build. */
export function compareFactFamilies(
  skeletonText: string,
  atlasText: string,
  modelText: string,
  declared: { rig?: RigInfo; declaredDurations?: Record<string, number> },
  supply: Partial<ModelSupply> = {},
  cuts: readonly FactCut[] = FACT_CUTS,
): FamilyTally[] | null {
  let read: ReadDocument;
  try {
    read = { doc: readModel(modelText), json: JSON.parse(modelText) as Record<string, unknown> };
  } catch {
    return null;
  }
  const model: ModelSupply = { ...MODEL_SUPPLY, ...supply };
  const asked: Array<{ cut: FactCut; family: AskedFamily }> = [];
  const whole = (cut: FactCut, family: FactFamily, spine: string, modelSpelling: () => string): void =>
    void asked.push({
      cut,
      family: {
        family,
        spine: { reading: JSON.parse(spine) as unknown },
        model: () => ({ reading: JSON.parse(modelSpelling()) as unknown }),
        whole: ['reading'],
        ask: () => {},
      },
    });
  if (cuts.includes('4c-1')) {
    const runtime = runtimeFacts(skeletonText, atlasText, modelText);
    if (runtime === null) return null;
    const animations = askedAnimations(modelText);
    const spine = factSpellings(runtime, animations);
    let spelled: Record<string, string> | null = null;
    const modelSpelling = (): Record<string, string> =>
      (spelled ??= factSpellings(modelFactSet(modelText, modelGivenOf(modelText, skeletonText, atlasText), model), animations));
    for (const family of CUT_4C1_FAMILIES) whole('4c-1', family, spine[family], () => modelSpelling()[family]);
  }
  if (cuts.includes('4c-2')) {
    const runtime = spineRigFacts(skeletonText, atlasText);
    if (runtime === null) return null;
    const spine = rigFactsSpelling(runtime);
    let spelled: Record<RigFactFamily, string> | null = null;
    const modelSpelling = (): Record<RigFactFamily, string> =>
      (spelled ??= rigFactsSpelling({
        meshes: model.meshes(read),
        polygons: model.polygons(read),
        links: model.links(read),
        constraints: model.constraints(read),
      }));
    for (const family of RIG_FACT_FAMILIES) whole('4c-2', family, spine[family], () => modelSpelling()[family]);
  }
  if (cuts.includes('4c-3') || cuts.includes('4c-5a')) {
    const runtime = runtimePosedFacts(skeletonText, atlasText);
    if (runtime === null) return null;
    if (cuts.includes('4c-3')) {
      const { rig, declaredDurations } = declared;
      asked.push(
        { cut: '4c-3', family: { family: 'deform survey', spine: runtime.deformSurvey, model: () => model.deformSurvey(read), whole: [], ask: (f) => a39DeformKeepsTriangleWinding(silentVerdicts(), f as DeformSurveyFacts, rig) } },
        { cut: '4c-3', family: { family: 'animation durations', spine: runtime.animationDurations, model: () => model.animationDurations(read), whole: ['animations'], ask: (f) => a09AnimationDurationMatchesSpec(silentVerdicts(), f as AnimationDurationFacts, declaredDurations) } },
        { cut: '4c-3', family: { family: 'two-colour tint', spine: runtime.twoColour, model: () => model.twoColour(read), whole: ['slotDarks', 'slotTimelines'], ask: (f) => a43TwoColorTintLoadsAndPosesAsWritten(silentVerdicts(), f as TwoColourFacts) } },
        { cut: '4c-3', family: { family: 'sequences', spine: runtime.sequences, model: () => model.sequences(read), whole: ['entries', 'timelines'], ask: (f) => a46SequenceAttachmentsShowTheFrameTheFileStates(silentVerdicts(), f as SequenceFacts) } },
      );
    }
    if (cuts.includes('4c-5a')) {
      const timelines: BoneTimelineFacts = runtime.boneTimelines;
      let history: ReturnType<typeof walkHistory> = { bones: new Map(), slots: new Map() };
      try {
        history = walkHistory(noSkinView(read.doc));
      } catch (err) {
        if (!(err instanceof CoreInputError)) throw err;
      }
      const frame = (f: SteppedFrame): unknown => ({
        ...f,
        bones: f.bones.map((b) => (history.bones.has(b.name) ? { name: b.name, inherit: b.inherit, history: history.bones.get(b.name) } : b)),
        drawn: f.drawn.map((d) =>
          history.slots.has(d.slot)
            ? { slot: d.slot, attachment: d.attachment, history: history.bones.get(history.slots.get(d.slot) ?? '') }
            : d,
        ),
      });
      const spelling =
        history.bones.size === 0
          ? undefined
          : { setup: (v: unknown) => frame(v as SteppedFrame), walk: (v: unknown) => (v as SteppedFrame[]).map(frame) };
      asked.push({
        cut: '4c-5a',
        family: {
          family: 'stepped poses',
          spine: runtime.steppedPoses,
          model: () => model.steppedPoses(read),
          whole: ['boneCount', 'steppedAnimations'],
          ask: (f) => a10NoNanAfterStepping(silentVerdicts(), timelines, f as SteppedPoseFacts),
          ...(spelling === undefined ? {} : { spelling }),
        },
      });
    }
  }
  if (cuts.includes('4c-5')) {
    const runtime = runtimeCut4c5Facts(skeletonText, atlasText);
    if (runtime === null) return null;
    asked.push(
      { cut: '4c-5', family: { family: 'slider composition', spine: runtime.sliderComposition, model: () => model.sliderComposition(read), whole: ['sliders'], ask: (f) => a40SlidersComposeOnASharedTarget(silentVerdicts(), f as SliderCompositionFacts, runtime.constraints) } },
      { cut: '4c-5', family: { family: 'constraint targets', spine: runtime.constraintTargets, model: () => model.constraintTargets(read), whole: ['constraints', 'groupsByAnimation'], ask: (f) => a34ConstraintTimelineTargets(silentVerdicts(), f as ConstraintTargetFacts) } },
    );
  }
  const ordered = FACT_CUTS.flatMap((cut) => asked.filter((a) => a.cut === cut));
  const tallies = askFamilies(ordered.map((a) => a.family));
  return tallies.map((t, i) => ({ ...t, cut: ordered[i].cut }));
}

export function comparePosedFacts(
  skeletonText: string,
  atlasText: string,
  modelText: string,
  rig: RigInfo | undefined,
  declaredDurations: Record<string, number> | undefined,
  supply: Partial<ModelSupply> = {},
): FamilyTally[] | null {
  return compareFactFamilies(skeletonText, atlasText, modelText, { rig, declaredDurations }, supply, ['4c-3']);
}

export function compareCut4c5Facts(
  skeletonText: string,
  atlasText: string,
  modelText: string,
  supply: Partial<ModelSupply> = {},
): FamilyTally[] | null {
  return compareFactFamilies(skeletonText, atlasText, modelText, {}, supply, ['4c-5']);
}

export function compareSteppedPoses(
  skeletonText: string,
  atlasText: string,
  modelText: string,
  supply: Partial<ModelSupply> = {},
): FamilyTally[] | null {
  return compareFactFamilies(skeletonText, atlasText, modelText, {}, supply, ['4c-5a']);
}

export function walkedFacts(
  skeletonText: string,
  atlasText: string,
  modelText: string,
  rig: RigInfo | undefined,
  declaredDurations: Record<string, number> | undefined,
): Pick<VerdictRow, 'facts' | 'rigFacts' | 'posedFacts' | 'cut4c5Facts' | 'steppedFacts'> {
  const walked = compareFactFamilies(skeletonText, atlasText, modelText, { rig, declaredDurations });
  if (walked === null) return { facts: [], rigFacts: null, posedFacts: null, cut4c5Facts: null, steppedFacts: null };
  const of = (cut: FactCut): FamilyTally[] => walked.filter((t) => t.cut === cut);
  const derivations = rigFactsDerivationsOf(skeletonText, atlasText, modelText);
  return {
    facts: of('4c-1').map(wholeFamilyReading),
    rigFacts: derivations === null ? null : { differing: of('4c-2').map(wholeFamilyReading).filter((r) => !r.identical), derivations },
    posedFacts: of('4c-3'),
    cut4c5Facts: of('4c-5'),
    steppedFacts: of('4c-5a'),
  };
}
