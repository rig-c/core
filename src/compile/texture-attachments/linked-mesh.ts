import { f32 } from '../../core/float32.ts';
import { CompileError } from '../../errors.ts';
import { type ModelLinkedMeshAttachment, type SkinTable } from '../../model.ts';
import { type RigLinkedMeshAttachment } from '../../rig.ts';
import { type AttachmentContext, type PendingLink } from '../attachment-context.ts';
import { atlasedImage, attachmentPath } from './atlas-art.ts';
import { buildSequence, sequenceFrames, sequenceFrameSize } from './sequence.ts';

/**
 * A mesh that borrows another mesh's geometry. `type: "linkedmesh"`, or
 * `type: "mesh"` carrying `source` — one parser branch, one builder.
 *
 * 🚨 **Everything this refuses, the parser reads in silence**, which is the whole
 * reason the refusals exist. Measured on forged skeletons through spine-core
 * 4.3.13:
 *
 *   - Geometry beside `source`: the branch returns at `:586`, BEFORE
 *     `readVertices`. A link declaring 5 uvs, 3 triangles, `hull: 5` and
 *     `edges: [0, 2]` beside a 4-vertex source loaded with the source's 8-long
 *     `worldVerticesLength`, 6 triangles, `hullLength` 8 and 10 edges. Nothing
 *     the author wrote was read and nothing said so.
 *   - A chain — a link whose source is itself a link — resolves in the order
 *     `linkedMeshes` was FILLED, which is the order the skins' JSON keys are
 *     iterated in. Source-first, the chained link loaded the full geometry; with
 *     the two keys swapped in the same file it loaded `worldVerticesLength` 0,
 *     0 triangles, 0 bones and a 0x0 size, silently. A construct whose meaning
 *     depends on key order is a construct rigc will not write.
 *   - A link to itself is that chain at length one, and loads the same nothing.
 *
 * What is NOT refused here is `source` naming something in a skin or a slot this
 * builder has not reached yet: that is `resolveLinkedMeshes`' job, and doing it
 * here would refuse a correct rig on declaration order — the very thing the
 * chain measurement above condemns.
 */
export function buildRigLinkedMesh(
  att: RigLinkedMeshAttachment,
  placeholder: string,
  where: string,
  ctx: AttachmentContext,
): ModelLinkedMeshAttachment {
  // The mesh keys the parser does not reach on this branch. Named one by one,
  // because "remove what does not belong" is not an instruction an author can
  // act on and the remedy for each of these is the same single sentence.
  const geometry = (['uvs', 'triangles', 'vertices', 'weights', 'boneIndexing', 'hull', 'edges', 'generator'] as const)
    .filter((key) => att[key] !== undefined);
  if (geometry.length > 0) {
    throw new CompileError(
      `${where}: a linked mesh states ${geometry.map((k) => JSON.stringify(k)).join(', ')}, and a linked mesh has ` +
        'no geometry of its own — it draws the geometry of the attachment "source" names. The parser returns from ' +
        'the `source` branch before `readVertices` (`SkeletonJson.ts:582-586`), so these keys are read by nothing ' +
        "at all: a link declaring 5 uvs beside a 4-vertex source loads the SOURCE's 4 vertices and says nothing. " +
        `Remove ${geometry.length === 1 ? 'it' : 'them'}, or remove "source" and author this as a mesh of its own.`, 'CE_COMPILE_LINKED_MESH_GEOMETRY_IGNORED',
    );
  }
  const source = att.source;
  if (typeof source !== 'string' || source.length === 0) {
    throw new CompileError(
      `${where}: a linked mesh needs "source" — the PLACEHOLDER of the mesh whose geometry it draws (the key that ` +
        `attachment is filed under in its skin, not its "name"), and this one states ${JSON.stringify(source) ?? String(source)}. ` +
        '"source" is what MAKES a mesh linked: `getValue(map, "source", null)` is falsy-tested ' +
        '(`SkeletonJson.ts:582`), so an absent or empty one is read as an ordinary mesh, whose `uvs` this ' +
        'attachment does not have — the parser dereferences `map.uvs.length` and throws.', 'CE_COMPILE_LINKED_MESH_SOURCE_MISSING',
    );
  }
  if (att.slot !== undefined && !ctx.slotNames.has(att.slot)) {
    throw new CompileError(
      `${where}: "slot" is ${JSON.stringify(att.slot)}, which the rig does not declare as a slot. It names where ` +
        'the source lives and is resolved through `skeletonData.findSlot` (`SkeletonJson.ts:575`), which throws ' +
        `\`Source mesh slot not found\` on a miss. The rig's slots are ${[...ctx.slotNames].sort().map((s) => JSON.stringify(s)).join(', ')}. ` +
        "Leave it out and the source is looked for in this attachment's own slot, which is the parser's default.", 'CE_COMPILE_LINKED_MESH_SLOT_UNKNOWN',
    );
  }
  ctx.links.push({
    where,
    skin: att.skin ?? 'default',
    slot: att.slot ?? ctx.slotName,
    source,
    skinStated: att.skin !== undefined,
    slotStated: att.slot !== undefined,
  });
  // The art side is a mesh's, unchanged: a link draws its OWN region, which is
  // the reason the type exists — one triangulation, one outfit's pixels each.
  const img = att.image === undefined ? undefined : atlasedImage(att.image, where, ctx);
  const seqSize = att.sequence === undefined ? null : sequenceFrameSize(sequenceFrames(att, placeholder, where, ctx), att, where);
  const width = seqSize !== null ? seqSize.width : (att.width ?? img?.width);
  const height = seqSize !== null ? seqSize.height : (att.height ?? img?.height);
  if (width === undefined || height === undefined) {
    throw new CompileError(
      `${where}: a linked mesh needs width and height — give them, or give an "image" and rigc will measure the PNG`, 'CE_COMPILE_LINKED_MESH_SIZE_MISSING',
    );
  }
  // The link in full — skin, slot and `timelines` as the parser resolves them.
  // Writing each only where it differs from the parser's own default (a
  // `timelines: true` or a `skin` of "default" would be a byte the editor's own
  // export does not carry) is the emitter's (`emitLinkedMesh`).
  const out: ModelLinkedMeshAttachment = {
    kind: 'linkedmesh',
    source,
    skin: att.skin ?? 'default',
    slot: att.slot ?? ctx.slotName,
    timelines: att.timelines !== false,
    width: f32(width),
    height: f32(height),
  };
  const path = attachmentPath(att, placeholder);
  if (path !== undefined) out.path = path;
  if (att.color !== undefined) out.color = att.color;
  if (att.sequence !== undefined) out.sequence = buildSequence(att.sequence);
  // 🚫 NOT registered in `ctx.meshes`, and that is a decision rather than an
  // omission. `meshKinds` is keyed by SLOT and the commonest linked mesh shares
  // its source's slot from another skin, so an entry here would overwrite the
  // source's own `ring`/`ribbon`/`contour` kind and silence `A21_MESH_RIM_PINNED`
  // on the mesh rigc actually built — a gate turned off by a feature, which is
  // the failure mode issue #44 is about, pointed the other way. The validator
  // tells a link apart from the ARTIFACT instead — off the file's own `source`
  // keys, joined to the loaded attachment by (skin, slot, placeholder) — which
  // is the archetype rule's own words: an assertion reads the rig, never a name.
  return out;
}

/**
 * Resolve every `source` against the skins that were built, and refuse a miss by
 * name.
 *
 * Three of the four refusals are one per throw the runtime would have made
 * (`SkeletonJson.js:427-436`) — `Skin not found`, `Source mesh slot not found`,
 * `Source mesh not found`. Those are thrown `Error`s, so left to the round trip
 * they arrive as `A00_ROUNDTRIP_PARSE`'s report of the runtime's sentence, which
 * names neither the attachment that asked nor the skin and slot it searched. The
 * fourth has no runtime throw behind it at all: a source that is not a mesh is
 * read field by field off whatever was found, and `undefined` is not an error.
 */
export function resolveLinkedMeshes(
  links: readonly PendingLink[],
  tables: ReadonlyMap<string, SkinTable>,
): void {
  const skinNames = [...tables.keys()];
  for (const link of links) {
    // ⚠️ An omitted `skin` can miss here too since issue #801: rigc emits a
    // `default` skin only when the spec has one, and the parser's default for a
    // link is `skeletonData.defaultSkin`, which is then null — the runtime reads
    // `getAttachment` off it and throws a `TypeError` naming neither. So the
    // omitted case is said separately, because "the skin is default" would be a
    // sentence about a value nobody wrote.
    const table = tables.get(link.skin);
    if (table === undefined && !link.skinStated) {
      throw new CompileError(
        `${link.where}: no "skin" is stated, so the parser looks for the source "${link.source}" in the default ` +
          `skin — and this rig declares no default skin. The rig's skins are ${skinNames.map((s) => JSON.stringify(s)).join(', ')}. ` +
          'State the skin the source is filed under. Left to the round trip this is a `TypeError` off the null ' +
          '`SkeletonData.defaultSkin`, which names neither this attachment nor where it was looking.', 'CE_COMPILE_LINKED_MESH_DEFAULT_SKIN_MISSING',
      );
    }
    if (table === undefined) {
      throw new CompileError(
        `${link.where}: "skin" is ${JSON.stringify(link.skin)}, and the rig declares no such skin. The rig's skins ` +
          `are ${skinNames.map((s) => JSON.stringify(s)).join(', ')}. ` +
          "Left to the round trip this is the runtime's `Skin not found`, which names neither this attachment nor " +
          'where it was looking.', 'CE_COMPILE_LINKED_MESH_SKIN_UNKNOWN',
      );
    }
    const slot = Object.hasOwn(table, link.slot) ? table[link.slot] : undefined;
    const held = slot === undefined ? [] : Object.keys(slot).sort();
    const found = slot !== undefined && Object.hasOwn(slot, link.source) ? slot[link.source] : undefined;
    if (found === undefined) {
      throw new CompileError(
        `${link.where}: "source" is ${JSON.stringify(link.source)}, and skin ${JSON.stringify(link.skin)}` +
          `${link.skinStated ? '' : ' (the default skin, because no "skin" was stated — never the skin this attachment is written in)'}` +
          ` slot ${JSON.stringify(link.slot)}${link.slotStated ? '' : ' (this attachment\'s own slot, because no "slot" was stated)'} ` +
          `holds ${held.length === 0 ? 'no attachment at all' : `${held.length}: ${held.map((k) => JSON.stringify(k)).join(', ')}`}. ` +
          '"source" is the PLACEHOLDER the source is filed under — `skin.getAttachment(slotIndex, source)` ' +
          "(`SkeletonJson.ts:433`), whose table is keyed by the JSON key, not by the attachment's `name`. " +
          "Left to the round trip this is the runtime's `Source mesh not found`.", 'CE_COMPILE_LINKED_MESH_SOURCE_UNKNOWN',
      );
    }
    const type = found.kind;
    if (type === 'linkedmesh') {
      throw new CompileError(
        `${link.where}: "source" is ${JSON.stringify(link.source)}, which is itself a linked mesh, and a chain of ` +
          'them is refused. Measured through spine-core: the runtime resolves links in the order they were read, ' +
          "so a link whose source is a link loads the source's geometry when the source comes first in the file " +
          'and loads NOTHING — `worldVerticesLength` 0, 0 triangles, a 0x0 size — when the two are swapped, in ' +
          'silence either way. Point "source" at the mesh itself.', 'CE_COMPILE_LINKED_MESH_SOURCE_IS_LINK',
      );
    }
    if (type !== 'mesh') {
      throw new CompileError(
        `${link.where}: "source" is ${JSON.stringify(link.source)}, which is a ${JSON.stringify(type)} attachment ` +
          "and not a mesh. A linked mesh takes another MESH's `uvs`, `triangles`, `vertices`, `hull` and `edges` " +
          '(`MeshAttachment.setSourceMesh`); the runtime casts whatever it finds and reads those fields off it, ' +
          'which on any other type is `undefined` and no error.', 'CE_COMPILE_LINKED_MESH_SOURCE_NOT_MESH',
      );
    }
  }
}
