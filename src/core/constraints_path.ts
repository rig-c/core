/**
 * Construct 5 of the core, second cut (issue #938, step 2e-ii of issue #380):
 * the path constraint, at the setup pose and at a sample time, with its
 * timelines. `./constraints.ts` runs it in the update order the first cut
 * measured; this module reads its record, walks its curve and moves its
 * bones.
 *
 * Every rule below was measured by posing hand-written skeletons through
 * `tools/pose_oracle.ts dump` (spine-core 4.3.13, `--skin all`,
 * `--physics none`) and comparing the core's rows at tolerance 0, most with
 * amplifier bones ten thousand units out along each axis of a constrained
 * bone, so that 1e-10 in its matrix reads as a grid step. Nothing here was
 * written from the runtime's source. Where a rule is not the obvious
 * reading, the reading that missed is stated beside it with its count. The
 * populations it names: the **grid** — one bone on two and three curves,
 * open and closed, at constant speed and not, percent and fixed, 61
 * positions each (976 probes); the **population** — 2,000 random probes of
 * every mode, setting, mix and curve (the core suite's `CP03` draws 600
 * like them); the **stated population** — 1,000 probes off stated lengths
 * spelled with non-float32 decimals. The core suite's `CP` controls hold the
 * probes; `tools/core_gate.ts` holds the corpus.
 *
 * ## The curve
 *
 * The constraint walks what its slot shows (`shownAttachment` at the setup
 * pose; the slot's attachment and deform timelines are not admitted, and an
 * animation keying either on a walked path leaves the samples' bones out by
 * name). A slot showing no path makes the constraint do nothing. The path's
 * world points are `./vertices.ts`'s `worldVertices`: every vertex number
 * through `Math.fround`, an unweighted path through its slot bone, a weighted
 * one through its bound bones — the doubles missed 1,946 of the population's
 * 2,000. Its `lengths` are read as the doubles the text spells: through
 * `Math.fround` they missed 697 of the stated population's 1,000. The points
 * form the chain `src/compile.ts`'s `pathChain` states — an open path drops
 * its first and last point (the end knots' outer handles), a closed one is
 * turned by one and repeats its first knot and handle — knot, handle,
 * handle, knot, …
 *
 * ## The walk: where a length along the curve is
 *
 * Every bone is placed at a length along the path: the `position`, then
 * each space after it (below). **At constant speed** (the default) the
 * runtime measures the curve itself, every pose:
 *
 * 1. **A table of the curves' lengths**, each curve four forward-difference
 *    steps (`0.1875`, `0.09375`, `0.75` and `0.16666667`, the running total
 *    carried across curves) — `curveLengthTable`, which `src/compile.ts`'s
 *    `pathCurveLengths` also calls (issue #1015). A ten-step table missed
 *    460 of the grid's 976. The
 *    last entry is the path's length; `percent` multiplies the position by
 *    it. The stated `lengths` are not read: the stated total in their place
 *    missed 680 of 1,000.
 * 2. **The curve** holding the length is searched for in the table from the
 *    curve the previous space ended on, forward — on an open path it is not
 *    restarted, so a space that walks backwards across a curve (a negative
 *    spacing) stays on the later curve with a negative fraction; restarting
 *    from the first curve missed 36 of the population's 2,000. A closed
 *    path takes the length modulo its total (plus the total below 0) and
 *    searches from the first curve every time. The fraction of the curve is
 *    `(p − previous) / (entry − previous)`.
 * 3. **A table of ten segments** of that curve, ten forward-difference steps
 *    of 1/10 (`0.3`, `0.03`, `0.006`, `0.16666667`), built when the curve
 *    changes. The fraction times the ten-step total is searched for from the
 *    segment the previous space ended on while the curve is the same, and
 *    the curve's parameter is `(segment + fraction of the segment) / 10` —
 *    so the parameter is linear in length within a segment, not along the
 *    whole curve: the fraction of the curve used as the parameter missed 380
 *    of the grid, the parameter at the exact arc length (a 2,000-piece
 *    polyline) 380, and the point on the ten-segment polyline instead of the
 *    curve 392.
 * 4. **The point is the cubic at that parameter**, evaluated for any
 *    parameter: a negative one extrapolates the curve backwards. Only a
 *    parameter that is not a number (a curve of length 0) takes the curve's
 *    first knot and the direction of its first handle. Clamping every
 *    parameter below 0.00001 to the start missed 11 of the population.
 *
 * **Off constant speed** (`constantSpeed: false`) the stated `lengths` are
 * the table: its entry for the last curve is the total (`vertexCount / 3`
 * less 2 on an open path, less 1 on a closed one), the curve is found as in
 * 2, and the fraction of the curve IS the cubic's parameter — the stated
 * numbers decide where bones stand even where they disagree with the
 * geometry (issue #804): measured off the geometry instead, 711 of the
 * stated population's 1,000 missed.
 *
 * **Past the ends** of an open path a bone stands on the straight line
 * through the first knot and its handle (before the start) or through the
 * last handle and the last knot (past the end), the overshoot along it.
 *
 * ## Spaces: `spacingMode`
 *
 * A `tangent` constraint places one point per bone; `chain` and
 * `chainScale` one more, the last bone's tip. The first space is 0. Each
 * next space, for the bone before it, with `L` its `length` and `W` the
 * length of `L` times its world x column:
 *
 * - `length`: `max(0, L + spacing) · W / L` — the clamp at 0 is measured:
 *   without it 16 of the population missed;
 * - `fixed`: `spacing · W / L`;
 * - a bone whose `L` is below 0.00001, in either: `spacing` as stated;
 * - `percent`: `spacing`, and every space is multiplied by the path's
 *   total;
 * - `proportional`: `W` (or `spacing` for a bone below 0.00001), all of them
 *   then scaled by `count · spacing / their sum` when the sum is above 0,
 *   and multiplied by the total over the count of spaces — the whole total
 *   missed 260 of the population.
 *
 * ## Moving the bones: `rotateMode`, `offsetRotation`, the mixes
 *
 * Nothing moves when all three mixes are 0. Each bone in turn: its world
 * origin moves toward its point by `mixX` and `mixY` (the two axes on their
 * own); with `chainScale`, a bone longer than 0.00001 has its world x column
 * scaled by `(distance to the next point / W − 1) · mixRotate + 1`. Then,
 * when `mixRotate` is above 0 (a negative one turns nothing: reading it
 * as "not 0" missed 58 of the population), the bone turns by
 * `mixRotate` times the change from its x axis's angle to:
 *
 * - `tangent`: the curve's direction at its point — the derivative there,
 *   or below a parameter of 0.001 (negative ones included; 7 of 2,000
 *   tangent probes missed with 0.001 as a floor above 0) its first handle's
 *   direction;
 * - `chain`, `chainScale`: the direction to the next point — ⚠️ but when the
 *   next space is exactly 0, the next point's tangent. That is exact
 *   equality: a space of ±1e-7 turns to the (rounding-level) direction,
 *   and an ε test missed 157 of the population.
 * - `chain` with no offset: the next bone starts at this bone's tip, the
 *   bone's `length` along its turned axis (the runtime's "tip"); not
 *   carrying the tip missed 191 of the population.
 * - Otherwise `offsetRotation` degrees (the model's `rotation`) are added,
 *   in the runtime's π, NEGATED when the slot bone's world matrix does not
 *   have a positive determinant — never flipping missed 241 of the
 *   population. Which slot bone's world that is, is the next section.
 *
 * The change is brought once into [−π, π] with the runtime's π
 * (3.1415927), which `Math.PI` there missed 881 of 2,000 by. The bones are
 * then moved in world space and read back into local values at once, as the
 * first cut's world-space transform is (`./constraints.ts`, `localFromWorld`).
 *
 * ## Which slot bone the offset reads
 *
 * The runtime brings bones up to date in an order it builds before it
 * poses: each constraint in turn brings up to date the bones it reads and
 * the bones it moves (a bone after its parents, and once only until a
 * constraint moves a bone above it), and every bone left over follows at
 * the end. A path constraint reads its slot bone only for the offset's
 * sign, and it asks the order for its slot bone only when the slot holds an
 * UNWEIGHTED path in some skin — a weighted one asks for its bound bones
 * instead. So a weighted path's slot bone can be read before the pose has
 * set it (`slotBonePlan` emulates the order):
 *
 * - set by an earlier constraint's ordering — its world as it was brought
 *   up to date then, before that constraint ran; or as that constraint left
 *   it when it moved the bone itself;
 * - set by nothing yet — the previous pose's world: on a new skeleton all
 *   zeros, which is not positive, so the oracle's setup pose turns the
 *   offset the other way; at a sample, the sample before's.
 *
 * Measured on eight hand-written cases, each exact at the setup pose and at
 * nine samples, of which reading the slot bone fresh missed three, and on
 * random update orders of path, ik and transform constraints, 783 of 783
 * exact, fresh 774 (`CP06`, `CP07`).
 *
 * A physics constraint orders its one bone as a one-bone constraint does
 * (its parents first, what hangs below it reset, the bone done), though
 * under `Physics.none` it moves nothing. A slider sets no bone in the order —
 * neither its dial nor the bones its animation keys — and resets each bone
 * its animation keys and what hangs below it, so a later constraint that
 * orders one of them sets it again. Measured on eighteen hand-written orders
 * around a weighted path with an offset (`CP13`), each exact at the setup
 * pose and three samples, where the readings rejected each miss one or two:
 * physics ordering nothing, a slider ordering its dial, a slider ordering
 * the bones it keys, a slider resetting nothing, a slider resetting only
 * below the bones it keys; and on 400 random orders of one to five physics,
 * slider, ik and transform constraints around such a path, 400 exact
 * (physics ordering nothing 388, a slider ordering its dial and keyed bones
 * 379). The previous sample is the oracle's
 * order of animations, which the model does not hold: the core poses a
 * sample with the setup pose's reading, which is the runtime's exactly
 * when the slot bone's reflection is the setup's at every sample, and
 * leaves the samples' bones out by name when it is not.
 *
 * ## Which constraints run
 *
 * One with `skin: true` runs exactly when an applied skin's `path` list
 * names it (`./constraints.ts`'s header, issue #932); one whose slot bone is
 * inactive does not. One whose constrained bone is inactive still runs
 * (measured: its other bones move; the inactive one's matrix is collapsed
 * and the oracle's ill-conditioned rule excludes it). A weight bound to an
 * inactive bone reads its world of zeros.
 *
 * ## The record and its timelines
 *
 * The dump's `paths` block is the runtime's reading of each field, and the
 * core writes the same block (`pathRows`): `positionMode` absent reads
 * `percent`, `spacingMode` `length`, `rotateMode` `tangent`, `rotation`,
 * `position` and `spacing` 0, `mixRotate` and `mixX` 1 and `mixY` the
 * resolved `mixX`; a mode's first letter is read in either case. A path
 * attachment's `closed` absent reads false and `constantSpeed` true (the
 * `pathAttachments` block, `pathAttachmentRows`). The three timelines —
 * `position` and `spacing` one channel each, `mix` three — are evaluated by
 * construct 4's `keyIndexAt` and `channelAt`, float32 key times and values,
 * before the first key the constraint's own; a key stating no value reads
 * 0, one stating no mix 1 and no `mixY` its own `mixX` (`CP08`, 24 keyed
 * skeletons at 200 dense samples). The value a key gives reaches the pose
 * through the setup blend at alpha 1, `setup + (value − setup)·1`, as the ik
 * and transform timelines' do (`./constraints.ts`, *The timelines*; issue
 * #984, `CY01`: the value as keyed read 0 of 60 probes keying all three
 * timelines bit-exact under `--raw`, the blend 60).
 *
 * ## Purity
 *
 * As the rest of the core: nothing from the Spine runtime package, nothing
 * from `src/transform.ts`, no clock, no randomness, no I/O.
 */
import { EXACT_COORDS, worldVertices } from './vertices.ts';
import type { CoreWorld } from './world.ts';
import { solvePathWithVertices, type PathSolverState } from './constraints_path/solve.ts';
import type { CorePathGeometry, CorePathRecord } from './constraints_path/read.ts';

export { curveLengthTable } from './constraints_path/curve-lengths.ts';
export {
  PATH_FIELDS,
  PATH_POSITION_MODES,
  PATH_ROTATE_MODES,
  PATH_SPACING_MODES,
  PATH_TIMELINES,
  readPathRecord,
  readPathTimelines,
  type CorePathGeometry,
  type CorePathRecord,
  type CorePathTimelines,
  type PathPose,
  type PathPositionMode,
  type PathRotateMode,
  type PathSpacingMode,
  type PathTimelineName,
} from './constraints_path/read.ts';
export { pathAttachmentRows, pathRows, type CorePathAttachmentRow, type CorePathRow } from './constraints_path/rows.ts';
export { slotBonePlan, type SlotBoneEvent } from './constraints_path/slot-bone-plan.ts';
export type { PathSolverState } from './constraints_path/solve.ts';

// The vertex reader already shares the core document's import cycle. Keep that edge at the facade.
/** The slot's path vertices in world units, as the constraint reads them at the moment it runs. */
function pathWorld(state: PathSolverState, c: CorePathRecord, g: CorePathGeometry): number[] {
  return worldVertices(g.vertices, state.world.get(c.slotBone) as CoreWorld, state.world, g.exact === true ? EXACT_COORDS : Math.fround);
}

/** A path constraint (the header): returns the bones it moved, every one in world space. */
export function solvePath(state: PathSolverState, c: CorePathRecord, slotWorld: CoreWorld): { changed: string[]; inWorld: string[] } {
  return solvePathWithVertices(state, c, slotWorld, pathWorld);
}
