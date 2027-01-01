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

import { CompileError } from './errors.ts';
import { RIG_INFLUENCE_SHAPES } from './rig/mesh-generator-types.ts';
import { deformFields } from './deformgen/fields.ts';
import { affine, bend, turn, wave } from './deformgen/models.ts';
import { transformReport } from './deformgen/report.ts';
import { envelopeFields, envelopeReport, readMask, readRamp } from './deformgen/weights.ts';

/** Which coordinate a bend or a wave reads, and which one it displaces. */
export type DeformAxis = 'x' | 'y';

/**
 * A **2.5D turn**: the part is treated as painted on a cylinder standing on
 * `about`, and the key is that rotation projected back onto the screen.
 *
 * `yaw` stands the cylinder vertically and moves vertices horizontally; `pitch`
 * is the same expression with the axes swapped.
 *
 * ## Why there is no separate `parallax` kind
 *
 * A pure depth slide — `d = z · offset`, no angle — was written and then taken
 * out again (2026-09-05), for two reasons and the second is the one that
 * settles it.
 *
 * ⭐ **It is this form with a term dropped.** Subtract them and the whole
 * remainder is `u · (cos t − 1)`, independent of the depth, so the slide is
 * `yaw` at a small angle and nothing else: at 16° the gap is 2.32px, at 1°
 * 0.0091px, quartering with each halving. A second kind for the same model
 * evaluated less accurately is a second answer to one question.
 *
 * 🚨 **And what it was for is not rigc's to state.** A depth slide is a CAMERA
 * move — the viewer shifts and the near parts lag — driven by a pointer, not by
 * a clock. This spec is a timeline. Baking a pointer-driven parameter into time
 * keys is a category error, and it bakes what a runtime should be evaluating.
 *
 * ⇒ What rigc states about a raised surface is the ANGLE it may turn through
 * (here) and, for a soft one, how it answers an impact (a physics constraint on
 * a bone the mesh is bound to). The camera belongs to whatever draws the
 * result. docs/FACE.md §1 is the whole
 * derivation, and §4.2 is the angle past which any given column pair folds —
 * this evaluates the projection and says nothing about whether the angle is
 * sane. `A39_DEFORM_KEEPS_TRIANGLE_WINDING` is what catches a fold.
 */
export interface DeformTurn {
  kind: 'yaw' | 'pitch';
  /**
   * The cylinder's radius, in the attachment's own units.
   *
   * ⚠️ **Not the plate's half-width.** For `gallery/portrait`'s head plate the
   * two coincide (340/2 = 170); for its fringe they do not — 372 wide and
   * `radius` 196, because 196 is where the fringe *sits*, 26 in front of the
   * skull. Read it off the depth table, never off the PNG (FACE §4).
   */
  radius?: number;
  /**
   * Read `z` per vertex from the attachment's depth map instead of deriving it
   * from a cylinder — the same closed form with a measured surface under it.
   *
   * ⭐ It replaces `radius`, and stating both is refused: they are two answers
   * to "how far forward is this vertex", and a spec that carries both leaves a
   * reader unable to tell which one the output came from. The map itself is
   * named on the attachment's `generator` ([`src/rig.ts`](rig.ts)), because it
   * is a property of the art rather than of this key — every key that turns
   * this part reads the same surface.
   */
  depth?: boolean;
  /** The turn, in degrees. Positive yaws toward −x, which is FACE §1's sign. */
  degrees: number;
  /** Where the axis crosses the driving coordinate. Default 0. */
  about?: number;
  /**
   * Whether the displacement includes the foreshortening of the vertex's setup
   * position `(u − about)·(cos t − 1)`. Default `true`.
   *
   * When `false`, each vertex moves by `−z·sin t` alone — for a rig whose plate
   * proportions are held at their front-view width across the turn and whose
   * triangles therefore fold at `sin t = A₀ / A_axis` (`asin`) rather than
   * `tan t = A₀ / A_axis` (`atan`) (issue #1584).
   */
  narrowing?: boolean;
  /** Scales each vertex's offset by a weight in [0, 1] — see `DeformEnvelope`. */
  envelope?: DeformEnvelope;
}

/**
 * A **scale about a point** — `gallery/squash`'s two shapes, which its README
 * already writes out as `sx`/`sy` about a point.
 *
 * The point is fixed by construction, which is the property that makes the
 * example's claim checkable: the ball's contact vertex sits at the contact
 * point, so its offset is `(0, 0)` and the ball flattens against the ground
 * rather than sinking through it — with no key anywhere that has to be tuned to
 * make that true.
 *
 * ⭐ `det = sx · sy` is refused at or below 0, and above 0 it is a **proof**
 * rather than a report: an affine map with a positive determinant preserves
 * every triangle's winding, so a key of this kind cannot be the fold A39 hunts.
 * A shear belongs to `bend` with `power: 1`.
 */
export interface DeformAffine {
  kind: 'affine';
  /** `[sx, sy]`. 1 is unchanged; both are required, because a guessed one is a value the spec did not state. */
  scale: [number, number];
  /** The fixed point, in the attachment's own units. Default `[0, 0]`. */
  about?: [number, number];
  /** Scales each vertex's offset by a weight in [0, 1] — see `DeformEnvelope`. */
  envelope?: DeformEnvelope;
}

/**
 * A sinusoid of one coordinate, displacing along another.
 *
 * ⚠️ **A wavelength is only as real as the geometry that samples it.** The mesh
 * carries the wave at the coordinates it happens to have, so a period short
 * against the spacing of those coordinates does not make a smaller ripple — it
 * makes a different model. Against a spacing of `s`: `wavelength ≥ 4s` to read
 * as a wave at all and `≥ 8s` to read as a curve; at `2s` every sample lands on
 * the same pair of phases, which is a zigzag, and at that pair's zero crossings
 * it is nothing at all. The last of those is refused (issue #350) because it
 * emits an all-zero run while claiming an amplitude; the zigzag is not, because
 * it is a bad wave rather than an absent one and that is authoring judgement.
 */
export interface DeformWave {
  kind: 'wave';
  /** Peak displacement, in the attachment's own units. */
  amplitude: number;
  /** One period, in the same units as the coordinate `along` reads. Sampled by the geometry — see the note above. */
  wavelength: number;
  /** Phase at `along = 0`, in degrees. Default 0. */
  phase?: number;
  /** The coordinate the sinusoid reads. */
  along: DeformAxis;
  /** The coordinate it displaces. */
  axis: DeformAxis;
  /** Scales each vertex's offset by a weight in [0, 1] — see `DeformEnvelope`. */
  envelope?: DeformEnvelope;
}

/**
 * A **polynomial bend**: displacement rising as a power of how far along the
 * part a vertex is.
 *
 * `power: 1` is an affine shear, and every higher power is a curve no bone
 * transform can produce — which is the whole reason a `deform` timeline is
 * worth its numbers on a mesh whose vertices are pinned to one bone.
 * `power: 2` is a cantilever: zero displacement **and zero slope** at `from`,
 * so a part held at one end bends rather than tilting.
 */
export interface DeformBend {
  kind: 'bend';
  /** Displacement at `to`, in the attachment's own units. */
  amount: number;
  /** Where the bend is anchored — displacement is 0 here. */
  from: number;
  /** Where it reaches `amount`. */
  to: number;
  /** The exponent. A whole number ≥ 1; default 2. */
  power?: number;
  /** The coordinate that measures how far along a vertex is. */
  along: DeformAxis;
  /** The coordinate it displaces. */
  axis: DeformAxis;
  /** Scales each vertex's offset by a weight in [0, 1] — see `DeformEnvelope`. */
  envelope?: DeformEnvelope;
}

export type DeformTransform = DeformTurn | DeformAffine | DeformWave | DeformBend;

/**
 * The two curves an envelope rises along: the names `influence.shape` gives its
 * pull (issue #1415), and the same two curves read from the other end — a pull
 * falls from 1 to 0, a weight rises from 0 to 1, and each is `1 − the other`
 * at the same `u`. One vocabulary, so `"smooth"` means one curve in this tree.
 */
export const DEFORM_ENVELOPE_SHAPES = RIG_INFLUENCE_SHAPES;

/**
 * **Which vertices a transform moves, and how much** (issue #1413) — a weight
 * in [0, 1] per vertex that each vertex's offset is multiplied by before it is
 * written, so "only the hem ripples" is a model rather than a table.
 *
 * Two forms, and a key states exactly one:
 *
 * - **a ramp** — `axis`, `from`, `to`, `shape`. A vertex's position is read
 *   along `axis` (`p = axis · position`), `u = (p − from) / (to − from)` is
 *   clamped to [0, 1], and the weight is `u` (`"linear"`) or `u²(3 − 2u)`
 *   (`"smooth"`). So the weight is 0 at `from` and everywhere before it, 1 at
 *   `to` and everywhere past it.
 * - **a mask** — `mask`, the file name of this attachment's own `soft` mask
 *   (AUTHORING §3.4.6). The weight is the level that mask was sampled to at the
 *   vertex when the mesh was built, black 0 and white 1 — the same number the
 *   soft region's binding carries.
 *
 * ⭐ **The ramp is read in the space the transform is evaluated in**, and that
 * is the only space it could be read in: the weight multiplies the offset the
 * model produced at a vertex, so the position that picks the weight has to be
 * the position the model read. That is the attachment's own space while every
 * vertex is one pair of one bone, and setup WORLD past that (§4.11.1) — so
 * `from` and `to` change units exactly when `radius`, `about` and a bend's
 * `from` do, and the report's `derived` line says which.
 *
 * 🔒 **It is baked, not played.** The weighted offsets are the deform table the
 * file carries, so the runtime is asked to do nothing it did not already do and
 * every poser sees the same numbers. Every number here is a field the spec
 * states; none has a default.
 */
export interface DeformEnvelope {
  /**
   * The unit direction a vertex's position is read along — `[0, 1]` reads `y`,
   * `[1, 0]` reads `x`, and a diagonal reads across both. Its length is 1 on
   * the model's own 1e-6 grid, or the key is refused: a longer one would scale
   * the positions `from` and `to` are compared with.
   */
  axis?: [number, number];
  /** The position along `axis` where the weight is 0 — and before which it stays 0. */
  from?: number;
  /** The position along `axis` where the weight is 1 — and past which it stays 1. Differs from `from`. */
  to?: number;
  /** How the weight rises between them: `"linear"` is `u`, `"smooth"` is `u²(3 − 2u)`, flat at both ends. */
  shape?: (typeof DEFORM_ENVELOPE_SHAPES)[number];
  /** The file name of this attachment's own `soft` mask; the weight is its sampled level. Never beside the ramp's fields. */
  mask?: string;
}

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

/** The kinds this module evaluates, in the order the docs list them. */
export const DEFORM_TRANSFORM_KINDS = ['yaw', 'pitch', 'affine', 'wave', 'bend'] as const;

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

/**
 * Evaluate one transform over an attachment's setup geometry.
 *
 * `setup` is `x, y` per vertex, and what comes back is **one displacement per
 * vertex in the same space** — this function neither knows nor needs to know
 * which space that is. The caller owns it, and since issue #389 there are two:
 * the deform array's own space, where every vertex is one pair of one bone's
 * bind space and the result IS the array; and setup **world**, where a vertex
 * has several influences and the caller pushes each displacement into every one
 * of them through that bone's inverse. Either way the array handed in means one
 * thing all the way down it, which is the precondition the closed forms need.
 *
 * Returns a run as long as `setup`, so it always starts at deform index 0 and
 * covers the whole attachment. That is deliberate and it is not a convenience:
 * a transform is a model of the geometry rather than an edit of part of it, and
 * a partially applied model leaves a **step discontinuity at the end of the
 * run** — which is exactly one half of the defect issue #313 records, where a
 * 20-vertex run of a hand-authored ripple began 6.3px away from the unkeyed
 * vertex before it.
 */
export function evaluateDeformTransform(
  transform: DeformTransform,
  setup: readonly number[],
  round: Rounder,
  where: string,
  /**
   * Per-vertex `z` for this attachment, when it or its generator named a depth map.
   * Null when it named none — which is what makes `"depth": true` refusable by
   * name rather than silently falling back to a cylinder.
   */
  depth: readonly number[] | null = null,
  /**
   * The attachment's `soft` mask as its builder sampled it, or null when its
   * generator named none — what makes a `mask` envelope that names nothing
   * refusable by name (issue #1413).
   */
  soft: DeformSoftMask | null = null,
): DeformTransformReport {
  if (transform === null || typeof transform !== 'object' || Array.isArray(transform)) {
    throw new CompileError(`${where}: "transform" is ${JSON.stringify(transform)}; it is an object with a "kind"`, 'CE_DEFORM_TRANSFORM_OBJECT');
  }
  const kind = transform.kind;
  if (typeof kind !== 'string' || !(DEFORM_TRANSFORM_KINDS as readonly string[]).includes(kind)) {
    throw new CompileError(
      `${where}: "transform" has kind ${JSON.stringify(kind)}; this spec evaluates ${DEFORM_TRANSFORM_KINDS.join(', ')}. ` +
        'A model that is none of those is still authorable as a "vertices" run.', 'CE_DEFORM_TRANSFORM_KIND',
    );
  }
  const fields = deformFields(where, CompileError);
  // An envelope scales each vertex by its own weight, so a proof that holds of
  // the model — an affine's positive determinant, a power-1 bend's shear —
  // says nothing about the enveloped key, and the derived line must not claim it.
  const envelope = transform.envelope;

  // The motion schema assigns kind and both coordinate selectors to this entry.
  return transformReport(fields, kind, setup, round, (samples) => {
    switch (kind) {
      case 'yaw':
      case 'pitch':
        return turn(fields, samples, kind, transform, depth);
      case 'affine':
        return affine(fields, samples, transform.scale, transform.about);
      case 'wave':
        return wave(fields, samples, transform.amplitude, transform.wavelength, transform.phase, transform.along, transform.axis);
      case 'bend':
        return bend(fields, samples, transform.amount, transform.from, transform.to, transform.power, transform.along, transform.axis);
    }
  }, envelope === undefined ? undefined : () => evaluateDeformEnvelope(envelope, setup, soft, round, where));
}

/**
 * Each vertex's envelope weight (issue #1413), refused by field name wherever
 * the envelope cannot mean what it says.
 *
 * `setup` is the array the model was evaluated over, so a ramp reads the same
 * positions in the same space the model did; `soft` is the attachment's
 * sampled mask, or null. Returns the weights on the model's grid with the
 * audit `explain` prints and the reach the two envelope refusals in
 * `evaluateDeformTransform` quote.
 */
export function evaluateDeformEnvelope(
  envelope: unknown,
  setup: readonly number[],
  soft: DeformSoftMask | null,
  round: Rounder,
  where: string,
): DeformEnvelopeReport & { reach: string } {
  const fields = deformFields(where, CompileError);
  const { e, count } = envelopeFields(fields, envelope, setup);
  if (e.mask !== undefined) {
    return envelopeReport(fields, readMask(fields, e.mask, count, soft, round), true);
  }
  const { pair, num } = fields;
  const axis = pair(e.axis, 'envelope.axis');
  const from = num(e.from, 'envelope.from');
  const to = num(e.to, 'envelope.to');
  const shape = DEFORM_ENVELOPE_SHAPES.find((name) => name === e.shape);
  if (shape === undefined) {
    throw new CompileError(
      `${where}: transform field "envelope.shape" is ${JSON.stringify(e.shape)}; it is one of ` +
        `${DEFORM_ENVELOPE_SHAPES.map((name) => JSON.stringify(name)).join(', ')} — how the weight rises from 0 at ` +
        '"from" to 1 at "to": "linear" is u, "smooth" is u²(3 − 2u)', 'CE_DEFORM_ENVELOPE_SHAPE',
    );
  }
  return envelopeReport(fields, readRamp(fields, setup, axis, from, to, shape, round), false);
}

/**
 * Refuse a weight outside [0, 1], naming the field that produced it, the vertex
 * and the value (issue #1413, Bar 2).
 *
 * ⚠️ Nothing a spec states can reach this, and that is stated rather than left
 * to be inferred: a ramp clamps `u` to [0, 1] and both shapes map [0, 1] onto
 * itself, and a mask's level is a sample of a greyscale sheet. It stands
 * because the multiplication is the whole of the envelope's effect and a
 * weight of 1.2 would push a vertex past the model — the shape of defect a
 * later shape or a later mask reader would bring in silently. Exported so the
 * selftest can hand it the weight no envelope produces and see it refuse.
 */
export function checkEnvelopeWeights(weights: readonly number[], field: string, where: string): void {
  deformFields(where, CompileError).checkEnvelopeWeights(weights, field);
}
