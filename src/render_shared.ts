/**
 * The shared renderer surface, independent of which poser supplies a frame.
 *
 * The samplers work through Poser. Candidate loading asks the registered
 * seam for the runtime only when the chosen input or poser needs it.
 */
export { atlasPagePath, atlasScales } from './render_shared/atlas-pages.ts';
export { skeletonFacts, type SkeletonFacts } from './render_shared/candidate-facts.ts';
export { CandidateAtlasError, CandidatePairError } from './render_shared/candidate-refusals.ts';
export { FRAMING_FPS, type FramingSets, ONE_SET_AT_A_TIME, slotsOnUnposedBones, UnframeablePoseError, unframeableSentence } from './render_shared/framing.ts';
export {
  GEOMETRY_COORDINATES, GEOMETRY_FILE, GEOMETRY_SPEC, type GeometryBone, GeometryError, type GeometryFile,
  type GeometryFrame, geometryText, sidecarViewport,
} from './render_shared/geometry.ts';
export { type MakeCorePoser, POSER_NAMES, type PoserChoice, PoserChoiceError, type PoserName, refuseUnchosen, throughPoser } from './render_shared/poser-choice.ts';
export type { AttachmentRest, DrawOptions, Posed, Poser, PoseSource, SkinRoster } from './render_shared/poser.ts';
export {
  SUBSTITUTE_PAGE, substituteTexture, type SubstituteRegion, type SubstitutionReader,
  type TextureSubstitution, textureSubstitutionFromText,
} from './render_shared/substitution.ts';

export * from './render_shared/naming.ts';
export * from './render_shared/manifest.ts';
export * from './render_shared/pose.ts';
export { prerollStart, prerollTimes, prerollWarmPoints } from './render_shared/preroll.ts';
export * from './render_shared/viewport.ts';
export * from './render_shared/draw.ts';
export * from './render_shared/bounds.ts';

export { bilinear, bilinearChannels, blitPiece, type EmitPixel, rasteriseMesh, rasterisePiece, rasteriseQuad } from './render_shared/raster.ts';

export { type Candidate, loadCandidate } from './render_shared/candidate.ts';
export { choosePosers } from './render_shared/candidate-choice.ts';
export { pairRefusal } from './render_shared/candidate-refusals.ts';
export { framingViewport } from './render_shared/framing-viewport.ts';
export { geometryFileOf, nonFinitePoseOf } from './render_shared/geometry-export.ts';
export { sampleAll, sampleAnimation, sampleLoopWrap, sampleSetupPose } from './render_shared/sampling.ts';
export { regionKey } from './render_shared/substitution.ts';

// The runtime and core posers throw the same slot-subset error.
export { SlotSubsetError } from './render_core.ts';
