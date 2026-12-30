/** Each page-region leaf a trim moves, `.pages[p].regions[j].<key>`, for the first region of `name` in a written document's `pages` — the four numbers MG01 and MG02 expect to move with the record's rectangle (issue #1016). */
export function pageTrimLeaves(doc: unknown, name: string): string[] {
  const pages = (doc as { pages?: Array<{ regions?: Array<{ name?: string }> }> }).pages ?? [];
  for (let p = 0; p < pages.length; p++) {
    const j = (pages[p].regions ?? []).findIndex((r) => r.name === name);
    if (j >= 0) return ['width', 'height', 'offsetX', 'offsetY'].map((k) => `.pages[${p}].regions[${j}].${k}`);
  }
  return [];
}

// ---------------------------------------------------------------------------
// the compiled model's atlas rectangles (issue #935, step 1g of #380)
// ---------------------------------------------------------------------------

/** The six fields of `ModelAtlasRect`, in its order — hand-written: the writer's list and this one drifting apart is the failure. */
export const ATLAS_RECT_KEYS = ['width', 'height', 'offsetX', 'offsetY', 'originalWidth', 'originalHeight'] as const;

/** A region's six numbers, as the atlas states them, in `ModelAtlasRect`'s order. */
export function rectOfRegion(region: { width: number; height: number; offsetX: number; offsetY: number; originalWidth: number; originalHeight: number }): string {
  return JSON.stringify(ATLAS_RECT_KEYS.map((k) => region[k]));
}

/** A document rectangle's six numbers in the same order, or `null` spelled out. */
export function rectOfRecord(rect: unknown): string {
  if (rect === null || typeof rect !== 'object') return String(rect);
  const r = rect as Record<string, unknown>;
  return JSON.stringify(ATLAS_RECT_KEYS.map((k) => r[k]));
}

/** Every leaf path at which two parsed JSON values differ, in document order. */
export function leafDifferences(a: unknown, b: unknown, at = ''): string[] {
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (Array.isArray(a) && Array.isArray(b)) {
    const out: string[] = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) out.push(...leafDifferences(a[i], b[i], `${at}[${i}]`));
    return out;
  }
  if (isObject(a) && isObject(b)) {
    const out: string[] = [];
    for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])]) out.push(...leafDifferences(a[key], b[key], `${at}.${key}`));
    return out;
  }
  return a === b ? [] : [at];
}

/** Every region record of a parsed document: `slot/placeholder`, the region name it resolves through, and the record. */
export function documentRegions(doc: unknown): Array<{ at: string; region: string; record: Record<string, unknown> }> {
  const out: Array<{ at: string; region: string; record: Record<string, unknown> }> = [];
  const skins = (doc as { skins?: Array<{ name: string; attachments: Record<string, Record<string, Record<string, unknown>>> }> }).skins ?? [];
  for (const skin of skins) {
    for (const [slot, table] of Object.entries(skin.attachments)) {
      for (const [placeholder, record] of Object.entries(table)) {
        if (record.kind !== 'region') continue;
        const region = (record.path as string | undefined) ?? (record.name as string | undefined) ?? placeholder;
        out.push({ at: `${skin.name}/${slot}/${placeholder}`, region, record });
      }
    }
  }
  return out;
}
