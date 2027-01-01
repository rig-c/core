import type { RegionEntry, SkinEntryFacts } from '../assertions/facts/skin_entries.ts';
import type { ClipEnd, PolygonEntry, PolygonFacts } from '../assertions/facts/vertex_polygons.ts';
import { isObj, type Json } from '../assertions/values.ts';
import { polygonRunFindings } from './geometry-findings.ts';
import type { LoadedData } from './loaded-types.ts';

interface VertexRun {
  readonly name: string;
  readonly worldVerticesLength: number;
  readonly bones: ArrayLike<number> | null;
  readonly vertices: ArrayLike<number>;
}

export type PolygonAttachment =
  | { kind: 'boundingbox' | 'clipping'; attachment: VertexRun }
  | { kind: 'path'; attachment: VertexRun & { readonly closed: boolean; readonly lengths: ArrayLike<number> } };

/**
 * The runtime's supply of `SkinEntryFacts` (issue #1025): every skin of the
 * loaded skeleton in the loaded order, and each skin's entries as
 * `getAttachments()` lists them — the same facts the selftest compares with
 * the model side's, order included.
 */
export function spineSkinEntries(data: LoadedData, regionOf: (attachment: object) => RegionEntry | null): SkinEntryFacts {
  const regionAttachments: RegionEntry[] = [];
  for (const skin of data.skins) {
    for (const entry of skin.getAttachments()) {
      const region = regionOf(entry.attachment);
      if (region !== null) regionAttachments.push(region);
    }
  }
  return { regionAttachments };
}

/**
 * A33 reads polygons in the loaded order and clip ends in the raw file's
 * order. The loader represents an absent end and a failed slot lookup alike.
 */
export function spinePolygonFacts(data: LoadedData, raw: Json | null, polygonOf: (attachment: object) => PolygonAttachment | null): PolygonFacts {
  const polygons: PolygonEntry[] = [];
  const rawSkins: unknown[] = Array.isArray(raw?.skins) ? raw.skins : [];
  for (const [skinIndex, skin] of data.skins.entries()) {
    for (const entry of skin.getAttachments()) {
      const polygon = polygonOf(entry.attachment);
      if (polygon === null) continue;
      const { attachment, kind } = polygon;
      const label = kind === 'boundingbox' ? 'bounding box' : kind === 'clipping' ? 'clipping attachment' : 'path';
      const what = `${label} "${attachment.name}"`;
      const encoding = polygonRunFindings(what, attachment, data.bones.length);
      if (encoding.length === 0 && attachment.worldVerticesLength >= 6) {
        // The runtime loads skins in file order. Own-key lookup keeps a
        // placeholder named "constructor" from resolving to an inherited key.
        const slot = data.slots[entry.slotIndex].name;
        const rawAttachment = own(own(own(rawSkins[skinIndex], 'attachments'), slot), entry.placeholder);
        const finding = rawPolygonFinding(what, attachment.worldVerticesLength / 2, rawAttachment);
        if (finding !== undefined) encoding.push(finding);
      }
      polygons.push({
        what,
        worldVerticesLength: attachment.worldVerticesLength,
        path: kind === 'path' ? { closed: polygon.attachment.closed, lengths: Array.from(polygon.attachment.lengths) } : null,
        encoding,
      });
    }
  }
  const clipEnds: ClipEnd[] = [];
  if (raw && Array.isArray(raw.skins)) {
    for (const skin of raw.skins as unknown[]) {
      if (!isObj(skin) || !isObj(skin.attachments)) continue;
      for (const [slotName, perSlot] of Object.entries(skin.attachments as Json)) {
        if (!isObj(perSlot)) continue;
        for (const [placeholder, att] of Object.entries(perSlot)) {
          if (!isObj(att) || att.type !== 'clipping' || att.end === undefined) continue;
          clipEnds.push({ placeholder, slot: slotName, end: att.end });
        }
      }
    }
  }
  return { polygons, clipEnds, slots: data.slots.map((slot) => slot.name) };
}

function own(value: unknown, key: string): unknown {
  return isObj(value) && Object.hasOwn(value, key) ? value[key] : undefined;
}

function rawPolygonFinding(what: string, count: number, raw: unknown): string | undefined {
  if (!isObj(raw)) return;
  if (raw.vertexCount !== count) {
    return `${what} states vertexCount ${JSON.stringify(raw.vertexCount)} but loaded ${count} vertices; expected the declared integer count`;
  }
  if (!Array.isArray(raw.vertices)) return `${what} vertices is not an array; expected an array of numbers`;
  const values: unknown[] = raw.vertices;
  const index = values.findIndex((value) => typeof value !== 'number');
  if (index !== -1) {
    return `${what} vertices[${index}] is ${JSON.stringify(values[index])}; expected a number`;
  }
}
