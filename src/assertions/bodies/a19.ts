/**
 * A19 reads alpha on loose pages and packed regions. The model and Spine
 * validator supply the same facts and call this body under rig-play.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Verdicts } from '../harness.ts';
import type { AtlasRegionFacts } from '../facts/atlas_regions.ts';
import type { SkinEntryFacts } from '../facts/skin_entries.ts';
import type { StageFacts } from '../facts/stage.ts';
import { SKIP_NO_ATLAS, SKIP_NO_ATLAS_PAGE } from '../reasons.ts';
import { NotAPngError, readPngHeader } from '../../png.ts';
import { type Plate, readPlate } from '../../../tools/plate.ts';
import type { RigInfo } from '../../types.ts';
import { basePlates, regionsByPage } from './a19/subjects.ts';
import { packedAlpha } from './a19/packed.ts';
import { looseAlpha } from './a19/loose.ts';
import { unreadAlpha } from './a19/unread.ts';

const A19 = 'A19_OVERLAY_PNGS_HAVE_ALPHA';

export function a19OverlayPngsHaveAlpha({ fail: failed, skip }: Verdicts, { atlas }: AtlasRegionFacts, stage: StageFacts, { regionAttachments }: Pick<SkinEntryFacts, 'regionAttachments'>, input: { atlasDir: string; rig?: RigInfo }): void {
  if (!atlas) return skip(A19, SKIP_NO_ATLAS);
  if (atlas.pages.length === 0) return skip(A19, SKIP_NO_ATLAS_PAGE);
  const { basePages, baseRegions, exemption } = basePlates(atlas, stage, regionAttachments, input.rig);
  const sharedPages = regionsByPage(atlas.regions);
  let failures = 0;
  const fail = (detail: string): void => {
    failures++;
    failed(A19, detail);
  };
  // A17 names missing files and A06 names unreadable PNGs. When this body has
  // no failures of its own it SKIPs for those pages, so unread alpha is never a pass.
  let pagesWithParts = 0;
  const unread: string[] = [];
  const unreadable: string[] = [];
  for (const page of atlas.pages) {
    const abs = resolve(input.atlasDir, page.name);
    const on = sharedPages.get(page.name) ?? [];
    const carriesPart = on.length > 1 ? on.some((region) => !baseRegions.has(region.name)) : !basePages.has(page.name);
    if (carriesPart) pagesWithParts++;
    if (!existsSync(abs)) {
      if (carriesPart) unread.push(page.name); // A17 names the file; this body says only that it did not read it
      continue;
    }
    const header = readPngHeader(abs);
    if (header.info === null) {
      if (carriesPart) unreadable.push(page.name); // A06 names the file; this body says only that it did not read it
      continue;
    }
    const decoded = (): Plate | null => {
      try {
        return readPlate(abs);
      } catch (err) {
        // `pngProblem` has accepted the file, so this is the decoder's refusal (`readPlate`'s, #1074): A06 names it.
        if (!(err instanceof NotAPngError)) throw err;
        if (carriesPart) unreadable.push(page.name);
        return null;
      }
    };
    if (on.length > 1) {
      const plate = decoded();
      if (plate !== null) packedAlpha(page, on, plate, baseRegions, exemption, fail);
    } else if (!basePages.has(page.name)) {
      looseAlpha(page.name, header.info, decoded, exemption, fail);
    }
  }
  if (failures > 0 || unread.length + unreadable.length === 0) return;
  skip(A19, unreadAlpha(pagesWithParts, unread, unreadable));
}
