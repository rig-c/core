import { arr, isObj, type Json, str } from '../json.ts';
import { histogram } from '../measures.ts';
import type { DiffMeasure } from '../report-types.ts';
import { animationEntryError } from './entries.ts';

/**
 * The names the animations resolve, as two multisets of tokens (issue #1085).
 *
 * `animationFacts` keeps each timeline's kind and drops its target on purpose —
 * a candidate's own vocabulary would otherwise be counted against it a second
 * time inside `timeline_kinds` (#21) — and reads no key's contents beyond its
 * time and curve. So until this, a bone timeline moved onto another bone, an
 * attachment key naming another attachment, a draw-order key naming another slot
 * and an event key firing another event each moved no measure in this file, and
 * every one of them poses or draws differently: measured on public builds
 * through spine-core, a retargeted bone timeline moves 7 of `gallery/look`'s 27
 * sampled poses, two slots' attachment keys swapped move 9 of `spineboy-pro`'s
 * 99, a draw-order offset moved to the next slot moves 9 of `spineboy-ess`'s 72
 * and an event key renamed to a second event moves the event block of one sample.
 *
 * - `targets`: one token per timeline, `<animation>|<group>|<target>` — the
 *   bone, slot or constraint it keys, a deform's or sequence's
 *   `skin/slot/attachment`, and each slot a draw-order folder holds. The
 *   timeline's own kind is left out on purpose: it is `timeline_kinds`'
 *   subject, and a rotate keyed as a scale on the same bone moves that measure
 *   and must not move this one too.
 * - `keyed`: one token per name a KEY carries, with its position in the
 *   timeline — an attachment key's attachment (`(none)` for a key that clears
 *   the slot), each draw-order offset's slot, an event key's event.
 *
 * Both are names, so both are name-matched, and a candidate with its own names
 * reads low here exactly as it does on `names` — the name-agnostic block is
 * where that rig is read. ⚠️ No key VALUE is read: a key's time, an offset's
 * distance and an event's payload are the value walk's.
 */
interface AnimationRefs {
  targets: Map<string, number>;
  keyed: Map<string, number>;
}

/** The physics group's empty name, which applies a timeline to every physics constraint. */
const EVERY_PHYSICS_CONSTRAINT = '(every physics constraint)';

export function animationRefs(root: Json, side: string): AnimationRefs {
  const targets = new Map<string, number>();
  const keyed = new Map<string, number>();
  const bump = (m: Map<string, number>, ...parts: (string | null)[]): void => {
    const key = JSON.stringify(parts);
    m.set(key, (m.get(key) ?? 0) + 1);
  };
  if (!isObj(root.animations)) return { targets, keyed };
  for (const [anim, body] of Object.entries(root.animations)) {
    if (!isObj(body)) continue;
    for (const group of ['bones', 'slots', 'path', 'physics', 'slider'] as const) {
      const held = body[group];
      if (!isObj(held)) continue;
      for (const [target, timelines] of Object.entries(held)) {
        if (!isObj(timelines)) continue;
        for (const [timeline, keys] of Object.entries(timelines)) {
          if (!Array.isArray(keys)) continue;
          bump(targets, anim, group, target);
          if (group === 'slots' && timeline === 'attachment') {
            keys.forEach((key, i) => {
              if (isObj(key)) bump(keyed, anim, `attachment key ${i}`, target, str(key.name));
            });
          }
        }
      }
    }
    for (const group of ['ik', 'transform'] as const) {
      const held = body[group];
      if (!isObj(held)) continue;
      for (const [target, keys] of Object.entries(held)) if (Array.isArray(keys)) bump(targets, anim, group, target);
    }
    if (isObj(body.attachments)) {
      for (const [skin, bySlot] of Object.entries(body.attachments)) {
        if (!isObj(bySlot)) continue;
        for (const [slot, byAttachment] of Object.entries(bySlot)) {
          if (!isObj(byAttachment)) continue;
          for (const [attachment, timelines] of Object.entries(byAttachment)) {
            if (!isObj(timelines)) continue;
            for (const keys of Object.values(timelines)) {
              if (Array.isArray(keys)) bump(targets, anim, 'attachments', skin, slot, attachment);
            }
          }
        }
      }
    }
    const offsets = (label: string, path: string, keys: unknown): void => {
      arr(keys).forEach((key, i) => {
        if (!isObj(key)) return;
        const rows = key.offsets;
        if (!rows) return; // The parser treats absent offsets as setup order.
        const at = `${path}[${i}].offsets`;
        if (!Array.isArray(rows)) throw animationEntryError(at, rows, 'an offset array');
        for (const [index, offset] of rows.entries()) {
          const offsetAt = `${at}[${index}]`;
          const present = Object.hasOwn(rows, index);
          if (!present || !isObj(offset)) throw animationEntryError(offsetAt, offset, 'an offset object', present);
          if (typeof offset.slot !== 'string') throw animationEntryError(`${offsetAt}.slot`, offset.slot, 'a slot name');
          bump(keyed, anim, `${label} key ${i}`, offset.slot);
        }
      });
    };
    const at = `${side}.animations.${anim}`;
    offsets('drawOrder', `${at}.drawOrder`, body.drawOrder);
    const folderList = body.drawOrderFolder;
    if (folderList && !Array.isArray(folderList)) throw animationEntryError(`${at}.drawOrderFolder`, folderList, 'a folder array');
    const folders = arr(folderList);
    for (const [f, folder] of folders.entries()) {
      const folderAt = `${at}.drawOrderFolder[${f}]`;
      const present = Object.hasOwn(folders, f);
      if (!present || !isObj(folder)) throw animationEntryError(folderAt, folder, 'a folder object', present);
      const { slots = [], keys = [] } = folder;
      if (!Array.isArray(slots)) throw animationEntryError(`${folderAt}.slots`, slots, 'a slot name array');
      if (!Array.isArray(keys)) throw animationEntryError(`${folderAt}.keys`, keys, 'a key array');
      for (const [index, slot] of slots.entries()) {
        const present = Object.hasOwn(slots, index);
        if (!present || typeof slot !== 'string') {
          throw animationEntryError(`${folderAt}.slots[${index}]`, slot, 'a slot name', present);
        }
        bump(targets, anim, `drawOrderFolder ${f}`, slot);
      }
      offsets(`drawOrderFolder ${f}`, `${folderAt}.keys`, keys);
    }
    arr(body.events).forEach((key, i) => {
      if (isObj(key)) bump(keyed, anim, `event key ${i}`, str(key.name));
    });
  }
  return { targets, keyed };
}

// Keep the original note spelling separate from the tuple used for equality.
// Both a literal "(none)" and a cleared attachment are valid keys.
function tokenLabel(key: string): string {
  const [anim, group, ...names]: [string, string, ...(string | null)[]] = JSON.parse(key);
  const target = group === 'physics' && names[0] === ''
    ? EVERY_PHYSICS_CONSTRAINT
    : names.map((name) => name ?? '(none)').join(group === 'attachments' ? '/' : ': ');
  return `${anim}|${group}|${target}`;
}

/** How many tokens a names histogram's note spells out per side before it counts the rest. */
const TOKENS_SPELLED_OUT = 3;

/**
 * `histogram`, with a note naming what each side holds that the other does not —
 * the figure alone says some name moved, and a reader acting on it needs which.
 */
export function namesHistogram(id: string, what: string, a: Map<string, number>, b: Map<string, number>): DiffMeasure {
  const base = histogram(id, what, a, b);
  if (base.matched === base.total) return base;
  // A token one side holds more often than the other, with how many more — a
  // bone keyed by three timelines on one side and one on the other is `×2`.
  // Two different tuples may print the same label. Show the tuple itself only
  // for that collision, so the note still tells the two readings apart.
  const labels = new Map<string, string>();
  const ambiguous = new Set<string>();
  for (const keys of [a.keys(), b.keys()]) {
    for (const key of keys) {
      const label = tokenLabel(key);
      if (labels.has(label) && labels.get(label) !== key) ambiguous.add(label);
      labels.set(label, key);
    }
  }
  const only = (x: Map<string, number>, y: Map<string, number>): string[] => {
    const out: string[] = [];
    for (const [k, v] of x) {
      const extra = v - (y.get(k) ?? 0);
      if (extra <= 0) continue;
      const label = tokenLabel(k);
      out.push(`${ambiguous.has(label) ? k : JSON.stringify(label)}${extra > 1 ? ` ×${extra}` : ''}`);
    }
    return out;
  };
  const spell = (side: string, list: string[]): string =>
    list.length === 0
      ? ''
      : `${side} only: ${list.slice(0, TOKENS_SPELLED_OUT).join(', ')}` +
        (list.length > TOKENS_SPELLED_OUT ? `, …and ${list.length - TOKENS_SPELLED_OUT} more` : '');
  const parts = [spell('candidate', only(a, b)), spell('reference', only(b, a))].filter((p) => p !== '');
  return { ...base, note: `${base.total - base.matched} differ — ${parts.join('; ')}` };
}
