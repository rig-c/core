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
