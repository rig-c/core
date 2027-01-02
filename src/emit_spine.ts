/**
 * The Spine emitter — the compiled model (`src/model.ts`) written as Spine 4.3
 * skeleton objects (issue #915, step 1b of #380; every structural record since
 * #919, cut 1d; the animations since #921, cut 1e).
 *
 * The model holds values; this file owns the bytes. So every Spine 4.3
 * spelling of a model field lives here and nowhere in the model: a bone's
 * inherit mode is written under `inherit` (4.0/4.1 wrote `transform`, which 4.3
 * loads silently as Normal — `A02`), and its skin-required flag under `skin`; a
 * constraint's and an attachment's kind under `type` (a region's left out); a
 * slot's setup attachment under `attachment`; the physics timeline that names
 * no constraint under the empty name.
 *
 * 🔒 **Key insertion order is part of the byte contract.** `inEditorKeyOrder`
 * (`src/keyorder.ts`) permutes only the keys its row lists; a key the row does
 * not list — a bone's `shearX`, `shearY`, `skin` — keeps the position the
 * constructor gave it, and a kind with no row (a linked mesh, a path
 * attachment, a sequence, the path and slider constraints, an event) keeps the
 * constructor's order whole. So each emitter here inserts keys in exactly the
 * order `compile.ts` inserted them before the model existed, written down in
 * its doc comment, and a reorder here is a byte change on every build that
 * carries the key, which the byte-identity gate (`tools/emit_hashes.ts`) names.
 *
 * ✂️ **Omissions.** The parser defaults `PARSER_DEFAULTS` lists are dropped by
 * `withoutParserDefaults` on the finished skeleton, once, as before. The
 * omissions the constructors used to make INLINE are made here, because the
 * model now holds the value: a slot's `null` setup attachment, a region's `x`,
 * `y`, `rotation` at 0, a physics component at 0 and a parameter at its
 * default (`PHYSICS_PARAMS`), and a linked mesh's own slot, `default` skin and
 * `timelines: true`. Each restates what the parser reads in the key's absence.
 * One omission is not here: a `path` equal to the name, which `attachmentPath`
 * in `compile.ts` still decides (`src/model.ts`, the header's ⚠️).
 *
 * ⭐ **A weighted vertex's bone index is written here and nowhere else** (issue
 * #917). The model binds by name; `emitVertices` writes Spine's run —
 * `boneCount, (boneIndex, x, y, weight) × n` per vertex — with each index the
 * bone's position in the model's bone array, which `emitBones` keeps in order.
 *
 * 🔸 **The editor's name comparator stays in `compile.ts`** and is handed to
 * `emitSkins` (`EditorOrder`) and to `emitAnimations` (`AnimationOrder`): the
 * selftest's scans of the fold read it in that file, and importing it from
 * here would make the two modules import each other. The ORDER is applied
 * here, and so is the refusal that comes with it — a set of animation names
 * the editor could key two ways is refused inside `emitAnimations`, in the
 * words `compile.ts` gives it; the comparator is passed in, not restated.
 *
 * 🧪 Every object this file returns is a fresh one. The parser-default and
 * key-order passes run in place on the finished skeleton, and before issue
 * #919 they reached the region and linked-mesh objects the skin tables held;
 * no object of the model that those passes visit is handed to them — a
 * timeline key included (issue #921): the passes delete a first key's
 * `time: 0` and re-key an ik key's fields in place, and a key handed over by
 * reference would come back out of the model that way.
 */
import { CompileError } from './errors.ts';
import { emitConstraintFields } from './emit_spine/constraint-fields.ts';
import { defineOwnKey } from './emit_spine/records.ts';
import {
  emitAttachmentTimelines, emitDrawOrderKey, emitIkKey, emitKeys, emitTargets,
} from './emit_spine/timeline-keys.ts';
import type { AnimationOrder, EditorOrder, SkeletonHeader, SkeletonOrder, SkeletonSource } from './emit_spine/types.ts';
import { boneIndexOf, emitVertices } from './emit_spine/vertex-runs.ts';
import { inEditorKeyOrder, PHYSICS_PARAMS, UNSTATED_REFERENCE_SCALE, withoutParserDefaults } from './keyorder.ts';
import type {
  CompiledAnimation,
  ModelBone,
  ModelBoundingBoxAttachment,
  ModelClippingAttachment,
  ModelConstraint,
  ModelEvent,
  ModelLinkedMeshAttachment,
  ModelMeshAttachment,
  ModelPathAttachment,
  ModelRegionAttachment,
  ModelSequence,
  ModelSkin,
  ModelSlot,
  ModelVertexAttachment,
  SkinTable,
  SkinTableEntry,
} from './model.ts';
import { EVERY_GLOBAL_PHYSICS } from './motion.ts';
import { RIG_SKIN_CONSTRAINT_KEYS, type RigSkinConstraintKey } from './rig.ts';
import type {
  SpineAnimation,
  SpineAttachment,
  SpineBone,
  SpineBoundingBoxAttachment,
  SpineClippingAttachment,
  SpineConstraint,
  SpineEvent,
  SpineLinkedMeshAttachment,
  SpineMeshAttachment,
  SpinePathAttachment,
  SpineRegionAttachment,
  SpineSequence,
  SpineSkeletonJson,
  SpineSkin,
  SpineSlot,
  SpineTimelineKey,
} from './types.ts';

export type { AnimationOrder, EditorOrder, SkeletonHeader, SkeletonOrder, SkeletonSource };

/**
 * One `SpineBone` per model bone, in the model's order — which is the order a
 * weighted vertex's bone index counts in, so it is never re-sorted.
 *
 * Keys, each only when the model bone carries it: `name, parent, length, x, y,
 * rotation, scaleX, scaleY, shearX, shearY, inherit, skin, color, icon`.
 */
export function emitBones(bones: readonly ModelBone[]): SpineBone[] {
  return bones.map((model) => {
    const bone: SpineBone = { name: model.name };
    if (model.parent !== undefined) bone.parent = model.parent;
    if (model.length !== undefined) bone.length = model.length;
    if (model.x !== undefined) bone.x = model.x;
    if (model.y !== undefined) bone.y = model.y;
    if (model.rotation !== undefined) bone.rotation = model.rotation;
    if (model.scaleX !== undefined) bone.scaleX = model.scaleX;
    if (model.scaleY !== undefined) bone.scaleY = model.scaleY;
    if (model.shearX !== undefined) bone.shearX = model.shearX;
    if (model.shearY !== undefined) bone.shearY = model.shearY;
    if (model.inheritMode !== undefined) bone.inherit = model.inheritMode;
    if (model.skinRequired !== undefined) bone.skin = model.skinRequired;
    if (model.editor?.color !== undefined) bone.color = model.editor.color;
    if (model.editor?.icon !== undefined) bone.icon = model.editor.icon;
    return bone;
  });
}

/**
 * A mesh, keys in the order every mesh builder in `compile.ts` inserted them
 * before the model existed — `buildRigMesh`, `buildGeneratedMesh`,
 * `buildGridAttachment`, `buildSegmentsAttachment`, `buildContourAttachment`
 * and the manifest's `buildMesh` all wrote one order, with `withStatedName`
 * putting `name` ahead of everything:
 *
 *   `name, type, path, color, uvs, triangles, vertices, hull, edges, width, height, sequence`
 *
 * each optional key only when the record carries it. The mesh row of the key
 * order lists `type` … `height`; `name`, `path`, `color` and `sequence` it does
 * not list, so their positions are this constructor's and are bytes.
 */
export function emitMesh(mesh: ModelMeshAttachment, indexOf: (bone: string) => number): SpineMeshAttachment {
  return {
    ...(mesh.name !== undefined ? { name: mesh.name } : {}),
    type: 'mesh',
    ...(mesh.path !== undefined ? { path: mesh.path } : {}),
    ...(mesh.color !== undefined ? { color: mesh.color } : {}),
    uvs: mesh.uvs,
    triangles: mesh.triangles,
    vertices: emitVertices(mesh.vertices, indexOf),
    hull: mesh.hull,
    edges: mesh.edges,
    width: mesh.width,
    height: mesh.height,
    ...(mesh.sequence !== undefined ? { sequence: emitSequenceBlock(mesh.sequence) } : {}),
  };
}

/**
 * A bounding box, keys in `buildRigBoundingBox`'s order after `withStatedName`:
 * `name, type, vertexCount, vertices, color`. The row lists `type`,
 * `vertexCount`, `vertices`; `name` and `color` hold the constructor's places.
 */
export function emitBoundingBox(box: ModelBoundingBoxAttachment, indexOf: (bone: string) => number): SpineBoundingBoxAttachment {
  return {
    ...(box.name !== undefined ? { name: box.name } : {}),
    type: 'boundingbox',
    vertexCount: box.vertexCount,
    vertices: emitVertices(box.vertices, indexOf),
    ...(box.editorColor !== undefined ? { color: box.editorColor } : {}),
  };
}

/**
 * A clipping polygon, keys in `buildRigClipping`'s order after `withStatedName`:
 * `name, type, end, convex, inverse, vertexCount, vertices, color`. The row
 * lists `type`, `end`, `vertexCount`, `vertices`, `color`; `name`, `convex` and
 * `inverse` hold the constructor's places.
 */
export function emitClipping(clip: ModelClippingAttachment, indexOf: (bone: string) => number): SpineClippingAttachment {
  return {
    ...(clip.name !== undefined ? { name: clip.name } : {}),
    type: 'clipping',
    ...(clip.end !== undefined ? { end: clip.end } : {}),
    ...(clip.convex !== undefined ? { convex: clip.convex } : {}),
    ...(clip.inverse !== undefined ? { inverse: clip.inverse } : {}),
    vertexCount: clip.vertexCount,
    vertices: emitVertices(clip.vertices, indexOf),
    ...(clip.editorColor !== undefined ? { color: clip.editorColor } : {}),
  };
}

/**
 * A path, keys in `buildRigPath`'s order after `withStatedName`:
 * `name, type, closed, constantSpeed, vertexCount, vertices, lengths, color`.
 * The key order has no row for a path attachment, so every position here is
 * this constructor's.
 */
export function emitPath(path: ModelPathAttachment, indexOf: (bone: string) => number): SpinePathAttachment {
  return {
    ...(path.name !== undefined ? { name: path.name } : {}),
    type: 'path',
    ...(path.closed !== undefined ? { closed: path.closed } : {}),
    ...(path.constantSpeed !== undefined ? { constantSpeed: path.constantSpeed } : {}),
    vertexCount: path.vertexCount,
    vertices: emitVertices(path.vertices, indexOf),
    lengths: path.lengths,
    ...(path.editorColor !== undefined ? { color: path.editorColor } : {}),
  };
}

/** One model vertex attachment as its Spine 4.3 object. */
export function emitVertexAttachment(att: ModelVertexAttachment, indexOf: (bone: string) => number): SpineAttachment {
  switch (att.kind) {
    case 'mesh':
      return emitMesh(att, indexOf);
    case 'boundingbox':
      return emitBoundingBox(att, indexOf);
    case 'clipping':
      return emitClipping(att, indexOf);
    case 'path':
      return emitPath(att, indexOf);
    default:
      throw new CompileError(
        `internal: unknown vertex attachment kind ${JSON.stringify((att as { kind: unknown }).kind)}`,
        'CE_EMIT_INTERNAL_ATTACHMENT_KIND',
      );
  }
}

/**
 * A `sequence` block, keys in `buildSequence`'s order in `compile.ts`:
 * `count, start, digits, setup`, each optional key only when stated. The key
 * order has no row for a sequence, so the order is this one's. A fresh object
 * every time: the parser-default pass removes `start: 1` and `setup: 0` in
 * place, and it must not reach into the model.
 */
export function emitSequenceBlock(seq: ModelSequence): SpineSequence {
  const out: SpineSequence = { count: seq.count };
  if (seq.start !== undefined) out.start = seq.start;
  if (seq.digits !== undefined) out.digits = seq.digits;
  if (seq.setup !== undefined) out.setup = seq.setup;
  return out;
}

/**
 * A region, keys in the order `buildRigRegion` and `placeRegion` inserted them
 * before the model existed (the two wrote one order; `withStatedName` put
 * `name` ahead of everything):
 *
 *   `name, width, height, path, x, y, rotation, scaleX, scaleY, color, sequence`
 *
 * The region row lists `x, y, scaleX, scaleY, rotation, width, height`; `name`,
 * `path`, `color` and `sequence` hold this constructor's places.
 *
 * ✂️ `x`, `y` and `rotation` are left out at 0 — `placeRegion`'s inline omission,
 * made here for every region. On a rig spec's region that is the parser-default
 * pass's own decision one step early (the region row reads each at 0, and
 * every number here is `f32`'d, which never leaves a `-0`), so no byte moves.
 */
export function emitRegion(region: ModelRegionAttachment): SpineRegionAttachment {
  const out: SpineRegionAttachment = {
    ...(region.name !== undefined ? { name: region.name } : {}),
    width: region.width,
    height: region.height,
  };
  if (region.path !== undefined) out.path = region.path;
  if (region.x !== undefined && region.x !== 0) out.x = region.x;
  if (region.y !== undefined && region.y !== 0) out.y = region.y;
  if (region.rotation !== undefined && region.rotation !== 0) out.rotation = region.rotation;
  if (region.scaleX !== undefined) out.scaleX = region.scaleX;
  if (region.scaleY !== undefined) out.scaleY = region.scaleY;
  if (region.color !== undefined) out.color = region.color;
  if (region.sequence !== undefined) out.sequence = emitSequenceBlock(region.sequence);
  return out;
}

/**
 * A linked mesh, keys in `buildRigLinkedMesh`'s order after `withStatedName`:
 *
 *   `name, type, source, width, height, path, slot, skin, timelines, color, sequence`
 *
 * The key order has no row for a linked mesh, so every position is this one's.
 *
 * ✂️ The link is written only where it differs from the parser's fallback
 * (`SkeletonJson` reads `skin` as the default skin, `slot` as the attachment's
 * own, `timelines` as true): `slot` when it is not `ownSlot`, `skin` when it is
 * not `default`, `timelines` only when false.
 */
export function emitLinkedMesh(link: ModelLinkedMeshAttachment, ownSlot: string): SpineLinkedMeshAttachment {
  const out: SpineLinkedMeshAttachment = {
    ...(link.name !== undefined ? { name: link.name } : {}),
    type: 'linkedmesh',
    source: link.source,
    width: link.width,
    height: link.height,
  };
  if (link.path !== undefined) out.path = link.path;
  if (link.slot !== ownSlot) out.slot = link.slot;
  if (link.skin !== 'default') out.skin = link.skin;
  if (!link.timelines) out.timelines = false;
  if (link.color !== undefined) out.color = link.color;
  if (link.sequence !== undefined) out.sequence = emitSequenceBlock(link.sequence);
  return out;
}

/** One skin-table record as its Spine 4.3 object; `ownSlot` is the slot it is filed under. */
export function emitAttachment(att: SkinTableEntry, ownSlot: string, indexOf: (bone: string) => number): SpineAttachment {
  switch (att.kind) {
    case 'region':
      return emitRegion(att);
    case 'linkedmesh':
      return emitLinkedMesh(att, ownSlot);
    case 'mesh':
    case 'boundingbox':
    case 'clipping':
    case 'path':
      return emitVertexAttachment(att, indexOf);
    default:
      throw new CompileError(
        `internal: slot "${ownSlot}" carries unknown attachment kind ${JSON.stringify((att as { kind: unknown }).kind)}`,
        'CE_EMIT_INTERNAL_ATTACHMENT_KIND',
      );
  }
}

export function emitSkinAttachments(table: SkinTable, indexOf: (bone: string) => number): Record<string, Record<string, SpineAttachment>> {
  // Slot and placeholder names are data, including __proto__.
  const out: Record<string, Record<string, SpineAttachment>> = {};
  for (const [slot, perSlot] of Object.entries(table)) {
    const emitted: Record<string, SpineAttachment> = {};
    for (const [placeholder, entry] of Object.entries(perSlot)) {
      defineOwnKey(emitted, placeholder, emitAttachment(entry, slot, indexOf));
    }
    defineOwnKey(out, slot, emitted);
  }
  return out;
}

/**
 * The `skins` array, in the assembly's order before the model existed: each
 * entry built in the model's (the spec's) order, then `order.skins` over the
 * whole — `default` first, the rest in the editor's order. An entry's keys:
 *
 *   `name, bones, ik, transform, path, physics, slider, attachments`
 *
 * — `readSkeletonData`'s own order; each member list only when non-empty, so a
 * skin that activates nothing is the two-key entry it always was. `attachments`
 * is `emitSkinAttachments` keyed by `order.slotKeys`.
 */
export function emitSkins(skins: readonly ModelSkin[], indexOf: (bone: string) => number, order: EditorOrder): SpineSkin[] {
  return order.skins(
    skins.map((skin): SpineSkin => {
      const members: Partial<Record<'bones' | RigSkinConstraintKey, string[]>> = {};
      if (skin.bones.length) members.bones = skin.bones;
      for (const key of RIG_SKIN_CONSTRAINT_KEYS) if (skin.constraints[key].length) members[key] = skin.constraints[key];
      return { name: skin.name, ...members, attachments: order.slotKeys(emitSkinAttachments(skin.attachments, indexOf)) };
    }),
  );
}

/**
 * The `slots` array, in the model's order — the draw order, which a draw-order
 * key's offsets count in, so it is never re-sorted. Keys in the slot
 * constructor's order: `name, bone, attachment, color, dark, blend`, each only
 * when the model carries it.
 *
 * ✂️ `attachment` is left out when the setup is `null`: `SkeletonJson` reads
 * the key with a `null` default, so a slot with no `attachment` shows nothing,
 * which is the shape the editor exports (34 of the 52 slots of `spineboy-pro`).
 */
export function emitSlots(slots: readonly ModelSlot[]): SpineSlot[] {
  return slots.map((model) => {
    const slot: SpineSlot = { name: model.name, bone: model.bone };
    if (model.setup !== null) slot.attachment = model.setup;
    if (model.color !== undefined) slot.color = model.color;
    if (model.dark !== undefined) slot.dark = model.dark;
    if (model.blend !== undefined) slot.blend = model.blend;
    return slot;
  });
}

/**
 * The `referenceScale` a header stating none is read as, and a physics
 * constraint's parameters with their parser defaults, in the physics table's
 * order. Defined in `src/keyorder.ts` beside the parser's other defaults since
 * issue #1026 — the compiler reads both, and the entry that compiles a model
 * without the emitter reads nothing from this module — and re-exported here
 * under the names they always had.
 */
export { PHYSICS_PARAMS, UNSTATED_REFERENCE_SCALE };
export { boneIndexOf, emitVertices };

/**
 * One constraint as the `constraints[]` entry 4.3 reads: `name, type`, then
 * the kind's fields in `CONSTRAINT_FIELD_ORDER`, each only when the model
 * carries it. A field the list has no place for is refused by name rather than
 * dropped — the model's fields are the builders', so this is the emitter
 * declining to guess a position, not a check an author can reach.
 *
 * ✂️ On a physics constraint a component at 0 and a parameter at its
 * `PHYSICS_PARAMS` default are left out — the table loop's inline omission,
 * made here for both routes. On the rig's route it is the parser-default
 * pass's own decision one step early (`PARSER_DEFAULTS['physics constraint']`
 * holds the same values, and `f32` never leaves a `-0`), so no byte moves.
 */
export function emitConstraint(model: ModelConstraint): SpineConstraint {
  const out: SpineConstraint = { name: model.name, type: model.kind };
  emitConstraintFields(model, out);
  return out;
}

/** The `constraints[]` array, in the model's order: the rig's in declaration order, then the physics table's. */
export function emitConstraints(constraints: readonly ModelConstraint[]): SpineConstraint[] {
  return constraints.map(emitConstraint);
}

/**
 * The `events` map, in the model's (the rig's declared) order, each definition's
 * keys in the order the assembly wrote them: `int, float, string, audio,
 * volume, balance`, each only when declared. The key order has no row for an
 * event, so every position is this one's. The caller writes the map only when
 * it is non-empty.
 */
export function emitEvents(events: ReadonlyMap<string, ModelEvent>): Record<string, SpineEvent> {
  const out: Record<string, SpineEvent> = {};
  for (const [name, def] of events) {
    const entry: SpineEvent = {};
    if (def.int !== undefined) entry.int = def.int;
    if (def.float !== undefined) entry.float = def.float;
    if (def.string !== undefined) entry.string = def.string;
    if (def.audio !== undefined) entry.audio = def.audio;
    if (def.volume !== undefined) entry.volume = def.volume;
    if (def.balance !== undefined) entry.balance = def.balance;
    defineOwnKey(out, name, entry);
  }
  return out;
}

export function emitAnimation(animation: CompiledAnimation, slotIndex: ReadonlyMap<string, number>): SpineAnimation {
  const out: SpineAnimation = {};
  if (animation.slots.size) out.slots = emitTargets(animation.slots);
  if (animation.bones.size) out.bones = emitTargets(animation.bones);
  const { ik, transform, path, physics, slider } = animation.constraints;
  if (ik.size) {
    const emittedIk: Record<string, SpineTimelineKey[]> = {};
    for (const [name, keys] of ik) defineOwnKey(emittedIk, name, keys.map(emitIkKey));
    out.ik = emittedIk;
  }
  if (transform.size) {
    const emittedTransform: Record<string, SpineTimelineKey[]> = {};
    for (const [name, keys] of transform) defineOwnKey(emittedTransform, name, emitKeys(keys));
    out.transform = emittedTransform;
  }
  if (path.size) out.path = emitTargets(path);
  if (physics.size) {
    out.physics = emitTargets(
      physics,
      (target) => (target === EVERY_GLOBAL_PHYSICS ? '' : target),
      'physics timeline',
    );
  }
  if (slider.size) out.slider = emitTargets(slider);
  if (animation.attachments.size) {
    const emittedAttachments: Record<string, Record<string, Record<string, Record<string, SpineTimelineKey[]>>>> = {};
    for (const [skin, bySlot] of animation.attachments) {
      const slots: Record<string, Record<string, Record<string, SpineTimelineKey[]>>> = {};
      for (const [slot, byAttachment] of bySlot) {
        const attachments: Record<string, Record<string, SpineTimelineKey[]>> = {};
        for (const [attachment, timelines] of byAttachment) {
          defineOwnKey(attachments, attachment, emitAttachmentTimelines(timelines));
        }
        defineOwnKey(slots, slot, attachments);
      }
      defineOwnKey(emittedAttachments, skin, slots);
    }
    out.attachments = emittedAttachments;
  }
  if (animation.drawOrder.length) out.drawOrder = animation.drawOrder.map((key) => emitDrawOrderKey(key, slotIndex));
  if (animation.events.length) out.events = emitKeys(animation.events);
  return out;
}

export function emitAnimations(
  animations: ReadonlyMap<string, CompiledAnimation>,
  slots: readonly ModelSlot[],
  order: AnimationOrder,
): Record<string, SpineAnimation> {
  const names = order([...animations.keys()]);
  const slotIndex = new Map<string, number>();
  for (let i = 0; i < slots.length; i++) {
    const name = slots[i].name;
    const prior = slotIndex.get(name);
    if (prior !== undefined) {
      throw new CompileError(
        `internal: slot "${name}" appears at both slots[${prior}] and slots[${i}]`,
        'CE_EMIT_INTERNAL_SLOT_DUPLICATE',
      );
    }
    slotIndex.set(name, i);
  }
  // Define own keys even when an animation is named __proto__, as in the duration table.
  const out: Record<string, SpineAnimation> = {};
  for (const name of names) {
    if (Object.hasOwn(out, name)) {
      throw new CompileError(
        `internal: the animation order returned "${name}" more than once`,
        'CE_EMIT_INTERNAL_ANIMATION_DUPLICATE',
      );
    }
    const animation = animations.get(name);
    if (animation === undefined) {
      throw new CompileError(
        `internal: the animation order named "${name}", which is not in the model (available: ${[...animations.keys()].join(', ') || 'none'})`,
        'CE_EMIT_INTERNAL_ANIMATION_UNKNOWN',
      );
    }
    defineOwnKey(out, name, emitAnimation(animation, slotIndex));
  }
  return out;
}

/**
 * The Spine 4.3 skeleton of a compiled model: the emitter's one entry, and
 * the one object `compile` assembles — `CompileResult.skeleton` is its value.
 *
 * Top-level keys in the order the assembly wrote them before the model
 * existed, each section by its own emitter:
 *
 *   `skeleton, bones, slots, skins, events, animations, constraints`
 *
 * — `events` only when the rig declares one (a conditional spread, so it lands
 * between `skins` and `animations`, where the editor writes it), `constraints`
 * only when the model holds one (assigned after, so it lands last until the
 * key-order pass moves it). The header's keys: `spine, x, y, width, height,
 * fps, referenceScale, images, audio`, the box's four only together.
 *
 * Then, on the finished object and once: `withoutParserDefaults` drops every
 * key at the value the 4.3 parser reads in its absence, and `inEditorKeyOrder`
 * puts every kind's keys in the editor's order (`src/keyorder.ts`). Neither
 * adds, drops or re-values anything the two tables do not list, and neither
 * throws, so a refusal raised here is raised by a section emitter, in the
 * order above.
 *
 * The box (`header.bounds`, issue #907) is written as `compile` computed it,
 * its four fields together or none. `referenceScale` is the model's, written
 * always and dropped by the parser-default pass at 100 — so a rig stating none and a rig stating 100
 * write the same bytes, as they did when the header carried the stated value.
 *
 * What the emitter adds that the model does not hold is `header`
 * (`SkeletonHeader`); what it restates in Spine's words is every section
 * emitter's own doc comment.
 */
export function emitSkeleton(model: SkeletonSource, header: SkeletonHeader, order: SkeletonOrder): SpineSkeletonJson {
  const head: SpineSkeletonJson['skeleton'] = { spine: header.spine };
  if (header.bounds !== null) {
    head.x = header.bounds.x;
    head.y = header.bounds.y;
    head.width = header.bounds.width;
    head.height = header.bounds.height;
  }
  if (header.fps !== undefined) head.fps = header.fps;
  head.referenceScale = model.referenceScale;
  if (header.images !== undefined) head.images = header.images;
  if (header.audio !== undefined) head.audio = header.audio;

  const events = model.events.size > 0 ? emitEvents(model.events) : null;
  // A weighted vertex's bone index is its bone's position in the array
  // `emitBones` writes; the skin tables bind by name and are encoded here.
  const indexOf = boneIndexOf(model.bones);
  const skeleton: SpineSkeletonJson = {
    skeleton: head,
    bones: emitBones(model.bones),
    slots: emitSlots(model.slots),
    skins: emitSkins(model.skins, indexOf, { skins: order.skins, slotKeys: order.slotKeys }),
    ...(events !== null ? { events } : {}),
    animations: emitAnimations(model.animations, model.slots, order.animations),
  };
  if (model.constraints.length) skeleton.constraints = emitConstraints(model.constraints);
  inEditorKeyOrder(withoutParserDefaults(skeleton));
  return skeleton;
}
