import type { Piece } from './piece.ts';

/**
 * One bone's world transform in one posed frame.
 *
 * ⚠️ Read off `spine-core`'s own `BonePose` and derived by its own routines —
 * `getWorldRotationX`, `getWorldScaleX` and friends — rather than recomputed
 * from `a b c d` here. A second opinion about what a bone's world rotation *is*
 * is exactly what an instrument comparing two skeletons must not carry: it
 * would show up as a difference between the two rigs.
 */
export interface BoneSnapshot {
  name: string;
  /** World origin. */
  worldX: number;
  worldY: number;
  /**
   * The world matrix's linear part, `[a b][c d]`. **Complete**: rotation, scale
   * and shear all live in these four numbers, and they are dimensionless — they
   * map a local offset to a world offset, both in world units.
   */
  a: number;
  b: number;
  c: number;
  d: number;
  /** The direction the bone points, in degrees CCW. */
  rotationX: number;
  /** The y axis's own direction — the pair with `rotationX` is where shear shows. */
  rotationY: number;
  /** Magnitudes, always positive. */
  scaleX: number;
  scaleY: number;
}

export interface ChannelValue { path: string[]; value: number }

export interface Frame {
  /** Sampled local channels, only when requested. */
  channels?: ChannelValue[];
  /** A failed optional observation does not fail the draw. */
  channelError?: string;
  /** Index within the sampled sequence — the number in `f0000.png`. */
  index: number;
  time: number;
  /**
   * Everything the frame draws, in draw order.
   *
   * Named `pieces` rather than `quads` since meshes joined it: a mesh is not a
   * quad, and a field that says otherwise is the kind of name a reader trusts
   * and then indexes `world[6]` through.
   */
  pieces: Piece[];
  /**
   * Every bone's world transform at this frame — present only when
   * `PoseOptions.bones` asked for it, so a renderer neither pays for it nor
   * sees a field it would have to ignore.
   *
   * ⭐ It rides on `Frame` rather than being sampled by a loop of its own so
   * that the ladder's stage 3 and the reference frames step a skeleton through
   * **one** recipe. `sampleAnimation`'s stepping order — `state.update`,
   * `state.apply`, `skeleton.update`, `updateWorldTransform(Physics.update)`,
   * and `Physics.reset` on the first frame alone — is a sequence two
   * implementations would drift on, and a per-frame pose comparison that
   * drifted from the renderer would report the drift as a difference between
   * the two rigs.
   */
  bones?: BoneSnapshot[];
  /**
   * Every slot's attachment as the pose left it, in draw order — present only
   * when `PoseOptions.geometry` asked for it (issue #864).
   *
   * ⚠️ Not `pieces` again. A piece is what gets DRAWN: `--slot`/`--hide` remove
   * pieces and a clip replaces one with the clipper's own triangle list, whose
   * vertices are not the attachment's and are not numbered like them. A
   * consumer comparing a triangle's edges across frames needs vertex `i` to be
   * the same vertex in every frame, so these are the attachment's own vertices,
   * whole, for every slot that shows a region or a mesh.
   *
   * Read off the same skeleton at the same step as `pieces` and `bones`, which
   * is what puts it on render's frame grid by construction rather than by a
   * second derivation of it.
   */
  attachments?: AttachmentPose[];
  /**
   * The physics constraints the step that posed this frame stepped, by name in
   * code-unit order — present only when `PoseOptions.physics` asked for it
   * (issue #1467). See `Posed.physics` for what counts as a step.
   */
  physics?: string[];
}

/**
 * One slot's region or mesh attachment in one posed frame (issue #864).
 *
 * `vertices` come from the runtime's own `computeWorldVertices` over the whole
 * attachment — the call `pieceOf` makes, through the one helper both share —
 * so skinning and deform live in spine-core and nowhere here.
 */
export interface AttachmentPose {
  slot: string;
  /** The attachment's own name, which is what a deform or attachment timeline keys. */
  attachment: string;
  /**
   * World positions, `x, y` per vertex, **y up**. A region's four corners are in
   * spine-core's order — bottom-left, top-left, top-right, bottom-right — and a
   * mesh's vertices in the attachment's own order, so index `i` names the same
   * vertex in every frame.
   */
  vertices: number[];
  /** Slot colour x attachment colour, straight alpha, 0..1 — the piece's `tint`, by the same arithmetic. */
  color: [number, number, number, number];
}

/** Where the world sits in a frame: the four world numbers plus the scale. */
export interface Viewport {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Frame pixels per world unit. */
  scale: number;
  /** Frame size in pixels. */
  width: number;
  height: number;
}
