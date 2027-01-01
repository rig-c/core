import { basename } from 'node:path';
import { type AtlasRegion } from '../../atlas.ts';
import { CompileError } from '../../errors.ts';
import { nearMisses } from '../../keys.ts';
import { type ModelAtlasRect } from '../../model.ts';
import { type CompiledImage } from '../../types.ts';
import { type AttachmentContext } from '../attachment-context.ts';

/**
 * The compiled image an attachment's `image` names — or a refusal that names the
 * file and says what is actually wrong with it.
 *
 * 🚨 This exists because of what the four call sites used to do instead, which
 * was nothing (issue #555). `ctx.images.find(...)` returning `undefined` fell
 * through to the size branch, so an attachment that named a PNG rigc had not
 * atlased was refused with *a region needs width and height — give them, or give
 * an "image" and rigc will measure the PNG*: the remedy sentence handed to the
 * one author who had already done both halves of it. The two mesh generators
 * said `no compiled image for "x.png"`, which names the file and not the fault.
 *
 * ⭐ What the message may not do is guess at the spec. Every image a skin
 * attachment names is measured and atlased, one per file, so an attachment
 * standing in front of a region that does not exist is rigc having skipped a
 * measurement — the author cannot repair it by writing anything. Saying so is
 * the whole difference between a message that ends a session and one that starts
 * a bug report, and it is why this refusal reads as an invariant rather than as
 * advice. The near-miss list is `resolveFromAtlas`'s, for the case where the
 * spec did misspell a name in a way something upstream let through.
 */
export function atlasedImage(image: string, where: string, ctx: AttachmentContext): CompiledImage {
  const region = basename(image, '.png');
  const img = ctx.images.find((im) => im.region === region);
  if (img) return img;
  const near = nearMisses(region, ctx.images.map((im) => im.region));
  const built = ctx.images.map((im) => im.region).sort();
  throw new CompileError(
    `${where}: the image "${image}" was never added to the atlas, so there is no region "${region}" for this ` +
      'attachment to draw and no measurement of it to take a size from. Every image an attachment names is ' +
      'measured and atlased — one per file, whichever skin names it (issue #555) — so reaching this means rigc ' +
      'skipped one, not that the spec left anything out. ' +
      (near.length ? `The nearest region(s) built are ${near.map((n) => JSON.stringify(n)).join(', ')}. ` : '') +
      `The atlas holds ${built.length} region(s): ${built.join(', ')}`, 'CE_COMPILE_INTERNAL_IMAGE_NOT_ATLASED',
  );
}

/**
 * The atlas region this attachment resolves its art from — **one rule for every
 * attachment kind that has art**, which is region and mesh (the parser's own two
 * `getValue(map, "path", name)` sites, `:541` and `:570`).
 *
 * `path` defaults to the attachment's NAME, not to the placeholder, so a
 * placeholder called anything other than its PNG's basename resolves a region no
 * atlas has. Stating it is therefore not decoration: without it the loader
 * throws `Region not found in atlas`, which `A00_ROUNDTRIP_PARSE` reports in the
 * parser's own words.
 *
 * 🚨 The tree answered this in three different ways until issue #577, and
 * `docs/AUTHORING.md` §3.4 documented only one of them — *"rigc sets it for you
 * when the PNG basename differs from the placeholder"*. A region derived it, the
 * `contour` and `grid` generators derived it (one of them with a comment reading
 * "Same rule a region attachment follows"), and an authored mesh and the
 * `ring`/`ribbon` generators wrote `path` only when the spec stated one.
 * Measured on the probe rig: a region with `image: hair_short.png` under
 * placeholder `hair` gated green with `"path": "hair_short"`; the same image on
 * an authored mesh emitted no `path` and failed `A00_ROUNDTRIP_PARSE: threw:
 * Region not found in atlas: hair (attachment: hair)`. The asymmetry had already
 * been paid for by hand — `selftest.ts`'s own `TIMELINE_RIG` restates
 * `path: "block"` and `path: "marker"` on two authored meshes for no other
 * reason.
 *
 * ⭐ Deriving is the reading that was already written down, in the doc and in
 * two of the five emit sites. The alternative — document the asymmetry and
 * refuse a mesh whose basename differs without a `path` — was rejected because
 * it makes a hand-kept exception out of a rule the format applies to both kinds
 * through one line of parser, and it would have had to contradict §3.4 rather
 * than satisfy it.
 */
export function attachmentPath(att: { name?: string; path?: string; image?: string }, placeholder: string): string | undefined {
  if (att.path !== undefined) return att.path;
  if (att.image === undefined) return undefined;
  const region = basename(att.image, '.png');
  // Against the NAME the attachment will carry, because that is what `path`
  // defaults to — the stated `name`, else the placeholder (issue #796). Read
  // against the placeholder alone, an image named after a stated name would
  // restate it as `path`, a field the source never wrote.
  return region === (att.name ?? placeholder) ? undefined : region;
}

/**
 * The rectangle a region draws through, as the atlas states it — the six
 * fields `ModelAtlasRect` holds, copied, nothing derived.
 */
function atlasRectOf(region: AtlasRegion): ModelAtlasRect {
  return {
    width: region.width,
    height: region.height,
    offsetX: region.offsetX,
    offsetY: region.offsetY,
    originalWidth: region.originalWidth,
    originalHeight: region.originalHeight,
  };
}

/**
 * The rectangle an atlased image draws through: the pack's region under
 * `--atlas-in`, else the loose PNG as its own page, which is exactly the region
 * `buildAtlasText` writes for it — kept size and original size the PNG's,
 * offsets 0.
 */
export function imageAtlasRect(img: CompiledImage): ModelAtlasRect {
  if (img.atlas !== undefined) return atlasRectOf(img.atlas);
  return { width: img.width, height: img.height, offsetX: 0, offsetY: 0, originalWidth: img.width, originalHeight: img.height };
}

/**
 * The rectangle of the region named `name` in the build's one atlas source —
 * the `--atlas-in` pack when there is one, else the images atlased from loose
 * PNGs — or `null` when that source has no region of the name (issue #935).
 *
 * `null` is the build saying it has no source, never a guessed trim of 0: the
 * atlas this build emits is that same source, so the region is missing from it
 * too, and `A08_REGION_NAMES_MATCH_ATTACHMENTS` refuses the build by the name.
 */
export function regionAtlasRect(
  name: string,
  images: readonly CompiledImage[],
  atlasRegions: ReadonlyMap<string, { region: AtlasRegion }> | null,
): ModelAtlasRect | null {
  if (atlasRegions !== null) {
    const found = atlasRegions.get(name);
    return found === undefined ? null : atlasRectOf(found.region);
  }
  const img = images.find((im) => im.region === name);
  return img === undefined ? null : imageAtlasRect(img);
}
