/**
 * Structural piece, attachment, and posed-vertex assembly helpers for `src/render.ts`.
 *
 * Links nothing from `@esotericsoftware/spine-core` (`CUR07`) and never imports
 * `../render.ts`.
 */
import type { PosedVertices } from '../nonfinite.ts';
import { deformChannels, identifyAttachment, localChannels } from '../render_channels.ts';
import type { AttachmentPose, Piece, PoseOptions } from '../render_shared.ts';
import { artUvsOf } from './art-uvs.ts';
import { clippedPiece } from './clip-output.ts';

/** The runtime's own triangulation of a region's quad — spine-webgl's `QUAD_TRIANGLES`. */
export const QUAD_TRIANGLES = [0, 1, 2, 2, 3, 0];

interface ColorLike {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

interface RegionLike {
  readonly name: string;
  readonly index: number;
  readonly width: number;
  readonly height: number;
  readonly x: number;
  readonly y: number;
  readonly degrees: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly originalWidth: number;
  readonly originalHeight: number;
  readonly page: { readonly name: string; readonly width: number; readonly height: number };
}

interface SequenceLike {
  resolveIndex(pose: SlotPoseLike): number;
  readonly regions: ReadonlyArray<unknown>;
  getUVs(index: number): Float32Array;
}

interface AttachmentLike {
  readonly name: string;
  readonly color: ColorLike;
  readonly sequence: SequenceLike;
}

interface MeshLike extends AttachmentLike {
  readonly triangles: number[];
  readonly regionUVs: ArrayLike<number>;
  readonly bones: readonly number[] | null;
  readonly vertices: ArrayLike<number>;
}

interface SlotPoseLike {
  readonly attachment: unknown;
  readonly color: ColorLike;
  readonly darkColor: ColorLike | null;
  readonly deform: readonly number[];
}

export interface SlotReading {
  readonly data: { readonly name: string };
  readonly appliedPose: SlotPoseLike;
}

interface ClipperLike {
  isClipping(): boolean;
  readonly clippedVerticesTyped: Float32Array;
  readonly clippedUVsTyped: Float32Array;
  readonly clippedTrianglesTyped: Uint16Array;
  clipTrianglesUnpacked(
    world: number[],
    offset: number,
    indices: number[],
    indicesLength: number,
    coordinates: Float32Array | number[],
    stride: number,
  ): boolean;
}

/** Guard against passing `skin` to `piecesOf` on an already-posed skeleton. */
export function assertNoSkinOnPosed(opts: { skin?: PoseOptions['skin'] } | undefined): void {
  // A skin is chosen before a skeleton is posed, and this one is already posed —
  // so there is nothing honest to do with the name except say so. Silently
  // ignoring it is the shape of defect #571 itself: a skin asked for, no skin
  // applied, and a picture that looks like an answer.
  if (opts?.skin !== undefined) {
    throw new Error(
      `piecesOf was asked for skin ${JSON.stringify(opts.skin)}, and it reads a skeleton that is already posed. ` +
        'Ask a sampler for it — sampleSetupPose/sampleAnimation/sampleAll take { skin } — or call ' +
        'skeleton.setSkin(...) and skeleton.setupPose() before this.',
    );
  }
}

/** Slot colour x attachment colour, straight alpha — what a piece is tinted by and a geometry entry records. */
export function tintOfColor(slotColor: ColorLike, attachmentColor: ColorLike): [number, number, number, number] {
  return [
    slotColor.r * attachmentColor.r,
    slotColor.g * attachmentColor.g,
    slotColor.b * attachmentColor.b,
    slotColor.a * attachmentColor.a,
  ];
}

/**
 * One slot's posed drawable, or `null` for an attachment that draws nothing —
 * clipped by `clipper` when a clip is active over it.
 */
export function assemblePiece<MeshT extends MeshLike, RegionT extends AttachmentLike>(
  slot: SlotReading,
  withTexture: boolean,
  clipper: ClipperLike | null,
  withRegionInfo: boolean,
  ops: {
    asMesh(attachment: unknown): MeshT | null;
    asRegion(attachment: unknown): RegionT | null;
    isAtlasRegion(region: unknown): region is RegionLike;
    worldVertices(slot: SlotReading, attachment: MeshT | RegionT): number[];
  },
): Piece | null {
  const pose = slot.appliedPose;
  const attachment = pose.attachment;
  if (!attachment) return null;
  const mesh = ops.asMesh(attachment);
  const regionAtt = mesh === null ? ops.asRegion(attachment) : null;
  const drawable = mesh ?? regionAtt;
  if (drawable === null) return null;
  const isMesh = mesh !== null;

  const index = drawable.sequence.resolveIndex(pose);
  const region = drawable.sequence.regions[index];
  if (!ops.isAtlasRegion(region)) {
    throw new Error(
      `slot "${slot.data.name}" attachment "${drawable.name}" resolved to no atlas region; ` +
        'the attachment names a region the atlas does not have',
    );
  }
  const tint = tintOfColor(pose.color, drawable.color);
  // The dark colour is the SLOT's alone — an attachment has a `color` and no
  // dark one, so there is nothing to multiply it by. Read off `appliedPose`
  // like the light colour, so an `rgba2` timeline reaches the picture.
  const darkPose = pose.darkColor;
  const dark: [number, number, number] | undefined =
    darkPose === null ? undefined : [darkPose.r, darkPose.g, darkPose.b];
  const common = {
    tint,
    dark,
    slot: slot.data.name,
    page: region.page.name,
    ...(withRegionInfo && !isMesh
      ? { regionInfo: { attachment: drawable.name, region: region.name, index: region.index, width: region.width, height: region.height } }
      : {}),
  };
  const texture = withTexture ? artUvsOf(region, isMesh ? mesh.regionUVs : undefined) : undefined;
  const uvs = drawable.sequence.getUVs(index);

  let piece: Piece;
  let triangles: number[];
  const world = ops.worldVertices(slot, drawable);
  if (isMesh) {
    triangles = mesh.triangles;
    piece = { kind: 'mesh', ...common, texture, world, uvs, triangles };
  } else {
    triangles = QUAD_TRIANGLES;
    piece = { kind: 'region', ...common, texture, world, uvs };
  }
  if (clipper === null || !clipper.isClipping()) return piece;
  return clippedPiece(piece, triangles, uvs, clipper, (indices: number[], coordinates: Float32Array | number[]) =>
    clipper.clipTrianglesUnpacked(world, 0, indices, indices.length, coordinates, 2),
  );
}

/**
 * Every slot's region or mesh attachment, whole, in the posed draw order — see
 * `Frame.attachments`. No subset and no clip: those are `piecesOf`'s business.
 */
export function collectAttachments<AttachmentT extends AttachmentLike>(
  drawOrder: readonly SlotReading[],
  identity: boolean,
  ops: {
    asDrawable(attachment: unknown): AttachmentT | null;
    worldVertices(slot: SlotReading, attachment: AttachmentT): number[];
  },
): AttachmentPose[] {
  const out: AttachmentPose[] = [];
  for (const slot of drawOrder) {
    const attachment = ops.asDrawable(slot.appliedPose.attachment);
    if (attachment === null) continue;
    const row = {
      slot: slot.data.name,
      attachment: attachment.name,
      vertices: ops.worldVertices(slot, attachment),
      color: tintOfColor(slot.appliedPose.color, attachment.color),
    };
    out.push(identity ? identifyAttachment(row, attachment) : row);
  }
  return out;
}

/** Collect whole drawable vertices in draw order for A10's `firstNonFinite`. */
export function collectDrawnVertices<AttachmentT extends AttachmentLike>(
  drawOrder: readonly SlotReading[],
  ops: {
    asDrawable(attachment: unknown): AttachmentT | null;
    worldVertices(slot: SlotReading, attachment: AttachmentT): number[];
  },
): PosedVertices[] {
  const drawn: PosedVertices[] = [];
  for (const slot of drawOrder) {
    const attachment = ops.asDrawable(slot.appliedPose.attachment);
    if (attachment === null) continue;
    drawn.push({ slot: slot.data.name, attachment: attachment.name, vertices: ops.worldVertices(slot, attachment) });
  }
  return drawn;
}

/** Collect local, slider, and deform channels from a posed skeleton snapshot. */
export function posedChannelsOf(
  bones: readonly { readonly data: { readonly name: string }; readonly appliedPose: { readonly rotation: number; readonly x: number; readonly y: number; readonly scaleX: number; readonly scaleY: number; readonly shearX: number; readonly shearY: number } }[],
  sliders: readonly { readonly name: string; readonly time: number }[],
  slots: readonly SlotReading[],
  asMesh: (attachment: unknown) => MeshLike | null,
) {
  const values = localChannels(
    bones.map((b) => {
      const p = b.appliedPose;
      return { name: b.data.name, rotation: p.rotation, x: p.x, y: p.y, scaleX: p.scaleX, scaleY: p.scaleY, shearX: p.shearX, shearY: p.shearY };
    }),
    sliders,
  );
  for (const slot of slots) {
    const a = asMesh(slot.appliedPose.attachment);
    if (a === null) continue;
    const setup = a.bones === null ? Array.from(a.vertices) : new Array<number>(a.vertices.length / 3 * 2).fill(0);
    values.push(...deformChannels(slot.data.name, a.name, slot.appliedPose.deform, setup, a as Parameters<typeof deformChannels>[4]));
  }
  return values;
}
