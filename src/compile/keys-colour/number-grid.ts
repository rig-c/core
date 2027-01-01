import { f32 } from '../../core/float32.ts';

/**
 * A closed-form model's own resolution: 1e-6 in the model's unit. The rounder
 * the two evaluators are handed (`evaluateDeformTransform`,
 * `evaluateTrackDerive`), and nothing else.
 *
 * ⭐ **It is not the file's precision**, which is `f32` and only `f32`: this
 * ends in `f32`, so what a model evaluates to is a float's shortest name like
 * every other emitted number, and the audit a model prints is the file's number
 * to the digit. What the grid does is one step earlier.
 * The models are trigonometry — a sinusoid, a turn, `cos t − 1`, `sin t` — and
 * their identities are exact values float64 misses by ~1e-16: a wave sampled on
 * its zero crossings, a whole revolution (`sin 2π` is −2.4e−16), a pitch of 0.
 * The refusal issue #350 added, *a stated model that evaluates to an all-zero
 * run*, and the identity it is held apart from are both statements about that
 * zero, so the model needs a resolution at which a zero IS a zero.
 *
 * Measured, because the brief for #716 retired this with `r6` and it did not
 * survive contact: handed `f32` instead, the `gallery/nod` build emitted **90**
 * deform offsets like `-1.2246468e-15` on its ears where the model meant 0, and
 * `DT07`/`DT08` in `selftest.ts` went red — the zero-crossing wave and the
 * too-short bend were no longer refused, and `degrees: 360` no longer emitted
 * the identity. A float32 grid is relative and has no zero to land on; this
 * one is absolute, and 1e-6 of a pixel or a degree is below anything the art
 * or the pose can state.
 */
export function onModelGrid(n: number): number {
  return f32(Math.round(n * 1e6) / 1e6);
}

/**
 * One number of the header's setup-pose bounding box as `build` writes it
 * (issue #907): the double rigc's core computed — equal to spine-core's
 * `getBounds` at tolerance 0 (`tools/core_gate.ts`'s bounds rows) — on the
 * model's 1e-6 grid at float32 (`onModelGrid`).
 *
 * ⭐ **Why the grid and not the bare float32.** A box edge that sits at the
 * setup pose's origin lands on the residue of a cancellation: gallery/flex's
 * and gallery/ride's lower edge is 1.1368683772161603e-13 — one ulp of 720 —
 * in rigc's core and in `getBounds` alike. A float32 keeps that residue (it is
 * a float in its own right), so the written header followed the platform's
 * libm to the last bit: with every libm-backed `Math` function nudged one ulp,
 * the header of those two rows moved, and with it their documents'
 * `spine.sha256` (`TB02`, which the gallery bases on two machines stand on).
 * On the grid the residue is the 0 it is, and the box is otherwise the box to
 * within half a millionth of a unit — three orders below the 0.0071 by which
 * the editor's own header differs from `getBounds` on the twelve example
 * exports. Exported for the two readers that hold a header to `getBounds`:
 * `tools/core_gate.ts` and the corpus suite (`withRuntimeBox`).
 */
export function headerBoxNumber(n: number): number {
  return onModelGrid(n);
}
