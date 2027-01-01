import type { Json } from '../assertions/values.ts';
import type { AtlasRegionFacts } from '../assertions/facts/atlas_regions.ts';
import type { runChecks, ValidateInput } from './checks.ts';
import type { LoadedData } from './loaded-types.ts';
import { rawBoneTimelines, rawEventKeys, rawSkeletonRoster, spineAnimatedBones } from './raw-facts.ts';

type ProbeReader = Pick<Parameters<typeof runChecks>[1],
  | 'spineSkinEntries'
  | 'spineSlotColourFacts'
  | 'spineRegionJoins'
  | 'spineStage'
  | 'spineMeshFacts'
  | 'spinePolygonFacts'
  | 'spineLinkFacts'
  | 'spineConstraintFacts'
  | 'spineDeformSurvey'
  | 'spineAnimationDurations'
  | 'spineTwoColourFacts'
  | 'spineSequenceFacts'
  | 'spineSteppedPoses'
  | 'spineSliderComposition'
  | 'rawConstraintTargets'
> & {
  parse(input: Pick<ValidateInput, 'skeletonText' | 'atlasText'>): { atlas: NonNullable<AtlasRegionFacts['atlas']>; data: LoadedData };
};

function readProbe(reader: ProbeReader, skeletonText: string, atlasText: string): { data: LoadedData; raw: Json } | null {
  try {
    const raw = JSON.parse(skeletonText) as Json;
    const { data } = reader.parse({ skeletonText, atlasText });
    return { data, raw };
  } catch {
    return null;
  }
}

/**
 * The facts the moved bodies read, as `validate()` supplies them from a pair
 * spine-core loads — or `null` when the load throws, which is A00's failure
 * and `validate()`'s to name. For the selftest and `tools/verdict_gate.ts`,
 * which compare these with the model side's fact by fact, where a verdict
 * line would hide a difference (an order nothing failed on, a name no line
 * printed); `validate()` itself builds them from its own round trip.
 */
export function runtimeFacts(reader: ProbeReader, skeletonText: string, atlasText: string, modelText?: string) {
  let loaded: ReturnType<ProbeReader['parse']>;
  try {
    loaded = reader.parse({ skeletonText, atlasText });
  } catch {
    return null;
  }
  const { atlas, data } = loaded;
  const raw = JSON.parse(skeletonText) as Json;
  return {
    skinEntries: reader.spineSkinEntries(data),
    atlasPages: { atlas },
    slotColour: reader.spineSlotColourFacts(raw, data),
    animatedBones: spineAnimatedBones(raw),
    skinMembers: data,
    regionJoins: reader.spineRegionJoins(atlasText, raw),
    atlasRegions: { atlas },
    stage: reader.spineStage(data, modelText),
    skeletonRoster: rawSkeletonRoster(raw),
    boneTimelines: rawBoneTimelines(raw),
    eventKeys: rawEventKeys(raw),
  };
}

/**
 * The facts cut 4c-2's bodies read, as `validate()` supplies them from a pair
 * spine-core loads — or `null` when the load throws (A00's failure). For the
 * selftest and `tools/verdict_gate.ts`, which compare them with the model
 * side's fact by fact, where a verdict line would hide a difference.
 */
export function runtimeRigFacts(reader: ProbeReader, skeletonText: string, atlasText: string) {
  const loaded = readProbe(reader, skeletonText, atlasText);
  if (loaded === null) return null;
  const { data, raw } = loaded;
  return {
    meshes: reader.spineMeshFacts(data, raw),
    polygons: reader.spinePolygonFacts(data, raw),
    links: reader.spineLinkFacts(data, raw),
    constraints: reader.spineConstraintFacts(data),
  };
}

/**
 * Cut 4c-3's facts (issue #1025) as `validate()` supplies them from a pair
 * spine-core loads — A39's survey, A09's durations, A43's tint and A46's series
 * — or `null` when the load throws. For the selftest's `VF12` and
 * `tools/verdict_gate.ts`, which hand them to the bodies and ask the model
 * side's suppliers the same questions, value by value.
 */
export function runtimePosedFacts(reader: ProbeReader, skeletonText: string, atlasText: string) {
  const loaded = readProbe(reader, skeletonText, atlasText);
  if (loaded === null) return null;
  const { data, raw } = loaded;
  return {
    deformSurvey: reader.spineDeformSurvey(data),
    animationDurations: reader.spineAnimationDurations(data),
    twoColour: reader.spineTwoColourFacts(raw, data),
    sequences: reader.spineSequenceFacts(raw, data),
    steppedPoses: reader.spineSteppedPoses(raw, data),
    boneTimelines: rawBoneTimelines(raw),
  };
}

/**
 * Cut 4c-5's facts (issue #1025) as `validate()` supplies them from a pair
 * spine-core loads — A40's sliders and A34's constraint groups, with the
 * constraint facts A40 reads beside them — or `null` when the load throws.
 * For the selftest's `VF14` and `tools/verdict_gate.ts`, which hand them to
 * the bodies and ask the model side's suppliers the same questions.
 */
export function runtimeCut4c5Facts(reader: ProbeReader, skeletonText: string, atlasText: string) {
  const loaded = readProbe(reader, skeletonText, atlasText);
  if (loaded === null) return null;
  const { data, raw } = loaded;
  return {
    sliderComposition: reader.spineSliderComposition(data),
    constraintTargets: reader.rawConstraintTargets(raw),
    constraints: reader.spineConstraintFacts(data),
  };
}
