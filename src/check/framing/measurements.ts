import { boxHeight, boxWidth, offsetIsWorthApplying, type ContentBox, type FramingFit, type OffsetGain } from '../../framing.ts';
import { CheckError } from '../error.ts';
import type { Extent, Framing, FramingRefinement, FramingSource } from '../types.ts';
import { checkContentBox } from './boxes.ts';

function worldExtent(label: string, box: ContentBox, scale: number): Extent {
  checkContentBox(`framing ${label} box`, box);
  const width = boxWidth(box) / scale;
  const height = boxHeight(box) / scale;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new CheckError(`framing ${label} extent is ${width}x${height}, expected finite positive world spans`);
  }
  return { width, height };
}

/**
 * The two content boxes in world units, each divided by its own render scale.
 *
 * `null` without a sidecar: the reference's scale is the only thing that makes
 * its pixels into units, and a frame set that predates `frames.json` does not
 * record one. Inventing a default there would print a number that looks measured.
 */
export function extentsOf(
  fit: FramingFit,
  candidateScale: number,
  referenceViewport: Framing | null,
): { candidate: Extent; reference: Extent; ratio: number } | null {
  if (!referenceViewport) return null;
  if (!Number.isFinite(candidateScale)) {
    throw new CheckError(`framing candidate scale is ${candidateScale}, expected a finite scale`);
  }
  if (!Number.isFinite(referenceViewport.scale)) {
    throw new CheckError(`framing reference scale is ${referenceViewport.scale}, expected a finite scale`);
  }
  if (candidateScale <= 0 || referenceViewport.scale <= 0) return null;
  const candidate = worldExtent('candidate', fit.candidate, candidateScale);
  const reference = worldExtent('reference', fit.reference, referenceViewport.scale);
  // Area rather than either side: one ratio for a shot whose two axes can differ.
  let ratio = Math.sqrt((candidate.width * candidate.height) / (reference.width * reference.height));
  // An area can overflow or underflow even when both lengths and the ratio fit.
  // Keep the ordinary arithmetic byte-identical and factor only in that case.
  if (!Number.isFinite(ratio) || ratio === 0) {
    ratio = (Math.sqrt(candidate.width) * Math.sqrt(candidate.height)) /
      (Math.sqrt(reference.width) * Math.sqrt(reference.height));
    if (!Number.isFinite(ratio) || ratio === 0) {
      throw new CheckError(`framing extent ratio is ${ratio}, expected a finite positive ratio`);
    }
  }
  return { candidate, reference, ratio };
}

/** Only a measured whole-pixel translation inside the scan can move a fitted box. */
function checkGain(gain: OffsetGain): void {
  for (const key of ['identity', 'best'] as const) {
    if (!Number.isFinite(gain[key]) || gain[key] < 0) {
      throw new CheckError(`framing gain.${key} is ${gain[key]}, expected a finite non-negative MAE`);
    }
  }
  if (gain.best > gain.identity) {
    throw new CheckError(`framing gain.best is ${gain.best}, expected at most the identity MAE ${gain.identity}`);
  }
  if (!Number.isSafeInteger(gain.frames) || gain.frames <= 0) {
    throw new CheckError(`framing gain.frames is ${gain.frames}, expected a positive safe integer`);
  }
  if (!Number.isSafeInteger(gain.radius) || gain.radius < 0) {
    throw new CheckError(`framing gain.radius is ${gain.radius}, expected a non-negative safe integer`);
  }
  for (const key of ['dx', 'dy'] as const) {
    if (!Number.isSafeInteger(gain[key]) || Math.abs(gain[key]) > gain.radius) {
      throw new CheckError(`framing gain.${key} is ${gain[key]}, expected a whole pixel offset within radius ${gain.radius}`);
    }
  }
}

/**
 * What to do with the offset a scan found, given how the box was chosen.
 *
 * The whole judgement of `FramingRefinement` in one function, so that "a fitted
 * box is corrected and an exact one is only reported" is a single readable rule
 * rather than a condition spread over three call sites.
 */
export function refinementOf(gain: OffsetGain | null, source: FramingSource): FramingRefinement | null {
  if (gain === null) return null;
  checkGain(gain);
  if (source !== 'derived' && source !== 'declared' && source !== 'pinned') {
    throw new CheckError(`framing source is ${source}, expected derived, declared or pinned`);
  }
  const shape = {
    dx: gain.dx,
    dy: gain.dy,
    before: gain.identity,
    after: gain.best,
    radius: gain.radius,
    frames: gain.frames,
  };
  if (gain.dx === 0 && gain.dy === 0) return { ...shape, applied: false, declined: 'identity' };
  if (!offsetIsWorthApplying(gain)) return { ...shape, applied: false, declined: 'below-threshold' };
  if (source === 'pinned') return { ...shape, applied: false, declined: 'pinned' };
  if (source === 'declared') return { ...shape, applied: false, declined: 'box-is-exact' };
  return { ...shape, applied: true, declined: null };
}
