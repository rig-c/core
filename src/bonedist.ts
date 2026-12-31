/**
 * bonedist — the ladder's **stage 3**: per-frame, per-bone world-transform
 * distance between two skeletons.
 *
 * ⭐ Why it exists, and what the two instruments beside it cannot see.
 * `docs/LADDER.md`'s *How a rung is scored* names three stages. Stage 2,
 * [`diff.ts`](diff.ts), compares what the two files *say* — and two structurally
 * identical rigs can pose completely differently, because a rotation of 30° and
 * a rotation of 300° are one key each. Stage 3 is the measure for that, and
 * until this file it did not exist: *"None of it exists. Do not report a
 * per-frame figure until it does"*
 * ([issue #8](https://github.com/rig-c/core/issues/8)).
 *
 * `rigc check` is the other neighbour and it is **not** this. It measures a
 * candidate against **pictures** — the rendered reference frames — which is
 * what lets it run inside an authoring loop. Four things follow from that and
 * every one of them is a hole this file fills:
 *
 * 1. **Bones, not slots.** `check`'s unit is a drawn slot, so a bone that
 *    drives nothing visible — a control bone, a parent in a chain — has no
 *    footprint and is invisible to it.
 * 2. **A transform, not a footprint.** `check` reports a centroid and a bbox;
 *    rotation is only inferred through the bbox, and scale and shear are not
 *    separated from either.
 * 3. **A supplied correspondence.** `check`'s matcher pairs a slot to whatever
 *    reference blob is nearest and says so when that is a guess. Stage 3 wants
 *    the pairing given, because a candidate is free to use its own names and no
 *    derivation of the mapping could be anything but a guess.
 * 4. **Two skeletons, not a render.** Everything below the render scale is
 *    invisible to `check` (0.117 px per unit on rung 3), and the reference
 *    frames carry a resampling residual of their own.
 *
 * 🔒 **So this reads the reference skeleton, and is therefore a `bench`-side
 * instrument, subject to the honesty rule.** `check` deliberately is not. A run
 * that reaches for this file is at the finish line, not in the loop.
 *
 * ## Every convention, in one place
 *
 * A distance is meaningless without them, so `boneDistLines` prints this list
 * beside every figure and `BoneDistReport.conventions` carries it into the JSON.
 *
 * - **Position** — each bone's world origin taken **relative to its own
 *   skeleton's root** and divided by **its own skeleton's size**, then the
 *   Euclidean distance between the two. Unit: *skeleton sizes*. Size is the
 *   greatest root-to-bone distance in that skeleton's **setup pose**. Two-sided
 *   normalisation on purpose: a candidate is authored in its own coordinate
 *   system and under the honesty rule could not be authored in any other, so a
 *   different origin or a different unit is not an error and this absorbs both,
 *   exactly as `check`'s fitted similarity does for pixels. ⚠️ What it does
 *   **not** absorb is a globally *rotated* rig — that arrives as a constant
 *   rotation on every bone, which is the diagnosis rather than a defect of the
 *   measure.
 * - **Rotation** — the absolute difference of `getWorldRotationX()`, wrapped to
 *   ±180. Unit: degrees. Unaffected by either normalisation.
 * - **Scale** — `max(|ΔscaleX|, |ΔscaleY|)` over `getWorldScaleX/Y()`.
 *   Dimensionless, and already a ratio, so nothing is normalised.
 * - **Linear** — `max` of `|Δa|, |Δb|, |Δc|, |Δd|` over the world matrix's
 *   linear part. Dimensionless and **complete**: rotation, scale *and shear* all
 *   live in those four numbers, so nothing hides in it. It is reported *beside*
 *   rotation and scale rather than instead of them, because the pair a reader
 *   can act on is the decomposition and the number that cannot be gamed is the
 *   matrix.
 * - **Frames** — both sides sampled from t=0 at one rate over **their own**
 *   durations, compared index by index over the shorter of the two. Each
 *   animation states both frame counts and both durations, so a candidate that
 *   runs long is visible as that rather than as a pose error.
 * - **Aggregate** — per bone: the mean and the worst over the compared frames.
 *   Per animation: the mean of the bone means, and the single worst (bone,
 *   frame). 🚫 Nothing is combined **across** the four quantities and there is
 *   no score, for the reason [`diff.ts`](diff.ts) opens with: a rig with the
 *   right positions and the wrong rotations and a rig with the right rotations
 *   and the wrong positions call for opposite fixes.
 *
 * 🚫 **It gates nothing.** `docs/GATE.md` states the clauses and none of them
 * reads a figure from here. This is a reported instrument, and adding it changed
 * no threshold and no recorded figure.
 */
export { BONEDIST_SPEC, IDENTITY_CORRESPONDENCE } from './correspondence.ts';
export type { Correspondence } from './bonedist/correspondence.ts';
export { BONE_TABLE_ROWS, boneDistConventions, boneDistLines } from './bonedist/format.ts';
export { boneDistance, readCorrespondence } from './bonedist/measure.ts';
export {
  BONE_QUANTITIES,
  BoneDistError,
  type BoneDelta,
  type BoneDistAnimation,
  type BoneDistBone,
  type BoneDistOptions,
  type BoneDistReport,
  type BoneDistSide,
  type BoneQuantity,
  type Extremes,
  type SkeletonSize,
  type WorstReading,
} from './bonedist/report.ts';
