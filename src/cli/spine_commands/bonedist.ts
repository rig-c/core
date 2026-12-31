import { boneDistance, boneDistLines } from '../../bonedist.ts';
import { IDENTITY_CORRESPONDENCE } from '../../correspondence.ts';
import { readSkeletonText, resolveViewable, UsageError, writeJson } from '../shared.ts';

/**
 * bonedist — the ladder's stage 3, run on its own.
 *
 * ⚠️ It reads BOTH skeletons, so it is a finish-line instrument like `bench` and
 * unlike `check`. Every convention behind every figure is printed above the
 * tables, and there is no score — see [`src/bonedist.ts`](src/bonedist.ts).
 */
export function cmdBoneDist(flags: Record<string, string>): void {
  if (flags.candidate === undefined) throw new UsageError('bonedist needs --candidate <dir | skeleton.json>');
  if (flags.reference === undefined) throw new UsageError('bonedist needs --reference <skeleton.json>');
  if (flags.bones === undefined) {
    throw new UsageError(
      `bonedist needs --bones <correspondence.json | ${IDENTITY_CORRESPONDENCE}> — a candidate is entitled to its own bone ` +
        'names, so the mapping is an input and never a guess; pass `identity` to state that the two use the same names',
    );
  }
  // Each side's files there and its skeleton JSON, refused by name as `render` refuses them (issue #1042); a pair
  // that does not load is `boneDistance`'s refusal (`CandidatePairError`, exit 2 below).
  const sideOf = (target: string, atlas: string | undefined): { skeletonPath: string; atlasPath: string } => {
    const side = resolveViewable({ candidate: target, ...(atlas === undefined ? {} : { atlas }) });
    readSkeletonText(side.skeletonPath);
    return side;
  };
  const candidate = sideOf(flags.candidate, flags.atlas);
  const reference = sideOf(flags.reference, flags['reference-atlas']);
  const report = boneDistance({
    candidateSkeleton: candidate.skeletonPath,
    candidateAtlas: candidate.atlasPath,
    referenceSkeleton: reference.skeletonPath,
    referenceAtlas: reference.atlasPath,
    bones: flags.bones,
    ...(flags.fps === undefined ? {} : { fps: Number(flags.fps) }),
  });
  console.log('rigc bonedist — per-frame bone world-transform distance (the ladder\'s stage 3)');
  for (const line of boneDistLines(report, { allBones: flags['all-bones'] !== undefined })) console.log(line);
  if (flags.json !== undefined) writeJson(flags.json, report);
}
