import { CompileError } from '../errors.ts';
import { f32 } from '../core/float32.ts';
import {
  type CompileResult,
  type MotionDeformTrack,
  type MotionDrawOrderKey,
  type MotionEventKey,
  type MotionIkTrack,
  type MotionSequenceTrack,
  type MotionSpec,
  type MotionTransformTrack,
  type MotionValueTrack,
} from '../types.ts';
import { type RigEvent } from '../rig.ts';
import { physicsKeyRefusal } from '../timelines.ts';
import { evaluateDeformTransform } from '../deformgen.ts';
import { toBoneLocalVector } from '../transform.ts';
import { type ModelKey, type ModelSlot, type SkinTableEntry } from '../model.ts';
import {
  onModelGrid,
  keyTime,
  checkKeyTime,
  type ValueTrackShape,
  type ConstraintChannel,
  type ConstraintTimelineShape,
  CONSTRAINT_TIMELINES,
  easingCurve,
} from './keys-colour.ts';
import { type DeformGeometry } from './deform-geometry.ts';

/** The entry owns the shared key-order diagnostic for all timeline kinds. */
type RefuseKeyOrder = (where: string, keys: ReadonlyArray<{ t: number }>, i: number, stored: number, storedBefore: number) => never;

/**
 * The raw-curve escape hatch: absolute (time, value) control points, verbatim.
 *
 * ⭐ Named easings stay the recommended path: a handle set with
 * a name is reusable, reviewable and retargetable, and it is what makes a motion
 * spec readable as intent rather than as numbers. But a named easing can only say
 * "the same shape, everywhere", and an editor export says a different shape per
 * key per channel — rung 3 of the benchmark ladder carries 54 bezier keys and no
 * two of them share handles. Refusing to express that would not make rigc's
 * output better; it would make rigc unable to state what Spine's format holds,
 * which is the same blocker as the bone tree being code, one layer down.
 *
 * So this is the escape hatch, and it is shaped like one: the numbers are the
 * file's own, checked for length and finiteness and passed through. What it is
 * NOT is a second way to write an easing — a key may carry `ease` or `curve`,
 * never both.
 *
 * ⚠️ These are ABSOLUTE (time, value) points, not the normalised graph-view
 * handles an editor shows. Writing the handles here would load without error and
 * produce a different curve, which is exactly the
 * trap `bezierForChannel` exists to keep authors out of.
 */
export function rawCurve(curve: number[] | 'stepped', channels: number, where: string, at: string): number[] | 'stepped' {
  if (curve === 'stepped') return 'stepped';
  if (!Array.isArray(curve)) throw new CompileError(`${where} (t=${at}): curve must be an array or "stepped"`, 'CE_COMPILE_CURVE_NOT_ARRAY');
  if (curve.length !== channels * 4) {
    // A short array multiplies `undefined` into the cubic and yields NaN with no
    // error at all — case 6g, and the reason A05 exists.
    throw new CompileError(
      `${where} (t=${at}): raw curve has ${curve.length} numbers, this timeline needs ${channels} channel(s) x 4 = ${channels * 4}`, 'CE_COMPILE_CURVE_CHANNEL_COUNT',
    );
  }
  for (const n of curve) {
    if (typeof n !== 'number' || !Number.isFinite(n)) {
      throw new CompileError(`${where} (t=${at}): raw curve holds a non-finite value ${JSON.stringify(n)}`, 'CE_COMPILE_CURVE_VALUE_NONFINITE');
    }
  }
  return curve.map(f32);
}

/**
 * Bone timelines. Same curve rule as the slot tracks — four numbers per value
 * channel, in field order — but the identity value differs per property, so a
 * key that matches setup is still emitted explicitly rather than omitted. An
 * omitted field is not "no change"; it is "the setup value", which is the same
 * thing only by accident.
 */
export function compileValueTrack(
  refuseKeyOrder: RefuseKeyOrder,
  track: MotionValueTrack,
  motion: MotionSpec,
  animName: string,
  duration: number,
  target: string,
  shift: number,
  shapes: Record<string, ValueTrackShape>,
  kind: string,
): ModelKey[] {
  const shape = shapes[track.property];
  if (!shape) throw new CompileError(`animation "${animName}": ${kind} "${target}" has no property "${track.property}"`, 'CE_COMPILE_VALUE_TIMELINE_PROPERTY_UNKNOWN');
  const where = `animation "${animName}" ${kind} "${target}" ${track.property}`;
  if (!track.keys.length) throw new CompileError(`${where}: no keys`, 'CE_COMPILE_TIMELINE_KEYS_EMPTY');

  const out: ModelKey[] = [];
  for (let i = 0; i < track.keys.length; i++) {
    const key = track.keys[i];
    const next = track.keys[i + 1];
    const time = keyTime(key.t + shift);
    if (i > 0 && time <= (out[i - 1].time as number)) refuseKeyOrder(where, track.keys, i, time, out[i - 1].time as number);
    checkKeyTime(where, time, key.t, duration);
    // A named-value timeline (`inherit`): the key's `v` is one name, stepped by
    // the format. The name is resolved rather than copied, and what is WRITTEN
    // is the resolver's spelling — so `NoScale`, which the runtime also reads,
    // emits as the `noScale` an editor writes, and a spelling the runtime
    // cannot resolve never reaches the file at all.
    if (shape.named !== undefined) {
      if (key.ease !== undefined || key.curve !== undefined) {
        throw new CompileError(
          `${where} key at t=${key.t} carries ${key.ease !== undefined ? `an easing ("${key.ease}")` : 'a curve'}, and ` +
            `this timeline is stepped by the format — its reader builds no curve, so the mode changes AT the key and ` +
            'holds until the next one. Remove it', 'CE_COMPILE_STEPPED_TIMELINE_EASING',
        );
      }
      const mode = shape.named.resolve(key.v);
      if (mode === undefined) {
        throw new CompileError(`${where} key at t=${key.t} names mode ${JSON.stringify(key.v)}; ${shape.named.known}`, 'CE_COMPILE_TIMELINE_MODE_UNKNOWN');
      }
      out.push({ time, [shape.named.field]: mode });
      continue;
    }
    // A no-field timeline (`reset`) is an event: the key IS the value, so it
    // carries none. Anything else must match the field count exactly.
    if (shape.fields.length === 0) {
      if (key.v !== null) throw new CompileError(`${where}: this timeline takes no value; use null`, 'CE_COMPILE_VALUELESS_TIMELINE_VALUE');
      if (key.ease) throw new CompileError(`${where}: an event timeline cannot carry an easing`, 'CE_COMPILE_EVENT_TIMELINE_EASING');
      out.push({ time });
      continue;
    }
    if (!Array.isArray(key.v) || key.v.length !== shape.fields.length) {
      throw new CompileError(`${where}: key value must be an array of ${shape.fields.length} number(s)`, 'CE_COMPILE_TIMELINE_VALUE_CHANNEL_COUNT');
    }
    const entry: ModelKey = { time };
    shape.fields.forEach((field, c) => {
      const v = key.v as number[];
      if (!Number.isFinite(v[c])) throw new CompileError(`${where}: non-finite value ${String(v[c])}`, 'CE_COMPILE_TIMELINE_VALUE_NONFINITE');
      // The bound, where the runtime has one. Refused here rather than left to
      // `A23` because this is a spec somebody wrote and the key is the thing to
      // change — the same division `compileConstraintTrack`'s `range` makes for
      // an ik mix, and the same criterion `A23` applies to a file rigc did not
      // write (issue #610). Note the value is judged BEFORE `f32`: a number
      // rounding onto a bound would be refused for the rounding rather than for
      // what the author wrote.
      const bound = shape.bounds?.[c];
      if (bound) {
        const refusal = physicsKeyRefusal(bound, v[c]);
        // `where` already ends in the property, so the JSON field is named only
        // on a shape that has more than one of them — otherwise the message
        // reads "… mass: value is 0", which says the property twice and the
        // second time under the wrong name.
        const at = shape.fields.length > 1 ? `${field} at t=${key.t}` : `key at t=${key.t}`;
        if (refusal !== null) throw new CompileError(`${where} ${at} is ${refusal}`, 'CE_COMPILE_PHYSICS_KEY_RANGE_INVALID');
      }
      entry[field] = f32(v[c]);
    });
    if (key.ease !== undefined && key.curve !== undefined) {
      throw new CompileError(`${where}: a key carries both a named easing and a raw curve; pick one`, 'CE_COMPILE_KEY_EASING_AND_CURVE');
    }
    if (key.curve !== undefined) {
      if (!next) throw new CompileError(`${where}: last key carries a curve but has nothing to ease to`, 'CE_COMPILE_LAST_KEY_CURVE');
      entry.curve = rawCurve(key.curve, shape.fields.length, where, String(key.t));
    } else if (key.ease && next) {
      if (key.ease === 'stepped') {
        entry.curve = 'stepped';
      } else {
        const handles = motion.easings?.[key.ease];
        if (!handles) throw new CompileError(`${where}: unknown easing "${key.ease}"`, 'CE_COMPILE_KEY_EASING_UNKNOWN');
        if (!Array.isArray(next.v)) throw new CompileError(`${where}: next key value must be an array`, 'CE_COMPILE_NEXT_KEY_VALUE_NOT_ARRAY');
        const t2 = keyTime(next.t + shift);
        entry.curve = easingCurve(handles, time, t2, key.v as number[], next.v as number[]);
      }
    } else if (key.ease && !next) {
      throw new CompileError(`${where}: last key carries an easing but has nothing to ease to`, 'CE_COMPILE_LAST_KEY_EASING');
    }
    out.push(entry);
  }
  return out;
}

/**
 * The whole-animation draw-order timeline (`animations.<a>.drawOrder`).
 *
 * ⭐ Four refusals here, and three of them exist because `readDrawOrder`
 * (SkeletonJson.ts:1336-1374) rebuilds the permutation with a **forward-only**
 * cursor over the setup order:
 *
 * ```
 * while (originalIndex !== index) unchanged[unchangedIndex++] = originalIndex++;
 * drawOrder[originalIndex + offsetMap.offset] = originalIndex++;
 * ```
 *
 *   1. **Offsets are emitted in slot order.** An entry whose slot sits EARLIER
 *      than the previous entry's can never make `originalIndex` equal `index`
 *      again, so that loop runs away — an artifact that hangs the loader rather
 *      than loading wrong. The author states a set of moves; the array order in
 *      the file is the parser's requirement and not a decision, so rigc sorts
 *      rather than making every caller remember. Deterministic: the key is the
 *      emitted slot index. The model holds the moves as stated and the Spine
 *      emitter sorts them (`emitDrawOrderKey`, issue #921).
 *   2. **One slot per key.** Two entries for the same slot means two writes at
 *      one cursor position; the second silently wins and the first slot's place
 *      is left to the unchanged-fill.
 *   3. **The destination must be inside the array.** `originalIndex + offset`
 *      out of range writes past the end (or at −1), leaves a −1 hole behind, and
 *      the fill loop then reads `unchanged[-1]` = `undefined`. Nothing throws:
 *      the animation simply draws a slot that is not a slot.
 *   4. A slot the skeleton does not have IS caught by the parser (`Draw order
 *      slot not found`) — but in the consumer's process, which is late, so it is
 *      refused here too.
 *
 * `A31_DRAW_ORDER_OFFSETS_RESOLVE` checks the same four properties from the
 * other side, on the emitted file, because a hand-written or foreign skeleton
 * never passed through this function.
 */
export function compileDrawOrder(
  refuseKeyOrder: RefuseKeyOrder,
  keys: MotionDrawOrderKey[],
  animName: string,
  duration: number,
  slots: readonly ModelSlot[],
): ModelKey[] {
  const where = `animation "${animName}" drawOrder`;
  if (!keys.length) throw new CompileError(`${where}: no keys`, 'CE_COMPILE_TIMELINE_KEYS_EMPTY');
  const indexOf = new Map(slots.map((s, i) => [s.name, i]));

  const out: ModelKey[] = [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const time = keyTime(key.t);
    if (i > 0 && time <= (out[i - 1].time as number)) refuseKeyOrder(where, keys, i, time, out[i - 1].time as number);
    checkKeyTime(where, time, key.t, duration);
    // No offsets = "back to the setup draw order", which is the parser's own
    // encoding for it. An empty array means the same thing and is written the
    // same way, so that two spellings cannot emit two different files.
    if (!key.offsets?.length) {
      out.push({ time });
      continue;
    }
    const seen = new Set<string>();
    const entries: Array<{ slot: string; offset: number }> = [];
    for (const off of key.offsets) {
      const index = indexOf.get(off.slot);
      if (index === undefined) {
        throw new CompileError(`${where} at t=${key.t}: slot "${off.slot}" is not one this rig emits`, 'CE_COMPILE_DRAW_ORDER_SLOT_UNKNOWN');
      }
      if (seen.has(off.slot)) {
        throw new CompileError(`${where} at t=${key.t}: slot "${off.slot}" is offset twice in one key`, 'CE_COMPILE_DRAW_ORDER_SLOT_DUPLICATE');
      }
      if (!Number.isInteger(off.offset)) {
        throw new CompileError(`${where} at t=${key.t}: slot "${off.slot}" offset ${off.offset} is not a whole number`, 'CE_COMPILE_DRAW_ORDER_OFFSET_NONINTEGER');
      }
      const landing = index + off.offset;
      if (landing < 0 || landing >= slots.length) {
        throw new CompileError(
          `${where} at t=${key.t}: slot "${off.slot}" is at index ${index} and offset ${off.offset} puts it at ` +
            `${landing}, outside the ${slots.length} emitted slots`, 'CE_COMPILE_DRAW_ORDER_OFFSET_OUTSIDE_SLOTS',
        );
      }
      seen.add(off.slot);
      entries.push({ slot: off.slot, offset: off.offset });
    }
    // In the order the spec states the moves: the setup-order sort the parser
    // needs is the Spine emitter's (`emitDrawOrderKey`, issue #921).
    out.push({ time, offsets: entries });
  }
  return out;
}

/**
 * The whole-animation event timeline (`animations.<a>.events`).
 *
 * Four refusals, and the reason each one is here is a different failure mode of
 * `readAnimation`'s event branch (SkeletonJson.ts:1238-1261):
 *
 *   1. **The name must be declared.** `skeletonData.findEvent` returns null and
 *      the parser throws `Event not found` — one of the format's few loud
 *      failures, but it throws in the CONSUMER's process, which is late. Refused
 *      here so the message can name the rig spec's `events` block instead.
 *   2. **Key times must not go backwards.** The loop writes frame `i` from key
 *      `i` in ARRAY order and never sorts, so a time that decreases produces an
 *      `EventTimeline` whose frames are out of order. Nothing throws; the
 *      timeline's search simply stops finding the firings behind the fold. Equal
 *      times are legal and deliberate — two different events on the same frame is
 *      an ordinary thing to want — so this is non-decreasing, not the strictly
 *      increasing rule a value track lives under (a value track has one value per
 *      time and two keys at one time is a contradiction; two firings are not).
 *   3. **`volume`/`balance` need the event to carry `audio`.** `:1254-1257` reads
 *      them only inside `if (event.data.audioPath)`, so on a silent event they
 *      are dropped without a word.
 *   4. **A key past the declared duration.** The same `checkKeyTime` every other
 *      timeline goes through: a firing after the end never fires (issue #54 was
 *      exactly this shape on an attachment reveal).
 */
export function compileEvents(
  keys: MotionEventKey[],
  animName: string,
  duration: number,
  events: Record<string, RigEvent>,
): ModelKey[] {
  const where = `animation "${animName}" events`;
  if (!keys.length) throw new CompileError(`${where}: no keys`, 'CE_COMPILE_TIMELINE_KEYS_EMPTY');

  const out: ModelKey[] = [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (typeof key.name !== 'string' || key.name.length === 0) {
      throw new CompileError(`${where}: key ${i} has no "name"; an event key fires an event by name`, 'CE_COMPILE_EVENT_KEY_NAME_MISSING');
    }
    const declared = events[key.name];
    if (declared === undefined) {
      const known = Object.keys(events);
      throw new CompileError(
        `${where} at t=${key.t}: event "${key.name}" is not declared in the rig spec's "events" block; ` +
          (known.length ? `declared: ${known.join(', ')}` : 'that block is empty or absent'), 'CE_COMPILE_EVENT_KEY_EVENT_UNKNOWN',
      );
    }
    const time = keyTime(key.t);
    if (i > 0 && time < (out[i - 1].time as number)) {
      throw new CompileError(
        `${where}: key times must not go backwards (at t=${key.t}, after t=${String(out[i - 1].time)}) — ` +
          'the parser writes frames in array order and never sorts them', 'CE_COMPILE_EVENT_KEY_TIMES_BACKWARDS',
      );
    }
    checkKeyTime(where, time, key.t, duration);

    const entry: ModelKey = { time, name: key.name };
    if (key.int !== undefined) {
      if (!Number.isInteger(key.int)) {
        throw new CompileError(`${where} at t=${key.t}: int ${String(key.int)} is not an integer`, 'CE_COMPILE_EVENT_KEY_INT_INVALID');
      }
      entry.int = key.int;
    }
    if (key.float !== undefined) {
      if (!Number.isFinite(key.float)) {
        throw new CompileError(`${where} at t=${key.t}: float ${String(key.float)} is not finite`, 'CE_COMPILE_EVENT_KEY_FLOAT_NONFINITE');
      }
      entry.float = f32(key.float);
    }
    if (key.string !== undefined) {
      if (typeof key.string !== 'string') {
        throw new CompileError(`${where} at t=${key.t}: string ${JSON.stringify(key.string)} is not a string`, 'CE_COMPILE_EVENT_KEY_STRING_INVALID');
      }
      entry.string = key.string;
    }
    for (const field of ['volume', 'balance'] as const) {
      const v = key[field];
      if (v === undefined) continue;
      if (declared.audio === undefined) {
        throw new CompileError(
          `${where} at t=${key.t}: ${field} is set but event "${key.name}" declares no "audio"; ` +
            `the parser reads ${field} only for an event with an audio path, so it would be dropped in silence`, 'CE_COMPILE_EVENT_AUDIO_OVERRIDE_NO_AUDIO',
        );
      }
      if (!Number.isFinite(v)) throw new CompileError(`${where} at t=${key.t}: ${field} ${String(v)} is not finite`, 'CE_COMPILE_EVENT_AUDIO_NUMBER_NONFINITE');
      entry[field] = f32(v);
    }
    out.push(entry);
  }
  return out;
}

/**
 * An IK or transform constraint keyed over time — `animations.<a>.<group>.<name>`.
 *
 * One function for both because the two differ only in their field table: the
 * group is one unnamed timeline per constraint, every field is optional with a
 * per-key default, and the curve concatenates four numbers per channel in field
 * order. `CONSTRAINT_TIMELINES` holds what differs.
 *
 * 🚨 The refusal that is not obvious is the **uniform field set**. In this format
 * a key does not inherit anything from the key before it: `getValue(keyMap,
 * "softness", 0)` is read fresh per key, so a track written as
 *
 * ```
 * { "t": 0, "mix": 1, "softness": 20 },  { "t": 1, "mix": 0 }
 * ```
 *
 * does not hold softness at 20 and fade the mix out — it snaps softness to 0 at
 * t=1 and interpolates from 20 down to 0 on the way, which is a thing the author
 * did not write and cannot see. It loads, it plays, and it is wrong. So every key
 * of a track has to name the same fields; stating the default explicitly is the
 * way to opt in.
 *
 * ⚠️ The values a curve is built between are the **effective** ones — the
 * author's number where there is one, the parser's default where there is not.
 * That is reading the format, not inventing a value: it is exactly what the
 * runtime will interpolate, and a bezier built against anything else would
 * describe a curve the player does not play.
 *
 * 🚨 `rigFlags` is the same reading applied one level up, for the three ik
 * booleans (issue #273). The parser reads them per KEY as well as on the
 * constraint, with the same defaults in both places, so an ik timeline whose keys
 * omit `bendPositive` does not inherit the rig's — it asserts `true`, and a rig
 * that declared `false` bends the other way for the whole animation with the
 * field still sitting in the file. Every key therefore carries the EFFECTIVE
 * direction: the motion's where the motion states one, and the rig's where it
 * does not.
 *
 * **A motion key may still override.** The format keys these per key on purpose
 * — they are stepped by nature, and a bend that flips partway through an
 * animation is a real thing to write — so a track that states a flag on every key
 * is honoured as written, whatever the rig says. That is also what the editor's
 * own export does: spineboy-pro declares `bendPositive: false` on both leg chains
 * and restates it on every key of all six ik timelines that touch them. What
 * changes here is only the silent case.
 */
export function compileConstraintTrack(
  refuseKeyOrder: RefuseKeyOrder,
  group: 'ik' | 'transform',
  track: MotionIkTrack | MotionTransformTrack,
  motion: MotionSpec,
  animName: string,
  duration: number,
  /** The ik constraint's three booleans in effect, by field. Empty for `transform`. */
  rigFlags: Record<string, boolean>,
): ModelKey[] {
  const shape = CONSTRAINT_TIMELINES[group];
  const article = group === 'ik' ? 'an' : 'a';
  const where = `animation "${animName}" ${group} constraint "${track.constraint}"`;
  const keys = track.keys;
  // An array by the time this runs (`parseMotionSpec`); an EMPTY one is a
  // format rule rather than a shape — the parser reads key 0, finds nothing and
  // skips the timeline, which is assertion A34's silent case.
  if (keys.length === 0) throw new CompileError(`${where}: no keys`, 'CE_COMPILE_TIMELINE_KEYS_EMPTY');

  const read = (key: MotionIkTrack['keys'][number] | MotionTransformTrack['keys'][number], field: string): unknown =>
    (key as unknown as Record<string, unknown>)[field];
  const named = (key: MotionIkTrack['keys'][number] | MotionTransformTrack['keys'][number]): string[] =>
    [...shape.channels, ...shape.flags].map((c) => c.field).filter((field) => read(key, field) !== undefined);

  // The uniform-field-set rule, checked against key 0 so the message can name the
  // key that differs rather than "some key".
  const first = named(keys[0]);
  const firstSet = new Set(first);
  keys.forEach((key, i) => {
    if (i === 0) return;
    const here = named(key);
    for (const field of here) {
      if (firstSet.has(field)) continue;
      throw new CompileError(
        `${where}: key ${i} (t=${key.t}) names "${field}" and key 0 does not. Every key of ${article} ${group} timeline ` +
          'is read with its own default, so a field stated on some keys and not others snaps to the default on ' +
          'the rest — state it on every key or on none.', 'CE_COMPILE_CONSTRAINT_KEY_FIELD_ADDED',
      );
    }
    for (const field of first) {
      if (here.includes(field)) continue;
      throw new CompileError(
        `${where}: key 0 names "${field}" and key ${i} (t=${key.t}) does not. Every key of ${article} ${group} timeline ` +
          `is read with its own default, so "${field}" would snap to ` +
          `${JSON.stringify(defaultOf(shape, field))} at t=${key.t} — state it on every key or on none.`, 'CE_COMPILE_CONSTRAINT_KEY_FIELD_OMITTED',
      );
    }
  });

  /** The value the runtime will see for `field` on this key: authored, or default. */
  const effective = (key: MotionIkTrack['keys'][number] | MotionTransformTrack['keys'][number], channel: ConstraintChannel): number => {
    const v = read(key, channel.field);
    if (v !== undefined) return v as number;
    if (channel.inheritsFrom === undefined) return channel.dflt;
    const inherited = read(key, channel.inheritsFrom);
    return inherited === undefined ? channel.dflt : (inherited as number);
  };

  const out: ModelKey[] = [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const next = keys[i + 1];
    const time = keyTime(key.t);
    if (i > 0 && time <= (out[i - 1].time as number)) refuseKeyOrder(where, keys, i, time, out[i - 1].time as number);
    checkKeyTime(where, time, key.t, duration);

    const entry: ModelKey = { time };
    for (const channel of shape.channels) {
      const v = read(key, channel.field);
      if (v === undefined) continue;
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        throw new CompileError(`${where} (t=${key.t}): ${channel.field} is ${JSON.stringify(v)}, not a finite number`, 'CE_COMPILE_CONSTRAINT_KEY_NUMBER_NONFINITE');
      }
      const bounds = shape.range[channel.field];
      if (bounds && (v < bounds[0] || v > bounds[1])) {
        throw new CompileError(
          `${where} (t=${key.t}): ${channel.field} is ${v}, outside ${bounds[0]}..${
            bounds[1] === Infinity ? '∞' : bounds[1]
          } — the runtime documents it as ${channel.field === 'mix' ? 'a percentage 0-1' : 'a distance'}`, 'CE_COMPILE_CONSTRAINT_KEY_RANGE_INVALID',
        );
      }
      entry[channel.field] = f32(v);
    }
    for (const flag of shape.flags) {
      const v = read(key, flag.field);
      if (v === undefined) {
        // The constraint's flag in effect, held on this key because the parser
        // reads the flag per key and does not inherit it. The model key holds
        // every flag in effect; the Spine emitter writes one only where it
        // differs from the per-key default (`emitAnimations`, issue #921).
        const carried = rigFlags[flag.field];
        if (carried !== undefined) entry[flag.field] = carried;
        continue;
      }
      if (typeof v !== 'boolean') {
        throw new CompileError(`${where} (t=${key.t}): ${flag.field} is ${JSON.stringify(v)}, not true or false`, 'CE_COMPILE_CONSTRAINT_KEY_FLAG_NOT_BOOLEAN');
      }
      entry[flag.field] = v;
    }

    if (key.ease !== undefined && key.curve !== undefined) {
      throw new CompileError(`${where}: a key carries both a named easing and a raw curve; pick one`, 'CE_COMPILE_KEY_EASING_AND_CURVE');
    }
    if (key.curve !== undefined) {
      if (!next) throw new CompileError(`${where}: last key carries a curve but has nothing to ease to`, 'CE_COMPILE_LAST_KEY_CURVE');
      entry.curve = rawCurve(key.curve, shape.channels.length, where, String(key.t));
    } else if (key.ease !== undefined && next) {
      if (key.ease === 'stepped') {
        entry.curve = 'stepped';
      } else {
        const handles = motion.easings?.[key.ease];
        if (!handles) throw new CompileError(`${where}: unknown easing "${key.ease}"`, 'CE_COMPILE_KEY_EASING_UNKNOWN');
        const t2 = keyTime(next.t);
        entry.curve = easingCurve(
          handles,
          time,
          t2,
          shape.channels.map((channel) => effective(key, channel)),
          shape.channels.map((channel) => effective(next, channel)),
        );
      }
    } else if (key.ease !== undefined && !next) {
      throw new CompileError(`${where}: last key carries an easing but has nothing to ease to`, 'CE_COMPILE_LAST_KEY_EASING');
    }
    out.push(entry);
  }
  return out;
}

/** The parser default for one field of a constraint timeline, for a message. */
function defaultOf(shape: ConstraintTimelineShape, field: string): number | boolean {
  const channel = shape.channels.find((c) => c.field === field);
  if (channel) return channel.dflt;
  return shape.flags.find((f) => f.field === field)?.dflt ?? 0;
}

/**
 * One attachment's geometry keyed over time —
 * `animations.<a>.attachments.<skin>.<slot>.<attachment>.deform`.
 *
 * ⭐ Every refusal below is a silent failure of the parser's own deform branch,
 * and the first is the one that matters most:
 *
 *   1. **A run that does not fit.** The parser copies with
 *      `Utils.arrayCopy(vertices, 0, deform, start, vertices.length)` into a
 *      `Float32Array` sized from the attachment. Writing past the end of a typed
 *      array is a **no-op in JavaScript** — no throw, no warning — so a run one
 *      pair too long, or aimed at the wrong attachment, loses its tail and
 *      deforms part of the mesh correctly. That is the worst possible failure
 *      shape: it looks almost right.
 *   2. **`fromVertex` where a vertex is not one pair.** See below.
 *   3. **A key that carries both a run and no room for one**, or a non-finite
 *      offset — a NaN in the deform array propagates into world vertices.
 *
 * ⛔ What is **not** refused, and was until issue #576: an odd `offset` or an odd
 * run length. Both are raw copies at raw indices in both readers, both are what a
 * trimmed editor delta looks like, and neither has a second spelling — see the
 * clause in the loop below and the one in `deformStart`.
 *
 * `fromVertex` is rigc's own field and the reason it exists is issue #89's
 * observation: a deform key is the only key in the format whose meaning depends
 * on the attachment it is attached to, and an author reasons in vertices while
 * the array is indexed in influences. On an **unweighted** attachment the two
 * coincide, so the translation is exact. On a **weighted** one it is exact only
 * where each vertex the run covers has exactly ONE bone on it; with two bones a
 * vertex occupies two pairs and "move vertex 3 by (dx, dy)" is not a statement
 * the array can hold — the world offset would be
 * `Σ weightᵦ · Mᵦ · (dx, dy)`, which equals `(dx, dy)` only if every influencing
 * bone happens to share one world matrix. So that case is refused by name and
 * `offset` stays available for an author who really is writing bind-space
 * offsets per influence.
 *
 * ⭐ **A `transform` key is not in that bind, and since issue #389 it is not
 * refused for it.** The difference is where the numbers come from: `fromVertex`
 * hands rigc a pair the AUTHOR wrote, in a space only the author knows, and
 * rigc will not guess which. A model states a displacement rigc evaluates
 * itself, so it can put that displacement in world and push it into each
 * influence through that bone's own inverse — `Σ wᵢ · Mᵢ · Mᵢ⁻¹ · D = D`, with
 * nothing guessed. What survives is the one case the identity does not cover: a
 * vertex whose weights do not close at 1.
 */
/**
 * One sequence timeline — `animations.<a>.attachments.<skin>.<slot>.<attachment>.sequence`
 * — keyed on an attachment that carries a numbered series (issue #729).
 *
 * The key's own shape (`mode` among the seven, a whole `index`, a delay the
 * parser will not divide by zero) is `parseMotionSpec`'s; what is refused here
 * needs the emitted attachment:
 *
 *   - an attachment with no `sequence` block. The parser gives every region and
 *     mesh a one-region series (`readSequence(null)` is `new Sequence(1,
 *     false)`), so the timeline loads and every mode shows that one region —
 *     measured: a `loop` key on a plain region showed it at every time.
 *   - an `index` at or past the series' `count`. `Sequence.resolveIndex` clamps
 *     it to the last frame (measured: `hold` at index 5 of 4 showed frame 4).
 *   - a linked mesh that plays its source's timelines (`timelines` absent or
 *     true). Its `timelineAttachment` is the SOURCE (`SkeletonJson.js:437-448`),
 *     and `SequenceTimeline.applyToSlot` returns unless the slot's attachment's
 *     `timelineAttachment` is the one the timeline was built for — so a key
 *     aimed at the link itself is applied to nothing.
 *
 * Fields are emitted exactly as stated: an omitted `mode` is the parser's
 * `"hold"`, an omitted `index` its 0, an omitted `delay` the previous key's —
 * none of which the compiler writes for the spec.
 */
export function compileSequenceTrack(
  refuseKeyOrder: RefuseKeyOrder,
  track: MotionSequenceTrack,
  duration: number,
  attachment: SkinTableEntry,
  where: string,
): ModelKey[] {
  const series =
    attachment.kind === 'region' || attachment.kind === 'mesh' || attachment.kind === 'linkedmesh' ? attachment.sequence : undefined;
  if (series === undefined) {
    throw new CompileError(
      `${where}: attachment "${track.attachment}" carries no "sequence" block, so there is no series to step. The ` +
        'parser gives every region and mesh a series of ONE region (`readSequence(null)` is `new Sequence(1, ' +
        'false)`), so this timeline would load and show that region under every mode at every time. Give the ' +
        'attachment a "sequence" in the rig spec, or remove the track.', 'CE_COMPILE_SEQUENCE_ATTACHMENT_NO_SERIES',
    );
  }
  if (attachment.kind === 'linkedmesh' && attachment.timelines) {
    const source = attachment.source;
    throw new CompileError(
      `${where}: attachment "${track.attachment}" is a linked mesh that plays its source's timelines ("timelines" ` +
        `is not false), so its \`timelineAttachment\` is "${source}" (\`SkeletonJson.js:437-448\`) and ` +
        '`SequenceTimeline` applies only where the slot\'s attachment\'s `timelineAttachment` is the one it was ' +
        `built for — a key aimed at the link is applied to nothing. Key "${source}" instead (the link steps its own ` +
        'series by it), or set "timelines": false on the link.', 'CE_COMPILE_SEQUENCE_LINK_TIMELINE_INERT',
    );
  }
  if (track.keys.length === 0) throw new CompileError(`${where}: no keys`, 'CE_COMPILE_TIMELINE_KEYS_EMPTY');
  const out: ModelKey[] = [];
  for (let i = 0; i < track.keys.length; i++) {
    const key = track.keys[i];
    const time = keyTime(key.t);
    if (i > 0 && time <= (out[i - 1].time as number)) refuseKeyOrder(where, track.keys, i, time, out[i - 1].time as number);
    checkKeyTime(where, time, key.t, duration);
    if (key.index !== undefined && key.index >= series.count) {
      throw new CompileError(
        `${where} (t=${key.t}): index ${key.index} is past the end of a ${series.count}-frame series (frames 0 to ` +
          `${series.count - 1}). \`Sequence.resolveIndex\` clamps it to the last frame, so the key would start on a ` +
          'frame it does not name. `index` is 0-based.', 'CE_COMPILE_SEQUENCE_KEY_INDEX_OUTSIDE_SERIES',
      );
    }
    const entry: ModelKey = { time };
    if (key.mode !== undefined) entry.mode = key.mode;
    if (key.index !== undefined) entry.index = key.index;
    if (key.delay !== undefined) entry.delay = f32(key.delay);
    out.push(entry);
  }
  return out;
}

export function compileDeformTrack(
  refuseKeyOrder: RefuseKeyOrder,
  track: MotionDeformTrack,
  motion: MotionSpec,
  animName: string,
  duration: number,
  geometry: DeformGeometry,
  generated: CompileResult['deformTransforms'],
  depthWorld: DeformGeometry | null = null,
): ModelKey[] {
  const skin = track.skin ?? 'default';
  const where = `animation "${animName}" deform ${skin}/${track.slot}/${track.attachment}`;
  const keys = track.keys;
  // An array by the time this runs (`parseMotionSpec`); an EMPTY one is a
  // format rule rather than a shape — the parser reads key 0, finds nothing and
  // skips the timeline, which is assertion A34's silent case.
  if (keys.length === 0) throw new CompileError(`${where}: no keys`, 'CE_COMPILE_TIMELINE_KEYS_EMPTY');

  const out: ModelKey[] = [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const time = keyTime(key.t);
    if (i > 0 && time <= (out[i - 1].time as number)) refuseKeyOrder(where, keys, i, time, out[i - 1].time as number);
    checkKeyTime(where, time, key.t, duration);
    // -- a key that states a MODEL rather than a run (issue #294) ------------
    //
    // Handled before everything below, because a transform key carries no
    // `vertices` and would otherwise be read as the format's "back to the setup
    // pose". The three refusals are the bounds the issue drew: a key states one
    // or the other, never both; a model covers every vertex, so a start index
    // has nothing to mean; and a model has to land each vertex somewhere
    // definite, which the arithmetic does for any weighting that closes at 1 and
    // for no weighting that does not (issue #389).
    if (key.transform !== undefined) {
      const evaluated = ('depth' in key.transform && key.transform.depth === true ? depthWorld : null) ?? geometry;
      if (key.vertices !== undefined && key.vertices !== null) {
        throw new CompileError(
          `${where} (t=${key.t}): the key carries both a "transform" and a "vertices" run, and they are two answers to ` +
            'one question. Authored offsets and a stated model do not combine, for the same reason a mesh cannot carry ' +
            'both a "generator" and authored geometry — drop one.', 'CE_COMPILE_DEFORM_TRANSFORM_AND_VERTICES',
        );
      }
      if (key.offset !== undefined || key.fromVertex !== undefined) {
        throw new CompileError(
          `${where} (t=${key.t}): the key states a "transform" and a start index. A transform is a model of the whole ` +
            `attachment and is evaluated over all ${evaluated.vertexCount} of its vertices, so it always starts at deform ` +
            'index 0. A model applied to part of a run leaves a step at the run\'s edge — write the partial run by hand ' +
            'if that is what you mean.', 'CE_COMPILE_DEFORM_TRANSFORM_START_INDEX',
        );
      }
      if (evaluated.setup === null) {
        throw new CompileError(
          `${where} (t=${key.t}): a "transform" states where every vertex of this attachment goes, and this one has a ` +
            `vertex the arithmetic cannot place — ${evaluated.setupWhy}. Fix the weights, or write the bind-space pairs ` +
            'yourself and start the run with "offset".', 'CE_COMPILE_DEFORM_TRANSFORM_SETUP_UNRESOLVED',
        );
      }
      const report = evaluateDeformTransform(
        key.transform,
        evaluated.setup,
        onModelGrid,
        `${where} (t=${key.t})`,
        evaluated.depth,
        evaluated.soft,
      );
      if (report.offsets.length !== evaluated.vertexCount * 2) {
        // Unreachable while `setup` is one pair per vertex, which is the whole
        // reason both are derived from the same walk. Stated rather than
        // assumed: a silent mismatch here is the overrun A35 exists for.
        throw new CompileError(
          `${where} (t=${key.t}): the transform produced ${report.offsets.length} numbers for ` +
            `${evaluated.vertexCount} vertices`, 'CE_COMPILE_DEFORM_TRANSFORM_OFFSET_COUNT',
        );
      }
      // -- one displacement per vertex -> one pair per influence (issue #389) -
      //
      // On a single-space attachment the two are the same array and this is a
      // no-op by construction. On a multi-influence one the model's output is a
      // WORLD displacement, and it reaches the deform array through each
      // influencing bone's own inverse: `Σ wᵢ · Mᵢ · Mᵢ⁻¹ · D = D`. The
      // displacement it expands is the ROUNDED one the report prints, so a
      // reader can reproduce every emitted pair from the audit rather than from
      // a second evaluation.
      const run = expandDeformToInfluences(report.offsets, evaluated);
      if (run.length !== evaluated.deformLength) {
        throw new CompileError(
          `${where} (t=${key.t}): the transform expanded to ${run.length} numbers and this attachment's deform ` +
            `array is ${evaluated.deformLength} long`, 'CE_COMPILE_DEFORM_TRANSFORM_RUN_LENGTH',
        );
      }
      generated.push({
        animation: animName,
        skin,
        slot: track.slot,
        attachment: track.attachment,
        time,
        ...report,
        // ⚠️ Which space the model was read in is not a detail: `radius`,
        // `about`, `from` and `to` all mean something different in world
        // coordinates, and a reader comparing two keys on two attachments has no
        // other way to know they were not evaluated alike. Said only on the path
        // where it is not the attachment's own space, so every existing report
        // prints exactly the lines it printed before.
        ...(evaluated.influenceBones === null
          ? {}
          : {
              expanded: run,
              derived: [
                ...report.derived,
                `evaluated at setup WORLD positions, because ${evaluated.vertexCount} vertices carry ` +
                  `${evaluated.deformLength / 2} influences; each displacement D is written into every influence as ` +
                  'Mᵢ⁻¹·D, so the runtime composes Σwᵢ·Mᵢ·Mᵢ⁻¹·D = D',
              ],
            }),
      });
      out.push({ time, vertices: run });
      continue;
    }
    if (key.offset !== undefined && key.fromVertex !== undefined) {
      throw new CompileError(
        `${where} (t=${key.t}): a key gives its start as "offset" (an index into the deform array) or as ` +
          '"fromVertex" (a vertex index rigc translates), never both', 'CE_COMPILE_DEFORM_START_SOURCES_CONFLICT',
      );
    }
    const run = key.vertices ?? null;
    if (run === null) {
      // The parser's own encoding for "no edit": with no `vertices` the deform is
      // the setup pose. `offset`/`fromVertex` would be pointing into nothing, and
      // two spellings of one key must not emit two different files.
      if (key.offset !== undefined || key.fromVertex !== undefined) {
        throw new CompileError(
          `${where} (t=${key.t}): the key has no "vertices", which is the format's way of saying "back to the ` +
            'setup pose" — so there is nothing for a start index to point at. Drop the offset, or give it a run.', 'CE_COMPILE_DEFORM_SETUP_KEY_START_INDEX',
        );
      }
      out.push({ time });
      continue;
    }
    if (!Array.isArray(run) || run.length === 0) {
      throw new CompileError(
        `${where} (t=${key.t}): "vertices" is ${JSON.stringify(key.vertices)}; give an array of x, y offsets, ` +
          'or omit it entirely for "back to the setup pose"', 'CE_COMPILE_DEFORM_VERTICES_NOT_ARRAY',
      );
    }
    // ⛔ No parity clause here, and its absence is the rule (issue #576).
    //
    // A run is copied, not decoded. `SkeletonJson`'s deform branch does
    // `Utils.arrayCopy(verticesValue, 0, deform, start, verticesValue.length)`
    // with `start` the key's own `offset`, and `SkeletonBinary` reads a count and
    // a start and fills `for (let v = start; v < end; v++) deform[v] = ...`.
    // Neither has any pair arithmetic to be misaligned against, so an ODD run is
    // legal, deterministic data: it writes the x and y of one vertex and the x of
    // the next, and that next y stays at its setup value.
    //
    // 🔒 The reason this cannot be "refused in THIS spec anyway" is that there is
    // no other spelling of it. Padding a `0` to make the run even is a different
    // animation wherever the setup y it lands on is non-zero, so a spec that
    // refuses an odd run is a spec no transcription of such a file can be written
    // in — and one is in this repository's own example corpus (`spineboy-pro`,
    // `hoverboard` / `hoverboard-board`: `offset: 1` and 147 numbers into a
    // 148-long array, the whole delta minus the leading zero the editor trimmed).
    //
    // What replaces it is the bound the runtime really has, below: the run has to
    // FIT. That one is the quiet defect — a copy past the end of a `Float32Array`
    // is a no-op in JavaScript — and it is unaffected by where a run starts or
    // how long it is. `A35_DEFORM_KEYS_FIT_THE_ATTACHMENT` measures the same
    // bound on the emitted file and has had no parity clause since issue #262;
    // until this was removed the two halves of rigc disagreed about what the
    // format holds, and the half that refused was the authoring half.
    for (const n of run) {
      if (typeof n !== 'number' || !Number.isFinite(n)) {
        throw new CompileError(`${where} (t=${key.t}): "vertices" holds a non-finite value ${JSON.stringify(n)}`, 'CE_COMPILE_DEFORM_VERTEX_VALUE_NONFINITE');
      }
    }
    const start = deformStart(key, run.length, geometry, where);
    if (start + run.length > geometry.deformLength) {
      throw new CompileError(
        `${where} (t=${key.t}): the run starts at deform index ${start} and is ${run.length} long, which ends at ` +
          `${start + run.length}; this attachment's deform array is ${geometry.deformLength} long ` +
          `(${geometry.weighted ? `${geometry.deformLength / 2} bone influences` : `${geometry.vertexCount} vertices`}). ` +
          'The parser copies into a Float32Array, so everything past the end is dropped without a word.', 'CE_COMPILE_DEFORM_RUN_OUTSIDE_ATTACHMENT',
      );
    }
    const entry: ModelKey = { time };
    // `offset` defaults to 0 in the parser and the editor omits it there, so an
    // authored 0, an authored `fromVertex: 0` and an absent start all emit the
    // same bytes — one meaning, one file.
    if (start !== 0) entry.offset = start;
    entry.vertices = run.map(f32);
    out.push(entry);
  }
  // Curves go on in a second pass because a key's curve depends on the NEXT key's
  // emitted geometry — a named easing over a hold is `stepped` — and that
  // geometry is only known once the next key has been through the checks above.
  for (let i = 0; i < out.length; i++) deformKeyCurve(out[i], keys[i], keys, i, motion, where, out[i + 1]);
  return out;
}

/**
 * A stated model's per-vertex displacement, as the deform array holds it.
 *
 * Two encodings once more, and the caller does not choose between them —
 * `influenceBones` does, because it is null exactly when `setup` was already the
 * array's own space:
 *
 *   one space  — the displacements ARE the array, returned untouched. This is
 *                every `transform` key that compiled before issue #389, and
 *                returning the same array object is what makes that visibly
 *                true rather than arithmetically true.
 *   several    — `D` is in world, and influence `i` of a vertex gets
 *                `Mᵢ⁻¹ · D` (rotation and scale, no translation), which the
 *                runtime sums back to `D · Σ wᵢ = D`.
 *
 * ⚠️ `toBoneLocalVector` and not `toBoneLocal`: a displacement has no origin to
 * subtract, and subtracting one would move the vertex by the bone's own
 * position. The coordinate contract lives in `src/transform.ts` and this reads
 * it rather than restating it.
 */
function expandDeformToInfluences(displacements: number[], geometry: DeformGeometry): number[] {
  const perInfluence = geometry.influenceBones;
  if (perInfluence === null) return displacements;
  const counts = geometry.boneCounts ?? [];
  const out: number[] = [];
  for (let v = 0, k = 0; v < counts.length; v++) {
    const dx = displacements[2 * v];
    const dy = displacements[2 * v + 1];
    for (let n = 0; n < counts[v]; n++, k++) {
      const [bx, by] = toBoneLocalVector(perInfluence[k], dx, dy);
      out.push(f32(bx), f32(by));
    }
  }
  return out;
}

/**
 * Where in the deform array this key's run begins.
 *
 * `offset` is that index outright — any index the array holds, odd ones included
 * (issue #576). `fromVertex` is a vertex index, and turning one into the other is
 * exact only where a vertex occupies exactly one pair — which is every vertex of
 * an unweighted attachment and only the single-bone vertices of a weighted one.
 */
function deformStart(
  key: MotionDeformTrack['keys'][number],
  runLength: number,
  geometry: DeformGeometry,
  where: string,
): number {
  if (key.offset !== undefined) {
    if (!Number.isInteger(key.offset) || key.offset < 0) {
      throw new CompileError(
        `${where} (t=${key.t}): offset is ${JSON.stringify(key.offset)}; it is an index into the deform array, so a whole number ≥ 0`, 'CE_COMPILE_DEFORM_OFFSET_INVALID',
      );
    }
    // ⛔ An odd `offset` is not refused either, and it went the same way as the
    // run's own length (issue #576). The refusal that stood here read an odd
    // start as a `fromVertex` typed into the wrong field — a real mistake, but
    // this caught exactly the half of it whose index happens to be odd:
    // `offset: 4` meant as vertex 4 is the same mistake, lands on vertex 2, and
    // was always accepted. What it did refuse was every faithful transcription of
    // a trimmed editor run, one of which ships in `examples/` — `spineboy-pro`'s
    // `hoverboard-board` starts at 1. A rule that filters one parity of a
    // confusion it cannot see, at the price of a construct the format holds, is
    // the wrong instrument; `A35` dropped the same clause in issue #262.
    return key.offset;
  }
  if (key.fromVertex === undefined) return 0;
  const from = key.fromVertex;
  if (!Number.isInteger(from) || from < 0) {
    throw new CompileError(`${where} (t=${key.t}): fromVertex is ${JSON.stringify(from)}; it is a vertex index, so a whole number ≥ 0`, 'CE_COMPILE_DEFORM_FROM_VERTEX_INVALID');
  }
  // ⌈⌉ rather than ÷, because an odd run REACHES a last vertex without covering
  // it: its final number is that vertex's x and the y beside it stays at setup
  // (issue #576). The bound below is about which vertices the run reaches, so the
  // half-reached one counts — and on a weighted attachment its influence count is
  // checked with the rest.
  const covered = Math.ceil(runLength / 2);
  if (from + covered > geometry.vertexCount) {
    throw new CompileError(
      `${where} (t=${key.t}): fromVertex ${from} plus ${covered} vertex offset(s) runs to vertex ${from + covered}, ` +
        `and the attachment has ${geometry.vertexCount}`, 'CE_COMPILE_DEFORM_FROM_VERTEX_OUTSIDE_ATTACHMENT',
    );
  }
  if (!geometry.weighted) return from * 2;
  const counts = geometry.boneCounts!;
  for (let v = from; v < from + covered; v++) {
    if (counts[v] === 1) continue;
    throw new CompileError(
      `${where} (t=${key.t}): "fromVertex" counts VERTICES, and this attachment is weighted — its deform array ` +
        `holds one x, y pair per bone INFLUENCE, and vertex ${v} has ${counts[v]} of them. One offset per vertex ` +
        'is not a thing that array can hold: the world offset of a multi-bone vertex is the weighted sum of a ' +
        'per-bone offset in each bone\'s own bind space, so rigc will not guess one for you. Either key the ' +
        'control bone instead, or write the bind-space pairs yourself and start the run with "offset" ' +
        `(vertex ${from} starts at deform index ${2 * counts.slice(0, from).reduce((a, b) => a + b, 0)}).`, 'CE_COMPILE_DEFORM_WEIGHTED_FROM_VERTEX_AMBIGUOUS',
    );
  }
  let start = 0;
  for (let v = 0; v < from; v++) start += counts[v];
  return start * 2;
}

/**
 * A deform key's curve.
 *
 * One channel, and it is not any value in `vertices`: `readCurve(curve, timeline,
 * bezier, frame, 0, time, time2, 0, 1, 1)` builds the cubic between **0 and 1**,
 * the fraction of the way from this key's geometry to the next one's. So a named
 * easing here is the same shape it would be anywhere, applied to the blend rather
 * than to a coordinate, and a raw curve is four numbers whose value axis is 0..1.
 */
function deformKeyCurve(
  entry: ModelKey,
  key: MotionDeformTrack['keys'][number],
  keys: MotionDeformTrack['keys'],
  index: number,
  motion: MotionSpec,
  where: string,
  /** The next key AS EMITTED, or undefined on the last key. */
  next: ModelKey | undefined,
): ModelKey {
  if (key.ease !== undefined && key.curve !== undefined) {
    throw new CompileError(`${where}: a key carries both a named easing and a raw curve; pick one`, 'CE_COMPILE_KEY_EASING_AND_CURVE');
  }
  if (key.curve !== undefined) {
    if (next === undefined) throw new CompileError(`${where}: last key carries a curve but has nothing to ease to`, 'CE_COMPILE_LAST_KEY_CURVE');
    entry.curve = rawCurve(key.curve, 1, where, String(key.t));
    return entry;
  }
  if (key.ease === undefined) return entry;
  if (next === undefined) throw new CompileError(`${where}: last key carries an easing but has nothing to ease to`, 'CE_COMPILE_LAST_KEY_EASING');
  if (key.ease === 'stepped') {
    entry.curve = 'stepped';
    return entry;
  }
  const handles = motion.easings?.[key.ease];
  if (!handles) throw new CompileError(`${where}: unknown easing "${key.ease}"`, 'CE_COMPILE_KEY_EASING_UNKNOWN');
  // The one channel runs 0 -> 1; the VALUE being held is the geometry, so the
  // hold test compares the two keys' runs rather than those two constants.
  entry.curve = easingCurve(handles, entry.time as number, keyTime(keys[index + 1].t), [0], [1], sameDeform(entry, next));
  return entry;
}

/**
 * True when two deform keys, AS EMITTED, describe one geometry.
 *
 * A deform key's value is its run — `vertices` starting at `offset` — and the
 * parser reads everything outside the run, and a key with no `vertices` at all,
 * as zero offset from the setup pose. So a run of zeros, a shorter run and no run
 * are three spellings of one geometry, and the comparison expands both keys onto
 * the same index range before reading them. The runs are already `f32`'d.
 */
function sameDeform(a: ModelKey, b: ModelKey): boolean {
  const runOf = (k: ModelKey): { start: number; run: number[] } => ({
    start: typeof k.offset === 'number' ? k.offset : 0,
    run: Array.isArray(k.vertices) ? (k.vertices as number[]) : [],
  });
  const at = (r: { start: number; run: number[] }, i: number): number =>
    i >= r.start && i < r.start + r.run.length ? r.run[i - r.start] : 0;
  const ra = runOf(a);
  const rb = runOf(b);
  const end = Math.max(ra.start + ra.run.length, rb.start + rb.run.length);
  for (let i = 0; i < end; i++) if (at(ra, i) !== at(rb, i)) return false;
  return true;
}
