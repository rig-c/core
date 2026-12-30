import { distanceToSegment } from '../mesh/polygon.ts';
import type { RefinementRegion } from '../meshquality.ts';
import { BAND_CONTACT_TOLERANCE, edgeIsHeldByRegion } from '../meshquality/polygon.ts';
import { inRegionOrBand } from './polygon.ts';
import type { Pt } from './state.ts';

/** How many halvings toward a point known to lie in a region's band the split search tries before it says none was found. */
const SPLIT_SEARCH_STEPS = 40;

/** Iterations of the convex searches `offsetExit` runs along an edge: 2^-60 of an edge is below a double's resolution of it. */
const EXIT_SEARCH_STEPS = 60;

// ---------------------------------------------------------------------------
// refinement (§5)
// ---------------------------------------------------------------------------

/** Where to split edge a–b for `region`: its midpoint when that is in the region or its band, else the point inside them nearest the midpoint. */
export function splitPoint(r6: (value: number) => number, a: Pt, b: Pt, region: RefinementRegion): Pt | null {
  const at = (t: number): Pt => [r6(a[0] + (b[0] - a[0]) * t), r6(a[1] + (b[1] - a[1]) * t)];
  const usable = (q: Pt): boolean => inRegionOrBand(q, region) && !(q[0] === a[0] && q[1] === a[1]) && !(q[0] === b[0] && q[1] === b[1]);
  if (usable(at(0.5))) return at(0.5);
  // The parameters where the inside of the region or its band can begin or end: crossings of the
  // polygon's edges and the feet of its vertices; the inside point nearest the midpoint is among them.
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const ts = new Set<number>();
  const poly = region.polygon;
  for (let i = 0; i < poly.length; i++) {
    const c = poly[i];
    const d = poly[(i + 1) % poly.length];
    ts.add(Math.max(0, Math.min(1, ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy) / len2)));
    const ex = d[0] - c[0];
    const ey = d[1] - c[1];
    const den = dx * ey - dy * ex;
    if (Math.abs(den) > 1e-12) {
      const t = ((c[0] - a[0]) * ey - (c[1] - a[1]) * ex) / den;
      const u = ((c[0] - a[0]) * dy - (c[1] - a[1]) * dx) / den;
      if (t >= 0 && t <= 1 && u >= -1e-9 && u <= 1 + 1e-9) ts.add(t);
    }
  }
  const candidates = [...ts].filter((t) => t > 0 && t < 1 && usable(at(t))).sort((p, q) => Math.abs(p - 0.5) - Math.abs(q - 0.5) || p - q);
  if (candidates.length > 0) return at(candidates[0]);
  // A point of the edge in the band only at an endpoint: halve towards it from the midpoint.
  for (const end of [0, 1]) {
    if (!inRegionOrBand(end === 0 ? a : b, region)) continue;
    let t = 0.5;
    for (let i = 0; i < SPLIT_SEARCH_STEPS; i++) {
      t = (t + end) / 2;
      if (usable(at(t))) return at(t);
    }
  }
  return null;
}

/**
 * The parameter, from `inner` (0) to `outer` (1), of the point of the edge
 * nearest `outer` that lies within `level` of `region`'s polygon — where the
 * edge last leaves that offset of the polygon on its way to `outer` — or null
 * when no point of it comes that near. `outer` lies further than `level`, so
 * walking back from it the offset is first met where some polygon side is
 * exactly `level` away: the largest such parameter over the sides. Each side's
 * distance is convex along the edge, so its minimum is found by golden section
 * and the last parameter within `level` by bisection from there towards `outer`.
 */
function offsetExit(inner: Pt, outer: Pt, poly: readonly Pt[], level: number): number | null {
  const at = (t: number): Pt => [inner[0] + (outer[0] - inner[0]) * t, inner[1] + (outer[1] - inner[1]) * t];
  const g = (Math.sqrt(5) - 1) / 2;
  let best: number | null = null;
  for (let i = 0; i < poly.length; i++) {
    const c = poly[i];
    const e = poly[(i + 1) % poly.length];
    const f = (t: number): number => distanceToSegment(at(t), c, e);
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < EXIT_SEARCH_STEPS; k++) {
      const p = hi - g * (hi - lo);
      const q = lo + g * (hi - lo);
      if (f(p) <= f(q)) hi = q;
      else lo = p;
    }
    let inside = (lo + hi) / 2;
    if (f(inside) > level) continue;
    let outside = 1;
    for (let k = 0; k < EXIT_SEARCH_STEPS; k++) {
      const mid = (inside + outside) / 2;
      if (f(mid) <= level) inside = mid;
      else outside = mid;
    }
    if (best === null || inside > best) best = inside;
  }
  return best;
}

/**
 * [agreed, rig-parts#126] A split of `inner`–`outer` where it leaves
 * `region`'s band, so that the piece to `outer` only touches the band's outer
 * boundary and is exempt by `edgeIsHeldByRegion` — the one definition the
 * measurement reads. The split is put half of `BAND_CONTACT_TOLERANCE` inside
 * the outer boundary, then on the `r6` grid, so it lies inside the band (P16's
 * checkable form) and within the tolerance of its edge. Null when there is no
 * band, no point of the edge comes that near the polygon, or the point found
 * is an end or fails either condition — each re-checked rather than assumed.
 */
export function outerSplit(r6: (value: number) => number, inner: Pt, outer: Pt, region: RefinementRegion): Pt | null {
  if (!(region.transition > 0)) return null;
  const t = offsetExit(inner, outer, region.polygon, region.transition - BAND_CONTACT_TOLERANCE / 2);
  if (t === null) return null;
  const q: Pt = [r6(inner[0] + (outer[0] - inner[0]) * t), r6(inner[1] + (outer[1] - inner[1]) * t)];
  if ((q[0] === inner[0] && q[1] === inner[1]) || (q[0] === outer[0] && q[1] === outer[1])) return null;
  return inRegionOrBand(q, region) && !edgeIsHeldByRegion(q, outer, region) ? q : null;
}
