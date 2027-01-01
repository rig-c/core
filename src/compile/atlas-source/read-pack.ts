import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pageGridSaid, pageGridSentence, parseAtlasText, type AtlasRegion, type ParsedAtlas } from '../../atlas.ts';
import { CompileError } from '../../errors.ts';
import { readPngHeader } from '../../png.ts';
import type { CompiledImage } from '../../types.ts';

/** A pre-packed atlas plus where it was read from, so messages can name it. */
export interface AtlasSource {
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
  // its texels decline to on the part that asks, using its `pageGrid` reading.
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
