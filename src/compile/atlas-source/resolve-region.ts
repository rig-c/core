import { existsSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { pageFootprint } from '../../atlas.ts';
import { f32 } from '../../core/float32.ts';
import { CompileError } from '../../errors.ts';
import { nearMisses } from '../../keys.ts';
import { readPngInfo } from '../../png.ts';
import type { CompiledImage } from '../../types.ts';
import type { AtlasSource } from './read-pack.ts';

/**
 * One part resolved out of a region of a pre-packed atlas — CLI `--atlas-in`.
 *
 * ## What comes from where
 *
 * The join key is the region NAME, which rigc already equates with the PNG
 * basename everywhere else (`addImage`), so a rig spec written against loose
 * parts resolves against a pack of the same parts with no edit. The geometry —
 * `x`/`y`/`width`/`height`/`offsets`/`rotate` — is the atlas's, read rather than
 * invented, and `width`/`height` on the resulting image are the region's
 * `originalWidth`/`originalHeight` **divided by the page's `scale:`**: the
 * UNTRIMMED drawing at its own size, which is what an attachment's width and
 * height mean and therefore what every downstream measurement in this file
 * already expects.
 *
 * ## 🚨 Why the `scale:` divide is not a refinement (issue #267)
 *
 * A region's `originalWidth/Height` are in the PAGE's texels, and a page that
 * declares `scale: 0.5` holds texels half the size of the drawings it was packed
 * from — the field says so in as many words, and `atlasScales`
 * ([`src/render.ts`](../../render.ts)) already reported it. An attachment's `width` is
 * in world units, and `SkeletonJson` reads it straight out of the JSON
 * (`region.width = map.width * scale`) with the atlas nowhere in the expression,
 * so nothing downstream of rigc will ever undo a scale rigc failed to apply.
 * Taking the texel count as the world size therefore produced a valid skeleton
 * drawn at half size, green, with nothing in the report saying so — and NINE of
 * the ten atlases in the example corpus declare a `scale:`, because an editor
 * pack is routinely coarser than its art.
 *
 * ⚠️ **The divide recovers the drawing to within the pack's own quantisation, not
 * exactly.** The packer wrote `round(drawing x scale)`, so a region 373 texels
 * wide at `scale: 0.5` is consistent with a 745- and a 746-pixel drawing and the
 * pack does not say which. `originalWidth / scale` is the midpoint of that
 * interval — the unbiased estimate — and it is off by at most `0.5 / scale`
 * source pixels (one pixel at `scale: 0.5`). That residual is information the
 * pack destroyed; the only way to be exact is to be handed the loose art, which
 * is the default route. What the divide removes is the factor-of-two error.
 *
 * ## Refusals, and why none of them can be a warning
 *
 *   * a name the atlas does not carry — the attachment would resolve to no
 *     region, `AtlasAttachmentLoader` returns null and the part silently does
 *     not draw. Refused with the near misses, because the commonest cause is one
 *     character;
 *   * a page the atlas names and the disk does not have — the same silence, one
 *     step further along;
 *   * a rectangle that runs off its page — `region.x + width > page.width` makes
 *     `u2 > 1`, which samples whatever the wrap mode does and is never what the
 *     pack meant. A16-style validity, caught at the point the number is read;
 *   * non-finite bounds or offsets — the runtime would sample with invalid UVs;
 *   * an untrimmed size that is not positive and finite after float32 rounding —
 *     the drawing would collapse or its dimension would serialize as null.
 */
export function resolveFromAtlas(
  relPath: string,
  region: string,
  isBase: boolean,
  outDir: string,
  atlas: AtlasSource,
): CompiledImage {
  const found = atlas.byName.get(region);
  if (!found) {
    const near = nearMisses(region, atlas.byName.keys());
    const known = [...atlas.byName.keys()].sort();
    throw new CompileError(
      `image "${relPath}" resolves to region "${region}", which the atlas at ${atlas.path} does not have. ` +
        (near.length ? `Did you mean ${near.map((n) => JSON.stringify(n)).join(', ')}? ` : '') +
        `The atlas declares ${known.length} region(s): ${known.join(', ')}`, 'CE_COMPILE_ATLAS_REGION_UNKNOWN',
    );
  }
  const absPath = resolve(atlas.dir, found.page.name);
  if (!existsSync(absPath)) {
    throw new CompileError(
      `region "${region}" sits on page "${found.page.name}" of ${atlas.path}, which is not on disk at ${absPath}`, 'CE_COMPILE_ATLAS_REGION_PAGE_MISSING',
    );
  }
  // The rectangle ON THE PAGE, which at a quarter turn is not the one `bounds:`
  // states — `pageFootprint` owns that derivation for every reader of it.
  const { width: rectW, height: rectH } = pageFootprint(found.region);
  if (
    found.region.x < 0 ||
    found.region.y < 0 ||
    found.region.x + rectW > found.page.width ||
    found.region.y + rectH > found.page.height
  ) {
    throw new CompileError(
      `region "${region}" is at ${found.region.x},${found.region.y} sized ${rectW}x${rectH} on a ` +
        `${found.page.width}x${found.page.height} page in ${atlas.path}; the rectangle runs off the page, so its ` +
        'UVs would leave the texture', 'CE_COMPILE_ATLAS_REGION_OUTSIDE_PAGE',
    );
  }
  const info = readPngInfo(absPath);
  const page = relative(outDir, absPath).split('\\').join('/');
  for (const field of ['x', 'y', 'width', 'height', 'offsetX', 'offsetY'] as const) {
    const value = found.region[field];
    if (!Number.isFinite(value)) {
      throw new CompileError(
        `region "${region}" on page "${found.page.name}" in ${atlas.path} has ${field}=${value}; its bounds and trim offsets must be finite texel values`,
        'CE_COMPILE_ATLAS_REGION_GEOMETRY_INVALID',
      );
    }
  }
  const scale = found.page.scale;
  // `f32` for the same reason every other emitted number takes it: 55 / 0.4 is
  // 137.49999999999997 in binary floating point, and the float it lands on is
  // 137.5 — a size is a number the artifact states rather than one it
  // accumulates. Even a positive finite scale can overflow or round to zero.
  const { originalWidth, originalHeight } = found.region;
  const width = f32(originalWidth / scale);
  const height = f32(originalHeight / scale);
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    throw new CompileError(
      `region "${region}" on page "${found.page.name}" in ${atlas.path} states an untrimmed size of ${originalWidth}x${originalHeight} texels at scale: ${scale}; ` +
        `the recovered drawing size rounds to ${width}x${height}, but both dimensions must be positive and finite in float32`,
      'CE_COMPILE_ATLAS_REGION_SIZE_UNREPRESENTABLE',
    );
  }
  const grid = atlas.grids.get(found.page.name);
  return {
    region,
    page,
    absPath,
    width,
    height,
    hasAlpha: info.hasAlpha,
    isBase,
    atlas: found.region,
    ...(scale === 1 ? {} : { atlasScale: scale }),
    ...(grid === undefined ? {} : { pageGrid: grid }),
  };
}
