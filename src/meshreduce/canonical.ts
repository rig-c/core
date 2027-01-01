import { checkHullOrder, traceOutline } from '../mesh/outline.ts';
import { signedArea } from '../mesh/polygon.ts';
import type { SourceMesh } from '../meshquality/contract/geometry.ts';
import type { Canonical, Work } from './state.ts';
import { sortBindings } from './weights.ts';

/**
 * §1's canonical order, read off a working mesh — or a `MeshError` naming why
 * its triangles are not one closed outline.
 *
 * 1. hull vertices in walk order, from the surviving hull vertex with the
 *    smallest source index (an inserted one only when no source vertex is on
 *    the hull), turning the way the source's own hull listing turns;
 * 2. surviving interior source vertices, ascending source index;
 * 3. inserted interior vertices, ascending by (y, x) on the `r6` grid;
 * 4. triangles rotated to start at their smallest index, winding kept, sorted;
 * 5. bindings strongest first, ties by the bone's position in `boneOrder`.
 */
export function canonicalise(work: Work, sourceTurn: number, boneRank: Map<string, number>): Canonical {
  const { ids, walk } = canonicalWalk(work, sourceTurn);
  const onHull = new Set(walk);
  const interiorSource = ids.filter((id) => !onHull.has(id) && id < work.nSource);
  const interiorInserted = ids
    .filter((id) => !onHull.has(id) && id >= work.nSource)
    .sort((a, b) => work.pos[a][1] - work.pos[b][1] || work.pos[a][0] - work.pos[b][0] || a - b);
  const order = [...walk, ...interiorSource, ...interiorInserted];
  const indexOf = new Map<number, number>();
  order.forEach((id, i) => indexOf.set(id, i));
  const tris = work.triangles.map(([a, b, c]): [number, number, number] => {
    const t: [number, number, number] = [indexOf.get(a)!, indexOf.get(b)!, indexOf.get(c)!];
    const k = t.indexOf(Math.min(...t));
    return [t[k], t[(k + 1) % 3], t[(k + 2) % 3]];
  });
  tris.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
  const mesh: SourceMesh = {
    points: order.map((id): [number, number] => [work.pos[id][0], work.pos[id][1]]),
    uvs: order.flatMap((id) => work.uv[id]),
    triangles: tris.flat(),
    hull: walk.length,
    weights: work.weights === null ? null : order.map((id) => sortBindings(work.weights![id], boneRank)),
  };
  checkHullOrder({ hull: mesh.hull, walk: [...Array(mesh.hull).keys()] }, order.length);
  return { mesh, order, indexOf };
}

/**
 * Step 1 of the canonical order alone: the surviving ids, and the outline walked from its smallest id the way the
 * source's own hull listing turns — `canonicalise`'s hull, and the walk the early deviation floor (issue #1309) reads
 * the current outline as. A `MeshError` when the triangles are not one closed outline.
 */
export function canonicalWalk(work: Work, sourceTurn: number): { ids: number[]; walk: number[] } {
  const ids: number[] = [];
  for (let id = 0; id < work.alive.length; id++) if (work.alive[id]) ids.push(id);
  const compact = new Map<number, number>();
  ids.forEach((id, i) => compact.set(id, i));
  const flat: number[] = [];
  for (const tri of work.triangles) for (const id of tri) flat.push(compact.get(id)!);
  const outline = traceOutline(ids.length, flat);
  return { ids, walk: turnedFromSmallest(work, outline.walk.map((i) => ids[i]), sourceTurn) };
}

/**
 * A closed walk of working ids rotated to start at its smallest id and, when its signed area does not turn the way
 * `sourceTurn` does, walked the other way from that id — the one rule `canonicalise` orders its hull by, and the one
 * the early deviation floor turns its predicted outline by (issue #1309), so the two read one polygon.
 */
export function turnedFromSmallest(work: Work, loop: readonly number[], sourceTurn: number): number[] {
  const start = loop.indexOf(Math.min(...loop));
  const walk = [...loop.slice(start), ...loop.slice(0, start)];
  const turn = Math.sign(signedArea(walk.map((id) => [work.pos[id][0], work.pos[id][1]])));
  return turn !== sourceTurn ? [walk[0], ...walk.slice(1).reverse()] : walk;
}
