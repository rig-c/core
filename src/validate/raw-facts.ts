import { isObj, type Json } from '../assertions/values.ts';
import type { SlotTimelines } from '../assertions/facts/slot_colour.ts';
import type { AnimatedBoneFacts } from '../assertions/facts/animated_bones.ts';
import type { RosterBone, RosterSlot, SkeletonRosterFacts } from '../assertions/facts/skeleton_roster.ts';
import type { BoneTimelineFacts, BoneTimelines } from '../assertions/facts/bone_timelines.ts';
import type { EventKeyEntry, EventKeyFacts } from '../assertions/facts/event_keys.ts';
import { eventKeyAt } from '../assertions/bodies/a32.ts';

/**
 * The runtime's supply of `SkeletonRosterFacts` (issue #1025, cut 4c-4): the
 * skeleton JSON's `bones` and `slots`, read as A12, A25 and A26 always read
 * them — a slot is any object in the array, named `String(name)`, dark where
 * the key is present; a bone is an object with a string name, its parent the
 * string the file states or `null`. Off the raw JSON because those three run
 * whatever the round trip did. The model side's supply is
 * `../assertions/model/skeleton_roster.ts`.
 */
export function rawSkeletonRoster(raw: Json | null): SkeletonRosterFacts {
  const bones: RosterBone[] = [];
  for (const bone of Array.isArray(raw?.bones) ? (raw.bones as unknown[]) : []) {
    if (isObj(bone) && typeof bone.name === 'string') bones.push({ name: bone.name, parent: typeof bone.parent === 'string' ? bone.parent : null });
  }
  const slots: RosterSlot[] = (Array.isArray(raw?.slots) ? (raw.slots as unknown[]) : []).filter(isObj).map((s) => ({ name: String(s.name), dark: 'dark' in s }));
  return { bones, slots };
}

/**
 * The slot timelines of the skeleton JSON in the file's order — every
 * animation that is an object, every slot entry that is an object — the walk
 * `walkTimelines` made for A12 (issue #1025, cut 4c-4), and the same walk
 * A45's supply makes (`spineSlotColourFacts`), here without the loaded
 * skeleton because A12 runs whatever the round trip did. The model side
 * supplies the same list (`fileSlotTimelines`).
 */
export function rawSlotTimelines(raw: Json | null): SlotTimelines[] {
  const out: SlotTimelines[] = [];
  const rawAnimations = isObj(raw) && isObj(raw.animations) ? raw.animations : {};
  for (const [animation, anim] of Object.entries(rawAnimations)) {
    if (!isObj(anim) || !isObj(anim.slots)) continue;
    for (const [slot, timelines] of Object.entries(anim.slots)) {
      if (!isObj(timelines)) continue;
      out.push({ animation, slot, timelines });
    }
  }
  return out;
}

/**
 * The runtime's supply of `BoneTimelineFacts` (issue #1025, cut 4c-4): every
 * (animation, bone) pair of the skeleton JSON, in the file's order — every
 * animation that is an object with a `bones` object, every bone entry,
 * whatever it holds — the walk A24, A29 and A30 made over the raw JSON. The
 * model side's supply is `../assertions/model/bone_timelines.ts`.
 */
export function rawBoneTimelines(raw: Json | null): BoneTimelineFacts {
  const boneTimelines: BoneTimelines[] = [];
  const anims = isObj(raw?.animations) ? (raw.animations as Json) : {};
  for (const [animation, anim] of Object.entries(anims)) {
    if (!isObj(anim) || !isObj(anim.bones)) continue;
    for (const [bone, timelines] of Object.entries(anim.bones as Json)) boneTimelines.push({ animation, bone, timelines });
  }
  return { boneTimelines };
}

/**
 * The runtime's supply of `EventKeyFacts` (issue #1025, cut 4c-4) — and the
 * four clauses of A32 that stay with the round trip.
 *
 * Every event key of the skeleton JSON, in the file's order, with what the
 * body's one moved clause reads (the fields the key states, whether its event
 * declares an audio path). The four clauses below run here, over the raw JSON,
 * exactly as they ran in A32's body, and hand their findings in as `kept`, in
 * the order they printed, with `stopped` where the clause ended the key's
 * reading (the body prints them at the same place). They stay because each is
 * a state the model document's reader refuses by name (`readEventKeys` in
 * `src/core/events.ts`): a key with no string name, an event the skeleton
 * does not declare, a time that is not a finite number, a time before the key
 * before it — measured on forged documents, each refused at the key's
 * address, so no readable document reaches them and the model side has no
 * input to print them from.
 */
export function rawEventKeys(raw: Json | null): EventKeyFacts {
  if (!raw) return { parsed: false, animations: false, timelines: 0, keys: [] };
  if (!isObj(raw.animations)) return { parsed: true, animations: false, timelines: 0, keys: [] };
  const declared = isObj(raw.events) ? (raw.events as Json) : {};
  const known = Object.keys(declared);
  const keys: EventKeyEntry[] = [];
  let timelines = 0;
  for (const [animName, anim] of Object.entries(raw.animations as Json)) {
    if (!isObj(anim) || !Array.isArray(anim.events)) continue;
    timelines++;
    let previous = -Infinity;
    (anim.events as unknown[]).forEach((key, k) => {
      const at = eventKeyAt(animName, k);
      const kept: string[] = [];
      const stop = (name: string): void => void keys.push({ animation: animName, index: k, kept, stopped: true, name, sets: { volume: false, balance: false }, audio: false });
      if (!isObj(key) || typeof key.name !== 'string') {
        kept.push(`${at}: an event key needs a string "name"`);
        return stop('');
      }
      const definition = Object.hasOwn(declared, key.name) ? declared[key.name] : undefined;
      if (definition === undefined) {
        kept.push(
          `${at}: fires "${key.name}", which the skeleton's events block does not declare` +
            (known.length ? ` (declared: ${known.join(', ')})` : ' (that block is empty or absent)'),
        );
        return stop(key.name);
      }
      // `time` defaults to 0 when absent (`:1247`), which is what the editor
      // writes for a firing on frame 0.
      const time = key.time === undefined ? 0 : key.time;
      if (typeof time !== 'number' || !Number.isFinite(time)) {
        kept.push(`${at}: time is ${JSON.stringify(key.time)}, not a finite number`);
        return stop(key.name);
      }
      if (time < previous) {
        kept.push(
          `${at}: "${key.name}" is at t=${time}, after a key at t=${previous} — the parser fills frames in ` +
            'array order and never sorts them, so the earlier firing is unreachable',
        );
      }
      previous = Math.max(previous, time);
      keys.push({
        animation: animName,
        index: k,
        kept,
        stopped: false,
        name: key.name,
        sets: { volume: key.volume !== undefined, balance: key.balance !== undefined },
        audio: isObj(definition) && typeof definition.audio === 'string',
      });
    });
  }
  return { parsed: true, animations: true, timelines, keys };
}

/**
 * The runtime's supply of `AnimatedBoneFacts` (issue #1025, cut 4c-1): read
 * off the skeleton JSON, as A15 always read the bones `idle` keys — an
 * animation that is not an object is no animation, a `bones` group that is not
 * an object is no bone timeline. The model side's supply is
 * `../assertions/model/animated_bones.ts`.
 */
export function spineAnimatedBones(raw: Json | null): AnimatedBoneFacts {
  return {
    bonesKeyedBy: (name) => {
      const animation = isObj(raw?.animations) ? (raw.animations as Json)[name] : undefined;
      if (!isObj(animation)) return undefined;
      if (!isObj(animation.bones)) return null;
      return Object.keys(animation.bones as Json);
    },
  };
}
