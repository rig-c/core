import { checkHullOrder, MeshError, traceOutline } from '../mesh.ts';
import { shortList, SplitError } from './contract.ts';

/**
 * The connected pieces of a triangulation: triangles that share a vertex are one
 * piece. Each piece lists its triangles (indices into the triangle list, in list
 * order) and its vertices (ascending); pieces are ordered by their first
 * triangle. `orphans` are the vertices no triangle names, ascending.
 */
export interface MeshPieces {
  pieces: Array<{ triangles: number[]; vertices: number[] }>;
  orphans: number[];
}

// The compiler also asks for connectivity when an outline is invalid. Keep the
// outline rule separate so that its original compile refusal survives.
export function meshPieces(vertexCount: number, triangles: readonly number[]): MeshPieces {
  return partition(vertexCount, triangles, 'meshPieces');
}

export function partition(vertexCount: number, triangles: readonly number[], at: string): MeshPieces {
  if (!Number.isInteger(vertexCount) || vertexCount < 0 || vertexCount > 0xffffffff) {
    throw new SplitError(`${at}: vertex count ${vertexCount} must be a non-negative array length`, 1);
  }
  if (!Array.isArray(triangles)) throw new SplitError(`${at}: triangles must be an array of vertex indices, got ${JSON.stringify(triangles)}`, 1);
  if (triangles.length % 3 !== 0) throw new SplitError(`${at} has ${triangles.length} triangle indices, which is not a whole number of triangles`, 1);
  for (let i = 0; i < triangles.length; i++) {
    const v = triangles[i];
    if (!Number.isInteger(v) || v < 0 || v >= vertexCount) {
      throw new SplitError(`${at}: triangle ${Math.floor(i / 3)} names vertex ${v}, and the mesh has vertices 0..${vertexCount - 1}`, 1);
    }
  }
  const parent = Array.from({ length: vertexCount }, (_v, i) => i);
  const find = (v: number): number => {
    let root = v;
    while (parent[root] !== root) root = parent[root];
    while (parent[v] !== root) {
      const next = parent[v];
      parent[v] = root;
      v = next;
    }
    return root;
  };
  const used = new Array<boolean>(vertexCount).fill(false);
  for (let i = 0; i + 2 < triangles.length; i += 3) {
    const [a, b, c] = [triangles[i], triangles[i + 1], triangles[i + 2]];
    used[a] = used[b] = used[c] = true;
    // Union toward the smaller root, so the root is a deterministic function of the list.
    for (const [p, q] of [[a, b], [b, c]]) {
      const rp = find(p);
      const rq = find(q);
      if (rp !== rq) parent[Math.max(rp, rq)] = Math.min(rp, rq);
    }
  }
  const byRoot = new Map<number, { triangles: number[]; vertices: number[] }>();
  for (let t = 0; 3 * t + 2 < triangles.length; t++) {
    const root = find(triangles[3 * t]);
    let piece = byRoot.get(root);
    if (piece === undefined) {
      piece = { triangles: [], vertices: [] };
      byRoot.set(root, piece);
    }
    piece.triangles.push(t);
  }
  for (let v = 0; v < vertexCount; v++) if (used[v]) byRoot.get(find(v))?.vertices.push(v);
  // Map insertion order is first-triangle order, because triangles were visited in list order.
  return { pieces: [...byRoot.values()], orphans: [...Array(vertexCount).keys()].filter((v) => !used[v]) };
}

export function orderPieces(pieces: MeshPieces['pieces'], triangles: number[], at: string) {
  const orders: number[][] = [];
  const hulls: number[] = [];
  const renumbered: boolean[] = [];
  pieces.forEach((piece, p) => {
    const ascending = piece.vertices;
    const localOf = new Map(ascending.map((v, j) => [v, j]));
    const local = piece.triangles.flatMap((t) => [triangles[3 * t], triangles[3 * t + 1], triangles[3 * t + 2]].map((v) => localOf.get(v) as number));
    let outline;
    try {
      outline = traceOutline(ascending.length, local);
    } catch (err) {
      if (err instanceof MeshError) {
        throw new SplitError(`${at}: piece ${p + 1} (vertices ${shortList(ascending)}) is not one mesh either: ${err.message}`, 1);
      }
      throw err;
    }
    let order = ascending;
    let moved = false;
    try {
      checkHullOrder(outline, ascending.length);
    } catch (err) {
      if (!(err instanceof MeshError)) throw err;
      const onOutline = new Set(outline.walk);
      order = [...outline.walk.map((j) => ascending[j]), ...ascending.filter((_v, j) => !onOutline.has(j))];
      moved = true;
    }
    orders.push(order);
    hulls.push(outline.hull);
    renumbered.push(moved);
  });
  return { orders, hulls, renumbered };
}
