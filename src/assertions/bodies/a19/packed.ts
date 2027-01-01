import type { Plate } from '../../../../tools/plate.ts';
import { pageFootprint } from '../../../atlas.ts';
import type { AtlasRegionEntry, AtlasRegionPage } from '../../facts/atlas_regions.ts';

import { readAlpha } from './texels.ts';

/** A packed page's gutter can be transparent even when every part on it is opaque (#266). */
export function packedAlpha(
  page: AtlasRegionPage,
  on: readonly AtlasRegionEntry[],
  plate: Plate,
  baseRegions: ReadonlySet<string>,
  exemption: string,
  fail: (detail: string) => void,
): void {
  // Coordinates on a differently sized image locate different art (#715).
  if (plate.width !== page.width || plate.height !== page.height) {
    for (const region of on) {
      if (baseRegions.has(region.name)) continue;
      const { width, height } = pageFootprint(region);
      fail(
        `part "${region.name}" is not measured: this rule opens the page at the coordinates the atlas ` +
          `states, and page "${page.name}" declares ${page.width}x${page.height} over a ` +
          `${plate.width}x${plate.height} image, so the ${width}x${height} rectangle at ${region.x},` +
          `${region.y} is not where "${region.name}"'s texels are on this file and this rule states ` +
          'nothing about whether it can draw a transparent pixel. The page grid is ' +
          "A06_ATLAS_PAGE_SIZE_MATCHES_PNG's to judge, and it names the ratio and how to declare the page " +
          'honestly. This is renderer policy, and it belongs to --profile rig-play: the default ' +
          '--profile spine does not run this check.',
      );
    }
    return;
  }
  for (const region of on) {
    if (baseRegions.has(region.name)) continue;
    const { width, height } = pageFootprint(region);
    const declared = width * height;
    const read = readAlpha(plate, region.x, region.y, width, height);
    if (read === null) continue;
    // The page's size here is the DECODED image's and not the `size:`
    // line's, because it is the bound this scan actually clipped
    // against; where the two disagree A06 says so in its own sentence.
    if (read === 0) {
      fail(
        `part "${region.name}" is not measured: this rule read 0 of the ${declared} texels of its ` +
          `${width}x${height} rectangle at ${region.x},${region.y} on page "${page.name}", whose image is ` +
          `${plate.width}x${plate.height}, so it states nothing about whether "${region.name}" can draw a ` +
          "transparent pixel. A region's rectangle is A06_ATLAS_PAGE_SIZE_MATCHES_PNG's to judge, and one " +
          'that runs off its page is refused there by name. This is renderer policy, and it belongs to ' +
          '--profile rig-play: the default --profile spine does not run this check.',
      );
      continue;
    }
    // A rectangle partly on the page states the verdict over the texels
    // it read and says how many of the declared ones that was. A whole
    // rectangle prints the sentence it has always printed, to the byte.
    const over =
      read === declared
        ? `every one of its ${width}x${height} texels on shared page "${page.name}"`
        : `every one of the ${read} texels of its ${width}x${height} rectangle at ${region.x},${region.y} ` +
          `that are on shared page "${page.name}", whose image is ${plate.width}x${plate.height} — the ` +
          `other ${declared - read} of the ${declared} it declares are not on the page and are not ` +
          'measured here';
    fail(
      `part "${region.name}" is opaque in ${over}, so it would paint a solid rectangle over whatever is ` +
        `drawn behind it. Re-export the part with transparency and pack again. ${exemption} This is ` +
        'renderer policy, and it belongs to --profile rig-play: the default --profile spine does not run ' +
        'this check.',
    );
  }
}
