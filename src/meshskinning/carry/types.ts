import type { Pt } from '../envelope.ts';
import type { SampleLocation, SampleTerms } from '../samples.ts';

export interface Hit extends SampleLocation {
  triangle: number;
}

/** Operations owned by the mesh entry and its carrier reader. Bound once when a reduction starts. */
export interface CarryOps {
  r6: (n: number) => number;
  isMeshError: (error: unknown) => error is Error;
  uvCarriers: (uvs: readonly number[], triangles: readonly number[], samples: ReadonlyArray<{ uv: [number, number] }>, who: string) => Array<Hit | null>;
  carrierIn: (x: number, y: number, x0: number, y0: number, x1: number, y1: number, a: number, b: number, c: number,
    u: (v: number) => number, v: (v: number) => number, slot: number) => Hit | null;
  resolveCarriers: (x: number, y: number, hits: readonly Hit[], who: string, uv: (v: number) => Pt) => Hit | null;
}

/** A reduction's working mesh as the carried residual reads it: vertices by stable id, read live — the reduction appends to these arrays. */
export interface CarriedMesh {
  pos: ReadonlyArray<readonly [number, number]>;
  uv: ReadonlyArray<readonly [number, number]>;
  weights: ReadonlyArray<ReadonlyArray<{ bone: string; weight: number }>>;
}

/**
 * Faults planted in the carried residual, for the `mesh-compare` suite's controls (MQ134 onward); a reduction plants
 * none. `stale-carrier`: the samples of a removed triangle are not re-carried, so they keep its carrier and value.
 * `lost-maximum`: when the sample that held the largest value is recomputed, the largest is taken over the recomputed
 * samples alone. `no-rollback`: a refused trial leaves its values in place. `previous-candidate`: each accepted trial
 * becomes the baseline, so the next is measured against the previous accepted candidate rather than the source.
 */
export type CarryPlant = 'stale-carrier' | 'lost-maximum' | 'no-rollback' | 'previous-candidate';

/** What the carried residual computed — the work a control and §7 read; the report carries none of it. */
export interface CarryTally {
  /** Trials made: one per removal, run or post-pass the static rows let through, and one per refinement insertion. */
  trials: number;
  commits: number;
  rollbacks: number;
  /** Samples whose carrier was searched again and whose value was recomputed, over every trial. */
  samplesRecomputed: number;
  /** Sample × triangle containment tests made by those searches. */
  containmentTests: number;
  trianglesRemoved: number;
  trianglesAdded: number;
  /** Trials that re-carried every sample — the bounded fallback, taken only when the area band moved a triangle it did not change. */
  fullRecarries: number;
  /** The most samples one trial recomputed. */
  peakAffected: number;
}

/** The carried residual's reading of the working mesh: a value on the `r6` grid, or why there is none. */
export type CarryReading = { state: 'measured'; value: number } | { state: 'refused' | 'not-measurable'; reason: string };

/** What a control reads when it holds the carried state to the full recompute (`SkinningCarry.compareWithFull`). */
export interface CarryCheck {
  /** Every sample's value within `CARRY_TOLERANCE`, the same samples measured, and the same uncarried counts. */
  equal: boolean;
  /** The largest |carried − full| over samples both measure. */
  sampleDiff: number;
  /** Samples measured by one and not the other. */
  measuredMismatch: number;
  carried: { max: number; measured: number; uncarried: number; reading: CarryReading };
  full: { max: number; measured: number; uncarried: number };
}

/**
 * How far a carried sample value may sit from the full recompute's, px. The two read the same terms through
 * `sampleResidual`; they differ only in the order a triangle's corners are summed (the working mesh's order against
 * the canonical mesh's) and, for a sample on an edge two triangles share, in which of them carries it — float
 * rounding of terms of order 10² px. Measured on the controls (MQ135) and stated there.
 */
export const CARRY_TOLERANCE = 1e-9;

export type Tri = readonly [number, number, number];

interface CarryLogEntry {
  j: number;
  slot: number;
  b0: number;
  b1: number;
  b2: number;
  value: number;
}

export interface Pending {
  removed: number[];
  firstAdded: number;
  log: CarryLogEntry[];
  appended: Array<[number, number]>;
  measured: number;
  uncarried: number;
  refused: string | null;
  broken: string | null;
  plantMax: { value: number; at: number };
  /** Under `previous-candidate`: the candidate terms of each sample the trial recomputed, made the baseline on commit. */
  rebase: Array<[number, SampleTerms | null]>;
  checked: number[];
  /** A fallback trial: every list is rebuilt from the carriers, and rebuilt again on rollback; with the live flags it moved. */
  fallback: boolean;
  liveWas: Array<[number, boolean]>;
}
