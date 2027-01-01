import { type Plate } from '../../../tools/plate.ts';
import { hypot2 } from '../../numeric.ts';
import { rotationSelfSimilarity, roundTo } from '../objective.ts';
import { materialBox } from '../pixels.ts';
import { ROTATION_FREE_TOLERANCE } from '../settings.ts';
import { type PosePart } from '../types.ts';

export interface PartMaterial {
  part: Plate;
  width: number;
  height: number;
  span: number;
  thickness: number;
  weight: number;
  anchorX: number;
  anchorY: number;
}

export function partReport(name: string, path: string, width: number, height: number): PosePart {
  return {
    part: name,
    path,
    width,
    height,
    refusal: null,
    placement: null,
    walls: [],
    alternates: [],
    ambiguous: false,
    rotationFree: false,
    rotationSelfSimilarity: 1,
    coarse: null,
    legibility: null,
    notes: [],
  };
}

export function preparePart(
  base: PosePart,
  part: Plate,
  frame: Plate,
  scaleMin: number,
): PartMaterial | null {
  const name = base.part;
  const box = materialBox(part);
  if (box === null) {
    base.refusal = { reason: 'empty-part', detail: `${name} is ${part.width}x${part.height} and every pixel of it is transparent` };
    base.notes.push(`${name} has no material to place.`);
    return null;
  }
  const tw = box.maxX - box.minX;
  const th = box.maxY - box.minY;
  // Rotating preserves area and distances. The longest axis span is a lower
  // bound on material diameter; alpha-weighted area is a lower bound on its
  // occupied area. Either can prove a part cannot fit, including oblique or
  // sparse parts whose upright bounding box alone cannot answer.
  const diameterFloor = Math.max(tw, th) * scaleMin;
  const areaFloor = Math.floor(box.weight) * scaleMin * scaleMin;
  if (diameterFloor > hypot2(frame.width, frame.height) || areaFloor > frame.width * frame.height) {
    base.refusal = {
      reason: 'larger-than-canvas',
      detail:
        `${name}'s material is ${tw}x${th} part px; at the smallest tested scale ${scaleMin} that is ` +
        `${roundTo(tw * scaleMin, 1)}x${roundTo(th * scaleMin, 1)} frame px, which does not fit a ` +
        `${frame.width}x${frame.height} canvas at any rotation`,
    };
    base.notes.push(`${name} cannot be contained by this frame at any tested scale — lower --scale or check the pair.`);
    return null;
  }

  /** Longest side of the part's material, in part pixels — the yardstick "near" is measured in. */
  const span = Math.max(tw, th);
  const anchorX = (box.minX + box.maxX) / 2;
  const anchorY = (box.minY + box.maxY) / 2;

  // Rotation freedom is settled before the search, because a part it applies to
  // does not need a rotation ladder at all — and searching one would invent a
  // precise-looking angle for a quantity that has none.
  const selfSimilarity = rotationSelfSimilarity(part, anchorX, anchorY);
  const rotationFree = selfSimilarity <= ROTATION_FREE_TOLERANCE;
  base.rotationFree = rotationFree;
  base.rotationSelfSimilarity = roundTo(selfSimilarity, 5);
  if (rotationFree) {
    base.notes.push(
      `${name} is self-similar under rotation (worst self-residual ${roundTo(selfSimilarity, 4)} over 11 probes, ` +
        `tolerance ${ROTATION_FREE_TOLERANCE}), so rotation is a free degree of freedom — the reported 0° is a ` +
        'placeholder, not a measurement.',
    );
  }

  return { part, width: tw, height: th, span, thickness: Math.min(tw, th), weight: box.weight, anchorX, anchorY };
}
