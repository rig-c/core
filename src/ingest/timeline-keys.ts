import { parserOmits, type ParserDefault } from '../keyorder.ts';
import type { JsonObject } from './json.ts';

/**
 * One value-track channel: the JSON field, and what the PARSER reads where a key
 * omits it.
 *
 * ⚠️ A number is a constant default; a STRING is another field of the same key,
 * which is how `mixY` works (`SkeletonJson:988` — it defaults to that key's own
 * `mixX`, not to 1). The same two-shaped table as `CONSTRAINT_TIMELINES`'s
 * `inheritsFrom`, and for the same reason.
 */
export type TrackShape = Array<[field: string, dflt: number | string]>;

/**
 * Bone timeline shapes. Inverts `BONE_TRACKS` + `compileValueTrack`.
 *
 * 🚨 The defaults matter more than they look, and they are not all the same:
 * Spine omits a field that equals the SETUP value, `translate` reads 0 there and
 * `scale` reads 1. A decompiler that filled every omission with 0 would collapse
 * every scale key it read, silently.
 */
export const BONE_TRACKS: Record<string, TrackShape> = {
  translate: [['x', 0], ['y', 0]],
  translatex: [['value', 0]],
  translatey: [['value', 0]],
  scale: [['x', 1], ['y', 1]],
  scalex: [['value', 1]],
  scaley: [['value', 1]],
  shear: [['x', 0], ['y', 0]],
  shearx: [['value', 0]],
  sheary: [['value', 0]],
  rotate: [['value', 0]],
};

/**
 * The bone timeline whose key holds a NAME rather than numbers — `inherit`,
 * `{ time, inherit }`, stepped by the format (its reader builds no curve). The
 * field and the default `SkeletonJson`'s `inherit` branch reads where a key
 * omits it: `getValue(aFrame, "inherit", "Normal")`, which the table spells
 * `normal`. Inverts `compileValueTrack`'s named branch (issue #733).
 */
export const INHERIT_TRACK = { property: 'inherit', field: 'inherit', dflt: 'normal' } as const;

/** Every bone timeline the motion spec has a track for, in the order the refusal prints them. */
export const BONE_TRACK_NAMES = [...Object.keys(BONE_TRACKS), INHERIT_TRACK.property];

/**
 * The eight physics timelines — `PHYSICS_TRACKS` in `compile.ts`, same order.
 * `reset` carries no value at all — `compileValueTrack`'s zero-field branch.
 *
 * 🚨 The defaults are the parser's per-key ones and they are **0 on six of the
 * eight**, which is not where a reader looks for them: the constraint's own
 * defaults (`inertia` 0.5, `strength` 100, `damping` 0.85, `mass` 1) sit in the
 * same file at `:306-312` and belong to the constraint, not to a key. A
 * decompiler that filled an omitted `damping` key with 0.85 would write a spec
 * that plays a different animation from the one it read, and every gate would
 * call it green. Copied off `SkeletonJson.js:1062` and `:1090`, not assumed.
 */
export const PHYSICS_TRACKS: Record<string, TrackShape> = {
  inertia: [['value', 0]],
  strength: [['value', 0]],
  damping: [['value', 0]],
  mass: [['value', 0]],
  wind: [['value', 0]],
  gravity: [['value', 0]],
  mix: [['value', 1]],
  reset: [],
};

/** `mix` is three values in ONE key — `PATH_TRACKS` in `compile.ts`. */
export const PATH_TRACKS: Record<string, TrackShape> = {
  position: [['value', 0]],
  spacing: [['value', 0]],
  mix: [['mixRotate', 1], ['mixX', 1], ['mixY', 'mixX']],
};

/** ⚠️ `time`'s per-key default is **1**, not 0 (`:1121`). Copied, not assumed. */
export const SLIDER_TRACKS: Record<string, TrackShape> = { time: [['value', 1]], mix: [['value', 1]] };

/**
 * The `ik` and `transform` key fields and the value the PARSER reads where a key
 * omits one — `CONSTRAINT_TIMELINES` in `compile.ts`, channels then flags.
 *
 * ⚠️ `mixY` is the one field whose default is not a constant: it is the same
 * key's own `mixX` (`SkeletonJson:988`), which is why it is spelled here as a
 * field name rather than a number.
 */
export const IK_KEY_DEFAULTS: Record<string, number | boolean> = {
  mix: 1,
  softness: 0,
  bendPositive: true,
  compress: false,
  stretch: false,
};
export const TRANSFORM_KEY_DEFAULTS: Record<string, number | boolean | string> = {
  mixRotate: 1,
  mixX: 1,
  mixY: 'mixX',
  mixScaleX: 1,
  mixScaleY: 1,
  mixShearY: 1,
};
/** The three ik booleans, which `compileConstraintTrack` stamps from the rig. */
export const IK_FLAGS = ['bendPositive', 'compress', 'stretch'];

/**
 * The animation groups the motion spec carries. Anything else is a blocker.
 *
 * ⚠️ This said *"the groups `readAnimation` reads"* until issue #675, and the
 * `ANIMATION_GROUP` detail below said it to the reader. It is not the same set:
 * `SkeletonJson.readAnimation` reads `drawOrderFolder` too and builds a
 * `DrawOrderFolderTimeline` from it, so on that one name the sentence told an
 * author the parser ignores something it plays. What is true either way is the
 * half that decides the rebuild — the motion spec has no home for it — so that
 * is what both the list and the finding now say.
 */
export const ANIMATION_GROUPS = ['bones', 'slots', 'ik', 'transform', 'path', 'physics', 'slider', 'attachments', 'drawOrder', 'events'];

/**
 * `"rrggbbaa"` back to `[r, g, b, a]` in 0..1. Inverts `rgbaHex`.
 *
 * ⚠️ One byte per channel is all the file holds, so this is exact in the only
 * direction that matters: the rebuild quantises the same floats to the same
 * bytes. It is not a recovery of whatever the original author typed.
 */
export function hexToRgba(hex: string): number[] {
  return [0, 2, 4, 6].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
}

/**
 * The three-channel form, which is what a two-colour key's `dark` is written as
 * — `rrggbb` and no alpha, because `RGBA2Timeline` stores three dark channels
 * and the fourth a shader reads there is the premultiply flag rather than a
 * colour (`compile.ts`'s `rgba2Hex` states the same fact from the emit side).
 */
export function hexToRgb(hex: string): number[] {
  return [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
}

/** One positional key value and the number of filled channels the emitter will write. */
export function valueTrackKey(
  key: JsonObject,
  shape: TrackShape,
  row: Readonly<Record<string, ParserDefault>> | undefined,
): { value: unknown[] | null; restated: number } {
  // The zero-field branch: `reset` IS the event, so the key carries no value
  // and the spec spells that `null`.
  if (shape.length === 0) return { value: null, restated: 0 };
  const filled: string[] = [];
  const value = shape.map(([field, dflt]) => {
    if (key[field] !== undefined) return key[field];
    filled.push(field);
    // A string default names another field of THIS key (`mixY` ->
    // `mixX`); when that one is absent too the chain ends at 1, which
    // is what `ConstraintChannel.dflt` holds for both.
    if (typeof dflt !== 'string') return dflt;
    return key[dflt] === undefined ? 1 : key[dflt];
  });
  let restated = 0;
  if (filled.length > 0) {
    // The key as the emitter will hold it — every channel stated — asked
    // the one question the emitter asks of it.
    const emitted: JsonObject = { ...key };
    shape.forEach(([field], i) => (emitted[field] = value[i]));
    const site = { object: emitted, previous: () => null };
    restated = filled.filter((field) => row === undefined || !parserOmits(row, site, field)).length;
  }
  return { value, restated };
}

/** One IK or transform key with the track's field set, and the count of values the emitter will write. */
export function constraintTrackKey(
  key: JsonObject,
  t: number,
  fields: readonly string[],
  stated: ReadonlySet<string>,
  defaults: Record<string, number | boolean | string>,
  row: Readonly<Record<string, ParserDefault>> | undefined,
): { entry: JsonObject; restated: number } {
  const entry: JsonObject = { t };
  let restated = 0;
  const filled: string[] = [];
  for (const field of fields) {
    if (!stated.has(field)) continue;
    if (key[field] !== undefined) entry[field] = key[field];
    else {
      const dflt = defaults[field];
      // `mixY`'s default is the same key's own `mixX`, spelled as that field
      // name in the table above.
      entry[field] = typeof dflt === 'string' ? (key[dflt] !== undefined ? key[dflt] : defaults[dflt]) : dflt;
      filled.push(field);
    }
  }
  if (filled.length > 0) {
    const emitted: JsonObject = { ...key };
    for (const field of fields) if (entry[field] !== undefined) emitted[field] = entry[field];
    const site = { object: emitted, previous: () => null };
    restated = filled.filter((field) => row === undefined || !parserOmits(row, site, field)).length;
  }
  return { entry, restated };
}
