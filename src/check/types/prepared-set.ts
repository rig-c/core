import type { Frame, FrameSet } from '../../render_shared.ts';

/** One reference frame and the candidate frame that shares its index. */
export interface FramePair {
  index: number;
  file: string;
  frame: Frame;
}

/** One frame set, posed and paired up with the frames on disk. */
export interface PreparedSet {
  set: FrameSet;
  candidateAnimation: string | null;
  candidateFrames: number;
  referenceFrames: number;
  pairs: FramePair[];
  /**
   * Every frame the candidate sampled, in index order — not only the ones a file
   * on disk pairs with.
   *
   * The contact sheet holds a tile for every SAMPLED frame, so a set that commits
   * two stills out of 311 needs all 311 poses to be compared against it
   * (`SheetCheck`). Kept as poses rather than plates: a `Frame` is geometry, and
   * holding 311 rendered plates of a busy shot is a quarter of a gigabyte.
   */
  frames: Frame[];
  notes: string[];
  /** Set when nothing could be compared at all, saying why. */
  missing: string | null;
}
