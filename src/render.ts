import { localChannels, deformChannels, identifyAttachment } from './render_channels.ts';
/**
 * The spine-core adapter for rendering. Importing it registers the posing
 * side; the shared renderer and its core poser can run without this module.
 * The runtime owns skeleton/atlas parsing, posing, world vertices, sequence
 * UVs and clipping. Frame sampling, framing and rasterisation are shared
 * with the core poser through render_shared.ts.
 */
import {
  AnimationState,
  AnimationStateData,
  AtlasAttachmentLoader,
  ClippingAttachment,
  MeshAttachment,
  Physics,
  RegionAttachment,
  Skeleton,
  SkeletonClipping,
  SkeletonJson,
  Slider,
  TextureAtlas,
  TextureAtlasRegion,
  SkeletonData,
  type Slot,
} from '@esotericsoftware/spine-core';
import { readFileSync } from 'node:fs';
// `dirname` is read by no body here today: RC23's `bonedist-pages` plant puts a `loadPosable(…, dirname(atlasPath))` back into
// `loadPosedSkeleton`, and kept, the plant reads red for its own reason rather than for a missing name.
// @ts-ignore -- kept in scope so RC23's bonedist-pages plant resolves dirname(atlasPath) without raising TS2578 in consumers without noUnusedLocals
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- kept in scope so RC23's bonedist-pages plant resolves dirname(atlasPath)
import { dirname } from 'node:path';
import { Plate, readPlate } from '../tools/plate.ts';
import { corePoser, subsetOver } from './render_core.ts';
import { type PosedVertices, type WorldTransform } from './nonfinite.ts';
import type { EnvironmentChange } from './environment.ts';
import {
  atlasPagePath,
  atlasScales,
  choosePosers,
  pairRefusal,
  refuseUnchosen,
  type AttachmentPose,
  type AttachmentRest,
  type BoneSnapshot,
  type DrawOptions,
  type MakeCorePoser,
  type Piece,
  type PoseOptions,
  type Posed,
  type Poser,
  type PoserChoice,
  type PoserName,
  type SkeletonFacts,
  type SkinRoster,
  type SlotSubset,
  type SubstituteRegion,
} from './render_shared.ts';
import { checkedAnimationTiming, walkAnimation } from './render/animation-walk.ts';
import { artUvsOf } from './render/art-uvs.ts';
import { substitutionOf } from './render/atlas-substitution.ts';
import { clippedPiece } from './render/clip-output.ts';
import { walkDrawOrder } from './render/draw-order.ts';
import { checkMeshGeometry, checkMeshTriangles } from './render/mesh-input.ts';
import { snapshotsOf, steppedPhysicsOf, unposedIn, worldTransformsOf } from './render/pose-readings.ts';
import { restTable } from './render/rest-table.ts';
import { POSING_RUNTIME_TAIL, registerSpinePosing, SpineRuntimeError, spineRuntimeSentence } from './spine_side.ts';

export * from './render/shared-exports.ts';
// The refusal of a run that needs the runtime and cannot use it — `./spine_side.ts`'s since issue #1052, where an
// entry that registered no Spine side is refused in the same words.
export { SpineRuntimeError };

/** Resolve the draw subset against the slot names and art available under a skin. */
export function slotSubsetOf(
  data: SkeletonData,
  opts: Pick<PoseOptions, 'slots' | 'hidden'> | undefined,
  skin: string | undefined,
): SlotSubset | undefined {
  // The rule is `subsetOver`'s (`./render_core.ts`), shared with the core
  // poser; this is the roster a parsed Spine skeleton gives it.
  return subsetOver(
    {
      declared: data.slots.map((slot) => slot.name),
      carriers: (name) => {
        const index = data.findSlot(name)?.index ?? -1;
        return data.skins.filter((s) => s.getAttachments().some((entry) => entry.slotIndex === index)).map((s) => s.name);
      },
      defaultSkin: data.defaultSkin?.name ?? null,
    },
    opts,
    skin,
  );
}

/**
 * Apply the skin before setupPose, which resolves the setup attachment and
 * falls back to the default skin. Resolve the name here to list alternatives.
 */
function skeletonUnderSkin(data: SkeletonData, skin: string | undefined): Skeleton {
  const skeleton = new Skeleton(data);
  if (skin === undefined) return skeleton;
  const found = data.findSkin(skin);
  if (!found) {
    throw new Error(
      `no skin ${JSON.stringify(skin)} in this skeleton; it declares [${
        data.skins.map((s) => s.name).join(', ') || 'none'
      }]`,
    );
  }
  skeleton.setSkin(found);
  return skeleton;
}

/**
 * Every bone's world transform in the skeleton's own declaration order — a bone
 * the posed skin leaves unposed (inactive, or below an inactive bone) written as the zero transform
 * (`inactiveBoneSnapshot` in `./render_core.ts`: it is not posed, and what a
 * constraint left in its matrix is not a pose — issue #968).
 */
export function boneSnapshots(skeleton: Skeleton): BoneSnapshot[] {
  return snapshotsOf(skeleton.bones);
}

/** A loaded skeleton and every atlas page it can sample, keyed by page name. */
export interface Posable {
  data: SkeletonData;
  pages: Map<string, Plate>;
}

/** Load a skeleton, its atlas and every declared page, in atlas order. */
export function loadPosable(skeletonPath: string, atlasPath: string, atlasDir: string): Posable {
  return posableFromText(readFileSync(skeletonPath, 'utf8'), readFileSync(atlasPath, 'utf8'), atlasDir);
}

/** Read atlas page names in the same order as the runtime that loads them. */
export function atlasPageNames(atlasText: string): string[] {
  return new TextureAtlas(atlasText).pages.map((page) => page.name);
}

/** Same, for artifacts held in memory rather than on disk. */
export function posableFromText(skeletonText: string, atlasText: string, atlasDir: string): Posable {
  const atlas = new TextureAtlas(atlasText);
  const pages = new Map<string, Plate>();
  for (const page of atlas.pages) pages.set(page.name, readPlate(atlasPagePath(atlasDir, page.name)));
  const data = skeletonReader(atlas).readSkeletonData(JSON.parse(skeletonText));
  return { data, pages };
}

/** The facts as spine-core loaded them — an export's reading, and every candidate's before issue #1014; `atlasText` the atlas it was loaded through. */
export function spineFacts(data: SkeletonData, atlasText: string | null): SkeletonFacts {
  return {
    atlasScales: atlasText === null ? null : atlasScales(atlasText),
    animations: data.animations.map((a) => a.name),
    skins: data.skins.map((s) => s.name),
    // `SkeletonJson` copies both header fields across unconditionally, so an omitted extent is `undefined` here, not 0.
    declaresStage: typeof data.width === 'number' && typeof data.height === 'number',
    bones: data.bones.map((bone) => ({ name: bone.name, parent: bone.parent === null ? null : bone.parent.name })),
    slots: data.slots.map((slot) => ({ name: slot.name, bone: slot.boneData.name })),
    subset: (opts, skin) => slotSubsetOf(data, opts, skin),
  };
}

/** Touch the runtime once, before anything is parsed through it, and refuse by name when it cannot be used. */
function requireSpineRuntime(label: string, why: string): void {
  try {
    // A property read on the class the load starts from: no runtime code runs, and a runtime that cannot be used throws here.
    void TextureAtlas.prototype;
  } catch (err) {
    // The sentence an entry that registered no Spine side is refused in too (`./spine_side.ts`), with the runtime's own words as the reason.
    throw new SpineRuntimeError(spineRuntimeSentence(label, why, (err as Error).message, POSING_RUNTIME_TAIL));
  }
}

/**
 * Give each populated slot an own-key dictionary before Spine stores its first
 * attachment. An ordinary object treats `__proto__` as a setter and resolves
 * names such as `constructor` through inheritance before the default skin.
 */
function skeletonReader(atlas: TextureAtlas): SkeletonJson {
  const reader = new SkeletonJson(new AtlasAttachmentLoader(atlas));
  const readAttachment = reader.readAttachment.bind(reader);
  reader.readAttachment = (map: unknown, skin, slotIndex, placeholder, data) => {
    if (map !== null && typeof map === 'object') {
      checkMeshGeometry(map, skin.name, data.slots[slotIndex].name, placeholder, data.bones.length);
    }
    const attachment = readAttachment(map, skin, slotIndex, placeholder, data);
    // A linked mesh starts with an empty list and inherits its source's checked list.
    if (attachment instanceof MeshAttachment) {
      checkMeshTriangles(skin.name, data.slots[slotIndex].name, placeholder, attachment.triangles, attachment.worldVerticesLength);
    }
    if (attachment !== null) {
      skin.attachments[slotIndex] ??= Object.create(null) as (typeof skin.attachments)[number];
    }
    return attachment;
  };
  return reader;
}

/**
 * The one place a candidate's skeleton is handed to the runtime's parser
 * against its atlas (issues #1033, #1042): a pair it cannot load is `refuse`'s
 * refusal, given the runtime's own message, rather than the runtime's throw
 * and a stack. The JSON is parsed outside the catch: a file that is not JSON
 * is not something the runtime said, and the CLI refuses it by name before it
 * gets here (`readSkeletonText`).
 */
function spineSkeletonData(skeletonText: string, atlasText: string, refuse: (runtime: string) => Error): SkeletonData {
  const json = JSON.parse(skeletonText);
  const reader = skeletonReader(new TextureAtlas(atlasText));
  try {
    return reader.readSkeletonData(json);
  } catch (err) {
    throw refuse(err instanceof Error ? err.message : String(err));
  }
}

/** Load geometry for a bones-only reading; no image page is sampled. */
export function loadPosedSkeleton(skeletonPath: string, atlasPath: string, why: string): SkeletonData {
  const paths = { skeleton: skeletonPath, atlas: atlasPath };
  return spineSkeletonData(readFileSync(skeletonPath, 'utf8'), readFileSync(atlasPath, 'utf8'), (runtime) => pairRefusal(skeletonPath, paths, why, runtime, 'poses'));
}

/** What every sampler takes: a poser, or spine-core's parsed skeleton, which is posed through `spinePoser`. */
export type PoseSource = Poser | SkeletonData;

// ---------------------------------------------------------------------------
// the spine-core implementation of the seam
// ---------------------------------------------------------------------------

/** Pose through AnimationState, using the runtime's mixing and physics rules. */
export function spinePoser(data: SkeletonData): Poser {
  return {
    animations: data.animations.map((a) => ({ name: a.name, duration: a.duration })),
    bones: data.bones.map((bone) => ({ name: bone.name, parent: bone.parent?.name ?? null })),
    slots: data.slots.map((slot) => ({ name: slot.name, bone: slot.boneData.name })),
    subset: (opts, skin) => slotSubsetOf(data, opts, skin),
    setup: (skin, _channels, physicsMode) => spinePosed(setupPosed(data, skin, physicsMode)),
    animation: (name, skin, fps, count, visit, environment, _channels, times, loop, clockSteps, physicsMode) => {
      const timingAt = checkedAnimationTiming(name, fps, count, times, clockSteps);
      const skeleton = skeletonUnderSkin(data, skin);
      const state = new AnimationState(new AnimationStateData(data));
      // Not looping: the last frame sits at the animation's duration, and a looping
      // entry would wrap it back onto the first pose. Looping only when asked (issue
      // #1684, `render --preroll`): the walk a player's looping track takes, the
      // physics carried across every wrap — the core walks it as `poseRawLoopEach`.
      state.setAnimation(0, name, loop === true);
      skeleton.setupPose();
      const posed = spinePosed(skeleton);
      walkAnimation(count, timingAt, {
        advanceTrack: (delta) => state.update(delta),
        applyFrame: (index) => {
          state.apply(skeleton);
          setSkeletonEnvironment(skeleton, environment?.(index));
        },
        advancePhysics: (delta, phase) => {
          skeleton.update(delta);
          skeleton.updateWorldTransform(physicsMode === 'off' ? Physics.none : phase === 'reset' ? Physics.reset : Physics.update);
        },
        visit: (index) => visit(index, posed),
      });
    },
    rest: (skin, shown) => restOf(data, skin, shown),
  };
}

/**
 * `render --environment`'s change for one frame (issue #1416), set on spine-core's own `Skeleton` before the update that
 * poses the frame: `wind` is `windX, windY` and `gravity` is `gravityX, gravityY`, both in the runtime's convention, x
 * right and y down — the live track's `setEnvironment` mapping, held to these four fields by the core suite's `CO56`. A
 * half left out keeps the one standing, as the core merges it.
 */
function setSkeletonEnvironment(skeleton: Skeleton, change: EnvironmentChange | undefined): void {
  if (change?.wind !== undefined) [skeleton.windX, skeleton.windY] = change.wind;
  if (change?.gravity !== undefined) [skeleton.gravityX, skeleton.gravityY] = change.gravity;
}

/** A spine-core skeleton as it stands posed, read through the seam's `Posed`. */
function spinePosed(skeleton: Skeleton): Posed {
  return {
    pieces: (draw) => drawPieces(skeleton, draw),
    bones: () => boneSnapshots(skeleton),
    attachments: (identity) => attachmentsOf(skeleton, identity),
    physics: () => steppedPhysicsOf(skeleton.time, skeleton.physics),
    channels: () => {
      const values = localChannels(skeleton.bones.map((b) => {
        const p = b.appliedPose;
        return { name: b.data.name, rotation: p.rotation, x: p.x, y: p.y, scaleX: p.scaleX, scaleY: p.scaleY, shearX: p.shearX, shearY: p.shearY };
      }), skeleton.constraints.filter((c): c is Slider => c instanceof Slider && c.active && c.appliedPose.mix !== 0 && (c.bone === null || c.bone.active)).map((c) => ({ name: c.data.name, time: c.appliedPose.time })));
      for (const slot of skeleton.slots) {
        const a = slot.appliedPose.attachment;
        if (!(a instanceof MeshAttachment)) continue;
        const setup = a.bones === null ? Array.from(a.vertices) : new Array<number>(a.vertices.length / 3 * 2).fill(0);
        values.push(...deformChannels(slot.data.name, a.name, slot.appliedPose.deform, setup, a));
      }
      return values;
    },
  };
}

/**
 * A fresh skeleton under `skin`, stepped into its setup pose — the one recipe
 * `sampleSetupPose` and the geometry export's `rest` table both pose from, so
 * the two cannot come to describe different rest poses.
 */
function setupPosed(data: SkeletonData, skin: string | undefined, physicsMode?: 'off'): Skeleton {
  const skeleton = skeletonUnderSkin(data, skin);
  skeleton.setupPose();
  skeleton.update(0);
  skeleton.updateWorldTransform(physicsMode === 'off' ? Physics.none : Physics.reset);
  return skeleton;
}

/** A named clip's authored setup polygon under its own skin, with no deform. */
export function setupClipPolygon(
  data: SkeletonData,
  skin: string,
  slotName: string,
  attachmentName: string,
): number[] {
  const skeleton = setupPosed(data, skin);
  const index = data.findSlot(slotName)?.index ?? -1;
  const slot = skeleton.slots[index];
  const attachment = data.findSkin(skin)?.getAttachment(index, attachmentName);
  if (slot === undefined || !(attachment instanceof ClippingAttachment)) {
    throw new Error(
      `setup clip skin ${JSON.stringify(skin)} slot ${JSON.stringify(slotName)} attachment ${JSON.stringify(attachmentName)} did not resolve`,
    );
  }
  slot.appliedPose.deform.length = 0;
  const polygon = new Array<number>(attachment.worldVerticesLength).fill(0);
  attachment.computeWorldVertices(skeleton, slot, 0, attachment.worldVerticesLength, polygon, 0, 2);
  return polygon;
}

/**
 * Both posers for the skeleton at `skeletonPath` drawn through the atlas at
 * `atlasPath`, with spine-core's parse of it already in hand (`data`) — the
 * choice `loadCandidate` makes, for a caller that loaded the pair itself.
 * `forced` is `--poser`; `core` on an input that cannot carry it is refused by
 * name (`PoserChoiceError`).
 */
export function candidatePosers(
  data: SkeletonData,
  skeletonPath: string,
  atlasPath: string,
  forced: PoserName | undefined,
  /** What builds the core poser: `corePoser` — the suite's `RC02`, `RC43` and `RC44` pass planted or counted copies, and nothing else passes any. */
  make: MakeCorePoser = corePoser,
): PoserChoice {
  return refuseUnchosen(choosePosers(skeletonPath, atlasPath, readFileSync(atlasPath, 'utf8'), forced, () => data, make).choice);
}

/**
 * The posed drawables, in draw order. A hidden clip still masks visible
 * slots. The framing box calls with clipping disabled and reads whole pieces.
 */
export function piecesOf(skeleton: Skeleton, opts?: PoseOptions): Piece[] {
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
  // Resolved against the skeleton as it was posed — its own slots and the skin
  // it was set to — so a name that draws nothing is refused here, where the one
  // application point is, rather than matching no piece in silence.
  const subset = slotSubsetOf(skeleton.data, opts, skeleton.skin?.name);
  return drawPieces(skeleton, { subset, unclipped: opts?.unclipped === true, texture: opts?.texture === true });
}

/** `piecesOf`'s walk over a posed spine-core skeleton, the subset already resolved — the spine poser's `Posed.pieces`. */
function drawPieces(skeleton: Skeleton, draw: DrawOptions): Piece[] {
  const clipper = draw.unclipped ? null : new SkeletonClipping();
  return walkDrawOrder(
    skeleton.drawOrder.appliedPose,
    draw.subset,
    (slot) => pieceOf(skeleton, slot, draw.texture, clipper, draw.regionInfo),
    (slot) => {
      const attachment = slot.appliedPose.attachment;
      return attachment instanceof ClippingAttachment ? attachment : undefined;
    },
    clipper === null ? undefined : {
      start: (slot, attachment) => clipper.clipStart(skeleton, slot, attachment),
      end: (slot) => clipper.clipEnd(slot),
    },
  );
}

/** The runtime's own triangulation of a region's quad — spine-webgl's `QUAD_TRIANGLES`. */
const QUAD_TRIANGLES = [0, 1, 2, 2, 3, 0];

/**
 * One slot's posed drawable, or `null` for an attachment that draws nothing —
 * clipped by `clipper` when a clip is active over it (see `piecesOf`).
 */
function pieceOf(
  skeleton: Skeleton,
  slot: Slot,
  withTexture: boolean,
  clipper: SkeletonClipping | null,
  withRegionInfo = false,
): Piece | null {
  const pose = slot.appliedPose;
  const attachment = pose.attachment;
  if (!attachment) return null;
  const isMesh = attachment instanceof MeshAttachment;
  if (!isMesh && !(attachment instanceof RegionAttachment)) return null;

  const index = attachment.sequence.resolveIndex(pose);
  const region = attachment.sequence.regions[index];
  if (!(region instanceof TextureAtlasRegion)) {
    throw new Error(
      `slot "${slot.data.name}" attachment "${attachment.name}" resolved to no atlas region; ` +
        'the attachment names a region the atlas does not have',
    );
  }
  const tint = tintOf(slot, attachment);
  // The dark colour is the SLOT's alone — an attachment has a `color` and no
  // dark one, so there is nothing to multiply it by. Read off `appliedPose`
  // like the light colour, so an `rgba2` timeline reaches the picture.
  const darkPose = pose.darkColor;
  const dark: [number, number, number] | undefined =
    darkPose === null ? undefined : [darkPose.r, darkPose.g, darkPose.b];
  const common = { tint, dark, slot: slot.data.name, page: region.page.name,
    ...(withRegionInfo && !isMesh ? { regionInfo: { attachment: attachment.name, region: region.name, index: region.index, width: region.width, height: region.height } } : {}),
  };
  const texture = withTexture ? artUvsOf(region, isMesh ? attachment.regionUVs : undefined) : undefined;
  const uvs = attachment.sequence.getUVs(index);

  let piece: Piece;
  let triangles: number[];
  const world = worldVerticesOf(skeleton, slot, attachment);
  if (isMesh) {
    triangles = attachment.triangles;
    piece = { kind: 'mesh', ...common, texture, world, uvs, triangles };
  } else {
    triangles = QUAD_TRIANGLES;
    piece = { kind: 'region', ...common, texture, world, uvs };
  }
  if (clipper === null || !clipper.isClipping()) return piece;
  return clippedPiece(piece, triangles, uvs, clipper, (indices, coordinates) =>
    clipper.clipTrianglesUnpacked(world, 0, indices, indices.length, coordinates, 2),
  );
}

/** Slot colour x attachment colour, straight alpha — what a piece is tinted by and a geometry entry records. */
function tintOf(slot: Slot, attachment: MeshAttachment | RegionAttachment): [number, number, number, number] {
  const colour = slot.appliedPose.color;
  const own = attachment.color;
  return [colour.r * own.r, colour.g * own.g, colour.b * own.b, colour.a * own.a];
}

/**
 * Read whole world vertices for drawing and geometry. Meshes use the current
 * deform and weights; regions use the offsets of the current sequence frame.
 */
function worldVerticesOf(skeleton: Skeleton, slot: Slot, attachment: MeshAttachment | RegionAttachment): number[] {
  if (attachment instanceof MeshAttachment) {
    const world = new Array<number>(attachment.worldVerticesLength).fill(0);
    attachment.computeWorldVertices(skeleton, slot, 0, attachment.worldVerticesLength, world, 0, 2);
    return world;
  }
  const world = new Array<number>(8).fill(0);
  attachment.computeWorldVertices(slot, attachment.getOffsets(slot.appliedPose), world, 0, 2);
  return world;
}

/**
 * Every slot's region or mesh attachment, whole, in the posed draw order — see
 * `Frame.attachments`. No subset and no clip: those are `piecesOf`'s business.
 */
function attachmentsOf(skeleton: Skeleton, identity = false): AttachmentPose[] {
  const out: AttachmentPose[] = [];
  for (const slot of skeleton.drawOrder.appliedPose) {
    const attachment = slot.appliedPose.attachment;
    if (!(attachment instanceof MeshAttachment) && !(attachment instanceof RegionAttachment)) continue;
    const row = {
      slot: slot.data.name,
      attachment: attachment.name,
      vertices: worldVerticesOf(skeleton, slot, attachment),
      color: tintOf(slot, attachment),
    };
    out.push(identity ? identifyAttachment(row, attachment) : row);
  }
  return out;
}
/** Resolve first-seen attachments through one setup pose with no deform. */
function restOf(data: SkeletonData, skin: string | undefined, shown: readonly AttachmentPose[][]): AttachmentRest[] {
  const skeleton = setupPosed(data, skin);
  return restTable(shown, (slotName, attachmentName) => {
    const slotIndex = data.findSlot(slotName)?.index ?? -1;
    const slot = skeleton.slots[slotIndex];
    if (slot === undefined) return undefined;
    const attachment = skeleton.getAttachment(slotIndex, attachmentName);
    if (!(attachment instanceof MeshAttachment || attachment instanceof RegionAttachment)) return undefined;
    slot.appliedPose.deform.length = 0;
    const vertices = worldVerticesOf(skeleton, slot, attachment);
    return attachment instanceof MeshAttachment
      ? {
          slot: slotName,
          attachment: attachmentName,
          kind: 'mesh',
          vertices,
          triangles: Array.from(attachment.triangles),
          hull: attachment.hullLength / 2,
          uvs: Array.from(attachment.regionUVs),
        }
      : { slot: slotName, attachment: attachmentName, kind: 'region', vertices, triangles: [...QUAD_TRIANGLES] };
  });
}

/** The matrices and whole drawable vertices that A10's firstNonFinite reads in order. */
export function posedNumbersOf(skeleton: Skeleton): { bones: WorldTransform[]; drawn: PosedVertices[] } {
  const bones = worldTransformsOf(skeleton.bones);
  const drawn: PosedVertices[] = [];
  for (const slot of skeleton.drawOrder.appliedPose) {
    const attachment = slot.appliedPose.attachment;
    if (!(attachment instanceof MeshAttachment) && !(attachment instanceof RegionAttachment)) continue;
    drawn.push({ slot: slot.data.name, attachment: attachment.name, vertices: worldVerticesOf(skeleton, slot, attachment) });
  }
  return { bones, drawn };
}

/**
 * The skin roster of a parsed Spine file, as the runtime flags it —
 * `unposedBones` over a fresh skeleton's `active` under each skin, so Spine's
 * activation rule is the runtime's and is not restated here. Nothing is posed
 * until a question is asked: the framing asks one (the skin it frames under,
 * `slotsOnUnposedBones`) and the refusal asks one per skin.
 */
export function skinRosterOf(data: SkeletonData): SkinRoster {
  return {
    skins: data.skins.map((k) => k.name),
    unposedUnder: (skin) => {
      const skeleton = skeletonUnderSkin(data, skin);
      return unposedIn(skeleton.bones);
    },
  };
}

// ---------------------------------------------------------------------------
// texture-only substitution — see `substituteTexture`
// ---------------------------------------------------------------------------

/**
 * An atlas's pages and regions as spine-core's `TextureAtlas` reads them, each
 * region mapping the drawing's own coordinates onto its page through the
 * runtime's `MeshAttachment.computeUVs` — the `spine` reader of
 * `textureSubstitutionFromText` (`SubstitutionReader`), which reaches it
 * through the seam. Moved here unchanged from that function's branch (issue
 * #1052): it names the runtime, and that function does not.
 */
function spineSubstitution(atlasText: string): { pages: string[]; regions: Map<string, SubstituteRegion> } {
  return substitutionOf(new TextureAtlas(atlasText), (region, art) => {
    const uvs = new Array<number>(art.length).fill(0);
    MeshAttachment.computeUVs(region, [...art], uvs);
    return uvs;
  });
}

// ---------------------------------------------------------------------------
// the Spine side, registered (issue #1052)
// ---------------------------------------------------------------------------
//
// ⭐ Loading this file is what fills the seam `./render_shared.ts` reads: every
// program that imports it — `cli.ts`, the tools, the selftest — poses an export,
// `--poser spine` and a fallback through spine-core exactly as before, and one
// that never loads it links nothing of the runtime. Functions only: nothing of
// the runtime is touched here, so a runtime that cannot be used is still met
// where a run first needs it (`requireSpineRuntime`).
registerSpinePosing({
  requireRuntime: requireSpineRuntime,
  skeletonData: (skeletonText, atlasText, refuse) => spineSkeletonData(skeletonText, atlasText, refuse),
  facts: (data, atlasText) => spineFacts(data as SkeletonData, atlasText),
  poser: (data) => spinePoser(data as SkeletonData),
  skinRoster: (data) => skinRosterOf(data as SkeletonData),
  atlasPageNames,
  substitution: spineSubstitution,
});
