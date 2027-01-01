import { type AtlasPage, type AtlasRegion, pageFootprint, type ParsedAtlas, readEntry } from '../atlas/reader.ts';

/** One `key: values` line, as `readEntry` reads it. */
export interface Entry {
  key: string;
  values: string[];
}

/** One page's field lines and its regions' — the keys `parseAtlasText` drops included. */
interface PageFields {
  page: AtlasPage;
  fields: Entry[];
  regions: Array<{ raw: string; fields: Entry[] }>;
}

/**
 * Every page's and every region's field lines, walked the way `parseAtlasText`
 * walks them — from each page's name line, entries until one that is not, then
 * a region per name line until a blank line — with its `readEntry`. Held to
 * the parse: a page whose walked regions are not the parsed ones, by count and
 * raw name, is an internal error rather than a reading.
 */
export function atlasFields(parsed: ParsedAtlas): PageFields[] {
  const { lines } = parsed;
  const at = (i: number): string | null => (i < lines.length ? lines[i] : null);
  return parsed.pages.map((page) => {
    let i = page.nameLine + 1;
    const fields: Entry[] = [];
    for (let e = readEntry(at(i)); e !== null; e = readEntry(at(++i))) fields.push(e);
    const regions: PageFields['regions'] = [];
    for (;;) {
      const line = at(i);
      if (line === null || line.trim().length === 0) break;
      const regionFields: Entry[] = [];
      for (let e = readEntry(at(++i)); e !== null; e = readEntry(at(++i))) regionFields.push(e);
      regions.push({ raw: line, fields: regionFields });
    }
    const walked = regions.map((r) => r.raw).join('\n');
    if (regions.length !== page.regions.length || walked !== page.regions.map((r) => r.name).join('\n')) {
      throw new Error(`internal: page "${page.name}" walked ${regions.length} region(s) and parsed ${page.regions.length}`);
    }
    return { page, fields, regions };
  });
}

/** What `writeAtlasText` states on every page, beside `size`: a page stating these and nothing else is one rigc's packer could have written. */
export const PAGE_FIELDS_WRITTEN: Readonly<Record<string, string>> = { filter: 'Linear, Linear', pma: 'false' };

/** The region keys whose values are placement or the drawing's own size — the pack's to change. */
export const REGION_PLACEMENT_KEYS = new Set(['bounds', 'xy', 'size', 'offsets', 'offset', 'orig', 'rotate']);

/** The `rotate:` values the format defines, and the reading `extractRegion` gives each. */
export const ROTATE_VALUES = new Set(['true', 'false', '0', '90', '180', '270']);

/** Why a region's rectangle cannot be lifted off `plate` exactly, or null. */
export function geometryRefusal(page: AtlasPage, region: AtlasRegion): string | null {
  const name = region.name.trim();
  const foot = pageFootprint(region);
  const where = `region "${name}" on page "${page.name}"`;
  if (region.width <= 0 || region.height <= 0) return `${where} keeps no texel: bounds ${region.width}x${region.height}`;
  if (region.x < 0 || region.y < 0 || region.x + foot.width > page.width || region.y + foot.height > page.height) {
    return (
      `${where} occupies ${foot.width}x${foot.height} at ${region.x},${region.y}, which leaves the ${page.width}x${page.height} page ` +
      `(right edge ${region.x + foot.width}, bottom edge ${region.y + foot.height}) — the lift would read texels the page does not have`
    );
  }
  if (region.offsetX < 0 || region.offsetY < 0 || region.offsetX + region.width > region.originalWidth || region.offsetY + region.height > region.originalHeight) {
    return (
      `${where} keeps ${region.width}x${region.height} at offset ${region.offsetX},${region.offsetY} of a ${region.originalWidth}x${region.originalHeight} drawing, ` +
      'which does not fit inside it — the lifted part would lose the texels that fall outside'
    );
  }
  return null;
}
