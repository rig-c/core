import type { AssertionProfile } from '../kinds.ts';
import type { Verdicts, VerdictLists } from '../harness.ts';
import type { SupplyDeformCombinations } from '../bodies/a53.ts';
import type { ReadDocument } from './parse.ts';
import type { SkinEntryFacts } from '../facts/skin_entries.ts';
import type { AtlasPageFacts } from '../facts/atlas_pages.ts';
import type { SlotColourFacts } from '../facts/slot_colour.ts';
import type { RigInfo } from '../../types.ts';
import type { ModelGiven } from './given.ts';
import type { SetupWorldFacts } from '../facts/setup_world.ts';
import type { StageBoxFacts } from '../facts/stage_box.ts';
import type { AnimatedBoneFacts } from '../facts/animated_bones.ts';
import type { SkinMemberFacts } from '../facts/skin_members.ts';
import type { RegionJoinFacts } from '../facts/region_joins.ts';
import type { AtlasRegionFacts } from '../facts/atlas_regions.ts';
import type { StageFacts } from '../facts/stage.ts';
import type { MeshFacts } from '../facts/mesh_attachments.ts';
import type { PolygonFacts } from '../facts/vertex_polygons.ts';
import type { LinkFacts } from '../facts/linked_meshes.ts';
import type { ConstraintFacts } from '../facts/constraints.ts';
import type { SkeletonRosterFacts } from '../facts/skeleton_roster.ts';
import type { BoneTimelineFacts } from '../facts/bone_timelines.ts';
import type { EventKeyFacts } from '../facts/event_keys.ts';
import type { DeformSurveyFacts } from '../facts/deform_survey.ts';
import type { AnimationDurationFacts } from '../facts/animation_durations.ts';
import type { TwoColourFacts } from '../facts/two_colour.ts';
import type { SequenceFacts } from '../facts/sequences.ts';
import type { SliderCompositionFacts } from '../facts/slider_composition.ts';
import type { ConstraintTargetFacts } from '../facts/constraint_targets.ts';
import type { SteppedPoseFacts } from '../facts/stepped_poses.ts';

/** What the model side is given. */
export interface ModelValidateInput {
  /** The document `build` writes beside the Spine pair (`skeleton.model.json`). */
  modelText: string;
  /** The directory the document's page names resolve against — the build's `--out`. */
  atlasDir: string;
  profile: AssertionProfile;
  /**
   * Refused (issue #1054): every document states the rig info in its `rig`
   * section, and the model side reads it there (`./declared.ts`). A caller
   * that gives it anyway is a second source for one fact, and each rule that
   * reads the declarations refuses the call by name rather than reading
   * either. Kept on the type so a caller still handing it over is named, not
   * silently ignored.
   */
  rig?: RigInfo;
  /**
   * The stage and the pages' `pma`, for a `rigc-compiled/2` or `/1` document,
   * which does not hold them (`./given.ts`). A06, A14 and A19 read them; a
   * caller that gives none there has those three refuse by name rather than
   * read a value nobody stated. A `/3` document states both (issue #1026), and
   * `given` beside it is refused by name.
   */
  given?: ModelGiven;
  /** Refused, as `rig` is (issue #1054): every document states each animation's declared duration, and A09 reads them there. */
  declaredDurations?: Record<string, number>;
}

/** The model side's report: `validate()`'s shape, over the moved assertions and the two parse rules. */
export interface ModelReport extends VerdictLists {
  profile: AssertionProfile;
}

/**
 * The fact families, composed: one supplier per family under `./`, each a
 * function of the read document. A body names the family it reads, so a later
 * cut that moves an assertion over an existing family adds a body file and a
 * row below, and one over a new family adds a facts file, a supplier file and
 * a field here.
 */
export interface ModelSupply {
  skinEntries: (read: ReadDocument) => SkinEntryFacts;
  atlasPages: (read: ReadDocument) => AtlasPageFacts;
  slotColour: (read: ReadDocument) => SlotColourFacts;
  animatedBones: (read: ReadDocument) => AnimatedBoneFacts;
  skinMembers: (read: ReadDocument) => SkinMemberFacts;
  regionJoins: (read: ReadDocument) => RegionJoinFacts;
  atlasRegions: (read: ReadDocument, input: ModelValidateInput) => AtlasRegionFacts;
  stage: (read: ReadDocument, input: ModelValidateInput) => StageFacts;
  meshes: (read: ReadDocument) => MeshFacts;
  polygons: (read: ReadDocument) => PolygonFacts;
  links: (read: ReadDocument) => LinkFacts;
  constraints: (read: ReadDocument) => ConstraintFacts;
  skeletonRoster: (read: ReadDocument) => SkeletonRosterFacts;
  boneTimelines: (read: ReadDocument) => BoneTimelineFacts;
  eventKeys: (read: ReadDocument) => EventKeyFacts;
  deformSurvey: (read: ReadDocument) => DeformSurveyFacts;
  deformCombinations: (read: ReadDocument) => SupplyDeformCombinations;
  animationDurations: (read: ReadDocument) => AnimationDurationFacts;
  twoColour: (read: ReadDocument) => TwoColourFacts;
  sequences: (read: ReadDocument) => SequenceFacts;
  sliderComposition: (read: ReadDocument) => SliderCompositionFacts;
  constraintTargets: (read: ReadDocument) => ConstraintTargetFacts;
  steppedPoses: (read: ReadDocument) => SteppedPoseFacts;
  /** The stage box the document asks for and what its default skin holds there (issue #1168, `./stage_box.ts`). */
  stageBox: (read: ReadDocument) => StageBoxFacts;
  /** Each bone's world frame at the setup pose, A50's pose (issue #1351, `./setup_world.ts`). */
  setupWorld: (read: ReadDocument) => SetupWorldFacts;
  /** The rig info the document declares (issue #1054, `./declared.ts`); a caller's `rig` beside it is refused by name. */
  rigInfo: (read: ReadDocument, input: ModelValidateInput) => RigInfo;
  /** Each animation's declared duration as the document states it (issue #1054); a caller's `declaredDurations` beside it is refused by name. */
  declaredDurations: (read: ReadDocument, input: ModelValidateInput) => Record<string, number>;
}

/**
 * One moved assertion: its code, and how the model side runs its body once the
 * document is read. The list is the registry of what has moved — a later cut
 * puts its rows where `validate()` runs those rules, not at the end — and the
 * selftest reads it for the codes it compares.
 */
export interface MovedAssertion {
  code: string;
  /** The body, over the document. Not called when the model side read no document. */
  run: (verdicts: Verdicts, read: ReadDocument, input: ModelValidateInput, supply: ModelSupply) => void;
  /** What the body SKIPs with when there is no document — the model side's counterpart of the reason `validate()` gives when the round trip produced nothing. */
  unread: string;
  /**
   * The body runs behind the reader alone, not behind the region rule — the
   * model side's place for a rule `validate()` runs BEFORE its round trip
   * (A08, issue #589), so that a region miss is named by the rule's own
   * sentence on both sides while the parse beside it refuses the file.
   *
   * Since cut 4c-4 also every rule `validate()` runs over the skeleton JSON
   * whatever its round trip did (A12, A24, A25, A26, A29, A30, and A32, which
   * runs before it; since cut 4c-5 A34): on the runtime's side their verdict does not wait on the
   * load, so on this side it does not wait on the region rule, and where both
   * parses refuse a build the two sides' lines of these rules are still
   * compared.
   */
  beforeTheParse?: boolean;
}
