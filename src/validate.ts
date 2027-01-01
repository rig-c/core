/**
 * rigc validate — the other half of the tool.
 *
 * The parser is forgiving, and that is the danger: there are at least six ways
 * to write a wrong skeleton that loads with no error at all. So this stage has
 * two layers:
 *
 *   A. Round-trip through the REAL spine-core. If TextureAtlas or SkeletonJson
 *      throws, the artifact is dead on arrival — those are the two failures the
 *      parser does report.
 *   B. Assertions we make ourselves, because the parser will not. Every silent
 *      failure becomes one named machine check here.
 *
 * A failure is a named assertion, and a named assertion is a nonzero exit.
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
import type { Json } from './assertions/values.ts';
import { rawSkeletonRoster, rawSlotTimelines, rawBoneTimelines, rawEventKeys, spineAnimatedBones } from './validate/raw-facts.ts';
import type { AtlasPageFacts } from './assertions/facts/atlas_pages.ts';
import type { AnimatedBoneFacts } from './assertions/facts/animated_bones.ts';
import type { StageFacts } from './assertions/facts/stage.ts';
import type { AtlasRegionFacts } from './assertions/facts/atlas_regions.ts';
import type { SkinMemberFacts } from './assertions/facts/skin_members.ts';
import type { SkeletonRosterFacts } from './assertions/facts/skeleton_roster.ts';
import type { BoneTimelineFacts } from './assertions/facts/bone_timelines.ts';
import type { EventKeyFacts } from './assertions/facts/event_keys.ts';
import type { AnimationDurationFacts } from './assertions/facts/animation_durations.ts';
import type { SkinEntryFacts } from './assertions/facts/skin_entries.ts';
import type { SlotColourFacts } from './assertions/facts/slot_colour.ts';
import { attachmentRegionLookups, type AttachmentRegionJoin } from './assertions/region_lookups.ts';
import { attachmentRegionJoins } from './region_joins.ts';
import type { RegionJoinFacts } from './assertions/facts/region_joins.ts';
import type { SetupWorldFacts } from './assertions/facts/setup_world.ts';
import type { StageBoxFacts } from './assertions/facts/stage_box.ts';
import type { MeshFacts } from './assertions/facts/mesh_attachments.ts';
import type { PolygonFacts } from './assertions/facts/vertex_polygons.ts';
import type { LinkFacts } from './assertions/facts/linked_meshes.ts';
import type { ConstraintEntry, ConstraintFacts } from './assertions/facts/constraints.ts';
import type { DeformSurveyFacts } from './assertions/facts/deform_survey.ts';
import type { TwoColourFacts } from './assertions/facts/two_colour.ts';
import type { SequenceFacts } from './assertions/facts/sequences.ts';
import type { SliderCompositionFacts } from './assertions/facts/slider_composition.ts';
import type { ConstraintTargetFacts } from './assertions/facts/constraint_targets.ts';
import type { SteppedPoseFacts } from './assertions/facts/stepped_poses.ts';

import { spinePolygonFacts as readPolygons, spineSkinEntries as readSkinEntries, type PolygonAttachment } from './validate/attachment-facts.ts';
import { spineAnimationDurations as readDurations, spineSliderComposition as readSliders, timelineKey, type SliderReader, type TimelineOwners } from './validate/animation-facts.ts';
import { loadedConstraintFacts, type ConstraintReader } from './validate/constraint-facts.ts';
import * as probes from './validate/fact-probes.ts';
import { spineStage as readStage, spineStageBox as readStageBox, spineSetupWorld as readSetupWorld, type SetupReader } from './validate/stage-facts.ts';
import { constraintTargets } from './validate/constraint-targets.ts';
import type { LoadedData } from './validate/loaded-types.ts';
import { curveChannelValues } from './validate/curve-values.ts';
import { timelineAddBehaviour as readAddBehaviour, timelineAddCells as readAddCells, type TimelineAddBehaviour, type TimelineAddCell } from './validate/additive.ts';
import * as posed from './validate/posed-facts.ts';
import { spineMeshFacts as readMeshes, spineLinkFacts as readLinks } from './validate/loaded-meshes.ts';
import { loadedValues } from './validate/skeleton-values.ts';
import type { SkeletonValue } from './validate/value-walk.ts';
import { runChecks, type ValidateInput, type ValidateReport } from './validate/checks.ts';

export type { SkeletonValue };
export type { Failure } from './assertions/harness.ts';
export { rawSkeletonRoster, rawSlotTimelines, rawBoneTimelines, rawEventKeys, spineAnimatedBones };

/**
 * Which body of rules to hold the artifact to.
 *
 * ⭐ The distinction this draws is the difference between "wrong" and "not how we
 * do it here", and conflating the two is how a validator stops being usable on
 * anybody else's data. Fifteen of the 40 assertions are policy — seven for one
 * renderer (`rig-play`) and one project's canvas budget, eight for rigc's own
 * formations — and every one of them fires
 * on real, correct, editor-produced Spine data — the official example projects
 * carry clipping attachments, unweighted meshes, 116-triangle meshes and packed
 * atlases, all of which are perfectly valid and none of which spine-html likes.
 *
 * - `spine`      — is this valid Spine 4.3 that any runtime will play correctly?
 * - `rig-play`   — the above, plus this project's renderer and archetype policy.
 *
 * ⚠️ `validate()` has NO default profile — `ValidateInput.profile` is required,
 * and that is deliberate. A silent default here can only be wrong in one of two
 * directions: loosen it and a caller who did not ask gets a weaker gate than the
 * one they think they ran; tighten it and foreign data is refused by a policy the
 * caller has no stake in. Issue #221 flipped the CLI to `spine` while several
 * internal callers still wanted `spine-html`, at which point one constant could
 * no longer honestly serve both — so the choice is made at every call site now,
 * by the caller who knows which question they are asking.
 */
export type ValidateProfile = AssertionProfile;

// The profiles, the CLI's default and the report printer — `./assertions/report.ts` since issue #1060, so the
// entry that links none of spine-core gates and prints with them; every one is re-exported from here.
export { CLI_DEFAULT_PROFILE, reportLines, VALIDATE_PROFILES } from './assertions/report.ts';

// What kind of rule each assertion is — `./assertions/kinds.ts` since issue
// #1025, where the model side's harness reads the same table.

/**
 * Every assertion this validator knows, in registry order.
 *
 * Exported so a control can count them instead of quoting a number that goes
 * stale the next time one is added — two selftest cases used to assert `39` and
 * `14` as literals, which is a guardrail that has to be remembered rather than
 * one that holds.
 */
export const ASSERTION_NAMES: readonly string[] = Object.keys(ASSERTION_KIND);

/** How many assertions this profile applies, by the kinds it carries. */
export function assertionCountForProfile(profile: ValidateProfile): number {
  if (profile === 'rig-play') return ASSERTION_NAMES.length;
  return ASSERTION_NAMES.filter((name) => ASSERTION_KIND[name] === 'validity').length;
}

// What a SKIP says, by what the assertion was denied — `./assertions/reasons.ts`
// since issue #1025, so the assertion bodies that moved out of this file print
// the same sentences on both sides; every one is re-exported from here.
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

/** `physicsTimelineNames`' table, once it has been built. */
let physicsTimelineNamesTable: Record<number, string> | null = null;

/**
 * The skeleton-JSON name of each physics timeline, keyed by the runtime's own
 * `Property` id.
 *
 * ⚠️ Derived from the enum rather than from `timeline instanceof
 * PhysicsConstraintMassTimeline` and rather than from a list of digits: the ids
 * are what `ConstraintTimeline1` puts in its propertyId (`<Property>|<index>`),
 * and a renumbering of the enum moves both sides of this map at once. The names
 * on the right are the ones `SkeletonJson`'s physics branch reads
 * (`SkeletonJson.js:1063-1094`), which is also what a motion spec's `property`
 * says.
 *
 * ⚠️ Built on first use, not while the module loads (issue #1014): the
 * computed keys read the runtime's `Property` enum, and seven reads of it at
 * load time were the only spine-core access a module made before a command
 * ran — so `--help`, `render` and `check` on a rigc build all touched the
 * runtime for a table only the gate's physics rules consult.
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

/**
 * Which physics constraints a physics timeline that names NO constraint writes
 * into — the one reading of the unnamed form, for every rule that has to answer
 * it (`A23`, `A34`, `A42`; issue #726).
 *
 * `SkeletonJson` gives a physics group keyed by the empty name `constraintIndex
 * -1` (`SkeletonJson.js:1048-1054`), and the runtime reads that two ways. A
 * value timeline writes every active physics constraint whose own data declares
 * that property global — `PhysicsConstraintTimeline.apply` asks each subclass's
 * `global` (`Animation.js:2067-2075`). `reset` resets every active one and asks
 * no flag at all (`:2234-2238`). Activity is a skin question and is not asked
 * here: a constraint a skin switches on is still one the timeline can reach.
 *
 * 🔑 `constraints` may be the FILE's objects rather than loaded data, and that
 * is what makes this one reading rather than two: `SkeletonJson` copies each
 * `…Global` field onto the data verbatim (`:313-319`), so the runtime's own
 * `global`, asked of the raw object, reads exactly what it would read of the
 * loaded one — a string `"false"` included, which is truthy to both. A rule that
 * spelled `<property>Global` itself would be a second copy of the runtime's
 * table, free to disagree with it.
 */
export function unnamedPhysicsReach<C extends object>(timeline: Timeline, constraints: readonly C[]): C[] {
  if (timeline instanceof PhysicsConstraintResetTimeline) return [...constraints];
  if (!(timeline instanceof PhysicsConstraintTimeline)) return [];
  return constraints.filter((one) => Boolean(timeline.global(one as unknown as PhysicsConstraintData)));
}

/**
 * The timeline the runtime builds for one physics timeline NAME, read by the
 * runtime's own parser off a skeleton that holds nothing else — or null for a
 * name its physics branch skips (`SkeletonJson.js:1094`).
 *
 * ⚠️ This is how a raw-JSON rule gets the runtime's class for a name without a
 * table of the eight: a hand-kept map from `"strength"` to
 * `PhysicsConstraintStrengthTimeline` is the copy this avoids, and the parser's
 * `switch` is already that map. The probe skeleton declares no constraint, so
 * the only group it can carry is the unnamed one, and one key is all
 * `readTimeline1` needs to build the object.
 */
export function unnamedPhysicsTimeline(name: string): Timeline | null {
  const probe = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(''))).readSkeletonData({
    skeleton: {},
    animations: { probe: { physics: { '': { [name]: [{}] } } } },
  });
  return probe.animations[0]?.timelines[0] ?? null;
}

// `Json`, `isObj` and `atStoredKey` are `./assertions/values.ts`'s since issue
// #1025: the bodies that moved out of this file read values the same way.

// `attachmentRegionLookups` and `AttachmentRegionJoin` are
// `./assertions/region_lookups.ts`'s since issue #1025: A08's body runs on both
// sides, and the model side links nothing from the runtime. Re-exported here.
export { attachmentRegionLookups, type AttachmentRegionJoin };

// `attachmentRegionJoins` is `./region_joins.ts`'s since issue #1052: `explain` reads it, and an entry that links
// nothing of the runtime has to be able to load what `explain` reads. Re-exported here.
export { attachmentRegionJoins };

export type { TimelineAddBehaviour, TimelineAddCell };

function createSkeleton(data: LoadedData): Skeleton {
  return new Skeleton(data);
}

function additiveApplication(timeline: Timeline) {
  return (skeleton: Skeleton, time: number) => {
    timeline.apply(skeleton, time, time, null, 1, MixFrom.current, true, false, true);
  };
}

export function timelineAddBehaviour(data: ReturnType<SkeletonJson['readSkeletonData']>, timeline: Timeline): TimelineAddBehaviour {
  return readAddBehaviour(data, timeline, createSkeleton, additiveApplication(timeline));
}

export function timelineAddCells(data: ReturnType<SkeletonJson['readSkeletonData']>, timeline: Timeline): TimelineAddCell[] {
  return readAddCells(data, timeline, createSkeleton, additiveApplication(timeline));
}

export function spineSkinEntries(data: ReturnType<SkeletonJson['readSkeletonData']>): SkinEntryFacts {
  return readSkinEntries(data, (attachment) => attachment instanceof RegionAttachment ? attachment : null);
}

function resetWorld(skeleton: Skeleton): Skeleton {
  skeleton.setupPose();
  skeleton.update(0);
  skeleton.updateWorldTransform(Physics.reset);
  return skeleton;
}

// Only the facade constructs runtime objects and reads runtime enums. Keep those reads lazy.
const poseReader: posed.PoseReader = {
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
};

function spineSlotColourFacts(raw: Json | null, data: ReturnType<SkeletonJson['readSkeletonData']>): SlotColourFacts {
  return posed.spineSlotColourFacts(raw, data, poseReader);
}

export function spineTwoColourFacts(raw: Json | null, data: ReturnType<SkeletonJson['readSkeletonData']>): TwoColourFacts {
  return posed.spineTwoColourFacts(raw, data, poseReader);
}

export function spineSequenceFacts(raw: Json | null, data: ReturnType<SkeletonJson['readSkeletonData']>): SequenceFacts {
  return posed.spineSequenceFacts(raw, data, poseReader);
}

export function spineSteppedPoses(raw: Json | null, data: ReturnType<SkeletonJson['readSkeletonData']>): SteppedPoseFacts {
  return posed.spineSteppedPoses(raw, data, poseReader);
}

/**
 * The runtime's supply of A39's fact (issue #1025, cut 4c-3): the survey of
 * the loaded skeleton, read and posed by spine-core (`surveyDeformKeys`) — the
 * call A39 always made. The model side's supply is
 * `./assertions/model/deform_survey.ts`.
 */
export function spineDeformSurvey(data: ReturnType<SkeletonJson['readSkeletonData']>): DeformSurveyFacts {
  return { survey: (exempt) => surveyDeformKeys(data, exempt) };
}

export function spineAnimationDurations(data: ReturnType<SkeletonJson['readSkeletonData']>): AnimationDurationFacts {
  return readDurations(data);
}

export function spineStage(data: ReturnType<SkeletonJson['readSkeletonData']> | null, modelText?: string): StageFacts {
  return readStage(data, modelText);
}

function setupWithoutPhysics(data: LoadedData): Skeleton {
  const skeleton = new Skeleton(data);
  skeleton.setupPose();
  skeleton.updateWorldTransform(Physics.none);
  return skeleton;
}

const setupReader: SetupReader = {
  setup: setupWithoutPhysics,
  asBox: (attachment) => attachment instanceof BoundingBoxAttachment ? attachment : null,
  attachmentType(attachment) {
    if (attachment instanceof RegionAttachment) return 'region';
    if (attachment instanceof MeshAttachment) return 'mesh';
    if (attachment instanceof ClippingAttachment) return 'clipping';
    return attachment instanceof PathAttachment ? 'path' : 'point';
  },
};

export function spineStageBox(data: ReturnType<SkeletonJson['readSkeletonData']>, modelText?: string): StageBoxFacts {
  return readStageBox(data, setupReader, modelText);
}

export function spineSetupWorld(data: ReturnType<SkeletonJson['readSkeletonData']>): SetupWorldFacts {
  return readSetupWorld(data, setupWithoutPhysics);
}

/**
 * The runtime's supply of `RegionJoinFacts` (issue #1025, cut 4c-1), read
 * before the round trip as A08 always read it: the region names of a
 * `TextureAtlas` built from the atlas text for this alone (`null` when that
 * throws), and `attachmentRegionJoins` over the raw JSON (`null` when it did
 * not parse). The model side's supply is `./assertions/model/region_joins.ts`.
 */
export function spineRegionJoins(atlasText: string, raw: Json | null): RegionJoinFacts {
  let regionNames: string[] | null;
  try {
    regionNames = new TextureAtlas(atlasText).regions.map((r) => r.name);
  } catch {
    regionNames = null;
  }
  return { regionNames, joins: raw ? attachmentRegionJoins(raw) : null };
}

function meshOf(attachment: object): MeshAttachment | null {
  return attachment instanceof MeshAttachment ? attachment : null;
}

export function spineMeshFacts(data: ReturnType<SkeletonJson['readSkeletonData']>, raw: Json | null): MeshFacts {
  return readMeshes(data, raw, meshOf);
}

export function spineLinkFacts(data: ReturnType<SkeletonJson['readSkeletonData']>, raw: Json | null): LinkFacts {
  return readLinks(data, raw, meshOf);
}

function polygonOf(attachment: object): PolygonAttachment | null {
  if (attachment instanceof BoundingBoxAttachment) return { kind: 'boundingbox', attachment };
  if (attachment instanceof ClippingAttachment) return { kind: 'clipping', attachment };
  if (attachment instanceof PathAttachment) return { kind: 'path', attachment };
  return null;
}

export function spinePolygonFacts(data: ReturnType<SkeletonJson['readSkeletonData']>, raw: Json | null): PolygonFacts {
  return readPolygons(data, raw, polygonOf);
}

function propertyName(id: string): string | undefined {
  return Property[Number(id)];
}

const timelineOwners: TimelineOwners = {
  isBoneTimeline: (timeline): timeline is Timeline & { boneIndex: number } => isBoneTimeline(timeline),
  isSlotTimeline: (timeline): timeline is Timeline & { slotIndex: number } => isSlotTimeline(timeline),
  isConstraintTimeline: (timeline): timeline is Timeline & ConstraintTimeline => isConstraintTimeline(timeline),
};

const constraintReader: ConstraintReader = {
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
};

function constraintEntry(c: LoadedData['constraints'][number]): ConstraintEntry {
  // Taken structurally rather than through `ConstraintData<T, P>`, whose two
  // type arguments the runtime itself fills with `any` — which `src/` may not write.
  const runtimeClass = (c as { constructor: { name: string } }).constructor.name.replace(/Data$/, '');
  if (c instanceof PhysicsConstraintData) {
    const pose = c.setupPose;
    return {
      kind: 'physics',
      name: c.name,
      runtimeClass,
      physics: {
        bone: c.bone.name,
        boneLength: c.bone.length,
        components: { x: c.x, y: c.y, rotate: c.rotate, scaleX: c.scaleX, shearX: c.shearX },
        setup: { mix: pose.mix, massInverse: pose.massInverse, strength: pose.strength, damping: pose.damping },
        step: c.step,
      },
    };
  }
  if (c instanceof PathConstraintData) {
    const pose = c.setupPose;
    return { kind: 'path', name: c.name, runtimeClass, path: { bones: c.bones.map((b) => b.name), slot: c.slot.name, setup: { mixRotate: pose.mixRotate, mixX: pose.mixX, mixY: pose.mixY } } };
  }
  if (c instanceof SliderData) {
    const animation = c.animation;
    return {
      kind: 'slider',
      name: c.name,
      runtimeClass,
      slider: {
        animation: animation ? { name: animation.name, timelines: animation.timelines.length, duration: animation.duration } : null,
        bone: c.bone ? c.bone.name : null,
        loop: c.loop,
        scale: c.scale,
        mix: c.setupPose.mix,
      },
    };
  }
  if (c instanceof IkConstraintData) {
    const secondAncestors: string[] = [];
    if (c.bones.length === 2) for (let at = c.bones[1].parent; at !== null; at = at.parent) secondAncestors.push(at.name);
    return { kind: 'ik', name: c.name, runtimeClass, ik: { bones: c.bones.map((b) => b.name), target: c.target.name, mix: c.setupPose.mix, secondAncestors } };
  }
  if (c instanceof TransformConstraintData) {
    const pose = c.setupPose;
    // Channels in frame order, read only when a transform constraint is present.
    const mixes = [
      ['mixRotate', ToRotate],
      ['mixX', ToX],
      ['mixY', ToY],
      ['mixScaleX', ToScaleX],
      ['mixScaleY', ToScaleY],
      ['mixShearY', ToShearY],
    ] as const;
    return {
      kind: 'transform',
      name: c.name,
      runtimeClass,
      transform: {
        bones: c.bones.map((b) => b.name),
        mixes: mixes.map(([field, kind]) => (c.properties.some((from) => from.to.some((to) => to instanceof kind)) ? { field, setup: pose[field] } : null)),
      },
    };
  }
  throw new Error(`a constraint of class ${runtimeClass} is none of the five kinds`);
}

export function spineConstraintFacts(data: ReturnType<SkeletonJson['readSkeletonData']>): ConstraintFacts {
  return loadedConstraintFacts(data, constraintEntry, constraintReader);
}

/**
 * The runtime's supply of `ConstraintTargetFacts` (issue #1025, cut 4c-5):
 * A34's walk of the raw JSON, as A34 always walked it — the `constraints`
 * array's objects, then each animation (`Object.entries`, the file's order)
 * that is an object, its `ik` and `transform` groups (each entry ONE key
 * array) and its `path`, `physics` and `slider` groups (each entry an object
 * of named key arrays, or a bare value), each where the group is an object.
 * `reach` builds the timeline the parser builds for a physics timeline NAME
 * (`unnamedPhysicsTimeline`) and asks it of the file's physics constraint
 * objects (`unnamedPhysicsReach`). The model side's supply is
 * `./assertions/model/constraint_targets.ts`.
 */
export function rawConstraintTargets(raw: Json): ConstraintTargetFacts {
  return constraintTargets(raw, (name, rawPhysics) => {
    const timeline = unnamedPhysicsTimeline(name);
    if (timeline === null) return null;
    return { resets: timeline instanceof PhysicsConstraintResetTimeline, reached: unnamedPhysicsReach(timeline, rawPhysics).map((one) => String(one.name)) };
  });
}

const sliderReader: SliderReader = {
  ...timelineOwners,
  propertyName,
  attachmentAddress: posed.attachmentAddress,
  attachmentOf: (timeline) => timeline instanceof DeformTimeline || timeline instanceof RuntimeSequenceTimeline ? timeline.attachment : null,
  deformOf: (timeline) => timeline instanceof DeformTimeline ? timeline : null,
  sliderOf: (constraint) => constraint instanceof SliderData ? constraint : null,
  timelineAddBehaviour,
};

export function spineSliderComposition(data: ReturnType<SkeletonJson['readSkeletonData']>): SliderCompositionFacts {
  return readSliders(data, sliderReader);
}

export type { ValidateInput, ValidateReport };

const suppliers = {
  parse(input: Pick<ValidateInput, 'atlasText' | 'skeletonText'>) {
    const atlas = new TextureAtlas(input.atlasText);
    const json = new SkeletonJson(new AtlasAttachmentLoader(atlas));
    return { atlas, data: json.readSkeletonData(JSON.parse(input.skeletonText)) };
  },
  meshCount(data: LoadedData): number {
    let count = 0;
    for (const skin of data.skins) {
      for (const entry of skin.getAttachments()) if (entry.attachment instanceof MeshAttachment) count++;
    }
    return count;
  },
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
  rawConstraintTargets,
  spineSliderComposition,
};

export function validate(input: ValidateInput): ValidateReport {
  return runChecks(input, suppliers, ASSERTION_NAMES);
}

export function atlasDirOf(atlasPath: string): string {
  return dirname(resolve(atlasPath));
}

export function runtimeFacts(skeletonText: string, atlasText: string, modelText?: string): {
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
} | null {
  return probes.runtimeFacts(suppliers, skeletonText, atlasText, modelText);
}

export function runtimeRigFacts(skeletonText: string, atlasText: string): { meshes: MeshFacts; polygons: PolygonFacts; links: LinkFacts; constraints: ConstraintFacts } | null {
  return probes.runtimeRigFacts(suppliers, skeletonText, atlasText);
}

export function runtimePosedFacts(skeletonText: string, atlasText: string): { deformSurvey: DeformSurveyFacts; animationDurations: AnimationDurationFacts; twoColour: TwoColourFacts; sequences: SequenceFacts; steppedPoses: SteppedPoseFacts; boneTimelines: BoneTimelineFacts } | null {
  return probes.runtimePosedFacts(suppliers, skeletonText, atlasText);
}

export function runtimeCut4c5Facts(skeletonText: string, atlasText: string): { sliderComposition: SliderCompositionFacts; constraintTargets: ConstraintTargetFacts; constraints: ConstraintFacts } | null {
  return probes.runtimeCut4c5Facts(suppliers, skeletonText, atlasText);
}

export function skeletonValues(skeletonText: string, atlasText: string): SkeletonValue[] {
  const { data } = suppliers.parse({ skeletonText, atlasText });
  return loadedValues(data, (timeline, loaded) => timelineKey(timeline, loaded, timelineOwners));
}
