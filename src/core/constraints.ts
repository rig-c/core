/**
 * Construct 5 of the core, first cut (issue #938, step 2e-i of issue #380):
 * the update order, and the two constraint kinds that move bones only by
 * what the bones and their target say — `ik` and `transform` — at the setup
 * pose and at a sample time, with their timelines. The second cut (issue
 * #938, step 2e-ii) adds `path`, whose record, walk and solver are
 * `./constraints_path.ts`'s; the third cut (2e-iii) adds `physics` under
 * `Physics.none` (`./constraints_physics.ts`: it applies nothing) and
 * `slider` (`./constraints_slider.ts`); the fourth (issue #956, 2e-iv)
 * steps physics when `applyConstraints` is given a step context — the
 * constraint then moves its bone in world space and the bones below it are
 * posed again, as after a world-space transform. Each is one more step of the update
 * loop below, so every constraint kind is posed; what the core still cannot
 * pose exactly leaves the bones out by name (`constraintsAbsentWhy`).
 *
 * Every rule below was measured by posing hand-written skeletons through
 * `tools/pose_oracle.ts dump` (spine-core 4.3.13, `--skin all`,
 * `--physics none`) and comparing the core's rows at tolerance 0, most of them
 * with "amplifier" bones — a child a million units out along each axis of the
 * bone under test — so that a difference of 1e-12 in a matrix reads as one
 * grid step (the `CC` controls hold the populations at ten thousand units:
 * at a million a skewed chain's amplifier reached 1.7e9, where a double no
 * longer resolves the grid). Nothing here was written from the runtime's
 * source. The public
 * documentation fixes the order the constraints run in (the editor's list,
 * top first) and the shape of each solver; every numeric choice beyond that —
 * which frame, which wrap, which constant — is the measurement stated next to
 * it. The core suite's `CC` controls hold the hand-written probes, and
 * `tools/core_gate.ts` holds the corpus.
 *
 * ## The update order
 *
 * **Constraints run in the document's order** — the model lists them as the
 * rig declares them and the Spine file carries that order, which is the
 * runtime's constraint list (the oracle's `constraints` roster). After each
 * one, every bone below a bone it changed is posed again from its local
 * values under its parent's new world transform, so a later constraint reads
 * the bones as the earlier ones left them. Measured: 500 random nine-bone
 * rigs, each with two to six ik and transform constraints in random order,
 * random targets and sources, reflecting, sheared, non-normal and softened —
 * every one IDENTICAL at tolerance 0 (`CC05`). Swapping two constraints that
 * touch one chain moves the pose (`CC10`).
 *
 * - A constraint whose mix for a property is 0 does not touch that property,
 *   and one that touches nothing leaves the bone and everything under it
 *   exactly as they were — not re-posed from its local values. A transform
 *   constraint driving `y` alone whose `mixY` is absent (the pose's initial
 *   0) re-posed its bone's children from lossy local values in the first
 *   reading and was 4e-6 off; skipping it made the probe exact.
 * - **A bone a transform constraint moved in world space keeps that world
 *   transform**, and its local values are re-derived from it at once
 *   (`localFromWorld`, below), so that when a later constraint moves one of
 *   its ancestors it follows from those. Measured: a transform setting a
 *   child's world rotation, then an ik turning its parent by 90°, turned the
 *   child with the parent (the child's world rotation 180°); in the other
 *   order, 90°.
 * - **A slider poses again every bone its animation keys**, a timeline
 *   before its first key included (issue #989, `./constraints_slider.ts`,
 *   *Where it stands*): on a bone a transform moved in world space that
 *   rebuilds the world from the read-back local values, which the runtime
 *   does and keeping the world did not (`CZ01`).
 * - A constraint with `skin: true` is applied exactly when an APPLIED skin's
 *   list for its kind names it (`listedBySkin`, set per skin view by
 *   `underSkin` in `./index.ts`): under `--skin all` any skin's, under
 *   `--skin <name>` that skin's alone — the default skin's list does not
 *   count there. Measured for all five kinds (issue #932, which carries card
 *   #961's fix): a skin-required ik, transform, path, physics and slider
 *   constraint on a probe where applying it moves a bone, dumped under
 *   `--skin all`, `default` and `s1` against the same constraint at mix 0 —
 *   named by no list: inert under all three; named by `s1`'s list: applied
 *   under `all` and `s1`, inert under `default`; named by the default skin's
 *   list: applied under `all` and `default`, inert under `s1` — the same
 *   nine readings for every kind, 45 in all (the core suite's `CN02`). A name filed under another kind's list
 *   is refused by the runtime's loader (`Couldn't find IK constraint k for
 *   skin s1.`), and by `readModel`. The rule this replaced — `skin: true`
 *   never applied (2e-i) — was measured only on unlisted constraints; issue
 *   #956 corrected it for physics first. An ik whose target is inactive is
 *   not applied (measured on an ik with its target skin-required and named by
 *   no skin: the bone did not turn), nor a transform whose source is; an ik
 *   and a transform are applied to every bone they name, inactive ones
 *   included (*Unposed bones and collapsed frames*, below); a path constraint is applied exactly when its
 *   slot's bone is active (`./constraints_path.ts`, *Which constraints run*).
 * - A path constraint moves its bones in world space, as a world-space
 *   transform does, and reads the bones as the earlier constraints left
 *   them — except its slot bone's world, which the offset's sign reads as
 *   the runtime last set it: its update order is built before it poses, and
 *   a weighted path does not ask for its slot bone (`slotBonePlan`,
 *   *Which slot bone* there). This is the one place the order the runtime
 *   builds is observable: ik and transform ask for every bone they read.
 *
 * ## Unposed bones and collapsed frames (issue #979)
 *
 * A bone the posed skin leaves unposed — inactive, or below an inactive bone
 * — holds the zero matrix, so a constraint over it works in a collapsed
 * frame. The grid compare never reads such a bone (the oracle's
 * ill-conditioned rule, and a document spells `-0` as `0`), so every rule here
 * was measured through `tools/pose_oracle.ts unposed`, which compares those
 * rows by `Object.is`, and on posed "reader" bones that carry a bone's local
 * values through a local transform constraint. The rules, planted back one at
 * a time by the core suite's `CC13` and `CC14` (`SolverRules`):
 *
 * - **An ik frame of determinant at most 0.00001 is collapsed** — exactly
 *   0.00001 collapses, the next double above does not, on a posed parent
 *   (`CC14`). A one-bone ik then reads the target at the frame's origin (the
 *   offset `(0, 0)`, so `atan2` is 0): the bone turns to 0 less its `shearX`,
 *   plus 180 when it reflects, and `compress` scales it by `mix` toward 0.
 *   A two-bone ik reads its grandparent's inverse as zero, so the target and
 *   the child's origin are both the grandparent frame's origin. Before this
 *   the core divided by the determinant and wrote NaN into every field.
 * - **A one-bone ik under a `noRotationOrReflection` parent floors the
 *   parent x axis's squared length at 0.00001** when it builds the conformal
 *   frame (`k = |det| / max(0.00001, a² + c²)`): solving for the floor on
 *   five parents whose x axes are under it read 1.0000000166e-5 on each, and
 *   with 0.00001 written 432 of 432 probes over three modes, eight parent x
 *   scales, three y scales, three rotations and with or without
 *   `compress`/`stretch` read exact, where no floor read 33 off. `./world.ts`'s frame for the same mode has no floor.
 * - **`localFromWorld` under a collapsed parent** reads x and y as the
 *   division leaves them (NaN or infinite), `scaleX` 0, `shearY` 0, `scaleY`
 *   the y column's length (NaN) and `rotation` 0: a local x column that is not
 *   above 0.0001 — NaN included — is collapsed, and a y column no longer than
 *   0.00001 reads `rotation` 0 when the x column is collapsed too, and
 *   `shearY` 0 when it is not (measured by bisection: 1e-5 reads 0, the next
 *   double above reads the column's angle).
 * - **A world-space `rotate` source negates the constraint's `rotation`
 *   unless its determinant is above 0**: a source of determinant 0 negates it.
 * - **An inactive bone is not posed again** when a constraint moves a bone
 *   above it — it keeps its zeros, or what a constraint wrote into them — and
 *   the bones below it are posed again only when a constraint moved it
 *   itself (a path on an inactive bone moves the bones below it; a transform
 *   on its parent does not).
 * - **A transform constraint is applied when its source is active, to every
 *   bone it names**: one inactive bone among them did not stop it moving a
 *   posed one (the core skipped the whole constraint), and it wrote the
 *   source's position into the inactive one.
 *
 * Under these, transform (six flag sets, five modes), path, physics (under
 * `none` and the step) and one- and two-bone ik over unposed bones, and iks
 * aimed at them, read every bone row equal to spine-core's, the sign of every
 * zero included (`CC13`).
 *
 * ⚠️ **What the runtime writes into an INACTIVE constrained bone depends on
 * the pass before.** An ik naming an inactive bone is applied by the runtime
 * reading that bone's ancestors before it brings them up to date in the pass
 * — the previous pass's worlds, or zeros on a fresh skeleton — and a
 * transform or path writing into an inactive bone starts from the world the
 * previous pass left in it (the runtime does not reset it). Measured by
 * posing one skeleton sample after sample, as the oracle's dump does, against
 * a fresh skeleton per sample: an ik on `arm, hand` with `arm` inactive, a
 * transform onto an inactive bone at mix 0.5, additive or at mix 1, and a
 * path at mix 0.5 each read differently at 4 of 5 sample times (the mix-1
 * transform at 1 of 5, by 2.4e-17 in a `worldX` of 5.8e-7). The runtime
 * disagrees with itself there, so there is no rule of the format to hold, and
 * the core poses as a function of the model, the skin and the time: it reads
 * this class as a fresh skeleton does, which is the runtime's own setup pose.
 * A transform or path writes into an inactive bone from zeros; an ik naming
 * an inactive bone reads the frame above its first bone as zeros unless the
 * pass has brought that bone up to date before the ik (`frameUpdatedBefore`,
 * the order `slotBonePlan` walks), and as posed otherwise. Held against the
 * fresh reading on every row, and against the sequential one wherever the
 * two agree (`CC13`; `pose_oracle unposed` classes the rest HISTORY by
 * measurement). An ik on `arm, hand` with its target under `arm`'s parent, or
 * after a transform on that parent, read no history at all.
 *
 * The render never reads an unposed bone (the seam's zero snapshot), so the
 * history reaches a picture only through a POSED bone that a constraint moves
 * while reading a bone the history reached — and that pose is refused by
 * name (`unposedLeakWhy`), which the render meets by falling back to
 * spine-core. The taint is by bone and by what the reader reads, its world
 * or its local values: measured on 48 writer-and-reader probes (`CC15`),
 * every one whose posed rows spine-core's two readings disagree on (14) is
 * refused, and 8 are refused where the reader reads a part of the bone the
 * history does not move — a refusal costs a named fallback, a miss a picture
 * that depends on which frame played before.
 *
 * ## Reading local values back from a world transform (`localFromWorld`)
 *
 * The five inherit modes and their `CC06` probes are described in
 * `./constraints/frames.ts`.
 *
 * ## To the bit (issue #966)
 *
 * Held against `pose_oracle.ts dump --raw` at tolerance 0 (the core suite's
 * `CR01`, the `CC` populations and seeds; the corpus through `core_gate
 * --raw`), these orders are the runtime's where the grid could not tell:
 *
 * - a one-bone ik accumulates the change from the bone's own angles first,
 *   `−shearX − rotation + turn + atan2·DEG` (the target's direction first
 *   read 53 of 600 random iks off);
 * - a two-bone ik takes the child's offset angle off in radians before
 *   turning the change into degrees, `(a1 − offset)·DEG` (`a1·DEG −
 *   offset·DEG` read 44 bone findings on `spineboy-pro` against 4);
 * - an ik timeline's keyed mix and softness reach the pose through the
 *   setup blend, `setup + (value − setup)·1` (the value as keyed read a
 *   Bézier-eased mix 2 ulp off on `spineboy-pro`'s jump);
 * - a world-space rotate turns the change in radians, wrapped at the
 *   runtime's pi (the degree form read 113 bone findings on `spineboy-pro`
 *   against 44);
 * - `localFromWorld` forms the inverse's entries before applying them, and
 *   reads the shear as `yAngle − (rotation + 90)`;
 * - and, in the second cut (the band `CW` controls; each rule planted back to
 *   the reading before it by a `SolverRules` flag), the three read-back forms
 *   in `./constraints/frames.ts` — a reflected bone's shear as the y angle less `rotation − 90`
 *   (`CW01`); `noRotationOrReflection`'s columns as `(pa·wa + pc·wc)·(1/(pa² +
 *   pc²))` and `(pa·wc − pc·wa)·(1/|det|)` (`CW02`); the `noScale` modes read
 *   in the frame of the rotation read first, the residual kept as `shearX`
 *   (`CW03`) — which bring the read-back population from 164 to 400 of 400,
 *   the update-order population from 389 to 400 and the stepped physics
 *   population (`CR07`) from 140 to 150 of 150; an additive world-space
 *   `shearY` as `(v + 90)·RAD − 90·RAD` (`CW04`: the transform population
 *   from 865 to 900 of 900); a transform timeline's mixes through the setup
 *   blend (`CW05`); and the two-bone ik over a parent whose scale is 0 (`./constraints/ik.ts`);
 * - and a path timeline's position, spacing and mixes through the setup blend
 *   too (issue #984, `CY01`; *The timelines*, below), and a slider
 *   timeline's `time` and `mix` (issue #991, `CZ03`).
 *
 * The local values were read to the bit rather than through the re-posed
 * world: a reader bone's `x` driven by a local transform from the bone's
 * `rotate`, `x`, `y`, `scaleX`, `scaleY` or `shearY` at scale 1 under the
 * root is the value itself in the raw dump. That separated a wrong local
 * value from a right one the forward pose reads differently — the `noScale`
 * modes' local values read bit-exact before their world did, which is how
 * the kept `shearX` was found.
 *
 * ## ik — one and two bones
 *
 * The target frames, stretch and compression, softness, and degenerate
 * chain measurements (`CC02`–`CC04`, `CW06`–`CW08`) are in
 * `./constraints/ik.ts`.
 *
 * ## transform
 *
 * The source readings, mapping and application order, and parser defaults
 * for the mixes (`CC07`, `CW04`) are in `./constraints/transform.ts`.
 *
 * ## The timelines
 *
 * The key channels, parser defaults and measured setup blend for the five
 * kinds (`CC08`, `CW05`, `CY01`, `CZ03`) are in
 * `./constraints/timelines.ts`.
 *
 * ## Purity
 *
 * As the rest of the core: nothing from the Spine runtime package, nothing
 * from `src/transform.ts`, no clock, no randomness, no I/O.
 */
export { RUNTIME_SOLVER_RULES, type SolverRules, type SolverState, localFromWorld, solverRules } from './constraints/frames.ts';
export {
  ADMITTED_CONSTRAINT_KINDS,
  CONSTRAINT_FIELDS,
  type CoreConstraintRecord,
  type CoreIkRecord,
  type CoreTransformFrom,
  type CoreTransformRecord,
  type CoreTransformTo,
  IK_SCALE_Y_MODES,
  type IkPose,
  type IkScaleYMode,
  TRANSFORM_MIXES,
  TRANSFORM_PROPERTIES,
  type TransformProperty,
  readConstraintRecord,
} from './constraints/records.ts';
export {
  type ConstraintTimelinePlant,
  type CoreConstraintTimelines,
  type CoreIkKey,
  IK_KEY_CHANNELS,
  TRANSFORM_KEY_CHANNELS,
  posedRecords,
  readConstraintTimelines,
} from './constraints/timelines.ts';
export { sourceValue } from './constraints/transform.ts';
export { constraintInactiveWhy, frameUpdatedBefore } from './constraints/activity.ts';
export { type ConstraintPlant, applyConstraints } from './constraints/solve.ts';
export {
  type HistoryWriter,
  constraintsAbsentWhy,
  historyTaint,
  pathAnimationsWhy,
  previousPassSlotBones,
  unposedLeakWhy,
} from './constraints/history.ts';
