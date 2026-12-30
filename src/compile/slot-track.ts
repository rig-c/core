import { CompileError } from '../errors.ts';
import { type MotionSpec, type MotionValueTrack } from '../types.ts';
import { type ModelKey, type SkinTable } from '../model.ts';
import { keyTime, COLOUR_KEYS, colourKey, type slotTrackShape, easingCurve } from './keys-colour.ts';
import { rawCurve } from './motion-tracks.ts';

/**
 * What an attachment key may name, per slot, and where the compiler looked.
 *
 * An attachment timeline names a slot and a placeholder and no skin — the skin
 * is the consumer's, applied at run time — so the names a key may draw from are
 * every emitted skin's placeholders for that slot, `default` included. Built by
 * `indexSlotAttachments` from the emitted tables.
 */
export interface SlotAttachmentIndex {
  /** slot -> every placeholder any emitted skin fills it with. */
  bySlot: Map<string, Set<string>>;
  /** The skins consulted, in emit order (`default` first), for the refusal to name. */
  searched: string[];
}

export function indexSlotAttachments(skinTables: ReadonlyMap<string, SkinTable>): SlotAttachmentIndex {
  // 🔑 What an attachment key is allowed to name, per slot: the UNION of every
  // emitted skin's placeholders for it. An attachment timeline is not keyed on a
  // skin — the format gives it a slot and a name, and `Skeleton.getAttachment`
  // resolves that name through the skin the skeleton is WEARING and then through
  // `defaultSkin` (spine-core 4.3.13 `Skeleton.js:335-346`). So the set a key can
  // legally draw from is every skin's, and which of them is showing is the
  // consumer's to decide by dressing the skeleton.
  //
  // ⚠️ A name some skins hold and others do not is therefore ACCEPTED, and that
  // is the format's own semantics rather than a gap in the check: under a skin
  // that lacks it the slot shows nothing, which is the same thing a `null` key
  // says and a thing a rig may well mean.
  //
  // Derived from `skinTables` rather than re-read off the rig spec, because what
  // a key can resolve to at runtime is what was EMITTED — a manifest state whose
  // art was dropped is in the spec and in no skin, and a key naming it has to
  // stay refused (issue #695).
  const attachmentsBySlot = new Map<string, Set<string>>();
  for (const table of skinTables.values()) {
    for (const [slotName, perSlot] of Object.entries(table)) {
      let known = attachmentsBySlot.get(slotName);
      if (!known) attachmentsBySlot.set(slotName, (known = new Set<string>()));
      for (const placeholder of Object.keys(perSlot)) known.add(placeholder);
    }
  }
  // `default` first, then the rig's own order — `skinTables`' insertion order,
  // which is the order the tables were made in. It is what
  // the refusal below reports as the skins it looked in, so it is read from the
  // map rather than restated.
  return { bySlot: attachmentsBySlot, searched: [...skinTables.keys()] };
}

export function compileSlotTrack(
  slotKeyTime: (where: string, track: MotionValueTrack, i: number, shift: number, duration: number, out: ModelKey[]) => number,
  track: MotionValueTrack,
  motion: MotionSpec,
  where: string,
  shape: ReturnType<typeof slotTrackShape>,
  duration: number,
  target: string,
  shift: number,
  attachments: SlotAttachmentIndex,
  darkSlots: ReadonlySet<string>,
): ModelKey[] {
  // 🚨 Raised here, with the target and before the keys, for the same reason as
  // the refusal above: the fault is in the pairing of timeline and slot, not in
  // any key. A two-colour timeline poses `SlotPose.darkColor`, and the runtime
  // creates that object only for a slot whose setup pose HAS one — `Slot`'s
  // constructor reads `if (data.setupPose.darkColor != null)` before allocating
  // it. Measured on the emitted file with the refusal removed: `SkeletonJson`
  // loads it in silence, `SlotData.setupPose.darkColor` is `null`, and the first
  // `state.apply` throws `TypeError: null is not an object (evaluating 'dark.r =
  // …')` inside `RGBA2Timeline.apply1`. That is a crash in the consumer's
  // process, from a file every parser accepts — the exact silence this compiler
  // exists to convert into a name (issue #690).
  //
  // `rgb2` is the same pairing and was measured the same way before it joined
  // this refusal (issue #730): the forged file loads, `setupPose.darkColor` is
  // `null`, and `state.apply` throws `TypeError: null is not an object
  // (evaluating 'dark.r = …')` inside `RGB2Timeline.apply1`. The way out it
  // names is its own light-only sibling, which for `rgb2` is `rgb`.
  if ((shape === 'rgba2' || shape === 'rgb2') && !darkSlots.has(target)) {
    throw new CompileError(
      `${where}: slot "${target}" declares no setup "dark", and an "${shape}" timeline poses a slot's dark colour — ` +
        'the runtime allocates one only for a slot whose setup pose has it, so applying this animation throws ' +
        `instead of tinting. Give slot "${target}" a \`dark\` in the rig spec (the colour it holds at rest), or ` +
        `key "${shape === 'rgba2' ? 'rgba' : 'rgb'}" if only the light colour moves`, 'CE_COMPILE_DARK_TIMELINE_SETUP_DARK_MISSING',
    );
  }
  if (!track.keys.length) throw new CompileError(`${where}: no keys`, 'CE_COMPILE_TIMELINE_KEYS_EMPTY');

  const out: ModelKey[] = [];
  for (let i = 0; i < track.keys.length; i++) {
    const key = track.keys[i];
    const next = track.keys[i + 1];
    const time = slotKeyTime(where, track, i, shift, duration, out);

    if (shape === 'attachment') {
      if (key.v !== null && typeof key.v !== 'string') {
        throw new CompileError(`${where}: attachment key value must be a string or null`, 'CE_COMPILE_ATTACHMENT_KEY_VALUE_INVALID');
      }
      // Resolved against every skin, not just `default` — see `SlotAttachmentIndex`.
      const known = attachments.bySlot.get(target);
      if (key.v !== null && !(known?.has(key.v) === true)) {
        // Both halves are the message's work. "searched" answers *where did you
        // look*, which is the question a four-skin rig's author actually has and
        // the one a bare "is not in slot" left them guessing at; the list of
        // placeholders is the value REQUIRED, which the doctrine asks of every
        // failure detail and which the deform refusal above already prints.
        throw new CompileError(
          `${where}: attachment "${key.v}" is not in slot "${target}" under any skin ` +
            `(searched: ${attachments.searched.join(', ')}) — ` +
            (known === undefined || known.size === 0
              ? 'the slot has no attachments at all'
              : `the slot has: ${[...known].join(', ')}`), 'CE_COMPILE_ATTACHMENT_KEY_UNKNOWN',
        );
      }
      if (key.ease) throw new CompileError(`${where}: attachment keys cannot carry an easing`, 'CE_COMPILE_ATTACHMENT_KEY_EASING');
      // Attachment timelines are inherently stepped — exactly what lip-sync wants.
      out.push({ time, name: key.v });
      continue;
    }

    // The five colour shapes `SLOT_TRACKS` names, and between them the only ways
    // left to reach here: `attachment` returned above and a property the table
    // does not carry was refused before any key was shaped.
    //
    // ⚠️ The five differ in three places and nowhere else, so they are read out
    // of `COLOUR_KEYS` rather than forked into five loops: how many channels a
    // `v` carries, which FIELDS the emitted key spells them as (`color`,
    // `value`, or `light` + `dark`), and therefore how long a raw curve array
    // is. Everything else — the ease/curve exclusivity, the stepped case, the
    // hold test, the last-key refusals — is one rule, and a second copy of it is
    // a second thing to keep in step.
    const { spelling, channels } = COLOUR_KEYS[shape];
    const colourOf = (v: number[]): Record<string, string | number> => colourKey(shape, v);
    if (!Array.isArray(key.v)) throw new CompileError(`${where}: ${shape} key value must be ${spelling}`, 'CE_COMPILE_SLOT_KEY_VALUE_SHAPE');
    if (shape === 'alpha' && key.v.length === 1 && !(Number.isFinite(key.v[0]) && key.v[0] >= 0 && key.v[0] <= 1)) {
      // The one colour shape written as a number rather than a byte, so the one
      // that is not clamped onto 0..1 by `channelHex` on the way out. The
      // runtime clamps the POSED alpha (`AlphaTimeline.apply`: `color.a = a < 0
      // ? 0 : a > 1 ? 1 : a`) but interpolates the stored value first, so a key
      // of 1.5 reaches 1 at a different time from a key of 1 — a curve nobody
      // keyed, from a value no pose ever holds. Refused rather than clamped:
      // clamping is choosing the value.
      throw new CompileError(
        `${where}: key at t=${key.t} is ${String(key.v[0])}; an alpha is a number from 0 to 1 — the runtime clamps ` +
          'the posed alpha to that range after interpolating, so a value outside it is one no pose ever holds', 'CE_COMPILE_ALPHA_KEY_RANGE_INVALID',
      );
    }
    const entry: ModelKey = { time, ...colourOf(key.v) };
    if (key.ease !== undefined && key.curve !== undefined) {
      throw new CompileError(`${where}: a key carries both a named easing and a raw curve; pick one`, 'CE_COMPILE_KEY_EASING_AND_CURVE');
    }
    if (key.curve !== undefined) {
      if (!next) throw new CompileError(`${where}: last key carries a curve but has nothing to ease to`, 'CE_COMPILE_LAST_KEY_CURVE');
      entry.curve = rawCurve(key.curve, channels, where, String(key.t));
      out.push(entry);
      continue;
    }
    if (key.ease && next) {
      if (key.ease === 'stepped') {
        entry.curve = 'stepped';
      } else {
        const handles = motion.easings?.[key.ease];
        if (!handles) throw new CompileError(`${where}: unknown easing "${key.ease}"`, 'CE_COMPILE_KEY_EASING_UNKNOWN');
        if (!Array.isArray(next.v)) {
          throw new CompileError(`${where}: ${shape} key value must be ${spelling}`, 'CE_COMPILE_SLOT_KEY_VALUE_SHAPE');
        }
        const t2 = keyTime(next.t + shift);
        // 4 numbers per channel, in the format's own channel order — 16 for
        // `rgba` (r g b a), 12 for `rgb`, 4 for `alpha`, 28 for `rgba2` (light r
        // g b a, then dark r g b, which is the order `readCurve` indexes them in)
        // and 24 for `rgb2`. Short arrays become NaN
        // curves with no error. The hold test reads the emitted hex rather than
        // the authored floats: two colours that quantise to one byte are one
        // colour in the file, and for `rgba2` that has to be true of BOTH — a key
        // whose light holds while its dark moves is not a hold.
        const held = JSON.stringify(colourOf(key.v)) === JSON.stringify(colourOf(next.v));
        entry.curve = easingCurve(handles, time, t2, key.v, next.v, held);
      }
    } else if (key.ease && !next) {
      throw new CompileError(`${where}: last key carries an easing but has nothing to ease to`, 'CE_COMPILE_LAST_KEY_EASING');
    }
    out.push(entry);
  }
  return out;
}
