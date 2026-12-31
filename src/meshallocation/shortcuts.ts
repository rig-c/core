import { MeshError } from '../mesh/geometry.ts';
import { distanceToSegment } from '../mesh/polygon.ts';
import { closedPolygonCentres } from '../meshquality/polygon.ts';
import type { AllocationArt, AllocationPlant, Pt } from './contract.ts';
import { finitePoint } from './geometry.ts';

// ---------------------------------------------------------------------------
// MQ_BOUNDARY_NECESSARY — B*
// ---------------------------------------------------------------------------

/** How close the search along a chord brings a piece before it stops, px: `HAUSDORFF_TOLERANCE`'s figure. */
const CHORD_TOLERANCE = 1e-9;
/** On the chord within this, px, a pixel centre is not cut off by it — `ON_BOUNDARY`'s figure. */
const ON_CHORD = 1e-9;

/**
 * Is the furthest point of the chord `a`–`b` from the open polyline `run`
 * more than `delta`? Exact up to `CHORD_TOLERANCE`, by the branch and bound
 * `directedHausdorff` (`src/meshquality.ts`) uses: the distance to one segment
 * is convex along the chord, so on a piece it is at most the larger of its end
 * values, and the distance to the run is the minimum over its segments.
 */
function chordLeavesRun(a: Pt, b: Pt, run: readonly Pt[], delta: number): boolean {
  const m = run.length - 1;
  const toEach = (p: Pt): Float64Array => {
    const out = new Float64Array(m);
    for (let j = 0; j < m; j++) {
      out[j] = distanceToSegment(p, run[j], run[j + 1]);
      // NaN would defeat both pruning comparisons at every level of the search.
      if (!Number.isFinite(out[j])) throw new MeshError(`MQ_BOUNDARY_NECESSARY: distance from [${p}] to run segment ${j} is ${out[j]}; required a finite distance`);
    }
    return out;
  };
  const minOf = (g: Float64Array): number => {
    let v = Infinity;
    for (let j = 0; j < m; j++) v = Math.min(v, g[j]);
    return v;
  };
  const at = (t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const g0 = toEach(a);
  const g1 = toEach(b);
  if (minOf(g0) > delta || minOf(g1) > delta) return true;
  const stack: Array<{ t0: number; t1: number; g0: Float64Array; g1: Float64Array; depth: number }> = [{ t0: 0, t1: 1, g0, g1, depth: 0 }];
  while (stack.length > 0) {
    const piece = stack.pop()!;
    let upper = Infinity;
    for (let j = 0; j < m; j++) upper = Math.min(upper, Math.max(piece.g0[j], piece.g1[j]));
    if (upper <= delta + CHORD_TOLERANCE || piece.depth >= 64) continue;
    const tm = (piece.t0 + piece.t1) / 2;
    const gm = toEach(at(tm));
    if (minOf(gm) > delta) return true;
    stack.push({ t0: piece.t0, t1: tm, g0: piece.g0, g1: gm, depth: piece.depth + 1 });
    stack.push({ t0: tm, t1: piece.t1, g0: gm, g1: piece.g1, depth: piece.depth + 1 });
  }
  return false;
}

/**
 * Whether the outline `hull` may skip forward from `hull[i]` to `hull[j]`:
 * every skipped vertex within `delta` of the chord, the chord within `delta`
 * of the skipped run (both exact), and — unless planted out — no art pixel
 * centre inside the hull and strictly inside the sliver the chord cuts off
 * (even-odd over the run closed by the chord; a centre on the chord is kept).
 */
export function shortcutTest(hull: readonly Pt[], delta: number, art: AllocationArt, plant: AllocationPlant | null): { valid: (i: number, j: number) => boolean; tests: () => number } {
  const n = hull.length;
  if (n < 3) throw new MeshError(`MQ_BOUNDARY_NECESSARY: hull has ${n} vertices; required at least 3`);
  if (!Number.isFinite(delta) || delta < 0) throw new MeshError(`MQ_BOUNDARY_NECESSARY: delta is ${delta}; required a finite deviation of 0 px or more`);
  for (let i = 0; i < n; i++) {
    if (!finitePoint(hull[i])) throw new MeshError(`MQ_BOUNDARY_NECESSARY: hull[${i}] is ${hull[i]}; required two finite coordinates`);
  }
  const { mask, bits, scale } = art;
  const w = mask.width;
  const h = mask.height;
  let inside: Uint8Array | null = null;
  let tests = 0;
  const valid = (i: number, j: number): boolean => {
    if (!Number.isInteger(i) || i < 0 || i >= n || !Number.isInteger(j) || j < 0 || j >= n) {
      throw new MeshError(`MQ_BOUNDARY_NECESSARY: shortcut [${i}, ${j}] requires integer hull indices in [0, ${n})`);
    }
    const k = (j - i + n) % n;
    if (k < 2) return true;
    tests++;
    const run: Pt[] = [];
    for (let s = 0; s <= k; s++) run.push(hull[(i + s) % n]);
    const a = hull[i];
    const b = hull[j];
    for (let s = 1; s < k; s++) if (distanceToSegment(run[s], a, b) > delta) return false;
    if (chordLeavesRun(a, b, run, delta)) return false;
    if (plant === 'bstar-ignores-art') return true;
    if (inside === null) inside = closedPolygonCentres(hull, w, h, scale);
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of run) {
      x0 = Math.min(x0, p[0]);
      y0 = Math.min(y0, p[1]);
      x1 = Math.max(x1, p[0]);
      y1 = Math.max(y1, p[1]);
    }
    const gy0 = Math.max(0, Math.floor(y0 * scale) - 1);
    const gy1 = Math.min(h - 1, Math.ceil(y1 * scale));
    const gx0 = Math.max(0, Math.floor(x0 * scale) - 1);
    const gx1 = Math.min(w - 1, Math.ceil(x1 * scale));
    for (let y = gy0; y <= gy1; y++) {
      for (let x = gx0; x <= gx1; x++) {
        const cell = y * w + x;
        if (!inside[cell] || !bits[cell]) continue;
        const c: Pt = [(x + 0.5) / scale, (y + 0.5) / scale];
        if (distanceToSegment(c, a, b) <= ON_CHORD) continue;
        let odd = false;
        for (let p = 0, q = run.length - 1; p < run.length; q = p++) {
          const [xp, yp] = run[p];
          const [xq, yq] = run[q];
          if (yp > c[1] !== yq > c[1] && c[0] < ((xq - xp) * (c[1] - yp)) / (yq - yp) + xp) odd = !odd;
        }
        if (odd) return false;
      }
    }
    return true;
  };
  return { valid, tests: () => tests };
}
