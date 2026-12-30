// ---------------------------------------------------------------------------
// writing
// ---------------------------------------------------------------------------

/** A region as the emitter states it: everything `writeAtlasText` puts on the page. */
export interface EmitRegion {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
  originalWidth: number;
  originalHeight: number;
}

export interface EmitPage {
  name: string;
  width: number;
  height: number;
  regions: EmitRegion[];
}

/**
 * ⛔ The packer never rotates, so `rotate: 0` is a fact rather than a field.
 *
 * The format supports `rotate: 90` and the Spine packer uses it — every official
 * example that has a tall thin part ships one. rigc's does not, for reasons that
 * are about honesty rather than difficulty:
 *
 *   * `artUvsOf` ([`src/render.ts`](../render.ts)) already refuses a rotated region,
 *     because `RegionAttachment.computeUVs` assigns a different corner order at
 *     90° and `TextureAtlas` transposes `u2/v2` at 90 and not at 270. A packer
 *     that emitted rotation would be writing atlases its own `--atlas`
 *     substitution cannot read;
 *   * the whole feature is gated on how closely the packed render matches the
 *     unpacked one, and a transposed region is sampled through a different
 *     mapping — the gate would then be measuring the mapping rather than the pack.
 *
 * Rotation buys page area on a set of parts whose aspect ratios differ a lot. It
 * is not free and it is not implemented; a page that runs out of room spills to a
 * second page instead.
 *
 * 🔬 **Measured for issue #860, and held back on the measurement.** A pack that
 * turned regions `rotate: 90` lifted every one of them back byte for byte through
 * `extractRegion` (22 of 22 and 20 of 20 on two painting rigs, 12 turned on each),
 * and rigc's renderer drew the turned region attachments with 0 differing pixels
 * against the unturned pack. But on neither rig did a turn shrink the page: both
 * were already on the smallest power-of-two page their area allows, and a turn
 * that buys no area only moves bytes. Shipping it would also need two clauses
 * changed that say rigc never turns a region — `A06`'s under `rig-play`
 * ([`src/validate.ts`](../validate.ts)) and `artUvsOf`
 * ([`src/render.ts`](../render.ts)), which returns no art UVs for a turned region
 * attachment, so `check`'s texture substitution would report it unmatched.
 *
 * 📏 **Measured again for issue #866, on twelve region sets, and held back again.**
 * The sets are the two painting rigs above and ten production rigs of 20 to 22
 * parts. Each was packed by this file's own search at padding 2 twice: as
 * shipped, and with every cell also tried turned under the same BSSF score
 * (ties go to the unturned cell). The shipped search reproduced the page every
 * one of the twelve atlases was written at. Area change from turning:
 *
 *   | set | `pot` | `pot` + turn | `free` | `free` + turn |
 *   | --- | --- | --- | --- | --- |
 *   | 22-part painting | 1024x2048 | 0.00 % | 1888x697 | −1.14 % |
 *   | 20-part painting | 512x2048 | 0.00 % | 480x1166 | +2.31 % |
 *   | P1 | 512x2048 | 0.00 % | 416x1633 | +1.43 % |
 *   | P2 | 1024x1024 | 0.00 % | 1184x810 | +0.70 % |
 *   | P3 | 512x1024 | 0.00 % | 480x1000 | +2.96 % |
 *   | P4 | 1024x2048 | 0.00 % | 864x1346 | −6.16 % |
 *   | P5 | 2048x2048 | 0.00 % | 1344x1768 | −13.37 % |
 *   | P6 | 1024x2048 | 0.00 % | 800x1934 | −1.62 % |
 *   | P7 | 512x2048 | 0.00 % | 1024x928 | −0.05 % |
 *   | P8 | 512x2048 | 0.00 % | 608x1250 | −4.96 % |
 *   | P9 | 1024x2048 | +100.00 % | 1024x2037 | +6.51 % |
 *   | P10 | 512x2048 | 0.00 % | 352x1433 | +0.70 % |
 *
 * Under `pot` a turn shrank no page on any set, and on P9 an ungated one doubled
 * it. Under `free` the largest gain, P5's 13.37 %, is inside the search's own
 * noise: the nearest other width on the 32-px grid the search then used moves
 * P5's unturned page by 18.13 %, and searching every width instead of every
 * 32nd finds an unturned P5 page 10.22 % smaller with nothing turned. With every
 * width searched, the largest turn gain on any set is 5.05 % (P5), then 4.96 %
 * (P8) and 4.22 % (P4). That is not a page worth two readers changing, so the
 * packer still never turns a region.
 *
 * ⚠️ The `free` column and the 18.13 % are measurements of the search as it was
 * on that day, a 32-px width grid. Issue #872 replaced it with every width (see
 * `FREE_EDGE_STEP`), so today's `free` pages for these sets are the every-width
 * ones the paragraph above compares against, and the 5.05 % is the turn gain
 * measured on the search that ships.
 */
export const PACK_NO_ROTATE = 0;

/**
 * The atlas text for these pages — the ONE emitter, for both atlas shapes.
 *
 * Two text-shape traps are load-bearing (A07 checks both): a region name is the
 * RAW line, so it carries no indentation, and a blank line closes a page block,
 * so there is none between a page header and its regions. Exactly one blank line
 * sits BETWEEN pages and none trails the last.
 *
 * The unpacked default goes through here too (`buildAtlasText` builds one page
 * per image and calls this), which is what makes "the defaults change nothing" a
 * property of one function instead of a promise made by two.
 *
 * ⭐ **No pages is the empty FILE, not a blank line** (issue #608). A compile that
 * measured no art — a rig whose skins fill no slot with anything that needs a
 * page — used to come out of here as `"\n"`, because `[].join('\n')` is `''` and
 * the trailing newline was appended unconditionally. That one byte contradicts
 * the paragraph above it: a blank line is the separator that sits BETWEEN page
 * blocks, so a file consisting of one is a separator with nothing on either side.
 * `A07_ATLAS_TEXT_SHAPE` reads a file with no non-blank line as having no page
 * block and reports SKIP, and refuses a blank line that trails a page block as
 * `the file ends with a blank line`.
 *
 * The runtime cannot tell the two apart — `new TextureAtlas('')`,
 * `new TextureAtlas('\n')` and `new TextureAtlas('\n\n')` all come back with
 * `pages.length === 0` and `regions.length === 0`, and the constructor
 * (`TextureAtlas.js:97-174`) has no `throw` in it at all — so the runtime is no
 * help in choosing, and the choice is made on what the text SAYS. Zero bytes has
 * exactly one reading; a blank line has two, and the wrong one is the one A07 was
 * built to catch.
 */
export function writeAtlasText(pages: EmitPage[]): string {
  if (pages.length === 0) return '';
  const lines: string[] = [];
  pages.forEach((page, i) => {
    if (i > 0) lines.push(''); // exactly one blank line BETWEEN pages
    lines.push(page.name);
    lines.push(`size: ${page.width}, ${page.height}`);
    lines.push('filter: Linear, Linear');
    lines.push('pma: false');
    for (const region of page.regions) {
      lines.push(region.name);
      lines.push(`bounds: ${region.x}, ${region.y}, ${region.width}, ${region.height}`);
      lines.push(`offsets: ${region.offsetX}, ${region.offsetY}, ${region.originalWidth}, ${region.originalHeight}`);
      lines.push(`rotate: ${PACK_NO_ROTATE}`);
    }
  });
  return `${lines.join('\n')}\n`;
}
