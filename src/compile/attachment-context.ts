import { type CompiledImage, type CompileResult } from '../types.ts';
import { type ModelBone, type ModelClippingAttachment } from '../model.ts';
import { type BoneTransform } from '../transform.ts';
import { type DeformGeometry } from './deform-geometry.ts';
import { type DeformSoftMask } from '../deformgen.ts';
import { type AtlasRegion } from '../atlas.ts';
import { type RigAlphaClip } from '../rig.ts';

export interface AttachmentContext {
  pendingAlphaClips: PendingAlphaClip[];
  images: CompiledImage[];
  bones: ModelBone[];
  transforms: Map<string, BoneTransform>;
  /** The same bones in `computeExactFrameTransforms`' frames: what a depth turn ceiling is measured in, and nothing else (issue #1021). */
  exactFrames: Map<string, BoneTransform>;
  meshBones: Set<string>;
  meshes: CompileResult['meshes'];
  slotName: string;
  anchorBone: string;
  /** Which skin this attachment is being built for — half of a `depths` key. */
  skinName: string;
  /**
   * Where a file the spec names is resolved from. A depth map is read from here
   * and never packed, so it is the one input path that does not go through
   * `images`.
   */
  imagesDir: string;
  /**
   * Per-vertex `z` for the attachments that named a depth map, keyed by
   * `skin/slot/attachment`.
   *
   * ⭐ It rides beside the emitted attachment rather than on it. A `z` written
   * into the mesh would be a field the Spine format has no room for — the
   * parser drops what it does not know, so it would survive exactly until the
   * round trip and then vanish — and the whole point of this table is to be
   * read by `evaluateDeformTransform` at key time and never emitted at all.
   */
  depths: Map<string, number[] | { z: number[]; geometry: DeformGeometry }>;
  /**
   * A `soft` mask's file and its sampled level per vertex, keyed like `depths`
   * — what a deform envelope's `mask` reads at key time (issue #1413). Never
   * emitted, for `depths`' reason.
   */
  softMasks: Map<string, DeformSoftMask>;
  /**
   * Per-axis `narrowing` mode when a deform turn key on this attachment states
   * `"narrowing": false` (issue #1584), so `sampleMeshDepth` computes the turn
   * ceiling with `asin(|A₀ / A_axis|)` on that axis.
   */
  turnNarrowing?: { yaw?: boolean; pitch?: boolean };
  /** Every slot the rig declares — a clipping attachment's `end` resolves here. */
  slotNames: Set<string>;
  /**
   * The `--atlas-in` pack's regions by trimmed name, first match — the map
   * `resolveFromAtlas` reads — or `null` on the loose route, where the regions
   * are `images`. A region record's rectangle is looked up here (`regionAtlasRect`).
   */
  atlasRegions: ReadonlyMap<string, { region: AtlasRegion }> | null;
  /**
   * Linked meshes whose `source` is still unresolved — `resolveLinkedMeshes`
   * empties it once every skin has been built.
   *
   * ⭐ Deferred because the format resolves a link only once every skin is
   * read — the reader queues each one (`this.linkedMeshes`, `SkeletonJson.js:56`
   * filled at `:581`) and resolves the queue after the skins (`:427-449`) — so
   * a link may name a source in a skin or a slot this loop has not reached yet,
   * and resolving it in place would refuse a correct rig on nothing but
   * declaration order.
   */
  links: PendingLink[];
}

/** One linked mesh, with everything a refusal has to name once the skins exist. */
export interface PendingLink {
  where: string;
  /** What it asked for, the parser's defaults already applied. */
  skin: string;
  slot: string;
  source: string;
  /**
   * Whether the author wrote `skin`/`slot` or is taking the parser's default —
   * which is the half of the refusal that says where a name came from, and the
   * one an author who wrote neither key needs most.
   */
  skinStated: boolean;
  slotStated: boolean;
}

export interface PendingAlphaClip {
  spec: RigAlphaClip;
  out: ModelClippingAttachment;
  where: string;
  ctx: AttachmentContext;
}
