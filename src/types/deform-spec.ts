import { RIG_INFLUENCE_SHAPES } from '../rig/mesh-generator-types.ts';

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
   * named on the attachment's `generator` ([`src/rig.ts`](../rig.ts)), because it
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

/** The kinds this module evaluates, in the order the docs list them. */
export const DEFORM_TRANSFORM_KINDS = ['yaw', 'pitch', 'affine', 'wave', 'bend'] as const;
