import type { DeformTransform } from './deform-spec.ts';

/**
 * A `soft` mask as the mesh builder sampled it: the file the generator named
 * and its level at each vertex, `0..1`, in the emitted vertex order — what a
 * `mask` envelope reads. Kept beside the attachment rather than in it, as a
 * depth map's `z` is, because the format has nowhere to carry it.
 */
export interface DeformSoftMask {
  mask: string;
  levels: readonly number[];
}

/** What an envelope did, for `explain` to print beside the model. */
export interface DeformEnvelopeReport {
  /** The envelope as the spec states it. */
  stated: string;
  /** How a vertex's weight is computed, written out. */
  formula: string;
  /**
   * Each vertex's weight, on the model's 1e-6 grid — the number its offset was
   * multiplied by. Every emitted offset is `round(weight × the un-enveloped
   * offset)`, so a reader reproduces the run from this and the model.
   */
  weights: number[];
  /** How many vertices took weight 0, and how many weight 1. */
  zero: number;
  full: number;
}

/**
 * What one evaluation did, for `explain` to print and a reviewer to check.
 *
 * `stated` is the spec's own parameters and `derived` the scalars the closed
 * form got out of them — the two lines that let somebody re-derive a column by
 * hand. `offsets` is the emitted run, so the report and the artifact cannot
 * disagree (`explain`'s `DEFORM` block, issue #316, quotes this rather than
 * re-evaluating it — see `src/deformmeasure.ts`).
 */
export interface DeformTransformReport {
  kind: DeformTransform['kind'];
  /** The transform as the spec states it. */
  stated: string;
  /** The scalars the closed form derived, e.g. `cos t − 1 = −0.021852`. */
  derived: string[];
  /** The closed form, written out. */
  formula: string;
  vertexCount: number;
  /** Largest offset magnitude in the run, and the vertex carrying it. */
  maxOffset: number;
  maxOffsetVertex: number;
  /**
   * The displacement the model states: `x, y` per vertex, already quantised by
   * the caller's rounder.
   *
   * On an attachment whose deform array is one pair per vertex this IS the
   * emitted run, which is the case every report printed before issue #389. On a
   * multi-influence one it is one WORLD displacement per vertex, and the array
   * the caller wrote from it is `expanded` on the compile result — the report
   * still quotes what was emitted rather than re-evaluating anything.
   *
   * Under an envelope these are the WEIGHTED displacements — what was emitted
   * — and `envelope` carries the weights.
   */
  offsets: number[];
  /** Present only on a key that states an `envelope` (issue #1413). */
  envelope?: DeformEnvelopeReport;
}

/** The compiler's `onModelGrid` (1e-6, then float32), passed in so the quantiser stays in one place. */
export type Rounder = (n: number) => number;
