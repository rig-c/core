import { PARSER_DEFAULTS } from '../keyorder.ts';
import { EVERY_GLOBAL_PHYSICS } from '../motion.ts';
import { resolveBoneInherit } from '../rig.ts';
import { CHANNELS_BY_KIND } from '../timelines.ts';
import type { Reports } from './contract.ts';
import { SLOT_TRACKS, UNSPELT_SLOT_TRACKS } from './fields.ts';
import { arr, arrEntries, obj, objEntries, type JsonObject } from './json.ts';
import {
  BONE_TRACK_NAMES, BONE_TRACKS, hexToRgb, hexToRgba, INHERIT_TRACK, PATH_TRACKS, PHYSICS_TRACKS,
  SLIDER_TRACKS, type TrackShape, valueTrackKey,
} from './timeline-keys.ts';

/**
 * A key's easing, as the motion spec spells it.
 *
 * Inverts `rawCurve`: `"stepped"` is a named easing the compiler passes
 * through, and an array is the absolute (time, value) control points, four per
 * channel, which `curve` takes verbatim. A key with neither is linear.
 */
export const easing = (key: JsonObject, out: JsonObject): void => {
  if (key.curve === 'stepped') out.ease = 'stepped';
  else if (key.curve !== undefined) out.curve = key.curve;
};

type TimeOf = (key: JsonObject) => number;

/** Read the positional tracks in emission order, sharing the animation clock. */
export function ingestTracks(
  animName: string,
  anim: JsonObject,
  root: JsonObject,
  report: Reports,
  inert: ReadonlyMap<string, unknown>,
  omitted: (constraint: string, property: string, lastKey: number) => void,
  timeOf: TimeOf,
) {
  const tracks: JsonObject[] = [];
  /**
   * A value track of any of the four families. Inverts `compileValueTrack`.
   *
   * ⚠️ An EDITOR omits a channel that equals the parser's default, and the
   * spec's `v` is positional — so an omission is filled at that channel's
   * default, which is the value the runtime reads there. The emitter leaves
   * the same channel out again wherever `PARSER_DEFAULTS` has a row for the
   * key's kind (issue #716), so the rebuild is the source's own text there and
   * nothing is said. What is reported, once per track, is a filled channel the
   * emitter WILL write — a kind with no measured row — because that one is a
   * restatement rather than a copy and a reader should know which.
   */
  const valueTrack = (target: JsonObject, property: string, keys: readonly unknown[], shape: TrackShape, where: string): void => {
    const fields = shape.map(([field]) => field);
    const out: JsonObject[] = [];
    let restated = 0;
    const family = Object.keys(target)[0];
    const row = PARSER_DEFAULTS[`${family} ${property} key`];
    for (const raw of keys) {
      const key = obj(raw);
      const entry: JsonObject = { t: timeOf(key) };
      const filled = valueTrackKey(key, shape, row);
      entry.v = filled.value;
      restated += filled.restated;
      easing(key, entry);
      for (const field of Object.keys(key)) {
        if (field === 'time' || field === 'curve' || fields.includes(field)) continue;
        report.valueKeyField(where, `key field "${field}" is not part of this timeline's shape`);
      }
      out.push(entry);
    }
    if (restated > 0) {
      report.valueKeyRestated(
        where,
        `${restated} channel value(s) the source omits are written out at the parser's default (${shape
          .map(([field, dflt]) => `${field}=${String(dflt)}`)
          .join(', ')}), because the motion spec's \`v\` is positional and the emitter has no measured row ` +
          `for "${family} ${property}" keys to leave them out by — the same values the runtime reads`,
      );
    }
    tracks.push({ ...target, property, keys: out });
  };

  /**
   * The physics constraints the rebuild carries — every one the file declares
   * but those `ingest` omits as inert — which is what an unnamed physics
   * timeline can reach in it.
   */
  const carriedPhysics = arr(root.constraints)
    .map(obj)
    .filter((one) => one.type === 'physics' && !(typeof one.name === 'string' && inert.has(one.name)));
  /** Unnamed physics timelines that reach nothing in the rebuild, said once the duration is known. */
  const unreached: Array<{ property: string; lastKey: number }> = [];
  /**
   * One family of constraint timelines: `<family>.<constraint>.<timeline>`.
   *
   * ⭐ All three tables are now COMPLETE against `SkeletonJson`'s switch for
   * their group, so the blocker below no longer fires on anything the runtime
   * plays — it is reachable only for a timeline name the parser itself falls
   * through (`:1094` for physics, and neither the path nor the slider switch
   * has a default either). It is kept rather than deleted because `ingest`'s
   * contract is byte identity and not equivalence: a name nothing reads is
   * still a name the rebuild does not write. The alternative — demoting it to
   * `lossy`, on the argument that the rebuilt skeleton plays identically — is
   * a decision about all three families and is not made here.
   */
  const family = (group: 'path' | 'physics' | 'slider', shapes: Record<string, TrackShape>): void => {
    for (const [name, timelines] of objEntries(anim[group])) {
      for (const [property, keys] of arrEntries(timelines)) {
        // A timeline keyed to a physics constraint `ingest` omitted (issue #731)
        // goes with it: carried, it names a constraint the rebuilt rig has not
        // got, and `build` refuses the whole motion spec over it. Its keys are
        // not seen by `seeT` — they are not in the rebuild — and their latest
        // time is handed back so the finding can say when that shortened one.
        if (group === 'physics' && inert.has(name)) {
          let lastKey = 0;
          for (const raw of keys) {
            const t = obj(raw).time;
            if (typeof t === 'number' && t > lastKey) lastKey = t;
          }
          omitted(name, property, lastKey);
          continue;
        }
        const shape = Object.hasOwn(shapes, property) ? shapes[property] : undefined;
        const where = `animation "${animName}" ${group} "${name}" ${property}`;
        if (shape === undefined) {
          report.familyTimeline(group, where, `timeline "${property}" is not in the motion spec`);
          continue;
        }
        // The empty name is the physics group's timeline that names no
        // constraint (issue #726), which the motion spec spells `"*"`. It
        // writes every carried constraint declaring the property global —
        // `reset` every one — and one that reaches none is a no-op the rebuild
        // would be refused over by name, so it goes, and is said, instead.
        if (group === 'physics' && name === '') {
          const reaches =
            property === 'reset' ? carriedPhysics.length > 0 : carriedPhysics.some((one) => Boolean(one[`${property}Global`]));
          if (!reaches) {
            let lastKey = 0;
            for (const raw of keys) {
              const t = obj(raw).time;
              if (typeof t === 'number' && t > lastKey) lastKey = t;
            }
            unreached.push({ property, lastKey });
            continue;
          }
          valueTrack({ physics: EVERY_GLOBAL_PHYSICS }, property, keys, shape, where);
          continue;
        }
        valueTrack({ [group]: name }, property, keys, shape, where);
      }
    }
  };

  for (const [bone, timelines] of objEntries(anim.bones)) {
    for (const [property, keys] of arrEntries(timelines)) {
      const shape = Object.hasOwn(BONE_TRACKS, property) ? BONE_TRACKS[property] : undefined;
      const where = `animation "${animName}" bone "${bone}" ${property}`;
      if (property === INHERIT_TRACK.property) {
        // `{ time, inherit }` -> `{ t, v: mode }`. The mode is carried in the
        // table's spelling, which is what `build` writes back; a key that omits
        // it, or spells it with a capital the runtime also folds, is a key the
        // rebuild states differently and is counted as such. A spelling the
        // runtime cannot resolve at all is carried as written — the file plays
        // no mode there, and `build` refuses it by name rather than guessing one.
        let restated = 0;
        const out = keys.map((raw) => {
          const key = obj(raw);
          const entry: JsonObject = { t: timeOf(key) };
          const written = key[INHERIT_TRACK.field];
          const mode = written === undefined ? INHERIT_TRACK.dflt : resolveBoneInherit(written);
          if (mode !== written && mode !== undefined) restated++;
          entry.v = mode ?? (written as JsonObject[string]);
          for (const field of Object.keys(key)) {
            if (field === 'time' || field === INHERIT_TRACK.field) continue;
            report.inheritKeyField(where, `key field "${field}" is not part of this timeline's shape`);
          }
          return entry;
        });
        if (restated > 0) {
          report.inheritKeyRestated(
            where,
            `${restated} key(s) omit the mode or spell it with a capital first letter, and are written out as the ` +
              `mode the runtime reads there (an omitted one is ${INHERIT_TRACK.dflt}) — the same mode, in the ` +
              'spelling the editor writes',
          );
        }
        tracks.push({ bone, property, keys: out });
        continue;
      }
      if (shape === undefined) {
        report.boneTimeline(
          where,
          `timeline "${property}" has no track in the motion spec — a bone track is ${BONE_TRACK_NAMES.join(', ')} ` +
            'and nothing else, so the rebuild plays nothing here',
        );
        continue;
      }
      valueTrack({ bone }, property, keys, shape, where);
    }
  }

  ingestSlotTracks(animName, anim, tracks, timeOf, valueTrack, report);

  family('path', PATH_TRACKS);
  family('physics', PHYSICS_TRACKS);
  family('slider', SLIDER_TRACKS);
  return { tracks, carriedPhysics, unreached };
}

function ingestSlotTracks(
  animName: string,
  anim: JsonObject,
  tracks: JsonObject[],
  timeOf: TimeOf,
  valueTrack: (target: JsonObject, property: string, keys: readonly unknown[], shape: TrackShape, where: string) => void,
  report: Reports,
): void {
  for (const [slot, timelines] of objEntries(anim.slots)) {
    for (const [property, keys] of arrEntries(timelines)) {
      const where = `animation "${animName}" slot "${slot}" ${property}`;
      if (property === 'attachment') {
        // Inverts `compileTrack`'s attachment branch: `{time, name}`, where a
        // null name is "show nothing". Attachment keys are stepped by nature and
        // carry no curve at all.
        tracks.push({
          slot,
          property: 'attachment',
          keys: keys.map((raw) => {
            const key = obj(raw);
            return { t: timeOf(key), v: key.name === undefined ? null : key.name };
          }),
        });
      } else if (property === 'rgba') {
        // Inverts `compileTrack`'s rgba branch, whose key is `{time, color}`.
        tracks.push({
          slot,
          property: 'rgba',
          keys: keys.map((raw) => {
            const key = obj(raw);
            const entry: JsonObject = { t: timeOf(key), v: hexToRgba(String(key.color)) };
            easing(key, entry);
            return entry;
          }),
        });
      } else if (property === 'rgba2') {
        // Inverts `compileTrack`'s rgba2 branch, whose key is `{time, light,
        // dark}`. The spec's `v` concatenates the two in the format's own
        // channel order — light r g b a, then dark r g b — which is the order
        // `readCurve` indexes a curve array by, so a key and its curve stay
        // parallel through the round trip.
        tracks.push({
          slot,
          property: 'rgba2',
          keys: keys.map((raw) => {
            const key = obj(raw);
            const entry: JsonObject = {
              t: timeOf(key),
              v: [...hexToRgba(String(key.light)), ...hexToRgb(String(key.dark))],
            };
            easing(key, entry);
            return entry;
          }),
        });
      } else if (property === 'alpha') {
        // Inverts `compileTrack`'s alpha branch, whose key is `{time, value}` —
        // the one colour shape the format stores as a number, read by
        // `readTimeline1` with a per-key default of **0**. That is a value
        // track's shape exactly, so it goes through the same inversion and
        // inherits its two findings: an omitted `value` is written out at 0 and
        // reported as `TIMELINE_KEY_RESTATED`, and a field the shape has no
        // place for is a `TIMELINE_FIELD` blocker (issue #730).
        valueTrack({ slot }, property, keys, [['value', 0]], where);
      } else if (property === 'rgb' || property === 'rgb2') {
        // Inverts `compileTrack`'s other two separable shapes (issue #730):
        // `rgb` is `{time, color: "rrggbb"}` and `rgb2` is `{time, light:
        // "rrggbb", dark: "rrggbb"}`, and the spec's `v` is their channels in
        // `readCurve`'s order. Each keeps its own name and its own key times:
        // folding an `rgb` and an `alpha` into one `rgba` would state each
        // channel at the other's key times, a value nobody keyed.
        tracks.push({
          slot,
          property,
          keys: keys.map((raw) => {
            const key = obj(raw);
            const v =
              property === 'rgb'
                ? hexToRgb(String(key.color))
                : [...hexToRgb(String(key.light)), ...hexToRgb(String(key.dark))];
            const entry: JsonObject = { t: timeOf(key), v };
            easing(key, entry);
            return entry;
          }),
        });
      } else {
        // 🔒 Composed from both tables, so it says the true thing whichever of
        // two states it is reached in. A name the FORMAT has and the spec does
        // not is the first; since issue #730 carried the last three there is no
        // such name (`UNSPELT_SLOT_TRACKS` is empty), and what still reaches
        // here is a name the format does not have at all — which
        // `SkeletonJson.readAnimation` throws on (`Invalid timeline type for a
        // slot`), so the sentence says so instead of printing an empty
        // "remaining" list about a file no runtime loads.
        const inFormat = Object.hasOwn(CHANNELS_BY_KIND.slot, property);
        report.slotTimeline(
          where,
          (inFormat
            ? `timeline "${property}" is in the format and the motion spec has no track for it`
            : `timeline "${property}" is not a slot timeline the format has — the runtime's reader throws ` +
              '"Invalid timeline type for a slot" on it, so no player loads this file') +
            ` — a slot track is ${SLOT_TRACKS.join(' or ')} and nothing else, so the rebuild plays nothing here` +
            (UNSPELT_SLOT_TRACKS.length > 0
              ? `. The format's remaining slot timelines are ${UNSPELT_SLOT_TRACKS.join(', ')}`
              : ''),
        );
      }
    }
  }
}
