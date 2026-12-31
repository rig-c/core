// File reads and pose sampling stay at the boundary. The measurements take
// snapshots, so they need neither file paths nor a runtime.
import { readFileSync } from 'node:fs';
import { BONEDIST_SPEC, IDENTITY_CORRESPONDENCE } from '../correspondence.ts';
import { loadPosedSkeleton, PROTOCOL_FPS, sampleAnimation, sampleSetupPose, type Posable } from '../render.ts';
import { compareShot, worstOf } from './aggregate.ts';
import { pairAnimations, pairBones, parseCorrespondence, uniqueBoneNames, type Correspondence } from './correspondence.ts';
import { boneDistConventions } from './format.ts';
import { skeletonSize } from './metrics.ts';
import { BoneDistError, type BoneDistOptions, type BoneDistReport, type SkeletonSize } from './report.ts';

/**
 * Read a correspondence file, or build the identity one.
 *
 * The identity correspondence is a **named** alternative and not a default,
 * because "the names happen to match" is a fact about a transcription and not
 * about a rig authored from a brief. The report says which it used, so a figure
 * can never be read as though a mapping had been supplied when none was.
 */
export function readCorrespondence(source: string, candidateBones: string[]): Correspondence {
  uniqueBoneNames(candidateBones, 'candidate');
  if (source === IDENTITY_CORRESPONDENCE) {
    return { source, bones: new Map(candidateBones.map((n) => [n, n])), animations: null };
  }
  return parseCorrespondence(source, readFileSync(source, 'utf8'));
}

function setupSize(posable: Pick<Posable, 'data'>, side: 'candidate' | 'reference'): SkeletonSize {
  const setup = sampleSetupPose(posable.data, { bones: true }).at(0);
  const bones = setup?.bones ?? [];
  const rootData = posable.data.bones.find((b) => b.parent === null) ?? posable.data.bones.at(0);
  const rootName = rootData?.name ?? '(none)';
  return skeletonSize(bones, rootName, side);
}

export function boneDistance(options: BoneDistOptions): BoneDistReport {
  const fps = options.fps ?? PROTOCOL_FPS;
  if (!Number.isFinite(fps) || fps <= 0) throw new BoneDistError('fps must be a positive number');
  if (!Number.isFinite(1 / fps)) throw new BoneDistError(`fps ${fps} gives an infinite frame interval, expected a finite interval`);
  // Each side through spine-core, refused by name where its skeleton does not load against its atlas (issue #1042),
  // and without its page images: nothing here samples a pixel (`loadPosedSkeleton`).
  const posedFor = (side: 'candidate' | 'reference', skeleton: string, atlas: string): Pick<Posable, 'data'> => ({
    data: loadPosedSkeleton(skeleton, atlas, `bonedist's ${side}: every bone's world transform is read off spine-core's pose of it`),
  });
  const candidate = posedFor('candidate', options.candidateSkeleton, options.candidateAtlas);
  const reference = posedFor('reference', options.referenceSkeleton, options.referenceAtlas);

  const candidateBoneNames = candidate.data.bones.map((b) => b.name);
  const referenceBoneNames = uniqueBoneNames(reference.data.bones.map((b) => b.name), 'reference');
  const correspondence = readCorrespondence(options.bones, candidateBoneNames);
  const { pairs, candidateUnmatched, referenceUnpaired } = pairBones(correspondence, candidateBoneNames, referenceBoneNames);

  const candidateSize = setupSize(candidate, 'candidate');
  const referenceSize = setupSize(reference, 'reference');

  const candidateAnimations = candidate.data.animations.map((a) => a.name);
  const referenceAnimations = new Set(reference.data.animations.map((a) => a.name));
  const { shots, candidateAnimationsUnmatched, referenceAnimationsUnpaired } =
    pairAnimations(correspondence, candidateAnimations, referenceAnimations);

  const animations = shots.map((shot) => {
    const candidateFrames = sampleAnimation(candidate.data, shot.candidate, fps, { bones: true });
    const referenceFrames = sampleAnimation(reference.data, shot.reference, fps, { bones: true });
    return compareShot(shot, pairs, fps, candidateFrames, candidateSize, referenceFrames, referenceSize);
  });

  return {
    spec: BONEDIST_SPEC,
    fps,
    candidate: {
      skeleton: options.candidateSkeleton,
      atlas: options.candidateAtlas,
      size: candidateSize,
      bones: candidateBoneNames.length,
      animations: candidateAnimations,
    },
    reference: {
      skeleton: options.referenceSkeleton,
      atlas: options.referenceAtlas,
      size: referenceSize,
      bones: referenceBoneNames.size,
      animations: [...referenceAnimations],
    },
    correspondence: {
      source: correspondence.source,
      pairs: pairs.length,
      candidateUnmatched,
      referenceUnpaired,
      animations: correspondence.animations === null ? 'by-name' : 'declared',
      candidateAnimationsUnmatched,
      referenceAnimationsUnpaired,
    },
    animations,
    worst: worstOf(animations),
    conventions: boneDistConventions(fps),
  };
}
