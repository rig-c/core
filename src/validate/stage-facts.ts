import { inactiveAtSetup, type SetupWorldFacts } from '../assertions/facts/setup_world.ts';
import type { StageFacts } from '../assertions/facts/stage.ts';
import type { StageBoxFacts } from '../assertions/facts/stage_box.ts';
import { documentStage, documentStageBox } from './document-stage.ts';
import type { LoadedData, Skeleton } from './loaded-types.ts';

type Attachment = ReturnType<LoadedData['skins'][number]['getAttachments']>[number]['attachment'];

interface Box {
  readonly bones: ArrayLike<number> | null;
  readonly vertices: ArrayLike<number> & Iterable<number>;
  readonly worldVerticesLength: number;
  computeWorldVertices(skeleton: Skeleton, slot: Skeleton['slots'][number], start: number, count: number, out: number[], offset: number, stride: number): void;
}

export interface SetupReader {
  setup(data: LoadedData): Skeleton;
  asBox(attachment: Attachment): Box | null;
  attachmentType(attachment: Attachment): string;
}

/**
 * The runtime's supply of `StageFacts` (issue #1025, cut 4c-1): the stage A14
 * and A19 measure against.
 *
 * 🔸 **A rigc build's stage is its model document's, not its header's**
 * (issue #907). Since then the header of a rigc build carries the setup-pose
 * bounding box — what the format says it is — and the stage, the working
 * area the art was painted in, is stated by the `rigc-compiled/3` document
 * written beside the pair (`stage`, issue #1026). So where the caller hands a
 * `/3` document (`modelText`), its `stage` is read: the two extents, or both
 * `undefined` where it states `null`. Everywhere else — an editor export, a
 * bare directory with no document, a `/2` or `/1` document, written when the
 * header still was the stage — it is the loaded skeleton's `width` and
 * `height`, as spine-core holds them (`undefined` where the header states
 * none), or both absent with no skeleton. An export carries no other box, so
 * on an export the rules measure against its bounding box, as they always
 * did.
 */
export function spineStage(data: LoadedData | null, modelText?: string): StageFacts {
  return documentStage(modelText) ?? { width: data?.width, height: data?.height };
}

/**
 * The runtime's supply of `StageBoxFacts` (issue #1168): the box a
 * `rigc-compiled/3` document's `stage.box` asks for — nothing asks without
 * one, and an export has none — and what the loaded skeleton holds there: the
 * `default` skin's attachment of that name on that slot, its vertices as
 * loaded, and its world vertices on a fresh skeleton at the setup pose —
 * `setupPose()`, `updateWorldTransform(Physics.none)`, no skin set — which
 * is the pose `getBounds` reads for the header and the one a consumer that
 * loads the files and asks for the box sees.
 */
export function spineStageBox(data: LoadedData, reader: SetupReader, modelText?: string): StageBoxFacts {
  const asked = documentStageBox(modelText);
  if (typeof asked === 'string') return { asked: null, why: asked, slot: false, held: null };
  const slotData = data.findSlot(asked.slot);
  if (slotData === null) return { asked, why: '', slot: false, held: null };
  const attachment = data.defaultSkin?.getAttachment(slotData.index, asked.attachment) ?? null;
  if (attachment === null) return { asked, why: '', slot: true, held: null };
  const box = reader.asBox(attachment);
  if (box === null) {
    const type = reader.attachmentType(attachment);
    return { asked, why: '', slot: true, held: { type, weighted: false, stored: [], world: '' } };
  }
  const weighted = box.bones !== null && box.bones !== undefined;
  const stored = weighted ? [] : [...box.vertices];
  const skeleton = reader.setup(data);
  const slot = skeleton.slots[slotData.index];
  let world: number[] | string;
  if (!slot.bone.active) world = `its bone "${slot.bone.data.name}" is inactive with no skin set, so nothing poses it`;
  else {
    const out = new Array<number>(box.worldVerticesLength).fill(0);
    box.computeWorldVertices(skeleton, slot, 0, box.worldVerticesLength, out, 0, 2);
    world = out;
  }
  return { asked, why: '', slot: true, held: { type: 'boundingbox', weighted, stored, world } };
}

/**
 * The runtime's supply of `SetupWorldFacts` (issue #1351): each bone's world
 * frame on a fresh skeleton at the setup pose — `setupPose()`,
 * `updateWorldTransform(Physics.none)`, no skin set, the pose `spineStageBox`
 * reads for A50 — posed once, on the first question.
 */
export function spineSetupWorld(data: LoadedData, setup: SetupReader['setup']): SetupWorldFacts {
  let skeleton: Skeleton | null = null;
  return {
    frameOf: (name) => {
      if (data.findBone(name) === null) return null;
      skeleton ??= setup(data);
      const bone = skeleton.findBone(name);
      if (bone === null) return null;
      if (!bone.active) return inactiveAtSetup(name);
      const { a, c, worldX, worldY } = bone.appliedPose;
      return { worldX, worldY, a, c };
    },
  };
}
