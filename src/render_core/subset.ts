import type { PoseOptions, SlotSubset } from '../render_shared/pose.ts';

/**
 * Why a slot subset cannot be drawn — a `--slot`/`--hide` naming no slot, a slot
 * whose art only another skin carries, or both flags at once (issue #835).
 *
 * A class of its own so `cli.ts` can turn it into a usage refusal (exit 2,
 * nothing written) without reading a message to decide what kind it is. It
 * lives here, and `src/render.ts` re-exports it, so both posers throw the one
 * class.
 */
export class SlotSubsetError extends Error {}

/** The flag spelling each half of a subset is refused under — the UI's, since that is who reads it. */
const SUBSET_FLAG = { slots: '--slot', hidden: '--hide' } as const;

/** What `subsetOver` reads off a skeleton: its slots in draw order, which skins carry a slot's art, and its default skin. */
export interface SubsetRoster {
  /** Every declared slot, in the setup draw order. */
  declared: readonly string[];
  /** The skins, in the skeleton's order, holding at least one attachment for `slot`. */
  carriers(slot: string): string[];
  /** The default skin's name, or `null` when there is none. */
  defaultSkin: string | null;
}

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
  if (opts?.slots !== undefined && opts.hidden !== undefined) {
    throw new SlotSubsetError(
      '--slot and --hide are one statement two ways; name the slots to draw or the slots to hide, not both',
    );
  }
  const mode = opts?.slots !== undefined ? 'slots' : opts?.hidden !== undefined ? 'hidden' : undefined;
  if (mode === undefined) return undefined;
  const asked = (mode === 'slots' ? opts?.slots : opts?.hidden) ?? [];
  const flag = SUBSET_FLAG[mode];
  const declared = [...roster.declared];

  const unknown = asked.filter((name) => !declared.includes(name));
  if (unknown.length > 0 || asked.length === 0) {
    const named =
      unknown.length === 0
        ? 'was given no slot name'
        : `${unknown.map((name) => JSON.stringify(name)).join(', ')} ${unknown.length === 1 ? 'names' : 'name'} no slot`;
    throw new SlotSubsetError(
      `${flag} ${named}; this skeleton declares, in draw order: ${declared.join(', ') || 'none'} (${declared.length})`,
    );
  }

  const resolving = new Set([skin ?? null, roster.defaultSkin]);
  const underThisPose =
    skin === undefined ? 'under no skin (the default skin alone)' : `under skin ${JSON.stringify(skin)}`;
  for (const name of asked) {
    const carriers = roster.carriers(name);
    if (carriers.length === 0 || carriers.some((s) => resolving.has(s))) continue;
    const skins = carriers.map((s) => JSON.stringify(s));
    throw new SlotSubsetError(
      `${flag} ${JSON.stringify(name)} draws nothing ${underThisPose}: its attachments are declared only under ` +
        `${skins.length === 1 ? 'skin' : 'skins'} ${skins.join(', ')} — pass --skin ${
          skins.length === 1 ? skins[0] : 'with one of them'
        }`,
    );
  }
  const chosen = new Set(asked);
  return { mode, names: declared.filter((name) => chosen.has(name)) };
}
