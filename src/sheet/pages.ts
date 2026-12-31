import { SHEET_PADDING, SHEET_PAGE_SIZE, type SheetJsonFrameEntry, type SheetManifest, type SheetPackedPage } from './contract.ts';
import { frameGeometryFault, rgbaString } from './pixels.ts';

function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n >= 1 && (n & (n - 1)) === 0;
}

export function inspectPages(
  pages: ReadonlyArray<Pick<SheetPackedPage, 'image' | 'table' | 'plate' | 'json'>>,
  manifest: SheetManifest,
  faults: string[],
) {
  const padding = SHEET_PADDING;
  const maxEdge = SHEET_PAGE_SIZE;

  // Check each page's dimensions, metadata, chronological key order, cell bounds, non-overlap, and 2-px extrusion.
  const seenInTables = new Map<string, { pageIndex: number; entry: SheetJsonFrameEntry; canReconstruct: boolean }>();
  for (let p = 0; p < pages.length; p++) {
    const page = pages[p];
    const pw = page.plate.width;
    const ph = page.plate.height;
    const metaSize = page.json.meta?.size as unknown;
    if (
      typeof metaSize !== 'object' ||
      metaSize === null ||
      Array.isArray(metaSize) ||
      (metaSize as { w?: unknown }).w !== pw ||
      (metaSize as { h?: unknown }).h !== ph
    ) {
      faults.push(
        `page ${p} (${page.table}): meta.size is ${JSON.stringify(metaSize)}, required single size object {"w":${pw},"h":${ph}}`,
      );
    }
    if (page.json.meta?.image !== page.image) {
      faults.push(`page ${p} (${page.table}): meta.image is ${JSON.stringify(page.json.meta?.image)}, required ${JSON.stringify(page.image)}`);
    }
    if (pw > maxEdge || ph > maxEdge || pw < 1 || ph < 1) {
      faults.push(`page ${p} (${page.image}): size ${pw}x${ph} exceeds max edge ${maxEdge}`);
    }
    if (manifest.pageEdges === 'pot' && (!isPowerOfTwo(pw) || !isPowerOfTwo(ph))) {
      faults.push(`page ${p} (${page.image}): size ${pw}x${ph} is not a power of two under --page-edges pot`);
    }
    const wantRelated = pages.length > 1 ? pages.filter((_, i) => i !== p).map((other) => other.table) : undefined;
    if (JSON.stringify(page.json.meta?.related_multi_packs) !== JSON.stringify(wantRelated)) {
      faults.push(
        `page ${p} (${page.table}): meta.related_multi_packs is ${JSON.stringify(page.json.meta?.related_multi_packs)}, required ${JSON.stringify(wantRelated)}`,
      );
    }

    if (typeof page.json.frames !== 'object' || page.json.frames === null || Array.isArray(page.json.frames)) {
      faults.push(`page ${p} (${page.table}): frames is ${JSON.stringify(page.json.frames)}, required a frame key table`);
      continue;
    }
    const keys = Object.keys(page.json.frames);
    const summary = manifest.pages[p];
    if (!Object.hasOwn(manifest.pages, p) || summary == null) {
      faults.push(`manifest.pages[${p}] is missing or null, required page record for ${page.table}`);
    } else if (JSON.stringify(summary.frames) !== JSON.stringify(keys)) {
      faults.push(`manifest.pages[${p}].frames is ${JSON.stringify(summary.frames)}, required ${JSON.stringify(keys)} from ${page.table}`);
    }
    const animations = page.json.animations;
    const animKeys = animations?.[manifest.namespace];
    if (animations == null || !Object.hasOwn(animations, manifest.namespace) || !Array.isArray(animKeys)) {
      const found = animations != null && Object.hasOwn(animations, manifest.namespace) ? JSON.stringify(animKeys) : 'missing own key';
      faults.push(`page ${p} (${page.table}): animations[${JSON.stringify(manifest.namespace)}] is ${found}, required own frame key array`);
    } else if (JSON.stringify(keys) !== JSON.stringify(animKeys)) {
      faults.push(
        `page ${p} (${page.table}): animations[${JSON.stringify(manifest.namespace)}] lists [${animKeys.join(', ')}], which differs from frames keys [${keys.join(', ')}]`,
      );
    }
    const indices = keys.map((k) => {
      const m = /\/f(\d+)$/.exec(k);
      return m === null ? -1 : Number(m[1]);
    });
    for (let i = 1; i < indices.length; i++) {
      if (indices[i] <= indices[i - 1]) {
        faults.push(
          `page ${p} (${page.table}): frame keys out of chronological order at ${JSON.stringify(keys[i - 1])} -> ${JSON.stringify(keys[i])}`,
        );
      }
    }

    const placedOnPage: Array<{ key: string; x: number; y: number; w: number; h: number }> = [];
    for (const key of keys) {
      const entry = page.json.frames[key];
      if (entry == null) {
        faults.push(`page ${p} (${page.table}) frame ${JSON.stringify(key)} is ${entry}, required a frame record`);
        continue;
      }
      if (seenInTables.has(key)) {
        faults.push(`frame ${JSON.stringify(key)} appears on both page ${seenInTables.get(key)!.pageIndex} and page ${p}`);
      }
      const record = { pageIndex: p, entry, canReconstruct: false };
      seenInTables.set(key, record);
      const geometry = frameGeometryFault(entry);
      if (geometry !== undefined) {
        faults.push(`page ${p} (${page.table}) frame ${JSON.stringify(key)}: ${geometry}`);
        continue;
      }
      const { x, y, w, h } = entry.frame;
      if (x - padding < 0 || y - padding < 0 || x + w + padding > pw || y + h + padding > ph) {
        faults.push(
          `page ${p} (${page.image}) frame ${JSON.stringify(key)}: padded cell [${x - padding}, ${y - padding}, ${w + 2 * padding}, ${h + 2 * padding}] lies outside ${pw}x${ph} page`,
        );
      } else {
        record.canReconstruct = true;
        // Verify 2-px clamped edge extrusion around the placed rectangle.
        let extrusionFault: string | null = null;
        for (let py = y - padding; py < y + h + padding && extrusionFault === null; py++) {
          for (let px = x - padding; px < x + w + padding; px++) {
            if (px >= x && px < x + w && py >= y && py < y + h) continue;
            const cx = Math.max(x, Math.min(x + w - 1, px));
            const cy = Math.max(y, Math.min(y + h - 1, py));
            const gotIdx = (py * pw + px) * 4;
            const wantIdx = (cy * pw + cx) * 4;
            if (
              page.plate.data[gotIdx] !== page.plate.data[wantIdx] ||
              page.plate.data[gotIdx + 1] !== page.plate.data[wantIdx + 1] ||
              page.plate.data[gotIdx + 2] !== page.plate.data[wantIdx + 2] ||
              page.plate.data[gotIdx + 3] !== page.plate.data[wantIdx + 3]
            ) {
              extrusionFault =
                `page ${p} (${page.image}) frame ${JSON.stringify(key)}: extruded gutter pixel (${px}, ${py}) is ` +
                `${rgbaString(page.plate.data, gotIdx)}, required clamped edge (${cx}, ${cy}) ${rgbaString(page.plate.data, wantIdx)}`;
              break;
            }
          }
        }
        if (extrusionFault !== null) faults.push(extrusionFault);
      }
      placedOnPage.push({ key, x, y, w, h });
    }

    // Check pairwise non-overlap of padded cells on this page.
    for (let i = 0; i < placedOnPage.length; i++) {
      const a = placedOnPage[i];
      const ax0 = a.x - padding;
      const ay0 = a.y - padding;
      const ax1 = a.x + a.w + padding;
      const ay1 = a.y + a.h + padding;
      for (let j = i + 1; j < placedOnPage.length; j++) {
        const b = placedOnPage[j];
        const bx0 = b.x - padding;
        const by0 = b.y - padding;
        const bx1 = b.x + b.w + padding;
        const by1 = b.y + b.h + padding;
        if (ax0 < bx1 && ax1 > bx0 && ay0 < by1 && ay1 > by0) {
          faults.push(
            `page ${p} (${page.image}): padded cells overlap between ${JSON.stringify(a.key)} ([${ax0},${ay0}..${ax1},${ay1}]) and ${JSON.stringify(b.key)} ([${bx0},${by0}..${bx1},${by1}])`,
          );
        }
      }
    }
  }
  return seenInTables;
}
