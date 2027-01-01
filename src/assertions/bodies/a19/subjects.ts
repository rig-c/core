import type { AtlasRegionEntry, AtlasRegionFacts } from '../../facts/atlas_regions.ts';
import type { SkinEntryFacts } from '../../facts/skin_entries.ts';
import type { StageFacts } from '../../facts/stage.ts';
import type { RigInfo } from '../../../types.ts';

type Atlas = NonNullable<AtlasRegionFacts['atlas']>;

/** The rig's named base plate takes precedence over the stage-size fallback (#770). */
export function basePlates(
  atlas: Atlas,
  stage: StageFacts,
  regionAttachments: SkinEntryFacts['regionAttachments'],
  rig: RigInfo | undefined,
): { basePages: ReadonlySet<string>; baseRegions: ReadonlySet<string>; exemption: string } {
  const stageW = stage.width ?? 0;
  const stageH = stage.height ?? 0;
  const named = rig?.basePlates ?? [];
  const basePages = new Set<string>();
  const baseRegions = new Set<string>();
  const exempt = (name: string): void => {
    const region = atlas.findRegion(name);
    if (region) {
      basePages.add(region.page.name);
      baseRegions.add(region.name);
    }
  };
  if (named.length > 0) {
    for (const name of named) exempt(name);
  } else {
    for (const att of regionAttachments) {
      if (stageW && stageH && att.width >= stageW && att.height >= stageH) exempt(att.path || att.name);
    }
  }
  // The escape hatch is named the way it is reachable. With a base plate the
  // rig names, that plate; with none but a stage, the size reading; and with
  // neither, nothing here decides which image is the plate — so the sentence
  // says what would, rather than pointing at a door that is not there.
  const undecided =
    'Only a base plate may be opaque, and nothing here decides which image that is: this skeleton declares no ' +
    'stage size to measure one against, and ';
  const exemption =
    named.length > 0
      ? `Only the base plate the rig names (${named.map((name) => JSON.stringify(name)).join(', ')}, the part ` +
        "whose window is the cut manifest's crop) may be opaque."
      : stageW && stageH
        ? `Only the one image big enough to cover the whole stage (${stageW}x${stageH}) may be opaque.`
        : rig
          ? `${undecided}the build names no base plate. Either would decide it: give the rig spec a "skeleton" ` +
            'stage the plate covers, or build from a cut manifest, whose base plate is the part whose window is ' +
            'the crop.'
          : `${undecided}no rig was given to name one. Either would decide it: state a "skeleton" stage the plate ` +
            'covers, or validate with the specs it was built from (--rig, --motion and the --manifest, whose base ' +
            'plate is the part whose window is the crop).';
  return { basePages, baseRegions, exemption };
}

/** Keep the atlas's region order within each image file. */
export function regionsByPage(regions: Atlas['regions']): Map<string, AtlasRegionEntry[]> {
  const sharedPages = new Map<string, AtlasRegionEntry[]>();
  for (const region of regions) {
    const on = sharedPages.get(region.page.name);
    if (on) on.push(region);
    else sharedPages.set(region.page.name, [region]);
  }
  return sharedPages;
}
