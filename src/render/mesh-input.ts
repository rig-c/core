/** The parser preserves this array verbatim; an incomplete or invalid index can otherwise drop a triangle silently. */
export function checkMeshTriangles(
  skin: string,
  slot: string,
  attachment: string,
  triangles: unknown,
  coordinateCount: number,
): void {
  const who = `skin ${JSON.stringify(skin)} slot ${JSON.stringify(slot)} attachment ${JSON.stringify(attachment)}`;
  if (coordinateCount % 2 !== 0) {
    throw new Error(`${who} mesh UV array has ${coordinateCount} coordinates, expected a multiple of 2`);
  }
  const vertexCount = coordinateCount / 2;
  if (!Array.isArray(triangles)) {
    throw new Error(`${who} triangles must be an array of vertex indices`);
  }
  if (triangles.length % 3 !== 0) {
    throw new Error(`${who} triangles has ${triangles.length} indices, expected a multiple of 3`);
  }
  for (let i = 0; i < triangles.length; i++) {
    const vertex: unknown = triangles[i];
    if (typeof vertex !== 'number' || !Number.isInteger(vertex) || vertex < 0 || vertex >= vertexCount) {
      const found = typeof vertex === 'number' ? String(vertex) : JSON.stringify(vertex);
      throw new Error(`${who} triangles[${i}] is ${found}, expected a vertex index in [0, ${vertexCount})`);
    }
  }
}

function describe(value: unknown): string {
  return typeof value === 'number' ? String(value) : String(JSON.stringify(value));
}

/**
 * Check the authored mesh before the reader interprets a length mismatch as
 * weights and packs coordinates into Float32. After that, a null coordinate
 * is indistinguishable from zero and a missing run can already draw at (0, 0).
 * Linked meshes reach the reader's own source-resolution path.
 */
export function checkMeshGeometry(map: object, skin: string, slot: string, attachment: string, boneCount: number): void {
  const fields = map as { type?: unknown; source?: unknown; uvs?: unknown; vertices?: unknown };
  if ((fields.type !== 'mesh' && fields.type !== 'linkedmesh') || fields.source) return;
  const who = `skin ${JSON.stringify(skin)} slot ${JSON.stringify(slot)} attachment ${JSON.stringify(attachment)}`;
  const uvs = fields.uvs;
  const vertices = fields.vertices;
  if (!Array.isArray(uvs)) throw new Error(`${who} mesh uvs must be an array of coordinate pairs`);
  if (uvs.length % 2 !== 0) {
    throw new Error(`${who} mesh UV array has ${uvs.length} coordinates, expected a multiple of 2`);
  }
  for (let i = 0; i < uvs.length; i++) {
    const value: unknown = uvs[i];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(`${who} mesh uvs[${i}] is ${describe(value)}, expected a finite coordinate`);
    }
  }
  if (!Array.isArray(vertices)) throw new Error(`${who} mesh vertices must be an array`);
  for (let i = 0; i < vertices.length; i++) {
    const value: unknown = vertices[i];
    if (typeof value !== 'number' || !Number.isFinite(Math.fround(value))) {
      throw new Error(`${who} mesh vertices[${i}] is ${describe(value)}, expected a finite Float32 value`);
    }
  }
  if (vertices.length === uvs.length) return;

  const vertexCount = uvs.length / 2;
  let offset = 0;
  let decoded = 0;
  while (offset < vertices.length && decoded < vertexCount) {
    const count = vertices[offset++];
    if (!Number.isInteger(count) || count < 1) {
      throw new Error(`${who} weighted vertex ${decoded} has bone count ${count}, expected a positive integer`);
    }
    if (count > Math.floor((vertices.length - offset) / 4)) {
      throw new Error(`${who} weighted vertex ${decoded} declares ${count} bone(s) but its influence run is truncated`);
    }
    for (let influence = 0; influence < count; influence++, offset += 4) {
      const index = vertices[offset];
      if (!Number.isInteger(index) || index < 0 || index >= boneCount) {
        throw new Error(`${who} weighted vertex ${decoded} references bone index ${index}, expected an integer in [0, ${boneCount})`);
      }
    }
    decoded++;
  }
  if (decoded !== vertexCount) {
    throw new Error(`${who} weighted run supplies ${decoded} vertices, expected ${vertexCount} from its UVs`);
  }
  if (offset !== vertices.length) {
    throw new Error(`${who} weighted run has ${vertices.length - offset} trailing value(s) after its ${vertexCount} vertices`);
  }
}
