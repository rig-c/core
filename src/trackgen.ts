/**
 * A group track's **per-member** values, evaluated from a model the spec states.
 *
 * ## Why this module exists
 *
 * `groups` keys several bones **identically**, which is the right tool for a
 * wheel pair and the wrong one for a face: on a face the whole content of the
 * motion is that each part gets a *different* number. `gallery/portrait`'s held
 * 12° yaw was **20 tracks**, sixteen of them the same two properties on six
 * sibling bones with identical times, identical easings and six different
 * values — so `groups` bought exactly one of the sixteen, the pair that happened
 * to share `cos t` (issue #295).
 *
 * And not one of those numbers was a judgement either. Each feature's own
 * `translatex` is `x·(cos t − 1) − (z − R)·sin t` and its `scalex` is
 * `cos(α − t)/cos α` — docs/FACE.md §3 and §5 derive both, and the *only* free
 * parameter per member is its **depth**. So this is `src/deformgen.ts`'s move on
 * the bone half of the same turn: **the spec states the model and the compiler
 * states the numbers.**
 *
 * ⭐ **The depth table is the point, not the line count.** FACE §2's sharp edge
 * is that `x` is in the file and `z` is not — `grep -c '"z"'` over the worked
 * example's two specs returned `0` and `0`, and every depth that produced every
 * number lived only in a README beside them. A `derive` key states each
 * member's depth, so the table a reader needs in order to check a sign is in the
 * file that uses it.
 *
 * ## What this is NOT, and the rules that keep it that way
 *
 * 1. **It never authors.** Every parameter arrives from the spec — the angle,
 *    each member's depth, what the parent already carries. The one number read
 *    off the rig is the member bone's own **setup position**, which is the same
 *    licence `evaluateDeformTransform` has to read an attachment's setup
 *    vertices: it is a coordinate the spec already states, resolved by name.
 * 2. **It generates no in-betweens.** MOTION §7 refuses a `rigc tween`. A model
 *    is evaluated **at one key**, from parameters that key states, and what
 *    happens between two keys is still the timeline's own curve. Sweeping an
 *    angle is editing one number per key.
 * 3. **It does not do timing.** `stagger` already shifts a member's keys in
 *    member order (AUTHORING §4.3), so nothing here takes a phase, an index or
 *    a delay. Two mechanisms for one lag would mean two places to look for it.
 * 4. **It is one closed form per kind, named and refusable.** There is no
 *    expression language here and no `v` that is a formula string: a kind the
 *    compiler does not know is refused *by name*, which is the whole reason a
 *    reviewer can check a claim.
 *
 * ## Determinism
 *
 * Each closed form is a fixed sequence of float64 operations over numbers read
 * from the spec, evaluated in **member order** — the group's own array order,
 * never an iteration over an unordered set. The caller quantises with the
 * compiler's `onModelGrid` — the model's 1e-6 resolution, then the float32 name
 * every emitted number takes — so the same spec emits the same bytes and
 * `A18_DETERMINISTIC_EMIT` proves it on a second independent compile.
 */

import type { Rounder, TrackDeriveKind, TrackDeriveMember, TrackDeriveReport } from './trackgen/contract.ts';
import { evaluateTurn } from './trackgen/evaluate.ts';

export {
  TRACK_DERIVE_KINDS,
  TRACK_DERIVE_PROJECTIONS,
  type Rounder,
  type TrackDeriveKind,
  type TrackDeriveMember,
  type TrackDeriveMemberValue,
  type TrackDeriveReport,
} from './trackgen/contract.ts';

/**
 * A **2.5D turn**, read per member instead of per vertex.
 *
 * The members are treated as rigid parts sitting on a surface that turns about
 * one axis, and the key is that rotation projected back onto the screen. `yaw`
 * stands the axis vertically and reads each member's setup `x`; `pitch` lays it
 * horizontally and reads `y`. docs/FACE.md §3 is the displacement's derivation
 * and §5 the foreshortening's.
 *
 * ⚠️ **`depth` is a decision, not a measurement.** FACE §2: a depth is not
 * readable off the art — it is a statement about a shape the drawing only
 * implies. Derive its *sign* from the draw order and argue only about the size.
 */
export interface TrackDeriveTurn {
  kind: TrackDeriveKind;
  /** The turn, in degrees. Positive yaws toward −x, which is FACE §1's sign. */
  degrees: number;
  /**
   * Each member's depth: `{ member: z }` on a group track, one number on a bone
   * track. `z` runs **toward the viewer** (FACE §1), so a **larger** depth is
   * **nearer** — a nose in front of the skull surface takes a bigger number than
   * the socket beside it — and a **negative** depth is behind the axis, which is
   * what makes the back of a head swing the other way (FACE §2).
   *
   * ⚠️ That sign is the one thing here no assertion can check, and this comment
   * had it backwards until issue #350's neighbour
   * ([#351](https://github.com/rig-c/core/issues/351)). The closed form is
   * the arbiter: `d = (x−about)·(cos t − 1) − (depth − carried)·sin t` gives a
   * part with `depth > carried` a **negative** residual, and FACE §3 makes
   * exactly that the nose diagnostic — *if the nose's residual is not negative,
   * the depths are wrong*. That only holds if a larger depth means nearer.
   */
  depth: number | Record<string, number>;
  /**
   * The depth whose shift a **parent bone already applies**. Default 0.
   *
   * ⭐ This is FACE §3's shared-shift split, stated. Put a bone at the plate's
   * own origin, key `−carried·sin t` there, and each member then keys only what
   * is left: `x·(cos t − 1) + (carried − z)·sin t`. A residual is 1–6 units
   * where a total is 30–40, and **that is an auditing decision before it is a
   * rigging one** — nobody can eyeball a wrong sign in the second and everybody
   * can in the first.
   *
   * 0 means the parent carries nothing, which is the honest reading for a part
   * hanging off the head itself rather than off the shared-shift bone. It is
   * deliberately not named for the surface it usually is: `surface: 0` would
   * claim a skull surface at depth 0, and what the number means is *what has
   * already been applied*.
   */
  carried?: number;
  /** Where the axis crosses the driving coordinate, in the members' shared parent's space. Default 0. */
  about?: number;
  /**
   * Whether the displacement includes the foreshortening of the member's setup
   * position `(at − about)·(cos t − 1)`. Default `true`.
   *
   * When `false`, the displacement is `−(depth − carried)·sin t` — the depth
   * shift alone, for a rig whose plate proportions are held at their front-view
   * width across the turn (issue #1584). Valid on the displacement projection
   * (`translatex` / `translatey`) only; refused on the foreshortening projection
   * (`scalex` / `scaley`).
   */
  narrowing?: boolean;
}

export type TrackDerive = TrackDeriveTurn;

/**
 * Evaluate one `derive` over a track's members.
 *
 * `members` arrive in the group's own declared order, each with the setup
 * coordinate the kind reads. The caller owns resolving those against the rig and
 * refusing the cases where they do not mean one thing — by the time execution
 * reaches here every `at` is measured from the same origin.
 *
 * Returns one value per member, in the same order, plus the report.
 */
export function evaluateTrackDerive(
  derive: TrackDerive,
  property: string,
  members: readonly TrackDeriveMember[],
  round: Rounder,
  where: string,
): TrackDeriveReport {
  return evaluateTurn(derive, property, members, round, where);
}
