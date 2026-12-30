import type { AttachmentPose, Piece, Viewport } from '../render_shared.ts';

/** The reading's file name inside an animation's frame directory, and its format tag. */
export const SEAM_FILE = 'seam.json';
export const SEAM_SPEC = 'rigc-seam/1';

/** One pair as the flag names it. Reversing it preserves the union and exchanges the ghost owners. */
export interface SeamPair {
  a: string;
  b: string;
}

/** A malformed `--seam` value, or a pair the poses cannot be read for — said by name. */
export class SeamError extends Error {}

/** One sampled frame: its index, its time, the pieces it draws, and every slot's whole attachment. */
export interface SeamFrame {
  index: number;
  time: number;
  pieces: readonly Piece[];
  attachments: readonly AttachmentPose[];
}

/** A world box `[minX, minY, maxX, maxY]`, world units, y up. */
export type SeamBox = [number, number, number, number];

/** One counted gap cell: centre in world units, y up. */
export interface SeamCell {
  x: number;
  y: number;
  setupTop: string | null;
  setupUnder: string | null;
}

/** Optional detail; absent preserves the existing sidecar bytes. */
export interface SeamOptions {
  cells?: SeamCellReader;
}

/** Fills setup attribution for counted cells; reusable across pairs and frame sets. */
export type SeamCellReader = (cells: SeamCell[], side: number) => void;

/** What one frame reads of one kind. */
export interface SeamHit {
  index: number;
  /** Seconds. */
  time: number;
  /** Cells counted: one cell is one texel of the coarser drawing at the setup pose. */
  px: number;
  /** The cell's side, world units. */
  cell: number;
  /** `px × cell²`, world units². */
  area: number;
  /** The counted cells' whole squares, world units, y up. */
  box: SeamBox;
  /** Opt-in on gapOpen/gapCovered only; descending y, then ascending x. */
  cells?: SeamCell[];
}

/** A run of consecutive frames of one kind — first and last frame, their times, the most cells on any of them. */
export interface SeamSpan {
  frames: [number, number];
  /** Seconds. */
  times: [number, number];
  maxPx: number;
}

/** One kind over one frame set. */
export interface SeamKindReading {
  /** Every frame with a cell of this kind, in frame order; empty when none has. */
  frames: SeamHit[];
  /** `frames` as runs of consecutive frame indices. */
  spans: SeamSpan[];
  /** The frame with the most cells — the earliest on a tie — or `null` when none has any. */
  worst: SeamHit | null;
}

/** Connectivity of two initially overlapping single material components, at grid resolution. */
export interface SeamContactFrame {
  index: number;
  time: number;
  status: 'joined' | 'separated' | 'unavailable';
  /** Non-null exactly when the observation is unavailable; never a measured zero. */
  reason: string | null;
}

/** One pair's reading over one frame set. */
export interface SeamPairReading {
  a: string;
  b: string;
  /** Frames on which both slots draw. */
  drawn: number;
  /** Of those, frames whose two drawings overlap at the setup pose — the frames read. */
  banded: number;
  /** `skip` when no frame is read: nothing to measure, which is not a pass. */
  status: 'read' | 'skip';
  /** Every frame with a gap or a ghost, ascending. */
  opens: number[];
  /** The most cells of either kind on any frame; 0 when none opens. */
  maxPx: number;
  gap: SeamKindReading;
  ghost: SeamKindReading;
  /** Ghost cells drawn by `a` only; together with ghostB, an exact partition of ghost. */
  ghostA: SeamKindReading;
  /** Ghost cells drawn by `b` only. Ownership is the flag's order, not draw order. */
  ghostB: SeamKindReading;
  /** Gap cells whose skeleton composite has no rendered alpha at the cell centre. */
  gapOpen: SeamKindReading;
  /** Gap cells whose skeleton composite has positive rendered alpha, even below half opacity. */
  gapCovered: SeamKindReading;
  /** Positive-alpha cells contributed by the named slot where all OTHER slots have zero alpha. Independent of the band. */
  exposureA: SeamKindReading;
  exposureB: SeamKindReading;
  /** Every sampled frame, including unavailable frames. Independent of raw gap/ghost and their summaries. */
  jointContact: { frames: SeamContactFrame[] };
}

/** `seam.json`: one frame set's reading, every pair the flag names, in the flag's order. */
export interface SeamFile {
  spec: typeof SEAM_SPEC;
  /** The animation, or `null` for a skeleton with none (its one frame is the setup pose). */
  animation: string | null;
  skin?: string;
  fps: number;
  /** What the numbers mean, stated in the file so a reader does not need this module. */
  reading: { read: string; cell: string; drawn: string; band: string; carried: string; gap: string; ghost: string; box: string; status: string; ghostA: string; ghostB: string; gapOpen: string; gapCovered: string; exposureA: string; exposureB: string; jointContact: string };
  pairs: SeamPairReading[];
}

/**
 * A planted defect, for the suite's mutants only (`SE` controls in
 * `selftest.ts`). Production passes none.
 */
export interface SeamPlant {
  /** Compare the frame with the setup pose in the world, carrying nothing back. */
  world?: boolean;
  /** Read gap cells anywhere on the grid, not only inside the band's hull. */
  noHull?: boolean;
  /** Count a gap cell only when BOTH pieces' views find it drawn at the setup pose, rather than either. */
  bothViews?: boolean;
  /** Count a ghost cell wherever a piece draws what its partner's view had none of, not only from the band. */
  ghostAnyArt?: boolean;
  /** Attribute every ghost to a, regardless of which piece draws it. */
  ghostOnlyA?: boolean;
  /** Ignore later drawings when reading ghosts. */
  hiddenGhost?: boolean;
  /** Bridge unrelated overlap cells with the old global hull. */
  globalHull?: boolean;
  /** Force a measured contact to one answer, ignoring the rendered material. */
  contact?: 'joined' | 'separated';
  /** Wrong composite readings: half opacity, only the pair, or every gap forced to one kind. */
  gapCoverage?: 'half' | 'pair' | 'open' | 'covered';
  /** Report a pair with no band as read, rather than as a SKIP. */
  skipAsRead?: boolean;
  /** Count nothing. */
  never?: boolean;
}

/** The world grid one frame of one pair is read on. */
export interface SeamGrid {
  viewport: Viewport;
  cell: number;
}
