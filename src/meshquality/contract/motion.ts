import type { AttachmentRef } from './geometry.ts';

/** P7/P11: a frame named by a stable id carrying animation, phase and time. Stage C. */
export interface FrameRef {
  id: string;
  animation: string | null;
  phase: 'grid' | 'irr' | null;
  time: number | null;
  index: number | null;
  role: 'selection' | 'held-out' | 'baseline';
}

/** §3's motion bounds. Stage C. */
export interface MotionBounds {
  maxLocalDeformation: number;
  maxStretch?: number;
  minStretch?: number;
}

/** §3's schedule. Stage C. */
export interface MotionSchedule {
  frames: Array<'setup' | { animation: string; times: number[] } | { animation: string; fps: number }>;
  phases: Array<'grid' | 'irr'>;
  physics: { mode: 'none' } | { mode: 'step'; dt: number; warmupSteps: 0 };
  selection: string[];
}

/**
 * The schedule a motion section was measured under. The contract names this
 * type without defining it; stage C (issue #1230) defines it as the schedule as
 * given plus what was walked from it (`ScheduleWalked`, at the end of this file).
 */
export type ScheduleUsed = MotionSchedule & ScheduleWalked;

/**
 * Issue #1315: what `MotionComparisonInput.overBound` asks for — how many over-bound samples each row lists at most,
 * worst first (a whole number, 1 or more; no default), and which triangles the per-triangle table lists: those over
 * the row's bound, or every triangle that has a reading. Echoed in `effective` when set.
 */
export interface OverBoundRequest {
  maxSamples: number;
  triangles: 'over-bound' | 'all';
}

/**
 * One sample over a motion bound (issue #1315): the sample by §3's id — an art pixel of the mask grid, or a reference
 * hull vertex — with its UV; the frame its worst value over every frame walked was taken at (the first such frame in
 * walk order), whose `role` says selection, held out or baseline; that value; and the candidate's UV triangle that
 * carries the sample, by index and by its three vertex indices.
 */
export interface OverBoundSample {
  at: { pixel?: [number, number]; vertex?: number; uv: [number, number] };
  frame: FrameRef;
  value: number;
  triangle: number;
  corners: [number, number, number];
}

/** One sample-taken motion row with a declared bound (issue #1315): every sample over it counted, the worst listed. */
export interface OverBoundRow {
  code: string;
  attachment: AttachmentRef;
  region: string | null;
  bound: { op: '<=' | '>='; value: number };
  /** Samples whose worst value over every frame walked fails the bound — all of them, whether or not they are listed. */
  total: number;
  /** At most `maxSamples` of them: worst first, then in §3's domain order (art pixels row by row, then hull vertices). */
  samples: OverBoundSample[];
}

/** Each candidate triangle's worst value of one motion row over the selection frames (issue #1315). */
export interface TriangleMaxima {
  code: string;
  attachment: AttachmentRef;
  bound: { op: '<=' | '>='; value: number };
  /** Worst first, then triangle index; over-bound triangles only, or every triangle with a reading, as asked. */
  values: Array<{ triangle: number; value: number }>;
}

/** Issue #1315's report block on a compared candidate. */
export interface OverBoundReport {
  /** How many frames the selection named and the schedule walked — the frames `triangles` reads; 0 leaves every table empty. */
  selectionFrames: number;
  rows: OverBoundRow[];
  triangles: TriangleMaxima[];
}

/** What a motion section walked from the schedule it was given (`ScheduleUsed`). */
export interface ScheduleWalked {
  /** Every frame the schedule names, in walk order, each with its role (P11). */
  walked: FrameRef[];
  /** The roles among those frames — what the section has evidence for. */
  roles: Array<FrameRef['role']>;
  /** P11: true only when at least one held-out frame, disjoint from `selection`, was walked. */
  heldOutClaim: boolean;
  /** P10: every walk resets physics at time 0 and steps from there, the same steps for the reference and every candidate. */
  reset: 'physics reset at time 0';
  /** Each walk: the animation, the phase (null for explicit times), and how many steps reached its last frame. */
  walks: Array<{ animation: string; phase: 'grid' | 'irr' | null; steps: number }>;
}
