import { distanceToSegment } from '../mesh/polygon.ts';
import type { RefinementRegion } from '../meshquality.ts';
import type { Pt } from './state.ts';

/** The predicate epsilon `segmentsMeet` and `prunePolygon` use (`src/mesh.ts`), for "on the boundary". */
export const ON_BOUNDARY = 1e-9;

// ---------------------------------------------------------------------------
// plane geometry the steps need (the rows' own geometry stays in meshquality.ts)
// ---------------------------------------------------------------------------

export function inClosedPolygon(p: Pt, poly: readonly Pt[]): boolean {
  const n = poly.length;
  for (let i = 0; i < n; i++) if (distanceToSegment(p, poly[i], poly[(i + 1) % n]) <= ON_BOUNDARY) return true;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function distanceToBoundary(p: Pt, poly: readonly Pt[]): number {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) d = Math.min(d, distanceToSegment(p, poly[i], poly[(i + 1) % poly.length]));
  return d;
}

/** Is `p` in the closed region or within its band — the set P16's checkable form confines an insertion to? */
export function inRegionOrBand(p: Pt, region: RefinementRegion): boolean {
  return inClosedPolygon(p, region.polygon) || (region.transition > 0 && distanceToBoundary(p, region.polygon) <= region.transition);
}
