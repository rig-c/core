import type { MeshReductionInput } from '../meshquality.ts';
import { ON_BOUNDARY, distanceToBoundary } from './polygon.ts';
import type { EdgeSetAudit, Work } from './state.ts';
import { weightJump } from './weights.ts';

export function edgeKey(a: number, b: number): string {
  return a < b ? `${a},${b}` : `${b},${a}`;
}

/**
 * Issue #1307: an undirected edge as one number, `min * n + max`, for ids below `n` — the key every edge set on the
 * removal and boundary-run paths is held in, where `edgeKey` built a string per edge. Exact below 2^53, so for any
 * `n` up to 94,906,265.
 */
export function pairKey(a: number, b: number, n: number): number {
  return a < b ? a * n + b : b * n + a;
}

/**
 * Issue #1307: the edges `fresh`'s triangles hold that no triangle of `old` holds, each once, in the order `fresh`
 * holds them (triangle by triangle, corner k to k + 1) — the order condition (b) reads them in and names the first
 * over `weightJump`. Keyed by number over ids below `n`, and only the keys `fresh` holds are looked for in `old`.
 * `addedEdgesByString` is the construction it replaced, kept as the one it is held equal to.
 */
export function addedEdges(old: ReadonlyArray<readonly number[]>, fresh: ReadonlyArray<readonly number[]>, n: number): Array<[number, number]> {
  const wanted = new Set<number>();
  for (const t of fresh) for (let k = 0; k < 3; k++) wanted.add(pairKey(t[k], t[(k + 1) % 3], n));
  const held = new Set<number>();
  for (const t of old) {
    for (let k = 0; k < 3; k++) {
      const key = pairKey(t[k], t[(k + 1) % 3], n);
      if (wanted.has(key)) held.add(key);
    }
  }
  const added: Array<[number, number]> = [];
  const seen = new Set<number>();
  for (const t of fresh) {
    for (let k = 0; k < 3; k++) {
      const key = pairKey(t[k], t[(k + 1) % 3], n);
      if (held.has(key) || seen.has(key)) continue;
      seen.add(key);
      added.push([t[k], t[(k + 1) % 3]]);
    }
  }
  return added;
}

/** The string-keyed construction `addedEdges` replaced (issue #1307), run only by the edge-set audit. */
export function addedEdgesByString(old: ReadonlyArray<readonly number[]>, fresh: ReadonlyArray<readonly number[]>): Array<[number, number]> {
  const had = new Set<string>();
  for (const t of old) for (let k = 0; k < 3; k++) had.add(edgeKey(t[k], t[(k + 1) % 3]));
  const added: Array<[number, number]> = [];
  const seen = new Set<string>();
  for (const t of fresh) {
    for (let k = 0; k < 3; k++) {
      const key = edgeKey(t[k], t[(k + 1) % 3]);
      if (had.has(key) || seen.has(key)) continue;
      seen.add(key);
      added.push([t[k], t[(k + 1) % 3]]);
    }
  }
  return added;
}

/** One added-edge list read, through the audit when there is one: the plant applied, then the string construction compared. */
export function auditedAdded(audit: EdgeSetAudit | null, where: string, added: Array<[number, number]>, byString: () => Array<[number, number]>): Array<[number, number]> {
  if (audit === null) return added;
  let read = added;
  if (audit.plant === 'drop-one' && read.length > 0) read = read.slice(0, -1);
  if (audit.plant === 'reorder' && read.length > 1) read = [...read].reverse();
  const want = byString();
  audit.addedLists++;
  audit.addedEdges += want.length;
  if (want.length > 1) audit.orderedLists++;
  if (JSON.stringify(read) !== JSON.stringify(want)) audit.differences.push(`${where}: added edges ${JSON.stringify(read)} against the string construction's ${JSON.stringify(want)}`);
  return read;
}

/**
 * Issue #1307's audit of the triangulation's edge set (`EdgeSetAudit`): the plant applied to `edges` in place — so
 * the decision reads the planted set — then the set held to the string-keyed one, member for member.
 */
export function auditEdgeSet(audit: EdgeSetAudit, edges: Set<number>, triangles: ReadonlyArray<readonly number[]>, n: number, vertices: readonly number[]): void {
  if (audit.plant === 'drop-one') {
    const first = edges.values().next();
    if (first.done !== true) edges.delete(first.value);
  }
  const want = new Set<string>();
  for (const t of triangles) for (let k = 0; k < 3; k++) want.add(edgeKey(t[k], t[(k + 1) % 3]));
  audit.edgeSets++;
  audit.edgeSetEdges += want.size;
  const missing = [...want].filter((key) => {
    const [a, b] = key.split(',').map(Number);
    return !edges.has(pairKey(a, b, n));
  });
  if (missing.length > 0 || edges.size !== want.size) {
    audit.differences.push(`removing ${vertices.join(', ')}: the triangulation's edge set holds ${edges.size} edge(s) against the string construction's ${want.size}${missing.length > 0 ? `, missing ${missing.slice(0, 3).join(' ')}` : ''}`);
  }
}

/** The vertices no step may remove and the source edges every result must keep (§6, conditions (a) and (b)). */
export function protectionOf(input: MeshReductionInput, work: Work, sourceEdges: Set<string>): { protectedVertices: Set<number>; protectedEdges: Array<[number, number]> } {
  const p = input.protect;
  const vertices = new Set<number>(p.vertices);
  if (p.hull) for (let v = 0; v < input.source.hull; v++) vertices.add(v);
  const edges: Array<[number, number]> = p.edges.map(([a, b]): [number, number] => [a, b]);
  if (p.weightJump !== null) {
    for (const key of [...sourceEdges].sort()) {
      const [a, b] = key.split(',').map(Number);
      if (weightJump(work, a, b) > p.weightJump) edges.push([a, b]);
    }
  }
  for (const [a, b] of edges) {
    vertices.add(a);
    vertices.add(b);
  }
  for (const name of p.regionBoundaries) {
    const region = input.targets.regions.find((r) => r.name === name)!;
    input.source.points.forEach((pt, v) => {
      if (distanceToBoundary(pt, region.polygon) <= ON_BOUNDARY) vertices.add(v);
    });
  }
  return { protectedVertices: vertices, protectedEdges: edges };
}
