import { modelSkinEntries } from './skin_entries.ts';
import { modelAtlasPages } from './atlas_pages.ts';
import { modelSlotColour } from './slot_colour.ts';
import { modelDeclaredDurations, modelRigInfo, refuseDeclaredBeside } from './declared.ts';
import { modelSetupWorld } from './setup_world.ts';
import { modelStageBox } from './stage_box.ts';
import { modelAnimatedBones } from './animated_bones.ts';
import { modelSkinMembers } from './skin_members.ts';
import { modelRegionJoins } from './region_joins.ts';
import { modelAtlasRegions } from './atlas_regions.ts';
import { modelStage } from './stage.ts';
import { modelMeshFacts } from './mesh_attachments.ts';
import { modelPolygonFacts } from './vertex_polygons.ts';
import { modelLinkFacts } from './linked_meshes.ts';
import { modelConstraintFacts } from './constraints.ts';
import { modelSkeletonRoster } from './skeleton_roster.ts';
import { modelBoneTimelines } from './bone_timelines.ts';
import { modelEventKeys } from './event_keys.ts';
import { surveyModelDeformCombinations } from '../../deformsurvey.ts';
import { modelDeformSurvey } from './deform_survey.ts';
import { modelAnimationDurations } from './animation_durations.ts';
import { modelTwoColour } from './two_colour.ts';
import { modelSequences } from './sequences.ts';
import { modelSliderComposition } from './slider_composition.ts';
import { modelConstraintTargets } from './constraint_targets.ts';
import { modelSteppedPoses } from './stepped_poses.ts';
import type { ModelSupply } from './contracts.ts';

/** The suppliers the model side runs on. */
export const MODEL_SUPPLY: ModelSupply = {
  skinEntries: modelSkinEntries,
  atlasPages: modelAtlasPages,
  slotColour: modelSlotColour,
  animatedBones: modelAnimatedBones,
  skinMembers: modelSkinMembers,
  regionJoins: modelRegionJoins,
  atlasRegions: (read, input) => modelAtlasRegions(read, input.given),
  stage: (read, input) => modelStage(read, input.given),
  meshes: modelMeshFacts,
  polygons: modelPolygonFacts,
  links: modelLinkFacts,
  constraints: modelConstraintFacts,
  skeletonRoster: modelSkeletonRoster,
  boneTimelines: modelBoneTimelines,
  eventKeys: modelEventKeys,
  deformSurvey: modelDeformSurvey,
  deformCombinations: (read) => (combinations, exempt) => surveyModelDeformCombinations(read.doc, combinations, exempt),
  animationDurations: modelAnimationDurations,
  twoColour: modelTwoColour,
  sequences: modelSequences,
  sliderComposition: modelSliderComposition,
  constraintTargets: modelConstraintTargets,
  steppedPoses: modelSteppedPoses,
  stageBox: modelStageBox,
  setupWorld: modelSetupWorld,
  rigInfo: (read, input) => {
    refuseDeclaredBeside(read, input, 'rig');
    return modelRigInfo(read);
  },
  declaredDurations: (read, input) => {
    refuseDeclaredBeside(read, input, 'declaredDurations');
    return modelDeclaredDurations(read);
  },
};
