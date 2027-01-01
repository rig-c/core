import { type ParsedAtlas } from '../atlas/reader.ts';

/** A JSON path as the skeleton spells it: `skeleton.x`, `bones[3].rotation`, `skins[0].attachments["a b"]`. */
function pathOf(parent: string, key: string | number): string {
  if (typeof key === 'number') return `${parent}[${key}]`;
  const plain = /^[A-Za-z_$][\w$-]*$/.test(key);
  return parent === '' ? (plain ? key : `[${JSON.stringify(key)}]`) : plain ? `${parent}.${key}` : `${parent}[${JSON.stringify(key)}]`;
}

/** A value for a difference line, short. */
function shown(value: unknown): string {
  const text = typeof value === 'number' && !Number.isFinite(value) ? String(value) : JSON.stringify(value) ?? String(value);
  return text.length > 80 ? `${text.slice(0, 77)}...` : text;
}

/**
 * Where two parsed skeletons differ, as `path: X in the input, Y in the
 * rebuild` lines — at most `limit` of them, and the total. Objects by key
 * (a key one side lacks is a difference, and so is the same keys in another
 * order, because the order is in the bytes), arrays by index, numbers and
 * strings by value.
 */
export function skeletonDifferences(input: unknown, rebuilt: unknown, limit: number): { total: number; lines: string[] } {
  const lines: string[] = [];
  let total = 0;
  const note = (line: string): void => {
    total++;
    if (lines.length < limit) lines.push(line);
  };
  const walk = (a: unknown, b: unknown, path: string): void => {
    const at = path === '' ? 'the top level' : path;
    if (Array.isArray(a) && Array.isArray(b)) {
      for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const hasA = Object.hasOwn(a, i);
        const hasB = Object.hasOwn(b, i);
        if (hasA && !hasB) note(`${pathOf(path, i)}: ${shown(a[i])} in the input, absent from the rebuild`);
        else if (hasB && !hasA) note(`${pathOf(path, i)}: absent from the input, ${shown(b[i])} in the rebuild`);
        else if (i >= a.length || i >= b.length) note(`${pathOf(path, i)}: an empty position ${i >= a.length ? 'only in the rebuild' : 'only in the input'}`);
        else if (!hasA) continue;
        else walk(a[i], b[i], pathOf(path, i));
      }
      return;
    }
    if (isObject(a) && isObject(b)) {
      const keysA = Object.keys(a);
      const keysB = Object.keys(b);
      for (const key of keysA) {
        if (!Object.hasOwn(b, key)) note(`${pathOf(path, key)}: ${shown(a[key])} in the input, absent from the rebuild`);
        else walk(a[key], b[key], pathOf(path, key));
      }
      for (const key of keysB) if (!Object.hasOwn(a, key)) note(`${pathOf(path, key)}: absent from the input, ${shown(b[key])} in the rebuild`);
      const shared = keysA.filter((k) => Object.hasOwn(b, k));
      const sharedB = keysB.filter((k) => Object.hasOwn(a, k));
      if (shared.some((key, i) => key !== sharedB[i])) note(`${at}: keys in the order ${shown(shared)} in the input and ${shown(sharedB)} in the rebuild`);
      return;
    }
    if (a !== b && !Object.is(a, b)) note(`${at}: ${shown(a)} in the input, ${shown(b)} in the rebuild`);
  };
  walk(input, rebuilt, '');
  return { total, lines };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** The first line two texts differ on, 1-based, with both lines — for two skeletons whose values agree and whose bytes do not. */
export function firstLineApart(a: string, b: string): string {
  const la = a.split('\n');
  const lb = b.split('\n');
  for (let i = 0; i < Math.max(la.length, lb.length); i++) {
    if (la[i] !== lb[i]) return `line ${i + 1}: ${shown(la[i] ?? '(end of file)')} in the input, ${shown(lb[i] ?? '(end of file)')} in the rebuild`;
  }
  return 'no line differs';
}

/** The region fields the model document's `pages` and the parsed atlas both state, compared one by one. */
const DOCUMENT_REGION_FIELDS = ['x', 'y', 'width', 'height', 'offsetX', 'offsetY', 'originalWidth', 'originalHeight', 'degrees'] as const;

/**
 * Where the atlas disagrees with the `pages` of the model document `build`
 * wrote beside it — the record of where each region was placed, written with
 * the pair and only after the same gate. `null` when the document states no
 * `pages` array; otherwise the regions compared and every disagreement.
 */
export function documentDisagreements(pagesValue: unknown, parsed: ParsedAtlas): { regions: number; lines: string[] } | null {
  if (!Array.isArray(pagesValue)) return null;
  const lines: string[] = [];
  let regions = 0;
  if (pagesValue.length !== parsed.pages.length) lines.push(`the document states ${pagesValue.length} page(s) and the atlas ${parsed.pages.length}`);
  parsed.pages.forEach((page, p) => {
    if (p >= pagesValue.length) return; // The page count already names the gap.
    const docPage: unknown = pagesValue[p];
    if (!isObject(docPage)) {
      lines.push(`page ${p + 1} is "${page.name}" in the atlas and ${shown(docPage)} in the document; the document must state a page object`);
      return;
    }
    if (docPage.name !== page.name) lines.push(`page ${p + 1} is "${page.name}" in the atlas and ${shown(docPage.name)} in the document`);
    for (const key of ['width', 'height'] as const) {
      if (docPage[key] !== page[key]) lines.push(`page "${page.name}" ${key}: ${page[key]} in the atlas, ${shown(docPage[key])} in the document`);
    }
    if (!Array.isArray(docPage.regions)) {
      lines.push(`page "${page.name}" regions: ${shown(docPage.regions)} in the document; the document must state a region list`);
      return;
    }
    const docRegions = docPage.regions;
    if (docRegions.length !== page.regions.length) lines.push(`page "${page.name}" holds ${page.regions.length} region(s) in the atlas and ${docRegions.length} in the document`);
    page.regions.forEach((region, k) => {
      if (k >= docRegions.length) return; // The region count already names the gap.
      const name = region.name.trim();
      const docRegion: unknown = docRegions[k];
      if (!isObject(docRegion)) {
        lines.push(`page "${page.name}" region ${k + 1} is "${name}" in the atlas and ${shown(docRegion)} in the document; the document must state a region object`);
        return;
      }
      regions++;
      if (typeof docRegion.name !== 'string' || docRegion.name.trim() !== name) {
        lines.push(`page "${page.name}" region ${k + 1} is "${name}" in the atlas and ${shown(docRegion.name)} in the document`);
        return;
      }
      for (const field of DOCUMENT_REGION_FIELDS) {
        if (docRegion[field] !== region[field]) lines.push(`region "${name}" ${field}: ${region[field]} in the atlas, ${shown(docRegion[field])} in the document`);
      }
    });
  });
  return { regions, lines };
}
