import type { CoreCurve } from '../animation/timelines.ts';

/** A sequence timeline's modes, as the model spells them. */
export const SEQUENCE_MODES = ['hold', 'once', 'loop', 'pingpong', 'onceReverse', 'loopReverse', 'pingpongReverse'] as const;
export type SequenceMode = (typeof SEQUENCE_MODES)[number];

/** One deform key, as read: its time float32 and as stated, its curve, and its run. */
export interface CoreDeformKey {
  time: number;
  stated: number;
  curve: CoreCurve;
  offset: number;
  /** The run as the document states it; the runtime stores each float32. */
  vertices: number[];
}

/** One sequence key, as read — each field the parser's value where unstated. */
export interface CoreSequenceKey {
  time: number;
  mode: SequenceMode;
  index: number;
  /** Float32, as the runtime stores it. */
  delay: number;
}

/** One attachment's timelines in one animation: the skin, slot and placeholder it names, and its deform and sequence keys. */
export interface CoreAttachmentTimeline {
  skin: string;
  slot: string;
  attachment: string;
  deform: CoreDeformKey[] | null;
  sequence: CoreSequenceKey[] | null;
}
