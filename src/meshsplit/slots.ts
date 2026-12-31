import { splitRigSkin, type RigAttachment, type RigMeshAttachment, type RigSlot, type RigSpec } from '../rig.ts';
import type { MotionSetupSlot, MotionSpec, MotionTrack } from '../types.ts';
import { isRecord, own, quoteList, SplitError } from './contract.ts';
import type { Source } from './input.ts';

/** The properties a track keys on a slot, as opposed to a bone or a constraint. */
const SLOT_PROPERTIES = new Set<string>(['rgba', 'rgb', 'alpha', 'rgba2', 'rgb2', 'attachment']);

export function checkReferences(rig: RigSpec, motion: MotionSpec, source: Source): void {
  const { at, pieces, skinName, slotName, placeholder } = source;
  const skins = rig.skins ?? {};
  const refusals: string[] = [];
  for (const [name, other] of Object.entries(skins)) {
    if (name === skinName) continue;
    if (own(splitRigSkin(other, `skin "${name}"`).attachments, slotName) !== undefined) {
      refusals.push(`skin "${name}" also fills slot "${slotName}", so the new slots would show this skin's pieces under that skin too`);
    }
  }
  for (const [name, other] of Object.entries(skins)) {
    for (const [ownSlot, map] of Object.entries(splitRigSkin(other, `skin "${name}"`).attachments)) {
      for (const [ph, entry] of Object.entries(map)) {
        const att: unknown = entry;
        if (!isRecord(att)) continue;
        if (att.type === 'linkedmesh' && att.source === placeholder && (att.slot ?? ownSlot) === slotName && (att.skin ?? 'default') === skinName) {
          refusals.push(`skin "${name}" slot "${ownSlot}" attachment "${ph}" is a linked mesh borrowing this mesh's geometry`);
        }
        if (att.type === 'clipping' && att.end === slotName) {
          refusals.push(`skin "${name}" slot "${ownSlot}" attachment "${ph}" is a clip whose range ends at slot "${slotName}", and the new slots would fall outside it`);
        }
      }
    }
  }
  const groups = motion.groups ?? {};
  for (const [animation, anim] of Object.entries(motion.animations)) {
    for (const track of anim.tracks) {
      if (track.group !== undefined && SLOT_PROPERTIES.has(track.property) && (own(groups, track.group) ?? []).includes(slotName)) {
        refusals.push(`animation "${animation}" keys "${track.property}" on group "${track.group}", which holds slot "${slotName}"; the new slots are in no group`);
      }
    }
    for (const key of anim.drawOrder ?? []) {
      if ((key.offsets ?? []).some((o) => o.slot === slotName)) {
        refusals.push(`animation "${animation}" moves slot "${slotName}" in its draw order at t=${key.t}; where the new slots go then is not stated`);
        break;
      }
    }
    for (const track of anim.sequence ?? []) {
      if ((track.skin ?? 'default') === skinName && track.slot === slotName && track.attachment === placeholder) {
        refusals.push(`animation "${animation}" keys a sequence on ${at}`);
      }
    }
    for (const track of anim.deform ?? []) {
      if ((track.skin ?? 'default') !== skinName || track.slot !== slotName || track.attachment !== placeholder) continue;
      track.keys.forEach((key, i) => {
        if (key.transform !== undefined) {
          refusals.push(`animation "${animation}" deform key ${i} (t=${key.t}) states a "${key.transform.kind}" transform, which is evaluated over the whole attachment's geometry; state it as a "vertices" run to split it`);
        }
      });
    }
  }
  if (refusals.length > 0) throw new SplitError(`${at} is ${pieces.length} pieces, and the split cannot carry what else names it: ${refusals.join('; ')}`, 1);
}

/** Rebuild `record` with `entries` inserted directly after `after`'s key, preserving every other key's order. */
function insertAfter<T>(record: Record<string, T>, after: string, entries: ReadonlyArray<[string, T]>): Record<string, T> {
  // fromEntries defines data properties even when a slot is named "__proto__".
  const ordered: Array<[string, T]> = [];
  for (const entry of Object.entries(record)) {
    ordered.push(entry);
    if (entry[0] === after) for (const extra of entries) ordered.push(extra);
  }
  return Object.fromEntries(ordered);
}

export function copySlots(rig: RigSpec, motion: MotionSpec, source: Source, names: string[], pieceAttachments: RigMeshAttachment[]) {
  const { slotName, slotIndex, skinName, placeholder } = source;
  // --- the slot tracks the new slots copy --------------------------------------------------------------------
  const trackLines: string[] = [];
  for (const [animation, anim] of Object.entries(motion.animations)) {
    const next: MotionTrack[] = [];
    for (const track of anim.tracks) {
      next.push(track);
      if (track.slot !== slotName || !SLOT_PROPERTIES.has(track.property)) continue;
      for (const name of names.slice(1)) {
        const copy = structuredClone(track);
        copy.slot = name;
        if (track.property === 'attachment') copy.keys = copy.keys.map((key) => ({ ...key, v: key.v === placeholder ? placeholder : null }));
        next.push(copy);
      }
      trackLines.push(
        `track    animation "${animation}": slot "${slotName}" "${track.property}" copied to ${quoteList(names.slice(1))}` +
          (track.property === 'attachment' ? ` — a key showing "${placeholder}" shows its piece there, any other key shows nothing there` : ''),
      );
    }
    anim.tracks = next;
  }

  // --- the rig spec ------------------------------------------------------------------------------------------
  const slotS = rig.slots[slotIndex];
  const newSlots: RigSlot[] = names.slice(1).map((name) => {
    const copy: RigSlot = { ...structuredClone(slotS), name };
    if (slotS.attachment !== undefined) copy.attachment = slotS.attachment === placeholder ? placeholder : null;
    return copy;
  });
  rig.slots.splice(slotIndex + 1, 0, ...newSlots);
  // The skin, short or long form: `splitRigSkin` hands back the live table inside this copy.
  const liveSkin = rig.skins?.[skinName];
  if (liveSkin === undefined) throw new Error('internal: the skin vanished from the copy');
  const table = splitRigSkin(liveSkin, `skin "${skinName}"`).attachments;
  table[slotName] = { ...table[slotName], [placeholder]: pieceAttachments[0] };
  const rebuilt = insertAfter<Record<string, RigAttachment>>(table, slotName, names.slice(1).map((name, i): [string, Record<string, RigAttachment>] => [name, { [placeholder]: pieceAttachments[i + 1] }]));
  for (const key of Object.keys(table)) delete table[key];
  Object.defineProperties(table, Object.getOwnPropertyDescriptors(rebuilt));
  const folds = rig.invariants?.deformMayFold;
  if (folds !== undefined && rig.invariants !== undefined) {
    rig.invariants.deformMayFold = folds.flatMap((entry) => (entry.slot === slotName ? [entry, ...names.slice(1).map((name) => ({ ...structuredClone(entry), slot: name }))] : [entry]));
  }

  // --- the motion spec's setup ------------------------------------------------------------------------------
  const setup = motion.setup;
  const setupS = setup === undefined ? undefined : own(setup, slotName);
  if (setup !== undefined && setupS !== undefined) {
    const entries = names.slice(1).map((name): [string, MotionSetupSlot] => {
      const copy: MotionSetupSlot = structuredClone(setupS);
      if (setupS.attachment !== undefined) copy.attachment = setupS.attachment === placeholder ? placeholder : null;
      return [name, copy];
    });
    motion.setup = insertAfter(setup, slotName, entries);
  }
  return trackLines;
}
