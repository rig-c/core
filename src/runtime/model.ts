/**
 * The runtime poser's load-time half (issue #1591, stage 9): a skin view of
 * the compiled model (`readModel`, then `underSkin` / `underNoSkin` — the
 * oracle's reader and its views, read and never written) compiled once into
 * index-resolved bones and slots, a constraint plan, compiled timelines and
 * the sizes of every buffer a pose needs (`./pose.ts`).
 *
 * ## Refused by name, at load
 *
 * A construct the runtime does not pose yet is never guessed at. `compileRuntime`
 * collects every one it meets, each with the object it was found on
 * (`RuntimeMissing`), and:
 *
 * - **refuses the model** (`RuntimeRefusal`, every missing feature listed)
 *   when one is a property of the whole model — an ik, transform or path constraint
 *   over a bone the view leaves inactive, a region with no
 *   atlas rectangle shown at setup, a placeholder the skins fill
 *   differently, or a block the oracle itself leaves out;
 * - **refuses an animation** (`RuntimeModel.refused`; `animation(name)`
 *   throws the same `RuntimeRefusal`) when the construct is the animation's
 *   — an `inherit` timeline, a sequence timeline, or an
 *   attachment key showing a region with no atlas
 *   rectangle. Every other animation of the model is posed.
 *
 * `RUNTIME_FEATURES` is the closed list of what can be named. Stage 9 adds buffered clipping draw output; stage 8 added
 * additive local/world transform constraints. Stage 7 admitted
 * world transform targets in both no-scale inherit modes, using the existing
 * localFromWorld read-back. Stage 6 added local-source and local-target transforms. Draw-order,
 * light/dark colour, mesh and path deforms, named/no-skin views, path constraints,
 * scoped physics and immutable event deliveries remain covered.
 * `ignore: ['events']` remains an explicit diagnostic opt-out; it is
 * never the default. A merged view with conflicting attachments still refuses
 * by name, as the oracle itself cannot resolve that view without file order.
 *
 * ## What the oracle decides, the runtime reads
 *
 * Which bones are active, which constraints apply under the view, what a slot
 * shows for a placeholder and the name and path its row carries, a slot's
 * colour and blend, a linked mesh's source — each is the oracle's own answer,
 * read here once (`activeBones`, `constraintInactiveWhy`, `shownAttachment`,
 * `shownRow`, `readColour`, `readBlend`, `sourceOfDoc`). What the runtime
 * computes is the pose, and that is what the gate holds equal
 * (`tools/core_gate.ts`, *The runtime poser*).
 *
 * Pure, as all of `src/`: nothing from the Spine runtime package, no clock,
 * no randomness, no I/O.
 */
export { compileRuntime } from './model/compile.ts';
export { missingText, RUNTIME_FEATURES, RUNTIME_STAGE, RuntimeInputError, RuntimeRefusal } from './model/refusals.ts';
export type { RuntimeFeature, RuntimeMissing } from './model/refusals.ts';
export {
  DRAW_MESH, DRAW_NONE, DRAW_REGION, DRAW_WEIGHTED,
  IK_BEND_POSITIVE, IK_COMPRESS, IK_STRETCH,
  LOCAL_FIELD_NAMES, LOCALS, L_ROTATION, L_SCALE_X, L_SCALE_Y, L_SHEAR_X, L_SHEAR_Y, L_X, L_Y,
  MODE_NORMAL, MODE_NO_ROTATION_OR_REFLECTION, MODE_NO_SCALE, MODE_NO_SCALE_OR_REFLECTION, MODE_ONLY_TRANSLATION,
  PATH_POSITION_FIXED, PATH_POSITION_PERCENT, PATH_ROTATE_CHAIN, PATH_ROTATE_CHAIN_SCALE, PATH_ROTATE_TANGENT,
  PATH_SPACING_FIXED, PATH_SPACING_LENGTH, PATH_SPACING_PERCENT, PATH_SPACING_PROPORTIONAL,
  RAD, SCALE_Y_NONE, SCALE_Y_UNIFORM, SCALE_Y_VOLUME,
  WORLDS, W_A, W_B, W_C, W_D, W_X, W_Y,
} from './model/layout.ts';
export type {
  RuntimeAnimation, RuntimeAttachment, RuntimeBoneTimeline, RuntimeConstraint, RuntimeConstraintTimeline,
  RuntimeDeformTimeline, RuntimeDrawOrderTimeline, RuntimeEvent, RuntimeIk, RuntimeModel, RuntimeOptions,
  RuntimePath, RuntimePathTimeline, RuntimePhysics, RuntimePhysicsTimeline, RuntimePlant, RuntimeSlider,
  RuntimeSliderTimeline, RuntimeSlot, RuntimeSlotTimeline, RuntimeTransform,
} from './model/types.ts';
