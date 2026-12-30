import type { BoneTimelineKind, CoreKey, SlotColourKind } from '../animation.ts';
import type { CoreAttachmentTimeline } from '../deform.ts';
import type { CoreEventKey } from '../events.ts';
import { type CompiledDocument, CoreInputError } from '../index.ts';

// ---------------------------------------------------------------------------
// the timelines, as the state applies them
// ---------------------------------------------------------------------------

/** `timelineMode`'s bits, as `AnimationState` spells them: where a timeline mixes from, and whether it is held. */
export const CURRENT = 0;

export const SETUP = 1;

export const FIRST = 2;

export const MODE = 3;

export const HOLD = 4;

/** One timeline of an animation in the order spine-core's `Animation.timelines` holds them: the slots' (attachment and colour), the bones', the deforms, then the events. */
export type MixTimeline =
  | { type: 'bone'; bone: number; kind: BoneTimelineKind; keys: CoreKey[]; ids: string[]; instant: boolean }
  | { type: 'colour'; slot: number; kind: SlotColourKind; keys: CoreKey[]; ids: string[]; instant: false }
  | { type: 'attachment'; slot: number; keys: CoreKey[]; ids: string[]; instant: true }
  | { type: 'deform'; identity: string; timeline: CoreAttachmentTimeline; ids: string[]; instant: false }
  | { type: 'events'; keys: CoreEventKey[]; ids: string[]; instant: true };

/** An animation as the state applies it: its runtime duration, its timelines and every property they key (`Animation.hasTimeline`). */
export interface MixAnimation {
  name: string | null;
  duration: number;
  timelines: MixTimeline[];
  ids: ReadonlySet<string>;
}

/** The empty animation (`AnimationState.emptyAnimation`): no timeline, duration 0 — one object, so setting it on an entry never applied replaces that entry. */
export const EMPTY: MixAnimation = { name: null, duration: 0, timelines: [], ids: new Set() };

/** `Timeline.additive`: the timelines the runtime adds under an additive entry — every bone timeline that keys numbers, and the deform. Colour, attachment, inherit and event timelines do not read `add`. */
export function addable(tl: MixTimeline): boolean {
  return tl.type === 'deform' || (tl.type === 'bone' && tl.kind !== 'inherit');
}

/** The properties a bone timeline keys, spine-core's `propertyIds` by bone name. */
const BONE_PROPERTIES: Record<BoneTimelineKind, readonly string[]> = {
  rotate: ['rotate'], translate: ['x', 'y'], translatex: ['x'], translatey: ['y'], scale: ['scaleX', 'scaleY'], scalex: ['scaleX'], scaley: ['scaleY'], shear: ['shearX', 'shearY'], shearx: ['shearX'], sheary: ['shearY'], inherit: ['inherit'],
};

/** The properties a slot colour timeline keys. */
const COLOUR_PROPERTIES: Record<SlotColourKind, readonly string[]> = { rgba: ['rgb', 'alpha'], rgb: ['rgb'], alpha: ['alpha'], rgba2: ['rgb', 'alpha', 'rgb2'], rgb2: ['rgb', 'rgb2'] };

/**
 * An animation compiled for the state, or refused by name where it keys what
 * the state does not mix (the header's *What is left out*). The property ids
 * are spine-core's by name — `x|bone`, `rgb|slot`, `deform|slot|record` — so
 * two timelines key one property exactly where the runtime's do.
 */
export function mixAnimationOf(doc: CompiledDocument, name: string): MixAnimation {
  const anim = doc.animations.find((a) => a.name === name);
  if (anim === undefined) throw new CoreInputError(`animation "${name}" is not one of this document's [${doc.animations.map((a) => a.name).join(', ')}]`);
  const t = anim.timelines;
  const c = anim.constraints;
  const left: string[] = [];
  for (const [kind, n] of [['ik', c.ik.length], ['transform', c.transform.length], ['path', c.path.length], ['physics', c.physics + (c.physicsKeyed?.length ?? 0)], ['slider', c.slider.length]] as const) if (n > 0) left.push(`${kind} constraint timelines`);
  if (t.attachments.some((a) => a.sequence !== null)) left.push('a sequence timeline');
  if (t.drawOrder.length > 0) left.push('the draw order');
  for (const a of t.attachments) {
    if (a.deform === null) continue;
    const g = doc.skins.find((k) => k.name === a.skin)?.attachments[a.slot]?.[a.attachment]?.geometry;
    if (g?.kind === 'path') left.push(`a deform of path attachment "${a.skin}/${a.slot}/${a.attachment}"`);
  }
  if (left.length > 0) throw new CoreInputError(`animation "${name}" keys ${left.join(', ')}, which the live tracks do not mix — they mix bone, slot colour, attachment and deform timelines, and fire events (issue #1336)`);
  const boneIndex = new Map(doc.bones.map((b, i) => [b.name, i]));
  const slotIndex = new Map(doc.slots.map((s, i) => [s.name, i]));
  const timelines: MixTimeline[] = [];
  for (const target of t.slots) {
    const slot = slotIndex.get(target.name) as number;
    for (const tl of target.timelines) {
      if (tl.kind === 'attachment') timelines.push({ type: 'attachment', slot, keys: tl.keys, ids: [`attachment|${target.name}`], instant: true });
      else timelines.push({ type: 'colour', slot, kind: tl.kind, keys: tl.keys, ids: COLOUR_PROPERTIES[tl.kind].map((p) => `${p}|${target.name}`), instant: false });
    }
  }
  for (const target of t.bones) {
    const bone = boneIndex.get(target.name) as number;
    for (const tl of target.timelines) timelines.push({ type: 'bone', bone, kind: tl.kind, keys: tl.keys, ids: BONE_PROPERTIES[tl.kind].map((p) => `${p}|${target.name}`), instant: tl.kind === 'inherit' });
  }
  for (const a of t.attachments) {
    if (a.deform === null) continue;
    const identity = `${a.skin}/${a.slot}/${a.attachment}`;
    timelines.push({ type: 'deform', identity, timeline: a, ids: [`deform|${a.slot}|${identity}`], instant: false });
  }
  if (t.events.length > 0) timelines.push({ type: 'events', keys: t.events, ids: ['event'], instant: true });
  return { name, duration: t.duration, timelines, ids: new Set(timelines.flatMap((x) => x.ids)) };
}

/**
 * The property ids an animation's timelines key, in the order the state
 * applies them — what `CO51` holds to spine-core's `Animation.timelines`, since
 * a timeline's mode depends on which timeline of the same track saw its
 * property first.
 */
export function mixPropertyOrder(doc: CompiledDocument, animation: string): string[][] {
  return mixAnimationOf(doc, animation).timelines.map((x) => x.ids);
}
