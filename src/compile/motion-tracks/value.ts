import { CompileError } from '../../errors.ts';
import type { ModelKey } from '../../model.ts';
import type { MotionSpec, MotionValueTrack } from '../../types.ts';
import { physicsKeyRefusal } from '../../timelines.ts';
import { checkKeyTime, type ValueTrackShape } from '../keys-colour.ts';
import { trackFloat, trackTime, type RefuseKeyOrder } from './key.ts';
import { easingHandles, namedCurve, rawCurve } from './curves.ts';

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
  const shape = Object.hasOwn(shapes, track.property) ? shapes[track.property] : undefined;
  if (!shape) throw new CompileError(`animation "${animName}": ${kind} "${target}" has no property "${track.property}"`, 'CE_COMPILE_VALUE_TIMELINE_PROPERTY_UNKNOWN');
  const where = `animation "${animName}" ${kind} "${target}" ${track.property}`;
  if (!track.keys.length) throw new CompileError(`${where}: no keys`, 'CE_COMPILE_TIMELINE_KEYS_EMPTY');

  const out: ModelKey[] = [];
  for (let i = 0; i < track.keys.length; i++) {
    const key = track.keys[i];
    const next = track.keys[i + 1];
    const time = trackTime(where, key.t + shift);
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
      if (key.ease !== undefined || key.curve !== undefined) {
        // A reset has no interpolation channel. A raw curve would disappear here.
        const at = key.ease ? where : `${where} ${JSON.stringify(key)}`;
        throw new CompileError(`${at}: an event timeline cannot carry an easing`, 'CE_COMPILE_EVENT_TIMELINE_EASING');
      }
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
      entry[field] = trackFloat(where, field, v[c]);
    });
    if (key.ease !== undefined && key.curve !== undefined) {
      throw new CompileError(`${where}: a key carries both a named easing and a raw curve; pick one`, 'CE_COMPILE_KEY_EASING_AND_CURVE');
    }
    if (key.curve !== undefined) {
      if (!next) throw new CompileError(`${where}: last key carries a curve but has nothing to ease to`, 'CE_COMPILE_LAST_KEY_CURVE');
      entry.curve = rawCurve(key.curve, shape.fields.length, where, String(key.t));
    } else if (key.ease !== undefined && next) {
      if (key.ease === 'stepped') {
        entry.curve = 'stepped';
      } else {
        const handles = easingHandles(motion, key.ease, where);
        if (!Array.isArray(next.v)) throw new CompileError(`${where}: next key value must be an array`, 'CE_COMPILE_NEXT_KEY_VALUE_NOT_ARRAY');
        const t2 = trackTime(where, next.t + shift);
        entry.curve = namedCurve(where, handles, time, t2, key.v as number[], next.v as number[]);
      }
    } else if (key.ease !== undefined && !next) {
      throw new CompileError(`${where}: last key carries an easing but has nothing to ease to`, 'CE_COMPILE_LAST_KEY_EASING');
    }
    out.push(entry);
  }
  return out;
}
