/**
 * A `deform` key's offsets, evaluated from a transform the spec states.
 *
 * ## Why this module exists
 *
 * A `deform` timeline was the one place in a rig spec where an author was still
 * transcribing arithmetic. `gallery/portrait`'s held 12° head yaw is **160
 * vertex offsets across 8 keys**, and not one of them is a judgement: every one
 * is `x·(cos t − 1) − z·sin t` evaluated at a different column
 * (docs/FACE.md §1). A second angle is a second full table, which is why that
 * example's own angle sweep needed a throwaway script that was never in the
 * repository — *the measurement existed and the reproduction did not*
 * (issue #294).
 *
 * rigc already had this shape of answer for **geometry**:
 * `generator: { kind: "contour" | "ring" | "ribbon" }` exists because "a table
 * of numbers is the wrong way to say a deformation model" (AUTHORING §3.4).
 * This is the same move on the animation half. **The spec states the model and
 * the compiler states the numbers**, so `explain` can print what a key does, an
 * author can sweep a parameter, and a reviewer can check a claim instead of a
 * transcription.
 *
 * ## What this is NOT, and the three rules that keep it that way
 *
 * 1. **It never authors.** Every parameter arrives from the spec — the angle,
 *    the radius, the amplitude, the point a scale is about. Nothing here has a
 *    default measured off the art, and a missing number is a `CompileError`
 *    naming the field, exactly as everywhere else in the compiler.
 * 2. **It generates no in-betweens.** MOTION §7 refuses a `rigc tween`, and
 *    this is not one: a transform is evaluated **at one key**, from parameters
 *    that key states, and the blend between two keys is still the deform
 *    timeline's own single 0..1 channel. Sweeping an angle is editing one number
 *    per key, never asking the compiler to interpolate a model.
 * 3. **A parameter that cannot mean what it says is refused by name**, on the
 *    principle that a parameter changing nothing is a reader's false lead about
 *    which model produced the numbers: `wavelength: 0`, a determinant at or
 *    below 0, a radius that falls inside the part. Since issue #350 that extends
 *    one step later, to a model whose parameters are each legal and whose
 *    *evaluation* is an all-zero run — the refusal in
 *    `transformReport`, whose whole difficulty is telling that apart
 *    from a key that means the identity and says so.
 *
 * ## Determinism
 *
 * Every closed form here is a fixed sequence of float64 operations over
 * numbers read from the spec, in vertex order, with no iteration over an
 * unordered set. The caller quantises with the compiler's `onModelGrid` — a
 * model's own 1e-6 resolution, ending in the float32 name every emitted number
 * takes — so the same spec emits the same bytes, which `A18_DETERMINISTIC_EMIT`
 * proves on a second independent compile. The grid is absolute on purpose: a
 * closed form's identities (a zero crossing, a whole revolution) are exact
 * zeros float64 misses by ~1e-16, and a float32 grid alone has no zero to land
 * on. The runtime then loads the numbers into a `Float32Array`, which is the
 * reason the offsets are reported in the units they are emitted in rather than
 * at full float64 width.
 */

export { DEFORM_ENVELOPE_SHAPES, DEFORM_TRANSFORM_KINDS } from './types/deform-spec.ts';
export type { DeformAffine, DeformAxis, DeformBend, DeformEnvelope, DeformTransform, DeformTurn, DeformWave } from './types/deform-spec.ts';
export type { DeformEnvelopeReport, DeformSoftMask, DeformTransformReport, Rounder } from './types/deform-report.ts';
export { checkEnvelopeWeights, evaluateDeformEnvelope, evaluateDeformTransform } from './deformgen/evaluate.ts';
