/**
 * rigc validate — the other half of the tool.
 *
 * Round-trips emitted artifacts through the real `@esotericsoftware/spine-core`
 * parser and runs the named assertions on top. Fact suppliers and constraint
 * entry conversion live under `./validate/`.
 */
import { dirname, resolve } from 'node:path';
import {
  AnimationState,
  AnimationStateData,
  AtlasAttachmentLoader,
  BoundingBoxAttachment,
  ClippingAttachment,
  type ConstraintTimeline,
  type CurveTimeline,
  DeformTimeline,
  IkConstraintData,
  Inherit,
  isBoneTimeline,
  isConstraintTimeline,
  isSlotTimeline,
  MeshAttachment,
  MixFrom,
  PathAttachment,
  PathConstraintData,
  Physics,
  PhysicsConstraintData,
  PhysicsConstraintPose,
  PhysicsConstraintResetTimeline,
  PhysicsConstraintTimeline,
  Property,
  RegionAttachment,
  SequenceTimeline as RuntimeSequenceTimeline,
  Skeleton,
  SkeletonJson,
  SliderData,
  TextureAtlas,
  type TextureAtlasRegion,
  type Timeline,
  ToRotate,
  ToScaleX,
  ToScaleY,
  ToShearY,
  ToX,
  ToY,
  TransformConstraintData,
} from '@esotericsoftware/spine-core';
import { surveyDeformKeys } from './deformmeasure.ts';
import { physicsRuleFor } from './timelines.ts';
import { ASSERTION_KIND, type AssertionProfile } from './assertions/kinds.ts';
import { attachmentRegionLookups, type AttachmentRegionJoin } from './assertions/region_lookups.ts';
import { attachmentRegionJoins } from './region_joins.ts';
import { rawSkeletonRoster, rawSlotTimelines, rawBoneTimelines, rawEventKeys, spineAnimatedBones } from './validate/raw-facts.ts';
import type { TimelineOwners } from './validate/animation-facts.ts';
import { constraintTargets } from './validate/constraint-targets.ts';
import type { LoadedData } from './validate/loaded-types.ts';
import { curveChannelValues } from './validate/curve-values.ts';
import type { TimelineAddBehaviour, TimelineAddCell } from './validate/additive.ts';
import * as posed from './validate/posed-facts.ts';
import type { SkeletonValue } from './validate/value-walk.ts';
import { runChecks, type ValidateInput, type ValidateReport } from './validate/checks.ts';
import { createRuntimeFacade } from './validate/runtime-facade.ts';

export type { SkeletonValue };
export type { Failure } from './assertions/harness.ts';
export { rawSkeletonRoster, rawSlotTimelines, rawBoneTimelines, rawEventKeys, spineAnimatedBones };

/**
 * Which body of rules to hold the artifact to (`spine` validity vs `rig-play`
 * policy). `ValidateInput.profile` is required so there is no silent default.
 */
export type ValidateProfile = AssertionProfile;

export { CLI_DEFAULT_PROFILE, reportLines, VALIDATE_PROFILES } from './assertions/report.ts';

/** Every assertion this validator knows, in registry order. */
export const ASSERTION_NAMES: readonly string[] = Object.keys(ASSERTION_KIND);

/** How many assertions this profile applies, by the kinds it carries. */
export function assertionCountForProfile(profile: ValidateProfile): number {
  if (profile === 'rig-play') return ASSERTION_NAMES.length;
  return ASSERTION_NAMES.filter((name) => ASSERTION_KIND[name] === 'validity').length;
}

export {
  SKIP_NO_ANIMATION,
  SKIP_NO_ATLAS,
  SKIP_NO_ATLAS_PAGE,
  SKIP_NO_ATLAS_REGION,
  SKIP_NO_ATTACHMENT_REGION_JOIN,
  SKIP_NO_DECLARED_DURATION,
  SKIP_NO_LINKED_MESH,
  SKIP_NO_MESH_ATTACHMENT,
  SKIP_NO_PHYSICS_CONSTRAINT,
  SKIP_NO_POSE,
  SKIP_NO_REGION_ATTACHMENT,
  SKIP_NO_SEPARABLE_COLOR,
  SKIP_NO_SEQUENCE,
  SKIP_NO_SKELETON,
  SKIP_NO_TIMELINE,
  SKIP_NO_TWO_COLOR_TINT,
} from './assertions/reasons.ts';

export { attachmentRegionLookups, type AttachmentRegionJoin };
export { attachmentRegionJoins };
export type { TimelineAddBehaviour, TimelineAddCell };
export type { ValidateInput, ValidateReport };

/** `physicsTimelineNames`' table, once it has been built. */
let physicsTimelineNamesTable: Record<number, string> | null = null;

/**
 * The skeleton-JSON name of each physics timeline, keyed by the runtime's own
 * `Property` id. Built lazily so load-time spine-core access stays zero (#1014).
 */
export function physicsTimelineNames(): Record<number, string> {
  physicsTimelineNamesTable ??= {
    [Property.physicsConstraintInertia]: 'inertia',
    [Property.physicsConstraintStrength]: 'strength',
    [Property.physicsConstraintDamping]: 'damping',
    [Property.physicsConstraintMass]: 'mass',
    [Property.physicsConstraintWind]: 'wind',
    [Property.physicsConstraintGravity]: 'gravity',
    [Property.physicsConstraintMix]: 'mix',
  };
  return physicsTimelineNamesTable;
}

/** Which physics constraints an unnamed physics timeline writes into (`A23`, `A34`, `A42`). */
export function unnamedPhysicsReach<C extends object>(timeline: Timeline, constraints: readonly C[]): C[] {
  if (timeline instanceof PhysicsConstraintResetTimeline) return [...constraints];
  if (!(timeline instanceof PhysicsConstraintTimeline)) return [];
  return constraints.filter((one) => Boolean(timeline.global(one as unknown as PhysicsConstraintData)));
}

/** The timeline the runtime builds for one physics timeline name, or null when skipped. */
export function unnamedPhysicsTimeline(name: string): Timeline | null {
  const probe = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(''))).readSkeletonData({
    skeleton: {},
    animations: { probe: { physics: { '': { [name]: [{}] } } } },
  });
  return probe.animations[0]?.timelines[0] ?? null;
}

function resetWorld(skeleton: Skeleton): Skeleton {
  skeleton.setupPose();
  skeleton.update(0);
  skeleton.updateWorldTransform(Physics.reset);
  return skeleton;
}

function setupWithoutPhysics(data: LoadedData): Skeleton {
  const skeleton = new Skeleton(data);
  skeleton.setupPose();
  skeleton.updateWorldTransform(Physics.none);
  return skeleton;
}

function propertyName(id: string): string | undefined {
  return Property[Number(id)];
}

const timelineOwners: TimelineOwners = {
  isBoneTimeline: (timeline): timeline is Timeline & { boneIndex: number } => isBoneTimeline(timeline),
  isSlotTimeline: (timeline): timeline is Timeline & { slotIndex: number } => isSlotTimeline(timeline),
  isConstraintTimeline: (timeline): timeline is Timeline & ConstraintTimeline => isConstraintTimeline(timeline),
};

const runtime = createRuntimeFacade({
  parse(input) {
    const atlas = new TextureAtlas(input.atlasText);
    const json = new SkeletonJson(new AtlasAttachmentLoader(atlas));
    return { atlas, data: json.readSkeletonData(JSON.parse(input.skeletonText)) };
  },
  meshCount(data) {
    let count = 0;
    for (const skin of data.skins) {
      for (const entry of skin.getAttachments()) if (entry.attachment instanceof MeshAttachment) count++;
    }
    return count;
  },
  createSkeleton: (data) => new Skeleton(data),
  applyAdditive: (timeline, skeleton, time) => {
    timeline.apply(skeleton, time, time, null, 1, MixFrom.current, true, false, true);
  },
  asRegion: (attachment) => (attachment instanceof RegionAttachment ? attachment : null),
  asMesh: (attachment) => (attachment instanceof MeshAttachment ? attachment : null),
  polygonOf: (attachment) => {
    if (attachment instanceof BoundingBoxAttachment) return { kind: 'boundingbox', attachment };
    if (attachment instanceof ClippingAttachment) return { kind: 'clipping', attachment };
    if (attachment instanceof PathAttachment) return { kind: 'path', attachment };
    return null;
  },
  poseReader: {
    setup: (data) => resetWorld(new Skeleton(data)),
    track(data, name, loop) {
      const skeleton = new Skeleton(data);
      const state = new AnimationState(new AnimationStateData(data));
      state.setAnimation(0, name, loop);
      resetWorld(skeleton);
      return (step, updateWorld) => {
        state.update(step);
        state.apply(skeleton);
        if (updateWorld) {
          skeleton.update(step);
          skeleton.updateWorldTransform(Physics.update);
        }
        return skeleton;
      };
    },
    region(pose) {
      const shown = pose.attachment;
      const sequence = shown instanceof RegionAttachment || shown instanceof MeshAttachment ? shown.sequence : null;
      return sequence === null ? null : ((sequence.regions[sequence.resolveIndex(pose)] as TextureAtlasRegion | null | undefined)?.name ?? null);
    },
    isMode: (inherit) => typeof inherit === 'number' && Inherit[inherit] !== undefined,
  },
  setupWithoutPhysics,
  setupReader: {
    setup: setupWithoutPhysics,
    asBox: (attachment) => (attachment instanceof BoundingBoxAttachment ? attachment : null),
    attachmentType(attachment) {
      if (attachment instanceof RegionAttachment) return 'region';
      if (attachment instanceof MeshAttachment) return 'mesh';
      if (attachment instanceof ClippingAttachment) return 'clipping';
      return attachment instanceof PathAttachment ? 'path' : 'point';
    },
  },
  atlasRegionNames(atlasText) {
    try {
      return new TextureAtlas(atlasText).regions.map((r) => r.name);
    } catch {
      return null;
    }
  },
  surveyDeform: (data, exempt) => surveyDeformKeys(data, exempt),
  timelineOwners,
  constraintReader: {
    isPhysicsData: (constraint) => constraint instanceof PhysicsConstraintData,
    isConstraintTimeline: timelineOwners.isConstraintTimeline,
    propertyName,
    isReset: (timeline) => timeline instanceof PhysicsConstraintResetTimeline,
    isPath: (attachment) => attachment instanceof PathAttachment,
    unnamedPhysicsReach,
    channelValues: (timeline, channel) => curveChannelValues(timeline as CurveTimeline & ConstraintTimeline, channel),
    physicsPose(timeline, word) {
      if (!(timeline instanceof PhysicsConstraintTimeline)) return undefined;
      const rule = physicsRuleFor(word);
      if (rule === undefined) return undefined;
      const probe = new PhysicsConstraintPose();
      return (value) => {
        timeline.set(probe, value);
        return probe[rule.field];
      };
    },
  },
  constraintPredicates: {
    asPhysics: (c) => (c instanceof PhysicsConstraintData ? c : null),
    asPath: (c) => (c instanceof PathConstraintData ? c : null),
    asSlider: (c) => (c instanceof SliderData ? c : null),
    asIk: (c) => (c instanceof IkConstraintData ? c : null),
    asTransform: (c) => (c instanceof TransformConstraintData ? c : null),
    hasTransformMix: (to, field) => {
      if (field === 'mixRotate') return to instanceof ToRotate;
      if (field === 'mixX') return to instanceof ToX;
      if (field === 'mixY') return to instanceof ToY;
      if (field === 'mixScaleX') return to instanceof ToScaleX;
      if (field === 'mixScaleY') return to instanceof ToScaleY;
      return to instanceof ToShearY;
    },
  },
  rawConstraintTargets: (raw) =>
    constraintTargets(raw, (name, rawPhysics) => {
      const timeline = unnamedPhysicsTimeline(name);
      if (timeline === null) return null;
      return { resets: timeline instanceof PhysicsConstraintResetTimeline, reached: unnamedPhysicsReach(timeline, rawPhysics).map((one) => String(one.name)) };
    }),
  createSliderReader: (addBehaviour) => ({
    ...timelineOwners,
    propertyName,
    attachmentAddress: posed.attachmentAddress,
    attachmentOf: (timeline) => (timeline instanceof DeformTimeline || timeline instanceof RuntimeSequenceTimeline ? timeline.attachment : null),
    deformOf: (timeline) => (timeline instanceof DeformTimeline ? timeline : null),
    sliderOf: (constraint) => (constraint instanceof SliderData ? constraint : null),
    timelineAddBehaviour: addBehaviour,
  }),
});

export const {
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
  rawConstraintTargets,
  spineSliderComposition,
  runtimeFacts,
  runtimeRigFacts,
  runtimePosedFacts,
  runtimeCut4c5Facts,
  skeletonValues,
} = runtime;

export function validate(input: ValidateInput): ValidateReport {
  return runChecks(input, runtime.suppliers, ASSERTION_NAMES);
}

export function atlasDirOf(atlasPath: string): string {
  return dirname(resolve(atlasPath));
}
