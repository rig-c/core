import { hypot2 } from '../numeric.ts';
import type { BoneSnapshot } from '../render.ts';
import { BoneDistError, type BoneDelta, type SkeletonSize } from './report.ts';

const FIELDS = ['worldX', 'worldY', 'a', 'b', 'c', 'd', 'rotationX', 'rotationY', 'scaleX', 'scaleY'] as const;

// A NaN never wins a worst-reading comparison and JSON writes it as null.
// Inspect the posed transform, including scales derived from finite matrices.
export function checkTransforms(bones: BoneSnapshot[], where: string): void {
  for (const bone of bones) {
    for (const key of FIELDS) {
      if (!Number.isFinite(bone[key])) {
        throw new BoneDistError(`${where}: bone "${bone.name}" ${key} is ${bone[key]}, expected a finite world transform`);
      }
    }
  }
}

export function skeletonSize(bones: BoneSnapshot[], rootName: string, side: 'candidate' | 'reference'): SkeletonSize {
  checkTransforms(bones, `${side} setup`);
  const root = bones.find((b) => b.name === rootName);
  if (!root) return { root: rootName, size: 0, farthest: null, degenerate: true };
  let size = 0;
  let farthest: string | null = null;
  for (const bone of bones) {
    const distance = hypot2(bone.worldX - root.worldX, bone.worldY - root.worldY);
    if (!Number.isFinite(distance)) {
      throw new BoneDistError(`${side} setup: distance from root "${rootName}" to bone "${bone.name}" is ${distance}, expected a finite size`);
    }
    if (distance > size) {
      size = distance;
      farthest = bone.name;
    }
  }
  return { root: rootName, size, farthest, degenerate: size === 0 };
}

/** To (-180, 180]. */
function wrapDegrees(degrees: number): number {
  let d = degrees % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

export function deltaOf(
  candidate: BoneSnapshot,
  candidateRoot: BoneSnapshot,
  candidateSize: SkeletonSize,
  reference: BoneSnapshot,
  referenceRoot: BoneSnapshot,
  referenceSize: SkeletonSize,
): BoneDelta {
  // Raw units when either side has no length to divide by, which the report
  // says out loud rather than dividing and printing an Infinity.
  const cScale = candidateSize.degenerate || referenceSize.degenerate ? 1 : candidateSize.size;
  const rScale = candidateSize.degenerate || referenceSize.degenerate ? 1 : referenceSize.size;
  const cx = (candidate.worldX - candidateRoot.worldX) / cScale;
  const cy = (candidate.worldY - candidateRoot.worldY) / cScale;
  const rx = (reference.worldX - referenceRoot.worldX) / rScale;
  const ry = (reference.worldY - referenceRoot.worldY) / rScale;
  return {
    position: hypot2(cx - rx, cy - ry),
    rotation: Math.abs(wrapDegrees(candidate.rotationX - reference.rotationX)),
    scale: Math.max(Math.abs(candidate.scaleX - reference.scaleX), Math.abs(candidate.scaleY - reference.scaleY)),
    linear: Math.max(
      Math.abs(candidate.a - reference.a),
      Math.abs(candidate.b - reference.b),
      Math.abs(candidate.c - reference.c),
      Math.abs(candidate.d - reference.d),
    ),
  };
}
