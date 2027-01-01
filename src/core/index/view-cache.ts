import type { ModelBone, ModelSlot } from '../../model.ts';
import { attachmentRecord, type CoreAttachment, type CoreSkin } from './attachments.ts';
import { readColour, type StatedColour } from './readout.ts';
import { CORE_REGION_KINDS } from './schema.ts';

interface SkinView {
  skin: string | null;
  skins: readonly CoreSkin[];
}

/** The record a slot's setup placeholder resolves to, and the skin whose table holds it. */
export interface CoreShown {
  skin: string;
  placeholder: string;
  record: CoreAttachment;
}

/**
 * What a slot shows at setup: `null` for nothing, the record shown, or — when
 * the skins filling its placeholder disagree about the row — `conflict`,
 * naming each skin with the name it would show (the header's ⚠️).
 */
export type ShownResolution = CoreShown | null | { conflict: Array<{ skin: string; shown: string; path: string | null }> };

/** Each view's active bones, kept for the view (`activeBones`). */
const activeOfView = new WeakMap<object, ReadonlySet<string>>();

/**
 * Bones active under the skin view posed — the rule measured in the header
 * (`all`) and in `../skins.ts` (a named skin). Derived once per view object and
 * kept with it (issue #1134): the answer reads the view's bones and skins
 * only, a view is never written once it is posed, and every pose of a walk
 * asked again. Read-only to every caller; a view built anew (`underSkin`,
 * `underNoSkin`, a plant's) derives its own.
 */
export function activeBonesOf<D extends { bones: readonly ModelBone[] }>(doc: D, appliedSkins: (doc: D) => readonly CoreSkin[]): ReadonlySet<string> {
  const kept = activeOfView.get(doc);
  if (kept !== undefined) return kept;
  const made = deriveActiveBones(doc.bones, appliedSkins(doc));
  activeOfView.set(doc, made);
  return made;
}

function deriveActiveBones(bones: readonly ModelBone[], skins: readonly CoreSkin[]): ReadonlySet<string> {
  const named = new Set(skins.flatMap((s) => s.bones));
  const parentOf = new Map(bones.map((b) => [b.name, b.parent]));
  const reached = new Set<string>();
  for (const name of named) {
    for (let at: string | undefined = name; at !== undefined && !reached.has(at); at = parentOf.get(at)) reached.add(at);
  }
  return new Set(bones.filter((b) => b.skinRequired !== true || reached.has(b.name)).map((b) => b.name));
}

/** Each view's stated colours, by spelling, read once (`viewColours`). */
const coloursOfView = new WeakMap<object, Map<string, StatedColour>>();

/**
 * The view's reader of a stated colour: `readColour(hex)` read the first time
 * the view meets that spelling and kept for every pose after it. The
 * slot rows read every slot's colours on every pose, and a drawn row its
 * record's (the parse was a measured share of a step). The reading is the
 * spelling's alone, so the cache is keyed on the spelling rather than on a
 * slot or a record — a colour respelled in place reads its new spelling, and
 * a view built anew starts its own. The tuple is shared by every pose, so no
 * caller hands it out or writes it (`StatedColour` is read-only): a pose's
 * channels are copied out of it. It is not frozen because a frozen array is
 * read several times slower under JavaScriptCore, measured on Bun 1.4.4, and
 * the read is the whole of what the cache is for. The core suite's `CO63`
 * holds a pose's colours to their spelling and to the pose.
 */
export function coloursOf(doc: object): (hex: string) => StatedColour {
  let kept = coloursOfView.get(doc);
  if (kept === undefined) {
    kept = new Map();
    coloursOfView.set(doc, kept);
  }
  const colours = kept;
  return (hex) => {
    let c = colours.get(hex);
    if (c === undefined) {
      c = readColour(hex);
      colours.set(hex, c);
    }
    return c;
  };
}

/** The name a record shows and the region path it names — the header's two measured rules. */
export function shownRow(shown: CoreShown): { name: string; path: string | null } {
  const name = shown.record.name ?? shown.placeholder;
  return { name, path: CORE_REGION_KINDS.has(shown.record.kind) ? (shown.record.path ?? name) : null };
}

/** Each view's resolutions, by slot and placeholder, kept for the view (`shownAttachment`). */
const shownOfView = new WeakMap<object, Map<string, Map<string, ShownResolution>>>();

/**
 * What a slot shows at setup under every skin at once — the header's rule:
 * nothing for a `null` placeholder or one no skin fills; the one record where
 * every skin filling the placeholder gives the same row; a `conflict`, naming
 * each skin in the model's order, where they differ.
 *
 * The answer reads the view's skins and the slot's name and placeholder only,
 * so it is resolved once per view, slot and placeholder and kept (issue
 * #1134: every sample of a walk resolved every slot again). Read-only to every
 * caller; a view built anew resolves its own. An explicit placeholder reads
 * another table key without changing the slot (issue #1538).
 */
export function shownAttachmentOf<D extends SkinView>(doc: D, slot: ModelSlot, placeholder: string | null, allSkins: string, lookupSkins: (doc: D) => readonly CoreSkin[]): ShownResolution {
  if (placeholder === null) return null;
  let bySlot = shownOfView.get(doc);
  if (bySlot === undefined) {
    bySlot = new Map();
    shownOfView.set(doc, bySlot);
  }
  let byPlaceholder = bySlot.get(slot.name);
  if (byPlaceholder === undefined) {
    byPlaceholder = new Map();
    bySlot.set(slot.name, byPlaceholder);
  }
  if (byPlaceholder.has(placeholder)) return byPlaceholder.get(placeholder) as ShownResolution;
  const resolved = resolveShown(doc, slot.name, placeholder, allSkins, lookupSkins);
  byPlaceholder.set(placeholder, resolved);
  return resolved;
}

function resolveShown<D extends SkinView>(doc: D, slotName: string, placeholder: string, allSkins: string, lookupSkins: (doc: D) => readonly CoreSkin[]): ShownResolution {
  // Under a named skin: that skin's record, else the default skin's, else nothing (`../skins.ts`).
  if (doc.skin !== allSkins) {
    for (const skin of lookupSkins(doc)) {
      const record = attachmentRecord(skin, slotName, placeholder);
      if (record !== undefined) return { skin: skin.name, placeholder, record };
    }
    return null;
  }
  const filling: CoreShown[] = [];
  for (const skin of doc.skins) {
    const record = attachmentRecord(skin, slotName, placeholder);
    if (record !== undefined) filling.push({ skin: skin.name, placeholder, record });
  }
  if (filling.length === 0) return null;
  const rows = filling.map((f) => ({ skin: f.skin, ...shownRow(f) }));
  const agree = rows.every((r) => r.name === rows[0].name && r.path === rows[0].path);
  return agree ? filling[0] : { conflict: rows.map((r) => ({ skin: r.skin, shown: r.name, path: r.path })) };
}
