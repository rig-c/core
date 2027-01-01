export type { CarriedFromCompileResult, CompiledModel } from './records/compiled.ts';
export type { CompiledAnimation, ModelAttachmentTimelines, ModelKey, ModelTimelines } from './records/animation.ts';
export {
  isModelVertexAttachment,
  type ModelAtlasRect,
  type ModelBinding,
  type ModelBoundingBoxAttachment,
  type ModelClippingAttachment,
  type ModelLinkedMeshAttachment,
  type ModelMeshAttachment,
  type ModelPathAttachment,
  type ModelRegionAttachment,
  type ModelRegionSequence,
  type ModelSequence,
  type ModelVertexAttachment,
  type ModelVertices,
  type SkinTable,
  type SkinTableEntry,
} from './records/attachments.ts';
export type { ModelEditorOrder, ModelStage, ModelStageBox } from './records/metadata.ts';
export type { ModelBone, ModelConstraint, ModelConstraintKind, ModelEvent, ModelSkin, ModelSlot } from './records/setup.ts';
