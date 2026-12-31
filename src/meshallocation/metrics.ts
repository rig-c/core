import { MeshError, r6 } from '../mesh/geometry.ts';
import { unmeasured, type AllocationPlant, type Pt, type Reading } from './contract.ts';
import { lengthOf, meshProblem, uniqueEdges } from './geometry.ts';

/**
 * Nearest rank at index round((n − 1) · p) of the values sorted ascending, ties by index — §8's percentile rule —
 * as the index of the value at that rank: the values sorted as numbers, then, among the indices holding the value
 * found, the one the rank falls on in ascending index order.
 */
function rankOf(values: readonly number[], p: number): number {
  const sorted = Float64Array.from(values).sort();
  const rank = Math.round((sorted.length - 1) * p);
  const value = sorted[rank];
  let below = 0;
  while (below < rank && sorted[below] < value) below++;
  let seen = 0;
  for (let i = 0; i < values.length; i++) {
    if (values[i] !== value) continue;
    if (seen === rank - below) return i;
    seen++;
  }
  return values.indexOf(value);
}

// ---------------------------------------------------------------------------
// MQ_GRADE
// ---------------------------------------------------------------------------

/** The largest |h_u − h_v| / L, and the edge it is taken on (the first in sorted order on a tie). */
export function gradeMax(points: readonly Pt[], triangles: readonly number[], plant: AllocationPlant | null): Reading<{ value: number; edge: [number, number] }> {
  const problem = meshProblem(points, triangles);
  if (problem) return unmeasured(`MQ_GRADE: ${problem}`);
  const edges = uniqueEdges(triangles);
  const sum = new Array<number>(points.length).fill(0);
  const count = new Array<number>(points.length).fill(0);
  const lengths: number[] = [];
  for (const [u, v] of edges) {
    const L = lengthOf(points[u], points[v]);
    if (!Number.isFinite(L)) return unmeasured(`MQ_GRADE: edge [${u}, ${v}] has length ${L}; required a finite length`);
    if (!(L > 0)) return unmeasured(`edge [${u}, ${v}] has zero length, so |h_u − h_v| / L has no value on it`);
    lengths.push(L);
    sum[u] += L;
    sum[v] += L;
    count[u]++;
    count[v]++;
  }
  if (edges.length === 0) return unmeasured('the mesh has no edge');
  const h = sum.map((s, i) => (count[i] > 0 ? s / count[i] : 0));
  let best = -1;
  let at = edges[0];
  edges.forEach(([u, v], i) => {
    const g = plant === 'grade-undivided' ? Math.abs(h[u] - h[v]) : Math.abs(h[u] - h[v]) / lengths[i];
    if (g > best) {
      best = g;
      at = [u, v];
    }
  });
  const value = r6(best);
  if (!Number.isFinite(value)) return unmeasured(`MQ_GRADE: edge [${at}] has grade ${value}; required a finite ratio`);
  return { measured: true, value: { value, edge: at } };
}

// ---------------------------------------------------------------------------
// MQ_MIN_ANGLE_P10
// ---------------------------------------------------------------------------

/** Each triangle's smallest interior angle, degrees — `MQ_MIN_ANGLE`'s own formula. */
export function smallestAngles(points: readonly Pt[], triangles: readonly number[]): number[] {
  const result = angleReading(points, triangles);
  if (!result.measured) throw new MeshError(result.reason);
  return result.value;
}

function angleReading(points: readonly Pt[], triangles: readonly number[]): Reading<number[]> {
  const problem = meshProblem(points, triangles);
  if (problem) return unmeasured(`MQ_MIN_ANGLE_P10: ${problem}`);
  const out: number[] = [];
  for (let t = 0; t * 3 + 2 < triangles.length; t++) {
    const corner = [points[triangles[t * 3]], points[triangles[t * 3 + 1]], points[triangles[t * 3 + 2]]];
    let smallest = Infinity;
    for (let k = 0; k < 3; k++) {
      const o = corner[k];
      const p = corner[(k + 1) % 3];
      const q = corner[(k + 2) % 3];
      const ux = p[0] - o[0];
      const uy = p[1] - o[1];
      const vx = q[0] - o[0];
      const vy = q[1] - o[1];
      const cross = ux * vy - uy * vx;
      const dot = ux * vx + uy * vy;
      if (!Number.isFinite(cross) || !Number.isFinite(dot)) {
        return unmeasured(`MQ_MIN_ANGLE_P10: triangle ${t} corner ${k} has cross ${cross}, dot ${dot}; required finite products`);
      }
      smallest = Math.min(smallest, (Math.atan2(Math.abs(cross), dot) * 180) / Math.PI);
    }
    out.push(smallest);
  }
  return { measured: true, value: out };
}

/** The tenth percentile of the triangles' smallest angles, and the triangle it is read at. */
export function minAngleP10(points: readonly Pt[], triangles: readonly number[], plant: AllocationPlant | null): Reading<{ value: number; triangle: number }> {
  const result = angleReading(points, triangles);
  if (!result.measured) return result;
  const angles = result.value;
  if (angles.length === 0) return unmeasured('the mesh has no triangle');
  const t = rankOf(angles, plant === 'p10-is-min' ? 0 : 0.1);
  return { measured: true, value: { value: r6(angles[t]), triangle: t } };
}
