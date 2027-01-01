// ---------------------------------------------------------------------------
// what a bone moves: the build's weights, the poser's topology
// ---------------------------------------------------------------------------

/** Per vertex, the bones that move it and by how much. */
export type VertexWeights = Array<Array<[string, number]>>;

type SkinFileAttachment = Record<string, unknown>;

/**
 * Each region's and mesh's per-vertex bone weights, read off the build's
 * `skeleton.json` — the file both posers derive their skinning from — under
 * `skin` and then the default skin, which is the order the runtime resolves an
 * attachment in. A weighted mesh's runs name bones by their index in the file's
 * `bones` array; an unweighted mesh and a region are moved whole by their slot's
 * bone. A linked mesh reads its parent's. What cannot be read is answered with
 * the sentence saying why, for the caller to refuse by.
 */
export function weightsReader(skeletonText: string, skin: string | undefined): (slot: string, attachment: string) => VertexWeights | string {
  const doc = JSON.parse(skeletonText) as {
    bones?: Array<{ name?: unknown }>;
    slots?: Array<{ name?: unknown; bone?: unknown }>;
    skins?: unknown;
  };
  const boneNames = (doc.bones ?? []).map((b) => (typeof b.name === 'string' ? b.name : ''));
  const slotBone = new Map<string, string>();
  for (const s of doc.slots ?? []) if (typeof s.name === 'string' && typeof s.bone === 'string') slotBone.set(s.name, s.bone);
  const skins = Array.isArray(doc.skins) ? (doc.skins as Array<{ name?: unknown; attachments?: Record<string, Record<string, SkinFileAttachment>> }>) : [];
  const find = (skinName: string, slot: string, attachment: string): SkinFileAttachment | undefined => {
    const slots = skins.find((k) => k.name === skinName)?.attachments;
    if (slots == null || !Object.hasOwn(slots, slot)) return undefined;
    const entries = slots[slot];
    if (entries === undefined) return undefined;
    // Keyed by its name; an entry may also rename itself with a `name` field, which is what the posers report.
    const direct = Object.hasOwn(entries, attachment) ? entries[attachment] : undefined;
    return direct ?? Object.values(entries).find((a) => Object.hasOwn(a, 'name') && a.name === attachment);
  };
  const order = skin === undefined ? ['default'] : skin === 'default' ? ['default'] : [skin, 'default'];
  return (slot, attachment) => {
    let found: SkinFileAttachment | undefined;
    for (const k of order) {
      found = find(k, slot, attachment);
      if (found !== undefined) break;
    }
    const where = `slot "${slot}" attachment "${attachment}"`;
    if (found === undefined) return `${where}: skeleton.json has no such attachment under skin ${order.map((k) => JSON.stringify(k)).join(' or ')}`;
    const bone = slotBone.get(slot);
    if (bone === undefined) return `${where}: skeleton.json declares no slot "${slot}" with a bone`;
    const type = typeof found.type === 'string' ? found.type : 'region';
    if (type === 'region') return [[[bone, 1]], [[bone, 1]], [[bone, 1]], [[bone, 1]]];
    let mesh = found;
    if (type === 'linkedmesh') {
      const parentSkin = typeof found.skin === 'string' ? found.skin : 'default';
      const parent = typeof found.parent === 'string' ? find(parentSkin, slot, found.parent) : undefined;
      if (parent === undefined) return `${where}: its parent mesh ${JSON.stringify(found.parent)} is not in skin "${parentSkin}"`;
      mesh = parent;
    } else if (type !== 'mesh') {
      return `${where} is a ${type}, which poses no vertices`;
    }
    const uvs = mesh.uvs;
    const vertices = mesh.vertices;
    if (!Array.isArray(uvs) || !Array.isArray(vertices)) return `${where}: its mesh states no uvs or vertices`;
    if (uvs.length % 2 !== 0) return `${where}: ${uvs.length} uv values, expected pairs`;
    const count = uvs.length / 2;
    if (vertices.length === uvs.length) return Array.from({ length: count }, (): Array<[string, number]> => [[bone, 1]]);
    const out: VertexWeights = [];
    let i = 0;
    for (let v = 0; v < count; v++) {
      const n = vertices[i++];
      if (!Number.isInteger(n) || n < 1) return `${where}: vertex ${v} influence count ${String(n)} must be a positive integer`;
      if (n > (vertices.length - i) / 4) return `${where}: vertex ${v} has ${vertices.length - i} remaining values, needs ${4 * n} for ${n} influences`;
      const run: Array<[string, number]> = [];
      for (let k = 0; k < n; k++, i += 4) {
        const name = Number.isInteger(vertices[i]) ? boneNames[vertices[i]] : undefined;
        if (name === undefined) return `${where}: vertex ${v} names bone index ${String(vertices[i])}, and skeleton.json has ${boneNames.length} bones`;
        const weight = vertices[i + 3];
        if (!Number.isFinite(weight)) return `${where}: vertex ${v} weight ${String(weight)} for "${name}" must be finite`;
        run.push([name, weight]);
      }
      out.push(run);
    }
    if (i !== vertices.length) return `${where}: read ${i} vertex values for ${count} uv pairs, found ${vertices.length}`;
    return out;
  };
}

/** A triangle list's unique edges, `[i, j]` with `i < j`, in the order the triangles first name them. */
export function edgesOf(triangles: ArrayLike<number>): Array<[number, number]> {
  const seen = new Set<string>();
  const out: Array<[number, number]> = [];
  for (let t = 0; t + 2 < triangles.length; t += 3) {
    const [a, b, c] = [triangles[t], triangles[t + 1], triangles[t + 2]];
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const e: [number, number] = p < q ? [p, q] : [q, p];
      const key = `${e[0]},${e[1]}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(e);
    }
  }
  return out;
}

export const restKey = (slot: string, attachment: string): string => `${slot}\u0000${attachment}`;
