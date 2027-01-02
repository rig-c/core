/**
 * Shared constants and types for `tools/pose_floor.ts`.
 */
import type { PoseLegibility } from '../../src/pose.ts';
import type { Piece } from '../../src/render.ts';

export const FLOOR_EXAMPLE = 'spineboy';
export const FLOOR_SIZES = [24, 32, 48, 64, 96, 128, 192];
export const FLOOR_TEXTURES = ['native', 'blur1', 'blur2', 'flat'] as const;
export type FloorTexture = (typeof FLOOR_TEXTURES)[number];
/** Within this many frame pixels of the truth, a placement counts as found. The issue's own bar. */
export const FLOOR_WITHIN_PX = 2;

export type FloorOutcome = 'found' | 'wrong' | 'ambiguous' | 'refused';

export interface FloorTrial {
  frame: string;
  slot: string;
  size: number;
  texture: FloorTexture;
  outcome: FloorOutcome;
  /** Distance from the truth, frame pixels; null when nothing was placed. */
  error: number | null;
  /** `null` only when the part was not searched, which on this material means a defect in this tool. */
  legibility: PoseLegibility | null;
  /**
   * The residual `pose` would report AT the truth — scale 1, rotation 0, the
   * crop's own offset — over every part pixel, with the objective `pose` uses.
   */
  truthResidual: number;
  /**
   * The search's own miss, as opposed to the objective's or the verdict's: not
   * found, the truth scores below the best residual reported, and no reported
   * placement (best or alternate) is within `FLOOR_WITHIN_PX` of it. A failure
   * that is not a miss is one the search could not have fixed — the objective
   * prefers something else there, or the truth was reported and tied (#865).
   */
  missed: boolean;
  /**
   * Where the refinement left the truth, level by level, coarsest first (issue
   * #877). Per level: the rank, among the candidates that level handed on, of
   * the one nearest the truth, how far off it was, whether the next level took
   * it, and that level's own objective at the truth beside its best. `truth <
   * best` on a level is the level preferring the truth over everything it kept.
   */
  search: FloorLevel[];
  /**
   * The full-resolution polish of the seed nearest the truth: how many moves it
   * accepted, how many of them were scale escapes, whether a window held one,
   * where it ended and what the same objective says at the truth. `truth < end`
   * is a polish that stopped on a point its own objective scores worse than the
   * truth — the class issue #877 was about.
   */
  polish: FloorPolish | null;
  /**
   * The coarse seed nearest the truth, as the coarse field handed it down
   * (issue #892): its offset, the rotation the field kept for its cell, and the
   * field's own objective there at that rotation and at the truth's (0°). `gap`
   * is the second minus the first — how far the truth's rotation lost the cell
   * by. `null` when the trace has no coarse row, as on a grid written before it.
   */
  coarseSeed: FloorCoarseSeed | null;
}

export interface FloorCoarseSeed {
  distance: number;
  rotation: number;
  kept: number;
  atTruth: number | null;
  gap: number | null;
  /** Pyramid index of the coarse level, and of the first level whose nearest candidate is within 15° of the truth's rotation (-1 when none is). */
  level: number;
  correctedAt: number;
}

export interface FloorLevel {
  level: number;
  reduction: number;
  /** Rank of the candidate nearest the truth, 0 = the level's best. */
  rank: number;
  /** Frame pixels between that candidate and the truth. */
  distance: number;
  /** Whether the next level polished it; `true` on the last level, which hands on to the report. */
  carried: boolean;
  /** The level's objective at the truth, and at its own best. */
  truth: number;
  best: number;
  /**
   * Degrees between the truth's rotation (0, by construction) and the rotation
   * the candidate nearest the truth carries out of this level, in (-180, 180]
   * (issue #892). `null` on a grid written before the column existed.
   */
  rotation: number | null;
  /**
   * The same two figures for the SEED nearest the truth, as this level took it
   * in — at the coarse level that is the rotation the coarse field kept for the
   * anchor cell, before any polish or re-grid has touched it.
   */
  seedDistance: number | null;
  seedRotation: number | null;
}

export interface FloorPolish {
  steps: number;
  escapes: number;
  clamped: boolean;
  end: number;
  truth: number;
}

export interface Scene {
  name: string;
  pieces: Piece[];
}

export interface FloorCell {
  size: number;
  texture: FloorTexture;
  trials: FloorTrial[];
  found: number;
  wrong: number;
  ambiguous: number;
  refused: number;
  /** Trials the search itself missed — see `FloorTrial.missed`. */
  missed: number;
  /** Mean `legibility.texture` over the cell's parts. */
  meanTexture: number;
}

/**
 * What the floor is a floor OF: the detail under which `pose` placed at most
 * this share of the grid's trials, stated on at least `FLOOR_MIN_TRIALS`.
 */
export const FLOOR_FAIL_RATE = 0.1;
export const FLOOR_MIN_TRIALS = 30;

/** The candidate detail thresholds, smallest first — a fixed ladder, so the derivation cannot be tuned to the data. */
export const FLOOR_DETAIL_LADDER = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];

export interface DerivedFloor {
  /** The smallest size the grid measured. Not a threshold found in the data — see `POSE_FLOOR`. */
  span: number;
  /** The largest ladder rung under which at most `FLOOR_FAIL_RATE` of the trials were found. */
  detail: number;
  /** Found share under the rung, and over it, with their trial counts. */
  rateBelow: number;
  under: number;
  rateAbove: number;
  over: number;
}
