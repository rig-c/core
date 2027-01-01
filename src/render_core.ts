/** The core render adapter. Its renderer dependencies are type-only (install smoke #1683). */
import type {
  PoseOptions,
  SlotSubset,
} from './render_shared/pose.ts';
import { SlotSubsetError, subsetOver as resolveSubset, type SubsetRoster } from './render_core/subset.ts';

export { keptPieceArrays, type PieceArrays } from './render_core/arrays.ts';
export { inactiveBoneSnapshot, unposedBones } from './render_core/bones.ts';
export { coreDocumentFacts, noSkinView, type CoreDocumentFacts } from './render_core/document.ts';
export { firstPageDifference } from './render_core/pages.ts';
export { clipSourceOf } from './render_core/pieces.ts';
export { corePoser } from './render_core/poser.ts';
export { SlotSubsetError, type SubsetRoster };
export { CORE_RAW_WALK, PHYSICS_CLOCK_LEAD, physicsClockStep, type CorePoserPlants, type CoreRawWalk } from './render_core/walk.ts';

/**
 * `slotSubsetOf`'s rule over a roster rather than a parsed Spine skeleton, so
 * the spine-core poser and the core poser refuse a subset in the same words —
 * see `slotSubsetOf` in `src/render.ts` for the rule and its three refusals.
 */
export function subsetOver(
  roster: SubsetRoster,
  opts: Pick<PoseOptions, 'slots' | 'hidden'> | undefined,
  skin: string | undefined,
): SlotSubset | undefined {
  return resolveSubset(roster, opts, skin);
}
