import { basename, dirname, relative, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { readPngHeader, readPngInfo } from '../png.ts';
import { CompileError } from '../errors.ts';
import { f32 } from '../core/float32.ts';
import { nearMisses } from '../keys.ts';
import { type CompiledImage } from '../types.ts';
import { Plate, readPlate } from '../../tools/plate.ts';
import { extractRegion, pageFootprint, pageGridSaid, pageGridSentence, parseAtlasText, writeAtlasText, type AtlasRegion, type ParsedAtlas } from '../atlas.ts';

/**
 * `skeleton.images` — where the editor's import looks for the part images, as a
 * path from the skeleton file (issue #370).
 *
 * The editor reads a build with this field absent, shows every attachment
 * missing, and prints `Images path not found` on the way out, because nothing
 * told it where the parts are — and under `--copy-images` they are RIGHT BESIDE
 * `skeleton.json`, one PNG per part, named as the attachments are. So the field
 * states a fact about the build's own layout, the same fact the atlas's page
 * names already state, and it is derived the same way they are (`relative` from
 * `outDir`, POSIX separators — so two checkouts of one tree emit one file and
 * A18 holds). In precedence order:
 *
 *   1. `--copy-images` → the output directory itself, spelled from the skeleton's
 *      own point of view as `../<its basename>/`. The flag moved the pages next to
 *      the skeleton, and a declared path would be a claim about a layout the flag
 *      replaced — exactly as the flag rewrites the atlas's page names.
 *   2. A declared `skeleton.images` → verbatim. R1: a field the author wrote is
 *      emitted as written.
 *   3. Otherwise the relative path from `outDir` to the ONE directory the spec
 *      names every part PNG in — the rig's images directory, or the manifest's
 *      plates. `partDirs` is that set: read from the spec's own paths, so a
 *      `--atlas-in` build names the same directory its loose twin does (the pack
 *      changed the pixel source, not the rig) and the two skeletons stay
 *      byte-identical. Parts spread over more than one directory have no single
 *      path that is true of all of them, and a rig with no parts has nothing to
 *      point at: neither writes the field. An absence is a fact; a guess is not.
 *
 * ⚠️ Why `../build/` and never `./` for "this very directory": the editor was
 * measured (Spine 4.3.23, CLI import then export, issue #370). It resolves
 * `images` against the skeleton file's directory and re-anchors it to the project
 * on export — `./images` and `../parts/` both come back as a path to the same
 * directory with every part found — but it collapses `./` and `.` to no path at
 * all, after which the parts are found only if the project happens to be saved
 * beside the skeleton. Naming the directory says the same thing in the one
 * spelling the editor keeps.
 *
 * A trailing `/` throughout, as the format page's own example (`"./images/"`)
 * spells it, so `../build/` and `../parts/` read alike.
 */
export function skeletonImagesPath(
  declared: string | undefined,
  opts: { copyImages?: boolean },
  outDir: string,
  partDirs: Set<string>,
): string | undefined {
  // `outDir` named from inside itself. The filesystem root has no basename to
  // name it by; `./` is the only spelling left there, and nobody builds into `/`.
  const self = basename(outDir) === '' ? './' : `../${basename(outDir)}/`;
  if (opts.copyImages) return self;
  if (declared !== undefined) return declared;
  if (partDirs.size !== 1) return undefined;
  const [partsDir] = partDirs;
  const spelled = relativeImagesPath(outDir, partsDir);
  // `./` is the one spelling the editor collapses to nothing (see above), so
  // "the parts are in this very directory" is said the way the editor keeps.
  // That substitution is the ONLY thing this path does that a rig spec's own
  // `images` does not, which is why the rest of the spelling is one function.
  return spelled === './' ? self : spelled;
}

/**
 * An images directory spelled as a path from the directory of the file that
 * names it — the one convention this repository has for saying where the parts
 * are, in one function rather than in each of its callers (issue #595).
 *
 * Three rules, and each is load-bearing: POSIX separators, so two checkouts of
 * one tree emit one file and `A18` holds; a trailing `/`, as the format page's
 * own example (`"./images/"`) spells it; and `./` on a descendant, so the value
 * reads as a relative path rather than as a bare name.
 *
 * ⚠️ `./` for "the very directory the file is in" is returned rather than
 * decided here, because who reads the field differs. `skeletonImagesPath`
 * replaces it — the editor was measured collapsing a literal `./` to no path at
 * all (issue #370) — while a rig spec's own `images` is read by rigc, which
 * resolves `./` against the spec's own directory and finds the parts.
 *
 * Both callers pass two ABSOLUTE directories, and `relative` reads neither of
 * them off disk — which is what lets `cli.ts` spell a rig spec's `images` for
 * `ingest` here, rather than `src/ingest.ts` growing a notion of an output
 * directory it otherwise has none of.
 */
export function relativeImagesPath(from: string, to: string): string {
  const rel = relative(from, to).split('\\').join('/');
  if (rel === '') return './';
  return rel.startsWith('..') ? `${rel}/` : `./${rel}/`;
}

/**
 * One part = one page. No packer in this shape, so no PMA trap, no rotation, no
 * strip offsets. Region covers the page exactly => u2=v2=1.
 *
 * ⭐ The BODY of the emit moved to [`src/atlas.ts`](../atlas.ts) in issue #4, and
 * that is the whole point of the move: `--pack` writes a different arrangement
 * through the same `writeAtlasText`, so "the defaults change nothing" is a
 * property of one function rather than a promise made by two that look alike.
 * The two text-shape traps A07 checks (a region name is the RAW line; a blank
 * line closes a page block) live there now.
 *
 * Exported (rather than inlined into `compile`) so `--copy-images` can call it a
 * second time with `page` rewritten to the copies' filenames, after the copy
 * itself has happened — see [`src/emit.ts`](../emit.ts). Everything else about an
 * image (`region`, `width`, `height`) is unchanged by that rewrite; only where the
 * bytes live moved.
 */
export function buildAtlasText(images: CompiledImage[]): string {
  return writeAtlasText(
    images.map((img) => ({
      name: img.page,
      width: img.width,
      height: img.height,
      regions: [
        {
          name: img.region,
          x: 0,
          y: 0,
          width: img.width,
          height: img.height,
          offsetX: 0,
          offsetY: 0,
          originalWidth: img.width,
          originalHeight: img.height,
        },
      ],
    })),
  );
}

// ---------------------------------------------------------------------------
// where a part's pixels come from: a loose PNG, or a region of a packed atlas
// ---------------------------------------------------------------------------

/** One part resolved out of a loose PNG on disk — the default, and unchanged. */
export function fromLoosePng(
  relPath: string,
  absPath: string,
  region: string,
  isBase: boolean,
  outDir: string,
): CompiledImage {
  if (!existsSync(absPath)) {
    // Left to `readFileSync` this arrives as a raw ENOENT with a stack, which
    // is the tool telling an agent about its own internals instead of about
    // the rig. The validator's messages are the UI, and so are these.
    throw new CompileError(`image "${relPath}" is not on disk at ${absPath}`, 'CE_COMPILE_IMAGE_MISSING');
  }
  // A loose part IS a page of the atlas this route emits, so it is refused the
  // way a pack's page is (issue #732): by the one reader's sentence, as a
  // CompileError, rather than as that reader's throw with a stack under it.
  const header = readPngHeader(absPath);
  if (header.problem !== null) throw new CompileError(`image "${relPath}": ${header.problem}`, 'CE_COMPILE_IMAGE_PNG_INVALID');
  const info = header.info;
  // Page name is the PNG path *relative to the atlas file*, so the viewer
  // resolves it the way every Spine consumer does: against the atlas URL.
  // The PNGs are not copied: they pass through untouched, and the atlas points
  // at wherever they already live.
  const page = relative(outDir, absPath).split('\\').join('/');
  return { region, page, absPath, width: info.width, height: info.height, hasAlpha: info.hasAlpha, isBase };
}

/** A pre-packed atlas plus where it was read from, so messages can name it. */
interface AtlasSource {
  path: string;
  dir: string;
  parsed: ParsedAtlas;
  /** Trimmed region name -> the region, first occurrence wins (as `findRegion` does). */
  byName: Map<string, { region: AtlasRegion; page: ParsedAtlas['pages'][number] }>;
  /**
   * Page name -> what its file is against what the atlas declares, for every
   * page on disk whose PNG is not the declared size, in page order (issue #750).
   */
  grids: Map<string, NonNullable<CompiledImage['pageGrid']>>;
}

export function readAtlasIn(path: string): AtlasSource {
  if (!existsSync(path)) throw new CompileError(`--atlas-in names ${path}, which is not on disk`, 'CE_COMPILE_ATLAS_INPUT_MISSING');
  const parsed = parseAtlasText(readFileSync(path, 'utf8'));
  const byName = new Map<string, { region: AtlasRegion; page: ParsedAtlas['pages'][number] }>();
  for (const page of parsed.pages) {
    for (const region of page.regions) {
      const key = region.name.trim();
      // `TextureAtlas.findRegion` returns the FIRST match, so a sequence's later
      // indices are not separately addressable by name. Mirrored rather than
      // improved on: the runtime is what will resolve these at load time.
      if (!byName.has(key)) byName.set(key, { region, page });
    }
  }
  if (byName.size === 0) throw new CompileError(`--atlas-in ${path} declares no regions`, 'CE_COMPILE_ATLAS_INPUT_EMPTY');
  // 🔒 **What each page IS, where the pack is opened** (issue #732). Every page
  // the pack names reaches the gate — the atlas this build emits is the pack's
  // own text — so a page no reader can open is refused here, all of them in
  // one sentence, rather than one region at a time or at `A06` after the whole
  // compile. A page that is not on disk is left to the region that sits on it,
  // which already names it; saying so twice would be two refusals of one fact.
  //
  // 📐 **What each page MEASURES, read in the same pass and not refused here**
  // (issue #750). A page whose PNG is not the size the atlas declares is a
  // file every runtime still draws — the region mapping is a fraction of the
  // declared size — and the only readers it breaks are the ones that address
  // it in texels. Refusing it here would refuse every pack that has one,
  // including a pack of region attachments nothing reads a texel of, and on
  // `build` it would replace `A06`'s verdict with a compile error for the same
  // fact: `A06` already refuses the pack, names the ratio and prints the
  // `scale:` repair, before anything is written. So the page is RECORDED, as
  // `pageGridSentence` states it, and the readers that would take a figure off
  // its texels decline to on the part that asks (`partTexels` below).
  const unread: string[] = [];
  const grids: AtlasSource['grids'] = new Map();
  for (const page of parsed.pages) {
    const abs = resolve(dirname(path), page.name);
    if (!existsSync(abs)) continue;
    const { info, problem } = readPngHeader(abs);
    if (problem !== null) unread.push(`page "${page.name}": ${problem}`);
    if (info === null) continue;
    const sentence = pageGridSentence(page, info, page.regions);
    if (sentence !== null) grids.set(page.name, { said: pageGridSaid(page, info), sentence });
  }
  if (unread.length > 0) {
    throw new CompileError(
      `--atlas-in ${path}: ${unread.length} of its ${parsed.pages.length} page(s) cannot be read as PNG, and ` +
        `nothing was compiled against the pack — ${unread.join('; ')}`, 'CE_COMPILE_ATLAS_PAGES_UNREADABLE',
    );
  }
  return { path, dir: dirname(path), parsed, byName, grids };
}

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
 * ([`src/render.ts`](../render.ts)) already reported it. An attachment's `width` is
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
 * ## Three refusals, and why none of them can be a warning
 *
 *   * a name the atlas does not carry — the attachment would resolve to no
 *     region, `AtlasAttachmentLoader` returns null and the part silently does
 *     not draw. Refused with the near misses, because the commonest cause is one
 *     character;
 *   * a page the atlas names and the disk does not have — the same silence, one
 *     step further along;
 *   * a rectangle that runs off its page — `region.x + width > page.width` makes
 *     `u2 > 1`, which samples whatever the wrap mode does and is never what the
 *     pack meant. A16-style validity, caught at the point the number is read.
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
  const scale = found.page.scale;
  const grid = atlas.grids.get(found.page.name);
  return {
    region,
    page,
    absPath,
    // `f32` for the same reason every other emitted number takes it: 55 / 0.4 is
    // 137.49999999999997 in binary floating point, and the float it lands on is
    // 137.5 — a size is a number the artifact states rather than one it
    // accumulates.
    width: f32(found.region.originalWidth / scale),
    height: f32(found.region.originalHeight / scale),
    hasAlpha: info.hasAlpha,
    isBase,
    atlas: found.region,
    ...(scale === 1 ? {} : { atlasScale: scale }),
    ...(grid === undefined ? {} : { pageGrid: grid }),
  };
}

/**
 * A part's own pixel grid, wherever its bytes live.
 *
 * The only reader of pixels in the compiler is the contour generator, which
 * traces a part's alpha — and a part imported from a pack has no file of its
 * own, only a rectangle of somebody's page. `extractRegion` lifts the drawing
 * back out, so the generator sees the same grid either way and its output does
 * not depend on how the art was delivered.
 *
 * ⭐ *Either way* was not true for a pack that turns a region until issue #570:
 * `extractRegion` refused a `rotate: 90`, so how the art was delivered decided
 * whether a measurement could be taken at all — on a foreign pack, where turning
 * is the norm rather than the exception. It now lifts every rotation, measured
 * as `extractRegion` states (`PKR02` against the runtime's own sampling, `PK29`
 * against the packer's fixture), which is what makes the sentence above a
 * description rather than an aspiration.
 */
export function partPlate(img: CompiledImage): Plate {
  const page = readPlate(img.absPath);
  return img.atlas === undefined ? page : extractRegion(page, img.atlas);
}

/**
 * A part's alpha channel on its own grid — where the drawing is, and where it
 * is not.
 *
 * Two readers want exactly this and they used to be one inline loop and one
 * absence: the contour generator traces it, and `sampleMeshDepth` counts the
 * vertices whose depth came from outside it (issue #449). One function so the
 * two cannot come to mean different things by "the part draws here".
 */
export function plateAlpha(plate: Plate): Uint8Array {
  const alpha = new Uint8Array(plate.width * plate.height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = plate.data[i * 4 + 3];
  return alpha;
}
