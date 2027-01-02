/**
 * Structural skeleton-fact, skin-lookup, and subset helpers for `src/render.ts`.
 *
 * Links nothing from `@esotericsoftware/spine-core` (`CUR07`) and never imports
 * `../render.ts`.
 */
import { subsetOver } from '../render_core.ts';
import { atlasScales, type PoseOptions, type SkeletonFacts, type SkinRoster, type SlotSubset } from '../render_shared.ts';

interface DataLike {
  readonly width?: unknown;
  readonly height?: unknown;
  readonly animations: readonly { readonly name: string }[];
  readonly bones: readonly { readonly name: string; readonly parent: { readonly name: string } | null }[];
  readonly slots: readonly { readonly name: string; readonly boneData: { readonly name: string } }[];
  readonly defaultSkin: { readonly name: string } | null;
  readonly skins: readonly {
    readonly name: string;
    getAttachments(): readonly { readonly slotIndex: number }[];
  }[];
  findSlot(name: string): { readonly index: number } | null | undefined;
}

/** Resolve the draw subset against the slot names and art available under a skin. */
export function subsetFromData(
  data: DataLike,
  opts: Pick<PoseOptions, 'slots' | 'hidden'> | undefined,
  skin: string | undefined,
): SlotSubset | undefined {
  // The rule is `subsetOver`'s (`./render_core.ts`), shared with the core
  // poser; this is the roster a parsed Spine skeleton gives it.
  return subsetOver(
    {
      declared: data.slots.map((slot) => slot.name),
      carriers: (name) => {
        const index = data.findSlot(name)?.index ?? -1;
        return data.skins.filter((s) => s.getAttachments().some((entry) => entry.slotIndex === index)).map((s) => s.name);
      },
      defaultSkin: data.defaultSkin?.name ?? null,
    },
    opts,
    skin,
  );
}

/** Refuse an unknown skin name with the declared alternatives. */
export function requireSkinNamed<SkinT>(
  skin: string,
  found: SkinT | null | undefined,
  declared: readonly { readonly name: string }[],
): SkinT {
  if (!found) {
    throw new Error(
      `no skin ${JSON.stringify(skin)} in this skeleton; it declares [${
        declared.map((s) => s.name).join(', ') || 'none'
      }]`,
    );
  }
  return found;
}

/** Build `SkeletonFacts` from a loaded skeleton and optional atlas text. */
export function factsFromData(data: DataLike, atlasText: string | null): SkeletonFacts {
  return {
    atlasScales: atlasText === null ? null : atlasScales(atlasText),
    animations: data.animations.map((a) => a.name),
    skins: data.skins.map((s) => s.name),
    // `SkeletonJson` copies both header fields across unconditionally, so an omitted extent is `undefined` here, not 0.
    declaresStage: typeof data.width === 'number' && typeof data.height === 'number',
    bones: data.bones.map((bone) => ({ name: bone.name, parent: bone.parent === null ? null : bone.parent.name })),
    slots: data.slots.map((slot) => ({ name: slot.name, bone: slot.boneData.name })),
    subset: (opts, skin) => subsetFromData(data, opts, skin),
  };
}

/** Build a `SkinRoster` whose `unposedUnder` asks the supplied callback for each skin's unposed bone set. */
export function skinRosterFromData(
  skins: readonly { readonly name: string }[],
  unposedUnder: (skin: string) => Set<string>,
): SkinRoster {
  return {
    skins: skins.map((k) => k.name),
    unposedUnder,
  };
}
