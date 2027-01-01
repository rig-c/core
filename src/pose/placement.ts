import { basename } from 'node:path';
import { type Plate, readPlate } from '../../tools/plate.ts';
import { type Level } from './pixels.ts';
import { type PoseCoarseGrid } from './settings.ts';
import { type PosePart, type PoseTrace } from './types.ts';
import { partSamples, searchCoarse } from './placement/coarse-search.ts';
import { partReport, preparePart } from './placement/part.ts';
import { refinePlacements } from './placement/refine.ts';
import { reportPlacements } from './placement/verdict.ts';

export function placePart(
  path: string,
  frame: Plate,
  levels: Level[],
  plates: Plate[],
  scales: number[],
  rotations: number[],
  maxResidual: number,
  scaleBounds: { min: number; max: number },
  rotationBounds: { min: number; max: number; wraps: boolean },
  coarseGrid: PoseCoarseGrid,
  coarsePolicy: 'legacy-only' | 'short-support',
  trace?: PoseTrace,
): PosePart {
  const name = basename(path);
  let part: Plate;
  try {
    part = readPlate(path);
  } catch (err) {
    const base = partReport(name, path, 0, 0);
    base.refusal = { reason: 'empty-part', detail: `cannot decode ${name}: ${(err as Error).message}` };
    base.notes.push(`${name} could not be decoded, so it was not placed.`);
    return base;
  }

  const base = partReport(name, path, part.width, part.height);
  const material = preparePart(base, part, frame, scaleBounds.min);
  if (material === null) return base;

  // Size each level's sample set for the middle of the window.
  const scaleReference = Math.sqrt(scaleBounds.min * scaleBounds.max);
  const searchRotations = base.rotationFree ? [0] : rotations;
  const samplesFor = partSamples(part, material.anchorX, material.anchorY, scaleReference);
  const coarse = searchCoarse(levels, material.span, material.thickness, scaleReference, scales, searchRotations, samplesFor, coarseGrid, coarsePolicy);
  base.coarse = coarse.grid;
  if (coarse.candidates.length === 0) {
    base.refusal = { reason: 'no-match', detail: `${name}: the coarse scan found no finite placement in this frame` };
    base.notes.push(`${name} matched nowhere in this frame.`);
    return base;
  }

  const candidates = refinePlacements({
    subject: { part, name, anchorX: material.anchorX, anchorY: material.anchorY, span: material.span, rotationFree: base.rotationFree },
    levels,
    plates,
    scaleBounds,
    rotationBounds,
    scaleReference,
    searchRotations,
    coarse,
    coarseBudget: scales.length * coarseGrid.minimaPerScale,
    samplesFor,
  }, trace);
  return reportPlacements(base, material, levels[0], plates[0], candidates, maxResidual, scaleBounds, rotationBounds, trace);
}
