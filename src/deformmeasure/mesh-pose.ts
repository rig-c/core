import type { SurveyMesh } from '../deformstructure.ts';
import type { ShownReading, SurveyPose } from '../deformsurvey.ts';
import type { piecesOf } from '../render.ts';

type Skeleton = Parameters<typeof piecesOf>[0];
type Slot = Skeleton['slots'][number];
type Attachment = NonNullable<Slot['appliedPose']['attachment']>;

interface MeshPoseReading extends Attachment {
  readonly worldVerticesLength: number;
  readonly color: { readonly a: number };
  computeWorldVertices(skeleton: Skeleton, slot: Slot, start: number, count: number, world: Float32Array | number[], offset: number, stride: number): void;
}

type MeshConstructor = abstract new (...args: never[]) => MeshPoseReading;

/**
 * The mesh's world vertices with one deform array written into the slot.
 *
 * The array is copied rather than aliased: for an unweighted attachment with no
 * `vertices` on its key, `SkeletonJson` stores the ATTACHMENT'S OWN setup array
 * as that key's deform, and handing the runtime a live reference to it would let
 * a later write edit the mesh itself.
 */
function worldWithDeform(
  posed: Skeleton,
  slotIndex: number,
  attachment: MeshPoseReading,
  deform: ArrayLike<number>,
): Float32Array {
  const count = attachment.worldVerticesLength;
  const slot = posed.slots[slotIndex];
  const array = slot.appliedPose.deform;
  array.length = deform.length;
  for (let i = 0; i < deform.length; i++) array[i] = deform[i];
  const world = new Float32Array(count);
  attachment.computeWorldVertices(posed, slot, 0, count, world, 0, 2);
  array.length = 0;
  return world;
}

/**
 * What one slot shows of one mesh at the pose it is currently in, and at what
 * alpha — with no opinion about whether that is a reason for anything.
 *
 * `alpha` is `slot.color.a × attachment.color.a`, which is the product
 * `src/render.ts` builds a piece's tint from; it is 0 when the slot shows some
 * other attachment, because then none of this mesh is on screen. The skeleton's
 * own colour is deliberately not a factor: it is runtime state a consumer sets,
 * not something the skeleton data can say, and `src/render.ts` does not read it
 * either.
 */
function shownAt(
  posed: Skeleton,
  slotIndex: number,
  attachment: MeshPoseReading,
  MeshAttachment: MeshConstructor,
): ShownReading {
  const pose = posed.slots[slotIndex]?.appliedPose;
  const shown: Attachment | null = pose?.attachment ?? null;
  // The same comparison `DeformTimeline.applyToSlot` makes before it writes
  // anything, so "shown" here means exactly "the runtime deforms it here".
  const showsThisMesh = shown !== null && shown.timelineAttachment === attachment;
  const slotAlpha = pose?.color.a ?? 0;
  const attachmentAlpha = shown instanceof MeshAttachment ? shown.color.a : 1;
  return {
    shown: shown?.name ?? null,
    showsThisMesh,
    slotAlpha,
    attachmentAlpha,
    alpha: showsThisMesh ? slotAlpha * attachmentAlpha : 0,
  };
}

/** A live spine-core skeleton, read the way the survey always read it. */
export function spinePose(
  skeleton: Skeleton,
  links: { mesh(handle: SurveyMesh): MeshPoseReading },
  MeshAttachment: MeshConstructor,
): SurveyPose {
  return {
    under: () => skeleton.skin?.name ?? null,
    shownAt: (slotIndex, handle) => shownAt(skeleton, slotIndex, links.mesh(handle), MeshAttachment),
    deformed: (slotIndex, handle) => {
      const attachment = links.mesh(handle);
      const count = attachment.worldVerticesLength;
      const world = new Float32Array(count);
      attachment.computeWorldVertices(skeleton, skeleton.slots[slotIndex], 0, count, world, 0, 2);
      return world;
    },
    plain: (slotIndex, handle) => {
      const attachment = links.mesh(handle);
      const count = attachment.worldVerticesLength;
      const slot = skeleton.slots[slotIndex];
      slot.appliedPose.deform.length = 0;
      const world = new Float32Array(count);
      attachment.computeWorldVertices(skeleton, slot, 0, count, world, 0, 2);
      return world;
    },
    withDeform: (slotIndex, handle, deform) => worldWithDeform(skeleton, slotIndex, links.mesh(handle), deform),
    rows: (slotIndex, handle, deform) => {
      const attachment = links.mesh(handle);
      const slot = skeleton.slots[slotIndex];
      const array = slot.appliedPose.deform;
      const kept = [...array];
      if (deform === 'cleared') array.length = 0;
      else if (deform !== 'posed') {
        array.length = deform.length;
        for (let i = 0; i < deform.length; i++) array[i] = deform[i];
      }
      const out = new Array<number>(attachment.worldVerticesLength);
      attachment.computeWorldVertices(skeleton, slot, 0, attachment.worldVerticesLength, out, 0, 2);
      array.length = kept.length;
      for (let i = 0; i < kept.length; i++) array[i] = kept[i];
      return out;
    },
  };
}
