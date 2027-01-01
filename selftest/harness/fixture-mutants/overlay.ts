import { basicFormatMutants } from './overlay/basic-format.ts';
import { atlasPageFileMutants } from './overlay/atlas-page-files.ts';
import { editorFeatureMutants } from './overlay/editor-features.ts';
import { meshAndIdleMutants } from './overlay/mesh-and-idle.ts';
import { setupAndTimelineFormatMutants } from './overlay/setup-and-timeline-format.ts';
import { physicsTimelineAndStabilityMutants } from './overlay/physics-timelines-and-stability.ts';
import { playbackAndAtlasMutants } from './overlay/playback-and-atlas.ts';
import { inverseKinematicsMutants } from './overlay/inverse-kinematics.ts';
import { regionSkinAndPathMutants } from './overlay/regions-skins-and-paths.ts';
import { finitePoseMutants } from './overlay/finite-poses.ts';
import type { Mutant } from '../../support/legacy-fixture-rows.ts';

// Keep the fixture runner's original mutant order.
const MUTANTS: Mutant[] = [
  ...basicFormatMutants,
  ...atlasPageFileMutants,
  ...editorFeatureMutants,
  ...meshAndIdleMutants,
  ...setupAndTimelineFormatMutants,
  ...physicsTimelineAndStabilityMutants,
  ...playbackAndAtlasMutants,
  ...inverseKinematicsMutants,
  ...regionSkinAndPathMutants,
  ...finitePoseMutants,
];

export { MUTANTS };
