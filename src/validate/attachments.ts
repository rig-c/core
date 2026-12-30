import { isObj, type Json } from '../assertions/values.ts';

/**
 * The mesh keys the `source` branch never reaches — the geometry a linked mesh
 * may state and nothing reads (issue #710).
 *
 * Derived from the branch rather than chosen. `readAttachment` returns at
 * `SkeletonJson.js:586` as soon as `source` is truthy, and everything below that
 * return reads `map.uvs` (twice: as the length handed to `readVertices` and as
 * `regionUVs`), `map.triangles`, `map.edges` and `map.hull`. `vertices` is on the
 * list because `readVertices` reads `map.vertices` and nothing else (`:654`), so
 * it goes unread with the call that would have read it.
 *
 * ⚠️ `width` and `height` are NOT on this list, although `setSourceMesh`
 * overwrites both with the source's (`MeshAttachment.js:102-103`). The branch
 * reads them at `:569-570`, the format carries them on a link and rigc emits
 * them (#691). A key the parser reads is not a key the parser ignores, whatever
 * a later pass does with the value.
 */
const LINKED_MESH_UNREAD_KEYS = ['uvs', 'triangles', 'vertices', 'hull', 'edges'] as const;

/** One linked mesh as the FILE spells it, before the loader has resolved anything. */
export interface RawLinkedMesh {
  /** The placeholder of the mesh whose geometry this attachment draws. */
  source: string;
  /**
   * The `skin` the entry states, or `undefined` for the parser's default — which
   * is the DEFAULT skin and never the skin the link is written in (`:429`).
   */
  skin?: string;
  /** The `slot` the entry states, or `undefined` for the parser's default: this attachment's own slot (`:573-579`). */
  slot?: string;
  /** Which of `LINKED_MESH_UNREAD_KEYS` this entry states, in that order. */
  geometry: string[];
  /**
   * How big a mesh those keys describe — `uvs.length / 2` and
   * `triangles.length / 3` — when the entry states them as arrays.
   *
   * Read so that the failure can put the shape the author wrote beside the shape
   * the runtime draws. `undefined` where the file states the key as something
   * other than an array, which is a file this rule refuses for the key rather
   * than for its length.
   */
  statedVertices?: number;
  statedTriangles?: number;
}

/**
 * `"<skin>\0<slot>\0<placeholder>" -> source` for every linked mesh the raw
 * skeleton declares, with what the file says about each one (issues #691, #710).
 *
 * 🔑 The format decides it, and not by `type`: `type: "mesh"` and
 * `type: "linkedmesh"` share one branch of the reader and a truthy `source` is
 * what decides between them (`SkeletonJson.js:568-569`, `:582`). An empty
 * `source` is falsy there, so it is not a link here either — that map is read
 * as an ordinary mesh, which is exactly what the runtime does with it.
 */
export function rawLinkedMeshes(raw: unknown): Map<string, RawLinkedMesh> {
  const links = new Map<string, RawLinkedMesh>();
  if (!isObj(raw) || !Array.isArray(raw.skins)) return links;
  for (const skin of raw.skins as unknown[]) {
    if (!isObj(skin) || !isObj(skin.attachments)) continue;
    const skinName = typeof skin.name === 'string' ? skin.name : '(unnamed)';
    for (const [slot, entries] of Object.entries(skin.attachments)) {
      if (!isObj(entries)) continue;
      for (const [placeholder, entry] of Object.entries(entries)) {
        if (!isObj(entry)) continue;
        const type = entry.type === undefined ? 'region' : entry.type;
        if (type !== 'mesh' && type !== 'linkedmesh') continue;
        const source = entry.source;
        if (typeof source !== 'string' || source.length === 0) continue;
        links.set(`${skinName}\u0000${slot}\u0000${placeholder}`, {
          source,
          skin: typeof entry.skin === 'string' ? entry.skin : undefined,
          slot: typeof entry.slot === 'string' ? entry.slot : undefined,
          geometry: LINKED_MESH_UNREAD_KEYS.filter((key) => entry[key] !== undefined),
          statedVertices: Array.isArray(entry.uvs) ? entry.uvs.length / 2 : undefined,
          statedTriangles: Array.isArray(entry.triangles) ? entry.triangles.length / 3 : undefined,
        });
      }
    }
  }
  return links;
}

/**
 * How long the array a deform key edits is, read off one raw attachment — or
 * `null` when the file does not say.
 *
 * The rule is `readVertices`' own: the attachment's `vertices` is coordinates
 * when its length equals `worldVerticesLength`, and a weight run otherwise. A
 * deform array is therefore one `x, y` pair per **vertex** in the first case and
 * one per **bone influence** (`vertices.length / 3`) in the second — the same
 * count with two different meanings, which is exactly why this measures rather
 * than assumes.
 *
 * `null` for the two shapes that cannot be measured from this object alone: a
 * type with no vertices at all (nothing to deform, and the parser throws on it),
 * and a `linkedmesh`, whose geometry belongs to another attachment.
 */
export function deformArrayLength(att: Json): number | null {
  const type = typeof att.type === 'string' ? att.type : 'region';
  let worldVerticesLength: number;
  if (type === 'mesh') {
    if (!Array.isArray(att.uvs)) return null;
    worldVerticesLength = att.uvs.length;
  } else if (type === 'boundingbox' || type === 'clipping' || type === 'path') {
    if (typeof att.vertexCount !== 'number') return null;
    worldVerticesLength = att.vertexCount * 2;
  } else {
    return null;
  }
  if (!Array.isArray(att.vertices)) return null;
  const vertices = att.vertices as unknown[];
  if (vertices.length === worldVerticesLength) return worldVerticesLength;
  // ⚠️ Weighted, and the length is the INFLUENCE COUNT — which is the sum of the
  // per-vertex bone counts, not a division of this array's length. The file
  // holds `boneCount` followed by `boneIndex, x, y, weight` per influence, so a
  // one-bone vertex is FIVE numbers; `readVertices` unpacks that into three
  // numbers per influence, which is where the parser's own `/3*2` comes from and
  // exactly why it cannot be applied to the raw form. Applied here it measured
  // `gallery/flex`'s 77-vertex leaf at 256.667 against its true 154 and put
  // A35's bar two thirds too wide on every weighted mesh — the silence A35
  // exists to break, arriving inside A35.
  //
  // Derived here rather than shared with `src/compile.ts`'s own walk on purpose:
  // the gate re-derives from the emitted file so that it is not checking the
  // compiler's assumptions with the compiler's code. Both had this wrong, which
  // is an argument for a control on each and not for one implementation.
  let influences = 0;
  for (let i = 0; i < vertices.length; ) {
    const n = vertices[i++];
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) return null;
    influences += n;
    i += n * 4;
    if (i > vertices.length) return null;
  }
  return influences * 2;
}
