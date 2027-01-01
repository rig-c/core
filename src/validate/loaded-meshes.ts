import type { LoadedData } from './loaded-types.ts';
import type { Json } from '../assertions/values.ts';
import type { MeshEntry as MeshAttachmentEntry, MeshFacts } from '../assertions/facts/mesh_attachments.ts';
import type { LinkEntry, LinkFacts } from '../assertions/facts/linked_meshes.ts';
import { rawLinkedMeshes } from './attachments.ts';
import { linkGeometryFinding } from './geometry-findings.ts';

interface Mesh extends Pick<MeshAttachmentEntry, 'name' | 'triangles' | 'worldVerticesLength' | 'hullLength' | 'width' | 'height'> {
  bones: ArrayLike<number> | null;
  vertices: ArrayLike<number>;
  regionUVs: ArrayLike<number>;
}
type ReadMesh = (attachment: object) => Mesh | null;

/**
 * The runtime's supply of `MeshFacts` (issue #1025, cut 4c-2): every mesh
 * attachment of every loaded skin, in `getAttachments()`'s walk — the walk
 * the prelude makes for its own lists — with the geometry and the weights
 * spine-core holds (`meshWeightsOf` decodes the run), each mesh's link as the
 * FILE spells it (`rawLinkedMeshes`, joined by skin, slot and placeholder, the
 * parser's own key), and the findings of the clauses that stayed here
 * because their subject is the encoding:
 *
 * - `A04`: a weighted run whose length is not a multiple of three, and an
 *   unweighted array of another length than the `uvs` — the flat run's own
 *   coherence, which a document stating the weighted form outright cannot
 *   spell. [measured] neither is reachable through spine-core's parser (it
 *   reads three numbers per binding, and decides weighted by that very length
 *   comparison), so neither has a mutant; they are kept as the round trip's
 *   statement of what it read, not moved to a side with no run to read.
 * - `A20`: a binding's index past the bone array. The document names a
 *   binding's bone; the index is the emitter's (`emitVertices`).
 */
export function spineMeshFacts(data: LoadedData, raw: Json | null, meshOf: ReadMesh): MeshFacts {
  const rawLinks = rawLinkedMeshes(raw);
  const meshes: MeshAttachmentEntry[] = [];
  for (const skin of data.skins) {
    for (const entry of skin.getAttachments()) {
      const att = meshOf(entry.attachment);
      if (!att) continue;
      const slot = data.slots[entry.slotIndex];
      const link = rawLinks.get(`${skin.name}\u0000${slot.name}\u0000${entry.placeholder}`);
      const weights = att.bones
        ? meshWeightsOf(att).map((vertex, i) =>
            vertex.map(({ bone, weight }) => ({
              bone,
              weight,
              ...(bone >= 0 && bone < data.bones.length ? {} : { encoding: `mesh "${att.name}" vertex ${i} references bone index ${bone}` }),
            })),
          )
        : null;
      const encoding: string[] = [];
      // Weighted vs unweighted is decided by a length comparison alone — a
      // coincidental match reads weight data as coordinates.
      const weighted = !!att.bones;
      if (weighted && att.vertices.length % 3 !== 0) encoding.push(`mesh "${att.name}" weighted vertex run is not a multiple of 3`);
      if (!weighted && att.vertices.length !== att.worldVerticesLength) encoding.push(`mesh "${att.name}" unweighted vertices disagree with uvs`);
      meshes.push({
        name: att.name,
        skin: skin.name,
        slot: slot.name,
        slotBone: slot.boneData.name,
        placeholder: entry.placeholder,
        link: link === undefined ? null : { source: link.source },
        triangles: att.triangles ?? [],
        worldVerticesLength: att.worldVerticesLength,
        regionUVs: Array.from(att.regionUVs ?? []),
        hullLength: att.hullLength,
        width: att.width,
        height: att.height,
        weights,
        encoding,
      });
    }
  }
  return { bones: data.bones.map((b) => b.name), meshes };
}

/**
 * The runtime's supply of `LinkFacts` (issue #1025, cut 4c-2): every link the
 * FILE declares (`rawLinkedMeshes`), and — the clause that stayed here,
 * because a link record holds no geometry field and so the subject exists
 * only in the Spine text — the finding about each link that states geometry
 * of its own, with what the runtime made of it (the loaded attachment joined
 * by skin, slot and placeholder, the parser's own key).
 */
export function spineLinkFacts(data: LoadedData, raw: Json | null, meshOf: ReadMesh): LinkFacts {
  const rawLinks = rawLinkedMeshes(raw);
  /**
   * The pairing the other way round — join key -> the attachment the loader
   * produced for it. A link whose region is missing loads as `null` and is in
   * no skin at all (`A08` names that), so its join key is absent here while
   * the file still declares it.
   */
  const loadedLinks = new Map<string, Mesh>();
  for (const skin of data.skins) {
    for (const entry of skin.getAttachments()) {
      const mesh = meshOf(entry.attachment);
      if (!mesh) continue;
      const join = `${skin.name}\u0000${data.slots[entry.slotIndex].name}\u0000${entry.placeholder}`;
      if (rawLinks.has(join)) loadedLinks.set(join, mesh);
    }
  }
  const links: LinkEntry[] = [];
  for (const [join, link] of rawLinks) {
    const [skinName, slotName, placeholder] = join.split('\u0000');
    links.push({ skin: skinName, slot: slotName, placeholder, source: link.source, encoding: link.geometry.length === 0 ? [] : [linkGeometryFinding(join, link, loadedLinks.get(join))] });
  }
  return { links };
}

/**
 * Decode a weighted mesh's `vertices` run into per-vertex (boneIndex, weight).
 *
 * The encoding carries no marker at all — weighted versus unweighted is decided
 * by a length comparison — so every assertion that talks
 * about weights has to walk the run itself.
 */
function meshWeightsOf(mesh: Mesh): Array<Array<{ bone: number; weight: number }>> {
  const out: Array<Array<{ bone: number; weight: number }>> = [];
  if (!mesh.bones) return out;
  let bi = 0;
  let vi = 0;
  while (bi < mesh.bones.length) {
    const boneCount = mesh.bones[bi++];
    const vertex: Array<{ bone: number; weight: number }> = [];
    for (let n = 0; n < boneCount; n++, bi++, vi += 3) {
      vertex.push({ bone: mesh.bones[bi], weight: mesh.vertices[vi + 2] });
    }
    out.push(vertex);
  }
  return out;
}
