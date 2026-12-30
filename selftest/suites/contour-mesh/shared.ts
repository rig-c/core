import type { MeshAttachment } from '@esotericsoftware/spine-core';

export type Say = (name: string, ok: boolean, detail: string, why: string) => void;

/** The part-local pixel positions of a loaded mesh, recovered from its own uvs. */
function contourPointsOf(mesh: MeshAttachment): Array<[number, number]> {
  const uvs = mesh.regionUVs ?? [];
  const points: Array<[number, number]> = [];
  for (let i = 0; i < uvs.length; i += 2) points.push([uvs[i] * mesh.width, uvs[i + 1] * mesh.height]);
  return points;
}

/**
 * Checks vertex uniqueness, index validity, nonzero areas, consistent winding,
 * and edge sharing. CT01 runs it on both the emitted triangles and a folded set.
 */
function triangleFaults(points: Array<[number, number]>, triangles: ArrayLike<number>): string[] {
  const faults: string[] = [];
  const seen = new Map<string, number>();
  points.forEach(([x, y], i) => {
    const key = `${x.toFixed(6)},${y.toFixed(6)}`;
    const at = seen.get(key);
    if (at !== undefined) faults.push(`vertices ${at} and ${i} are the same point (${key})`);
    else seen.set(key, i);
  });
  if (triangles.length === 0 || triangles.length % 3 !== 0) faults.push(`${triangles.length} indices is not whole triangles`);
  const edges = new Map<string, number>();
  const signs = new Set<number>();
  for (let t = 0; t + 2 < triangles.length; t += 3) {
    const ids = [triangles[t], triangles[t + 1], triangles[t + 2]];
    for (const id of ids) {
      if (!(id >= 0 && id < points.length)) faults.push(`triangle ${t / 3} indexes vertex ${id} of ${points.length}`);
    }
    const [a, b, c] = ids.map((id) => points[id] ?? [0, 0]);
    const twice = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(twice) < 1e-9) faults.push(`triangle ${t / 3} has no area`);
    else signs.add(Math.sign(twice));
    for (let k = 0; k < 3; k++) {
      const u = ids[k];
      const v = ids[(k + 1) % 3];
      const key = `${Math.min(u, v)}-${Math.max(u, v)}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  if (signs.size > 1) faults.push(`the triangles wind both ways (${[...signs].join(' and ')})`);
  for (const [edge, n] of edges) {
    // 1 = a boundary edge of the mesh, 2 = an interior edge shared by its two
    // triangles. 3 or more is a fold: two triangles claim the same side of one
    // edge, which the rasteriser draws twice and source-over blends twice.
    if (n > 2) faults.push(`edge ${edge} is shared by ${n} triangles`);
  }
  return faults;
}

export { contourPointsOf, triangleFaults };
