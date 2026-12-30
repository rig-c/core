// ---------------------------------------------------------------------------
// reading
// ---------------------------------------------------------------------------

/** One region of a parsed atlas, in `TextureAtlasRegion`'s own field names. */
export interface AtlasRegion {
  /**
   * The region's name, exactly as `TextureAtlas` takes it: the raw line,
   * UNTRIMMED. Every consumer that joins on a name has to trim it itself, and
   * `regionKey` in [`src/render.ts`](../render.ts) is the precedent — a file
   * written with CRLF would otherwise name different regions from the same text.
   */
  name: string;
  /** Page-space left edge of the packed rectangle, x right from the page's left. */
  x: number;
  /** Page-space top edge, y DOWN from the page's top. */
  y: number;
  /**
   * The kept rectangle's width, in the DRAWING's orientation.
   *
   * ⚠️ Not the page footprint. At `rotate: 90` / `270` the rectangle on the page
   * is `height x width`; `TextureAtlas` transposes for `u2/v2` at 90 and not at
   * 270, which is a bug in the runtime and the reason every reader here derives
   * the rectangle rather than reading those two numbers. `pageFootprint` below
   * is that derivation, spelled once. This field is the atlas's own meaning of
   * `bounds`, untouched.
   */
  width: number;
  height: number;
  /** Trim offset from the drawing's LEFT edge. */
  offsetX: number;
  /** Trim offset from the drawing's BOTTOM edge — art space runs the other way. */
  offsetY: number;
  /** The untrimmed drawing's size: what an attachment's width/height means. */
  originalWidth: number;
  originalHeight: number;
  /** 0, 90, 180 or 270. A `rotate: true` line reads as 90, which is the format's older spelling. */
  degrees: number;
  /** Sequence index, or 0 for a region that is not part of one. */
  index: number;
}

/** One page of a parsed atlas, with the regions that sit on it. */
export interface AtlasPage {
  /** The page name, trimmed — the image path as seen from the atlas file. */
  name: string;
  /** Index into the text's line array of the line the name was read from. */
  nameLine: number;
  width: number;
  height: number;
  pma: boolean;
  /**
   * The page's `scale:` line — how much SMALLER these texels are than the
   * drawings they were packed from — or `1` when the page declares none.
   *
   * ⚠️ The second field on this interface that `TextureAtlas` does not have, and
   * for the same kind of reason as `nameLine`: the runtime drops `scale:` because
   * an attachment's size comes out of the skeleton JSON (`region.width =
   * map.width * scale` in `SkeletonJson`, no atlas involved), so a player never
   * needs it. An IMPORTER does. `--atlas-in` derives an attachment's size from
   * the region when the rig spec declares none, and the region's
   * `originalWidth/Height` are in the page's own texels — at `scale: 0.5` they
   * are half the drawing. Reading the line here is what lets the importer state
   * the drawing's size instead of the pack's (issue #267); dropping it is what
   * made an imported `scale: 0.5` pack halve every attachment in silence.
   *
   * `atlasScales` in [`src/render.ts`](../render.ts) reads the same field off the
   * raw text for the MAE report, and the selftest holds the two readers to the
   * same answer on every corpus atlas.
   */
  scale: number;
  regions: AtlasRegion[];
}

export interface ParsedAtlas {
  pages: AtlasPage[];
  /** Every region on every page, in file order — `TextureAtlas.regions`'s order. */
  regions: AtlasRegion[];
  /** The text split the way `TextureAtlas` splits it, for `rewritePageNames`. */
  lines: string[];
}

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
 * [`src/render.ts`](../render.ts) fences a substituted piece with it,
 * `resolveFromAtlas` in [`src/compile.ts`](../compile.ts) refuses a region that
 * runs off its page by it, and `A06` and `A19` in [`src/validate.ts`](../validate.ts)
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
 *     are, and `extractRegion` in `pixels.ts` is its inverse.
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
 * `TextureAtlasReader.readEntry`, to the value.
 *
 * Returns the number of values, 0 when the line is blank or carries no colon —
 * which is the signal the caller uses to decide "this is a name line, not a
 * field". Four values maximum, because that is where the runtime stops (`if (i
 * === 4) return 4`) and a fifth would silently mean something here that it does
 * not mean there.
 *
 * Exported for `src/repack.ts` (issue #1169), which reads the keys a page and a
 * region state — the ones this parser drops (`filter`, `format`, `repeat`,
 * `split`, `pad`) included — with this function rather than a second spelling
 * of the format, and holds what it walked to `parseAtlasText`'s regions.
 */
export function readEntry(line: string | null): { key: string; values: string[] } | null {
  if (line === null) return null;
  const trimmed = line.trim();
  if (trimmed.length === 0) return null;
  const colon = trimmed.indexOf(':');
  if (colon === -1) return null;
  const key = trimmed.slice(0, colon).trim();
  const values: string[] = [];
  let lastMatch = colon + 1;
  for (;;) {
    const comma = trimmed.indexOf(',', lastMatch);
    if (comma === -1) {
      values.push(trimmed.slice(lastMatch).trim());
      break;
    }
    values.push(trimmed.slice(lastMatch, comma).trim());
    lastMatch = comma + 1;
    if (values.length === 4) break;
  }
  return { key, values };
}

/** `parseInt` with the runtime's own tolerance: a bad number reads as NaN there too. */
function int(text: string | undefined): number {
  return parseInt(text ?? '', 10);
}

/**
 * Read an atlas file's text into pages and regions.
 *
 * The format as the runtime reads it, field for field, and deliberately a dull
 * reader — every branch below states a reading `PKR01` holds against
 * `TextureAtlas`'s parse of the corpus (see the header). Two additions, both of
 * them fields a PLAYER has no use for and an IMPORTER does: `nameLine`, which
 * `rewritePageNames` needs, and the page's `scale:`, which is what turns a
 * region's texels back into the drawing's own size (`AtlasPage.scale`).
 */
export function parseAtlasText(text: string): ParsedAtlas {
  const lines = text.split(/\r\n|\r|\n/);
  let at = 0;
  const readLine = (): string | null => (at >= lines.length ? null : lines[at++]);

  const pages: AtlasPage[] = [];
  const regions: AtlasRegion[] = [];

  let line = readLine();
  // Ignore empty lines before the first entry.
  while (line !== null && line.trim().length === 0) line = readLine();
  // Header entries, which the runtime silently ignores. A first line with no
  // colon IS the first page name and ends this loop without being consumed.
  while (line !== null && line.trim().length > 0 && readEntry(line) !== null) line = readLine();

  let page: AtlasPage | null = null;
  for (;;) {
    if (line === null) break;
    if (line.trim().length === 0) {
      page = null;
      line = readLine();
      continue;
    }
    if (!page) {
      page = { name: line.trim(), nameLine: at - 1, width: 0, height: 0, pma: false, scale: 1, regions: [] };
      for (;;) {
        line = readLine();
        const entry = readEntry(line);
        if (entry === null) break;
        if (entry.key === 'size') {
          page.width = int(entry.values[0]);
          page.height = int(entry.values[1]);
        } else if (entry.key === 'pma') {
          page.pma = entry.values[0] === 'true';
        } else if (entry.key === 'scale') {
          // The one key this reader takes that the runtime's `pageFields` does
          // not — see `AtlasPage.scale`. A value that is not a positive finite
          // number leaves the default of 1 rather than poisoning every size
          // derived from it: `scale: 0` would divide the pack into infinity, and
          // a page whose own scale line is unreadable is a page whose texels are
          // the only measurement left.
          const value = Number(entry.values[0]);
          if (Number.isFinite(value) && value > 0) page.scale = value;
        }
        // `format`, `filter` and `repeat` are read by the runtime into fields no
        // consumer here has; they pass through `rewritePageNames` untouched.
      }
      pages.push(page);
      continue;
    }
    const region: AtlasRegion = {
      name: line,
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      offsetX: 0,
      offsetY: 0,
      originalWidth: 0,
      originalHeight: 0,
      degrees: 0,
      index: 0,
    };
    for (;;) {
      line = readLine();
      const entry = readEntry(line);
      if (entry === null) break;
      switch (entry.key) {
        case 'xy':
          region.x = int(entry.values[0]);
          region.y = int(entry.values[1]);
          break;
        case 'size':
          region.width = int(entry.values[0]);
          region.height = int(entry.values[1]);
          break;
        case 'bounds':
          region.x = int(entry.values[0]);
          region.y = int(entry.values[1]);
          region.width = int(entry.values[2]);
          region.height = int(entry.values[3]);
          break;
        case 'offset':
          region.offsetX = int(entry.values[0]);
          region.offsetY = int(entry.values[1]);
          break;
        case 'orig':
          region.originalWidth = int(entry.values[0]);
          region.originalHeight = int(entry.values[1]);
          break;
        case 'offsets':
          region.offsetX = int(entry.values[0]);
          region.offsetY = int(entry.values[1]);
          region.originalWidth = int(entry.values[2]);
          region.originalHeight = int(entry.values[3]);
          break;
        case 'rotate':
          if (entry.values[0] === 'true') region.degrees = 90;
          else if (entry.values[0] !== 'false') region.degrees = int(entry.values[0]);
          break;
        case 'index':
          region.index = int(entry.values[0]);
          break;
        default:
          break; // an unknown field becomes names/values in the runtime; nothing here reads them
      }
    }
    // BOTH zero, not either: a region 40 wide and 0 tall keeps its declared zero.
    if (region.originalWidth === 0 && region.originalHeight === 0) {
      region.originalWidth = region.width;
      region.originalHeight = region.height;
    }
    page.regions.push(region);
    regions.push(region);
  }

  return { pages, regions, lines };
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
 * `frameRegionName` in [`src/core/uvs.ts`](../core/uvs.ts)). The name is matched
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

/**
 * The same atlas text with every page's name line replaced.
 *
 * This is how `--atlas-in` emits: the imported atlas passes through verbatim —
 * every field, every region, every page, in its own order — and only the page
 * NAMES move, because they are paths and the file has been re-anchored to a new
 * directory. Its blank lines are then put in rigc's own shape by
 * `canonicalAtlasShape` (issue #803); this function leaves them as they were. Rewriting by line index rather than by
 * re-serialising is the point: a re-serialiser would have to understand every
 * field it re-emits, and the ones it did not understand would quietly vanish
 * (`scale:` is the expensive example — [`atlasScales`](../render.ts) reports it, and
 * a pack that is coarser than its drawings would stop saying so).
 *
 * `rename` is handed the page's INDEX as well as its name, because a name is not
 * a key: nothing in the format forbids two pages spelling the same path, and a
 * caller that has already decided one new name per page (`copyAtlasPages` in
 * [`emit.ts`](../emit.ts) assigns the copies' filenames in page order) would then
 * hand both of them the first decision. The index is the page's identity here;
 * the name is data.
 */
export function rewritePageNames(parsed: ParsedAtlas, rename: (name: string, index: number) => string): string {
  const out = parsed.lines.slice();
  parsed.pages.forEach((page, index) => {
    out[page.nameLine] = rename(page.name, index);
  });
  return out.join('\n');
}

/**
 * The same atlas text in the whitespace shape `writeAtlasText` writes: no blank
 * line before the first entry, exactly one between two blocks, none after the
 * last, and one trailing newline. Every non-blank line is kept byte for byte and
 * in its own order — only blank lines are dropped or collapsed — so a text
 * already in that shape comes back unchanged.
 *
 * This is what `--atlas-in` re-emits (issue #803). A pack's blank lines are its
 * packer's, not its content: a 3.8-era packer begins every file with one, and
 * `A07_ATLAS_TEXT_SHAPE` — which checks the text rigc writes — refuses a blank
 * line before the first page block, two side by side, and one after the last
 * page block, each by its own sentence. What makes dropping them safe is what
 * they mean to the reader that owns the format: in `TextureAtlas` a run of
 * blank lines ends a page block exactly as one blank line does, and a run before
 * the first page is read as nothing. Measured through the runtime, `"\n" + text`, `"\n\n" + text`
 * and `text` load to the same pages and regions (`PKR63`, `PKR64`).
 *
 * ⚠️ One reading is NOT the same, and it moves toward rigc's: the runtime's
 * leading-blank loop (`while (line && …)`) stops on an empty string, so a file
 * that opens `"\n"` and then a header entry (`key: value` before the first page
 * name) reads the header as a page name there, while `parseAtlasText` — which the
 * compile took its geometry from — skips the blank and reads it as a header.
 * Emitting without the blank makes the file say to the runtime what rigc measured.
 *
 * A blank line is one the runtime reads as blank: `trim()` is empty. One that
 * carries only spaces is written as the empty line, because that is the blank
 * line's one spelling in `writeAtlasText`.
 */
export function canonicalAtlasShape(text: string): string {
  const out: string[] = [];
  for (const line of text.split(/\r\n|\r|\n/)) {
    if (line.trim().length > 0) out.push(line);
    else if (out.length > 0 && out[out.length - 1] !== '') out.push('');
  }
  while (out.length > 0 && out[out.length - 1] === '') out.pop();
  return out.length === 0 ? '' : `${out.join('\n')}\n`;
}
