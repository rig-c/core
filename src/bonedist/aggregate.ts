import type { Frame } from '../render.ts';
import type { Pair } from './correspondence.ts';
import { checkTransforms, deltaOf } from './metrics.ts';
import {
  BONE_QUANTITIES,
  BoneDistError,
  type BoneDistAnimation,
  type BoneDistBone,
  type BoneDistReport,
  type BoneQuantity,
  type Extremes,
  type SkeletonSize,
  type WorstReading,
} from './report.ts';

const NO_READING: WorstReading = { value: 0, bone: '(none)', frame: -1 };

function extremesOf(values: number[]): Extremes {
  if (values.length === 0) return { mean: 0, worst: 0, worstFrame: -1 };
  let worst = -1;
  let worstFrame = -1;
  let total = 0;
  for (let i = 0; i < values.length; i++) {
    total += values[i];
    if (values[i] > worst) {
      worst = values[i];
      worstFrame = i;
    }
  }
  return { mean: total / values.length, worst, worstFrame };
}

export function compareShot(
  shot: Pair,
  pairs: Pair[],
  fps: number,
  candidateFrames: Frame[],
  candidateSize: SkeletonSize,
  referenceFrames: Frame[],
  referenceSize: SkeletonSize,
): BoneDistAnimation {
  const compared = Math.min(candidateFrames.length, referenceFrames.length);
  for (let i = 0; i < compared; i++) {
    checkTransforms(candidateFrames[i].bones ?? [], `candidate "${shot.candidate}" frame ${i}`);
    checkTransforms(referenceFrames[i].bones ?? [], `reference "${shot.reference}" frame ${i}`);
  }
  const bones: BoneDistBone[] = [];
  for (const pair of pairs) {
    const series: Record<BoneQuantity, number[]> = { position: [], rotation: [], scale: [], linear: [] };
    for (let i = 0; i < compared; i++) {
      const cb = candidateFrames[i].bones ?? [];
      const rb = referenceFrames[i].bones ?? [];
      const cRoot = cb.find((b) => b.name === candidateSize.root);
      const rRoot = rb.find((b) => b.name === referenceSize.root);
      const c = cb.find((b) => b.name === pair.candidate);
      const r = rb.find((b) => b.name === pair.reference);
      if (!c || !r || !cRoot || !rRoot) continue;
      const delta = deltaOf(c, cRoot, candidateSize, r, rRoot, referenceSize);
      for (const q of BONE_QUANTITIES) {
        if (!Number.isFinite(delta[q])) {
          throw new BoneDistError(
            `"${shot.candidate}" frame ${i}, bone "${pair.candidate}" vs "${pair.reference}": ${q} distance is ${delta[q]}, expected a finite distance`,
          );
        }
        series[q].push(delta[q]);
      }
    }
    bones.push({
      candidate: pair.candidate,
      reference: pair.reference,
      frames: series.position.length,
      position: extremesOf(series.position),
      rotation: extremesOf(series.rotation),
      scale: extremesOf(series.scale),
      linear: extremesOf(series.linear),
    });
  }

  const means: Record<BoneQuantity, number> = { position: 0, rotation: 0, scale: 0, linear: 0 };
  const shotWorst: Record<BoneQuantity, WorstReading> = {
    position: { ...NO_READING },
    rotation: { ...NO_READING },
    scale: { ...NO_READING },
    linear: { ...NO_READING },
  };
  for (const q of BONE_QUANTITIES) {
    means[q] = bones.length === 0 ? 0 : bones.reduce((s, b) => s + b[q].mean, 0) / bones.length;
    for (const bone of bones) {
      if (bone.frames === 0 || bone[q].worst <= shotWorst[q].value) continue;
      shotWorst[q] = { value: bone[q].worst, bone: bone.candidate, frame: bone[q].worstFrame };
    }
  }

  return {
    candidate: shot.candidate,
    reference: shot.reference,
    fps,
    compared,
    candidateFrames: candidateFrames.length,
    referenceFrames: referenceFrames.length,
    candidateDuration: candidateFrames.at(-1)?.time ?? 0,
    referenceDuration: referenceFrames.at(-1)?.time ?? 0,
    bones,
    means,
    worst: shotWorst,
  };
}

export function worstOf(animations: BoneDistAnimation[]): BoneDistReport['worst'] {
  const worst: Record<BoneQuantity, WorstReading & { animation: string }> = {
    position: { ...NO_READING, animation: '(none)' },
    rotation: { ...NO_READING, animation: '(none)' },
    scale: { ...NO_READING, animation: '(none)' },
    linear: { ...NO_READING, animation: '(none)' },
  };
  for (const shot of animations) {
    for (const q of BONE_QUANTITIES) {
      if (shot.worst[q].value > worst[q].value) worst[q] = { ...shot.worst[q], animation: shot.candidate };
    }
  }
  return worst;
}
