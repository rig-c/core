/**
 * Runtime fact-supplier facade for `src/validate.ts`.
 *
 * Links nothing from `@esotericsoftware/spine-core` (`CUR07`): every runtime
 * constructor, `instanceof` guard, and enum read is injected lazily through `ops`.
 */
import type { AnimatedBoneFacts } from '../assertions/facts/animated_bones.ts';
import type { AnimationDurationFacts } from '../assertions/facts/animation_durations.ts';
import type { AtlasPageFacts } from '../assertions/facts/atlas_pages.ts';
import type { AtlasRegionFacts } from '../assertions/facts/atlas_regions.ts';
import type { BoneTimelineFacts } from '../assertions/facts/bone_timelines.ts';
import type { ConstraintTargetFacts } from '../assertions/facts/constraint_targets.ts';
import type { ConstraintFacts } from '../assertions/facts/constraints.ts';
import type { DeformSurveyFacts } from '../assertions/facts/deform_survey.ts';
import type { EventKeyFacts } from '../assertions/facts/event_keys.ts';
import type { LinkFacts } from '../assertions/facts/linked_meshes.ts';
import type { MeshFacts } from '../assertions/facts/mesh_attachments.ts';
import type { RegionJoinFacts } from '../assertions/facts/region_joins.ts';
import type { SequenceFacts } from '../assertions/facts/sequences.ts';
import type { SetupWorldFacts } from '../assertions/facts/setup_world.ts';
import type { SkeletonRosterFacts } from '../assertions/facts/skeleton_roster.ts';
import type { SkinEntryFacts } from '../assertions/facts/skin_entries.ts';
import type { SkinMemberFacts } from '../assertions/facts/skin_members.ts';
import type { SliderCompositionFacts } from '../assertions/facts/slider_composition.ts';
import type { SlotColourFacts } from '../assertions/facts/slot_colour.ts';
import type { StageFacts } from '../assertions/facts/stage.ts';
import type { StageBoxFacts } from '../assertions/facts/stage_box.ts';
import type { SteppedPoseFacts } from '../assertions/facts/stepped_poses.ts';
import type { TwoColourFacts } from '../assertions/facts/two_colour.ts';
import type { PolygonFacts } from '../assertions/facts/vertex_polygons.ts';
import type { Json } from '../assertions/values.ts';
import { attachmentRegionJoins } from '../region_joins.ts';
import { timelineAddBehaviour as readAddBehaviour, timelineAddCells as readAddCells, type TimelineAddBehaviour, type TimelineAddCell } from './additive.ts';
import { spineAnimationDurations as readDurations, spineSliderComposition as readSliders, timelineKey, type SliderReader, type TimelineOwners } from './animation-facts.ts';
import { spinePolygonFacts as readPolygons, spineSkinEntries as readSkinEntries, type PolygonAttachment } from './attachment-facts.ts';
import type { Suppliers, ValidateInput } from './checks/contracts.ts';
import { loadedConstraintEntry, type ConstraintEntryPredicates } from './constraint-entry.ts';
import { loadedConstraintFacts, type ConstraintReader } from './constraint-facts.ts';
import * as probes from './fact-probes.ts';
import { spineLinkFacts as readLinks, spineMeshFacts as readMeshes } from './loaded-meshes.ts';
import type { LoadedData } from './loaded-types.ts';
import * as posed from './posed-facts.ts';
import { loadedValues } from './skeleton-values.ts';
import { spineSetupWorld as readSetupWorld, spineStage as readStage, spineStageBox as readStageBox, type SetupReader } from './stage-facts.ts';
import type { SkeletonValue } from './value-walk.ts';

type LoadedSkeleton = ReturnType<SetupReader['setup']>;
type LoadedTimeline = Parameters<typeof timelineKey>[0];
type LoadedRegion = NonNullable<Parameters<typeof readSkinEntries>[1] extends (a: object) => infer R ? R : never>;
type LoadedMesh = NonNullable<Parameters<typeof readMeshes>[2] extends (a: object) => infer R ? R : never>;

export interface RuntimeFacadeOps {
  parse(input: Pick<ValidateInput, 'atlasText' | 'skeletonText'>): ReturnType<Suppliers['parse']>;
  meshCount: Suppliers['meshCount'];
  createSkeleton(data: LoadedData): LoadedSkeleton;
  applyAdditive(timeline: LoadedTimeline, skeleton: LoadedSkeleton, time: number): void;
  asRegion(attachment: object): LoadedRegion | null;
  asMesh(attachment: object): LoadedMesh | null;
  polygonOf(attachment: object): PolygonAttachment | null;
  poseReader: posed.PoseReader;
  setupWithoutPhysics(data: LoadedData): LoadedSkeleton;
  setupReader: SetupReader;
  atlasRegionNames(atlasText: string): string[] | null;
  surveyDeform(data: LoadedData, exempt: ReadonlySet<string>): ReturnType<DeformSurveyFacts['survey']>;
  timelineOwners: TimelineOwners;
  constraintReader: ConstraintReader;
  constraintPredicates: ConstraintEntryPredicates;
  rawConstraintTargets(raw: Json): ConstraintTargetFacts;
  createSliderReader(addBehaviour: (data: LoadedData, timeline: LoadedTimeline) => TimelineAddBehaviour): SliderReader;
}

export function createRuntimeFacade(ops: RuntimeFacadeOps) {
  const timelineAddBehaviour = (data: LoadedData, timeline: LoadedTimeline): TimelineAddBehaviour =>
    readAddBehaviour(data, timeline, ops.createSkeleton, (skeleton, time) => ops.applyAdditive(timeline, skeleton, time));

  const timelineAddCells = (data: LoadedData, timeline: LoadedTimeline): TimelineAddCell[] =>
    readAddCells(data, timeline, ops.createSkeleton, (skeleton, time) => ops.applyAdditive(timeline, skeleton, time));

  const spineSkinEntries = (data: LoadedData): SkinEntryFacts =>
    readSkinEntries(data, ops.asRegion);

  const spineSlotColourFacts = (raw: Json | null, data: LoadedData): SlotColourFacts =>
    posed.spineSlotColourFacts(raw, data, ops.poseReader);

  const spineTwoColourFacts = (raw: Json | null, data: LoadedData): TwoColourFacts =>
    posed.spineTwoColourFacts(raw, data, ops.poseReader);

  const spineSequenceFacts = (raw: Json | null, data: LoadedData): SequenceFacts =>
    posed.spineSequenceFacts(raw, data, ops.poseReader);

  const spineSteppedPoses = (raw: Json | null, data: LoadedData): SteppedPoseFacts =>
    posed.spineSteppedPoses(raw, data, ops.poseReader);

  const spineDeformSurvey = (data: LoadedData): DeformSurveyFacts => ({
    survey: (exempt) => ops.surveyDeform(data, exempt),
  });

  const spineAnimationDurations = (data: LoadedData): AnimationDurationFacts => readDurations(data);

  const spineStage = (data: LoadedData | null, modelText?: string): StageFacts => readStage(data, modelText);

  const spineStageBox = (data: LoadedData, modelText?: string): StageBoxFacts =>
    readStageBox(data, ops.setupReader, modelText);

  const spineSetupWorld = (data: LoadedData): SetupWorldFacts =>
    readSetupWorld(data, ops.setupWithoutPhysics);

  const spineRegionJoins = (atlasText: string, raw: Json | null): RegionJoinFacts => ({
    regionNames: ops.atlasRegionNames(atlasText),
    joins: raw ? attachmentRegionJoins(raw) : null,
  });

  const spineMeshFacts = (data: LoadedData, raw: Json | null): MeshFacts =>
    readMeshes(data, raw, ops.asMesh);

  const spineLinkFacts = (data: LoadedData, raw: Json | null): LinkFacts =>
    readLinks(data, raw, ops.asMesh);

  const spinePolygonFacts = (data: LoadedData, raw: Json | null): PolygonFacts =>
    readPolygons(data, raw, ops.polygonOf);

  const spineConstraintFacts = (data: LoadedData): ConstraintFacts =>
    loadedConstraintFacts(data, (c) => loadedConstraintEntry(c, ops.constraintPredicates), ops.constraintReader);

  const sliderReader = ops.createSliderReader(timelineAddBehaviour);

  const spineSliderComposition = (data: LoadedData): SliderCompositionFacts =>
    readSliders(data, sliderReader);

  const suppliers: Suppliers = {
    parse: (input: ValidateInput) => ops.parse(input),
    meshCount: ops.meshCount,
    spineSkinEntries,
    spineSlotColourFacts,
    spineTwoColourFacts,
    spineSequenceFacts,
    spineSteppedPoses,
    spineDeformSurvey,
    spineAnimationDurations,
    spineStage,
    spineStageBox,
    spineSetupWorld,
    spineRegionJoins,
    spineMeshFacts,
    spineLinkFacts,
    spinePolygonFacts,
    spineConstraintFacts,
    rawConstraintTargets: ops.rawConstraintTargets,
    spineSliderComposition,
  };

  return {
    suppliers,
    timelineAddBehaviour,
    timelineAddCells,
    spineSkinEntries,
    spineTwoColourFacts,
    spineSequenceFacts,
    spineSteppedPoses,
    spineDeformSurvey,
    spineAnimationDurations,
    spineStage,
    spineStageBox,
    spineSetupWorld,
    spineRegionJoins,
    spineMeshFacts,
    spineLinkFacts,
    spinePolygonFacts,
    spineConstraintFacts,
    rawConstraintTargets: ops.rawConstraintTargets,
    spineSliderComposition,
    runtimeFacts: (skeletonText: string, atlasText: string, modelText?: string): {
      skinEntries: SkinEntryFacts;
      atlasPages: AtlasPageFacts;
      slotColour: SlotColourFacts;
      animatedBones: AnimatedBoneFacts;
      skinMembers: SkinMemberFacts;
      regionJoins: RegionJoinFacts;
      atlasRegions: AtlasRegionFacts;
      stage: StageFacts;
      skeletonRoster: SkeletonRosterFacts;
      boneTimelines: BoneTimelineFacts;
      eventKeys: EventKeyFacts;
    } | null => probes.runtimeFacts(suppliers, skeletonText, atlasText, modelText),
    runtimeRigFacts: (skeletonText: string, atlasText: string): {
      meshes: MeshFacts;
      polygons: PolygonFacts;
      links: LinkFacts;
      constraints: ConstraintFacts;
    } | null => probes.runtimeRigFacts(suppliers, skeletonText, atlasText),
    runtimePosedFacts: (skeletonText: string, atlasText: string): {
      deformSurvey: DeformSurveyFacts;
      animationDurations: AnimationDurationFacts;
      twoColour: TwoColourFacts;
      sequences: SequenceFacts;
      steppedPoses: SteppedPoseFacts;
      boneTimelines: BoneTimelineFacts;
    } | null => probes.runtimePosedFacts(suppliers, skeletonText, atlasText),
    runtimeCut4c5Facts: (skeletonText: string, atlasText: string): {
      sliderComposition: SliderCompositionFacts;
      constraintTargets: ConstraintTargetFacts;
      constraints: ConstraintFacts;
    } | null => probes.runtimeCut4c5Facts(suppliers, skeletonText, atlasText),
    skeletonValues: (skeletonText: string, atlasText: string): SkeletonValue[] => {
      const { data } = ops.parse({ skeletonText, atlasText });
      return loadedValues(data, (timeline, loaded) => timelineKey(timeline, loaded, ops.timelineOwners));
    },
  };
}
