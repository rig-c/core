import { CompileError } from '../../errors.ts';
import { type ModelAttachmentTimelines, type ModelKey, type SkinTable, type SkinTableEntry } from '../../model.ts';
import { type BoneTransform } from '../../transform.ts';
import { type CompileResult, type MotionAnimation, type MotionDeformTrack, type MotionSequenceTrack, type MotionSpec } from '../../types.ts';
import { deformGeometryOf } from '../deform-geometry.ts';
import { compileDeformTrack, compileSequenceTrack } from '../motion-tracks.ts';
import type { buildSlots } from '../slots.ts';

function resolveTimelineAttachment(
  skinTables: ReadonlyMap<string, SkinTable>,
  slotNames: ReadonlySet<string>,
  skinName: string,
  track: Pick<MotionDeformTrack, 'slot' | 'attachment'>,
  at: string,
): SkinTableEntry {
  const table = skinTables.get(skinName);
  if (!table) {
    throw new CompileError(
      `${at}: this rig emits no skin called "${skinName}" (it emits: ${[...skinTables.keys()].join(', ')})`, 'CE_COMPILE_ATTACHMENT_TIMELINE_SKIN_UNKNOWN',
    );
  }
  // The builder emits own keys, including placeholders named after properties of Object.prototype.
  const perSlot = Object.hasOwn(table, track.slot) ? table[track.slot] : undefined;
  if (!perSlot) {
    throw new CompileError(
      `${at}: skin "${skinName}" gives slot "${String(track.slot)}" no attachments` +
        (slotNames.has(track.slot) ? '' : ', and this rig does not declare that slot at all'), 'CE_COMPILE_ATTACHMENT_TIMELINE_SLOT_EMPTY',
    );
  }
  const attachment = Object.hasOwn(perSlot, track.attachment) ? perSlot[track.attachment] : undefined;
  if (!attachment) {
    throw new CompileError(
      `${at}: slot "${track.slot}" in skin "${skinName}" has no attachment "${String(track.attachment)}" ` +
        `(it has: ${Object.keys(perSlot).join(', ')})`, 'CE_COMPILE_ATTACHMENT_TIMELINE_ATTACHMENT_UNKNOWN',
    );
  }
  return attachment;
}

export function buildAttachmentTimelines(
  animName: string,
  anim: MotionAnimation,
  motion: MotionSpec,
  transforms: Map<string, BoneTransform>,
  slotNames: ReadonlySet<string>,
  { skinTables, attachmentDepths, attachmentSoftMasks }: Pick<ReturnType<typeof buildSlots>,
    'skinTables' | 'attachmentDepths' | 'attachmentSoftMasks'>,
  deformTransforms: CompileResult['deformTransforms'],
  refuseKeyOrder: Parameters<typeof compileDeformTrack>[0],
  includeKeyTimes: (keys: readonly ModelKey[]) => void,
) {
  // -- deform timelines: keyed on a skin/slot/attachment triple ----------
  // skin -> slot -> attachment -> its `deform` and `sequence` keys: the two
  // timelines an attachment can carry, which is why the last level exists.
  const deformTimelines = new Map<string, Map<string, Map<string, ModelAttachmentTimelines>>>();
  /** The triple's entry, made on first use in the order triples are first keyed. */
  const attachmentTimelinesOf = (skin: string, slot: string): Map<string, ModelAttachmentTimelines> => {
    let bySlot = deformTimelines.get(skin);
    if (bySlot === undefined) deformTimelines.set(skin, (bySlot = new Map()));
    let byAttachment = bySlot.get(slot);
    if (byAttachment === undefined) bySlot.set(slot, (byAttachment = new Map()));
    return byAttachment;
  };
  const deformTracks: MotionDeformTrack[] = anim.deform ?? [];
  for (const track of deformTracks) {
    const skinName = track.skin ?? 'default';
    const at = `animation "${animName}" deform ${skinName}/${String(track.slot)}/${String(track.attachment)}`;
    const attachment = resolveTimelineAttachment(skinTables, slotNames, skinName, track, at);
    if (deformTimelines.get(skinName)?.get(track.slot)?.has(track.attachment)) {
      throw new CompileError(`${at}: two deform timelines on one attachment; merge them into one`, 'CE_COMPILE_DEFORM_TIMELINE_DUPLICATE');
    }
    const sampledDepth = attachmentDepths.get(`${skinName}/${track.slot}/${track.attachment}`);
    const keys = compileDeformTrack(
      refuseKeyOrder,
      track,
      motion,
      animName,
      anim.duration,
      {
        ...deformGeometryOf(attachment, at, transforms),
        depth: (Array.isArray(sampledDepth) ? sampledDepth : sampledDepth?.z) ?? null,
        soft: attachmentSoftMasks.get(`${skinName}/${track.slot}/${track.attachment}`) ?? null,
      },
      deformTransforms,
      sampledDepth !== undefined && !Array.isArray(sampledDepth) ? sampledDepth.geometry : null,
    );
    includeKeyTimes(keys);
    attachmentTimelinesOf(skinName, track.slot).set(track.attachment, { deform: keys });
  }

  // -- sequence timelines: the other attachment timeline (issue #729) -----
  // Same triple, same table: `readAnimation` reads both names out of one
  // attachment map, and one attachment may carry both. `deform` is written
  // first where both exist, which is the order the parser tests them in.
  const sequenceTracks: MotionSequenceTrack[] = anim.sequence ?? [];
  for (const track of sequenceTracks) {
    const skinName = track.skin ?? 'default';
    const at = `animation "${animName}" sequence ${skinName}/${String(track.slot)}/${String(track.attachment)}`;
    const attachment = resolveTimelineAttachment(skinTables, slotNames, skinName, track, at);
    const keys = compileSequenceTrack(refuseKeyOrder, track, anim.duration, attachment, at);
    includeKeyTimes(keys);
    const slot = attachmentTimelinesOf(skinName, track.slot);
    if (slot.get(track.attachment)?.sequence) {
      throw new CompileError(`${at}: two sequence timelines on one attachment; merge them into one`, 'CE_COMPILE_SEQUENCE_TIMELINE_DUPLICATE');
    }
    slot.set(track.attachment, { ...(slot.get(track.attachment) ?? {}), sequence: keys });
  }
  return deformTimelines;
}
