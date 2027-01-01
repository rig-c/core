import type { CompileResult } from '../../types.ts';
import type { BoneTransform } from '../../transform.ts';
import type { CompiledAnimation } from './animation.ts';
import type { ModelEditorOrder, ModelStage } from './metadata.ts';
import type { ModelBone, ModelConstraint, ModelEvent, ModelSkin, ModelSlot } from './setup.ts';

/**
 * The fields of `CompileResult` the model carries as they are today, by
 * reference. A later cut replaces one of these with a model-side form by moving
 * it out of this list.
 */
export type CarriedFromCompileResult = Pick<
  CompileResult,
  | 'images'
  | 'pageGrids'
  | 'droppedStates'
  | 'absentParts'
  | 'meshBones'
  | 'meshes'
  | 'physics'
  | 'deformTransforms'
  | 'trackDerivations'
  | 'rig'
>;

export interface CompiledModel extends CarriedFromCompileResult {
  /**
   * The stage the skeleton declares, or `null` (issue #1026, `ModelStage`).
   * Not in the Spine header since issue #907, which carries the setup-pose
   * bounding box there.
   */
  stage: ModelStage | null;
  /**
   * The editor's orders the Spine file lists skins, their slot keys and
   * animations in (issue #1026, `ModelEditorOrder`) — computed from this
   * model's own `skins` and `animations`, never read back from the file.
   */
  editorOrder: ModelEditorOrder;
  /**
   * The skeleton's reference scale, which a physics constraint's `wind` and
   * `gravity` act over (issue #958): the rig spec's `skeleton.referenceScale`
   * exactly as stated, or — stating none — the 100 the parser reads a header
   * without one as (`UNSTATED_REFERENCE_SCALE` in `src/emit_spine.ts`). It is
   * the number the Spine file is read as either way: the emitter writes this
   * value into the header and the parser-default pass drops it at 100.
   *
   * ⭐ **Why the model holds it.** A Spine header stating 50 moved 30 of 50
   * wind-and-gravity probes under the stepped oracle, and none without wind
   * or gravity (issue #956); the core read the parser's 100 as a constant
   * until this field. A value any backend posing the rig needs belongs here.
   *
   * 🔸 Not `f32`'d: the runtime reads it as the double the header spells
   * (`SkeletonJson` multiplies it by the loader's `scale` and stores it), so
   * it is the rig's number unchanged, and on the grids `modelDocument`
   * states exactly when the rig spec wrote it on one. It is not a libm
   * result, so no platform moves it; none of the nineteen recipes states one,
   * and all nineteen documents carry 100.
   */
  referenceScale: number;
  /** Every bone, in the rig's declaration order — parents first, as the runtime requires. */
  bones: ModelBone[];
  /** The setup world transform of every bone, computed from `bones`. Never emitted. */
  setupWorld: Map<string, BoneTransform>;
  /** Every slot, in draw order — the rig's declaration order. */
  slots: ModelSlot[];
  /**
   * Every skin, in the order the spec declares them (`default` first when there
   * is one), each with its attachments as model records in the spec's order —
   * NOT the editor's order the emitter sorts skins and slot keys into.
   */
  skins: ModelSkin[];
  /** The rig's constraints in declaration order, then the motion spec's physics table's. */
  constraints: ModelConstraint[];
  /** Event definitions, in the rig's declared order. */
  events: Map<string, ModelEvent>;
  /**
   * Every animation, in the motion spec's order — NOT the editor's order the
   * Spine emitter keys them in (`emitAnimations`).
   */
  animations: Map<string, CompiledAnimation>;
}
