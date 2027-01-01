import { readEntry } from './entries.ts';
import type { AtlasPage, AtlasRegion, ParsedAtlas } from './types.ts';

/** `parseInt` with the runtime's own tolerance: a bad number reads as NaN there too. */
function int(text: string | undefined): number {
  // The runtime leaves the radix unset: 0x prefixes are interpreted as hex,
  // so forcing decimal silently changes where those regions sample the page.
  return parseInt(text ?? '');
}

/**
 * Read an atlas file's text into pages and regions.
 *
 * The format as the runtime reads it, field for field, and deliberately a dull
 * reader — every branch below states a reading `PKR01` holds against
 * `TextureAtlas`'s parse of the corpus. Two additions, both of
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
