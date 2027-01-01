import type { CoreAttachmentTimeline } from '../core/deform/timelines.ts';
import { attachmentRecord } from '../core/index/attachments.ts';
import { CoreInputError } from '../core/index/schema.ts';
import type { CompiledDocument, CoreAttachment } from '../core/index.ts';
import type { SurveyMesh, SurveyRecord } from './types.ts';

const identityOf = ({ skin, slot, placeholder }: SurveyRecord): string => `${skin}/${slot}/${placeholder}`;
const hasSlash = ({ skin, slot, placeholder }: SurveyRecord): boolean =>
  skin.includes('/') || slot.includes('/') || placeholder.includes('/');

/** The core's posing identity joins these three names with slashes. */
function recordsByIdentity(skins: CompiledDocument['skins']): Map<string, SurveyRecord[]> {
  const records = new Map<string, SurveyRecord[]>();
  for (const skin of skins) {
    for (const [slot, table] of Object.entries(skin.attachments)) {
      for (const [placeholder, entry] of Object.entries(table)) {
        const kind = entry.geometry?.kind;
        // A linked mesh plays its source's identity. A region has no vertices to deform.
        if (kind === undefined || kind === 'linkedmesh' || kind === 'region') continue;
        const record = { skin: skin.name, slot, placeholder };
        if (!hasSlash(record)) continue;
        const key = identityOf(record);
        const matches = records.get(key);
        if (matches === undefined) records.set(key, [record]);
        else matches.push(record);
      }
    }
  }
  return records;
}

/** Record lookup and shared mesh handles for one model structure. */
export function modelRecords(doc: CompiledDocument, slotIndex: ReadonlyMap<string, number>) {
  const recordAt = (skin: string, slot: string, placeholder: string): CoreAttachment | undefined => {
    const holder = doc.skins.find((k) => k.name === skin);
    return holder === undefined ? undefined : attachmentRecord(holder, slot, placeholder);
  };
  /** The slots of every linked mesh that plays this record's timelines (the header's last rule). */
  const linkedSlots = (record: SurveyRecord): number[] => {
    const out: number[] = [];
    for (const skin of doc.skins) {
      for (const [slot, table] of Object.entries(skin.attachments)) {
        for (const entry of Object.values(table)) {
          const g = entry.geometry;
          if (g?.kind !== 'linkedmesh' || entry.timelines !== true) continue;
          if (g.skin !== record.skin || g.slot !== record.slot || g.source !== record.placeholder) continue;
          const at = slotIndex.get(slot);
          if (at !== undefined && !out.includes(at)) out.push(at);
        }
      }
    }
    return out;
  };
  const meshes = new Map<string, SurveyMesh>();
  let slashRecords: Map<string, SurveyRecord[]> | undefined;
  const meshOf = (t: CoreAttachmentTimeline): SurveyMesh | null => {
    const record = { skin: t.skin, slot: t.slot, placeholder: t.attachment };
    const key = identityOf(record);
    const entry = recordAt(record.skin, record.slot, record.placeholder);
    if (entry === undefined) throw new CoreInputError(`the deform timeline ${key} names no record of the model document`);
    if (hasSlash(record)) {
      // A distinct survey cache key alone would still leave the poser applying
      // a deform to the wrong record, even when that record has no timeline.
      slashRecords ??= recordsByIdentity(doc.skins);
      const other = slashRecords.get(key)?.find((r) =>
        r.skin !== record.skin || r.slot !== record.slot || r.placeholder !== record.placeholder);
      if (other !== undefined) {
        const describe = (r: SurveyRecord): string =>
          `skin ${JSON.stringify(r.skin)}, slot ${JSON.stringify(r.slot)}, attachment ${JSON.stringify(r.placeholder)}`;
        throw new CoreInputError(
          `the deform timeline at ${describe(record)} shares the core's deform identity ${JSON.stringify(key)} with ${describe(other)} — rename one record so the poser can distinguish them`,
        );
      }
    }
    const already = meshes.get(key);
    if (already !== undefined) return already;
    const g = entry.geometry;
    if (g?.kind !== 'mesh') return null;
    const mesh: SurveyMesh = {
      name: entry.name ?? t.attachment,
      triangles: g.triangles,
      worldVerticesLength: g.vertices.weighted ? 2 * g.vertices.bindings.length : g.vertices.xy.length,
      weighted: g.vertices.weighted,
      timelineSlots: linkedSlots(record),
      record,
    };
    meshes.set(key, mesh);
    return mesh;
  };
  return { recordAt, meshOf };
}
