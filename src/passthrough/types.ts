import type { AttachmentPose, Piece } from '../render_shared/pose.ts';

/** The reading's file name inside an animation's frame directory, and its format tag. */
export const PASS_THROUGH_FILE = 'pass-through.json';
export const PASS_THROUGH_SPEC = 'rigc-pass-through/1';

/**
 * How many steps a run must reach for a frame to pass through: more than one.
 * One step is the outlines' own resolution — the cloth's outermost drawn cell and
 * the leg's first covered step can sit one step apart on two edges that only
 * touch — so a run of one is the outlines meeting, and two is the leg showing.
 */
export const PASS_THROUGH_RUN = 2;

/**
 * The opacity, of 255, a cell's centre must be painted at to count as drawn: the
 * half-opacity line, where an antialiased edge is. The renderer paints anything
 * above 0.5 of 255, which would put the outline on the faintest fringe of the
 * art; `rasterisePiece` reports the painted alpha rounded, and this reads it.
 */
export const DRAWN_ALPHA = 128;

/** One pair as the flag names it: the cloth that should hold the leg, and the leg. */
export interface PassPair {
  cloth: string;
  leg: string;
}

/** A malformed `--pass-through` value, or a pair the poses cannot be read for — said by name. */
export class PassThroughError extends Error {}

/** One sampled frame: its index, its time, the pieces it draws in draw order, and every slot's whole attachment. */
export interface PassFrame {
  index: number;
  time: number;
  pieces: readonly Piece[];
  attachments: readonly AttachmentPose[];
}

/** A world box `[minX, minY, maxX, maxY]`, world units, y up. */
export type PassBox = [number, number, number, number];

/** The side of the cloth a run is read on — its setup pose's left (−x) or right (+x). */
export type PassSide = 'left' | 'right';

/** One read frame's figures. */
export interface PassDepth {
  index: number;
  time: number;
  /** The longest run on the frame, in steps. */
  cells: number;
  /** `cells` in world units: `cells × cell`. */
  depth: number;
  /** The step: one texel of the coarser of the two drawings at the setup pose, world units. */
  cell: number;
  /** The side the longest run is on; the left on a tie. */
  side: PassSide;
}

/** A frame on which the cloth passes through the leg. */
export interface PassFrameReading extends PassDepth {
  /** The cloth's attachment at the frame. */
  attachment: string;
  /** Read rows whose run reaches `PASS_THROUGH_RUN`, over both sides. */
  rows: number;
  /** The world box of every run of a row whose run reaches `PASS_THROUGH_RUN`: from the cloth's outline to the run's far end. */
  box: PassBox;
}

/** One pair's reading over one frame set. */
export interface PairReading {
  cloth: string;
  leg: string;
  /** Frames on which both slots draw. */
  drawn: number;
  /** Of those, frames on which the cloth draws over the leg — the frames read. */
  over: number;
  /** Every frame that passes through, in frame order; empty when none does. */
  frames: PassFrameReading[];
  /** The read frame with the longest run — the earliest on a tie — or `null` when no frame is read. */
  deepest: PassDepth | null;
}

/** `pass-through.json`: one frame set's reading, every pair the flag names, in the flag's order. */
export interface PassThroughFile {
  spec: typeof PASS_THROUGH_SPEC;
  /** The animation, or `null` for a skeleton with none (its one frame is the setup pose). */
  animation: string | null;
  skin?: string;
  fps: number;
  /** What the numbers mean, stated in the file so a reader does not need this module. */
  reading: { read: string; drawn: string; rows: string; run: string; passes: string; box: string };
  pairs: PairReading[];
}

/**
 * A planted defect, for the suite's mutants only (`PX` controls in the
 * pass-through suite). Production passes none.
 */
export interface PassPlant {
  /** Read a frame whichever slot draws over the other. */
  ignoreDrawOrder?: boolean;
  /** The run a frame needs to pass through, in steps, rather than `PASS_THROUGH_RUN`. */
  run?: number;
  /** Read the cloth's rows in the frame's world rather than in its setup pose. */
  rowsInWorld?: boolean;
  /** Step the run in the cloth's setup-pose cells carried to the frame, rather than in world units. */
  cellSteps?: boolean;
}
