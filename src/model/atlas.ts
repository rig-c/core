import { parseAtlasText } from '../atlas.ts';

// --- #1016 where each region sits on its page: begin ---
/**
 * One region of a page, as the document's `pages` section states it: the
 * region's name exactly as the atlas line spells it (untrimmed — the core finds
 * a region by that spelling, `../core/uvs.ts`), its rectangle's top-left `x`,
 * `y` on the page (y down) and `width`, `height` in the drawing's orientation,
 * the trim (`offsetX` from the drawing's left, `offsetY` from its bottom) and
 * the untrimmed size, its turn in `degrees`, and its `index:` field — every
 * number in the page's texels, exactly as `parseAtlasText` reads it.
 */
export interface ModelPageRegion {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
  originalWidth: number;
  originalHeight: number;
  degrees: number;
  index: number;
}

/**
 * One page: its name (a path from the directory `build` writes into, trimmed),
 * its `size`, its `pma` and `scale` (issue #1026), and its regions in file
 * order.
 *
 * `pma` and `scale` are present on every page `pagesOfAtlas` spells and on
 * every page a `rigc-compiled/3` document states; a `rigc-compiled/2`
 * document's pages carry neither, which is why they are optional here.
 */
export interface ModelPage {
  name: string;
  width: number;
  height: number;
  /** Whether the page's texels are premultiplied, as the runtime reads the page's `pma:` line (absent: false). */
  pma?: boolean;
  /**
   * The number the page's own `scale:` line states, or `null` where the page
   * has none. Not defaulted to the 1 a page without the line is read as: the
   * line is an importer's instruction ("these texels are this much smaller than
   * the drawings"), `check` reports a declared one (issue #171), and a default
   * would state a line the atlas does not have.
   */
  scale?: number | null;
  regions: ModelPageRegion[];
}

/** The fields of a page and of a region, in the order the document writes them — `readModel` mirrors both lists. */
export const MODEL_PAGE_FIELDS = ['name', 'width', 'height', 'pma', 'scale', 'regions'] as const;
export const MODEL_PAGE_REGION_FIELDS = ['name', 'x', 'y', 'width', 'height', 'offsetX', 'offsetY', 'originalWidth', 'originalHeight', 'degrees', 'index'] as const;

/**
 * The document's `pages` section (issue #1016): every page of `atlasText` and
 * every region on it, in file order, with the numbers the draw reads — where
 * each drawing sits, which `../core/uvs.ts` turns into page UVs. `atlasText`
 * is the atlas `build` writes beside the document, the one that run's gate
 * last read: after `--pack` the packed text, after `--copy-images` the text
 * with the copies' page names.
 *
 * ⭐ **Why it is a function of the written atlas rather than a model field.**
 * Issue #939 left the page, `x`, `y` and `rotate` out of `ModelAtlasRect`
 * because `--pack` moves them after `compile` returns and `--copy-images`
 * renames every page — a value the model held from `compile` would state a
 * place the written atlas does not have. The section is spelled from the
 * atlas text instead, so it moves exactly when that text does, and `build`
 * spells the document from the text it writes (`cli.ts`): the document a pack
 * writes is spelled from the packed text and gated by the packed pass, where
 * `A18` compares it with a second compile's document spelled from a second,
 * independent pack.
 *
 * 🔸 **What it leaves out.** The page's `format`, `filter` and `repeat`
 * lines: nothing that draws or checks reads them (the rasteriser samples one
 * way, `src/render.ts`'s header; the pose reads only the ratios the trimmed
 * and original sizes make, #939's decision 2). `pma` and `scale` were left out
 * with them until issue #1026: they are not placement either, but `A06` reads
 * `pma` and `check`'s texture note reads `scale:`, and the atlas was the only
 * place either was written. Every region of every page is written, drawn or
 * not: which regions a rig draws is the core's lookup rule (`../core/uvs.ts`,
 * *Which region, on which page*), and a writer choosing a subset would
 * restate it.
 */
export function pagesOfAtlas(atlasText: string): ModelPage[] {
  const parsed = parseAtlasText(atlasText);
  return parsed.pages.map((page) => ({
    name: page.name,
    width: page.width,
    height: page.height,
    pma: page.pma,
    scale: statedPageScale(parsed.lines, page.nameLine),
    regions: page.regions.map((r) => ({
      name: r.name,
      x: r.x,
      y: r.y,
      width: r.width,
      height: r.height,
      offsetX: r.offsetX,
      offsetY: r.offsetY,
      originalWidth: r.originalWidth,
      originalHeight: r.originalHeight,
      degrees: r.degrees,
      index: r.index,
    })),
  }));
}

/**
 * A `scale:` line, as `check` has always read one (`atlasScales` in
 * `src/render.ts` reads every such line in a text with this pattern): an
 * indented `scale:` entry and one number. Shared so the two readings — every
 * line of a text, and the lines of one page — cannot drift into two patterns.
 */
export const ATLAS_SCALE_LINE = /^[ \t]+scale:[ \t]*([0-9.eE+-]+)[ \t]*$/;

/**
 * The number a page's own `scale:` line states, or `null` (issue #1026). The
 * page's entries are the lines after its name up to the first line that is
 * blank or carries no colon — where `TextureAtlasReader` stops reading a page's
 * fields, and where `parseAtlasText` stops too. A line `ATLAS_SCALE_LINE`
 * matches and whose number is finite is the statement; the last one wins, as a
 * repeated entry does in `parseAtlasText`. Unlike `AtlasPage.scale`, nothing is
 * defaulted and a non-positive number is stated as written, because this is
 * the line `check` reports, not the ratio an importer divides by.
 */
function statedPageScale(lines: readonly string[], nameLine: number): number | null {
  let stated: number | null = null;
  for (let at = nameLine + 1; at < lines.length; at++) {
    const line = lines[at];
    const trimmed = line.trim();
    if (trimmed.length === 0 || !trimmed.includes(':')) break;
    const m = ATLAS_SCALE_LINE.exec(line);
    if (m === null) continue;
    const value = Number(m[1]);
    if (Number.isFinite(value)) stated = value;
  }
  return stated;
}
// --- #1016 where each region sits on its page: end ---
