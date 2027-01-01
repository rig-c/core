import { type AtlasPage, type ParsedAtlas } from '../atlas/reader.ts';
import { type Plate, readPlate } from '../../tools/plate.ts';
import { resolveWrittenPath } from '../written_path.ts';
import { existsSync } from 'node:fs';
import { atlasFields, type Entry, geometryRefusal, PAGE_FIELDS_WRITTEN, REGION_PLACEMENT_KEYS, ROTATE_VALUES } from './atlas-fields.ts';

/** Why a page field is refused, or null when the repacked atlas states the same thing. */
function pageFieldRefusal(page: AtlasPage, entry: Entry): string | null {
  const value = entry.values.join(', ');
  if (entry.key === 'size') return null;
  if (entry.key === 'scale') {
    return Number(entry.values[0]) === 1
      ? null
      : `page "${page.name}" states scale: ${value} — its texels are coarser than the drawings the skeleton sizes, and rigc's packer writes every page at scale 1, so the repacked atlas would state that they are not; the format's scale line has no spelling in a rigc pack`;
  }
  if (entry.key === 'pma') {
    return entry.values[0] === 'false'
      ? null
      : `page "${page.name}" states pma: ${value} — its texels are premultiplied by alpha, and rigc's packer writes pma: false, so the same bytes on a repacked page would be read as straight colour and blended differently`;
  }
  const written = Object.hasOwn(PAGE_FIELDS_WRITTEN, entry.key) ? PAGE_FIELDS_WRITTEN[entry.key] : undefined;
  if (written !== undefined && written === value) return null;
  return written !== undefined
    ? `page "${page.name}" states ${entry.key}: ${value}, and rigc's packer writes ${entry.key}: ${written} — the repacked atlas would state another ${entry.key}`
    : `page "${page.name}" states ${entry.key}: ${value}, a line rigc's packer does not write — the repacked atlas would drop it`;
}

/** Why a region field is refused, or null when it is placement the pack owns. */
function regionFieldRefusal(page: AtlasPage, name: string, entry: Entry): string | null {
  const value = entry.values.join(', ');
  if (entry.key === 'rotate') {
    return ROTATE_VALUES.has(entry.values[0] ?? '')
      ? null
      : `region "${name}" on page "${page.name}" states rotate: ${value}, which is not one of true, false, 0, 90, 180, 270 — the turns the lift is measured at`;
  }
  if (REGION_PLACEMENT_KEYS.has(entry.key)) return null;
  if (entry.key === 'index') {
    return `region "${name}" on page "${page.name}" states index: ${value} — a frame of a numbered series, and rigc's packer writes no index line, so the repacked atlas would drop which frame it is`;
  }
  return `region "${name}" on page "${page.name}" states ${entry.key}: ${value}, a line rigc's packer does not write${entry.key === 'split' || entry.key === 'pad' ? ' (a nine-patch region)' : ''} — the repacked atlas would drop it`;
}

/**
 * Why a region name cannot be the file a lifted part is written to, or null.
 * The part is `<lift>/<name>.png`, which is the `image` `ingest --art loose`
 * names for the attachment that draws the region, so the name is a relative
 * path below the lift directory and nothing else.
 */
function nameRefusal(raw: string, page: AtlasPage): string | null {
  const name = raw.trim();
  if (raw !== name) return `region ${JSON.stringify(raw)} on page "${page.name}" carries whitespace around its name, which the runtime keeps and an attachment's path does not`;
  const segments = name.split('/');
  if (name.includes('\\') || name.startsWith('/') || segments.some((s) => s === '' || s === '.' || s === '..')) {
    return `region "${name}" on page "${page.name}" is not a relative file name below the lift directory (an empty, "." or ".." segment, a leading "/" or a "\\"), so its part has no file to be written to`;
  }
  return null;
}

/** A page of an input atlas: where its PNG is, and the texels — `null` where the refusal says why. */
export interface InputPage {
  page: AtlasPage;
  path: string;
  plate: Plate | null;
}

/**
 * Every reason this atlas cannot be lifted exactly, in file order — empty when
 * it can — and the pages it read. `atlasDir` is the directory page names
 * resolve against. Reads every page PNG once (a missing one is a refusal), so
 * the lift that follows reuses `pages`.
 */
export function atlasRefusals(parsed: ParsedAtlas, atlasDir: string): { refusals: string[]; pages: InputPage[] } {
  const refusals: string[] = [];
  if (parsed.regions.length === 0) refusals.push('the atlas names no region, so there is nothing to lift or pack');
  const pages: InputPage[] = [];
  const firstPage = new Map<string, string>();
  const folded = new Map<string, string>();
  for (const { page, fields, regions } of atlasFields(parsed)) {
    const path = resolveWrittenPath(atlasDir, page.name);
    let plate: Plate | null = null;
    if (!existsSync(path)) refusals.push(`page "${page.name}" is not on disk: nothing at ${path}`);
    else {
      plate = readPlate(path);
      if (plate.width !== page.width || plate.height !== page.height) {
        refusals.push(
          `page "${page.name}" declares size ${page.width}x${page.height} and ${path} is ${plate.width}x${plate.height} — ` +
            'the atlas addresses its regions on the declared grid, so the lift would read other texels',
        );
      }
    }
    pages.push({ page, path, plate });
    for (const entry of fields) {
      const why = pageFieldRefusal(page, entry);
      if (why !== null) refusals.push(why);
    }
    regions.forEach(({ raw, fields: regionFields }, k) => {
      const region = page.regions[k];
      const name = raw.trim();
      const unsafe = nameRefusal(raw, page);
      if (unsafe !== null) refusals.push(unsafe);
      const before = firstPage.get(name);
      if (before !== undefined) {
        refusals.push(`region "${name}" is named twice — on page "${before}" and on page "${page.name}" — so one part per name cannot carry both`);
      } else {
        firstPage.set(name, page.name);
        const lower = name.toLowerCase();
        const other = folded.get(lower);
        if (other !== undefined) {
          refusals.push(`regions "${other}" and "${name}" differ only in case, and a case-insensitive file system writes their two parts to one file`);
        } else folded.set(lower, name);
      }
      for (const entry of regionFields) {
        const why = regionFieldRefusal(page, name, entry);
        if (why !== null) refusals.push(why);
      }
      const geometry = geometryRefusal(page, region);
      if (geometry !== null) refusals.push(geometry);
    });
  }
  return { refusals, pages };
}
