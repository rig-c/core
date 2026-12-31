import { hypot2 } from '../numeric.ts';
import type { Pt, Weights } from './contract.ts';

/** Read by index: a sparse list must not pass as a shorter mesh or poison the numeric edge keys. */
export function meshProblem(points: readonly Pt[], triangles: readonly number[], weights?: Weights): string | null {
  if (triangles.length % 3 !== 0) return `triangles has ${triangles.length} indices; required complete triples`;
  for (let i = 0; i < triangles.length; i++) {
    const v = triangles[i];
    if (!Number.isInteger(v) || v < 0 || v >= points.length) return `triangles[${i}] is ${v}; required an integer vertex index in [0, ${points.length})`;
  }
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!finitePoint(p)) return `points[${i}] is ${p}; required two finite coordinates`;
    if (weights && !Array.isArray(weights[i])) return `weights[${i}] is ${weights[i]}; required a binding list for vertex ${i}`;
  }
  return null;
}

export function finitePoint(p: Pt): boolean {
  return Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
}

/** The mesh's unique edges, `[low, high]`, sorted — each encoded as low × n + high and sorted as numbers. */
export function uniqueEdges(triangles: readonly number[]): Array<[number, number]> {
  let n = 0;
  for (const v of triangles) n = Math.max(n, v + 1);
  const seen = new Set<number>();
  for (let t = 0; t + 2 < triangles.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = triangles[t + k];
      const b = triangles[t + ((k + 1) % 3)];
      seen.add(Math.min(a, b) * n + Math.max(a, b));
    }
  }
  const keys = Float64Array.from(seen).sort();
  const out: Array<[number, number]> = [];
  for (const key of keys) out.push([Math.floor(key / n), key % n]);
  return out;
}

export const lengthOf = (a: Pt, b: Pt): number => hypot2(b[0] - a[0], b[1] - a[1]);
