import { refuseValuesOfTheWrongType } from '../keys.ts';
import { needFinite, needObj, optString, refuse, type KeyShape, type MotionReader } from './fields.ts';

/**
 * A key's `t`, for every key family there is.
 *
 * ⭐ One owner for one question. `events`, `ik`/`transform` and `deform` each
 * grew their own `has a non-finite time` guard as they were added and the three
 * families that came first — value tracks, slot tracks, `drawOrder` — never got
 * one, so `{ "t": "0" }` on a `rotate` track reached the emitted JSON as a `NaN`
 * time. The three guards in `compile` are gone: they can no longer fire.
 */
function parseKeyTime(key: Record<string, unknown>, where: string, at: string): void {
  needFinite(key.t, where, `${at}.t`, 'a key states its time in seconds, as a finite number');
}

function parseKeyEasing(key: Record<string, unknown>, reader: MotionReader, at: string): void {
  const { where, easings } = reader;
  const name = key.ease;
  if (name !== undefined) {
    const hint = 'it names an entry of this spec\'s `easings` table, or is "stepped"';
    optString(name, where, `${at}.ease`, hint);
    if (typeof name === 'string' && name !== 'stepped' && name in easings && !Object.hasOwn(easings, name)) {
      refuse(where, `${at}.ease`, name, hint);
    }
  }
  // A raw curve is a union. Once it is an array every position must hold
  // a number, including indexes skipped by the generic finite-number walk.
  // Channel count and the property's right to carry a curve stay in compile.
  const curve = key.curve;
  if (Array.isArray(curve)) {
    refuseValuesOfTheWrongType(
      [{ node: { curve }, shape: 'RawCurve', name: ([field, i]) => `\`${at}.${field}[${i}]\`` }],
      { RawCurve: { curve: 'number[]' } },
      where,
    );
  }
}

/**
 * One `{ t, … }` key of each family: an object, with a finite time and a string
 * `ease`.
 *
 * `shape` is per caller because the key families have
 * different sets — an `rgba` key's `v` is not a thing an ik key may carry, and
 * an ik key's `softness` is not a thing a value track may. One shared shape here
 * would accept every field of every family on all of them, which is a key set
 * nothing in the format actually has.
 */
export function parseKey(
  raw: unknown,
  reader: MotionReader,
  at: string,
  hint: string,
  shape: KeyShape,
): Record<string, unknown> {
  const { where, known } = reader;
  const key = needObj(raw, where, at, hint);
  known(key, shape, at);
  parseKeyTime(key, where, at);
  parseKeyEasing(key, reader, at);
  return key;
}
