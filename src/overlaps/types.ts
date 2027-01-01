import type { Plate } from '../../tools/plate.ts';
import type { Piece } from '../render_shared.ts';

/** The reading's format tag. */
export const OVERLAPS_SPEC = 'rigc-overlaps/1';

/** A covered area's pixel box `[x0, y0, x1, y1]`: frame pixels, x right, y down, both ends inclusive. */
export type OverlapBox = [number, number, number, number];

/** One sampled frame: its index, its time and the pieces it draws, in draw order. */
export interface OverlapFrame {
  index: number;
  time: number;
  pieces: readonly Piece[];
}

/** One pair's figures on one frame. */
export interface FramePair {
  under: string;
  over: string;
  /** Pixels `over` drew where `under` had already drawn. */
  px: number;
  box: OverlapBox;
}

/** One pair's figures over a set. */
export interface PairTotal {
  under: string;
  over: string;
  /** Frames on which `over` covers `under` by one pixel or more. */
  frames: number;
  /** Frames in the set. */
  of: number;
  /** Those frames as inclusive runs of indices, ascending. */
  runs: Array<[number, number]>;
  /** The frame it covers the most pixels on — the earliest on a tie. */
  most: { index: number; px: number };
  /** Whether, on every frame it covers on, every pixel `over` draws is a pixel `under` drew first: the slot in front lies wholly on the one behind. */
  inside: boolean;
  /**
   * `false` for layering the motion does not move: it covers on every frame of
   * the set, and either by one pixel count on each or with `inside` true.
   */
  varies: boolean;
}

/** `overlaps.json`: one frame set's reading. */
export interface OverlapsFile {
  spec: typeof OVERLAPS_SPEC;
  /** The animation, or `null` for a skeleton with none (its one frame is the setup pose). */
  animation: string | null;
  skin?: string;
  fps: number;
  /** What the numbers mean, stated in the file so a reader does not need this module. */
  reading: { drawnAlpha: number; unit: 'frame pixels'; rule: string };
  frames: Array<{ index: number; time: number; pairs: FramePair[] }>;
  pairs: PairTotal[];
}

/**
 * A planted defect, for the suite's mutants only (`OX` controls in
 * `selftest.ts`). Production passes none.
 */
export interface OverlapPlant {
  /** Rasterise the pieces in reverse draw order, so the earlier-drawn slot reads as the one in front. */
  reverse?: boolean;
  /** Count a pixel drawn at any painted alpha rather than at `DRAWN_ALPHA`. */
  anyAlpha?: boolean;
  /** Read every pair as varying, so static layering prints pair by pair. */
  noStatic?: boolean;
}

/** One frame's per-pixel lists of the slots that drew there, in draw order — what both the counts and the plate read. */
export interface FrameDraw {
  /** Slot names, in the order they first drew on this frame. */
  slots: string[];
  /** Per pixel, row major, the indices into `slots` that drew it, in draw order; `null` where nothing did. */
  lists: Array<number[] | null>;
}

/** One set's reading, plus what the plates need: the frames' per-pixel lists, kept only for frames a plate is drawn of. */
export interface OverlapReading {
  frames: OverlapsFile['frames'];
  pairs: PairTotal[];
  /** Per plated frame index, its draw — the frames with a varying pair covering. */
  plated: Map<number, FrameDraw>;
}

/** One label the plate drew: the slot's name as printed, its box, the contour pixel it names, and whether a leader line joins them. */
export interface PlateLabel {
  /** The slot's name, exactly as the lines print it. */
  name: string;
  /** The label's ink box `[x0, y0, x1, y1]`, frame pixels, both ends inclusive — the text's full 5x7 cells. */
  box: OverlapBox;
  /** The contour pixel the label names: the slot's topmost boundary pixel, the leftmost on a tie. */
  anchor: [number, number];
  /** Whether no candidate along the contour was free and the label sits at the nearest free spot, joined by a line. */
  leader: boolean;
  /** Whether no free spot was left on the plate at all, so the label sits at its first candidate and may crowd another — stated, never silent. */
  crowded: boolean;
}

/**
 * A planted defect of the plate, for the suite's mutants only (`OX07`, `OX08`
 * in `selftest.ts`). Production passes none.
 */
export interface OverlapPlatePlant {
  /** Every label at its first candidate, above the contour's top, whatever it crowds — placement off. */
  atTop?: boolean;
  /** Labels drawn in capitals, as the font once drew every name. */
  upper?: boolean;
}

/** An outline plate and the labels on it, as the writer placed them. */
export interface LabelledPlate {
  plate: Plate;
  /** In draw order, one per participant drawn on the frame. */
  labels: PlateLabel[];
}
