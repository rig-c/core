/**
 * The rig spec — `"spec": "rigc-rig/1"`. The skeleton as **data**.
 *
 * Until this file existed the bone tree and the slot table were code: three
 * hard-coded formations in `src/archetype.ts`, a slot outside their tables a
 * compile error, and therefore **no skeleton anybody else owns could be stated
 * at all**. That was blocker B1 of [docs/LADDER.md](../docs/LADDER.md), and it
 * gated every rung of the benchmark ladder.
 *
 * ## The vocabulary is Spine's
 *
 * ⭐ Wherever rigc has no better abstraction, this format uses **Spine 4.3's own
 * concept and its own field name, with Spine's own default**, so that an agent
 * that has read Spine's documentation can author a rig here without learning a
 * second vocabulary. `bones[]` is Spine's bone list; `slots[]` is Spine's slot
 * list and its array order is the draw order; `skins` holds Spine's placeholder
 * → attachment maps; `constraints[]` is 4.3's single typed constraint array.
 * The declarations in [`src/rig/`](rig/) cite `SkeletonJson.ts` line numbers, which
 * [docs/SPEC_COVERAGE.md](../docs/SPEC_COVERAGE.md) part 1 enumerates in full.
 *
 * Everything rigc adds sits **on top** of that vocabulary and is namespaced so a
 * reader can see where Spine stops:
 *
 * - `from` on a bone — take this bone's setup position from the cut manifest
 *   (an anchor, a part window, a mesh centre) instead of writing a literal that
 *   would drift away from the measured art.
 * - `generator` on a mesh attachment — build the geometry with one of the
 *   builders in `src/mesh.ts` instead of authoring vertex arrays by hand.
 * - `image` on an attachment — name a PNG and let rigc **measure** it, rather
 *   than restating a `width`/`height` that can silently disagree with the file
 *   (SPEC_COVERAGE part 1-6: a missing `width` loads as `NaN`, with no error).
 * - `invariants` — the structural facts skeleton JSON cannot state about itself,
 *   which the validator's archetype assertions read. Nothing in the file says
 *   "this bone carries the cut's axis" or "this parentage is forbidden".
 * - `stops` — a swinging chain held off a leg, one declaration for the network
 *   of bones and constraints it stands for (`RigStop`), expanded into plain
 *   bones and constraints before anything else reads the rig.
 *
 * ## What a field's PRESENCE means
 *
 * 🔑 **A field is emitted exactly when the spec declares it.** Not "when it
 * differs from the default" — Spine's own exporter omits defaults, but rigc
 * cannot, because a rig may need to say `x: 0` out loud (the overlay formation's
 * handle bone does) and because deciding emission from the *value* makes the
 * emitted file depend on arithmetic rather than on what the author wrote. Omit a
 * field and Spine's default stands; write it and it is in the file. A bone whose
 * position comes `from` the manifest counts as declaring `x` and `y`, because
 * the manifest declared them.
 *
 * ## What this format does NOT own
 *
 * rigc joins three files and each owns a domain:
 *
 * - the **cut manifest** owns measured geometry — crop, part offsets and sizes,
 *   mask polygons, the state machine, anchors, the axis, the measured ceilings;
 * - the **rig spec** (this file) owns skeleton structure — bones, slots, skins,
 *   constraints, and the invariants;
 * - the **motion spec** owns time — named easings, groups, setup pose, the
 *   physics tuning table, and the animations.
 *
 * A cut compiled from all three declares its attachments in the manifest (see
 * `slots` below for the join rule) and leaves `skins` empty. A foreign skeleton
 * with no manifest at all declares them here.
 */
import { CompileError, NotImplementedError } from './errors.ts';
import { expandStops } from './stop.ts';
import { checkActivation } from './rig/activation.ts';
import { checkConstraints } from './rig/constraints.ts';
import { checkConsumerMix } from './rig/consumer-mix.ts';
import { checkEvents } from './rig/events.ts';
import { checkFoldExemptions, checkInvariants } from './rig/invariants.ts';
import { BONE_INHERIT_KNOWN, checkBoneName, registerSlot, resolveBoneInherit } from './rig/names.ts';
import { isObj } from './rig/object.ts';
import { checkBoneSource, checkSlotBlend } from './rig/setup-validation.ts';
import { checkRigShapeValues } from './rig/shape-values.ts';
import type { RigSpec } from './rig/spec-types.ts';
import { checkStage } from './rig/stage.ts';

export type {
  RigAlphaClip, RigAttachment, RigAttachmentName, RigBoundingBoxAttachment, RigClippingAttachment,
  RigLinkedMeshAttachment, RigMeshAttachment, RigMeshBinding, RigPathAttachment, RigRegionAttachment,
  RigSequence, RigSkin, RigSkinAttachments, RigSkinEntry, RigSkinParts, RigUnimplementedAttachment, RigVertexGeometry,
} from './rig/attachment-types.ts';
export type {
  RigConstraint, RigConstraintCommon, RigIkConstraint, RigPathConstraint, RigPhysicsConstraint,
  RigScaleYMode, RigSliderConstraint, RigTransformConstraint, RigTransformProperty, RigTransformTo,
} from './rig/constraint-types.ts';
export { RIG_FROM_PROPERTIES, RIG_PATH_POSITION_MODES, RIG_PATH_ROTATE_MODES, RIG_PATH_SPACING_MODES, RIG_SCALE_Y_MODES } from './rig/constraint-types.ts';
export { constraintAt } from './rig/constraints.ts';
export type { RigAxis, RigConsumerDrivenMix, RigDeformFoldExemption, RigDetachedRule, RigIdleDrivesMeshes, RigInvariants } from './rig/invariant-types.ts';
export { deformSliderCombinationProblem } from './rig/invariants.ts';
export type {
  RigContourGenerator, RigDepthMap, RigGridGenerator, RigMeshBias, RigMeshGenerator, RigRibbonGenerator, RigRingGenerator,
  RigSegmentsFalloff, RigSegmentsGenerator, RigSegmentsInfluence, RigSegmentSpan, RigSoftRegion,
} from './rig/mesh-generator-types.ts';
export { RIG_INFLUENCE_SHAPES } from './rig/mesh-generator-types.ts';
export { BONE_INHERIT_KNOWN, isRigSlotBlend, resolveBoneInherit, RIG_BONE_INHERIT, RIG_SLOT_BLEND } from './rig/names.ts';
export { RIG_BONE_INDEXING, RIG_ENUMS, RIG_FROM_ROTATIONS, RIG_KEYS, RIG_TYPES } from './rig/schema.ts';
export type { RigBone, RigBoneFrom, RigBoneInherit, RigSkeletonHeader, RigSlot, RigSlotBlend, RigStageBox } from './rig/setup-types.ts';
export { RIG_GENERATOR_KINDS } from './rig/shape-values.ts';
export { SEQUENCE_ATTACHMENT_TYPES } from './rig/shapes.ts';
export { RIG_SKIN_CONSTRAINT_KEYS, RIG_SKIN_KEYS, splitRigSkin, type RigSkinConstraintKey } from './rig/skin.ts';
export type { RigEvent, RigSpec, RigStop, RigStopLower } from './rig/spec-types.ts';
export { declaresNoStage } from './rig/stage.ts';
export { CompileError, NotImplementedError };

/** The only version this compiler reads. */
export const RIG_SPEC_VERSION = 'rigc-rig/1';

/**
 * Parse and check the envelope, then hand back a typed spec.
 *
 * What is checked here is what makes the REST of the compiler able to assume its
 * inputs: the version tag, the two required arrays, name uniqueness, and that
 * every parent and every slot bone resolves against a bone declared earlier.
 * Deeper checks (does an attachment's image exist, does a constraint's target
 * bone exist) belong where the data is used, so their message can name the
 * consumer.
 */
export function parseRigSpec(raw: unknown, where: string): RigSpec {
  if (!isObj(raw)) throw new CompileError(`${where}: a rig spec must be a JSON object`, 'CE_RIG_SPEC_OBJECT');
  if (raw.spec !== RIG_SPEC_VERSION) {
    throw new CompileError(`${where}: unknown rig spec version ${JSON.stringify(raw.spec)}, expected "${RIG_SPEC_VERSION}"`, 'CE_RIG_SPEC_VERSION');
  }
  // Before anything resolves by name AND before the required keys are asked
  // for, because a key nothing reads is very often the CAUSE of the name — or
  // the array — that is not there: `"bones"` typed on a slider is a slider with
  // no driving bone, and `"slot"` typed at the root is a rig with no `slots` at
  // all. The refusal an author wants names the typo rather than the consequence.
  //
  // ⚠️ This comment argued exactly that while sitting three lines BELOW the
  // throws it was arguing about (issue #672), so misspelling a required key —
  // the commonest way to lose one — printed `a rig spec needs a "slots" array`
  // and never named the `"slot"` the file carried. `parseMotionSpec` was
  // written to this order and cites this function as its precedent; the
  // precedent was the prose here rather than the code.
  //
  // 🔒 Two checks stay above it, and both are the scan's own preconditions
  // rather than a preference. `isObj` is what makes `raw` an object to read
  // keys off at all. The version tag decides WHICH key set applies: a file
  // declaring a spec version this compiler does not know would otherwise be
  // refused key by key against `rigc-rig/1`'s sets — a list of "keys this
  // compiler does not read" for a format it has never read at all. The three
  // throws directly below are the required-key checks, and each of them is the
  // consequence a typo at the root produces.
  checkRigShapeValues(raw, where);

  if (typeof raw.name !== 'string' || raw.name.length === 0) {
    throw new CompileError(`${where}: a rig spec needs a "name" — a motion spec names it to pick this rig`, 'CE_RIG_NAME_REQUIRED');
  }
  if (!Array.isArray(raw.bones) || raw.bones.length === 0) {
    throw new CompileError(`${where}: a rig spec needs a non-empty "bones" array`, 'CE_RIG_BONES_ARRAY_REQUIRED');
  }
  if (!Array.isArray(raw.slots)) {
    throw new CompileError(`${where}: a rig spec needs a "slots" array (it may be empty; its ORDER is the draw order)`, 'CE_RIG_SLOTS_ARRAY_REQUIRED');
  }
  if (raw.skeleton !== undefined && !isObj(raw.skeleton)) {
    throw new CompileError(`${where}: "skeleton" is ${JSON.stringify(raw.skeleton)}; "skeleton" must be an object`, 'CE_RIG_SKELETON_OBJECT');
  }
  if (raw.invariants !== undefined && !isObj(raw.invariants)) {
    throw new CompileError(`${where}: "invariants" is ${JSON.stringify(raw.invariants)}; "invariants" must be an object`, 'CE_RIG_INVARIANTS_OBJECT');
  }

  // `stops` first, ahead of every name this function resolves: a chain's next
  // link hangs from the drawn link a stop generates, so the bones below are
  // read as the expansion lays them out — and every reader after this one sees
  // ordinary bones and constraints (`src/stop.ts`).
  const spec = expandStops(raw as unknown as RigSpec, where);

  checkStage(spec, where);
  const seen = new Set<string>();
  for (const bone of spec.bones) {
    checkBoneName(bone, seen, where);
    // The installed ./rig probe checks this refusal against ./errors by class.
    // Resolve before registration so the current bone cannot be its own parent.
    if (bone.parent !== undefined && (typeof bone.parent !== 'string' || !seen.has(bone.parent))) {
      // The parser resolves `parent` against the bones it has already read, so a
      // forward reference is not a rigc restriction — it is a bone with no parent
      // in the loaded skeleton, which loads as a second root.
      throw new CompileError(
        `${where}: bone "${bone.name}" names parent ${JSON.stringify(bone.parent)}, which is not declared before it`, 'CE_RIG_BONE_PARENT_ORDER',
      );
    }
    seen.add(bone.name);
    if (bone.inherit !== undefined && resolveBoneInherit(bone.inherit) === undefined) {
      throw new CompileError(
        `${where}: bone "${bone.name}" has inherit ${JSON.stringify(bone.inherit)}; ${BONE_INHERIT_KNOWN}`, 'CE_RIG_BONE_INHERIT_MODE',
      );
    }
    checkBoneSource(bone, where);
  }

  const slotNames = new Set<string>();
  for (const slot of spec.slots) {
    registerSlot(slot, seen, slotNames, where);
    if (slot.blend !== undefined) checkSlotBlend(slot, where);
  }
  checkFoldExemptions(spec, where, slotNames);
  const constraints = checkConstraints(spec, where, seen);
  checkConsumerMix(spec, where, constraints);

  checkInvariants(spec, where, seen);
  checkActivation(spec, where, seen, slotNames, constraints);
  checkEvents(raw, where);
  return spec;
}
