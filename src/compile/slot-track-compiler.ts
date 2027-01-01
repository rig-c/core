import { CompileError } from '../errors.ts';
import { type ModelKey } from '../model.ts';
import { float32Step } from '../timelines.ts';
import { type MotionSpec, type MotionValueTrack } from '../types.ts';
import { keyTime, checkKeyTime, slotTrackShape } from './keys-colour.ts';
import { compileSlotTrack, type SlotAttachmentIndex } from './slot-track.ts';

/**
 * The one refusal for a key that does not come after the key before it, for
 * every timeline kind (issue #1506) — six call sites used to spell it six times.
 *
 * It names both keys by index and authored time, because the time alone does
 * not say which pair to look at: a generated phrase of four one-second cycles,
 * each written t = 0…1, collides at every cycle boundary, and `(at t=1)` read
 * the same as an ordinary slip. When the two keys share a time AND the keys
 * after the pair repeat the spacing of the keys before it, the period is read
 * off the keys themselves — the second key's time less the first key's — and
 * the message says that the closing key of one cycle is the opening key of the
 * next. Nothing else is inferred: a duplicate with no keys after it, or with
 * keys that do not repeat, carries the pair alone, and the declared `loop` is
 * not consulted because it is a player hint (§4.1) and the boundary is the same
 * either way. The fix is phrased from the runtime rather than from taste:
 * `Animation.apply` wraps a looping time as `time % duration` and the last
 * frame of every curve timeline is stepped, so a track that stops short of its
 * period holds its last key until the wrap rather than easing into t = 0.
 *
 * ⚠️ The repetition is compared in authored seconds within one float32 step of
 * the later key (`float32Step`) — `lag`/`stagger` shift every key of a track by
 * the same amount, so the spacing is the same before and after them.
 *
 * 🔒 **Every key after the pair is held to its periodic position, not a window
 * of them** (issue #1525). The cycle is the `i` keys before the opening key —
 * key 0 through the closing key `i − 1` — and the key `j` places after the
 * opening one must sit at `keys[j mod i].t + period × (1 + floor(j / i))`. A
 * window of `min(i − 1, keys.length − 1 − i)` keys read a phrase of two keys,
 * a duplicate, then one key on the spacing and one off it — the shape
 * `0, a, a, 2a, 2a + b` with `b` not `a` — as a cycle, because the key off the
 * spacing sat past the window. The exam's shape — four cycles of five keys,
 * each written from its start to its end, so the boundary key repeats at keys
 * 4/5, 9/10 and 14/15 — still reads as one: the duplicates further on are the
 * same rule at `j mod i = 0`.
 *
 * 🔒 **The cycle sentence needs the two keys to share an AUTHORED time** (issue
 * #1525), not a stored one: `keyTime` puts a key on the largest float32 not
 * above its time, so two times the author wrote apart can be stored as the
 * same float, or the later one below the earlier. That pair is not a boundary
 * the author repeated, so it gets the clause that says what did happen — the
 * two authored values, the stored ones, and the float32 step there — and never
 * the cycle sentence. "Within two steps" rather than one is measured, not
 * rounded: a time that names its own float (`0.2`) is stored at that float,
 * which can sit up to half a step above it, so a later time up to one and a
 * half steps after it is stored at the same float.
 */
export function refuseKeyOrder(
  where: string,
  keys: ReadonlyArray<{ t: number }>,
  i: number,
  stored: number,
  storedBefore: number,
): never {
  const at = keys[i].t;
  const before = keys[i - 1].t;
  const period = at - keys[0].t;
  let repeats = at === before && period > 0 && i + 1 < keys.length;
  for (let j = 1; repeats && i + j < keys.length; j++) {
    const expected = keys[j % i].t + period * (1 + Math.floor(j / i));
    if (Math.abs(keys[i + j].t - expected) > float32Step(keys[i + j].t)) repeats = false;
  }
  const boundary = repeats
    ? `. The keys from t=${keys[0].t} repeat every ${period}s, so key ${i - 1} closes one cycle and key ${i} opens ` +
      `the next at the same time: a phrase that repeats every ${period}s ends one key before its period. Generate ` +
      'each cycle without its closing key and keep that key on the last cycle only — a looping player wraps from ' +
      'it to t=0, and a track that stops short holds its last key until the wrap'
    : '';
  const step = float32Step(stored);
  const quantised =
    at > before
      ? `. The two were written ${at - before}s apart, within two float32 steps of each other (one step at ` +
        `t=${stored} is ${step}s), and a key's time is stored as a float32 — the float a written value already names when it is that float's shortest decimal (which can sit above it, as 0.1's does), otherwise the float just below the time written: ` +
        (stored === storedBefore ? `both are stored at t=${stored}` : `key ${i} is stored at t=${stored}, before key ${i - 1} at t=${storedBefore}`) +
        `. Separate them by at least ${2 * step}s`
      : '';
  throw new CompileError(
    `${where}: key times must strictly increase — key ${i} at t=${at} does not come after key ${i - 1} at ` +
      `t=${before} (keys counted from 0)${boundary}${quantised}`,
    'CE_COMPILE_KEY_TIMES_NOT_INCREASING',
  );
}

/** Check the stored time before compiling a slot key's value. */
function slotKeyTime(where: string, track: MotionValueTrack, i: number, shift: number, duration: number, out: ModelKey[]): number {
  const key = track.keys[i];
  const time = keyTime(key.t + shift);
  if (i > 0 && time <= (out[i - 1].time as number)) refuseKeyOrder(where, track.keys, i, time, out[i - 1].time as number);
  checkKeyTime(where, time, key.t, duration);
  return time;
}

export function compileRigSlotTrack(
  track: MotionValueTrack,
  motion: MotionSpec,
  animName: string,
  duration: number,
  target: string,
  shift: number,
  attachments: SlotAttachmentIndex,
  darkSlots: ReadonlySet<string>,
): ModelKey[] {
  const where = `animation "${animName}" slot "${target}" ${track.property}`;
  const shape = slotTrackShape(track.property, animName, target);
  return compileSlotTrack(slotKeyTime, track, motion, where, shape, duration, target, shift, attachments, darkSlots);
}
