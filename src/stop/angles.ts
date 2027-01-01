import { CompileError } from '../errors.ts';
import type { RigBone } from '../rig/setup-types.ts';
import { computeExactFrameTransforms, directionDegrees, localDirectionDegrees, toWorld, type BoneTransform } from '../transform.ts';
import { checkLowerParents, stopSetupBones } from './ancestry.ts';
import { stopBounds, stopFigure } from './bounds.ts';
import type { ReadStop, StopPlant } from './types.ts';

/** An angle in (-540, 540) brought into (-180, 180] by at most one whole turn. */
function halfTurn(deg: number): number {
  if (deg > 180) return deg - 360;
  if (deg <= -180) return deg + 360;
  return deg;
}

const conformal = (m: BoneTransform): boolean => {
  const scale = Math.max(Math.abs(m.a), Math.abs(m.b), Math.abs(m.c), Math.abs(m.d));
  return m.a * m.d - m.b * m.c > 0 && Math.abs(m.a - m.d) <= 1e-9 * scale && Math.abs(m.b + m.c) <= 1e-9 * scale;
};

/** Derive the frame rotation, first link rest and clamp from the stated setup pose. */
export function firstLinkAngles(
  stop: ReadStop,
  parent: string,
  parentOf: ReadonlyMap<string, string | undefined>,
  authored: ReadonlyMap<string, RigBone>,
  known: (name: string) => RigBone | undefined,
  plant: StopPlant,
): { rotation: number; rest: number; sign: number; lo: number; hi: number } {
  const { names, links, who } = stop;
  const frames = computeExactFrameTransforms(stopSetupBones(stop, parentOf, known));
  const parentFrame = frames.get(parent) as BoneTransform;
  if (!conformal(parentFrame)) {
    throw new CompileError(
      `${who}: "${parent}", where the frame hangs, is scaled unevenly, sheared or reflected at the setup pose — the frame's angles add to its parent's only through a rotation and an even scale, and inward is a turn's sense`, 'CE_STOP_FRAME_PARENT_TRANSFORM',
    );
  }
  checkLowerParents(stop, parentOf, authored);
  const linkFrame = frames.get(links[0]) as BoneTransform;
  const point = toWorld(frames.get(stop.against) as BoneTransform, stop.at[0], stop.at[1]);
  const target = plant.aimAtAgainst ? [(frames.get(stop.against) as BoneTransform).worldX, (frames.get(stop.against) as BoneTransform).worldY] : point;
  const dx = target[0] - linkFrame.worldX;
  const dy = target[1] - linkFrame.worldY;
  if (dx === 0 && dy === 0) {
    throw new CompileError(`${who}: "at" [${stop.at.map((v) => stopFigure(v, 'stated')).join(', ')}] on "${stop.against}" sits on the root of "${links[0]}" at the setup pose — the frame aims from the root at the point, and there is no direction to a point it stands on`, 'CE_STOP_POINT_AT_ROOT');
  }
  const aim = directionDegrees(dx, dy);
  // Each angle is brought into (-180, 180] by one whole turn at most, so a
  // link and an aim already in range subtract with no turn added and taken
  // away again — the rest angle is the plain difference an author computes.
  const rest = halfTurn(halfTurn(linkFrame.worldRotation) - aim);
  // The two rays of the link's line both leave inward without a unique side.
  if (rest === 0 || rest === 180) {
    throw new CompileError(
      `${who}: "at" [${stop.at.map((v) => stopFigure(v, 'stated')).join(', ')}] on "${stop.against}" lies on "${links[0]}"'s own line at the setup pose — inward is the turn from the link toward the point, and a point on the link's line has no side`, 'CE_STOP_POINT_ON_LINK_LINE',
    );
  }
  // Inward turns the link toward the aim line: counter-clockwise when the link
  // lies clockwise of it (a negative rest angle), clockwise otherwise.
  const sign = (rest < 0 ? 1 : -1) * (plant.swapRange ? -1 : 1);
  const [lo, hi] = stopBounds(stop, rest, sign, stop, '', `"${names.drawn[0]}"`, { hang: halfTurn(linkFrame.worldRotation), root: [linkFrame.worldX, linkFrame.worldY], point });
  return { rotation: localDirectionDegrees(parentFrame, dx, dy), rest, sign, lo, hi };
}
