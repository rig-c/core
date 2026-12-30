import { type PosePlacementTruth } from '../../support/pose-fixture-helpers.ts';
import { type ChainFitPlacement, type ChainFitReport, type ChainFitPart } from '../../../src/chainfit.ts';

/**
 * How close a recovered chain placement has to be to the truth.
 *
 * Tighter than `POSE_TOLERANCE` on purpose, and it can be: a chain fit is not
 * searching for the part, it is searching one angle about a pivot the rig already
 * fixes, so a correct hinge lands the whole placement rather than approximately
 * landing it. The hinge tolerance is stated separately because it is the quantity
 * an author keys.
 */
export const CHAINFIT_TOLERANCE = { translate: 1.5, rotateDeg: 3, hingeDeg: 3 };

export function chainFitDelta(
  got: ChainFitPlacement,
  want: PosePlacementTruth,
): { translate: number; rotateDeg: number } {
  let turn = (((got.rotationDeg - want.rotationDeg) % 360) + 360) % 360;
  if (turn > 180) turn -= 360;
  return { translate: Math.hypot(got.x - want.x, got.y - want.y), rotateDeg: Math.abs(turn) };
}

export function chainFitSay(d: { translate: number; rotateDeg: number }): string {
  return `Δpos ${d.translate.toFixed(2)}px Δrot ${d.rotateDeg.toFixed(2)}°`;
}

export function chainFitWithin(d: { translate: number; rotateDeg: number }): boolean {
  return d.translate <= CHAINFIT_TOLERANCE.translate && d.rotateDeg <= CHAINFIT_TOLERANCE.rotateDeg;
}

export const partOf = (report: ChainFitReport, slot: string): ChainFitPart => {
  const hit = report.parts.find((p) => p.slot === slot);
  if (!hit) throw new Error(`internal: the chainfit report has no slot "${slot}"`);
  return hit;
};
