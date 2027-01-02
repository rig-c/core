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
import { corePoser } from './render_core.ts';
import { type PosedVertices, type WorldTransform } from './nonfinite.ts';
import {
  atlasPagePath,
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
import { substitutionOf } from './render/atlas-substitution.ts';
import { walkDrawOrder } from './render/draw-order.ts';
import { checkMeshGeometry, checkMeshTriangles } from './render/mesh-input.ts';
import { assemblePiece, assertNoSkinOnPosed, collectAttachments, collectDrawnVertices, posedChannelsOf } from './render/piece-assembly.ts';
import { applyEnvironment, snapshotsOf, steppedPhysicsOf, unposedIn, worldTransformsOf } from './render/pose-readings.ts';
import { requireClipAttachment, restEntryOf, restTable } from './render/rest-table.ts';
import { factsFromData, requireSkinNamed, skinRosterFromData, subsetFromData } from './render/skeleton-facts.ts';
import { POSING_RUNTIME_TAIL, registerSpinePosing, SpineRuntimeError, spineRuntimeSentence } from './spine_side.ts';

export * from './render/shared-exports.ts';
export { SpineRuntimeError };

/** Resolve the draw subset against the slot names and art available under a skin. */
export function slotSubsetOf(
  data: SkeletonData,
  opts: Pick<PoseOptions, 'slots' | 'hidden'> | undefined,
  skin: string | undefined,
): SlotSubset | undefined {
  return subsetFromData(data, opts, skin);
}

function skeletonUnderSkin(data: SkeletonData, skin: string | undefined): Skeleton {
  const skeleton = new Skeleton(data);
  if (skin === undefined) return skeleton;
  skeleton.setSkin(requireSkinNamed(skin, data.findSkin(skin), data.skins));
  return skeleton;
}

/** Every bone's world transform in declaration order, inactive branches zeroed. */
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

/** The facts as spine-core loaded them; `atlasText` is the atlas it was loaded through. */
export function spineFacts(data: SkeletonData, atlasText: string | null): SkeletonFacts {
  return factsFromData(data, atlasText);
}

/** Touch the runtime once before parsing through it, and refuse by name when it cannot be used. */
function requireSpineRuntime(label: string, why: string): void {
  try {
    // A property read on the class the load starts from: no runtime code runs, and a runtime that cannot be used throws here.
    void TextureAtlas.prototype;
  } catch (err) {
    // The sentence an entry that registered no Spine side is refused in too (`./spine_side.ts`), with the runtime's own words as the reason.
    throw new SpineRuntimeError(spineRuntimeSentence(label, why, (err as Error).message, POSING_RUNTIME_TAIL));
  }
}

/** Give each populated slot an own-key dictionary before Spine stores its first attachment. */
function skeletonReader(atlas: TextureAtlas): SkeletonJson {
  const reader = new SkeletonJson(new AtlasAttachmentLoader(atlas));
  const readAttachment = reader.readAttachment.bind(reader);
  reader.readAttachment = (map: unknown, skin, slotIndex, placeholder, data) => {
    if (map !== null && typeof map === 'object') {
      checkMeshGeometry(map, skin.name, data.slots[slotIndex].name, placeholder, data.bones.length);
    }
    const attachment = readAttachment(map, skin, slotIndex, placeholder, data);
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
      state.setAnimation(0, name, loop === true);
      skeleton.setupPose();
      const posed = spinePosed(skeleton);
      walkAnimation(count, timingAt, {
        advanceTrack: (delta) => state.update(delta),
        applyFrame: (index) => {
          state.apply(skeleton);
          applyEnvironment(skeleton, environment?.(index));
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

function spinePosed(skeleton: Skeleton): Posed {
  return {
    pieces: (draw) => drawPieces(skeleton, draw),
    bones: () => boneSnapshots(skeleton),
    attachments: (identity) =>
      collectAttachments(skeleton.drawOrder.appliedPose, identity === true, {
        asDrawable: (a) => (a instanceof MeshAttachment || a instanceof RegionAttachment ? a : null),
        worldVertices: (slot, a) => worldVerticesOf(skeleton, slot as Slot, a),
      }),
    physics: () => steppedPhysicsOf(skeleton.time, skeleton.physics),
    channels: () => {
      const sliders = skeleton.constraints
        .filter((c): c is Slider => c instanceof Slider && c.active && c.appliedPose.mix !== 0 && (c.bone === null || c.bone.active))
        .map((c) => ({ name: c.data.name, time: c.appliedPose.time }));
      return posedChannelsOf(skeleton.bones, sliders, skeleton.slots, (a) => (a instanceof MeshAttachment ? a : null));
    },
  };
}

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
  const found = data.findSkin(skin)?.getAttachment(index, attachmentName);
  const attachment = requireClipAttachment(skin, slotName, attachmentName, slot, found instanceof ClippingAttachment ? found : null);
  slot.appliedPose.deform.length = 0;
  const polygon = new Array<number>(attachment.worldVerticesLength).fill(0);
  attachment.computeWorldVertices(skeleton, slot, 0, attachment.worldVerticesLength, polygon, 0, 2);
  return polygon;
}

/** Both posers for a skeleton/atlas pair with spine-core's parse already in hand. */
export function candidatePosers(
  data: SkeletonData,
  skeletonPath: string,
  atlasPath: string,
  forced: PoserName | undefined,
  make: MakeCorePoser = corePoser,
): PoserChoice {
  return refuseUnchosen(choosePosers(skeletonPath, atlasPath, readFileSync(atlasPath, 'utf8'), forced, () => data, make).choice);
}

/** The posed drawables, in draw order. */
export function piecesOf(skeleton: Skeleton, opts?: PoseOptions): Piece[] {
  assertNoSkinOnPosed(opts);
  const subset = slotSubsetOf(skeleton.data, opts, skeleton.skin?.name);
  return drawPieces(skeleton, { subset, unclipped: opts?.unclipped === true, texture: opts?.texture === true });
}

function drawPieces(skeleton: Skeleton, draw: DrawOptions): Piece[] {
  const clipper = draw.unclipped ? null : new SkeletonClipping();
  return walkDrawOrder(
    skeleton.drawOrder.appliedPose,
    draw.subset,
    (slot) =>
      assemblePiece(slot, draw.texture, clipper, draw.regionInfo === true, {
        asMesh: (a) => (a instanceof MeshAttachment ? a : null),
        asRegion: (a) => (a instanceof RegionAttachment ? a : null),
        isAtlasRegion: (r): r is TextureAtlasRegion => r instanceof TextureAtlasRegion,
        worldVertices: (s, a) => worldVerticesOf(skeleton, s as Slot, a),
      }),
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
    return restEntryOf(slotName, attachmentName, vertices, attachment instanceof MeshAttachment ? attachment : null);
  });
}

/** The matrices and whole drawable vertices that A10's firstNonFinite reads in order. */
export function posedNumbersOf(skeleton: Skeleton): { bones: WorldTransform[]; drawn: PosedVertices[] } {
  const bones = worldTransformsOf(skeleton.bones);
  const drawn = collectDrawnVertices(skeleton.drawOrder.appliedPose, {
    asDrawable: (a) => (a instanceof MeshAttachment || a instanceof RegionAttachment ? a : null),
    worldVertices: (slot, a) => worldVerticesOf(skeleton, slot as Slot, a),
  });
  return { bones, drawn };
}

/** The skin roster of a parsed Spine file, as the runtime flags it. */
export function skinRosterOf(data: SkeletonData): SkinRoster {
  return skinRosterFromData(data.skins, (skin) => unposedIn(skeletonUnderSkin(data, skin).bones));
}

function spineSubstitution(atlasText: string): { pages: string[]; regions: Map<string, SubstituteRegion> } {
  return substitutionOf(new TextureAtlas(atlasText), (region, art) => {
    const uvs = new Array<number>(art.length).fill(0);
    MeshAttachment.computeUVs(region, [...art], uvs);
    return uvs;
  });
}

registerSpinePosing({
  requireRuntime: requireSpineRuntime,
  skeletonData: (skeletonText, atlasText, refuse) => spineSkeletonData(skeletonText, atlasText, refuse),
  facts: (data, atlasText) => spineFacts(data as SkeletonData, atlasText),
  poser: (data) => spinePoser(data as SkeletonData),
  skinRoster: (data) => skinRosterOf(data as SkeletonData),
  atlasPageNames,
  substitution: spineSubstitution,
});
