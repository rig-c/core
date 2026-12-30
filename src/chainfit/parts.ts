import { basename } from 'node:path';
import type { Plate } from '../../tools/plate.ts';
import type { ChainFitRefusal } from './contract.ts';
import type { DrawnSlot, Rig } from './geometry.ts';
import type { PartPlace, VisibleSet } from './visibility.ts';

/** The mutable state of one part across the passes. */
export interface PartState {
  drawn: DrawnSlot;
  path: string;
  plate: Plate | null;
  /** Why nothing was searched, when nothing was. */
  blocked: ChainFitRefusal | null;
  place: PartPlace | null;
  /** The visible set the search was scored on, frozen before it ran. */
  frozen: VisibleSet | null;
  /** The link its bone ended up on, or `null` where the quantity does not exist. */
  link: { hingeDeg: number; stretch: number } | null;
  /** Its bone's visible set had to be relocated by an unmasked look before it froze. */
  relocated: boolean;
  /**
   * This part IS the one its bone's anchor was read from.
   *
   * ⭐ The distinction the refusals turn on. Three kinds of placement live in one
   * report: the anchor's own, which came from the anchor pass and was not searched
   * here; the other parts on an anchored bone, whose placement is the RIG's and is
   * therefore a real measurement of it; and the chain's, which was searched. This
   * instrument refuses the last two and does not second-guess the first — an
   * `occluded` refusal says "a search over a sliver is not a measurement", and no
   * search happened. Its trust signal is `anchorVerdict`, which is the pass's own.
   */
  isAnchorSource: boolean;
  alternates: { place: PartPlace; link: { hingeDeg: number; stretch: number } }[];
  role: 'anchor' | 'chain' | 'inward' | 'unplaced';
}

function hasMaterial(plate: Plate): boolean {
  for (let i = 3; i < plate.data.length; i += 4) if (plate.data[i] !== 0) return true;
  return false;
}

export function initialPart(slot: DrawnSlot, path: string, { bones, unsupported }: Rig): PartState {
  const state: PartState = {
    drawn: slot,
    path,
    plate: null,
    blocked: null,
    place: null,
    frozen: null,
    link: null,
    relocated: false,
    isAnchorSource: false,
    alternates: [],
    role: 'unplaced',
  };
  const boneBlock = unsupported.get(slot.bone);
  if (!bones.has(slot.bone)) {
    state.blocked = {
      reason: 'unsupported-geometry',
      detail: `slot "${slot.slot}" hangs off bone "${slot.bone}", which the skeleton does not declare`,
    };
  } else if (boneBlock !== undefined) {
    state.blocked = { reason: 'unsupported-geometry', detail: `bone "${slot.bone}": ${boneBlock}` };
  }
  return state;
}

export function withPartImage(state: PartState, plate: Plate | string): PartState {
  if (typeof plate === 'string') {
    return { ...state, blocked: { reason: 'no-part-image', detail: plate } };
  }
  if (!hasMaterial(plate)) {
    return {
      ...state,
      blocked: {
        reason: 'empty-part',
        detail: `${basename(state.path)} is ${plate.width}x${plate.height} and every pixel of it is transparent`,
      },
    };
  }
  return { ...state, plate };
}
