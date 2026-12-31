import type { AlphaMask } from '../mesh/mask.ts';

export type Pt = readonly [number, number];
export type Weights = ReadonlyArray<ReadonlyArray<{ bone: string; weight: number }>>;

/**
 * A fault planted on purpose, for the `mesh-quality` suite's negative controls
 * (MQ120 onward). `measureMeshQuality` plants none.
 *
 * - `omit-rows`: no allocation row at all — the report as it was before #1280,
 *   the baseline the opt-out identity is held to.
 * - `grade-undivided`: |h_u − h_v| not divided by L.
 * - `p10-is-min`: the minimum angle reported as the tenth percentile.
 * - `contrast-without-amplitude`: Δ measured with no declared amplitude, the
 *   reading §8 rejected (the deformation need is then absent).
 * - `load-without-theta`: the load reported as L · Δshare / 4, θ dropped.
 * - `undeclared-pair-is-rigid`: a pair of bones no track declares read as θ 0.
 * - `bstar-ignores-art`: B\* without the art test.
 * - `rows-required`: the rows counted as required.
 * - `mutates-input`: the measurement sorts the caller's triangle list in place.
 * - `gradation-defaulted`: an amplitude whose `gradation` is left out or `null` read at 0.75, §8's fixtures' value —
 *   the default issue #1291 measured and refused to choose.
 * - `load-needs-gradation`: `MQ_DEFORM_LOAD` left unread for want of a `gradation` it does not read.
 * - `gradation-ignored`: the need relaxed at 0.75 whatever `gradation` declares, so Δ no longer reads the field.
 */
export type AllocationPlant =
  | 'omit-rows'
  | 'grade-undivided'
  | 'p10-is-min'
  | 'contrast-without-amplitude'
  | 'load-without-theta'
  | 'undeclared-pair-is-rigid'
  | 'bstar-ignores-art'
  | 'rows-required'
  | 'mutates-input'
  | 'gradation-defaulted'
  | 'load-needs-gradation'
  | 'gradation-ignored';

/** The art as the allocation rows read it: art pixels on the mask's grid, and the scale that grid is at. */
export interface AllocationArt {
  mask: AlphaMask;
  /** 1 where the pixel is art (`alpha >= threshold`). */
  bits: Uint8Array;
  /** `pageScale`: texels = drawing px × scale. */
  scale: number;
}

/** A measured reading, or the sentence saying why there is none. */
export type Reading<T> = { measured: true; value: T } | { measured: false; reason: string };

export const unmeasured = (reason: string): { measured: false; reason: string } => ({ measured: false, reason });
