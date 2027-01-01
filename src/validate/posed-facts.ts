import type { LoadedData, Skeleton, SlotPose } from './loaded-types.ts';
import { isObj, type Json } from '../assertions/values.ts';
import type { SlotColourFacts, SlotTimelines } from '../assertions/facts/slot_colour.ts';
import type { TwoColourFacts } from '../assertions/facts/two_colour.ts';
import type { SteppedFrame, SteppedPoseFacts } from '../assertions/facts/stepped_poses.ts';
import { posedNumbersOf } from '../render.ts';
import {
  entryAddress,
  type EntryAddress,
  type SequenceFacts,
  type SequenceSkinEntry,
  type SequenceTimeline,
} from '../assertions/facts/sequences.ts';

// A45 and A46 read immediately after applying a track. A43 and A10 also advance the world.
export interface PoseReader {
  setup(data: LoadedData): Skeleton;
  track(data: LoadedData, name: string, loop: boolean): (step: number, updateWorld: boolean) => Skeleton;
  region(pose: SlotPose): string | null;
  isMode(inherit: unknown): boolean;
}

export function attachmentAddress(data: LoadedData): (attachment: object) => EntryAddress {
  let addressOf: Map<object, EntryAddress> | null = null;
  return (attachment) => {
    if (addressOf === null) {
      addressOf = new Map();
      for (const skin of data.skins) {
        for (const entry of skin.getAttachments()) {
          if (!addressOf.has(entry.attachment)) addressOf.set(entry.attachment, entryAddress(skin.name, data.slots[entry.slotIndex].name, entry.placeholder));
        }
      }
    }
    // An attachment no skin files has no address: it can match no timeline's.
    return addressOf.get(attachment) ?? '';
  };
}

/**
 * The runtime's supply of A45's facts (issue #1025): the slot timelines read
 * off the skeleton JSON in the file's order — every animation the file keys,
 * every slot an animation keys, skipping what is not an object, as A45's walk
 * always read them — whether the loaded skeleton holds an animation, and a
 * slot's colour posed on a fresh, non-looping track by spine-core: setup pose,
 * `update(0)`, `updateWorldTransform(Physics.reset)`, then the track stepped to
 * the time and applied. The model side's supply is
 * `../assertions/model/slot_colour.ts`; the selftest holds the two to the same
 * lines.
 */
export function spineSlotColourFacts(raw: Json | null, data: LoadedData, reader: PoseReader): SlotColourFacts {
  const slotTimelines: SlotTimelines[] = [];
  const rawAnimations = isObj(raw) && isObj(raw.animations) ? raw.animations : {};
  for (const [animation, anim] of Object.entries(rawAnimations)) {
    if (!isObj(anim) || !isObj(anim.slots)) continue;
    for (const [slot, timelines] of Object.entries(anim.slots)) {
      if (!isObj(timelines)) continue;
      slotTimelines.push({ animation, slot, timelines });
    }
  }
  return {
    slotTimelines,
    hasAnimation: (name) => Boolean(data.findAnimation(name)),
    posedSlot: (animName, slotName, time) => {
      const skeleton = reader.track(data, animName, false)(time, false);
      return skeleton.slots.find((s) => s.data.name === slotName)?.appliedPose;
    },
  };
}

/**
 * The runtime's supply of A43's facts (issue #1025, cut 4c-3): the stated dark
 * colours read off the skeleton JSON in the file's slot order, each slot named
 * as A43's walk always named it; the setup dark colour the loaded slot holds;
 * A45's walk of the file's slot timelines; whether an animation loaded; and a
 * slot's two colours posed on a fresh, non-looping track by spine-core — setup
 * pose, `update(0)`, `updateWorldTransform(Physics.reset)`, the track stepped
 * to the time and applied, then `update` and `updateWorldTransform
 * (Physics.update)` by the same time, A43's recipe unchanged. The model side's
 * supply is `../assertions/model/two_colour.ts`.
 */
export function spineTwoColourFacts(raw: Json | null, data: LoadedData, reader: PoseReader): TwoColourFacts {
  const slotDarks: Array<{ slot: string; dark: string }> = [];
  for (const slot of Array.isArray(raw?.slots) ? (raw.slots as unknown[]) : []) {
    if (isObj(slot) && typeof slot.dark === 'string') slotDarks.push({ slot: String(slot.name), dark: slot.dark });
  }
  return {
    slotDarks,
    loadedDark: (name) => data.findSlot(name)?.setupPose.darkColor ?? null,
    slotTimelines: spineSlotColourFacts(raw, data, reader).slotTimelines,
    hasAnimation: (name) => Boolean(data.findAnimation(name)),
    posedTint: (animName, slotName, time) => {
      const skeleton = reader.track(data, animName, false)(time, true);
      const posed = skeleton.slots.find((s) => s.data.name === slotName)?.appliedPose;
      if (posed === undefined) return undefined;
      return { light: posed.color, dark: posed.darkColor ?? null };
    },
  };
}

/**
 * The runtime's supply of A46's facts (issue #1025, cut 4c-3): the skin
 * entries and sequence timelines read off the skeleton JSON as A46's walks
 * always read them — the skins, a skin's slot keys and a slot's placeholders in
 * the file's order, an entry with no `type` a region, an entry of another kind
 * left out, a timeline whose `sequence` is not a list left out — each entry
 * marked loaded where the slot exists and the loaded skin of that name holds an
 * attachment at it; and what a slot shows on a fresh, non-looping track posed
 * by spine-core — setup pose, `update(0)`, `updateWorldTransform
 * (Physics.reset)`, the track stepped to the time and applied, A46's recipe
 * unchanged. The loaded attachment is answered by its address: every loaded
 * skin's `getAttachments()` gives each attachment object the skin, slot and
 * placeholder it is filed under, and the object a linked mesh plays its
 * timelines as (`timelineAttachment`) is answered the same way. The model
 * side's supply is `../assertions/model/sequences.ts`.
 */
export function spineSequenceFacts(raw: Json | null, data: LoadedData, reader: PoseReader): SequenceFacts {
  const entries: SequenceSkinEntry[] = [];
  for (const skin of isObj(raw) && Array.isArray(raw.skins) ? (raw.skins as unknown[]) : []) {
    if (!isObj(skin) || !isObj(skin.attachments)) continue;
    const skinName = typeof skin.name === 'string' ? skin.name : '(unnamed)';
    const loadedSkin = data.findSkin(skinName);
    for (const [slotName, perSlot] of Object.entries(skin.attachments)) {
      if (!isObj(perSlot)) continue;
      const slotIndex = data.findSlot(slotName)?.index;
      for (const [placeholder, entry] of Object.entries(perSlot)) {
        if (!isObj(entry)) continue;
        const type = entry.type === undefined ? 'region' : entry.type;
        if (type !== 'region' && type !== 'mesh' && type !== 'linkedmesh') continue;
        const loaded = slotIndex === undefined ? null : loadedSkin?.getAttachment(slotIndex, placeholder) ?? null;
        entries.push({ skin: skinName, slot: slotName, placeholder, name: entry.name, path: entry.path, sequence: entry.sequence, loaded: loaded !== null });
      }
    }
  }
  const timelines: SequenceTimeline[] = [];
  const rawAnimations = isObj(raw) && isObj(raw.animations) ? raw.animations : {};
  for (const [animation, anim] of Object.entries(rawAnimations)) {
    if (!isObj(anim) || !isObj(anim.attachments)) continue;
    for (const [skin, perSkin] of Object.entries(anim.attachments)) {
      if (!isObj(perSkin)) continue;
      for (const [slot, perSlot] of Object.entries(perSkin)) {
        if (!isObj(perSlot)) continue;
        for (const [placeholder, perAttachment] of Object.entries(perSlot)) {
          if (!isObj(perAttachment) || !Array.isArray(perAttachment.sequence)) continue;
          timelines.push({ animation, skin, slot, placeholder, keys: perAttachment.sequence as unknown[] });
        }
      }
    }
  }
  /** Every loaded attachment object -> the address it is filed under, first filing kept. */
  const address = attachmentAddress(data);
  return {
    entries,
    timelines,
    hasSlot: (slot) => data.findSlot(slot) !== null,
    duration: (animation) => data.findAnimation(animation)?.duration ?? null,
    posedFrame: (animName, slotName, time) => {
      const slotIndex = data.findSlot(slotName)?.index;
      if (slotIndex === undefined) return null;
      const skeleton = reader.track(data, animName, false)(time, false);
      const pose = skeleton.slots[slotIndex].appliedPose;
      const shown = pose.attachment;
      if (shown === null) return null;
      // The object it plays timelines as — `applyToSlot`'s second test — where the attachment carries one.
      const playsAs = shown.timelineAttachment ?? shown;
      const region = reader.region(pose);
      return { shown: address(shown), playsAs: address(playsAs), region };
    },
  };
}

/**
 * The runtime's supply of A10's facts (issue #1025, cut 4c-5a): every pose A10
 * reads, posed by spine-core exactly as A10 always posed it.
 *
 * - The setup pose: `setupPose()`, `update(0)`,
 *   `updateWorldTransform(Physics.reset)`, no animation set.
 * - Each animation's walk: `setAnimation(0, name, true)` — a LOOPING track —
 *   over a fresh skeleton posed as above, then per step `AnimationState.update
 *   (step)`, `apply`, `Skeleton.update(step)`, `updateWorldTransform
 *   (Physics.update)`, one pose read after each.
 * - A bone's mode at a key: a fresh, non-looping track, the setup pose reset,
 *   the track stepped to the key's time and applied, then `update` and
 *   `updateWorldTransform(Physics.update)` by the same time.
 *
 * A pose is read as `posedNumbersOf` reads it for `render` (every bone's world
 * transform, every shown region's and mesh's world vertices), with each bone's
 * `appliedPose.inherit` — `null` where it is a value `updateWorldTransform`'s
 * switch has a case for, read off the runtime's own enum — and every slot's
 * light and dark colour. The model side's supply is
 * `../assertions/model/stepped_poses.ts`.
 */
export function spineSteppedPoses(raw: Json | null, data: LoadedData, reader: PoseReader): SteppedPoseFacts {
  const frameOf = (skeleton: Skeleton): SteppedFrame => {
    const { bones, drawn } = posedNumbersOf(skeleton);
    return {
      bones: bones.map((b, i) => {
        const inherit = skeleton.bones[i].appliedPose.inherit;
        return { ...b, inherit: reader.isMode(inherit) ? null : String(inherit) };
      }),
      drawn,
      slots: skeleton.slots.map((slot) => {
        const c = slot.appliedPose.color;
        const d = slot.appliedPose.darkColor;
        return { name: slot.data.name, colour: [c.r, c.g, c.b, c.a] as const, dark: d === null ? null : ([d.r, d.g, d.b] as const) };
      }),
    };
  };
  return {
    boneCount: data.bones.length,
    steppedAnimations: data.animations.map((anim) => ({ name: anim.name, duration: anim.duration })),
    hasAnimation: (name) => Boolean(data.findAnimation(name)),
    hasBone: (name) => Boolean(data.findBone(name)),
    posedInherit: (animName, boneName, time) => {
      const skeleton = reader.track(data, animName, false)(time, true);
      const bone = skeleton.findBone(boneName);
      if (bone === null) return undefined;
      const posed = bone.appliedPose.inherit;
      return reader.isMode(posed) ? null : String(posed);
    },
    statedInherit: (name) => {
      const rawBone = Array.isArray(raw?.bones) ? (raw.bones as unknown[]).find((b) => isObj(b) && b.name === name) : undefined;
      return `${JSON.stringify(isObj(rawBone) ? rawBone.inherit : undefined)}`;
    },
    setup: () => frameOf(reader.setup(data)),
    walk: (animName, step, frames) => {
      const advance = reader.track(data, animName, true);
      const out: SteppedFrame[] = [];
      for (let i = 0; i < frames; i++) out.push(frameOf(advance(step, true)));
      return out;
    },
  };
}
