import type { RigInfo } from '../../types.ts';
import type { AssertionProfile } from '../../assertions/kinds.ts';
import type { Failure } from '../../assertions/harness.ts';
import type { Json } from '../../assertions/values.ts';
import type { SkinEntryFacts } from '../../assertions/facts/skin_entries.ts';
import type { SlotColourFacts } from '../../assertions/facts/slot_colour.ts';
import type { RegionJoinFacts } from '../../assertions/facts/region_joins.ts';
import type { StageFacts } from '../../assertions/facts/stage.ts';
import type { AtlasRegionFacts } from '../../assertions/facts/atlas_regions.ts';
import type { SetupWorldFacts } from '../../assertions/facts/setup_world.ts';
import type { StageBoxFacts } from '../../assertions/facts/stage_box.ts';
import type { MeshFacts } from '../../assertions/facts/mesh_attachments.ts';
import type { PolygonFacts } from '../../assertions/facts/vertex_polygons.ts';
import type { LinkFacts } from '../../assertions/facts/linked_meshes.ts';
import type { ConstraintFacts } from '../../assertions/facts/constraints.ts';
import type { DeformSurveyFacts } from '../../assertions/facts/deform_survey.ts';
import type { AnimationDurationFacts } from '../../assertions/facts/animation_durations.ts';
import type { TwoColourFacts } from '../../assertions/facts/two_colour.ts';
import type { SequenceFacts } from '../../assertions/facts/sequences.ts';
import type { SliderCompositionFacts } from '../../assertions/facts/slider_composition.ts';
import type { ConstraintTargetFacts } from '../../assertions/facts/constraint_targets.ts';
import type { SteppedPoseFacts } from '../../assertions/facts/stepped_poses.ts';
import type { LoadedData } from '../loaded-types.ts';

export interface ValidateInput {
  skeletonText: string;
  atlasText: string;
  /** Directory the atlas lives in; page names resolve against it. */
  atlasDir: string;
  /** Declared durations from the motion spec. */
  declaredDurations?: Record<string, number>;
  /**
   * The compiled model's document (`modelDocument`, `rigc-compiled/1`) — the
   * third file `build` writes. Required whenever `reEmit` is given, since `A18`
   * compares it with the second compile's (issue #922).
   */
  modelText?: string;
  /** Re-emitted artifacts, for the determinism check: a second, independent compile's three texts. */
  reEmit?: { skeletonText: string; atlasText: string; modelText: string };
  /**
   * Structural expectations the artifact cannot state about itself: which mesh is
   * a ribbon, which bone carries the axis, which parentage is forbidden, what the
   * canonical draw order is. Absent when `validate <dir>` is pointed at a bare
   * directory, and the assertions that need it then SKIP rather than guess — the
   * stats line says `rig=absent` so a green run cannot be mistaken for a full one.
   */
  rig?: RigInfo;
  /**
   * Which body of rules to apply. Required, and deliberately so — there is no
   * default to fall into. See ValidateProfile.
   */
  profile: AssertionProfile;
}

export interface ValidateReport {
  failures: Failure[];
  /** Assertions that ran and passed, in order. */
  passed: string[];
  /**
   * Assertions that had no data to run against, with the reason.
   *
   * ⚠️ Not cosmetic. An assertion whose subject is a per-cut MEASUREMENT (a
   * contact depth, a containment ceiling) is vacuous on a cut that never measured
   * one, and reporting that as PASS is this project's favourite false green: a
   * gate that says it checked something it never looked at. So the report says
   * SKIP and why, and `passed` does not count it.
   */
  skipped: Array<{ assertion: string; reason: string }>;
  /** Which body of rules ran. */
  profile: AssertionProfile;
  /**
   * Assertions this profile does not apply, with their kind.
   *
   * Kept separate from `skipped` on purpose: a SKIP means "there was nothing to
   * look at", a profile skip means "this rule was deliberately out of scope".
   * Reading a `--profile spine` green as though the renderer policy had passed
   * is exactly the misreading the two lists exist to prevent.
   */
  profileSkipped: Array<{ assertion: string; kind: 'renderer' | 'archetype' }>;
  stats: Record<string, number | string>;
}

export interface Suppliers {
  parse(input: ValidateInput): { atlas: NonNullable<AtlasRegionFacts['atlas']>; data: LoadedData };
  meshCount(data: LoadedData): number;
  spineSkinEntries(data: LoadedData): SkinEntryFacts;
  spineSlotColourFacts(raw: Json | null, data: LoadedData): SlotColourFacts;
  spineTwoColourFacts(raw: Json | null, data: LoadedData): TwoColourFacts;
  spineSequenceFacts(raw: Json | null, data: LoadedData): SequenceFacts;
  spineSteppedPoses(raw: Json | null, data: LoadedData): SteppedPoseFacts;
  spineDeformSurvey(data: LoadedData): DeformSurveyFacts;
  spineAnimationDurations(data: LoadedData): AnimationDurationFacts;
  spineStage(data: LoadedData | null, modelText?: string): StageFacts;
  spineStageBox(data: LoadedData, modelText?: string): StageBoxFacts;
  spineSetupWorld(data: LoadedData): SetupWorldFacts;
  spineRegionJoins(atlasText: string, raw: Json | null): RegionJoinFacts;
  spineMeshFacts(data: LoadedData, raw: Json | null): MeshFacts;
  spineLinkFacts(data: LoadedData, raw: Json | null): LinkFacts;
  spinePolygonFacts(data: LoadedData, raw: Json | null): PolygonFacts;
  spineConstraintFacts(data: LoadedData): ConstraintFacts;
  rawConstraintTargets(raw: Json): ConstraintTargetFacts;
  spineSliderComposition(data: LoadedData): SliderCompositionFacts;
}
