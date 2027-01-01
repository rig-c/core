import type { AtlasPage, AtlasRegion, ParsedAtlas } from './types.ts';

/**
 * The rectangle a region occupies **on its page** — which is not the rectangle
 * its `bounds:` line states.
 *
 * `bounds:` is the kept rectangle in the DRAWING's orientation, so a packer that
 * turned the drawing a quarter turn to fit it wrote `width x height` for a
 * region that covers `height x width` of the page. 180 turns nothing: the
 * footprint is the drawing's own way round at 0 and at 180, and transposed at 90
 * and at 270.
 *
 * ## Why this is one function and was four (issue #579)
 *
 * Four readers in this tree want exactly this rectangle — `windowOf` in
 * [`src/render.ts`](../../render.ts) fences a substituted piece with it,
 * `resolveFromAtlas` in [`src/compile/atlas-source.ts`](../../compile/atlas-source.ts) refuses a region that
 * runs off its page by it, and `A06` and `A19` in [`src/validate.ts`](../../validate.ts)
 * measure a shared page's tiling and open one region's own texels with it — and
 * two of the four transposed at 90 **only**, under a comment that read *"spine-core
 * transposes a region's extent at 90 and not at 270 when it derives the UVs, so
 * the rectangle ON THE PAGE follows the same rule"*.
 *
 * The premise is true and the conclusion does not follow, because the two are
 * different quantities:
 *
 *   * what `TextureAtlas` transposes at 90 and not at 270 is `u2`/`v2`
 *     (spine-core 4.3.13, `dist/TextureAtlas.js:162-171`) — so at 270 those two
 *     numbers do describe a rectangle the page does not have;
 *   * but `MeshAttachment.computeUVs` (`dist/attachments/MeshAttachment.js:118-162`)
 *     never reads `u2`/`v2` for an atlas region. It branches on `degrees` and
 *     derives the span from `originalWidth`/`originalHeight`, transposed at 90
 *     **and** at 270 alike. That is the routine that says where a region's texels
 *     are, and `extractRegion` in `../pixels.ts` is its inverse.
 *
 * ⚠️ The consequence was not confined to a printed number, which is what the
 * card assumed. A19 opens a shared page and scans one region's own rectangle for
 * a transparent texel: at 270 it scanned `width x height` where the drawing
 * occupies `height x width`, ran off the part into the transparent gutter, found
 * its texel there and **named nothing**. Two fully opaque parts on one turned
 * page — the exact defect A19 exists for — were measured green at `rotate: 270`
 * and red at 0, 90 and 180.
 *
 * Structurally typed rather than taking `AtlasRegion`, because two of the four
 * callers hold spine-core's `TextureAtlasRegion` instead and this file
 * deliberately does not link the runtime.
 */
export function pageFootprint(region: { width: number; height: number; degrees: number }): {
  width: number;
  height: number;
} {
  const turned = region.degrees === 90 || region.degrees === 270;
  return turned
    ? { width: region.height, height: region.width }
    : { width: region.width, height: region.height };
}

/**
 * The region an attachment draws under a name, and the page it sits on —
 * `TextureAtlas.findRegion` and `region.page`, as the loader resolves a
 * region, a mesh and each frame of a series (issue #967).
 *
 * The FIRST region of that name in file order: an atlas naming two regions
 * alike draws the first (measured through spine-core 4.3.13's loader, whose
 * attachment drew the first of two regions named `seq`, and whose `index:`
 * lines did not enter the lookup — a series' frame is found by its NAME,
 * `frameRegionName` in [`src/core/uvs.ts`](../../core/uvs.ts)). The name is matched
 * exactly as `parseAtlasText` keeps it, the raw line: a region line `art `
 * is not found as `art`, as the runtime does not find it.
 *
 * Returned as a function over the parsed atlas so the core — which reads no
 * file and links nothing — takes it as an input (`UvLookup`); the page UVs
 * themselves are the core's (`regionPageUvs`, `computeUvs`), measured there.
 */
export function atlasRegionLookup(parsed: ParsedAtlas): (name: string) => { page: AtlasPage; region: AtlasRegion } | null {
  const first = new Map<string, { page: AtlasPage; region: AtlasRegion }>();
  for (const page of parsed.pages) {
    for (const region of page.regions) if (!first.has(region.name)) first.set(region.name, { page, region });
  }
  return (name) => first.get(name) ?? null;
}
