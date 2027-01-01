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
  type Animation,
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
import { documentStage, documentStageBox } from './validate/document-stage.ts';
import { polygonRunFindings } from './validate/geometry-findings.ts';
import { physicsRuleFor } from './timelines.ts';
import { ASSERTION_KIND, type AssertionProfile } from './assertions/kinds.ts';
import { isObj, type Json } from './assertions/values.ts';
import { rawSkeletonRoster, rawSlotTimelines, rawBoneTimelines, rawEventKeys, spineAnimatedBones } from './validate/raw-facts.ts';
import type { SkinEntryFacts } from './assertions/facts/skin_entries.ts';
import type { AtlasPageFacts } from './assertions/facts/atlas_pages.ts';
import type { SlotColourFacts } from './assertions/facts/slot_colour.ts';
import { attachmentRegionLookups, type AttachmentRegionJoin } from './assertions/region_lookups.ts';
import { attachmentRegionJoins } from './region_joins.ts';
import type { AnimatedBoneFacts } from './assertions/facts/animated_bones.ts';
import type { RegionJoinFacts } from './assertions/facts/region_joins.ts';
import type { StageFacts } from './assertions/facts/stage.ts';
import type { AtlasRegionFacts } from './assertions/facts/atlas_regions.ts';
import type { SkinMemberFacts } from './assertions/facts/skin_members.ts';
import { inactiveAtSetup, type SetupWorldFacts } from './assertions/facts/setup_world.ts';
import type { StageBoxFacts } from './assertions/facts/stage_box.ts';
import type { MeshFacts } from './assertions/facts/mesh_attachments.ts';
import type { ClipEnd, PolygonEntry, PolygonFacts } from './assertions/facts/vertex_polygons.ts';
import type { LinkFacts } from './assertions/facts/linked_meshes.ts';
import type { ConstraintEntry, ConstraintFacts, ConstraintTimeline as ConstraintTimelineFact } from './assertions/facts/constraints.ts';
import type { SkeletonRosterFacts } from './assertions/facts/skeleton_roster.ts';
import type { BoneTimelineFacts } from './assertions/facts/bone_timelines.ts';
import type { EventKeyFacts } from './assertions/facts/event_keys.ts';
import type { DeformSurveyFacts } from './assertions/facts/deform_survey.ts';
import type { AnimationDurationFacts } from './assertions/facts/animation_durations.ts';
import type { TwoColourFacts } from './assertions/facts/two_colour.ts';
import type { SequenceFacts } from './assertions/facts/sequences.ts';
import type { SliderCompositionFacts, SliderFact, SliderTimelineFact } from './assertions/facts/slider_composition.ts';
import type { ConstraintTargetFacts } from './assertions/facts/constraint_targets.ts';
import type { SteppedPoseFacts } from './assertions/facts/stepped_poses.ts';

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

/**
 * The runtime's supply of `SkinEntryFacts` (issue #1025): every skin of the
 * loaded skeleton in the loaded order, and each skin's entries as
 * `getAttachments()` lists them — the walk this file's prelude makes for its
 * own lists, made once more here so the facts the moved bodies read are a
 * value the selftest can compare with the model side's, order included.
 */
export function spineSkinEntries(data: ReturnType<SkeletonJson['readSkeletonData']>): SkinEntryFacts {
  const regionAttachments: RegionAttachment[] = [];
  for (const skin of data.skins) {
    for (const entry of skin.getAttachments()) {
      if (entry.attachment instanceof RegionAttachment) regionAttachments.push(entry.attachment);
    }
  }
  return { regionAttachments };
}

/**
 * The facts the moved bodies read, as `validate()` supplies them from a pair
 * spine-core loads — or `null` when the load throws, which is A00's failure
 * and `validate()`'s to name. For the selftest and `tools/verdict_gate.ts`,
 * which compare these with the model side's fact by fact, where a verdict
 * line would hide a difference (an order nothing failed on, a name no line
 * printed); `validate()` itself builds them from its own round trip.
 */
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
  let atlas: TextureAtlas;
  let data: ReturnType<SkeletonJson['readSkeletonData']>;
  try {
    atlas = new TextureAtlas(atlasText);
    data = new SkeletonJson(new AtlasAttachmentLoader(atlas)).readSkeletonData(JSON.parse(skeletonText));
  } catch {
    return null;
  }
  const raw = JSON.parse(skeletonText) as Json;
  return {
    skinEntries: spineSkinEntries(data),
    atlasPages: { atlas },
    slotColour: spineSlotColourFacts(raw, data),
    animatedBones: spineAnimatedBones(raw),
    skinMembers: data,
    regionJoins: spineRegionJoins(atlasText, raw),
    atlasRegions: { atlas },
    stage: spineStage(data, modelText),
    skeletonRoster: rawSkeletonRoster(raw),
    boneTimelines: rawBoneTimelines(raw),
    eventKeys: rawEventKeys(raw),
  };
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

/**
 * The runtime's supply of A09's facts (issue #1025, cut 4c-3): the loaded
 * animations in the loaded order — the file's — each with its duration and
 * every loaded timeline's `getDuration()`, as A09 always read them. The model
 * side's supply is `./assertions/model/animation_durations.ts`.
 */
export function spineAnimationDurations(data: ReturnType<SkeletonJson['readSkeletonData']>): AnimationDurationFacts {
  return { animations: data.animations.map((anim) => ({ name: anim.name, duration: anim.duration, timelineDurations: anim.timelines.map((t) => t.getDuration()) })) };
}

/**
 * The runtime's supply of `StageFacts` (issue #1025, cut 4c-1): the stage A14
 * and A19 measure against.
 *
 * 🔸 **A rigc build's stage is its model document's, not its header's**
 * (issue #907). Since then the header of a rigc build carries the setup-pose
 * bounding box — what the format says it is — and the stage, the working
 * area the art was painted in, is stated by the `rigc-compiled/3` document
 * written beside the pair (`stage`, issue #1026). So where the caller hands a
 * `/3` document (`modelText`), its `stage` is read: the two extents, or both
 * `undefined` where it states `null`. Everywhere else — an editor export, a
 * bare directory with no document, a `/2` or `/1` document, written when the
 * header still was the stage — it is the loaded skeleton's `width` and
 * `height`, as spine-core holds them (`undefined` where the header states
 * none), or both absent with no skeleton. An export carries no other box, so
 * on an export the rules measure against its bounding box, as they always
 * did.
 */
export function spineStage(data: ReturnType<SkeletonJson['readSkeletonData']> | null, modelText?: string): StageFacts {
  return documentStage(modelText) ?? { width: data?.width, height: data?.height };
}

/**
 * The runtime's supply of `StageBoxFacts` (issue #1168): the box a
 * `rigc-compiled/3` document's `stage.box` asks for — nothing asks without
 * one, and an export has none — and what the loaded skeleton holds there: the
 * `default` skin's attachment of that name on that slot, its vertices as
 * loaded, and its world vertices on a fresh skeleton at the setup pose —
 * `setupPose()`, `updateWorldTransform(Physics.none)`, no skin set — which
 * is the pose `getBounds` reads for the header and the one a consumer that
 * loads the files and asks for the box sees.
 */
export function spineStageBox(data: ReturnType<SkeletonJson['readSkeletonData']>, modelText?: string): StageBoxFacts {
  const asked = documentStageBox(modelText);
  if (typeof asked === 'string') return { asked: null, why: asked, slot: false, held: null };
  const slotData = data.findSlot(asked.slot);
  if (slotData === null) return { asked, why: '', slot: false, held: null };
  const attachment = data.defaultSkin?.getAttachment(slotData.index, asked.attachment) ?? null;
  if (attachment === null) return { asked, why: '', slot: true, held: null };
  if (!(attachment instanceof BoundingBoxAttachment)) {
    const type =
      attachment instanceof RegionAttachment ? 'region' : attachment instanceof MeshAttachment ? 'mesh' : attachment instanceof ClippingAttachment ? 'clipping' : attachment instanceof PathAttachment ? 'path' : 'point';
    return { asked, why: '', slot: true, held: { type, weighted: false, stored: [], world: '' } };
  }
  const weighted = attachment.bones !== null && attachment.bones !== undefined;
  const stored = weighted ? [] : [...attachment.vertices];
  const skeleton = new Skeleton(data);
  skeleton.setupPose();
  skeleton.updateWorldTransform(Physics.none);
  const slot = skeleton.slots[slotData.index];
  let world: number[] | string;
  if (!slot.bone.active) world = `its bone "${slot.bone.data.name}" is inactive with no skin set, so nothing poses it`;
  else {
    const out = new Array<number>(attachment.worldVerticesLength).fill(0);
    attachment.computeWorldVertices(skeleton, slot, 0, attachment.worldVerticesLength, out, 0, 2);
    world = out;
  }
  return { asked, why: '', slot: true, held: { type: 'boundingbox', weighted, stored, world } };
}

/**
 * The runtime's supply of `SetupWorldFacts` (issue #1351): each bone's world
 * frame on a fresh skeleton at the setup pose — `setupPose()`,
 * `updateWorldTransform(Physics.none)`, no skin set, the pose `spineStageBox`
 * reads for A50 — posed once, on the first question.
 */
export function spineSetupWorld(data: ReturnType<SkeletonJson['readSkeletonData']>): SetupWorldFacts {
  let skeleton: Skeleton | null = null;
  return {
    frameOf: (name) => {
      if (data.findBone(name) === null) return null;
      if (skeleton === null) {
        skeleton = new Skeleton(data);
        skeleton.setupPose();
        skeleton.updateWorldTransform(Physics.none);
      }
      const bone = skeleton.findBone(name);
      if (bone === null) return null;
      if (!bone.active) return inactiveAtSetup(name);
      const { a, c, worldX, worldY } = bone.appliedPose;
      return { worldX, worldY, a, c };
    },
  };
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

/**
 * The runtime's supply of `PolygonFacts` (issue #1025, cut 4c-2): every
 * bounding box, clipping attachment and path of every loaded skin, as A33
 * walked them, and every clipping attachment the FILE gives an `end`, read off
 * the skeleton JSON as A33 always read it — a `null` end slot and an `end`
 * never written are the same loaded object. Each polygon carries the findings
 * of the clauses that stayed here because their subject is the encoding: a
 * weighted run's decode (a vertex claiming no bone, an index past the bone
 * array, a run decoding to another vertex count, a weight array of the wrong
 * length) and an unweighted array of the wrong length. A document states the
 * weighted form outright and names bones, so none of those has a subject
 * there.
 */
export function spinePolygonFacts(data: ReturnType<SkeletonJson['readSkeletonData']>, raw: Json | null): PolygonFacts {
  const polygons: PolygonEntry[] = [];
  for (const skin of data.skins) {
    for (const entry of skin.getAttachments()) {
      const att = entry.attachment;
      let what: string;
      if (att instanceof BoundingBoxAttachment) what = `bounding box "${att.name}"`;
      else if (att instanceof ClippingAttachment) what = `clipping attachment "${att.name}"`;
      // A path is the same shape with one more rule on top: its vertices
      // are knots AND handles, walked in groups of three.
      else if (att instanceof PathAttachment) what = `path "${att.name}"`;
      else continue;
      polygons.push({
        what,
        worldVerticesLength: att.worldVerticesLength,
        path: att instanceof PathAttachment ? { closed: att.closed, lengths: Array.from(att.lengths) } : null,
        encoding: polygonRunFindings(what, att, data.bones.length),
      });
    }
  }
  const clipEnds: ClipEnd[] = [];
  if (raw && Array.isArray(raw.skins)) {
    for (const skin of raw.skins as unknown[]) {
      if (!isObj(skin) || !isObj(skin.attachments)) continue;
      for (const [slotName, perSlot] of Object.entries(skin.attachments as Json)) {
        if (!isObj(perSlot)) continue;
        for (const [placeholder, att] of Object.entries(perSlot)) {
          if (!isObj(att) || att.type !== 'clipping' || att.end === undefined) continue;
          clipEnds.push({ placeholder, slot: slotName, end: att.end });
        }
      }
    }
  }
  return { polygons, clipEnds, slots: data.slots.map((s) => s.name) };
}

/** A transform timeline's six channels, in frame order, and the `to` kind each one is the mix of. */
const TRANSFORM_MIXES = [
  ['mixRotate', ToRotate],
  ['mixX', ToX],
  ['mixY', ToY],
  ['mixScaleX', ToScaleX],
  ['mixScaleY', ToScaleY],
  ['mixShearY', ToShearY],
] as const;

/**
 * The motion spec's word for what a constraint timeline keys, off the
 * runtime's own `Property` name: `physicsConstraintWind` -> `wind`,
 * `pathConstraintMix` -> `mix`, `sliderTime` -> `time`, `ikConstraint` ->
 * `ik` — the name with the constraint kind taken off the front. Derived
 * rather than tabulated: a table here would be one more hand-kept list of the
 * runtime's enum.
 */
function keyedWord(property: string, kind: string): string {
  const rest = property.replace(/^(ik|transform|path|physics|slider)(Constraint)?/, '');
  return rest === '' ? kind : rest.charAt(0).toLowerCase() + rest.slice(1);
}

/**
 * The runtime's supply of `ConstraintFacts` (issue #1025, cut 4c-2): the
 * loaded constraints in update order, each as the bodies read it, and every
 * constraint timeline of every loaded animation in the order the runtime
 * built it — its kind and word off the runtime's own `Property` name, the
 * constraint it names, whom it writes (`unnamedPhysicsReach` for a physics
 * timeline naming none), its frames, every value a channel poses
 * (`curveChannelValues`, the Bézier samples the parser stored included), and,
 * on a physics timeline `PHYSICS_POSE_RULES` bounds, the pose field the
 * runtime's own `set` writes a keyed value into.
 */
export function spineConstraintFacts(data: ReturnType<SkeletonJson['readSkeletonData']>): ConstraintFacts {
  const constraints: ConstraintEntry[] = data.constraints.map((c): ConstraintEntry => {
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
      return {
        kind: 'transform',
        name: c.name,
        runtimeClass,
        transform: {
          bones: c.bones.map((b) => b.name),
          mixes: TRANSFORM_MIXES.map(([field, kind]) => (c.properties.some((from) => from.to.some((to) => to instanceof kind)) ? { field, setup: pose[field] } : null)),
        },
      };
    }
    throw new Error(`a constraint of class ${runtimeClass} is none of the five kinds`);
  });
  const physicsData = data.constraints.filter((one) => one instanceof PhysicsConstraintData);
  const timelines: ConstraintTimelineFact[] = [];
  for (const animation of data.animations) {
    for (const timeline of animation.timelines) {
      if (!isConstraintTimeline(timeline)) continue;
      const property = String(Property[Number(timeline.propertyIds[0].split('|')[0])] ?? timeline.propertyIds[0]);
      const kind = (/^(ik|transform|path|physics|slider)/.exec(property)?.[1] ?? '') as ConstraintFacts['constraints'][number]['kind'];
      const word = keyedWord(property, kind);
      const reset = timeline instanceof PhysicsConstraintResetTimeline;
      const frames: Array<{ time: number; value: number }> = [];
      if (!reset) {
        const entries = timeline.getFrameEntries();
        for (let i = 0; i < timeline.frames.length; i += entries) frames.push({ time: timeline.frames[i], value: timeline.frames[i + 1] });
      }
      const rule = timeline instanceof PhysicsConstraintTimeline ? physicsRuleFor(word) : undefined;
      const probe = new PhysicsConstraintPose();
      timelines.push({
        animation: animation.name,
        kind,
        word,
        constraint: timeline.constraintIndex,
        reach: timeline.constraintIndex >= 0 ? [timeline.constraintIndex] : unnamedPhysicsReach(timeline, physicsData).map((one) => data.constraints.indexOf(one)),
        frames,
        channelValues: (channel) => (reset ? [] : curveChannelValues(timeline as CurveTimeline & ConstraintTimeline, channel)),
        ...(rule === undefined || !(timeline instanceof PhysicsConstraintTimeline)
          ? {}
          : {
              posed: (value: number): number => {
                timeline.set(probe, value);
                return probe[rule.field];
              },
            }),
      });
    }
  }
  const pathSlots: string[] = [];
  for (const skin of data.skins) {
    for (const entry of skin.getAttachments()) {
      if (!(entry.attachment instanceof PathAttachment)) continue;
      const name = data.slots[entry.slotIndex].name;
      if (!pathSlots.includes(name)) pathSlots.push(name);
    }
  }
  return { animations: data.animations.length, constraints, timelines, pathSlots };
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

/**
 * The runtime's supply of `SliderCompositionFacts` (issue #1025, cut 4c-5):
 * the loaded sliders in the `constraints` array's order, and each animation's
 * loaded timelines in the order the runtime built them, each with its class
 * name and its `propertyIds` — spelled as the facts spell an id (the property's
 * name off `Property`, the index after it as loaded, and a deform or sequence
 * timeline's attachment OBJECT replaced by the address a skin files it under,
 * first filing kept, as `spineSequenceFacts` maps it) — and the sentence's
 * words for each, `describe` as A40 always wrote it. `behaviour` is today's
 * probe, `timelineAddBehaviour`. The model side's supply is
 * `./assertions/model/slider_composition.ts`.
 */
export function spineSliderComposition(data: ReturnType<SkeletonJson['readSkeletonData']>): SliderCompositionFacts {
  const address = posed.attachmentAddress(data);
  /** What a property id points at, in the words the rig spec uses — A40's `describe`. */
  const describe = (timeline: Timeline, id: string): string => {
    const property = Property[Number(id.split('|')[0])] ?? id;
    if (isBoneTimeline(timeline)) return `bone "${data.bones[timeline.boneIndex]?.name ?? timeline.boneIndex}" ${property}`;
    if (timeline instanceof DeformTimeline) {
      return `slot "${data.slots[timeline.slotIndex]?.name ?? timeline.slotIndex}" deform of "${timeline.attachment.name}"`;
    }
    if (isSlotTimeline(timeline)) return `slot "${data.slots[timeline.slotIndex]?.name ?? timeline.slotIndex}" ${property}`;
    if (isConstraintTimeline(timeline) && timeline.constraintIndex >= 0) {
      return `constraint "${data.constraints[timeline.constraintIndex]?.name ?? timeline.constraintIndex}" ${property}`;
    }
    return `the skeleton's ${property}`;
  };
  /** An id as the facts spell it: the property's name in place of its number, an attachment's address in place of its serial. */
  const idOf = (timeline: Timeline, id: string): string => {
    const [head, ...rest] = id.split('|');
    const named = [Property[Number(head)] ?? head, ...rest];
    if (timeline instanceof DeformTimeline || timeline instanceof RuntimeSequenceTimeline) named[2] = address(timeline.attachment);
    return named.join('|');
  };
  const timelinesOf = (animation: Animation): SliderTimelineFact[] =>
    animation.timelines.map((timeline) => ({
      runtimeClass: timeline.constructor.name,
      properties: timeline.propertyIds.map((id) => ({ id: idOf(timeline, id), property: Property[Number(id.split('|')[0])] ?? id, names: describe(timeline, id) })),
    }));
  const sliders: SliderFact[] = [];
  data.constraints.forEach((c, index) => {
    if (!(c instanceof SliderData)) return;
    sliders.push({
      name: c.name,
      index,
      mix: c.setupPose.mix,
      additive: c.additive,
      skinRequired: c.skinRequired,
      skins: data.skins.filter((skin) => skin.constraints.includes(c)).map((skin) => skin.name),
      animation: c.animation === null ? null : { name: c.animation.name, timelines: timelinesOf(c.animation) },
    });
  });
  return {
    sliders,
    behaviour: (animationName, at) => {
      const timeline = data.findAnimation(animationName)?.timelines[at];
      if (timeline === undefined) throw new Error(`internal: animation "${animationName}" has no timeline ${at}`);
      return timelineAddBehaviour(data, timeline);
    },
  };
}

/**
 * The facts cut 4c-2's bodies read, as `validate()` supplies them from a pair
 * spine-core loads — or `null` when the load throws (A00's failure). For the
 * selftest and `tools/verdict_gate.ts`, which compare them with the model
 * side's fact by fact, where a verdict line would hide a difference.
 */
export function runtimeRigFacts(skeletonText: string, atlasText: string): { meshes: MeshFacts; polygons: PolygonFacts; links: LinkFacts; constraints: ConstraintFacts } | null {
  let data: ReturnType<SkeletonJson['readSkeletonData']>;
  let raw: Json;
  try {
    raw = JSON.parse(skeletonText) as Json;
    data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlasText))).readSkeletonData(JSON.parse(skeletonText));
  } catch {
    return null;
  }
  return { meshes: spineMeshFacts(data, raw), polygons: spinePolygonFacts(data, raw), links: spineLinkFacts(data, raw), constraints: spineConstraintFacts(data) };
}

/**
 * Cut 4c-3's facts (issue #1025) as `validate()` supplies them from a pair
 * spine-core loads — A39's survey, A09's durations, A43's tint and A46's series
 * — or `null` when the load throws. For the selftest's `VF12` and
 * `tools/verdict_gate.ts`, which hand them to the bodies and ask the model
 * side's suppliers the same questions, value by value.
 */
export function runtimePosedFacts(skeletonText: string, atlasText: string): { deformSurvey: DeformSurveyFacts; animationDurations: AnimationDurationFacts; twoColour: TwoColourFacts; sequences: SequenceFacts; steppedPoses: SteppedPoseFacts; boneTimelines: BoneTimelineFacts } | null {
  let data: ReturnType<SkeletonJson['readSkeletonData']>;
  let raw: Json;
  try {
    raw = JSON.parse(skeletonText) as Json;
    data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlasText))).readSkeletonData(JSON.parse(skeletonText));
  } catch {
    return null;
  }
  return { deformSurvey: spineDeformSurvey(data), animationDurations: spineAnimationDurations(data), twoColour: spineTwoColourFacts(raw, data), sequences: spineSequenceFacts(raw, data), steppedPoses: spineSteppedPoses(raw, data), boneTimelines: rawBoneTimelines(raw) };
}

/**
 * Cut 4c-5's facts (issue #1025) as `validate()` supplies them from a pair
 * spine-core loads — A40's sliders and A34's constraint groups, with the
 * constraint facts A40 reads beside them — or `null` when the load throws.
 * For the selftest's `VF14` and `tools/verdict_gate.ts`, which hand them to
 * the bodies and ask the model side's suppliers the same questions.
 */
export function runtimeCut4c5Facts(skeletonText: string, atlasText: string): { sliderComposition: SliderCompositionFacts; constraintTargets: ConstraintTargetFacts; constraints: ConstraintFacts } | null {
  let data: ReturnType<SkeletonJson['readSkeletonData']>;
  let raw: Json;
  try {
    raw = JSON.parse(skeletonText) as Json;
    data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlasText))).readSkeletonData(JSON.parse(skeletonText));
  } catch {
    return null;
  }
  return { sliderComposition: spineSliderComposition(data), constraintTargets: rawConstraintTargets(raw), constraints: spineConstraintFacts(data) };
}

export type { ValidateInput, ValidateReport };

const suppliers = {
  parse(input: ValidateInput) {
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

/**
 * Which timeline this is, in words that both sides of a comparison can reach.
 *
 * The class name and the OWNER'S NAME — never the property ids, which carry
 * array indices and, for a deform timeline, a counter. A rig that reorders its
 * bones is a structural finding `diff` already makes; it must not also arrive
 * here as a timeline nobody can pair.
 */
function timelineKey(timeline: Timeline, data: ReturnType<SkeletonJson['readSkeletonData']>): string {
  const kind = timeline.constructor?.name ?? 'Timeline';
  const asBone = timeline as Timeline & Partial<{ boneIndex: number }>;
  if (isBoneTimeline(asBone)) return `${kind}/bone:${data.bones[asBone.boneIndex]?.name ?? `#${asBone.boneIndex}`}`;
  const asSlot = timeline as Timeline & Partial<{ slotIndex: number }>;
  if (isSlotTimeline(asSlot)) {
    const slot = data.slots[asSlot.slotIndex]?.name ?? `#${asSlot.slotIndex}`;
    const attachment = (timeline as Timeline & Partial<{ attachment: { name: string } }>).attachment;
    return `${kind}/slot:${slot}${attachment === undefined ? '' : `:${attachment.name}`}`;
  }
  const asConstraint = timeline as Timeline & Partial<{ constraintIndex: number }>;
  if (isConstraintTimeline(asConstraint)) {
    return `${kind}/constraint:${data.constraints[asConstraint.constraintIndex]?.name ?? `#${asConstraint.constraintIndex}`}`;
  }
  return `${kind}/skeleton`;
}

export function skeletonValues(skeletonText: string, atlasText: string): SkeletonValue[] {
  const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlasText))).readSkeletonData(
    JSON.parse(skeletonText),
  );
  return loadedValues(data, timelineKey);
}
