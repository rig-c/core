import type { CoreAttachmentTimeline } from '../deform.ts';
import type { CoreDrawOrderKey } from '../draw_order.ts';
import type { CoreEventKey } from '../events.ts';

/** The bone timelines that key numbers, and the channels each key carries, in the order a curve indexes them. */
export const BONE_TIMELINE_CHANNELS = {
  rotate: ['value'],
  translate: ['x', 'y'],
  translatex: ['value'],
  translatey: ['value'],
  scale: ['x', 'y'],
  scalex: ['value'],
  scaley: ['value'],
  shear: ['x', 'y'],
  shearx: ['value'],
  sheary: ['value'],
} as const satisfies Record<string, readonly string[]>;
export type BoneNumberKind = keyof typeof BONE_TIMELINE_CHANNELS;

/** Every bone timeline this construct poses: the ten that key numbers, and `inherit`. */
export const BONE_TIMELINE_KINDS = [...(Object.keys(BONE_TIMELINE_CHANNELS) as BoneNumberKind[]), 'inherit'] as const;
export type BoneTimelineKind = (typeof BONE_TIMELINE_KINDS)[number];

/**
 * The slot timelines that key a colour: the key fields the writer spells each
 * with (`COLOUR_KEYS` in `src/compile.ts`), each field's hex length, and the
 * channels they carry, in the order a curve indexes them.
 */
export const SLOT_COLOUR_TIMELINES = {
  rgba: { fields: [['color', 8]], channels: ['r', 'g', 'b', 'a'] },
  rgb: { fields: [['color', 6]], channels: ['r', 'g', 'b'] },
  alpha: { fields: [], channels: ['a'] },
  rgba2: { fields: [['light', 8], ['dark', 6]], channels: ['r', 'g', 'b', 'a', 'r2', 'g2', 'b2'] },
  rgb2: { fields: [['light', 6], ['dark', 6]], channels: ['r', 'g', 'b', 'r2', 'g2', 'b2'] },
} as const satisfies Record<string, { fields: ReadonlyArray<readonly [string, number]>; channels: readonly string[] }>;
export type SlotColourKind = keyof typeof SLOT_COLOUR_TIMELINES;

/** Every slot timeline this construct poses. */
export const SLOT_TIMELINE_KINDS = ['attachment', ...(Object.keys(SLOT_COLOUR_TIMELINES) as SlotColourKind[])] as const;
export type SlotTimelineKind = (typeof SLOT_TIMELINE_KINDS)[number];

/**
 * The groups of an animation after its bones and slots, in the document's
 * order: the constraint timelines (construct 5, `../constraints.ts`) and this
 * construct's remainder — attachment timelines (`../deform.ts`), the draw
 * order (`../draw_order.ts`) and events (`../events.ts`). Every key time in
 * them sets the runtime's duration.
 */
export const LATER_GROUPS = ['constraints', 'attachments', 'drawOrder', 'events'] as const;

/** A key's curve as read: linear, a hold, or four float32 numbers per channel. */
export type CoreCurve = 'linear' | 'stepped' | number[];

/**
 * One key, as read: its time and channels as the runtime stores them
 * (float32), the same two as the document states them (the doubles the file's
 * text parses to — what a Bézier's polyline is computed from, the header's
 * measurement), its curve, and a name or mode where the kind keys one.
 */
export interface CoreKey {
  time: number;
  values: number[];
  stated: { time: number; values: number[] };
  curve: CoreCurve;
  /** An attachment key's placeholder (`null` shows nothing). */
  name?: string | null;
  /** An inherit key's mode, folded. */
  mode?: string;
}

export interface CoreTimeline<K extends string> {
  kind: K;
  keys: CoreKey[];
}

export interface CoreTarget<K extends string> {
  name: string;
  timelines: Array<CoreTimeline<K>>;
}

/**
 * One animation's timelines, as far as this construct reads them: the bone
 * and slot timelines in full, and of every later group only how many
 * timelines it holds and its key times (which set the runtime's duration).
 */
export interface CoreAnimationTimelines {
  /** The model's declared duration. */
  declared: number;
  /** The runtime's duration: the last key time of every timeline, as float32 — the header's rule. */
  duration: number;
  bones: Array<CoreTarget<BoneTimelineKind>>;
  slots: Array<CoreTarget<SlotTimelineKind>>;
  /** Timelines per later group, in `LATER_GROUPS` order; a group holding none is not listed. */
  later: Array<[(typeof LATER_GROUPS)[number], number]>;
  /** The deform and sequence timelines, each attachment's (`../deform.ts`). */
  attachments: CoreAttachmentTimeline[];
  /** The draw-order keys (`../draw_order.ts`); empty where the animation keys none. */
  drawOrder: CoreDrawOrderKey[];
  /** The event keys (`../events.ts`); empty where the animation fires none. */
  events: CoreEventKey[];
}
