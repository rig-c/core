import {
  Animation,
  BlendMode,
  ClippingAttachment,
  EventTimeline,
  MeshAttachment,
  MixFrom,
  RegionAttachment,
  Skeleton,
  SkeletonClipping,
  type Slot,
  TextureAtlasRegion,
  type Event,
} from '@esotericsoftware/spine-core';
import { gridRound } from '../../src/core/index.ts';
import { REGION_TRIANGLES, REGION_UVS } from '../../src/core/clipping.ts';
import {
  OracleInputError,
  type Num,
  type BoneRow,
  type SlotRow,
  type AttachmentRow,
  type ClipRow,
  type ClippedRow,
  type UvRow,
  type EventRow,
  type OraclePose,
} from './document.ts';

export function readPose(skeleton: Skeleton, r: (v: number) => Num = gridRound): OraclePose {
  const bones: BoneRow[] = skeleton.bones.map((b) => {
    const p = b.appliedPose;
    return [b.data.name, r(p.worldX), r(p.worldY), r(p.a), r(p.b), r(p.c), r(p.d), b.active ? 1 : 0, b.parent ? b.parent.data.name : null];
  });
  const slots: SlotRow[] = skeleton.slots.map((s) => {
    const p = s.appliedPose;
    const att = p.attachment;
    const dark = p.darkColor;
    const path = att instanceof RegionAttachment || att instanceof MeshAttachment ? att.path : null;
    return [
      s.data.name,
      att ? att.name : null,
      r(p.color.r),
      r(p.color.g),
      r(p.color.b),
      r(p.color.a),
      dark === null ? null : [r(dark.r), r(dark.g), r(dark.b)],
      path ?? null,
      BlendMode[s.data.blendMode] ?? null,
    ];
  });
  const drawOrder: string[] = [];
  const attachments: AttachmentRow[] = [];
  const clips: ClipRow[] = [];
  const clipped: ClippedRow[] = [];
  const uvs: UvRow[] = [];
  // The page and page UVs the renderer draws with (`pieceOf` in src/render.ts) — see the entry point's `uvs`.
  const drawUvs = (slot: Slot, att: MeshAttachment | RegionAttachment): void => {
    const index = att.sequence.resolveIndex(slot.appliedPose);
    const region = att.sequence.regions[index];
    if (!(region instanceof TextureAtlasRegion)) throw new OracleInputError(`slot "${slot.data.name}" attachment "${att.name}" resolved to no atlas region at frame ${index}`);
    uvs.push([slot.data.name, att.name, region.page.name, Array.from(att.sequence.getUVs(index)).map(r)]);
  };
  // The renderer's walk (`piecesOf` in src/render.ts), with the attachment's local UVs — see the entry point's `clipped`.
  const clipper = new SkeletonClipping();
  const drawClipped = (slot: Slot, name: string, world: number[], triangles: ArrayLike<number>, uvs: ArrayLike<number>): void => {
    if (!clipper.isClipping()) return;
    const tri = Array.from(triangles);
    const ret = clipper.clipTrianglesUnpacked(world, 0, tri, tri.length, Float32Array.from(uvs), 2);
    clipped.push([slot.data.name, name, ret ? 1 : 0, Array.from(clipper.clippedVerticesTyped).map(r), Array.from(clipper.clippedUVsTyped).map(r), Array.from(clipper.clippedTrianglesTyped)]);
  };
  for (const slot of skeleton.drawOrder.appliedPose) {
    drawOrder.push(slot.data.name);
    const att = slot.appliedPose.attachment;
    if (att instanceof MeshAttachment) {
      const out = new Array<number>(att.worldVerticesLength).fill(0);
      att.computeWorldVertices(skeleton, slot, 0, att.worldVerticesLength, out, 0, 2);
      attachments.push([slot.data.name, att.name, 'mesh', out.map(r)]);
      drawClipped(slot, att.name, out, att.triangles, att.regionUVs);
      drawUvs(slot, att);
    } else if (att instanceof RegionAttachment) {
      const out = new Array<number>(8).fill(0);
      att.computeWorldVertices(slot, att.getOffsets(slot.appliedPose), out, 0, 2);
      attachments.push([slot.data.name, att.name, 'region', out.map(r)]);
      drawClipped(slot, att.name, out, REGION_TRIANGLES, REGION_UVS);
      drawUvs(slot, att);
    } else if (att instanceof ClippingAttachment) {
      const out = new Array<number>(att.worldVerticesLength).fill(0);
      att.computeWorldVertices(skeleton, slot, 0, att.worldVerticesLength, out, 0, 2);
      clips.push([slot.data.name, att.name, att.endSlot ? att.endSlot.name : null, out.map(r)]);
      clipper.clipEnd(slot);
      if (slot.bone.active) clipper.clipStart(skeleton, slot, att);
      continue;
    }
    clipper.clipEnd(slot);
  }
  clipper.clipEnd();
  return { bones, slots, drawOrder, attachments, clips, clipped, uvs };
}

export function firedBetween(skeleton: Skeleton, anim: Animation, last: number, t: number, r: (v: number) => Num = gridRound): EventRow[] {
  const fired: Event[] = [];
  for (const timeline of anim.timelines) {
    if (timeline instanceof EventTimeline) timeline.apply(skeleton, last, t, fired, 1, MixFrom.setup, false, false, false);
  }
  return fired.map((e) => [e.data.name, r(e.time), e.intValue, r(e.floatValue), e.stringValue ?? null]);
}
