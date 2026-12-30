import { distanceToSegment, segmentsMeet } from '../mesh/polygon.ts';
import type { RefinementRegion } from './contract.ts';
import { hypot2 } from '../numeric.ts';

/** The predicate epsilon `segmentsMeet` and `prunePolygon` use (`src/mesh.ts`), for "on the boundary". */
const ON_BOUNDARY = 1e-9;

/**
 * How near a region's band's outer boundary, in drawing px, an edge's nearest
 * point has to come to count as touching it rather than entering the band —
 * the precision of "a single point on the outer boundary" in
 * `edgeIsHeldByRegion`, ten units of the `r6` grid. The refinement puts the
 * vertex it splits an edge at half of this inside the outer boundary and then
 * on the grid, which moves it by at most √2 × 5e-7 px, so the piece beyond it
 * lands inside this tolerance from either side.
 */
export const BAND_CONTACT_TOLERANCE = 1e-5;

/** Halvings of the parameter interval in the convex searches along an edge (`edgeIsHeldByRegion`): 2^-60 of an edge is below a double's resolution of it. */
const EDGE_SEARCH_STEPS = 60;

/**
 * Issue #1326: where the segment p–q leaves the closed polygon `poly` (the boundary counting as inside), or null when
 * it does not — the ends tested, then the midpoint of every piece between the parameters at which it meets an edge or
 * passes a polygon vertex, so a segment that leaves through a notch and comes back is found whether or not it crosses
 * an edge properly.
 */
export function segmentLeavesPolygon(p: Pt, q: Pt, poly: readonly Pt[]): Pt | null {
  if (!inClosedPolygon(p, poly)) return p;
  if (!inClosedPolygon(q, poly)) return q;
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return null;
  const ts = [0, 1];
  const along = (r: Pt): number => ((r[0] - p[0]) * dx + (r[1] - p[1]) * dy) / len2;
  const m = poly.length;
  for (let i = 0; i < m; i++) {
    const c = poly[i];
    const d = poly[(i + 1) % m];
    if (distanceToSegment(c, p, q) <= ON_BOUNDARY) ts.push(along(c));
    if (!segmentsMeet(p, q, c, d)) continue;
    const ex = d[0] - c[0];
    const ey = d[1] - c[1];
    const den = dx * ey - dy * ex;
    if (den !== 0) ts.push(((c[0] - p[0]) * ey - (c[1] - p[1]) * ex) / den);
  }
  const cuts = ts.filter((t) => t >= 0 && t <= 1).sort((a, b) => a - b);
  for (let k = 0; k + 1 < cuts.length; k++) {
    if (cuts[k + 1] - cuts[k] <= 1e-12) continue;
    const t = (cuts[k] + cuts[k + 1]) / 2;
    const mid: Pt = [p[0] + dx * t, p[1] + dy * t];
    if (!inClosedPolygon(mid, poly)) return mid;
  }
  return null;
}

// ---------------------------------------------------------------------------
// plane geometry
// ---------------------------------------------------------------------------

export type Pt = readonly [number, number];

/**
 * Is `p` inside or on the closed polygon? On the boundary within `ON_BOUNDARY` counts as inside.
 *
 * The rule, exactly, because `closedPolygonCentres` reproduces it bit for bit:
 * `p` is in when its `distanceToSegment` to some side `poly[i]`–`poly[i+1]`
 * is at most `ON_BOUNDARY` (1e-9 px) — a point on an edge or at a vertex is in,
 * whatever the ray says; otherwise by **even-odd** parity of a ray towards +x,
 * where the side from `poly[j]` to `poly[i]` (`j` the one before `i`) crosses
 * when exactly one of its ends has a y strictly greater than `p`'s — `yi > py`
 * differs from `yj > py`, so the half-open rule counts a vertex at `p`'s height
 * once and a horizontal side never — at
 * `xc = ((xj − xi)·(py − yi)) / (yj − yi) + xi`, and the crossing counts when
 * `px < xc` strictly.
 */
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

/**
 * A fault planted on purpose in `closedPolygonCentres`, for the mesh-quality
 * suite's negative control: `'crossing-half-pixel'` moves every ray crossing
 * half a pixel towards +x. `regionRows` plants none.
 */
export type ScanlinePlant = 'crossing-half-pixel';

/**
 * Which pixel centres of a `w`×`h` grid lie in or on a closed polygon given
 * in drawing px — `inClosedPolygon` of every centre `((x + 0.5) / scale,
 * (y + 0.5) / scale)`, 1 where it is true, by scanline (issue #1263).
 *
 * The same decision, not a cleaner one: each row's crossings are the sides
 * `inClosedPolygon` counts for that row's centre height, by its own
 * half-open test, at the `xc` it computes with the same expression in the same
 * order, so they are the same doubles; sorted, the number of them a centre
 * lies strictly left of is the number its ray counts, and its parity is the
 * answer. The boundary band is then added side by side, each centre near a
 * side tested with `distanceToSegment` against `ON_BOUNDARY` — the predicate's
 * own test — so a centre on an edge or at a vertex is in exactly when the
 * predicate says so. The rows and columns visited around a side are widened by
 * a pixel past where it can reach, and only the exact tests decide.
 *
 * O(rows × sides + pixels) where testing every centre against every side is
 * O(pixels × sides).
 */
export function closedPolygonCentres(poly: readonly Pt[], w: number, h: number, scale: number, plant: ScanlinePlant | null = null): Uint8Array {
  const marks = new Uint8Array(w * h);
  const n = poly.length;
  if (n === 0 || w <= 0 || h <= 0) return marks;
  const cx = (x: number): number => (x + 0.5) / scale;
  const cy = (y: number): number => (y + 0.5) / scale;
  const shift = plant === 'crossing-half-pixel' ? 0.5 / scale : 0;
  /** The grid row or column of a drawing coordinate, rounded one way and widened by `slack`; NaN visits nothing. */
  const cellOf = (v: number, round: (u: number) => number, slack: number, size: number): number => {
    const c = round(v * scale - 0.5) + slack;
    if (Number.isNaN(c)) return slack < 0 ? size : -1;
    return c;
  };

  // Even-odd: per row, the crossings of a ray towards +x from the row's centre height.
  const crossings: Array<number[] | undefined> = new Array<number[] | undefined>(h);
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const y0 = Math.max(0, cellOf(Math.min(yi, yj), Math.floor, -1, h));
    const y1 = Math.min(h - 1, cellOf(Math.max(yi, yj), Math.ceil, 1, h));
    for (let y = y0; y <= y1; y++) {
      const py = cy(y);
      if (yi > py !== yj > py) {
        let row = crossings[y];
        if (row === undefined) {
          row = [];
          crossings[y] = row;
        }
        row.push(((xj - xi) * (py - yi)) / (yj - yi) + xi + shift);
      }
    }
  }
  for (let y = 0; y < h; y++) {
    const row = crossings[y];
    if (row === undefined) continue;
    row.sort((a, b) => a - b);
    const x0 = Math.max(0, cellOf(row[0], Math.floor, -1, w));
    const x1 = Math.min(w - 1, cellOf(row[row.length - 1], Math.ceil, 1, w));
    let left = 0;
    for (let x = x0; x <= x1; x++) {
      const px = cx(x);
      while (left < row.length && !(px < row[left])) left++;
      if ((row.length - left) & 1) marks[y * w + x] = 1;
    }
  }

  // On the boundary: within ON_BOUNDARY of a side. Per side, the rows its ends span and, per row, the columns
  // the side passes within a pixel of that row's centre height, each widened by a pixel; the exact test decides.
  const unit = 1 / scale;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const y0 = Math.max(0, cellOf(Math.min(a[1], b[1]), Math.floor, -1, h));
    const y1 = Math.min(h - 1, cellOf(Math.max(a[1], b[1]), Math.ceil, 1, h));
    const dy = b[1] - a[1];
    for (let y = y0; y <= y1; y++) {
      let lo = Math.min(a[0], b[0]);
      let hi = Math.max(a[0], b[0]);
      if (dy !== 0) {
        const py = cy(y);
        const t0 = Math.max(0, Math.min(1, (py - unit - a[1]) / dy));
        const t1 = Math.max(0, Math.min(1, (py + unit - a[1]) / dy));
        const xa = a[0] + (b[0] - a[0]) * t0;
        const xb = a[0] + (b[0] - a[0]) * t1;
        lo = Math.min(xa, xb);
        hi = Math.max(xa, xb);
      }
      const x0 = Math.max(0, cellOf(lo, Math.floor, -1, w));
      const x1 = Math.min(w - 1, cellOf(hi, Math.ceil, 1, w));
      for (let x = x0; x <= x1; x++) {
        const k = y * w + x;
        if (marks[k]) continue;
        if (distanceToSegment([cx(x), cy(y)], a, b) <= ON_BOUNDARY) marks[k] = 1;
      }
    }
  }
  return marks;
}

/** Does the segment `a`–`b` meet the closed polygon — an endpoint inside or on it, or any crossing or touch? */
export function segmentMeetsPolygon(a: Pt, b: Pt, poly: readonly Pt[]): boolean {
  if (inClosedPolygon(a, poly) || inClosedPolygon(b, poly)) return true;
  const n = poly.length;
  for (let i = 0; i < n; i++) if (segmentsMeet(a, b, poly[i], poly[(i + 1) % n])) return true;
  return false;
}

/** Distance between two segments that do not meet: the nearest of the four endpoint-to-segment distances. */
function segmentDistance(a: Pt, b: Pt, c: Pt, d: Pt): number {
  return Math.min(distanceToSegment(a, c, d), distanceToSegment(b, c, d), distanceToSegment(c, a, b), distanceToSegment(d, a, b));
}

/** Distance to the nearest polygon edge after segmentMeetsPolygon ruled out contact. */
function disjointDistance(a: Pt, b: Pt, poly: readonly Pt[]): number {
  let best = Infinity;
  const n = poly.length;
  for (let i = 0; i < n; i++) best = Math.min(best, segmentDistance(a, b, poly[i], poly[(i + 1) % n]));
  return best;
}

/**
 * The parameter in `[0, 1]` along `a`–`b` nearest which `c`–`d` lies — the
 * minimum of the distance from `a + t(b − a)` to the segment `c`–`d`, which is
 * convex in `t`, found by golden-section search. A flat minimum (parallel
 * segments) returns some point of it; the callers never read one there.
 */
function nearestParameter(a: Pt, b: Pt, c: Pt, d: Pt): number {
  const at = (t: number): number => distanceToSegment([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], c, d);
  const g = (Math.sqrt(5) - 1) / 2;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < EDGE_SEARCH_STEPS; i++) {
    const p = hi - g * (hi - lo);
    const q = lo + g * (hi - lo);
    if (at(p) <= at(q)) hi = q;
    else lo = p;
  }
  return (lo + hi) / 2;
}

/**
 * Does `a`–`b` run along the outer boundary of a band of width `transition`
 * for a positive length — some polygon edge it overlaps in projection by more
 * than `BAND_CONTACT_TOLERANCE`, at that edge's perpendicular distance
 * `transition` (within the tolerance) at both ends of the overlap, so at every
 * point between them? The caller has already found the edge's nearest approach
 * to the polygon within the tolerance of `transition`.
 */
function runsAlongOuterBoundary(a: Pt, b: Pt, poly: readonly Pt[], transition: number): boolean {
  const length = hypot2(b[0] - a[0], b[1] - a[1]);
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const c = poly[i];
    const e = poly[(i + 1) % n];
    const side = hypot2(e[0] - c[0], e[1] - c[1]);
    if (side === 0) continue;
    const ux = (e[0] - c[0]) / side;
    const uy = (e[1] - c[1]) / side;
    const sa = (a[0] - c[0]) * ux + (a[1] - c[1]) * uy;
    const sb = (b[0] - c[0]) * ux + (b[1] - c[1]) * uy;
    let t0 = 0;
    let t1 = 1;
    if (sa === sb) {
      if (sa < 0 || sa > side) continue;
    } else {
      const p = (0 - sa) / (sb - sa);
      const q = (side - sa) / (sb - sa);
      t0 = Math.max(0, Math.min(p, q));
      t1 = Math.min(1, Math.max(p, q));
    }
    if ((t1 - t0) * length <= BAND_CONTACT_TOLERANCE) continue;
    const off = (t: number): number => Math.abs(ux * (a[1] + (b[1] - a[1]) * t - c[1]) - uy * (a[0] + (b[0] - a[0]) * t - c[0]));
    if (Math.abs(off(t0) - transition) <= BAND_CONTACT_TOLERANCE && Math.abs(off(t1) - transition) <= BAND_CONTACT_TOLERANCE) return true;
  }
  return false;
}

/**
 * [agreed, rig-parts#126] Is the edge `a`–`b` held by `region` — does the
 * region's density bound (`MQ_MAX_EDGE` or `MQ_TRANSITION`) apply to it? The
 * one definition both `measureMeshQuality` and `reduceMesh`'s refinement read.
 *
 * The region's active domain is its closed polygon and, when `transition > 0`,
 * the band of that width outside it. An edge is held when it meets that domain,
 * except for one case: its intersection with the domain is a **single point on
 * the band's outer boundary** and the rest of the edge lies outside — an edge
 * that only touches the band from outside is exempt.
 *
 * - An edge that meets the closed polygon is held, whatever the band.
 * - With `transition: 0` there is no outer band, and a contact with the
 *   authored boundary is held under the closed-region rule — never exempt.
 * - A positive-length intersection is held, including a segment lying along
 *   the band's outer boundary.
 * - Two separate touches of the outer boundary are two points, not one, and
 *   the edge is held.
 *
 * "On the outer boundary" is within `BAND_CONTACT_TOLERANCE`. Each region is
 * read on its own: an exemption from one never removes another's bound.
 */
export function edgeIsHeldByRegion(a: readonly [number, number], b: readonly [number, number], region: RefinementRegion): boolean {
  return heldDistance(a, b, region) !== null;
}

/** Return the distance with the decision so density rows need no second polygon walk. */
export function heldDistance(a: Pt, b: Pt, region: RefinementRegion): number | null {
  const poly: readonly Pt[] = region.polygon;
  if (segmentMeetsPolygon(a, b, poly)) return 0;
  const transition = region.transition;
  if (!(transition > 0)) return null;
  const d = disjointDistance(a, b, poly);
  if (d > transition) return null;
  if (d < transition - BAND_CONTACT_TOLERANCE) return d;
  if (runsAlongOuterBoundary(a, b, poly, transition)) return d;
  // Where on the edge each polygon side is touched: one point, or several apart.
  const length = hypot2(b[0] - a[0], b[1] - a[1]);
  let first = Infinity;
  let last = -Infinity;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const c = poly[i];
    const e = poly[(i + 1) % n];
    if (segmentDistance(a, b, c, e) > transition) continue;
    const t = nearestParameter(a, b, c, e);
    first = Math.min(first, t);
    last = Math.max(last, t);
  }
  return (last - first) * length > BAND_CONTACT_TOLERANCE ? d : null;
}
