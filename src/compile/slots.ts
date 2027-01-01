import { CompileError } from '../errors.ts';
import { type CompileResult, type DroppedState, type FaceManifest, type MotionSpec, type FaceManifestPart } from '../types.ts';
import { type RigAttachment, type RigSpec } from '../rig.ts';
import { type DeformSoftMask } from '../deformgen.ts';
import { type BoneTransform } from '../transform.ts';
import { type ModelBone, type ModelSlot, type SkinTable, type SkinTableEntry } from '../model.ts';
import { DEFAULT_SKIN } from './editor-order.ts';
import { resolveLinkedMeshes } from './texture-attachments.ts';
import { meshControlBones, buildMesh, placeRegion } from './manifest-attachments.ts';
import { withStatedName } from './skin-names.ts';
import { type PendingLink, type PendingAlphaClip, type AttachmentContext } from './attachment-context.ts';
import { resolveStageBox, resolveAlphaClips } from './vertex-attachments.ts';
import { type DeformGeometry } from './deform-geometry.ts';
import type { gatherImages } from './image-inventory.ts';
import { resolveSlotSetup } from './slots/setup.ts';
import { collectTurnNarrowing, turnAttachmentKey } from './slots/turn-narrowing.ts';

export { droppedStateReason } from './slots/setup.ts';

interface SlotInputs {
  rig: RigSpec;
  motion: MotionSpec;
  manifest: FaceManifest | null;
  imagesDir: string;
  droppedStates: DroppedState[];
  stageWidth: number | undefined;
  stageHeight: number | undefined;
  inventory: ReturnType<typeof gatherImages>;
  partBySlot: Map<string, FaceManifestPart>;
  bones: ModelBone[];
  transforms: Map<string, BoneTransform>;
  exactFrames: Map<string, BoneTransform>;
  withMotionSource: <T>(fn: () => T) => T;
  buildRigAttachment: (att: RigAttachment, placeholder: string, where: string, ctx: AttachmentContext) => SkinTableEntry;
}

/** Slot and placeholder names are data, even when they name the __proto__ setter. */
function putNamed<T>(table: Record<string, T>, name: string, value: T): void {
  Object.defineProperty(table, name, { value, enumerable: true, writable: true, configurable: true });
}

export function buildSlots(input: SlotInputs) {
  const { rig, motion, manifest, imagesDir, droppedStates, stageWidth, stageHeight, partBySlot,
    bones, transforms, exactFrames, withMotionSource, buildRigAttachment } = input;
  const { images, atlasIn, meshBudget, slotAttachments, rigAttachmentNames, skinNames, skinParts } = input.inventory;
  // -- 4. slots + skins ------------------------------------------------------
  // Draw order IS the slots array order. No separate field,
  // and the rig's array is that order.
  const slots: ModelSlot[] = [];
  // Every attachment is a model record (`SkinTableEntry`); the emitter turns the
  // tables into Spine's at assembly, and `CompiledModel.skins` holds them.
  const skinTables = new Map<string, SkinTable>();
  const tableFor = (skinName: string): SkinTable => {
    let table = skinTables.get(skinName);
    if (!table) {
      table = {};
      skinTables.set(skinName, table);
    }
    return table;
  };
  /** Linked meshes to resolve once every skin exists — see `resolveLinkedMeshes`. */
  const pendingLinks: PendingLink[] = [];
  // 🔑 **A `default` skin is emitted exactly when the spec has one** (issue #801):
  // the rig spec's `skins` carries the key — empty or not — or a manifest part
  // files its states under it (the loop below). Otherwise there is none, which is
  // the shape the editor's own export has: a rig whose art all lives in named
  // skins came back from 4.3.26 with `skins` 3 → 2, the empty `default` gone,
  // and `SkeletonBinary.readSkin` returns null for a default skin with no slots,
  // so the binary half cannot even hold one. The runtime treats the two
  // spellings alike — `SkeletonData.defaultSkin` is null or an empty skin, and
  // `Skeleton.getAttachment` finds nothing in either (`Skeleton.js:335-346`).
  // This line used to create it unconditionally, "even when it is empty", which
  // made every rebuild of such an export differ from it by one skin — a value
  // the spec never stated.
  //
  // Created HERE, before the slot loop, rather than lazily by the first part
  // that fills it, so `skinTables` keeps `default` first whichever of the two
  // put it there, and every refusal that lists the emitted skins lists them in
  // the order it did before.
  const partsFillDefault = rig.slots.some(
    (rigSlot) =>
      partBySlot.has(rigSlot.name) &&
      (slotAttachments.get(rigSlot.name) ?? rigAttachmentNames.get(rigSlot.name) ?? []).length > 0,
  );
  // The stage box (issue #1168): resolved before the slots, so every refusal
  // names the field before any slot is built — and a `default` skin is one it
  // files the box under, so it is created here with the others.
  const stageBox = resolveStageBox(rig, { stageWidth, stageHeight, bones, partBySlot, slotAttachments, rigAttachmentNames });
  if (skinNames.includes(DEFAULT_SKIN) || partsFillDefault || stageBox !== null) tableFor(DEFAULT_SKIN);
  // ...and every skin the rig declares: a skin can carry `bones`/constraint lists
  // with no attachments at all, and a skin that only switches bones on would
  // otherwise never reach the emitted array.
  for (const skinName of skinNames) tableFor(skinName);
  const meshBones = new Set<string>();
  const meshes: CompileResult['meshes'] = [];
  // `skin/slot/attachment` -> per-vertex z, for the attachments that named a
  // depth map. Read at deform-key time; never emitted. See `AttachmentContext`.
  const attachmentDepths = new Map<string, number[] | { z: number[]; geometry: DeformGeometry }>();
  const pendingAlphaClips: PendingAlphaClip[] = [];
  // The same for a `soft` mask's per-vertex level, which a deform envelope's
  // `mask` reads (issue #1413). Never emitted either.
  const attachmentSoftMasks = new Map<string, DeformSoftMask>();
  const attachmentTurnNarrowing = withMotionSource(() => collectTurnNarrowing(motion));

  for (const rigSlot of rig.slots) {
    const part = partBySlot.get(rigSlot.name);
    const boxHere = stageBox !== null && stageBox.slot === rigSlot.name;
    const names = boxHere ? [stageBox.attachment] : (slotAttachments.get(rigSlot.name) ?? rigAttachmentNames.get(rigSlot.name) ?? []);
    // 🔑 A slot nothing fills is EMITTED, empty — it is not dropped (issue #575).
    // A `continue` stood here instead, and what it bought was the format's own
    // silence: the emitted array came back a slot short with no line saying
    // which, and every slot after it moved down one. That index is what a
    // `drawOrder` key's offsets are counted against and what an index-keyed
    // consumer splits on, so the drop is not a smaller file, it is a different
    // rig. Two production exports declaring 53 and 61 slots built green at 51
    // and 57 and read 0.962 / 0.934 against the file they were transcribed from.
    //
    // The shape emitted here is the editor's own: `SkeletonJson`'s slot reader
    // takes `attachment` with a `null` default, so a slot with no `attachment`
    // key is a slot that shows nothing — 34 of the 52 slots in the official
    // `spineboy-pro` export omit the key.
    const empty = names.length === 0;

    const slot = resolveSlotSetup(rigSlot, motion.setup, names, droppedStates, atlasIn !== null);
    slots.push(slot);
    // The stage box is the slot's one attachment, in the `default` skin (issue #1168).
    if (boxHere) {
      const perSlot: Record<string, SkinTableEntry> = {};
      putNamed(perSlot, stageBox.attachment, stageBox.record);
      putNamed(tableFor(DEFAULT_SKIN), rigSlot.name, perSlot);
      continue;
    }
    // ...and nothing below this line has anything to build. An empty entry in a
    // skin's attachment table would be rigc writing a key the editor does not,
    // so the skins array is left exactly as it was before #575 for every slot
    // that IS filled, and gains nothing for one that is not.
    if (empty) continue;

    if (part) {
      const perSlot: Record<string, SkinTableEntry> = {};
      const mesh = part.mesh ? buildMesh(part, manifest!, bones, transforms, exactFrames, rigSlot.bone) : null;
      for (const name of names) {
        const img = images.find((im) => im.region === name);
        if (!img) throw new CompileError(`internal: no image for attachment ${name}`, 'CE_COMPILE_INTERNAL_ATTACHMENT_IMAGE_MISSING');
        if (mesh) {
          // Every state of a mesh slot gets the SAME geometry. That is what makes
          // an attachment swap mid-deform safe: the control bone's pose means the
          // same thing under all of them, so the swap and the deform do not fight.
          putNamed(perSlot, name, { ...mesh.attachment });
          continue;
        }
        putNamed(perSlot, name, placeRegion(part, manifest!, transforms.get(rigSlot.bone)!, img));
      }
      if (mesh) {
        const controls = meshControlBones(part);
        meshBones.add(rigSlot.bone);
        for (const name of controls) meshBones.add(name);
        meshes.push({
          slot: rigSlot.name,
          kind: mesh.kind,
          attachments: names,
          vertices: mesh.attachment.uvs.length / 2,
          triangles: mesh.attachment.triangles.length / 3,
          bones: [rigSlot.bone, ...controls],
        });
      }
      putNamed(tableFor('default'), rigSlot.name, perSlot);
      continue;
    }

    for (const skinName of skinNames) {
      const attachments = skinParts.get(skinName)!.attachments;
      if (!Object.hasOwn(attachments, rigSlot.name)) continue;
      const placeholders = attachments[rigSlot.name];
      const perSlot: Record<string, SkinTableEntry> = {};
      for (const [placeholder, att] of Object.entries(placeholders)) {
        const where = `skin "${skinName}" slot "${rigSlot.name}" attachment "${placeholder}"`;
        const built = buildRigAttachment(att, placeholder, where, {
          images,
          pendingAlphaClips,
          bones,
          transforms,
          exactFrames,
          meshBones,
          meshes,
          slotName: rigSlot.name,
          anchorBone: rigSlot.bone,
          skinName,
          imagesDir,
          depths: attachmentDepths,
          softMasks: attachmentSoftMasks,
          turnNarrowing: attachmentTurnNarrowing.get(turnAttachmentKey(skinName, rigSlot.name, placeholder)),
          slotNames: new Set(rig.slots.map((s) => s.name)),
          atlasRegions: atlasIn === null ? null : atlasIn.byName,
          links: pendingLinks,
        });
        // The name is put on AFTER the builder rather than inside it: six
        // builders write six shapes, the rule is one rule, and a rule that has
        // to be remembered in six places is a rule that will be kept in five.
        // It is the spec's own `name`, or nothing (issue #796).
        putNamed(perSlot, placeholder, withStatedName(built, att));
      }
      putNamed(tableFor(skinName), rigSlot.name, perSlot);
    }
  }
  // Every skin is built, so every `source` can now be looked up — and until this
  // line a linked mesh is the one construct in a rig spec whose name has not been
  // resolved yet.
  resolveLinkedMeshes(pendingLinks, skinTables);
  const alphaClips = resolveAlphaClips(pendingAlphaClips, skinTables, rig, motion);
  // 📐 The implicit budget of 0 is a statement about rigc's own GENERATORS:
  // geometry rigc built is geometry rigc will not ship unmeasured, and
  // `A13_MESH_BUDGET` has nothing to measure a generated mesh against until the
  // rig states a budget out loud. It is not a statement about geometry somebody
  // else drew — `RigInvariants.meshTriangles` says the same thing in words:
  // a number baked in here would be one project's frame time masquerading as a
  // property of the format. So authored meshes count against a budget the rig
  // states out loud, and against nothing when it states none: rigc did not draw
  // them, so leaving them unmeasured is the author's call (issue #44's rule).
  // #277's coverage report splits the same way and lands on the other side of it:
  // both kinds are MEASURED, and only rigc's own output gets a wall.
  //
  // ⚠️ The message has to name the field, because the three doc places a reader
  // checks all read as "you do not need this" and one of them is §3.4's own
  // worked example (issue #274).
  const budgeted = rig.invariants?.meshSlots === undefined ? meshes.filter((m) => m.kind !== 'authored') : meshes;
  if (budgeted.length > meshBudget) {
    throw new CompileError(
      `${budgeted.length} mesh slot(s) emitted but the rig "${rig.name}" allows ${meshBudget}` +
        (rig.invariants?.meshSlots === undefined
          ? ' — a mesh rigc GENERATED counts against `invariants.meshSlots`, and this rig declares none, which is a ' +
            'budget of 0. Add `"invariants": { "meshSlots": ' +
            `${budgeted.length}, "meshTriangles": <triangles one mesh may carry> }\` to the rig spec: geometry rigc ` +
            'built is geometry it will not ship unmeasured, and `A13_MESH_BUDGET` has nothing to measure against ' +
            'until that budget is stated. (Authored geometry is exempt — rigc did not draw it.)'
          : ' — raise `invariants.meshSlots` in the rig spec if that budget is the thing being changed'), 'CE_COMPILE_GENERATED_MESH_SLOT_BUDGET',
    );
  }

  return { slots, skinTables, meshBones, meshes, stageBox, alphaClips, attachmentDepths, attachmentSoftMasks };
}
