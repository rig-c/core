import { r6 } from '../mesh/geometry.ts';
import { distanceToSegment } from '../mesh/polygon.ts';
import type { MotionAmplitude, RefinementRegion } from '../meshquality/contract.ts';
import { PairAmplitudes, shareJump, undeclaredPairReason } from './amplitude.ts';
import { unmeasured, type AllocationArt, type AllocationPlant, type Pt, type Reading, type Weights } from './contract.ts';
import { lengthOf, meshProblem } from './geometry.ts';
import { needField } from './need.ts';
import { shortcutTest } from './shortcuts.ts';

// ---------------------------------------------------------------------------
// MQ_ALLOCATION_CONTRAST — Δ and E
// ---------------------------------------------------------------------------

export interface AllocationContrast {
  /** Δ: removable-alone share among the dense vertices minus that share among the rest. */
  contrast: number;
  /** E: the removable-alone share over every vertex. */
  economy: number;
  dense: { vertices: number; removableAlone: number };
  rest: { vertices: number; removableAlone: number };
  /** The dense vertex with the lowest ν (ties: the lowest index). */
  worstVertex: number;
}

const twiceSigned = (a: Pt, b: Pt, c: Pt): number => (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);

/**
 * Δ and E (§8; the stage-A record for #1271, M7), with the need relaxing at `gradation` — the caller's declared G,
 * which `measureMeshQuality` hands over only when it is set. For each vertex the
 * cheapest half-edge collapse into a neighbour — a hull vertex only along the
 * hull — that turns no triangle over; ν is the largest, over what that
 * collapse changes, of: the silhouette (the moved outline's chord distance
 * over δ, and the skip must pass the art test), the deformation (each new
 * edge's L · Δshare · θ / (4ε)), the region (each new edge over the bound its
 * region holds it to, `regionEdgeBound`) and the need (each new edge over h\*
 * at its midpoint). A ratio already over 1 on the edge it replaces counts only
 * by how much it worsens it. ν < 1 is removable alone. Dense vertices are
 * those whose mean neighbour distance (on the `r6` grid, so the class is not
 * a summation order's) is below the area-weighted median of it.
 */
export function measureContrast(
  regionEdgeBound: (a: Pt, b: Pt, regions: readonly RefinementRegion[]) => number | null,
  points: readonly Pt[],
  triangles: readonly number[],
  hull: number,
  weights: Weights,
  delta: number,
  art: AllocationArt,
  regions: readonly RefinementRegion[],
  declared: MotionAmplitude,
  gradation: number,
  silhouette: number[],
  plant: AllocationPlant | null,
): Reading<AllocationContrast> {
  const n = points.length;
  const problem = meshProblem(points, triangles, weights);
  if (problem) return unmeasured(`MQ_ALLOCATION_CONTRAST: ${problem}`);
  if (!Number.isInteger(hull) || hull < 3 || hull > n) return unmeasured(`MQ_ALLOCATION_CONTRAST: hull is ${hull}; required an integer in [3, ${n}]`);
  if (!Number.isFinite(gradation) || gradation < 0) return unmeasured(`MQ_ALLOCATION_CONTRAST: gradation is ${gradation}; required a finite rate of 0 or more`);
  for (let i = 0; i < silhouette.length; i++) {
    const v = silhouette[i];
    if (!Number.isInteger(v) || v < 0 || v >= hull) return unmeasured(`MQ_ALLOCATION_CONTRAST: silhouette[${i}] is ${v}; required a hull index in [0, ${hull})`);
  }
  const pairs = new PairAmplitudes(declared, plant);
  const amplitudeRead = plant !== 'contrast-without-amplitude';
  const G = plant === 'gradation-ignored' ? 0.75 : gradation;
  const need = needField(points, triangles, weights, silhouette, regions, amplitudeRead ? pairs : new PairAmplitudes({ tracks: [] }, 'undeclared-pair-is-rigid'), G);
  if (need === null) return unmeasured(undeclaredPairReason(pairs.missing!));
  const nb: Array<Set<number>> = Array.from({ length: n }, () => new Set<number>());
  const triOf: number[][] = Array.from({ length: n }, () => []);
  for (let t = 0; t + 2 < triangles.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = triangles[t + k];
      nb[a].add(triangles[t + ((k + 1) % 3)]);
      nb[a].add(triangles[t + ((k + 2) % 3)]);
      triOf[a].push(t);
    }
  }
  const neighbours = nb.map((s) => [...s].sort((p, q) => p - q));
  const hullPoints = points.slice(0, hull);
  const shortcut = shortcutTest(hullPoints, delta, art, null);
  const adjacentOnHull = (v: number, w: number): boolean => w < hull && (Math.abs(w - v) === 1 || Math.abs(w - v) === hull - 1);
  const term = (now: number, before: number): number => (now <= 1 ? now : now / Math.max(1, before));
  const nu = new Array<number>(n).fill(Infinity);
  for (let v = 0; v < n; v++) {
    const isHull = v < hull;
    for (const w of neighbours[v]) {
      if (isHull && !adjacentOnHull(v, w)) continue;
      let folds = false;
      for (const t of triOf[v]) {
        const tri = [triangles[t], triangles[t + 1], triangles[t + 2]];
        if (tri.includes(w)) continue;
        const before = twiceSigned(points[tri[0]], points[tri[1]], points[tri[2]]);
        const moved = tri.map((i) => (i === v ? points[w] : points[i]));
        const after = twiceSigned(moved[0], moved[1], moved[2]);
        if (Math.sign(after) !== Math.sign(before) || Math.abs(after) < 1e-9) {
          folds = true;
          break;
        }
      }
      if (folds) continue;
      let worst = 0;
      if (isHull) {
        const other = v === (w + 1) % hull ? (v + 1) % hull : (v - 1 + hull) % hull;
        worst = Math.max(worst, distanceToSegment(points[v], points[w], points[other]) / delta);
        const [from, to] = other === (v + 1) % hull ? [w, other] : [other, w];
        if (!shortcut.valid(from, to)) worst = Math.max(worst, 1);
      }
      for (const u of neighbours[v]) {
        if (u === w) continue;
        const a = points[w];
        const b = points[u];
        const L = lengthOf(a, b);
        const L0 = lengthOf(points[v], b);
        if (amplitudeRead) {
          const now = pairs.across(weights[w], weights[u], [Math.min(w, u), Math.max(w, u)]);
          const was = pairs.across(weights[v], weights[u], [Math.min(v, u), Math.max(v, u)]);
          if (now === null || was === null) return unmeasured(undeclaredPairReason(pairs.missing!));
          worst = Math.max(worst, term((L * shareJump(weights[w], weights[u]) * now.ratio) / 4, (L0 * shareJump(weights[v], weights[u]) * was.ratio) / 4));
        }
        const rb = regionEdgeBound(a, b, regions);
        if (rb !== null) {
          const rb0 = regionEdgeBound(points[v], b, regions);
          worst = Math.max(worst, term(L / rb, rb0 === null ? 0 : L0 / rb0));
        }
        const q = need.at([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
        if (Number.isFinite(q)) {
          const q0 = need.at([(points[v][0] + b[0]) / 2, (points[v][1] + b[1]) / 2]);
          worst = Math.max(worst, term(L / q, Number.isFinite(q0) ? L0 / q0 : 0));
        }
      }
      nu[v] = Math.min(nu[v], worst);
    }
  }
  const area = new Array<number>(n).fill(0);
  for (let t = 0; t + 2 < triangles.length; t += 3) {
    const third = Math.abs(twiceSigned(points[triangles[t]], points[triangles[t + 1]], points[triangles[t + 2]])) / 6;
    for (let k = 0; k < 3; k++) area[triangles[t + k]] += third;
  }
  const local = neighbours.map((s, x) => (s.length === 0 ? 0 : r6(s.reduce((sum, y) => sum + lengthOf(points[x], points[y]), 0) / s.length)));
  const order = local.map((_, i) => i).sort((i, j) => local[i] - local[j] || i - j);
  const total = area.reduce((s, x) => s + x, 0);
  if (!(total > 0) || !Number.isFinite(total)) return unmeasured(`MQ_ALLOCATION_CONTRAST: total triangle area is ${total}; required a positive finite area for the weighted median`);
  let median = local[order[order.length - 1]];
  let acc = 0;
  for (const i of order) {
    acc += area[i];
    if (acc >= 0.5 * total) {
      median = local[i];
      break;
    }
  }
  const removable = (i: number): boolean => nu[i] < 1;
  const dense = local.map((_, i) => i).filter((i) => local[i] < median);
  const rest = local.map((_, i) => i).filter((i) => local[i] >= median);
  if (dense.length === 0) return unmeasured(`no vertex's local size is below the area-weighted median ${r6(median)} px, so there is no dense part to contrast`);
  if (rest.length === 0) return unmeasured('every vertex is below the area-weighted median local size, so there is no rest to contrast the dense part with');
  const denseRemovable = dense.filter(removable).length;
  const restRemovable = rest.filter(removable).length;
  let worstVertex = dense[0];
  for (const i of dense) if (nu[i] < nu[worstVertex]) worstVertex = i;
  return {
    measured: true,
    value: {
      contrast: r6(denseRemovable / dense.length - restRemovable / rest.length),
      economy: r6(nu.filter((x) => x < 1).length / n),
      dense: { vertices: dense.length, removableAlone: denseRemovable },
      rest: { vertices: rest.length, removableAlone: restRemovable },
      worstVertex,
    },
  };
}
