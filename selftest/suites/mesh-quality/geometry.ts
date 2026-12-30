import { type MqPt } from '../../support/mesh-quality-probes.ts';
import {
  type SourceMesh, type AlphaMask, type SourceFrame, type MeasureTargets, type MeshMeasureInput,
  type MeshQualityReport, type MeasureRow, type ReducedMesh, BAND_CONTACT_TOLERANCE,
  type RefinementRegion, type Termination,
} from '../../../src/mesh.ts';
import { cropToSpineY } from '../../../src/transform.ts';

/**
 * A mesh over `points` (hull first, in order) whose triangles are each turned
 * counter-clockwise in Spine world — read through `cropToSpineY`, the one place
 * the conversion lives — with UVs over the frame.
 */
export function mqMesh(points: MqPt[], triangles: number[], hull: number, frameHeight: number, frameWidth: number): SourceMesh {
  const tris = triangles.slice();
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [points[tris[t]], points[tris[t + 1]], points[tris[t + 2]]];
    const ay = cropToSpineY(a[1], frameHeight);
    const twice = (b[0] - a[0]) * (cropToSpineY(c[1], frameHeight) - ay) - (c[0] - a[0]) * (cropToSpineY(b[1], frameHeight) - ay);
    if (twice < 0) [tris[t + 1], tris[t + 2]] = [tris[t + 2], tris[t + 1]];
  }
  return { points, uvs: points.flatMap(([x, y]) => [x / frameWidth, y / frameHeight]), triangles: tris, hull, weights: null };
}

/** A fan from the last point over a hull of the others. */
export function mqFan(hull: MqPt[], centre: MqPt, frameWidth: number, frameHeight: number): SourceMesh {
  const n = hull.length;
  const triangles: number[] = [];
  for (let i = 0; i < n; i++) triangles.push(i, n, (i + 1) % n);
  return mqMesh([...hull, centre], triangles, n, frameHeight, frameWidth);
}

export function mqInput(mask: AlphaMask, frame: SourceFrame, source: SourceMesh, targets: MeasureTargets, extra: Partial<MeshMeasureInput> = {}): MeshMeasureInput {
  return {
    id: 'probe',
    attachment: { skin: null, slot: 'probe-slot', attachment: 'probe' },
    art: { mask, threshold: 1, frame },
    source,
    targets,
    referenceHull: null,
    minArtSamples: 1,
    regionArtSamples: targets.regions.map((r) => ({ region: r.name, minArtSamples: 1 })),
    protect: null,
    influences: null,
    boneOrder: null,
    preset: null,
    ...extra,
  };
}

export function mqRows(report: MeshQualityReport): MeasureRow[] {
  return report.candidates[0]?.geometry?.rows ?? [];
}

export function mqRow(report: MeshQualityReport, code: string, region: string | null = null, connectivity?: 4 | 8): MeasureRow | undefined {
  return mqRows(report).find((r) => r.code === code && r.object.region === region && (connectivity === undefined || r.art?.connectivity === connectivity));
}

/** A row as one phrase: code, state, value, bound and worst. */
export function mqSay(row: MeasureRow | undefined): string {
  if (row === undefined) return '(no row)';
  const bound = row.bound === null ? 'no bound' : `${row.bound.op} ${row.bound.value}`;
  return `${row.code}${row.object.region === null ? '' : `[${row.object.region}]`}${row.art?.connectivity ? `/${row.art.connectivity}` : ''} ${row.state} ${row.value ?? '—'} (${bound}) worst ${JSON.stringify(row.worst?.at ?? null)}`;
}

/** Distance from a point to a segment — the test's own, so a distance it checks is not the module's reading of itself. */
export function mqPointSegment(p: MqPt, a: MqPt, b: MqPt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
}

/** Distance from a segment to a convex rectangle it does not meet: the nearest of the endpoint and corner distances. */
export function mqSegmentRect(a: MqPt, b: MqPt, rect: MqPt[]): number {
  let d = Infinity;
  for (let i = 0; i < rect.length; i++) {
    const c = rect[i];
    const e = rect[(i + 1) % rect.length];
    d = Math.min(d, mqPointSegment(a, c, e), mqPointSegment(b, c, e), mqPointSegment(c, a, b));
  }
  return d;
}

export const mqSquare = (cx: number, cy: number, half: number): MqPt[] => [
  [cx - half, cy - half],
  [cx + half, cy - half],
  [cx + half, cy + half],
  [cx - half, cy + half],
];

/**
 * A lattice of nx × ny cells over the rectangle x0..x1 × y0..y1: the perimeter
 * first in walk order from the top-left corner, then the interior row-major —
 * the arrangement `checkHullOrder` asks for — each cell two triangles with the
 * diagonal alternating, turned counter-clockwise in Spine world by `mqMesh`.
 */
export function mqGrid(x0: number, y0: number, x1: number, y1: number, nx: number, ny: number, frameWidth: number, frameHeight: number): SourceMesh {
  const at = (i: number, j: number): MqPt => [x0 + ((x1 - x0) * i) / nx, y0 + ((y1 - y0) * j) / ny];
  const ring: Array<[number, number]> = [];
  for (let i = 0; i < nx; i++) ring.push([i, 0]);
  for (let j = 0; j < ny; j++) ring.push([nx, j]);
  for (let i = nx; i > 0; i--) ring.push([i, ny]);
  for (let j = ny; j > 0; j--) ring.push([0, j]);
  const index = new Map<string, number>();
  const points: MqPt[] = [];
  for (const [i, j] of ring) {
    index.set(`${i},${j}`, points.length);
    points.push(at(i, j));
  }
  const hullCount = points.length;
  for (let j = 1; j < ny; j++) {
    for (let i = 1; i < nx; i++) {
      index.set(`${i},${j}`, points.length);
      points.push(at(i, j));
    }
  }
  const v = (i: number, j: number): number => index.get(`${i},${j}`)!;
  const triangles: number[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if ((i + j) % 2 === 0) triangles.push(v(i, j), v(i + 1, j), v(i + 1, j + 1), v(i, j), v(i + 1, j + 1), v(i, j + 1));
      else triangles.push(v(i, j), v(i + 1, j), v(i, j + 1), v(i + 1, j), v(i + 1, j + 1), v(i, j + 1));
    }
  }
  return mqMesh(points, triangles, hullCount, frameHeight, frameWidth);
}

/** Inside or on a polygon, by the test's own ray cast and its own segment distance. */
function mqInPolygon(p: MqPt, poly: readonly MqPt[]): boolean {
  for (let i = 0; i < poly.length; i++) if (mqPointSegment(p, poly[i], poly[(i + 1) % poly.length]) <= 1e-9) return true;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Does a segment meet a rectangle given by its four corners — an end inside, or a crossing? The test's own. */
export function mqSegmentMeetsRect(a: MqPt, b: MqPt, rect: readonly MqPt[]): boolean {
  if (mqInPolygon(a, rect) || mqInPolygon(b, rect)) return true;
  const cross = (o: MqPt, p: MqPt, q: MqPt): number => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  for (let i = 0; i < rect.length; i++) {
    const c = rect[i];
    const d = rect[(i + 1) % rect.length];
    const d1 = cross(a, b, c);
    const d2 = cross(a, b, d);
    const d3 = cross(c, d, a);
    const d4 = cross(c, d, b);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  }
  return false;
}

/** The edges of a reduced mesh as index pairs, read off its `edges` (index × 2). */
export function mqEdgePairs(mesh: ReducedMesh): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < mesh.edges.length; i += 2) out.push([mesh.edges[i] / 2, mesh.edges[i + 1] / 2]);
  return out;
}

/**
 * The test's own reading of rig-parts#126's exemption over a rectangular
 * region, independent of `edgeIsHeldByRegion`: an edge that meets the
 * rectangle is held; with no band nothing else is; otherwise the edge is
 * sampled at `MQ_EDGE_SAMPLES` points and held when it comes within
 * `transition` (less `MQ_CONTACT`) anywhere, or when its samples within
 * `MQ_CONTACT` of the band's outer boundary span more than one sample step — a
 * run along the boundary or two touches, rather than one point. `MQ_CONTACT`
 * is the precision the module states for "on the outer boundary".
 */
const MQ_EDGE_SAMPLES = 4001;
export const MQ_CONTACT = BAND_CONTACT_TOLERANCE;
export function mqHeldByRect(p: MqPt, q: MqPt, region: RefinementRegion): boolean {
  const rect = region.polygon;
  if (mqSegmentMeetsRect(p, q, rect)) return true;
  if (!(region.transition > 0)) return false;
  const d = mqSegmentRect(p, q, rect);
  if (d > region.transition) return false;
  if (d < region.transition - MQ_CONTACT) return true;
  const near: number[] = [];
  for (let k = 0; k < MQ_EDGE_SAMPLES; k++) {
    const t = k / (MQ_EDGE_SAMPLES - 1);
    const s: MqPt = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    let e = Infinity;
    for (let i = 0; i < rect.length; i++) e = Math.min(e, mqPointSegment(s, rect[i], rect[(i + 1) % rect.length]));
    if (e <= region.transition + MQ_CONTACT) near.push(k);
  }
  return near.length > 0 && near[near.length - 1] - near[0] > 1;
}

/**
 * §5's `L(R)` read again by the test over a rectangular region: every edge that
 * meets it at most `maxEdgeLength`, and every other edge the region holds
 * (`mqHeldByRect`, the test's own reading of the exemption) at most
 * `L0 + grade·d` — the edges over, as phrases; empty when the bound holds.
 */
export function mqOverBound(mesh: ReducedMesh, region: RefinementRegion): string[] {
  const over: string[] = [];
  for (const [a, b] of mqEdgePairs(mesh)) {
    const p = mesh.points[a];
    const q = mesh.points[b];
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
    let bound: number | null = null;
    if (mqSegmentMeetsRect(p, q, region.polygon)) bound = region.maxEdgeLength;
    else if (mqHeldByRect(p, q, region)) bound = region.maxEdgeLength + region.grade * mqSegmentRect(p, q, region.polygon);
    if (bound !== null && length > bound + 1e-6) over.push(`edge ${a}–${b} ${length.toFixed(6)} > ${bound.toFixed(6)}`);
  }
  return over;
}

/** In the closed region or within its band — P16's checkable form, read by the test's own geometry. */
export function mqInRegionOrBand(p: MqPt, region: RefinementRegion): boolean {
  if (mqInPolygon(p, region.polygon)) return true;
  let d = Infinity;
  for (let i = 0; i < region.polygon.length; i++) d = Math.min(d, mqPointSegment(p, region.polygon[i], region.polygon[(i + 1) % region.polygon.length]));
  return d <= region.transition;
}

/** A termination as one phrase. */
export function mqSayEnd(t: Termination | null): string {
  if (t === null) return 'no termination';
  if (t.reason === 'no-further-valid-reduction') return `${t.reason} after ${t.candidatesTried} candidate(s), blocked by ${t.blockingConstraint}`;
  if (t.reason === 'budget-exhausted') return `${t.reason} after ${t.candidatesTried} of ${t.budget}, ${t.result}`;
  if (t.reason === 'replayed-to-accepted-step') return `${t.reason} at accepted step ${t.acceptedSteps} after ${t.candidatesTried} candidate(s)`;
  return `${t.reason} ${t.code}: ${t.detail}`;
}
