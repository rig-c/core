import type { ModelVertices } from '../../model.ts';
import { blendDeform } from '../deform/arrays.ts';
import { deformAt } from '../deform/interpolate.ts';
import type { CompiledDocument } from '../index.ts';
import { attachmentRecord, type CoreAttachment } from '../index/attachments.ts';
import { shownAttachmentOf, type CoreShown } from '../index/view-cache.ts';
import { CORE_ALL_SKINS, lookupSkins, slotTimelinesApply } from '../skins.ts';
import type { AdditiveTimeline } from './catalogue.ts';
import type { CellProbe } from './samples.ts';

type AttachmentTimeline = Extract<AdditiveTimeline, { group: 'attachment' }>;

/** Match each part of the address independently: a name can itself contain a slash. */
function playsTimeline(slot: string, shown: CoreShown, t: AttachmentTimeline): boolean {
  const geometry = shown.record.geometry;
  if (geometry?.kind === 'linkedmesh') {
    return shown.record.timelines === true && geometry.skin === t.skin && geometry.slot === t.slot && geometry.source === t.attachment;
  }
  return shown.skin === t.skin && slot === t.slot && shown.placeholder === t.attachment;
}

/** The vertices a shown record's deform array is computed on: its own, or a linked mesh's source's. */
function deformVertices(doc: CompiledDocument, record: CoreAttachment): ModelVertices | null {
  const geometry = record.geometry;
  if (geometry === undefined) return null;
  const skin = geometry.kind === 'linkedmesh' ? doc.skins.find((candidate) => candidate.name === geometry.skin) : undefined;
  const source = geometry.kind === 'linkedmesh'
    ? (skin === undefined ? undefined : attachmentRecord(skin, geometry.slot, geometry.source)?.geometry)
    : geometry;
  return source !== undefined && source.kind !== 'region' && source.kind !== 'linkedmesh' ? source.vertices : null;
}

export function probeAttachment(probe: CellProbe, t: AttachmentTimeline): void {
  // The displaced pose shows nothing, and both timelines are gated on what a slot shows.
  if (probe.state === 'displaced') return;
  const { doc } = probe;
  for (const slot of doc.slots) {
    if (!slotTimelinesApply(doc, slot, probe.active)) continue;
    const shown = shownAttachmentOf(doc, slot, slot.setup, CORE_ALL_SKINS, lookupSkins);
    if (shown === null || 'conflict' in shown || !playsTimeline(slot.name, shown, t)) continue;
    if (t.word === 'sequence') {
      if (shown.record.sequenceCount !== undefined) probe.wrote = true;
      continue;
    }
    const vertices = deformVertices(doc, shown.record);
    if (vertices === null) continue;
    for (const time of probe.times) {
      const target = deformAt(vertices, t.keys, time);
      if (target === null) continue;
      // From no deform, the first blend writes the target; the second adds target minus setup.
      const once = blendDeform(vertices, null, target, 1, true);
      const twice = blendDeform(vertices, once, target, 1, true);
      const onceText = once.join(',');
      const twiceText = twice.join(',');
      probe.values.push({ field: `slot:${slot.name}.deform`, t: time, before: '[]', once: `[${onceText}]`, twice: `[${twiceText}]` });
      probe.wrote = true;
      probe.again ||= onceText !== twiceText;
    }
  }
}
