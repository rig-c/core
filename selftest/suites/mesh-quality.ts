import {
  BLINK,
  blinkAlpha,
  blinkEdgeSamples,
  blinkSource,
  BLINK_T,
  blinkReductionInput,
  simplifiedLine,
  BLINK_BOUND,
  blinkShare,
  edgeDisplacement as blinkEdgeDisplacement,
  carriedShare as blinkCarriedShare,
} from '../../fixtures/blink.ts';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { codeOnly } from '../support/code-only.ts';
import { srcPopulation } from '../support/core-source-scan.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { type MqPt, mqMask, mqFrame, mvSource, MV_W, MV_H, MV_BEND } from '../support/mesh-quality-probes.ts';
import { reportCase, probeDetail } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { areaBand, triangleAreas } from '../../src/areaband.ts';
import {
  type SourceMesh,
  type AlphaMask,
  type SourceFrame,
  type MeasureTargets,
  type MeshMeasureInput,
  type MeshQualityReport,
  type MeasureRow,
  type ReducedMesh,
  BAND_CONTACT_TOLERANCE,
  type RefinementRegion,
  type Termination,
  type MotionAmplitude,
  r6,
  inClosedPolygon,
  type ArtFitBounds,
  measureMeshQuality,
  MeshReductionError,
  MeshError,
  type ProtectedFeatures,
  type MeshReductionInput,
  reduceMesh,
  type DeformTimelineInput,
  measureAuthoredMeshFit,
  rasteriseTriangles,
  earClip,
  writeMeshQualityReport,
  type RemappedDeformKey,
  edgeIsHeldByRegion,
  type ReductionPlant,
  type MeshReductionResult,
  reduceMeshWith,
  measureMeshQualityWith,
  measureMeshQualityStep,
  squaredDistanceToSet,
  authoredMeshFitOf,
  closedPolygonCentres,
  type ReplayPlant,
  measureMeshQualityPlanted,
  type AttemptObserver,
  type NamedLine,
  type AcceptedOperation,
  type Retriangulation,
} from '../../src/mesh.ts';
import { type AllocationPlant, boundaryNecessity } from '../../src/meshallocation.ts';
import {
  artRastersOf,
  stepRastersOf,
  type ArtRasters,
  type StepRasterPlant,
  type StepRasterTally,
} from '../../src/meshrasters.ts';
import { cropToSpineY } from '../../src/transform.ts';

/**
 * A mesh over `points` (hull first, in order) whose triangles are each turned
 * counter-clockwise in Spine world — read through `cropToSpineY`, the one place
 * the conversion lives — with UVs over the frame.
 */
function mqMesh(points: MqPt[], triangles: number[], hull: number, frameHeight: number, frameWidth: number): SourceMesh {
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
function mqFan(hull: MqPt[], centre: MqPt, frameWidth: number, frameHeight: number): SourceMesh {
  const n = hull.length;
  const triangles: number[] = [];
  for (let i = 0; i < n; i++) triangles.push(i, n, (i + 1) % n);
  return mqMesh([...hull, centre], triangles, n, frameHeight, frameWidth);
}

function mqInput(mask: AlphaMask, frame: SourceFrame, source: SourceMesh, targets: MeasureTargets, extra: Partial<MeshMeasureInput> = {}): MeshMeasureInput {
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

function mqRows(report: MeshQualityReport): MeasureRow[] {
  return report.candidates[0]?.geometry?.rows ?? [];
}

function mqRow(report: MeshQualityReport, code: string, region: string | null = null, connectivity?: 4 | 8): MeasureRow | undefined {
  return mqRows(report).find((r) => r.code === code && r.object.region === region && (connectivity === undefined || r.art?.connectivity === connectivity));
}

/** A row as one phrase: code, state, value, bound and worst. */
function mqSay(row: MeasureRow | undefined): string {
  if (row === undefined) return '(no row)';
  const bound = row.bound === null ? 'no bound' : `${row.bound.op} ${row.bound.value}`;
  return `${row.code}${row.object.region === null ? '' : `[${row.object.region}]`}${row.art?.connectivity ? `/${row.art.connectivity}` : ''} ${row.state} ${row.value ?? '—'} (${bound}) worst ${JSON.stringify(row.worst?.at ?? null)}`;
}

/** Distance from a point to a segment — the test's own, so a distance it checks is not the module's reading of itself. */
function mqPointSegment(p: MqPt, a: MqPt, b: MqPt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
}

/** Distance from a segment to a convex rectangle it does not meet: the nearest of the endpoint and corner distances. */
function mqSegmentRect(a: MqPt, b: MqPt, rect: MqPt[]): number {
  let d = Infinity;
  for (let i = 0; i < rect.length; i++) {
    const c = rect[i];
    const e = rect[(i + 1) % rect.length];
    d = Math.min(d, mqPointSegment(a, c, e), mqPointSegment(b, c, e), mqPointSegment(c, a, b));
  }
  return d;
}

const mqSquare = (cx: number, cy: number, half: number): MqPt[] => [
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
function mqGrid(x0: number, y0: number, x1: number, y1: number, nx: number, ny: number, frameWidth: number, frameHeight: number): SourceMesh {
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
function mqSegmentMeetsRect(a: MqPt, b: MqPt, rect: readonly MqPt[]): boolean {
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
function mqEdgePairs(mesh: ReducedMesh): Array<[number, number]> {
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
const MQ_CONTACT = BAND_CONTACT_TOLERANCE;
function mqHeldByRect(p: MqPt, q: MqPt, region: RefinementRegion): boolean {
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
function mqOverBound(mesh: ReducedMesh, region: RefinementRegion): string[] {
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
function mqInRegionOrBand(p: MqPt, region: RefinementRegion): boolean {
  if (mqInPolygon(p, region.polygon)) return true;
  let d = Infinity;
  for (let i = 0; i < region.polygon.length; i++) d = Math.min(d, mqPointSegment(p, region.polygon[i], region.polygon[(i + 1) % region.polygon.length]));
  return d <= region.transition;
}

/** A termination as one phrase. */
function mqSayEnd(t: Termination | null): string {
  if (t === null) return 'no termination';
  if (t.reason === 'no-further-valid-reduction') return `${t.reason} after ${t.candidatesTried} candidate(s), blocked by ${t.blockingConstraint}`;
  if (t.reason === 'budget-exhausted') return `${t.reason} after ${t.candidatesTried} of ${t.budget}, ${t.result}`;
  if (t.reason === 'replayed-to-accepted-step') return `${t.reason} at accepted step ${t.acceptedSteps} after ${t.candidatesTried} candidate(s)`;
  return `${t.reason} ${t.code}: ${t.detail}`;
}

const AL_W = 160;
const AL_H = 52;
/** θ, the declared amplitude: a 5° bend, as its small-angle reading in radians. */
const AL_THETA = (5 * Math.PI) / 180;
const AL_EPSILON = 0.035;
const AL_GRADATION = 0.75;

/** The declared amplitude of the fixtures: one track bending `a` against `b` by θ, tolerating ε, need relaxing at `gradation`. */
const alAmplitude = (gradation = AL_GRADATION): MotionAmplitude => ({
  tracks: [{ track: 'bend', pairs: [{ bones: ['a', 'b'], theta: AL_THETA }], epsilon: AL_EPSILON }],
  gradation,
});

/**
 * Bowyer–Watson Delaunay with the stage-A record's super-triangle and in-circle
 * test (orientation-signed determinant, 1e-9 slack). Not `abDelaunay`: on a
 * lattice cocircular quads are ties the in-circle test resolves, so another
 * Delaunay builds another, equally Delaunay, mesh — and §8's figures were read
 * on this one. Fixture construction only.
 */
function alDelaunay(pts: readonly MqPt[]): number[] {
  const big = 1e5;
  const all: MqPt[] = [...pts, [-big, -big], [big, -big], [0, big]];
  const n = pts.length;
  let tris: Array<[number, number, number]> = [[n, n + 1, n + 2]];
  const inCircle = (t: [number, number, number], p: MqPt): boolean => {
    const [a, b, c] = t.map((i) => all[i]);
    const [ax, ay, bx, by, cx, cy] = [a[0] - p[0], a[1] - p[1], b[0] - p[0], b[1] - p[1], c[0] - p[0], c[1] - p[1]];
    const det = (ax * ax + ay * ay) * (bx * cy - cx * by) - (bx * bx + by * by) * (ax * cy - cx * ay) + (cx * cx + cy * cy) * (ax * by - bx * ay);
    const orient = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    return orient > 0 ? det > 1e-9 : det < -1e-9;
  };
  for (let i = 0; i < n; i++) {
    const bad = tris.filter((t) => inCircle(t, all[i]));
    const edges = new Map<string, [number, number]>();
    for (const t of bad) {
      for (let k = 0; k < 3; k++) {
        const a = t[k];
        const b = t[(k + 1) % 3];
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        if (edges.has(key)) edges.delete(key);
        else edges.set(key, [a, b]);
      }
    }
    tris = tris.filter((t) => !bad.includes(t));
    for (const [a, b] of edges.values()) tris.push([a, b, i]);
  }
  return tris.filter((t) => t.every((i) => i < n)).flat();
}

const alDistance = (a: MqPt, b: MqPt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const alToPolygon = (p: MqPt, poly: readonly MqPt[]): number => poly.reduce((d, a, i) => Math.min(d, mqPointSegment(p, a, poly[(i + 1) % poly.length])), Infinity);

/** A closed outline walked corner to corner, the next sample `step(p)` along it; every corner kept, and none repeated. */
function alWalk(corners: readonly MqPt[], step: (p: MqPt) => number): MqPt[] {
  const out: MqPt[] = [];
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    const L = alDistance(a, b);
    out.push(a);
    for (let t = 0; ; ) {
      const here: MqPt = [a[0] + ((b[0] - a[0]) * t) / L, a[1] + ((b[1] - a[1]) * t) / L];
      const s = step(here);
      if (t + s > L - 0.5 * step(b)) break;
      t += s;
      out.push([r6(a[0] + ((b[0] - a[0]) * t) / L), r6(a[1] + ((b[1] - a[1]) * t) / L)]);
    }
  }
  return out.filter((p, i) => i === 0 || alDistance(p, out[i - 1]) > 1e-6);
}

/** Row-major greedy interior placement: a pixel centre at least 0.85·h from every point placed and 0.5·h inside the outline. */
function alFill(hull: readonly MqPt[], size: (p: MqPt) => number): MqPt[] {
  const placed: MqPt[] = [...hull];
  const inner: MqPt[] = [];
  for (let y = 0.5; y < AL_H; y += 1) {
    for (let x = 0.5; x < AL_W; x += 1) {
      const p: MqPt = [x, y];
      const h = size(p);
      if (!inClosedPolygon(p, hull) || alToPolygon(p, hull) < 0.5 * h) continue;
      if (placed.some((q) => alDistance(p, q) < 0.85 * Math.min(h, size(q)))) continue;
      placed.push(p);
      inner.push(p);
    }
  }
  return inner;
}

/** The mesh over `hull` (walk order, first) and `interior`, weighted by `b`'s share at each point. */
function alMesh(hull: readonly MqPt[], interior: readonly MqPt[], share: (p: MqPt) => number): SourceMesh {
  const points: MqPt[] = [...hull, ...interior];
  const raw = alDelaunay(points);
  const triangles: number[] = [];
  for (let t = 0; t < raw.length; t += 3) {
    const [a, b, c] = [points[raw[t]], points[raw[t + 1]], points[raw[t + 2]]];
    const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
    if (!inClosedPolygon([(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3], hull) || !(area > 1e-6)) continue;
    const ay = cropToSpineY(a[1], AL_H);
    const twice = (b[0] - a[0]) * (cropToSpineY(c[1], AL_H) - ay) - (c[0] - a[0]) * (cropToSpineY(b[1], AL_H) - ay);
    if (twice < 0) triangles.push(raw[t], raw[t + 2], raw[t + 1]);
    else triangles.push(raw[t], raw[t + 1], raw[t + 2]);
  }
  const weights = points.map((p) => {
    const s = r6(Math.max(0, Math.min(1, share(p))));
    const out: Array<{ bone: string; weight: number }> = [];
    if (s < 1) out.push({ bone: 'a', weight: r6(1 - s) });
    if (s > 0) out.push({ bone: 'b', weight: s });
    return out;
  });
  return { points, uvs: points.flatMap(([x, y]) => [x / AL_W, y / AL_H]), triangles, hull: hull.length, weights };
}

/** One §8 fixture: its mesh, its regions, and the role §8 gives it. */
interface AlFixture {
  id: 'F+' | 'N1' | 'N2' | 'N2a' | 'N3' | 'N4';
  role: string;
  mesh: SourceMesh;
  regions: RefinementRegion[];
}

/** §8's six fixtures, in its table's order. */
function alFixtures(): AlFixture[] {
  const rect: MqPt[] = [
    [0, 0],
    [AL_W, 0],
    [AL_W, AL_H],
    [0, AL_H],
  ];
  const ramp = (p: MqPt): number => p[0] / AL_W;
  const out: AlFixture[] = [];
  {
    const hull = alWalk(rect, () => 16);
    out.push({ id: 'F+', role: 'even, 16 px everywhere, uniform ramp — every row accepts', mesh: alMesh(hull, alFill(hull, () => 16), ramp), regions: [] });
  }
  {
    const hull = alWalk(rect, () => 2);
    const inner: MqPt[] = [
      [32, 26],
      [64, 18],
      [64, 34],
      [96, 26],
      [128, 18],
      [128, 34],
    ];
    out.push({ id: 'N1', role: 'a straight boundary at 2 px beside 6 interior vertices — every row flags', mesh: alMesh(hull, inner, ramp), regions: [] });
  }
  const region: RefinementRegion = {
    name: 'dense',
    polygon: [
      [64, 22],
      [96, 22],
      [96, 36],
      [64, 36],
    ],
    maxEdgeLength: 4,
    transition: 16,
    grade: 0.75,
    approximation: null,
  };
  const top: MqPt[] = [];
  for (let x = 0; x <= AL_W; x += 3) top.push([x, r6(4 + 1.5 * Math.cos((Math.PI * x) / 3))]);
  if (top[top.length - 1][0] !== AL_W) top.push([AL_W, r6(4 + 1.5 * Math.cos((Math.PI * AL_W) / 3))]);
  const wavy: MqPt[] = [...top, [AL_W, AL_H], [0, AL_H]];
  const toTop = (p: MqPt): number => {
    let d = Infinity;
    for (let i = 0; i + 1 < top.length; i++) d = Math.min(d, mqPointSegment(p, top[i], top[i + 1]));
    return d;
  };
  const toRegion = (p: MqPt): number => (inClosedPolygon(p, region.polygon) ? 0 : alToPolygon(p, region.polygon));
  {
    const size = (p: MqPt): number => Math.min(16, 3 + 0.75 * toTop(p), 4 + 0.75 * toRegion(p));
    const hull = alWalk(wavy, size);
    out.push({ id: 'N2', role: 'a wavy top every 3 px and a declared region, graded at 0.75 — no row flags', mesh: alMesh(hull, alFill(hull, size), ramp), regions: [region] });
    const hullA = alWalk(wavy, (p) => (p[1] < 8 ? 3 : 16));
    const sizeA = (p: MqPt): number => (toRegion(p) === 0 ? 4 : 16);
    out.push({ id: 'N2a', role: "N2's outline and region with no transition — grade flags, the contrast does not", mesh: alMesh(hullA, alFill(hullA, sizeA), ramp), regions: [region] });
  }
  {
    const cols: number[] = [];
    for (let x = 72; x <= 88; x += 4) cols.push(x);
    for (let x = 72, s = 4; ; ) {
      s = Math.min(16, 4 + 0.75 * (72 - x + s));
      x -= s;
      if (x <= 4) break;
      cols.push(r6(x));
    }
    for (let x = 88, s = 4; ; ) {
      s = Math.min(16, 4 + 0.75 * (x - 88 + s));
      x += s;
      if (x >= AL_W - 4) break;
      cols.push(r6(x));
    }
    cols.push(0, AL_W);
    cols.sort((a, b) => a - b);
    const rows = [0, 13, 26, 39, AL_H];
    const hull: MqPt[] = [];
    for (const x of cols) hull.push([x, 0]);
    for (const y of rows.slice(1, -1)) hull.push([AL_W, y]);
    for (const x of cols.slice().reverse()) hull.push([x, AL_H]);
    for (const y of rows.slice(1, -1).reverse()) hull.push([0, y]);
    const inner: MqPt[] = [];
    for (const x of cols.slice(1, -1)) for (const y of rows.slice(1, -1)) inner.push([x, y]);
    out.push({ id: 'N3', role: 'columns every 4 px over x 72–88 where the share ramps 0 → 1 — dense and justified, the contrast does not flag', mesh: alMesh(hull, inner, (p) => (p[0] - 72) / 16), regions: [] });
    out.push({ id: 'N4', role: "N3's mesh exactly, the uniform ramp — dense for no reason, the contrast flags", mesh: alMesh(hull, inner, ramp), regions: [] });
  }
  return out;
}

function runMeshQualitySuite(): number {
  console.log('\n── mesh quality: the geometry rows, states and refusals of mesh-quality-report/1 (issue #1224) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-mesh-quality-'));

  // The base fixture: a plate whose art is one rectangle, and the mesh that is exactly that rectangle.
  const W = 48;
  const H = 40;
  const [X0, Y0, X1, Y1] = [8, 8, 40, 32];
  const C: MqPt = [(X0 + X1) / 2, (Y0 + Y1) / 2];
  const inRect = (x: number, y: number): boolean => x >= X0 && x < X1 && y >= Y0 && y < Y1;
  const rectMask = mqMask(dir, 'rect', W, H, (x, y) => (inRect(x, y) ? 1 : 0));
  const frame = mqFrame(W, H);
  const hull: MqPt[] = [
    [X0, Y0],
    [X1, Y0],
    [X1, Y1],
    [X0, Y1],
  ];
  const exact = mqFan(hull, C, W, H);
  const strict: ArtFitBounds = { minCoverage: 1, maxOvershoot: 0, maxUndercut: 0 };
  const noTargets: MeasureTargets = { artFit: null, maxBoundaryDeviation: null, regions: [] };
  const artCount = (mask: AlphaMask, threshold: number): number => mask.alpha.reduce((n, a) => n + (a >= threshold ? 1 : 0), 0);
  const K_IN = 4;
  const K_OUT = 3;
  const inward = mqFan([hull[0], [X1 - K_IN, Y0 + K_IN], hull[2], hull[3]], C, W, H);
  const pushed = mqFan([hull[0], hull[1], [X1 + K_OUT, Y1], hull[3]], C, W, H);
  /** A refusal's code and text, or null when the call returned. */
  const refusalOf = (input: MeshMeasureInput): { code: string; message: string; isMeshError: boolean } | null => {
    try {
      measureMeshQuality(input);
      return null;
    } catch (err) {
      if (err instanceof MeshReductionError) return { code: err.code, message: err.message, isMeshError: err instanceof MeshError };
      return { code: '(not a MeshReductionError)', message: (err as Error).message, isMeshError: err instanceof MeshError };
    }
  };

  // --- the reduction's fixtures (stage B2) ---------------------------------
  // A 4 × 3 lattice over the art rectangle: exactly the art, with collinear hull vertices and interior ones a
  // reduction can take away, and coarse enough that a small region asks the refinement for density.
  const lattice = mqGrid(X0, Y0, X1, Y1, 4, 3, W, H);
  const noProtection: ProtectedFeatures = { hull: false, vertices: [], edges: [], regionBoundaries: [], weightJump: null, influences: [] };
  const mqReduceInput = (source: SourceMesh, over: Partial<MeshReductionInput> = {}): MeshReductionInput => ({
    attachment: { skin: null, slot: 'probe-slot', attachment: 'probe' },
    art: { mask: rectMask, threshold: 1, frame },
    source,
    sourceBounds: strict,
    targets: { artFit: strict, maxBoundaryDeviation: 0, regions: [] },
    protect: noProtection,
    influences: null,
    boneOrder: null,
    preset: null,
    budget: { maxCandidates: 1000 },
    minArtSamples: 1,
    regionArtSamples: [],
    deform: [],
    linkedMeshes: [],
    ...over,
  });
  /** A region the lattice does not meet: L0 under its spacing, with a band wide enough for the refinement to reach the lattice from inside it. */
  const dense: RefinementRegion = { name: 'dense', polygon: mqSquare(C[0], C[1], 3), maxEdgeLength: 4, transition: 8, grade: 1, approximation: null };
  const regionTargets = (region: RefinementRegion): Partial<MeshReductionInput> => ({
    targets: { artFit: strict, maxBoundaryDeviation: 0, regions: [region] },
    regionArtSamples: [{ region: region.name, minArtSamples: 1 }],
  });
  /** Every source index, for a protection that leaves the reduction nothing to try. */
  const everySource = (mesh: SourceMesh): ProtectedFeatures => ({ ...noProtection, hull: true, vertices: mesh.points.map((_, i) => i) });
  /** reduceMesh, timed: wall time and candidates tried, kept outside the report document (it would break byte identity). */
  const cpu: string[] = [];
  const mqReduce = (label: string, input: MeshReductionInput): { mesh: ReducedMesh | null; report: MeshQualityReport; ms: number; tried: number | null } => {
    const t0 = performance.now();
    const out = reduceMesh(input);
    const ms = performance.now() - t0;
    const t = out.report.termination;
    const tried = t !== null && 'candidatesTried' in t ? t.candidatesTried : null;
    cpu.push(`${label}: ${tried ?? '—'} candidate(s) in ${ms.toFixed(1)} ms`);
    return { ...out, ms, tried };
  };
  const reduceRefusalOf = (input: MeshReductionInput): { code: string; message: string; isMeshError: boolean } | null => {
    try {
      reduceMesh(input);
      return null;
    } catch (err) {
      if (err instanceof MeshReductionError) return { code: err.code, message: err.message, isMeshError: err instanceof MeshError };
      return { code: '(not a MeshReductionError)', message: (err as Error).message, isMeshError: err instanceof MeshError };
    }
  };
  /** Weights over the lattice by a rule on each vertex's position — a weighted copy of a source. */
  const weighted = (mesh: SourceMesh, rule: (p: MqPt, i: number) => Array<{ bone: string; weight: number }>): SourceMesh => ({ ...mesh, weights: mesh.points.map((p, i) => rule(p, i)) });
  /** The lattice vertex one row down from the top, in the middle column: the one nearest the dense region from above. */
  const nearRegion = lattice.points.findIndex(([x, y]) => x === C[0] && y === Y0 + (Y1 - Y0) / 3);
  /** Two bones split down the middle column, so a vertex inserted in the region interpolates both. */
  const twoBone = weighted(lattice, ([x]) => (x < C[0] ? [{ bone: 'a', weight: 1 }] : x > C[0] ? [{ bone: 'b', weight: 1 }] : [{ bone: 'a', weight: 0.5 }, { bone: 'b', weight: 0.5 }]));
  /** One grid step of a third bone on the vertex nearest the region, so an insertion away from it interpolates a share under half a step (a midpoint lands on half a step exactly, which either rounding reads). */
  const TINY = 0.000001;
  const tinyShare = weighted(lattice, (_, i) => (i === nearRegion ? [{ bone: 'a', weight: r6(1 - TINY) }, { bone: 'c', weight: TINY }] : [{ bone: 'a', weight: 1 }]));
  const weightedOver = (source: SourceMesh, limits: { maxInfluences: number; minWeight: number }, guarded: string[]): Partial<MeshReductionInput> => ({
    ...regionTargets(dense),
    influences: limits,
    boneOrder: ['a', 'b', 'c'],
    protect: { ...everySource(source), influences: guarded },
  });
  const wave = (offset: number, vertices: number[]): DeformTimelineInput => ({
    animation: 'probe-wave',
    attachment: { skin: null, slot: 'probe-slot', attachment: 'probe' },
    keys: [{ time: 0, kind: 'setup' }, { time: 0.5, kind: 'vertices', offset, vertices }, { time: 1, kind: 'transform' }],
  });

  // --- MQ00: a mesh measured against itself ---------------------------------
  {
    const probes: string[] = [];
    const readings: string[] = [];
    for (const [label, mesh] of [
      ['exact', exact],
      ['pushed-out', pushed],
    ] as const) {
      const ownHull = mesh.points.slice(0, mesh.hull);
      const rep = measureMeshQuality(mqInput(rectMask, frame, mesh, { artFit: null, maxBoundaryDeviation: 0, regions: [] }, { referenceHull: ownHull }));
      const legacy = measureAuthoredMeshFit(rectMask, 1, mesh.points, mesh.triangles);
      const boundary = mqRow(rep, 'MQ_BOUNDARY_DEVIATION');
      const coverage = mqRow(rep, 'MQ_COVERAGE');
      const overshoot = mqRow(rep, 'MQ_OVERSHOOT', null, 8);
      if (boundary?.value !== 0 || boundary.state !== 'pass') probes.push(`${label}: ${mqSay(boundary)}, not 0 and pass against its own hull`);
      if (coverage?.value !== legacy.coverage) probes.push(`${label}: coverage ${coverage?.value}, measureAuthoredMeshFit ${legacy.coverage}`);
      if (mqRows(rep).filter((r) => r.code === 'MQ_OVERSHOOT').length !== 1) probes.push(`${label}: the fills disagree on a plain rectangle`);
      if (overshoot?.value !== legacy.overshoot) probes.push(`${label}: overshoot ${overshoot?.value}, measureAuthoredMeshFit ${legacy.overshoot}`);
      // The allocation rows (issue #1280) read weights and a declared amplitude this unweighted mesh has neither of; MQ122 holds theirs.
      for (const r of mqRows(rep)) if (r.allocation === undefined && (r.state === 'refused' || r.state === 'not-measurable')) probes.push(`${label}: ${mqSay(r)} — ${r.reason}`);
      readings.push(`${label}: deviation ${boundary?.value}, coverage ${coverage?.value} = ${legacy.coverage}, overshoot ${overshoot?.value} = ${legacy.overshoot}`);
    }
    if (!readings.some((r) => !r.includes('overshoot 0 '))) probes.push('every mesh measured overshoot 0, so the legacy comparison of overshoot compared nothing');
    const held = probes.length === 0;
    say(
      'MQ00_CONTROL_A_MESH_MEASURED_AGAINST_ITS_OWN_HULL_DEVIATES_ZERO_AND_ITS_RASTER_ROWS_ARE_THE_LEGACY_FIT',
      held,
      probeDetail(held, probes, `${readings.join('; ')} — every row measured, none refused or unmeasurable, but for the allocation rows that need weights or an amplitude (MQ122)`),
      'the geometry half of the contract\'s MQ00: a mesh against itself is the identity every other row is read against, and coverage and overshoot are measureAuthoredMeshFit\'s wherever the 8- and 4-connected fills agree (P12)',
    );
  }

  // --- MQ01: a hull vertex moved inward fails coverage and undercut, naming the worst pixel --
  {
    const probes: string[] = [];
    const rep = measureMeshQuality(mqInput(rectMask, frame, inward, { artFit: strict, maxBoundaryDeviation: null, regions: [] }));
    const coverage = mqRow(rep, 'MQ_COVERAGE');
    const undercut = mqRow(rep, 'MQ_UNDERCUT');
    // The undercut derived here by brute force over the same pixel-centre coverage rasteriseTriangles draws.
    const covered = rasteriseTriangles(inward.points, inward.triangles, W, H);
    let worst = 0;
    for (let i = 0; i < covered.length; i++) {
      if (!rectMask.alpha[i] || covered[i]) continue;
      let nearest = Infinity;
      for (let j = 0; j < covered.length; j++) if (covered[j]) nearest = Math.min(nearest, Math.hypot((i % W) - (j % W), Math.floor(i / W) - Math.floor(j / W)));
      worst = Math.max(worst, nearest);
    }
    const legacy = measureAuthoredMeshFit(rectMask, 1, inward.points, inward.triangles);
    if (coverage?.state !== 'fail' || coverage.value !== legacy.coverage) probes.push(`${mqSay(coverage)}; legacy coverage ${legacy.coverage}`);
    if (undercut?.state !== 'fail' || undercut.value !== Math.round(worst * 1e6) / 1e6) probes.push(`${mqSay(undercut)}; brute-force undercut ${worst}`);
    const pixel = undercut?.worst?.at.pixel;
    if (pixel === undefined) probes.push('the undercut row names no pixel');
    else {
      const at = pixel[1] * W + pixel[0];
      if (!rectMask.alpha[at] || covered[at]) probes.push(`the named pixel (${pixel.join(', ')}) is not an uncovered art pixel`);
      if (JSON.stringify(coverage?.worst?.at.pixel) !== JSON.stringify(pixel)) probes.push(`coverage names ${JSON.stringify(coverage?.worst?.at)} and undercut (${pixel.join(', ')})`);
    }
    const held = probes.length === 0;
    say(
      'MQ01_A_HULL_VERTEX_MOVED_INWARD_FAILS_COVERAGE_AND_UNDERCUT_NAMING_THE_WORST_PIXEL',
      held,
      probeDetail(held, probes, `vertex 1 moved ${K_IN} px in on each axis: ${mqSay(coverage)}; ${mqSay(undercut)}, the brute-force furthest uncovered art pixel from the covered set measuring ${worst.toFixed(6)} px`),
      '§4: coverage alone says how much art is lost and not where; the undercut row says how far the furthest lost pixel is from the mesh and names it',
    );
  }

  // --- MQ02: a hull vertex pushed out K pixels measures overshoot K within one spatial quantum --
  {
    const probes: string[] = [];
    const rep = measureMeshQuality(mqInput(rectMask, frame, pushed, { artFit: { minCoverage: 1, maxOvershoot: K_OUT, maxUndercut: 0 }, maxBoundaryDeviation: null, regions: [] }));
    const overshoot = mqRow(rep, 'MQ_OVERSHOOT', null, 8);
    const quantum = overshoot?.raster?.spatialQuantum ?? NaN;
    if (overshoot?.value === null || overshoot === undefined || !(Math.abs(overshoot.value - K_OUT) <= quantum)) probes.push(`${mqSay(overshoot)}, not ${K_OUT} within ${quantum}`);
    if (overshoot?.worst?.at.pixel === undefined) probes.push('the overshoot row names no pixel');
    const held = probes.length === 0;
    say(
      'MQ02_A_HULL_VERTEX_PUSHED_OUT_K_PIXELS_MEASURES_OVERSHOOT_K_WITHIN_ONE_SPATIAL_QUANTUM',
      held,
      probeDetail(held, probes, `vertex 2 pushed ${K_OUT} px out: ${mqSay(overshoot)}, spatial quantum ${quantum}`),
      '§4: overshoot is an exact distance on the grid, so a planted displacement of K px reads K to within one cell — the grid, not the arithmetic, is the only error',
    );
  }

  // --- MQ03: a spanned hole is not overshoot, and is counted as hole pixels --
  {
    const probes: string[] = [];
    const [HX0, HY0, HX1, HY1] = [X0 + 6, Y0 + 4, X0 + 10, Y0 + 7];
    const holed = mqMask(dir, 'holed', W, H, (x, y) => (inRect(x, y) && !(x >= HX0 && x < HX1 && y >= HY0 && y < HY1) ? 1 : 0));
    const holePixels = (HX1 - HX0) * (HY1 - HY0);
    const rep = measureMeshQuality(mqInput(holed, frame, exact, { artFit: strict, maxBoundaryDeviation: null, regions: [] }));
    const plain = measureMeshQuality(mqInput(rectMask, frame, exact, { artFit: strict, maxBoundaryDeviation: null, regions: [] }));
    const overshoot = mqRow(rep, 'MQ_OVERSHOOT', null, 8);
    const holes = mqRow(rep, 'MQ_HOLES', null, 8);
    if (overshoot?.state !== 'pass' || overshoot.value !== 0) probes.push(`${mqSay(overshoot)} over a spanned hole`);
    if (holes?.value !== holePixels || holes.state !== 'undeclared') probes.push(`${mqSay(holes)}, not ${holePixels} hole pixels reported undeclared`);
    if (JSON.stringify(holes?.worst?.at.pixel) !== JSON.stringify([HX0, HY0])) probes.push(`the hole row names ${JSON.stringify(holes?.worst?.at)}, not the first hole pixel (${HX0}, ${HY0})`);
    if (mqRow(plain, 'MQ_HOLES', null, 8)?.value !== 0) probes.push(`the same mesh over the rectangle with no hole counts ${mqRow(plain, 'MQ_HOLES', null, 8)?.value} hole pixels`);
    const held = probes.length === 0;
    say(
      'MQ03_A_SPANNED_HOLE_IS_NOT_OVERSHOOT_AND_IS_COUNTED_AS_HOLE_PIXELS',
      held,
      probeDetail(held, probes, `a ${HX1 - HX0}x${HY1 - HY0} hole the mesh spans: ${mqSay(overshoot)}; ${mqSay(holes)}; the same mesh over the plain rectangle counts 0`),
      '§4: a Spine mesh cannot cut a hole out, so a spanned hole is reported as what it is — transparent pixels drawing nothing — and never as the mesh reaching past the art',
    );
  }

  // The pinch fixture: three-by-three blocks, the centre clear and touching the clear corner block only diagonally.
  const S = 6;
  const OFF = 3;
  const PW = OFF * 2 + S * 3;
  const pinchRows = ['###', '#.#', '##.'];
  const pinchMask = mqMask(dir, 'pinch', PW, PW + 16, (x, y) => {
    const bx = Math.floor((x - OFF) / S);
    const by = Math.floor((y - OFF) / S);
    return x >= OFF && y >= OFF && bx < 3 && by < 3 && pinchRows[by][bx] === '#' ? 1 : 0;
  });
  const pinchFrame = mqFrame(PW, PW + 16);
  // The mesh is the art's outer hexagon: every block but the clear corner, ear-clipped.
  const hexagon: MqPt[] = [
    [OFF, OFF],
    [OFF + 3 * S, OFF],
    [OFF + 3 * S, OFF + 2 * S],
    [OFF + 2 * S, OFF + 2 * S],
    [OFF + 2 * S, OFF + 3 * S],
    [OFF, OFF + 3 * S],
  ];
  const hexMesh = mqMesh(hexagon, earClip(hexagon), hexagon.length, PW + 16, PW);

  // --- MQ04: a diagonal pinch exposes both labelled fills; the legacy fit is unchanged --
  {
    const probes: string[] = [];
    const rep = measureMeshQuality(mqInput(pinchMask, pinchFrame, hexMesh, { artFit: null, maxBoundaryDeviation: null, regions: [] }));
    const legacy = measureAuthoredMeshFit(pinchMask, 1, hexMesh.points, hexMesh.triangles);
    const over8 = mqRow(rep, 'MQ_OVERSHOOT', null, 8);
    const over4 = mqRow(rep, 'MQ_OVERSHOOT', null, 4);
    const holes8 = mqRow(rep, 'MQ_HOLES', null, 8);
    const holes4 = mqRow(rep, 'MQ_HOLES', null, 4);
    const trace = mqRow(rep, 'MQ_TRACE_DEVIATION');
    if (over4 === undefined || over8 === undefined) probes.push('the two fills are not both rows');
    else {
      if (over4.value !== legacy.overshoot) probes.push(`the 4-connected overshoot ${over4.value} is not measureAuthoredMeshFit's ${legacy.overshoot}`);
      if (!((over8.value ?? 0) > (over4.value ?? 0))) probes.push(`the 8-connected overshoot ${over8.value} is not above the 4-connected ${over4.value}: the clear centre is not read as outside`);
      if (over4.state !== 'undeclared') probes.push(`the legacy-fill row is ${over4.state}, gated rather than labelled`);
    }
    if (holes8?.value !== 0 || holes4?.value !== S * S) probes.push(`holes read ${holes8?.value} (8) and ${holes4?.value} (4), not 0 and the ${S * S}-pixel centre block`);
    if (trace?.state !== 'not-measurable' || !(trace.reason ?? '').includes('pinches to a single point')) probes.push(`the trace row is ${mqSay(trace)}: ${trace?.reason}`);
    const held = probes.length === 0;
    say(
      'MQ04_A_DIAGONAL_PINCH_EXPOSES_BOTH_LABELLED_FILLS_AND_THE_LEGACY_FIT_IS_UNCHANGED',
      held,
      probeDetail(held, probes, `${mqSay(over8)}; ${mqSay(over4)} = measureAuthoredMeshFit ${legacy.overshoot}; ${mqSay(holes8)}; ${mqSay(holes4)}; the trace keeps its own refusal`),
      'P12: the new rows fill background 8-connected over all art and the legacy fit fills 4-connected; they differ only across a diagonal pinch, and there both readings are rows with their connectivity rather than one harmonised number',
    );
  }

  // --- MQ05: one triangle flipped fails orientation, naming it ---------------
  {
    const probes: string[] = [];
    const flipped: SourceMesh = { ...exact, triangles: exact.triangles.slice() };
    [flipped.triangles[1], flipped.triangles[2]] = [flipped.triangles[2], flipped.triangles[1]];
    const rep = measureMeshQuality(mqInput(rectMask, frame, flipped, noTargets));
    const good = measureMeshQuality(mqInput(rectMask, frame, exact, noTargets));
    const row = mqRow(rep, 'MQ_ORIENTATION');
    if (row?.state !== 'fail' || row.value !== 1 || row.worst?.at.triangle !== 0) probes.push(`${mqSay(row)}, not 1 and fail naming triangle 0`);
    if (mqRow(good, 'MQ_ORIENTATION')?.value !== 0) probes.push(`the unflipped mesh reads ${mqSay(mqRow(good, 'MQ_ORIENTATION'))}`);
    if (rep.candidates[0]?.accepted !== false) probes.push('the flipped mesh is accepted');
    const held = probes.length === 0;
    say(
      'MQ05_ONE_TRIANGLE_FLIPPED_FAILS_ORIENTATION_NAMING_THE_TRIANGLE',
      held,
      probeDetail(held, probes, `triangle 0 wound the other way: ${mqSay(row)}, not accepted; the mesh as built reads 0`),
      '§1: a source\'s triangles are counter-clockwise in Spine world, so that is the bound, read in Spine world through cropToSpineY',
    );
  }

  // --- MQ06: the A39 band decides degenerate ---------------------------------
  {
    const probes: string[] = [];
    // A hull of four and two interior vertices: the centre, and M on the right edge's midpoint pushed in by ε,
    // so triangle (B, C, M) is a sliver of area ½·(Y1 − Y0)·ε.
    const sliver = (eps: number): SourceMesh => {
      const M: MqPt = [X1 - eps, (Y0 + Y1) / 2];
      return mqMesh([...hull, C, M], [1, 2, 5, 0, 1, 4, 1, 5, 4, 5, 2, 4, 2, 3, 4, 3, 0, 4], 4, H, W);
    };
    // The band of this fixture, read off its own areas — the sliver's area does not enter it (the largest
    // area and the largest coordinate belong to other triangles), so ε = 0 gives the same band.
    const world0 = sliver(0).points.flatMap(([x, y]) => [x, cropToSpineY(y, H)]);
    const band = areaBand(triangleAreas(world0, sliver(0).triangles), world0);
    const span = Y1 - Y0;
    const inside = measureMeshQuality(mqInput(rectMask, frame, sliver(band / span), noTargets));
    const outside = measureMeshQuality(mqInput(rectMask, frame, sliver((4 * band) / span), noTargets));
    const di = mqRow(inside, 'MQ_DEGENERATE');
    const doo = mqRow(outside, 'MQ_DEGENERATE');
    if (di?.value !== 1 || di.worst?.at.triangle !== 0) probes.push(`a sliver of half the band reads ${mqSay(di)}, not 1 naming triangle 0`);
    if (doo?.value !== 0) probes.push(`a sliver of twice the band reads ${mqSay(doo)}, not 0`);
    for (const [label, rep] of [
      ['inside', inside],
      ['outside', outside],
    ] as const) {
      if (mqRow(rep, 'MQ_ORIENTATION')?.value !== 0) probes.push(`${label}: ${mqSay(mqRow(rep, 'MQ_ORIENTATION'))} — a sign inside the band was read`);
    }
    const held = probes.length === 0;
    say(
      'MQ06_A_NEAR_COLLINEAR_TRIANGLE_INSIDE_THE_WINDING_BAND_IS_DEGENERATE_AND_ONE_JUST_OUTSIDE_IS_NOT',
      held,
      probeDetail(held, probes, `this fixture's band is ${band.toExponential(3)} px² (areaBand over its own areas and world); a sliver of half of it: ${mqSay(di)}; of twice it: ${mqSay(doo)}; orientation 0 on both`),
      '§1 and §4: zero area is A39\'s band — the triangle a reduction calls degenerate is the one the gate reads no sign off — so the classification is held at the band from both sides',
    );
  }

  // --- MQ07: an edge crossing a region with both endpoints outside is held to the region's bound --
  {
    const probes: string[] = [];
    const mid: MqPt = [(X0 + C[0]) / 2, (Y0 + C[1]) / 2];
    const edgeLength = Math.hypot(C[0] - X0, C[1] - Y0);
    const region = (maxEdgeLength: number): RefinementRegion => ({ name: 'mid', polygon: mqSquare(mid[0], mid[1], 0.5), maxEdgeLength, transition: 0, grade: 0, approximation: null });
    const tight = edgeLength / 2;
    const failing = measureMeshQuality(mqInput(rectMask, frame, exact, { artFit: null, maxBoundaryDeviation: null, regions: [region(tight)] }));
    const passing = measureMeshQuality(mqInput(rectMask, frame, exact, { artFit: null, maxBoundaryDeviation: null, regions: [region(edgeLength + 1)] }));
    const row = mqRow(failing, 'MQ_MAX_EDGE', 'mid');
    const centreIndex = exact.points.length - 1;
    if (row?.state !== 'fail' || row.value !== Math.round(edgeLength * 1e6) / 1e6 || row.bound?.value !== tight) probes.push(`${mqSay(row)}, not the edge's ${edgeLength} against ${tight}`);
    if (JSON.stringify(row?.worst?.at.edge) !== JSON.stringify([0, centreIndex])) probes.push(`the row names ${JSON.stringify(row?.worst?.at)}, not edge [0, ${centreIndex}]`);
    if (mqRow(passing, 'MQ_MAX_EDGE', 'mid')?.state !== 'pass') probes.push(`with a bound above the edge: ${mqSay(mqRow(passing, 'MQ_MAX_EDGE', 'mid'))}`);
    if (mqRow(failing, 'MQ_TRANSITION', 'mid') !== undefined) probes.push('a hard-edged region (transition 0) has a transition row');
    const held = probes.length === 0;
    say(
      'MQ07_AN_EDGE_CROSSING_A_REGION_WITH_BOTH_ENDPOINTS_OUTSIDE_IS_HELD_TO_THE_REGION_BOUND_NAMING_EDGE_VALUE_AND_BOUND',
      held,
      probeDetail(held, probes, `a 1 px square on the midpoint of edge [0, ${centreIndex}], both its ends outside: ${mqSay(row)}; with the bound above the edge's length: pass`),
      'P15: L(R) is every edge that meets the closed region, measured whole — an edge whose two ends lie outside it is exactly the one a vertex-based reading misses',
    );
  }

  // --- MQ08: an edge in the band is held to the smallest graded bound on it; one outside is free --
  {
    const probes: string[] = [];
    const DAB = 3;
    const near = mqSquare(C[0], Y0 + DAB + 0.5, 0.5).map(([x, y], i): MqPt => [x + (i === 1 || i === 2 ? 0.5 : -0.5), y]);
    const L0 = 2;
    const GRADE = 1;
    const dTop = mqSegmentRect(hull[0], hull[1], near);
    const dSide = Math.min(mqSegmentRect(hull[0], C, near), mqSegmentRect(hull[1], C, near));
    const band = (transition: number): RefinementRegion => ({ name: 'near', polygon: near, maxEdgeLength: L0, transition, grade: GRADE, approximation: null });
    const T = (dTop + dSide) / 2;
    const inBand = measureMeshQuality(mqInput(rectMask, frame, exact, { artFit: null, maxBoundaryDeviation: null, regions: [band(T)] }));
    const narrow = measureMeshQuality(mqInput(rectMask, frame, exact, { artFit: null, maxBoundaryDeviation: null, regions: [band(dTop / 2)] }));
    const graded = Math.round((L0 + GRADE * dTop) * 1e6) / 1e6;
    const overlap: RefinementRegion = { name: 'over', polygon: mqSquare(X0 + 4, Y0, 1), maxEdgeLength: graded - 1, transition: 0, grade: 0, approximation: null };
    const both = measureMeshQuality(mqInput(rectMask, frame, exact, { artFit: null, maxBoundaryDeviation: null, regions: [band(T), overlap] }));
    const row = mqRow(inBand, 'MQ_TRANSITION', 'near');
    if (!(dSide > dTop)) probes.push(`the fixture's side edges are ${dSide} px from the region and the top edge ${dTop}: the band cannot separate them`);
    if (row?.bound?.value !== graded || JSON.stringify(row.worst?.at.edge) !== JSON.stringify([0, 1]) || row.state !== 'fail') probes.push(`${mqSay(row)}, not edge [0, 1] held to L0 + grade × ${dTop} = ${graded}`);
    const narrowRow = mqRow(narrow, 'MQ_TRANSITION', 'near');
    if (narrowRow?.state !== 'not-measurable') probes.push(`with the band narrower than the top edge's distance: ${mqSay(narrowRow)}`);
    const bothRow = mqRow(both, 'MQ_TRANSITION', 'near');
    if (bothRow?.bound?.value !== overlap.maxEdgeLength) probes.push(`with a region of bound ${overlap.maxEdgeLength} over the same edge: ${mqSay(bothRow)}, not the smaller bound`);
    const held = probes.length === 0;
    say(
      'MQ08_AN_EDGE_IN_THE_TRANSITION_BAND_IS_HELD_TO_THE_SMALLEST_GRADED_BOUND_ON_ITS_INTERSECTION_AND_ONE_OUTSIDE_IS_FREE',
      held,
      probeDetail(
        held,
        probes,
        `band ${T.toFixed(3)} px between the top edge (${dTop} px off) and the side edges (${dSide.toFixed(3)} px off): ${mqSay(row)}; ` +
          `a band of ${dTop / 2} px holds no edge (${narrowRow?.state}); an overlapping region of bound ${overlap.maxEdgeLength} on the top edge: ${mqSay(bothRow)}`,
      ),
      'P16: in the band L(d) = L0 + grade·d at the edge\'s nearest point, the smallest bound anywhere on it, the minimum over overlapping regions — and outside every region and band there is no constraint at all',
    );
  }

  // --- MQ09: an undeclared measurement satisfies no required claim ----------
  {
    const probes: string[] = [];
    const open = measureMeshQuality(mqInput(rectMask, frame, inward, noTargets));
    const declared = measureMeshQuality(mqInput(rectMask, frame, inward, { artFit: strict, maxBoundaryDeviation: null, regions: [] }));
    const row = mqRow(open, 'MQ_COVERAGE');
    const summary = open.candidates[0]?.geometry?.summary;
    const passRows = mqRows(open).filter((r) => r.state === 'pass').length;
    if (row?.state !== 'undeclared' || row.bound !== null || row.value === null || !(row.value < 1)) probes.push(`with no bound: ${mqSay(row)}`);
    if (summary === undefined || summary.pass !== passRows || summary.measured !== summary.pass + summary.fail || summary.undeclared !== mqRows(open).filter((r) => r.state === 'undeclared').length) {
      probes.push(`the summary ${JSON.stringify(summary)} does not count states off the rows`);
    }
    const declaredRow = mqRow(declared, 'MQ_COVERAGE');
    if (declaredRow?.state !== 'fail' || declared.candidates[0]?.accepted !== false) probes.push(`the same coverage under a bound: ${mqSay(declaredRow)}, accepted ${declared.candidates[0]?.accepted}`);
    const floored = measureMeshQuality(mqInput(rectMask, frame, exact, { artFit: strict, maxBoundaryDeviation: null, regions: [] }, { minArtSamples: artCount(rectMask, 1) + 1 }));
    const flooredSection = floored.candidates[0]?.geometry;
    if (flooredSection?.verdict !== 'not-measured' || floored.candidates[0]?.accepted !== false || !mqRows(floored).some((r) => r.state === 'undeclared')) {
      probes.push(`required rows unmeasurable beside undeclared ones read verdict ${flooredSection?.verdict}, accepted ${floored.candidates[0]?.accepted}`);
    }
    const held = probes.length === 0;
    say(
      'MQ09_A_MEASUREMENT_WITH_NO_DECLARED_BOUND_IS_UNDECLARED_AND_SATISFIES_NO_REQUIRED_CLAIM',
      held,
      probeDetail(
        held,
        probes,
        `no bound: ${mqSay(row)}, summary ${JSON.stringify(summary)}; declared: ${mqSay(declaredRow)}, not accepted; required rows under their sample floor beside ${mqRows(floored).filter((r) => r.state === 'undeclared').length} undeclared row(s): verdict ${flooredSection?.verdict}, not accepted`,
      ),
      'P6: an undeclared row is measured and reported and is in no pass count, so it can never stand in for a requirement — the report says unmeasured, never passed',
    );
  }

  // --- MQ16: a value within one value increment of its bound is flagged, its verdict unchanged --
  {
    const probes: string[] = [];
    const probe = measureMeshQuality(mqInput(rectMask, frame, inward, noTargets));
    const value = mqRow(probe, 'MQ_COVERAGE')?.value ?? NaN;
    const samples = mqRow(probe, 'MQ_COVERAGE')?.art?.samples ?? NaN;
    const readings: string[] = [];
    for (const [label, bound, want] of [
      ['half an increment under', value - 1 / (2 * samples), 'pass'],
      ['half an increment over', value + 1 / (2 * samples), 'fail'],
    ] as const) {
      const rep = measureMeshQuality(mqInput(rectMask, frame, inward, { artFit: { minCoverage: bound, maxOvershoot: 0, maxUndercut: 1e6 }, maxBoundaryDeviation: null, regions: [] }));
      const row = mqRow(rep, 'MQ_COVERAGE');
      if (row?.state !== want || row.raster?.nearBound !== 'within-increment') probes.push(`a bound ${label}: ${mqSay(row)} ${row?.raster?.nearBound}, not ${want} and within-increment`);
      readings.push(`${label}: ${row?.state}, ${row?.raster?.nearBound}`);
    }
    const held = probes.length === 0;
    say(
      'MQ16_A_VALUE_WITHIN_ONE_VALUE_INCREMENT_OF_ITS_BOUND_IS_FLAGGED_AND_ITS_VERDICT_UNCHANGED',
      held,
      probeDetail(held, probes, `coverage ${value} over ${samples} samples; a bound ${readings.join('; ')}`),
      'correction 2: the flag is a diagnostic in the row\'s own unit — one sample of coverage — and the inclusive comparison decides the verdict either way',
    );
  }

  // --- MQ19: a source that fails its own coverage bound is reported fail and not accepted --
  {
    const probes: string[] = [];
    const rep = measureMeshQuality(mqInput(rectMask, frame, inward, { artFit: strict, maxBoundaryDeviation: null, regions: [] }, { id: 'source' }));
    const cand = rep.candidates[0];
    if (cand?.id !== 'source' || cand.accepted !== false || cand.geometry?.verdict !== 'fail' || mqRow(rep, 'MQ_COVERAGE')?.state !== 'fail') {
      probes.push(`id ${cand?.id}, accepted ${cand?.accepted}, verdict ${cand?.geometry?.verdict}, ${mqSay(mqRow(rep, 'MQ_COVERAGE'))}`);
    }
    if (rep.motionRequired !== false || cand?.motion !== null || rep.poser !== null) probes.push(`motionRequired ${rep.motionRequired}, motion ${JSON.stringify(cand?.motion)}, poser ${JSON.stringify(rep.poser)}`);
    const held = probes.length === 0;
    say(
      'MQ19_A_SOURCE_THAT_FAILS_ITS_OWN_COVERAGE_BOUND_IS_REPORTED_FAIL_AND_NOT_ACCEPTED',
      held,
      probeDetail(held, probes, `${mqSay(mqRow(rep, 'MQ_COVERAGE'))}; verdict ${cand?.geometry?.verdict}, accepted ${cand?.accepted}; motion null, motionRequired false, poser null`),
      'P8 and P6, the geometry half of the contract\'s MQ19 (the refusal as a reference is stage C\'s): a deviation from a wrong source is not evidence, so the source\'s own art fit is measured and a failure is never accepted',
    );
  }

  // --- MQ21: a domain under its sample floor is not measurable with its count; hull samples do not raise it --
  {
    const probes: string[] = [];
    const count = artCount(rectMask, 1);
    const denser: MqPt[] = [];
    hull.forEach((p, i) => {
      const q = hull[(i + 1) % hull.length];
      denser.push(p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
    });
    const regionBox = mqSquare(C[0], C[1], 2);
    const region: RefinementRegion = { name: 'box', polygon: regionBox, maxEdgeLength: 1e6, transition: 0, grade: 0, approximation: null };
    let regionSamples = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (rectMask.alpha[y * W + x] && x + 0.5 >= regionBox[0][0] && x + 0.5 <= regionBox[2][0] && y + 0.5 >= regionBox[0][1] && y + 0.5 <= regionBox[2][1]) regionSamples++;
    const run = (mesh: SourceMesh, floor: number, regionFloor: number): MeshQualityReport =>
      measureMeshQuality(mqInput(rectMask, frame, mesh, { artFit: strict, maxBoundaryDeviation: null, regions: [region] }, { minArtSamples: floor, regionArtSamples: [{ region: 'box', minArtSamples: regionFloor }] }));
    const under = run(exact, count + 1, regionSamples + 1);
    const at = run(exact, count, regionSamples);
    const denserUnder = run(mqFan(denser, C, W, H), count + 1, regionSamples + 1);
    const cov = mqRow(under, 'MQ_COVERAGE');
    if (cov?.state !== 'not-measurable' || cov.art?.samples !== count || !(cov.reason ?? '').includes(`has ${count} art sample(s)`) || !(cov.reason ?? '').includes(`at least ${count + 1}`)) probes.push(`a floor one over: ${mqSay(cov)} — ${cov?.reason}`);
    if (mqRow(at, 'MQ_COVERAGE')?.state !== 'pass') probes.push(`a floor equal to the count: ${mqSay(mqRow(at, 'MQ_COVERAGE'))}`);
    const dcov = mqRow(denserUnder, 'MQ_COVERAGE');
    if (dcov?.state !== 'not-measurable' || dcov.art?.samples !== count) probes.push(`twice the hull vertices: ${mqSay(dcov)} over ${dcov?.art?.samples} samples`);
    const fill = mqRow(under, 'MQ_FILL_DISTANCE', 'box');
    if (fill?.state !== 'not-measurable' || fill.art?.samples !== regionSamples || fill.sampling?.count !== regionSamples) probes.push(`the region under its floor: ${mqSay(fill)}, ${JSON.stringify(fill?.art)}`);
    if (mqRow(at, 'MQ_FILL_DISTANCE', 'box')?.state !== 'undeclared') probes.push(`the region at its floor: ${mqSay(mqRow(at, 'MQ_FILL_DISTANCE', 'box'))}`);
    if (under.candidates[0]?.accepted !== false) probes.push('required rows under their floor were accepted');
    const held = probes.length === 0;
    say(
      'MQ21_A_DOMAIN_UNDER_ITS_SAMPLE_FLOOR_IS_NOT_MEASURABLE_WITH_ITS_COUNT_AND_HULL_SAMPLES_DO_NOT_RAISE_IT',
      held,
      probeDetail(
        held,
        probes,
        `${count} art samples: a floor of ${count + 1} leaves coverage not-measurable naming both, ${count} measures; a hull of ${denser.length} vertices still counts ${dcov?.art?.samples}; ` +
          `the region's ${regionSamples} samples against ${regionSamples + 1}: fill distance not-measurable, against ${regionSamples}: measured`,
      ),
      'P9: the floor is the caller\'s, stated per attachment and per region, and a domain under it is never a pass over nothing — and a hull vertex is not an art sample, so adding them cannot lift a domain over its floor',
    );
  }

  // --- MQ23: each refusal code is reached by one input, naming object, value and requirement --
  {
    const probes: string[] = [];
    const base = (): MeshMeasureInput => mqInput(rectMask, frame, exact, { artFit: strict, maxBoundaryDeviation: null, regions: [] });
    const who = 'probe-slot/probe';
    const thrown: Array<[string, MeshMeasureInput, string]> = [
      ['REDUCE_INPUT_MISSING', { ...base(), minArtSamples: undefined as unknown as number }, 'minArtSamples is missing'],
      ['REDUCE_THRESHOLD_RANGE', { ...base(), art: { ...base().art, threshold: 0 } }, 'threshold is 0'],
      ['REDUCE_MASK_SIZE', { ...base(), art: { ...base().art, mask: { ...rectMask, alpha: rectMask.alpha.slice(1) } } }, `holds ${W * H - 1} bytes`],
      ['REDUCE_MASK_SIZE', { ...base(), art: { ...base().art, frame: mqFrame(W + 2, H) } }, `the mask is ${W}x${H}`],
      ['REDUCE_UV_RANGE', { ...base(), source: { ...exact, uvs: [1.5, ...exact.uvs.slice(1)] } }, 'is 1.5'],
    ];
    const reached: string[] = [];
    for (const [code, input, found] of thrown) {
      const r = refusalOf(input);
      if (r === null || r.code !== code || !r.isMeshError || !r.message.includes(who) || !r.message.includes(found) || !r.message.includes('required')) {
        probes.push(`${code}: ${r === null ? 'not refused' : `${r.code}${r.isMeshError ? '' : ' (not a MeshError)'}: ${r.message}`}`);
      } else reached.push(code);
    }
    // A stated hull the triangles contradict: the source is not read as a mesh, and the report says so by code.
    const wrongHull = measureMeshQuality({ ...base(), source: { ...exact, hull: exact.hull - 1 } });
    const t = wrongHull.termination;
    if (t?.reason !== 'unsupported-topology' || t.code !== 'REDUCE_SOURCE_NOT_ONE_LOOP' || !t.detail.includes(who) || !t.detail.includes(`source.hull says ${exact.hull - 1}`) || !t.detail.includes('required')) {
      probes.push(`a contradicted hull: ${JSON.stringify(t)}`);
    } else reached.push(t.code);
    const regionCase = (name: string, over: Partial<RefinementRegion>): RefinementRegion => ({ name, polygon: mqSquare(C[0], C[1], 2), maxEdgeLength: 4, transition: 1, grade: 1, approximation: null, ...over });
    const regionCases: Array<[string, RefinementRegion, string]> = [
      ['REGION_OUTSIDE_ART', regionCase('outside', { polygon: mqSquare(2, 2, 1) }), 'does not meet the mesh'],
      ['REGION_BOUND_BELOW_GRID', regionCase('fine', { maxEdgeLength: 0.5 }), 'maxEdgeLength is 0.5'],
      ['REGION_SELF_INTERSECTS', regionCase('bowtie', { polygon: [[C[0] - 2, C[1] - 2], [C[0] + 2, C[1] + 2], [C[0] + 2, C[1] - 2], [C[0] - 2, C[1] + 2]] }), 'meet'],
      ['REGION_TRANSITION_NEGATIVE', regionCase('back', { transition: -1 }), 'transition is -1'],
      ['REGION_GRADE_NEGATIVE', regionCase('down', { grade: -1 }), 'grade is -1'],
      ['REGION_NOT_FINITE', regionCase('nan', { maxEdgeLength: NaN }), 'maxEdgeLength is NaN'],
    ];
    for (const [code, region, found] of regionCases) {
      const rep = measureMeshQuality(mqInput(rectMask, frame, exact, { artFit: strict, maxBoundaryDeviation: null, regions: [region] }));
      const rows = mqRows(rep).filter((r) => r.object.region === region.name);
      const reason = rows[0]?.reason ?? '';
      if (rows.length === 0 || rows.some((r) => r.state !== 'refused') || !reason.startsWith(`${code}:`) || !reason.includes(who) || !reason.includes(`"${region.name}"`) || !reason.includes(found) || !reason.includes('required')) {
        probes.push(`${code}: ${rows.map((r) => mqSay(r)).join(', ')} — ${reason}`);
      } else if (rep.candidates[0]?.accepted !== false) probes.push(`${code}: a refused region was accepted`);
      else reached.push(code);
    }
    // The reduction's refusals (stage B2): a malformed field is thrown as the measurement's are; a request that
    // cannot be met is the report's one termination, by code, with no mesh returned.
    const thrownByReduce = reduceRefusalOf({ ...mqReduceInput(lattice), budget: undefined as unknown as { maxCandidates: number } });
    if (thrownByReduce === null || thrownByReduce.code !== 'REDUCE_INPUT_MISSING' || !thrownByReduce.isMeshError || !thrownByReduce.message.includes(who) || !thrownByReduce.message.includes('budget is') || !thrownByReduce.message.includes('required')) {
      probes.push(`reduce, budget left out: ${thrownByReduce === null ? 'not refused' : `${thrownByReduce.code}: ${thrownByReduce.message}`}`);
    } else reached.push('REDUCE_INPUT_MISSING (reduceMesh)');
    const ISLAND = 3;
    const islandMask = mqMask(dir, 'island', W, H, (x, y) => (inRect(x, y) || (x >= 1 && x < 1 + ISLAND && y >= 1 && y < 1 + ISLAND) ? 1 : 0));
    const loose: ArtFitBounds = { minCoverage: 0, maxOvershoot: W, maxUndercut: W };
    const reported: Array<[string, Termination['reason'], MeshReductionInput, string]> = [
      ['REDUCE_SOURCE_FAILS_ITS_ART_BOUNDS', 'invalid-input', mqReduceInput(inward), "the source's MQ_COVERAGE is"],
      ['REDUCE_SOURCE_NOT_ONE_LOOP', 'unsupported-topology', mqReduceInput({ ...lattice, hull: lattice.hull - 1 }), `source.hull says ${lattice.hull - 1}`],
      ['REDUCE_ISLAND_UNREACHED', 'invalid-input', { ...mqReduceInput(lattice, { sourceBounds: loose }), art: { mask: islandMask, threshold: 1, frame } }, `island of ${ISLAND * ISLAND} pixel(s) at (1, 1)`],
      ['REGION_BOUND_BELOW_GRID', 'invalid-input', mqReduceInput(lattice, regionTargets({ ...dense, maxEdgeLength: 0.5 })), 'maxEdgeLength is 0.5'],
      ['REDUCE_PROTECTED_INFLUENCES_OVER_CAP', 'invalid-input', mqReduceInput(twoBone, weightedOver(twoBone, { maxInfluences: 1, minWeight: 0 }, ['a', 'b'])), 'protected influence(s) (a, b)'],
      ['REDUCE_PROTECTED_INFLUENCE_BELOW_GRID', 'invalid-input', mqReduceInput(tinyShare, weightedOver(tinyShare, { maxInfluences: 3, minWeight: 0 }, ['c'])), 'the protected influence "c"'],
      ['REDUCE_DEFORM_INDEXED', 'unsupported-topology', mqReduceInput(lattice, { ...regionTargets(dense), deform: [wave(2 * nearRegion, [1, 2])] }), `animation "probe-wave", slot "probe-slot", attachment "probe", key 1`],
    ];
    for (const [code, reason, input, found] of reported) {
      const out = reduceMesh(input);
      const t = out.report.termination;
      const cand = out.report.candidates[0];
      if (t?.reason !== reason || !('code' in t) || t.code !== code || !t.detail.includes(who) || !t.detail.includes(found) || !t.detail.includes('required')) probes.push(`${code}: ${mqSayEnd(t)}`);
      else if (out.mesh !== null || cand?.geometry !== null || cand.counts !== null || cand.accepted !== false || out.report.candidates.length !== 1 || cand.id !== 'result') probes.push(`${code}: a refused reduction returned a mesh, geometry or acceptance`);
      else reached.push(`${code} (${reason})`);
    }
    const clean = refusalOf(base());
    if (clean !== null) probes.push(`the unplanted input was refused: ${clean.message}`);
    const held = probes.length === 0;
    say(
      'MQ23_EACH_REFUSAL_CODE_IS_REACHED_BY_ONE_INPUT_AND_NAMES_OBJECT_VALUE_AND_REQUIREMENT',
      held,
      probeDetail(held, probes, `${reached.length} refusal(s) reached, each naming ${who}, the value found and the requirement: ${reached.join(', ')} — thrown as MeshReductionError (a MeshError) for the input, a refused row for a region, an unsupported-topology termination for a mesh that is not one loop; the unplanted input is not refused`),
      '§1 and §5: the messages are the interface an agent that cannot see the mesh has, so each refusal names the object, the value it found and the value required',
    );
  }

  // --- MQ25: two runs on one input write byte-identical reports -------------
  {
    const probes: string[] = [];
    const region: RefinementRegion = { name: 'box', polygon: mqSquare(C[0], C[1], 3), maxEdgeLength: 8, transition: 2, grade: 0.5, approximation: { from: 'circle', policy: 'inscribed', maxError: 0.25 } };
    const one = mqInput(pinchMask, pinchFrame, hexMesh, { artFit: strict, maxBoundaryDeviation: 1, minAngle: 10, regions: [] }, { referenceHull: hexagon, preset: { name: 'probe', version: '1' } });
    const first = writeMeshQualityReport(measureMeshQuality(one));
    // The same values with every object built in another key order, and the mask a fresh copy.
    const again: MeshMeasureInput = {
      preset: { version: '1', name: 'probe' },
      boneOrder: null,
      influences: null,
      protect: null,
      regionArtSamples: [],
      minArtSamples: 1,
      referenceHull: hexagon.map(([x, y]): MqPt => [x, y]),
      targets: { regions: [], minAngle: 10, maxBoundaryDeviation: 1, artFit: { maxUndercut: 0, maxOvershoot: 0, minCoverage: 1 } },
      source: { weights: null, hull: hexMesh.hull, triangles: hexMesh.triangles.slice(), uvs: hexMesh.uvs.slice(), points: hexMesh.points.map(([x, y]): MqPt => [x, y]) },
      art: { frame: { conversion: 'texels = px * pageScale', pageScale: 1, height: PW + 16, width: PW, space: 'part-local-drawing-px-y-down' }, threshold: 1, mask: { alpha: pinchMask.alpha.slice(), height: pinchMask.height, width: pinchMask.width } },
      attachment: { attachment: 'probe', slot: 'probe-slot', skin: null },
      id: 'probe',
    };
    const second = writeMeshQualityReport(measureMeshQuality(again));
    const withRegion = writeMeshQualityReport(measureMeshQuality(mqInput(rectMask, frame, exact, { artFit: strict, maxBoundaryDeviation: null, regions: [region] })));
    const withRegionAgain = writeMeshQualityReport(measureMeshQuality(mqInput(rectMask, frame, exact, { artFit: strict, maxBoundaryDeviation: null, regions: [{ ...region }] })));
    const moved = writeMeshQualityReport(measureMeshQuality({ ...one, art: { ...one.art, threshold: 2 } }));
    // The reduction's report and mesh, twice on one input whose second copy is built in another key order.
    const reduceOnce = (): MeshReductionInput => mqReduceInput(lattice, { ...regionTargets(dense), deform: [wave(0, [1, 2, 3, 4])] });
    const reduceAgain = (): MeshReductionInput => {
      const one = reduceOnce();
      return {
        linkedMeshes: [],
        deform: one.deform.map((d) => ({ keys: d.keys.map((k) => ({ ...k })), attachment: { attachment: d.attachment.attachment, slot: d.attachment.slot, skin: d.attachment.skin }, animation: d.animation })),
        regionArtSamples: one.regionArtSamples.map((f) => ({ minArtSamples: f.minArtSamples, region: f.region })),
        minArtSamples: one.minArtSamples,
        budget: { maxCandidates: one.budget.maxCandidates },
        preset: null,
        boneOrder: null,
        influences: null,
        protect: { influences: [], weightJump: null, regionBoundaries: [], edges: [], vertices: [], hull: false },
        targets: { regions: [{ ...dense, polygon: dense.polygon.map(([x, y]): MqPt => [x, y]) }], maxBoundaryDeviation: 0, artFit: { maxUndercut: 0, maxOvershoot: 0, minCoverage: 1 } },
        sourceBounds: { maxUndercut: 0, maxOvershoot: 0, minCoverage: 1 },
        source: { weights: null, hull: lattice.hull, triangles: lattice.triangles.slice(), uvs: lattice.uvs.slice(), points: lattice.points.map(([x, y]): MqPt => [x, y]) },
        art: { frame: { conversion: 'texels = px * pageScale', pageScale: 1, height: H, width: W, space: 'part-local-drawing-px-y-down' }, threshold: 1, mask: { alpha: rectMask.alpha.slice(), height: H, width: W } },
        attachment: { attachment: 'probe', slot: 'probe-slot', skin: null },
      };
    };
    const reducedFirst = reduceMesh(reduceOnce());
    const reducedSecond = reduceMesh(reduceAgain());
    const reducedText = writeMeshQualityReport(reducedFirst.report);
    if (reducedText !== writeMeshQualityReport(reducedSecond.report)) probes.push('two reductions of one input, built in two key orders, wrote different reports');
    if (JSON.stringify(reducedFirst.mesh) !== JSON.stringify(reducedSecond.mesh)) probes.push('two reductions of one input returned different meshes');
    if (writeMeshQualityReport(reduceMesh({ ...reduceOnce(), budget: { maxCandidates: 40 } }).report) === reducedText) probes.push('a smaller budget wrote the same reduce report, so the comparison compares nothing');
    if (!reducedText.startsWith('{\n  "spec": "mesh-quality-report/1",\n  "operation": "reduce",')) probes.push(`the reduce text opens ${JSON.stringify(reducedText.slice(0, 60))}`);
    if (first !== second) probes.push('two runs of one input, built in two key orders, wrote different bytes');
    if (withRegion !== withRegionAgain) probes.push('two runs with a region wrote different bytes');
    if (moved === first) probes.push('a different threshold wrote the same bytes, so the comparison above compares nothing');
    if (!first.startsWith('{\n  "spec": "mesh-quality-report/1",\n  "operation": "measure",') || !first.endsWith('}\n')) probes.push(`the text opens ${JSON.stringify(first.slice(0, 60))} and ends ${JSON.stringify(first.slice(-3))}`);
    const held = probes.length === 0;
    say(
      'MQ25_TWO_RUNS_ON_ONE_INPUT_WRITE_BYTE_IDENTICAL_REPORTS',
      held,
      probeDetail(held, probes, `${first.length} bytes twice, the second input built in reverse key order, and ${withRegion.length} bytes twice with a region; a changed threshold changes them; two-space JSON with spec and operation first and a final newline; a reduce report of ${reducedText.length} bytes and its mesh identical twice across key orders, a smaller budget changing them`),
      'A18\'s standard and build-report/1\'s precedent: the document has no time, path or machine in it, and its key order is the type\'s, never the order an input happened to be built in',
    );
  }

  // --- MQ26: nothing under src/ but the four defining modules names the operations --
  // The bytes half of the contract's MQ26 is EH06's and MB07's (the gallery held to the emit-hash base on every
  // run); this holds the reason they cannot move — no module a build reaches calls the operation. The motion
  // comparison (`src/meshcompare.ts`, issue #1230) is the fourth: it defines `compareMeshesInMotion` and calls
  // `measureMeshQuality` for the setup art fit, and it is itself an explicit call that nothing a build reaches names.
  {
    const probes: string[] = [];
    const DEFINERS = ['src/mesh.ts', 'src/meshquality.ts', 'src/meshreduce.ts', 'src/meshcompare.ts'];
    /** The modules outside the four that define them naming an operation, comments aside, as `file (names)`. */
    const callers = (population: ReadonlyMap<string, string>): string[] =>
      [...population]
        .filter(([rel]) => !DEFINERS.includes(rel))
        .map(([rel, text]) => [rel, [...new Set(codeOnly(text).match(/\b(measureMeshQuality|reduceMesh|compareMeshesInMotion)\b/g) ?? [])]] as const)
        .filter(([, names]) => names.length > 0)
        .map(([rel, names]) => `${rel} (${names.join(', ')})`)
        .sort();
    const population = srcPopulation(ROOT);
    for (const rel of [...DEFINERS, 'src/compile.ts']) if (!population.has(rel)) probes.push(`${rel} is not in the population read off the disk`);
    const found = callers(population);
    if (found.length > 0) probes.push(`modules under src/ name the operation: ${found.join(', ')}`);
    // The plants: the name in a copy of the compiler, and the same name only in a comment there.
    const planted = new Map(population);
    planted.set('src/compile.ts', `${population.get('src/compile.ts') ?? ''}\nconst quality = measureMeshQuality;\n`);
    const plantedFound = callers(planted);
    if (JSON.stringify(plantedFound) !== JSON.stringify(['src/compile.ts (measureMeshQuality)'])) probes.push(`a compile.ts planted to name the operation read ${JSON.stringify(plantedFound)}, not that file by name`);
    const plantedReduce = new Map(population);
    plantedReduce.set('src/compile.ts', `${population.get('src/compile.ts') ?? ''}\nconst reduced = reduceMesh;\n`);
    if (JSON.stringify(callers(plantedReduce)) !== JSON.stringify(['src/compile.ts (reduceMesh)'])) probes.push(`a compile.ts planted to name the reduction read ${JSON.stringify(callers(plantedReduce))}, not that file by name`);
    const plantedCompare = new Map(population);
    plantedCompare.set('src/compile.ts', `${population.get('src/compile.ts') ?? ''}\nconst compared = compareMeshesInMotion;\n`);
    if (JSON.stringify(callers(plantedCompare)) !== JSON.stringify(['src/compile.ts (compareMeshesInMotion)'])) probes.push(`a compile.ts planted to name the comparison read ${JSON.stringify(callers(plantedCompare))}, not that file by name`);
    const commented = new Map(population);
    commented.set('src/compile.ts', `${population.get('src/compile.ts') ?? ''}\n// measureMeshQuality, in a comment\n`);
    if (callers(commented).length !== 0) probes.push('a comment naming the operation was read as a caller');
    const held = probes.length === 0;
    say(
      'MQ26_NO_MODULE_UNDER_SRC_BUT_THE_FOUR_THAT_DEFINE_THE_OPERATIONS_NAMES_THEM_SO_AN_UNCHANGED_SPEC_CANNOT_REACH_THEM',
      held,
      probeDetail(
        held,
        probes,
        `${population.size} module(s) under src/ read off the disk: none but ${DEFINERS.join(', ')} names measureMeshQuality, reduceMesh or compareMeshesInMotion; ` +
          `planted into compile.ts the name reads ${plantedFound.join(', ')}, the reduction's src/compile.ts (reduceMesh) and the comparison's src/compile.ts (compareMeshesInMotion), and in a comment there it reads nothing — the emitted bytes themselves are EH06's and MB07's`,
      ),
      '§0: the operation is an explicit call — no generator default changes and compile never measures or rewrites geometry on its own — so the claim that an unchanged spec emits unchanged bytes rests on nothing in a build reaching it, and that is held here rather than stated',
    );
  }

  // --- MQ27: two attachments, their own masks, thresholds and floors, echoed field for field --
  {
    const probes: string[] = [];
    const W2 = 30;
    const H2 = 36;
    const soft = mqMask(dir, 'soft', W2, H2, (x, y) => (x >= 4 && x < 26 && y >= 4 && y < 32 ? (x < 10 ? 0.4 : 1) : 0));
    const cases: Array<{ input: MeshMeasureInput; label: string }> = [
      { label: 'a', input: { ...mqInput(rectMask, frame, exact, { artFit: strict, maxBoundaryDeviation: null, regions: [] }, { minArtSamples: 3 }), attachment: { skin: 'default', slot: 'left', attachment: 'a' } } },
      {
        label: 'b',
        input: {
          ...mqInput(soft, mqFrame(W2, H2), mqFan([[4, 4], [26, 4], [26, 32], [4, 32]], [15, 18], W2, H2), { artFit: null, maxBoundaryDeviation: null, regions: [] }, { minArtSamples: 7 }),
          art: { mask: soft, threshold: 128, frame: mqFrame(W2, H2) },
          attachment: { skin: 'default', slot: 'right', attachment: 'b' },
        },
      },
    ];
    const readings: string[] = [];
    for (const { input, label } of cases) {
      const echoed = measureMeshQuality(input).effective.attachments;
      const want = [{ attachment: input.attachment, threshold: input.art.threshold, finalThreshold: input.art.threshold, frame: input.art.frame, maskSize: [input.art.mask.width, input.art.mask.height], minArtSamples: input.minArtSamples, regions: [] }];
      if (JSON.stringify(echoed) !== JSON.stringify(want)) probes.push(`${label}: echoed ${JSON.stringify(echoed)}, given ${JSON.stringify(want)}`);
      const rows = mqRows(measureMeshQuality(input)).filter((r) => r.art !== undefined && r.raster !== undefined);
      const samples = artCount(input.art.mask, input.art.threshold);
      if (rows.length === 0 || rows.some((r) => r.art?.threshold !== input.art.threshold || r.art.samples !== samples)) probes.push(`${label}: raster rows read ${JSON.stringify(rows.map((r) => r.art))}, not threshold ${input.art.threshold} over ${samples}`);
      readings.push(`${label} ${input.art.mask.width}x${input.art.mask.height} at alpha >= ${input.art.threshold}: ${samples} samples, floor ${input.minArtSamples}`);
    }
    if (artCount(soft, 128) === artCount(soft, 1)) probes.push('the soft plate reads the same art at both thresholds, so the threshold is not exercised');
    const held = probes.length === 0;
    say(
      'MQ27_CONTROL_TWO_ATTACHMENTS_WITH_THEIR_OWN_MASKS_THRESHOLDS_AND_SAMPLE_FLOORS_ARE_EACH_MEASURED_AND_ECHOED_FIELD_FOR_FIELD',
      held,
      probeDetail(held, probes, `${readings.join('; ')} — each report echoes its own attachment, threshold, frame, mask size and floor, and every raster row is keyed by its own threshold`),
      'correction 1: art, threshold, frame and sample floor are per attachment and never shared; the echo is the inputs with their structure, so a report alone says what it was measured against',
    );
  }

  // --- MQ28: one mask given for two attachments of different size is refused naming both --
  {
    const probes: string[] = [];
    const otherFrame = mqFrame(W + 8, H - 8);
    const r = refusalOf({ ...mqInput(rectMask, otherFrame, exact, noTargets), attachment: { skin: null, slot: 'right', attachment: 'b' } });
    if (r === null || r.code !== 'REDUCE_MASK_SIZE' || !r.message.includes('right/b') || !r.message.includes(`the mask is ${W}x${H}`) || !r.message.includes(`required a ${W + 8}x${H - 8} mask`)) {
      probes.push(r === null ? 'the shared mask was measured' : `${r.code}: ${r.message}`);
    }
    const held = probes.length === 0;
    say(
      'MQ28_ONE_MASK_GIVEN_FOR_TWO_ATTACHMENTS_OF_DIFFERENT_SIZE_IS_REFUSED_NAMING_BOTH',
      held,
      probeDetail(held, probes, `attachment a's ${W}x${H} mask handed to attachment b's ${W + 8}x${H - 8} frame: ${r?.message}`),
      'correction 1, the mask half (a duplicate candidate id is stage C\'s): a mask is one attachment\'s, so one of the wrong size is refused naming the attachment, the size found and the size required',
    );
  }

  // --- MQ29: px, fraction and count rows state their quantum and increment; a value at its bound passes at-bound --
  {
    const probes: string[] = [];
    const SCALE = 2;
    const texels = mqMask(dir, 'texels', W * SCALE, H * SCALE, (x, y) => (inRect(Math.floor(x / SCALE), Math.floor(y / SCALE)) ? 1 : 0));
    const both = mqFan([hull[0], [X1 - K_IN, Y0 + K_IN], [X1 + K_OUT, Y1], hull[3]], C, W, H);
    const first = measureMeshQuality(mqInput(texels, mqFrame(W, H, SCALE), both, noTargets));
    const v = (code: string): number => mqRow(first, code, null, code === 'MQ_OVERSHOOT' ? 8 : undefined)?.value ?? NaN;
    const atBounds: ArtFitBounds = { minCoverage: v('MQ_COVERAGE'), maxOvershoot: v('MQ_OVERSHOOT'), maxUndercut: v('MQ_UNDERCUT') };
    const rep = measureMeshQuality(mqInput(texels, mqFrame(W, H, SCALE), both, { artFit: atBounds, maxBoundaryDeviation: null, regions: [] }));
    const samples = artCount(texels, 1);
    const expect: Array<[string, number]> = [
      ['MQ_COVERAGE', 1 / samples],
      ['MQ_OVERSHOOT', 1 / SCALE],
      ['MQ_UNDERCUT', 1 / SCALE],
      ['MQ_HOLES', 1],
      ['MQ_ISLANDS', 1],
    ];
    for (const [code, increment] of expect) {
      const row = mqRow(rep, code, null, code === 'MQ_OVERSHOOT' || code === 'MQ_HOLES' ? 8 : undefined);
      if (row?.raster?.spatialQuantum !== 1 / SCALE || row.raster.valueIncrement !== increment) probes.push(`${code}: quantum ${row?.raster?.spatialQuantum}, increment ${row?.raster?.valueIncrement}, not ${1 / SCALE} and ${increment}`);
    }
    for (const code of ['MQ_COVERAGE', 'MQ_OVERSHOOT', 'MQ_UNDERCUT']) {
      const row = mqRow(rep, code, null, code === 'MQ_OVERSHOOT' ? 8 : undefined);
      if (row?.state !== 'pass' || row.raster?.nearBound !== 'at-bound') probes.push(`${mqSay(row)} ${row?.raster?.nearBound}, not pass at-bound`);
    }
    if (!((atBounds.maxOvershoot ?? 0) > 0) || !(atBounds.minCoverage < 1)) probes.push(`the fixture measured overshoot ${atBounds.maxOvershoot} and coverage ${atBounds.minCoverage}, so a bound at the value is not a boundary case`);
    const held = probes.length === 0;
    say(
      'MQ29_CONTROL_PX_FRACTION_AND_COUNT_ROWS_STATE_THEIR_SPATIAL_QUANTUM_AND_THEIR_OWN_VALUE_INCREMENT_AND_A_VALUE_AT_ITS_BOUND_PASSES_AT_BOUND',
      held,
      probeDetail(held, probes, `a scale: ${SCALE} page (${texels.width}x${texels.height} texels for a ${W}x${H} px frame): spatial quantum ${1 / SCALE} px everywhere; increments ${expect.map(([c, i]) => `${c} ${i}`).join(', ')}; bounds set to the measured coverage ${atBounds.minCoverage}, overshoot ${atBounds.maxOvershoot} and undercut ${atBounds.maxUndercut} all pass at-bound`),
      'correction 2: the grid and the value\'s own step are two fields, and equality with an inclusive bound is a state of its own rather than a float comparison\'s mood',
    );
  }

  // --- MQ30: a coverage within one spatial quantum but beyond one sample increment is not flagged --
  {
    const probes: string[] = [];
    const probe = measureMeshQuality(mqInput(rectMask, frame, inward, noTargets));
    const value = mqRow(probe, 'MQ_COVERAGE')?.value ?? NaN;
    const samples = mqRow(probe, 'MQ_COVERAGE')?.art?.samples ?? NaN;
    const bound = value - 3 / samples;
    const rep = measureMeshQuality(mqInput(rectMask, frame, inward, { artFit: { minCoverage: bound, maxOvershoot: 0, maxUndercut: 1e6 }, maxBoundaryDeviation: null, regions: [] }));
    const row = mqRow(rep, 'MQ_COVERAGE');
    const quantum = row?.raster?.spatialQuantum ?? NaN;
    if (!(Math.abs(value - bound) < quantum)) probes.push(`the gap ${Math.abs(value - bound)} is not under one spatial quantum ${quantum}, so revision 1's rule would not have flagged it either`);
    if (row?.raster?.nearBound !== 'clear' || row.state !== 'pass') probes.push(`${mqSay(row)} ${row?.raster?.nearBound}, not pass and clear`);
    const held = probes.length === 0;
    say(
      'MQ30_A_COVERAGE_WITHIN_ONE_SPATIAL_QUANTUM_BUT_BEYOND_ONE_SAMPLE_INCREMENT_OF_ITS_BOUND_IS_NOT_FLAGGED',
      held,
      probeDetail(held, probes, `coverage ${value} against ${bound}: a gap of ${Math.abs(value - bound).toFixed(6)}, under the ${quantum} px quantum and three ${(1 / samples).toFixed(6)} increments wide — ${row?.raster?.nearBound}`),
      'correction 2\'s planted failure: revision 1 compared a coverage fraction with a distance in pixels, which flags almost every coverage; the increment in the row\'s own unit does not',
    );
  }

  // --- MQ34: a source that is not one loop reports source counts null with a reason, not zeros --
  {
    const probes: string[] = [];
    const islands = mqMesh(
      [
        [X0, Y0],
        [X0 + 6, Y0],
        [X0, Y0 + 6],
        [X1, Y1],
        [X1 - 6, Y1],
        [X1, Y1 - 6],
      ],
      [0, 1, 2, 3, 4, 5],
      6,
      H,
      W,
    );
    const rep = measureMeshQuality(mqInput(rectMask, frame, islands, { artFit: strict, maxBoundaryDeviation: null, regions: [] }));
    const cand = rep.candidates[0];
    const t = rep.termination;
    if (rep.sourceCounts !== null) probes.push(`sourceCounts is ${JSON.stringify(rep.sourceCounts)}`);
    if (cand?.counts !== null || cand.geometry !== null || cand.accepted !== false) probes.push(`the candidate reads counts ${JSON.stringify(cand?.counts)}, geometry ${cand?.geometry === null ? 'null' : 'present'}, accepted ${cand?.accepted}`);
    if (t?.reason !== 'unsupported-topology' || t.code !== 'REDUCE_SOURCE_NOT_ONE_LOOP' || !t.detail.includes('not one closed loop')) probes.push(`the termination is ${JSON.stringify(t)}`);
    if (!writeMeshQualityReport(rep).includes('"sourceCounts": null')) probes.push('the document does not write sourceCounts as null');
    const held = probes.length === 0;
    say(
      'MQ34_A_SOURCE_THAT_IS_NOT_ONE_LOOP_REPORTS_SOURCE_COUNTS_NULL_WITH_A_REASON_NOT_ZEROS',
      held,
      probeDetail(held, probes, `two separate triangles: sourceCounts null, the candidate's counts and geometry null and not accepted, termination ${t?.reason} ${t && 'code' in t ? t.code : ''}: ${t && 'detail' in t ? t.detail : ''}`),
      'correction 3: a count is never invented, so a source that cannot be read as a mesh has no counts, and the report says why rather than writing zeros a reader would take for a measurement',
    );
  }

  // --- MQ44: a refused trace leaves trace deviation not measurable and the source accepted on its required rows --
  {
    const probes: string[] = [];
    const first = measureMeshQuality(mqInput(pinchMask, pinchFrame, hexMesh, noTargets));
    const v = (code: string): number => mqRow(first, code, null, code === 'MQ_OVERSHOOT' ? 8 : undefined)?.value ?? NaN;
    const rep = measureMeshQuality(mqInput(pinchMask, pinchFrame, hexMesh, { artFit: { minCoverage: v('MQ_COVERAGE'), maxOvershoot: v('MQ_OVERSHOOT'), maxUndercut: v('MQ_UNDERCUT') }, maxBoundaryDeviation: null, regions: [] }));
    const trace = mqRow(rep, 'MQ_TRACE_DEVIATION');
    if (trace?.state !== 'not-measurable' || !(trace.reason ?? '').includes('the tracer refused')) probes.push(`${mqSay(trace)}: ${trace?.reason}`);
    if (rep.candidates[0]?.accepted !== true || rep.candidates[0]?.geometry?.verdict !== 'pass') probes.push(`verdict ${rep.candidates[0]?.geometry?.verdict}, accepted ${rep.candidates[0]?.accepted}: ${mqRows(rep).filter((r) => r.state === 'fail').map(mqSay).join(', ')}`);
    const held = probes.length === 0;
    say(
      'MQ44_A_REFUSED_TRACE_LEAVES_TRACE_DEVIATION_NOT_MEASURABLE_AND_THE_SOURCE_ACCEPTED_ON_ITS_REQUIRED_ROWS',
      held,
      probeDetail(held, probes, `the pinch plate with its art fit declared at the measured values: ${mqSay(trace)} — ${trace?.reason?.slice(0, 96)}…; verdict ${rep.candidates[0]?.geometry?.verdict}, accepted`),
      'P13: the traced boundary is a diagnostic, never required, so a tracer refusal is reported with its own reason and takes nothing away from the rows the caller did require',
    );
  }

  // ---------------------------------------------------------------------------
  // stage B2: reduceMesh — reduction and refinement, two operations composed
  // ---------------------------------------------------------------------------

  // --- MQ46: reduction alone (no region): fewer vertices, every bound held; a bound that blocks every step is named --
  {
    const probes: string[] = [];
    const run = mqReduce('reduction alone, the lattice', mqReduceInput(lattice));
    const { mesh, report } = run;
    const t = report.termination;
    const cand = report.candidates[0];
    if (mesh === null) probes.push(`no mesh: ${mqSayEnd(t)}`);
    else {
      if (mesh.points.length >= lattice.points.length) probes.push(`${lattice.points.length} vertices in, ${mesh.points.length} out`);
      if (cand?.accepted !== true || cand.geometry?.verdict !== 'pass') probes.push(`verdict ${cand?.geometry?.verdict}, accepted ${cand?.accepted}: ${mqRows(report).filter((r) => r.state === 'fail').map(mqSay).join(', ')}`);
      if (cand?.changes?.insertedVertices !== 0 || cand.changes.removedVertices !== lattice.points.length - mesh.points.length) probes.push(`changes ${JSON.stringify(cand?.changes)}`);
      if (t?.reason !== 'no-further-valid-reduction') probes.push(`termination ${mqSayEnd(t)}`);
      // Survivors keep position and UV bit for bit (P19), read through the index map the result states.
      mesh.indexMap.forEach((r, s) => {
        if (r === null) return;
        if (mesh.points[r][0] !== lattice.points[s][0] || mesh.points[r][1] !== lattice.points[s][1] || mesh.uvs[2 * r] !== lattice.uvs[2 * s] || mesh.uvs[2 * r + 1] !== lattice.uvs[2 * s + 1]) probes.push(`source vertex ${s} moved or changed UV as result vertex ${r}`);
      });
      // The result measured again by the B1 operation on its own, against the same art and the source hull.
      const again = measureMeshQuality(mqInput(rectMask, frame, mesh, { artFit: strict, maxBoundaryDeviation: 0, regions: [] }, { referenceHull: lattice.points.slice(0, lattice.hull) }));
      if (again.candidates[0]?.accepted !== true) probes.push(`measured again on its own, the result is not accepted: ${mqRows(again).filter((r) => r.state === 'fail').map(mqSay).join(', ')}`);
      if (writeMeshQualityReport(report).toLowerCase().includes('minimal')) probes.push('the report says "minimal"');
    }
    // The plant: an octagon, every vertex on the hull and none collinear, with the boundary held at 0 — every removal moves the hull.
    const cut = 6;
    const octagon: MqPt[] = [[X0 + cut, Y0], [X1 - cut, Y0], [X1, Y0 + cut], [X1, Y1 - cut], [X1 - cut, Y1], [X0 + cut, Y1], [X0, Y1 - cut], [X0, Y0 + cut]];
    const octMesh = mqMesh(octagon, earClip(octagon), octagon.length, H, W);
    const loose: ArtFitBounds = { minCoverage: 0, maxOvershoot: W, maxUndercut: W };
    const blocked = mqReduce('reduction alone, every step blocked', mqReduceInput(octMesh, { sourceBounds: loose, targets: { artFit: loose, maxBoundaryDeviation: 0, regions: [] } }));
    const bt = blocked.report.termination;
    if (bt?.reason !== 'no-further-valid-reduction' || !bt.blockingConstraint.startsWith('MQ_BOUNDARY_DEVIATION:') || bt.candidatesTried !== octagon.length) probes.push(`the octagon: ${mqSayEnd(bt)}, not blocked by MQ_BOUNDARY_DEVIATION after ${octagon.length} candidates`);
    else if (blocked.mesh === null || blocked.mesh.points.length !== octagon.length || blocked.report.candidates[0]?.accepted !== true) probes.push(`the octagon came back with ${blocked.mesh?.points.length} vertices, accepted ${blocked.report.candidates[0]?.accepted}`);
    const held = probes.length === 0;
    say(
      'MQ46_CONTROL_REDUCTION_ALONE_REMOVES_VERTICES_HOLDING_EVERY_BOUND_AND_A_BOUND_THAT_BLOCKS_EVERY_STEP_IS_NAMED',
      held,
      probeDetail(
        held,
        probes,
        `no region: the ${lattice.points.length}-vertex lattice reduced to ${mesh?.points.length} (${mesh?.hull} on the hull) at coverage 1, overshoot 0, undercut 0 and boundary deviation 0, accepted, survivors unmoved, re-measured on their own and accepted; ` +
          `${mqSayEnd(t)}; the octagon with its boundary held at 0: ${mqSayEnd(bt)}; cost ${run.tried} candidate(s) in ${run.ms.toFixed(1)} ms and ${blocked.tried} in ${blocked.ms.toFixed(1)} ms`,
      ),
      'rig-parts#126 (6042150608): the reduction is one of two composed operations and has to pass with the other idle — a step is taken only when every declared bound holds after it, and a stop says which bound stopped it, never that the result is minimal',
    );
  }

  // --- MQ47: refinement alone (every source vertex protected): inserted only in the region and its band, L(R) holds; a bound under one texel is refused --
  {
    const probes: string[] = [];
    const before = measureMeshQuality(mqInput(rectMask, frame, lattice, { artFit: strict, maxBoundaryDeviation: null, regions: [dense] }));
    if (mqRow(before, 'MQ_MAX_EDGE', 'dense')?.state !== 'fail') probes.push(`the source already meets the region: ${mqSay(mqRow(before, 'MQ_MAX_EDGE', 'dense'))}`);
    if (mqRow(before, 'MQ_COVERAGE')?.state !== 'pass') probes.push(`the source does not meet its art bounds: ${mqSay(mqRow(before, 'MQ_COVERAGE'))}`);
    const run = mqReduce('refinement alone, the dense region', mqReduceInput(lattice, { ...regionTargets(dense), protect: everySource(lattice) }));
    const { mesh, report } = run;
    const t = report.termination;
    const outside: string[] = [];
    let over: string[] = [];
    if (mesh === null) probes.push(`no mesh: ${mqSayEnd(t)}`);
    else {
      const cand = report.candidates[0];
      if (mesh.inserted.length === 0 || cand?.changes?.insertedVertices !== mesh.inserted.length || cand.changes.removedVertices !== 0) probes.push(`inserted ${mesh.inserted.length}, changes ${JSON.stringify(cand?.changes)}`);
      if (mesh.indexMap.some((r) => r === null)) probes.push('a protected source vertex was removed');
      for (const r of mesh.inserted) if (!mqInRegionOrBand(mesh.points[r], dense)) outside.push(`${r} at (${mesh.points[r].join(', ')})`);
      if (outside.length > 0) probes.push(`inserted outside the region and its band: ${outside.join(', ')}`);
      over = mqOverBound(mesh, dense);
      if (over.length > 0) probes.push(`L(R) read by the test: ${over.join(', ')}`);
      if (mqRow(report, 'MQ_MAX_EDGE', 'dense')?.state !== 'pass' || cand?.accepted !== true) probes.push(`${mqSay(mqRow(report, 'MQ_MAX_EDGE', 'dense'))}, accepted ${cand?.accepted}`);
      if (t?.reason !== 'no-further-valid-reduction' || !t.blockingConstraint.startsWith('protect:')) probes.push(`termination ${mqSayEnd(t)}, not the reduction finding every source vertex protected`);
      // Inserted vertices last, ascending by (y, x) — the canonical order of §1, read off the points.
      const tail = mesh.inserted.filter((r) => r >= mesh.hull);
      for (let i = 1; i < tail.length; i++) {
        const [p, q] = [mesh.points[tail[i - 1]], mesh.points[tail[i]]];
        if (tail[i] !== tail[i - 1] + 1 || p[1] > q[1] || (p[1] === q[1] && p[0] >= q[0])) probes.push(`inserted interior vertices ${tail[i - 1]} and ${tail[i]} are not consecutive and ascending by (y, x)`);
      }
    }
    // The plant: the same region with a bound under one texel.
    const below = mqReduce('refinement alone, a bound under one texel', mqReduceInput(lattice, { ...regionTargets({ ...dense, maxEdgeLength: 1 / frame.pageScale / 2 }), protect: everySource(lattice) }));
    const pt = below.report.termination;
    if (pt?.reason !== 'invalid-input' || pt.code !== 'REGION_BOUND_BELOW_GRID' || below.mesh !== null) probes.push(`a bound of half a texel: ${mqSayEnd(pt)}, mesh ${below.mesh === null ? 'null' : 'returned'}`);
    const held = probes.length === 0;
    say(
      'MQ47_CONTROL_REFINEMENT_ALONE_INSERTS_ONLY_INSIDE_THE_REGION_AND_ITS_BAND_UNTIL_L_OF_R_HOLDS_AND_A_BOUND_UNDER_ONE_TEXEL_IS_REFUSED',
      held,
      probeDetail(
        held,
        probes,
        `every source vertex protected: the lattice ${mqSay(mqRow(before, 'MQ_MAX_EDGE', 'dense'))} before; ${mesh?.inserted.length} vertices inserted, every one inside the region or its ${dense.transition} px band by the test's own distance, ` +
          `${mqSay(mqRow(report, 'MQ_MAX_EDGE', 'dense'))} and ${mqSay(mqRow(report, 'MQ_TRANSITION', 'dense'))} after, no edge over by the test's own reading, accepted; ${mqSayEnd(t)}; ` +
          `half a texel: ${pt?.reason} ${pt && 'code' in pt ? pt.code : ''}; cost ${run.tried} candidate(s) in ${run.ms.toFixed(1)} ms`,
      ),
      'rig-parts#126 (6042150608): refinement is the other composed operation and has to pass with the reduction idle — P16\'s checkable form, every inserted vertex inside the region or its band, and §5\'s L(R) on the emitted edges, measured whole',
    );
  }

  // --- MQ14: a localised region refines inside and inserts no vertex outside its region and band --
  {
    const probes: string[] = [];
    const narrow: RefinementRegion = { ...dense, transition: 6, grade: 2 };
    const readings: string[] = [];
    for (const region of [dense, narrow]) {
      const { mesh, report } = mqReduce(`composed, band ${region.transition}`, mqReduceInput(lattice, regionTargets(region)));
      if (mesh === null) {
        probes.push(`band ${region.transition}: no mesh: ${mqSayEnd(report.termination)}`);
        continue;
      }
      const outside = mesh.inserted.filter((r) => !mqInRegionOrBand(mesh.points[r], region));
      if (mesh.inserted.length === 0) probes.push(`band ${region.transition}: nothing inserted`);
      if (outside.length > 0) probes.push(`band ${region.transition}: inserted outside the region and its band: ${outside.map((r) => `(${mesh.points[r].join(', ')})`).join(', ')}`);
      const over = mqOverBound(mesh, region);
      if (over.length > 0 || report.candidates[0]?.accepted !== true) probes.push(`band ${region.transition}: accepted ${report.candidates[0]?.accepted}, over ${over.join(', ')}`);
      readings.push(`band ${region.transition}, grade ${region.grade}: ${mesh.inserted.length} inserted, ${report.candidates[0]?.changes?.removedVertices} source vertices removed after, all inside`);
    }
    const held = probes.length === 0;
    say(
      'MQ14_A_LOCALISED_REGION_REFINES_INSIDE_AND_INSERTS_NO_VERTEX_OUTSIDE_ITS_REGION_AND_BAND',
      held,
      probeDetail(held, probes, `${readings.join('; ')} — the reduction ran after the refinement and kept L(R) on every step`),
      'P16: outside every region and band there is no density constraint, so wholesale refinement of unrelated areas is not allowed — the checkable form is that every inserted vertex lies inside the union of the closed regions and their bands',
    );
  }

  // --- MQ32: a coarse source that meets its art bounds but not the region density is refined, not refused --
  {
    const probes: string[] = [];
    const coarse = mqReduce('a coarse source and a region', mqReduceInput(lattice, regionTargets(dense)));
    const ct = coarse.report.termination;
    if (ct?.reason === 'invalid-input' || coarse.mesh === null || coarse.mesh.inserted.length === 0 || coarse.report.candidates[0]?.accepted !== true) probes.push(`the coarse lattice: ${mqSayEnd(ct)}, ${coarse.mesh?.inserted.length} inserted, accepted ${coarse.report.candidates[0]?.accepted}`);
    if (coarse.report.sourceCounts?.interiorVertices !== lattice.points.length - lattice.hull) probes.push(`sourceCounts ${JSON.stringify(coarse.report.sourceCounts)}`);
    // The plant: a source that fails its own art bounds is refused by name; the same source held to looser
    // source bounds is admitted, and its stricter targets stop the reduction rather than refuse it.
    const failing = mqReduce('a source under its art bounds', mqReduceInput(inward));
    const ft = failing.report.termination;
    if (ft?.reason !== 'invalid-input' || ft.code !== 'REDUCE_SOURCE_FAILS_ITS_ART_BOUNDS' || failing.mesh !== null) probes.push(`a source under its bounds: ${mqSayEnd(ft)}`);
    const admitted = mqReduce('the same source under looser source bounds', mqReduceInput(inward, { sourceBounds: { minCoverage: 0, maxOvershoot: W, maxUndercut: W } }));
    const at = admitted.report.termination;
    if (at?.reason !== 'no-further-valid-reduction' || !at.blockingConstraint.startsWith('MQ_COVERAGE:') || admitted.report.candidates[0]?.accepted !== false) probes.push(`targets stricter than the source bounds: ${mqSayEnd(at)}, accepted ${admitted.report.candidates[0]?.accepted}`);
    const held = probes.length === 0;
    say(
      'MQ32_CONTROL_A_COARSE_SOURCE_THAT_MEETS_ITS_ART_BOUNDS_BUT_NOT_THE_REGION_DENSITY_IS_REFINED_NOT_REFUSED',
      held,
      probeDetail(
        held,
        probes,
        `the coarse lattice: ${coarse.mesh?.inserted.length} inserted, ${mqSay(mqRow(coarse.report, 'MQ_MAX_EDGE', 'dense'))}, accepted; a source under its own bounds: ${ft && 'code' in ft ? ft.code : ''}; ` +
          `the same source under looser bounds is admitted and its targets stop it: ${mqSayEnd(at)}`,
      ),
      'correction 3: REDUCE_SOURCE_FAILS_ITS_ART_BOUNDS fires on sourceBounds only — a region density or a target the source does not meet is what the result is driven towards, never an admission condition',
    );
  }

  // --- MQ33: a budget that expires before any candidate meets the targets returns no mesh, no geometry, not accepted --
  {
    const probes: string[] = [];
    const short = mqReduce('a budget of one step and a region', mqReduceInput(lattice, { ...regionTargets(dense), budget: { maxCandidates: 1 } }));
    const t = short.report.termination;
    const cand = short.report.candidates[0];
    if (t?.reason !== 'budget-exhausted' || t.result !== 'none-met-the-targets' || t.budget !== 1 || t.candidatesTried !== 1) probes.push(`termination ${mqSayEnd(t)}`);
    if (short.mesh !== null || cand?.geometry !== null || cand.counts !== null || cand.accepted !== false || cand.changes !== undefined) probes.push(`mesh ${short.mesh === null ? 'null' : 'returned'}, geometry ${cand?.geometry === null ? 'null' : 'present'}, counts ${JSON.stringify(cand?.counts)}, accepted ${cand?.accepted}`);
    if (short.report.sourceCounts === null) probes.push('sourceCounts is null, though the source was read');
    if (!writeMeshQualityReport(short.report).includes('"geometry": null')) probes.push('the document does not write geometry as null');
    const held = probes.length === 0;
    say(
      'MQ33_A_BUDGET_THAT_EXPIRES_BEFORE_ANY_CANDIDATE_MEETS_THE_TARGETS_RETURNS_NO_MESH_NO_GEOMETRY_AND_NOT_ACCEPTED',
      held,
      probeDetail(held, probes, `one step for a region that needs ${(mqReduce('the same region with room', mqReduceInput(lattice, { ...regionTargets(dense), protect: everySource(lattice) })).mesh?.inserted.length ?? '?')}: ${mqSayEnd(t)}; no mesh, geometry and counts null, not accepted; sourceCounts kept`),
      'correction 3 and P6: a budget that ends before the targets are met has no candidate to offer, and a report that offered the half-refined mesh would be accepting what was never measured to pass',
    );
  }

  // --- MQ24: each termination reason is reached by one input --
  {
    const probes: string[] = [];
    const cases: Array<[string, MeshReductionInput, (t: Termination | null) => boolean]> = [
      ['no-further-valid-reduction', mqReduceInput(lattice), (t) => t?.reason === 'no-further-valid-reduction'],
      ['budget-exhausted, best-meeting-every-bound', mqReduceInput(lattice, { budget: { maxCandidates: 3 } }), (t) => t?.reason === 'budget-exhausted' && t.result === 'best-meeting-every-bound' && t.candidatesTried === 3],
      ['budget-exhausted, none-met-the-targets', mqReduceInput(lattice, { ...regionTargets(dense), budget: { maxCandidates: 0 } }), (t) => t?.reason === 'budget-exhausted' && t.result === 'none-met-the-targets' && t.candidatesTried === 0],
      ['invalid-input', mqReduceInput(inward), (t) => t?.reason === 'invalid-input'],
      ['unsupported-topology', mqReduceInput({ ...lattice, hull: lattice.hull - 1 }), (t) => t?.reason === 'unsupported-topology'],
    ];
    const readings: string[] = [];
    for (const [label, input, want] of cases) {
      const out = mqReduce(label, input);
      const r = out.report;
      if (!want(r.termination)) probes.push(`${label}: ${mqSayEnd(r.termination)}`);
      if (r.operation !== 'reduce' || r.candidates.length !== 1 || r.candidates[0].id !== 'result' || r.poser !== null || r.motionRequired !== false) probes.push(`${label}: operation ${r.operation}, ${r.candidates.length} candidate(s) id ${r.candidates[0]?.id}`);
      const text = writeMeshQualityReport(r);
      if ((text.match(/"reason": "(no-further-valid-reduction|budget-exhausted|invalid-input|unsupported-topology)"/g) ?? []).length !== 1) probes.push(`${label}: the document does not carry exactly one termination`);
      if (text.toLowerCase().includes('minimal')) probes.push(`${label}: the report says "minimal"`);
      const best = r.termination?.reason === 'budget-exhausted' && r.termination.result === 'best-meeting-every-bound';
      if (best && (out.mesh === null || r.candidates[0].accepted !== true)) probes.push(`${label}: the best result was not returned accepted`);
      readings.push(`${label} (${out.tried ?? '—'} tried, ${out.ms.toFixed(1)} ms)`);
    }
    const held = probes.length === 0;
    say(
      'MQ24_EACH_TERMINATION_REASON_IS_REACHED_BY_ONE_INPUT',
      held,
      probeDetail(held, probes, `${readings.join('; ')} — each report one candidate "result" and exactly one termination, none says minimal`),
      '*Termination reasons*: every reduce report carries exactly one, so a reader can tell a local stop from a spent budget from a refusal without reading the rows',
    );
  }

  // --- MQ17: a removal remaps a vertices run, a reorder remaps too, and an insertion under one is refused by name --
  {
    const probes: string[] = [];
    // The run covers the first five hull vertices: two corners that survive (the second reordered to index 1) and three collinear ones that go.
    const COVERED = 5;
    const values = Array.from({ length: 2 * COVERED }, (_, i) => i + 1);
    const { mesh, report } = mqReduce('a keyed lattice', mqReduceInput(lattice, { deform: [wave(0, values)], linkedMeshes: [{ skin: null, slot: 'probe-slot', attachment: 'probe-linked' }] }));
    let remapped: RemappedDeformKey | undefined;
    if (mesh === null) probes.push(`no mesh: ${mqSayEnd(report.termination)}`);
    else {
      remapped = mesh.deform.remapped[0];
      const want = new Map<number, number>();
      const dropped: number[] = [];
      for (let s = 0; s < COVERED; s++) {
        const r = mesh.indexMap[s];
        if (r === null) dropped.push(s);
        else for (const c of [0, 1]) want.set(2 * r + c, values[2 * s + c]);
      }
      const moved = [...Array(COVERED).keys()].filter((s) => mesh.indexMap[s] !== null && mesh.indexMap[s] !== s);
      if (remapped === undefined || mesh.deform.remapped.length !== 1) probes.push(`remapped ${JSON.stringify(mesh.deform.remapped)}`);
      else {
        for (const [at, v] of want) if (remapped.vertices[at - remapped.offset] !== v) probes.push(`result entry ${at} reads ${remapped.vertices[at - remapped.offset]}, the source's ${v}`);
        remapped.vertices.forEach((v, j) => {
          if (!want.has(remapped!.offset + j) && v !== 0) probes.push(`result entry ${remapped!.offset + j} reads ${v} and no surviving keyed vertex is there`);
        });
        if (JSON.stringify(remapped.droppedVertices) !== JSON.stringify(dropped)) probes.push(`dropped ${JSON.stringify(remapped.droppedVertices)}, removed ${JSON.stringify(dropped)}`);
        if (dropped.length === 0 || moved.length === 0) probes.push(`the run lost ${dropped.length} vertex(es) and ${moved.length} survivor(s) moved index, so the remap was not exercised both ways`);
      }
      const changes = report.candidates[0]?.changes;
      if (mesh.deform.reevaluated.length !== 1 || mesh.deform.reevaluated[0].key !== 2 || changes?.deformReevaluated.length !== 1) probes.push(`the transform key: ${JSON.stringify(mesh.deform.reevaluated)}`);
      if (JSON.stringify(changes?.deformRemapped[0]?.droppedVertices) !== JSON.stringify(dropped)) probes.push(`the report's dropped vertices ${JSON.stringify(changes?.deformRemapped)}`);
      if (mesh.linkedMeshes.length !== 1 || changes?.linkedMeshes.length !== 1) probes.push(`linked meshes ${JSON.stringify(mesh.linkedMeshes)}`);
    }
    // Refused by name: an insertion under the run, a weighted keyed vertex whose influence order changes, and a linked mesh's own keys.
    const refusals: Array<[string, MeshReductionInput, string]> = [
      ['an insertion beside a keyed vertex', mqReduceInput(lattice, { ...regionTargets(dense), deform: [wave(2 * nearRegion, [1, 2])] }), `keys source vertex ${nearRegion}`],
      [
        'a weighted keyed vertex listed weakest first',
        mqReduceInput(
          weighted(lattice, (_, i) => (i === 0 ? [{ bone: 'b', weight: 0.25 }, { bone: 'a', weight: 0.75 }] : [{ bone: 'a', weight: 1 }])),
          { influences: { maxInfluences: 2, minWeight: 0 }, boneOrder: ['a', 'b'], deform: [wave(0, [1, 2, 3, 4])] },
        ),
        'weighted [b,a], which the result binds [a,b]',
      ],
      [
        "a linked mesh's own keys",
        mqReduceInput(lattice, { linkedMeshes: [{ skin: null, slot: 'probe-slot', attachment: 'probe-linked' }], deform: [{ ...wave(0, [1, 2]), attachment: { skin: null, slot: 'probe-slot', attachment: 'probe-linked' } }] }),
        'is keyed on a linked mesh',
      ],
    ];
    const refused: string[] = [];
    for (const [label, input, found] of refusals) {
      const out = reduceMesh(input);
      const t = out.report.termination;
      if (t?.reason !== 'unsupported-topology' || t.code !== 'REDUCE_DEFORM_INDEXED' || !t.detail.includes('animation "probe-wave"') || !t.detail.includes('slot "probe-slot"') || !t.detail.includes('key 1') || !t.detail.includes(found) || out.mesh !== null) {
        probes.push(`${label}: ${mqSayEnd(t)}`);
      } else refused.push(label);
    }
    const held = probes.length === 0;
    say(
      'MQ17_A_REMOVAL_REMAPS_A_VERTICES_RUN_A_REORDER_ONLY_CHANGE_REMAPS_TOO_AND_AN_INSERTION_UNDER_ONE_IS_REFUSED_BY_NAME',
      held,
      probeDetail(
        held,
        probes,
        `a run over source vertices 0..${COVERED - 1}: remapped to offset ${remapped?.offset}, ${remapped?.vertices.length} number(s), the removed ${JSON.stringify(remapped?.droppedVertices)} dropped and reported, a surviving vertex that only moved index carried with it, the transform key listed as re-evaluated and the linked mesh listed; ` +
          `refused as REDUCE_DEFORM_INDEXED naming animation, slot, attachment and key: ${refused.join('; ')}`,
      ),
      'P18: a reduction never keeps an old index after a topology change — the canonical order reorders even on removal — and what cannot be carried honestly is refused by name rather than carried wrong',
    );
  }

  // --- MQ18: a weight-jump edge survives vertex removal and retriangulation --
  {
    const probes: string[] = [];
    const JUMP = 1;
    const split = weighted(lattice, ([x]) => (x <= C[0] - (X1 - X0) / 4 ? [{ bone: 'a', weight: 1 }] : [{ bone: 'b', weight: 1 }]));
    const l1 = (p: Array<{ bone: string; weight: number }>, q: Array<{ bone: string; weight: number }>): number => {
      let sum = 0;
      for (const bone of ['a', 'b']) sum += Math.abs((p.find((e) => e.bone === bone)?.weight ?? 0) - (q.find((e) => e.bone === bone)?.weight ?? 0));
      return sum;
    };
    const sourceEdges = new Set<string>();
    for (let i = 0; i < split.triangles.length; i += 3) for (let k = 0; k < 3; k++) {
      const [a, b] = [split.triangles[i + k], split.triangles[i + ((k + 1) % 3)]];
      sourceEdges.add(a < b ? `${a},${b}` : `${b},${a}`);
    }
    const jumps = [...sourceEdges].map((e) => e.split(',').map(Number) as [number, number]).filter(([a, b]) => l1(split.weights![a], split.weights![b]) > JUMP);
    /** Condition (a) and (b) read by the test off a result: protected source edges lost, and new edges over the jump. */
    const violations = (mesh: ReducedMesh): string[] => {
      const out: string[] = [];
      const back = new Map<number, number>();
      mesh.indexMap.forEach((r, s) => r !== null && back.set(r, s));
      const edges = new Set(mqEdgePairs(mesh).map(([a, b]) => (a < b ? `${a},${b}` : `${b},${a}`)));
      for (const [a, b] of jumps) {
        const [ra, rb] = [mesh.indexMap[a], mesh.indexMap[b]];
        if (ra === null || rb === null || !edges.has(ra < rb ? `${ra},${rb}` : `${rb},${ra}`)) out.push(`(a) source edge ${a}–${b} lost`);
      }
      for (const [ra, rb] of mqEdgePairs(mesh)) {
        const [a, b] = [back.get(ra), back.get(rb)];
        const isSource = a !== undefined && b !== undefined && sourceEdges.has(a < b ? `${a},${b}` : `${b},${a}`);
        if (!isSource && l1(mesh.weights![ra], mesh.weights![rb]) > JUMP) out.push(`(b) new edge ${ra}–${rb} jumps ${l1(mesh.weights![ra], mesh.weights![rb])}`);
      }
      return out;
    };
    const base = { influences: { maxInfluences: 2, minWeight: 0 }, boneOrder: ['a', 'b'] };
    const guarded = mqReduce('a weight seam, protected', mqReduceInput(split, { ...base, protect: { ...noProtection, weightJump: JUMP } }));
    const open = mqReduce('a weight seam, unprotected', mqReduceInput(split, base));
    if (jumps.length === 0) probes.push('the fixture has no edge over the jump, so nothing is protected');
    if (guarded.mesh === null || open.mesh === null) probes.push(`no mesh: ${mqSayEnd(guarded.report.termination)} / ${mqSayEnd(open.report.termination)}`);
    else {
      const kept = violations(guarded.mesh);
      if (kept.length > 0) probes.push(`weightJump ${JUMP}: ${kept.join(', ')}`);
      if (guarded.report.candidates[0]?.changes?.removedVertices === 0) probes.push('the protected run removed nothing, so retriangulation never ran beside the seam');
      const lost = violations(open.mesh);
      if (lost.length === 0) probes.push('with weightJump null the reduction kept the seam anyway, so the protection above is untested');
    }
    const held = probes.length === 0;
    say(
      'MQ18_A_WEIGHT_JUMP_EDGE_SURVIVES_VERTEX_REMOVAL_AND_RETRIANGULATION',
      held,
      probeDetail(
        held,
        probes,
        `${jumps.length} source edge(s) over a jump of ${JUMP}: with weightJump ${JUMP}, ${guarded.report.candidates[0]?.changes?.removedVertices} vertices removed and every one of them still an edge, no new edge over the jump; ` +
          `with weightJump null the same reduction breaks ${open.mesh === null ? '?' : violations(open.mesh).length} of the conditions — ${guarded.tried} and ${open.tried} candidate(s), ${guarded.ms.toFixed(1)} and ${open.ms.toFixed(1)} ms`,
      ),
      'correction 3: a Spine mesh has one UV per vertex, so the discontinuity that can exist is in weights; (a) every protected source edge stays an edge and (b) no new edge joins vertex weights further apart than weightJump',
    );
  }

  // --- MQ40: a candidate that passes at threshold nine and fails at one is not accepted --
  {
    const probes: string[] = [];
    const RING = 2;
    const FAINT = 5;
    const soft = mqMask(dir, 'soft-edge', W, H, (x, y) => (inRect(x, y) ? 1 : x >= X0 - RING && x < X1 + RING && y >= Y0 - RING && y < Y1 + RING ? FAINT / 255 : 0));
    const faint = soft.alpha.find((a) => a > 0 && a < 255) ?? 0;
    if (!(faint >= 1 && faint < 9)) probes.push(`the faint ring reads alpha ${faint} on disk, not one in 1..8`);
    const nine = mqReduce('at threshold nine', { ...mqReduceInput(lattice), art: { mask: soft, threshold: 9, frame } });
    const cand = nine.report.candidates[0];
    const rasterRows = mqRows(nine.report).filter((r) => r.art !== undefined);
    if (nine.mesh === null || cand?.accepted !== true) probes.push(`at 9: ${mqSayEnd(nine.report.termination)}, accepted ${cand?.accepted}`);
    if (rasterRows.length === 0 || rasterRows.some((r) => r.art?.threshold !== 9) || nine.report.effective.attachments[0]?.finalThreshold !== 9) probes.push(`at 9 the rows are keyed ${JSON.stringify(rasterRows.map((r) => r.art?.threshold))}, finalThreshold ${nine.report.effective.attachments[0]?.finalThreshold}`);
    let atOne: MeasureRow | undefined;
    if (nine.mesh !== null) {
      const one = measureMeshQuality({ ...mqInput(soft, frame, nine.mesh, { artFit: strict, maxBoundaryDeviation: null, regions: [] }), art: { mask: soft, threshold: 1, frame } });
      atOne = mqRow(one, 'MQ_COVERAGE');
      if (one.candidates[0]?.accepted !== false || atOne?.state !== 'fail') probes.push(`the result measured at 1: ${mqSay(atOne)}, accepted ${one.candidates[0]?.accepted}`);
    }
    const refusedAtOne = mqReduce('the same at threshold one', { ...mqReduceInput(lattice), art: { mask: soft, threshold: 1, frame } });
    const rt = refusedAtOne.report.termination;
    if (rt?.reason !== 'invalid-input' || rt.code !== 'REDUCE_SOURCE_FAILS_ITS_ART_BOUNDS') probes.push(`the source at 1: ${mqSayEnd(rt)}`);
    const held = probes.length === 0;
    say(
      'MQ40_A_CANDIDATE_THAT_PASSES_AT_THRESHOLD_NINE_AND_FAILS_AT_ONE_IS_NOT_ACCEPTED',
      held,
      probeDetail(held, probes, `a ${RING} px ring at alpha ${faint}: the reduction at 9 accepted with every raster row keyed 9 and finalThreshold 9; the same result at 1: ${mqSay(atOne)}, not accepted; the source asked at 1: ${rt && 'code' in rt ? rt.code : ''}`),
      'P4: evidence is never exchanged between thresholds — a pass at >= 9 is not a pass at >= 1, so the report keys every raster row by the threshold it was taken at and claims nothing at another',
    );
  }

  // --- rig-parts#126 (issue #1229): which edges a region holds — one predicate, read by both operations --
  // The exact fan's top edge [0, 1] runs along y = Y0; every region below sits under its middle, inside
  // triangle 0–1–centre and clear of the two spokes, so the top edge is the only edge any band can reach.
  const topA = hull[0];
  const topB = hull[1];
  const topLength = Math.hypot(topB[0] - topA[0], topB[1] - topA[1]);
  /** A diamond under the top edge's midpoint, its top vertex `gap` px below the edge, half-diagonal `half`, listed from its left vertex. */
  const diamond = (gap: number, half: number): MqPt[] => [
    [C[0] - half, Y0 + gap + half],
    [C[0], Y0 + gap],
    [C[0] + half, Y0 + gap + half],
    [C[0], Y0 + gap + 2 * half],
  ];
  /** A bar under the top edge's midpoint, its top side `gap` px below the edge, `halfWidth` either side, `height` tall. */
  const bar = (gap: number, halfWidth: number, height: number): MqPt[] => [
    [C[0] - halfWidth, Y0 + gap],
    [C[0] + halfWidth, Y0 + gap],
    [C[0] + halfWidth, Y0 + gap + height],
    [C[0] - halfWidth, Y0 + gap + height],
  ];
  /** Distance from a point to a polygon's boundary, the test's own. */
  const pointToPolygon = (p: MqPt, poly: readonly MqPt[]): number => Math.min(...poly.map((c, i) => mqPointSegment(p, c, poly[(i + 1) % poly.length])));
  const measureOver = (regions: RefinementRegion[]): MeshQualityReport => measureMeshQuality(mqInput(rectMask, frame, exact, { artFit: null, maxBoundaryDeviation: null, regions }));
  const topNamed = (row: MeasureRow | undefined): boolean => JSON.stringify(row?.worst?.at.edge) === JSON.stringify([0, 1]);
  /** Does a reduced mesh still carry the source edge s–t, unsplit? */
  const keepsEdge = (mesh: ReducedMesh, s: number, t: number): boolean => {
    const [p, q] = [mesh.indexMap[s], mesh.indexMap[t]];
    return p !== null && q !== null && mqEdgePairs(mesh).some(([a, b]) => (a === p && b === q) || (a === q && b === p));
  };
  const BAND = 2;
  // The coarse quad of the B2 record: one cell over the art, a region at its centre, L0 6 px, band 4 px, grade 0.5.
  const quad = mqGrid(X0, Y0, X1, Y1, 1, 1, W, H);
  const coarse: RefinementRegion = { name: 'coarse', polygon: mqSquare(C[0], C[1], 3), maxEdgeLength: 6, transition: 4, grade: 0.5, approximation: null };
  /** The 2.19.0 reading, by the test's own distance: every edge within the band held, no exemption — the edges it would call over. */
  const overWithoutExemption = (mesh: ReducedMesh, region: RefinementRegion): string[] =>
    mqEdgePairs(mesh).flatMap(([a, b]) => {
      const [p, q] = [mesh.points[a], mesh.points[b]];
      const d = mqSegmentMeetsRect(p, q, region.polygon) ? 0 : mqSegmentRect(p, q, region.polygon);
      const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d > region.transition) return [];
      return length > region.maxEdgeLength + region.grade * d + 1e-6 ? [`${a}–${b}`] : [];
    });

  // --- MQ48: the coarse quad that 2.19.0 stopped on converges and is accepted --
  let quadInserted = -1;
  {
    const probes: string[] = [];
    const run = mqReduce('the coarse quad, band 4', mqReduceInput(quad, regionTargets(coarse)));
    const alone = mqReduce('the coarse quad, refinement alone', mqReduceInput(quad, { ...regionTargets(coarse), protect: everySource(quad) }));
    const freed: string[] = [];
    for (const [label, out] of [['composed', run], ['refinement alone', alone]] as const) {
      const { mesh, report } = out;
      const t = report.termination;
      if (mesh === null || report.candidates[0]?.accepted !== true) {
        probes.push(`${label}: ${mqSayEnd(t)}, accepted ${report.candidates[0]?.accepted}`);
        continue;
      }
      if (t?.reason !== 'no-further-valid-reduction' || t.blockingConstraint.includes('beyond region')) probes.push(`${label}: ${mqSayEnd(t)}`);
      const outside = mesh.inserted.filter((r) => !mqInRegionOrBand(mesh.points[r], coarse));
      if (outside.length > 0) probes.push(`${label}: inserted outside the region and its band: ${outside.map((r) => `(${mesh.points[r].join(', ')})`).join(', ')}`);
      const over = mqOverBound(mesh, coarse);
      if (over.length > 0) probes.push(`${label}: L(R) read by the test: ${over.join(', ')}`);
      for (const code of ['MQ_MAX_EDGE', 'MQ_TRANSITION']) if (mqRow(report, code, 'coarse')?.state !== 'pass') probes.push(`${label}: ${mqSay(mqRow(report, code, 'coarse'))}`);
      if (label === 'refinement alone') {
        quadInserted = mesh.inserted.length;
        freed.push(...overWithoutExemption(mesh, coarse));
      }
    }
    // What made it converge: edges the result keeps that only touch the band from outside, which 2.19.0 held.
    if (freed.length === 0) probes.push('no edge of the refined quad is over a bound the 2.19.0 reading would hold it to, so the exemption did not decide this fixture');
    const held = probes.length === 0;
    say(
      'MQ48_THE_COARSE_QUAD_THAT_2_19_0_STOPPED_ON_CONVERGES_AND_IS_ACCEPTED',
      held,
      probeDetail(
        held,
        probes,
        `one quad cell, region L0 ${coarse.maxEdgeLength} px, band ${coarse.transition} px, grade ${coarse.grade}: refinement alone ${alone.mesh?.inserted.length} inserted in ${alone.tried} candidate(s), ${alone.ms.toFixed(1)} ms, accepted; ` +
          `composed ${run.mesh?.inserted.length} inserted, ${run.tried} candidate(s), ${run.ms.toFixed(1)} ms, accepted (${mqSayEnd(run.report.termination)}); every insertion inside the region or its band and no edge over by the test's own reading; ` +
          `${freed.length} kept edge(s) touch the band only from outside and are over the bound the 2.19.0 reading held them to (${freed.join(', ')})`,
      ),
      'rig-parts#126 (6045645512, option 1): an edge whose intersection with a region\'s domain is one point on the band\'s outer boundary is exempt, so splitting where an edge leaves the band frees the piece beyond — the B2 record\'s stop on this quad came from holding that piece',
    );
  }

  // --- MQ49: an edge touching the band's outer boundary at one point from outside is exempt in the measurement and left alone by the refinement --
  {
    const probes: string[] = [];
    // A diamond over the spoke from corner 0 to the centre, its top vertex BAND px under the top edge: the
    // spoke meets it, the top edge touches its band at one point, and the left hull edge lies inside the band
    // (so the region's transition row has an edge to measure). L0 is the left edge's length, so every edge
    // the region holds is within its bound and the region asks the refinement for nothing.
    const spoke = exact.points.length - 1;
    const along = 1 / 4;
    const at: MqPt = [hull[0][0] + (C[0] - hull[0][0]) * along, hull[0][1] + (C[1] - hull[0][1]) * along];
    const HALF = BAND * 1.25;
    const poly: MqPt[] = [
      [at[0] - HALF, Y0 + BAND + HALF],
      [at[0], Y0 + BAND],
      [at[0] + HALF, Y0 + BAND + HALF],
      [at[0], Y0 + BAND + 2 * HALF],
    ];
    const leftLength = Y1 - Y0;
    const touch: RefinementRegion = { name: 'touch', polygon: poly, maxEdgeLength: leftLength, transition: BAND, grade: 1, approximation: null };
    const dLeft = mqSegmentRect(hull[0], hull[3], poly);
    if (!(dLeft > 0 && dLeft < BAND)) probes.push(`the fixture: the left hull edge is ${dLeft} px from the diamond, not inside its ${BAND} px band`);
    const graded = r6(touch.maxEdgeLength + touch.grade * BAND);
    const d = mqSegmentRect(topA, topB, poly);
    if (d !== BAND || mqSegmentMeetsRect(topA, topB, poly)) probes.push(`the fixture's top edge is ${d} px from the diamond, not ${BAND} at its top vertex`);
    if (!mqSegmentMeetsRect(hull[0], C, poly)) probes.push('the fixture: the spoke from corner 0 does not meet the diamond');
    if (!(topLength > graded)) probes.push(`the fixture: the top edge (${topLength} px) is not over the ${graded} px bound holding it would set, so its exemption would not show`);
    if (edgeIsHeldByRegion(topA, topB, touch)) probes.push('edgeIsHeldByRegion holds the top edge');
    if (mqHeldByRect(topA, topB, touch)) probes.push('the test\'s own reading holds the top edge');
    const rep = measureOver([touch]);
    const row = mqRow(rep, 'MQ_TRANSITION', 'touch');
    const maxRow = mqRow(rep, 'MQ_MAX_EDGE', 'touch');
    const leftIndex = 3;
    if (row?.state !== 'pass' || JSON.stringify(row.worst?.at.edge) !== JSON.stringify([0, leftIndex]) || row.bound?.value !== r6(touch.maxEdgeLength + touch.grade * dLeft)) probes.push(`the band: ${mqSay(row)}, not the left edge [0, ${leftIndex}] within L0 + grade × ${dLeft}`);
    if (maxRow?.state !== 'pass' || JSON.stringify(maxRow.worst?.at.edge) !== JSON.stringify([0, spoke])) probes.push(`the spoke: ${mqSay(maxRow)}, not edge [0, ${spoke}] within ${touch.maxEdgeLength}`);
    // The positive half: widen the band and the same edge is in it, held to L0 + grade·d at its nearest point.
    const wider = { ...touch, transition: BAND * 1.5 };
    const widerRow = mqRow(measureOver([wider]), 'MQ_TRANSITION', 'touch');
    if (widerRow?.state !== 'fail' || !topNamed(widerRow) || widerRow.bound?.value !== graded) probes.push(`a band of ${wider.transition}: ${mqSay(widerRow)}, not edge [0, 1] held to ${graded}`);
    // The refinement reads the same predicate: with a second region driving insertions elsewhere, the
    // touching region asks for nothing and the top edge — over the bound 2.19.0 held it to — stays whole.
    const push: RefinementRegion = { name: 'push', polygon: mqSquare(C[0], Y1 - 4, 1), maxEdgeLength: 4, transition: BAND, grade: 1, approximation: null };
    const both = [touch, push];
    const refined = mqReduce('a band touching the top edge', mqReduceInput(exact, { targets: { artFit: strict, maxBoundaryDeviation: 0, regions: both }, regionArtSamples: both.map((r) => ({ region: r.name, minArtSamples: 1 })), protect: everySource(exact) }));
    const m = refined.mesh;
    let oldOver: string[] = [];
    if (m === null || refined.report.candidates[0]?.accepted !== true) probes.push(`refined: ${mqSayEnd(refined.report.termination)}, accepted ${refined.report.candidates[0]?.accepted}`);
    else {
      if (m.inserted.length === 0) probes.push('refined: nothing inserted, so the refinement did not run');
      if (!keepsEdge(m, 0, 1)) probes.push('refined: the top edge was split');
      const onTop = m.inserted.filter((r) => mqPointSegment(m.points[r], topA, topB) <= MQ_CONTACT);
      if (onTop.length > 0) probes.push(`refined: inserted on the top edge: ${onTop.join(', ')}`);
      for (const region of both) {
        const over = mqOverBound(m, region);
        if (over.length > 0) probes.push(`refined: L(R) of "${region.name}" read by the test: ${over.join(', ')}`);
      }
      oldOver = overWithoutExemption(m, touch);
      const [p0, p1] = [m.indexMap[0]!, m.indexMap[1]!];
      if (!oldOver.includes(`${Math.min(p0, p1)}–${Math.max(p0, p1)}`)) probes.push(`refined: the 2.19.0 reading does not hold the top edge over its bound (${oldOver.join(', ')}), so the control does not tell the two apart`);
    }
    const held = probes.length === 0;
    say(
      'MQ49_AN_EDGE_TOUCHING_THE_BAND_OUTER_BOUNDARY_AT_ONE_POINT_FROM_OUTSIDE_IS_EXEMPT_IN_THE_MEASUREMENT_AND_LEFT_ALONE_BY_THE_REFINEMENT',
      held,
      probeDetail(
        held,
        probes,
        `a diamond over the spoke, its ${BAND} px band touching the top edge at one point and holding the left edge: edgeIsHeldByRegion false on the top edge, ${mqSay(row)}, ${mqSay(maxRow)}; a band of ${wider.transition}: ${mqSay(widerRow)}; ` +
          `refined beside a second region, every source vertex protected: ${m?.inserted.length} inserted in ${refined.tried} candidate(s), the top edge kept whole though the 2.19.0 reading holds it over ${graded}, accepted`,
      ),
      'rig-parts#126 (6045645512): exempt only when the intersection with the region\'s domain is a single point on the band\'s outer boundary and the rest of the edge is outside — and measurement and reduction use the same boundary semantics',
    );
  }

  // --- MQ50: an edge lying along the band's outer boundary is held; widening the exemption to any boundary contact is caught --
  {
    const probes: string[] = [];
    const HALF_WIDTH = 4;
    const along: RefinementRegion = { name: 'along', polygon: bar(BAND, HALF_WIDTH, BAND), maxEdgeLength: 1, transition: BAND, grade: 1, approximation: null };
    const run = Math.min(topB[0], C[0] + HALF_WIDTH) - Math.max(topA[0], C[0] - HALF_WIDTH);
    /** The control's own check, applied to whichever predicate it is handed. */
    const alignedProbes = (held: (a: MqPt, b: MqPt, region: RefinementRegion) => boolean): string[] =>
      held(topA, topB, along) ? [] : [`edge [0, 1] runs ${run} px along region "along"'s ${BAND} px band's outer boundary and is not held`];
    probes.push(...alignedProbes(edgeIsHeldByRegion));
    if (!mqHeldByRect(topA, topB, along)) probes.push('the test\'s own reading does not hold the top edge');
    const row = mqRow(measureOver([along]), 'MQ_TRANSITION', 'along');
    const graded = r6(along.maxEdgeLength + along.grade * BAND);
    if (row?.state !== 'fail' || !topNamed(row) || row.bound?.value !== graded || row.value !== r6(topLength)) probes.push(`${mqSay(row)}, not edge [0, 1] at ${topLength} against ${graded}`);
    // The plant: the exemption widened to any contact with the outer boundary, by a forged predicate.
    const widened = (a: MqPt, b: MqPt, region: RefinementRegion): boolean => {
      if (mqSegmentMeetsRect(a, b, region.polygon)) return true;
      if (region.transition > 0 && Math.abs(mqSegmentRect(a, b, region.polygon) - region.transition) <= MQ_CONTACT) return false;
      return edgeIsHeldByRegion(a, b, region);
    };
    const planted = alignedProbes(widened);
    if (planted.length === 0 || !planted[0].includes('edge [0, 1]')) probes.push('the exemption widened to any boundary contact still holds the top edge, so this control cannot see the widening');
    const held = probes.length === 0;
    say(
      'MQ50_AN_EDGE_ALONG_THE_BAND_OUTER_BOUNDARY_IS_HELD_AND_AN_EXEMPTION_WIDENED_TO_ANY_BOUNDARY_CONTACT_IS_CAUGHT',
      held,
      probeDetail(
        held,
        probes,
        `the top edge runs ${run} px along the outer boundary of a bar's ${BAND} px band: edgeIsHeldByRegion true, ${mqSay(row)}; ` +
          `planted, the exemption widened to any contact with the outer boundary: ${planted.join('; ')}`,
      ),
      'rig-parts#126 (6045645512): positive-length intersections, including boundary-aligned segments, remain constrained — a contact is exempt only when it is one point',
    );
  }

  // --- MQ51: an edge crossing a band or a region with both endpoints outside is held, and an endpoint on the outer boundary does not exempt a crossing --
  {
    const probes: string[] = [];
    const HALF_WIDTH = 4;
    const through: RefinementRegion = { name: 'through', polygon: bar(BAND / 2, HALF_WIDTH, BAND), maxEdgeLength: 1, transition: BAND, grade: 1, approximation: null };
    const astride: RefinementRegion = { name: 'astride', polygon: bar(-BAND / 2, HALF_WIDTH, BAND), maxEdgeLength: 1, transition: BAND, grade: 1, approximation: null };
    for (const region of [through, astride]) {
      if (mqInRegionOrBand(topA, region) || mqInRegionOrBand(topB, region)) probes.push(`region "${region.name}": an end of the top edge is inside the region or its band`);
      if (!edgeIsHeldByRegion(topA, topB, region)) probes.push(`region "${region.name}": edgeIsHeldByRegion does not hold the top edge`);
    }
    const dThrough = mqSegmentRect(topA, topB, through.polygon);
    const throughRow = mqRow(measureOver([through]), 'MQ_TRANSITION', 'through');
    const graded = r6(through.maxEdgeLength + through.grade * dThrough);
    if (throughRow?.state !== 'fail' || !topNamed(throughRow) || throughRow.bound?.value !== graded) probes.push(`through the band: ${mqSay(throughRow)}, not edge [0, 1] against ${graded}`);
    const astrideRow = mqRow(measureOver([astride]), 'MQ_MAX_EDGE', 'astride');
    if (astrideRow?.state !== 'fail' || !topNamed(astrideRow) || astrideRow.bound?.value !== astride.maxEdgeLength) probes.push(`through the polygon: ${mqSay(astrideRow)}, not edge [0, 1] against ${astride.maxEdgeLength}`);
    // One end on the band's outer boundary, level with the bar's top-left corner, the other beyond it on the right: the edge passes over the bar inside the band.
    const [left, top] = through.polygon[0];
    const right = through.polygon[1][0];
    const onBoundary: MqPt = [left - BAND, top];
    const beyond: MqPt = [right + 2 * BAND, top - BAND / 2];
    const dEnd = pointToPolygon(onBoundary, through.polygon);
    if (dEnd !== BAND || mqInRegionOrBand(beyond, through)) probes.push(`the fixture: one end ${dEnd} px from the bar, the other ${mqInRegionOrBand(beyond, through) ? 'inside' : 'outside'} the band`);
    if (!edgeIsHeldByRegion(onBoundary, beyond, through)) probes.push('an edge from a point on the outer boundary across the band is exempt');
    if (!mqHeldByRect(onBoundary, beyond, through)) probes.push('the test\'s own reading does not hold the edge from the outer boundary across the band');
    const held = probes.length === 0;
    say(
      'MQ51_AN_EDGE_CROSSING_A_BAND_OR_A_REGION_WITH_BOTH_ENDPOINTS_OUTSIDE_IS_HELD_AND_AN_END_ON_THE_OUTER_BOUNDARY_EXEMPTS_NO_CROSSING',
      held,
      probeDetail(
        held,
        probes,
        `the top edge through a ${BAND} px band, ${dThrough} px from the bar: ${mqSay(throughRow)}; through the polygon: ${mqSay(astrideRow)}; ` +
          `an edge from (${onBoundary.join(', ')}) on the outer boundary to (${beyond.join(', ')}) over the bar: held`,
      ),
      'rig-parts#126 (6045645512) and P15: a crossing is a positive-length intersection, measured whole, and a shared endpoint does not make a crossing edge exempt',
    );
  }

  // --- MQ52: overlapping bands are read independently — exempt from one region, the edge is still held by the other --
  {
    const probes: string[] = [];
    const touch: RefinementRegion = { name: 'a-touch', polygon: diamond(BAND, 1), maxEdgeLength: 1, transition: BAND, grade: 1, approximation: null };
    const GAP = BAND / 2;
    const near: RefinementRegion = { name: 'b-near', polygon: bar(GAP, BAND, BAND), maxEdgeLength: 4, transition: BAND, grade: 1, approximation: null };
    const touchBound = r6(touch.maxEdgeLength + touch.grade * BAND);
    const nearBound = r6(near.maxEdgeLength + near.grade * mqSegmentRect(topA, topB, near.polygon));
    if (!(touchBound < nearBound)) probes.push(`the fixture: the exempt region's bound ${touchBound} is not the smaller, so taking it would not show`);
    if (edgeIsHeldByRegion(topA, topB, touch) || !edgeIsHeldByRegion(topA, topB, near)) probes.push(`edgeIsHeldByRegion: "a-touch" ${edgeIsHeldByRegion(topA, topB, touch)}, "b-near" ${edgeIsHeldByRegion(topA, topB, near)}`);
    const rep = measureOver([touch, near]);
    const nearRow = mqRow(rep, 'MQ_TRANSITION', 'b-near');
    const touchRow = mqRow(rep, 'MQ_TRANSITION', 'a-touch');
    if (nearRow?.state !== 'fail' || !topNamed(nearRow) || nearRow.bound?.value !== nearBound) probes.push(`"b-near": ${mqSay(nearRow)}, not edge [0, 1] against ${nearBound}`);
    if (topNamed(touchRow) || touchRow?.state === 'fail') probes.push(`"a-touch": ${mqSay(touchRow)}, holding the edge it is exempt from`);
    const held = probes.length === 0;
    say(
      'MQ52_OVERLAPPING_BANDS_ARE_READ_INDEPENDENTLY_AN_EDGE_EXEMPT_FROM_ONE_REGION_IS_STILL_HELD_BY_THE_OTHER',
      held,
      probeDetail(
        held,
        probes,
        `the top edge touches "a-touch"'s band at one point and lies ${mqSegmentRect(topA, topB, near.polygon)} px inside "b-near"'s: ${mqSay(nearRow)} — "b-near"'s bound, not "a-touch"'s ${touchBound}; ${mqSay(touchRow)}`,
      ),
      'rig-parts#126 (6045645512): overlapping regions are evaluated independently — an exemption for one region cannot erase another region\'s constraint, and the minimum applies only over the regions that hold the edge',
    );
  }

  // --- MQ53: with transition 0 a boundary contact is held, and a refinement it makes infeasible is named, not looped --
  {
    const probes: string[] = [];
    const point: RefinementRegion = { name: 'zero', polygon: diamond(0, 1), maxEdgeLength: 1, transition: 0, grade: 1, approximation: null };
    if (!edgeIsHeldByRegion(topA, topB, point)) probes.push('a diamond whose top vertex is on the top edge, transition 0: edgeIsHeldByRegion does not hold the edge');
    const pointRow = mqRow(measureOver([point]), 'MQ_MAX_EDGE', 'zero');
    if (pointRow?.state !== 'fail' || !topNamed(pointRow) || pointRow.bound?.value !== point.maxEdgeLength) probes.push(`${mqSay(pointRow)}, not edge [0, 1] against ${point.maxEdgeLength}`);
    if (mqRow(measureOver([point]), 'MQ_TRANSITION', 'zero') !== undefined) probes.push('a region with transition 0 has a transition row');
    // The coarse quad with no band: a piece from the region's boundary to a far corner stays held.
    const hard = { ...coarse, name: 'hard', transition: 0 };
    const budget = 1000;
    const out = mqReduce('the coarse quad, transition 0', mqReduceInput(quad, { ...regionTargets(hard), budget: { maxCandidates: budget } }));
    const t = out.report.termination;
    const farthest = Math.max(...quad.points.map((p) => pointToPolygon(p, hard.polygon)));
    if (t?.reason !== 'no-further-valid-reduction' || !t.blockingConstraint.includes(`region "hard"'s 0 px band`) || !(t.candidatesTried < budget)) probes.push(`no band: ${mqSayEnd(t)}`);
    if (out.report.candidates[0]?.accepted !== false) probes.push(`no band: accepted ${out.report.candidates[0]?.accepted}`);
    if (!(farthest > hard.maxEdgeLength)) probes.push(`the fixture: no corner lies further than ${hard.maxEdgeLength} px from the region, so nothing is infeasible`);
    const held = probes.length === 0;
    say(
      'MQ53_WITH_TRANSITION_ZERO_A_BOUNDARY_CONTACT_IS_HELD_AND_AN_INFEASIBLE_REFINEMENT_IS_NAMED_NOT_LOOPED',
      held,
      probeDetail(
        held,
        probes,
        `a diamond touching the top edge at one point, transition 0: ${mqSay(pointRow)}; the coarse quad with transition 0 (corners up to ${farthest.toFixed(3)} px from the region): ${mqSayEnd(t)}, accepted false`,
      ),
      'rig-parts#126 (6045645512): with transition 0 the authored boundary stays constrained under the closed-region rule, and a case that leaves infeasible reports the named limitation',
    );
  }

  // --- MQ54: a refinement limited by its budget or by a minimum angle is not accepted, and says which --
  {
    const probes: string[] = [];
    const budget = quadInserted - 1;
    const short = mqReduce('the coarse quad, one step short', mqReduceInput(quad, { ...regionTargets(coarse), protect: everySource(quad), budget: { maxCandidates: budget } }));
    const st = short.report.termination;
    if (!(quadInserted > 1)) probes.push(`MQ48 measured ${quadInserted} insertion(s), so there is no budget one short of it`);
    if (st?.reason !== 'budget-exhausted' || st.result !== 'none-met-the-targets' || st.budget !== budget || short.mesh !== null || short.report.candidates[0]?.accepted !== false) probes.push(`a budget of ${budget}: ${mqSayEnd(st)}, mesh ${short.mesh === null ? 'null' : 'returned'}, accepted ${short.report.candidates[0]?.accepted}`);
    // An equilateral triangle's smallest angle is the largest any triangle's can be, so a bound above it is unmeetable.
    const sharp = mqReduce('the coarse quad, an unmeetable minimum angle', mqReduceInput(quad, { ...regionTargets(coarse), targets: { artFit: strict, maxBoundaryDeviation: 0, minAngle: 61, regions: [coarse] } }));
    const at = sharp.report.termination;
    if (at?.reason !== 'no-further-valid-reduction' || !at.blockingConstraint.startsWith('MQ_MIN_ANGLE:') || sharp.report.candidates[0]?.accepted !== false) probes.push(`a minimum angle of 61°: ${mqSayEnd(at)}, accepted ${sharp.report.candidates[0]?.accepted}`);
    const held = probes.length === 0;
    say(
      'MQ54_A_REFINEMENT_LIMITED_BY_ITS_BUDGET_OR_A_MINIMUM_ANGLE_IS_NOT_ACCEPTED_AND_NAMES_WHICH',
      held,
      probeDetail(held, probes, `the coarse quad with a budget one under the ${quadInserted} insertions it needs: ${mqSayEnd(st)}, no mesh; with a 61° minimum angle: ${mqSayEnd(at)}, not accepted`),
      'rig-parts#126 (6045645512): no convergence is promised under arbitrary protection, minimum-angle or art bounds, coordinate precision or budget — a target left unmet is accepted false with a concrete blocking constraint or a budget termination',
    );
  }

  // --- MQ156–MQ158 (#1311): the refinement writes no triangle MQ_DEGENERATE refuses ---------------------------------
  //
  // The class, built small: an 8 × 8 lattice of 8 px cells, and a square region whose band's outer boundary passes a
  // fraction of a pixel beyond a lattice row. Each of that row's vertices is then just inside the band with two edges
  // leaving it, and the split where each edge leaves the band lands that fraction from the vertex — two such splits and
  // the vertex make a triangle of half its square, under the area band the row reads. The second fixture is the coarse
  // 12 px lattice under a 4 px square (rig-parts's synthetic "tiny region, coarse source", rebuilt here), where the
  // point of an edge nearest its midpoint inside the region lands on the line of an existing edge.
  {
    const L8W = 72;
    const L8 = mqGrid(4, 4, 68, 68, 8, 8, L8W, L8W);
    const l8Mask = mqMask(dir, 'lattice8', L8W, L8W, (x, y) => (x >= 4 && x < 68 && y >= 4 && y < 68 ? 1 : 0));
    const l8Frame = mqFrame(L8W, L8W);
    const l8Input = (region: RefinementRegion): MeshReductionInput =>
      mqReduceInput(L8, { art: { mask: l8Mask, threshold: 1, frame: l8Frame }, ...regionTargets(region), budget: { maxCandidates: 4000 } });
    /** The square of half side 8 whose top side lies 6 − `inside` px below the lattice row y = 20, turned `deg`° about its centre: that row lies `inside` px within its 6 px band. */
    const nearRow = (name: string, inside: number, deg: number): RefinementRegion => {
      const [cx, cy, a] = [36, 20 + 6 - inside + 8, (deg * Math.PI) / 180];
      const polygon = ([[-8, -8], [8, -8], [8, 8], [-8, 8]] as MqPt[]).map(([x, y]): [number, number] => [r6(cx + x * Math.cos(a) - y * Math.sin(a)), r6(cy + x * Math.sin(a) + y * Math.cos(a))]);
      return { name, polygon, maxEdgeLength: 2, transition: 6, grade: 0.5, approximation: null };
    };
    /** A regular 16-gon about the same centre, circumscribed about radius 8 — a circle as a consumer hands one (P17). */
    const sixteen: RefinementRegion = {
      name: 'circle',
      polygon: [...Array(16).keys()].map((k): [number, number] => [r6(36 + (8 / Math.cos(Math.PI / 16)) * Math.cos((2 * Math.PI * k) / 16)), r6(42 + (8 / Math.cos(Math.PI / 16)) * Math.sin((2 * Math.PI * k) / 16))]),
      maxEdgeLength: 2,
      transition: 6,
      grade: 0.5,
      approximation: { from: 'circle (36, 42) r 8', policy: 'regular 16-gon circumscribed about radius r, first vertex at +x', maxError: r6(8 / Math.cos(Math.PI / 16) - 8) },
    };
    const tinyW = 64;
    const tinyH = 48;
    const tinyMask = mqMask(dir, 'tiny-coarse', tinyW, tinyH, (x, y) => (x >= 4 && x < 60 && y >= 4 && y < 44 ? 1 : 0));
    const tinyPoints: MqPt[] = [[4, 3], [60, 3], [60, 4], [61, 4], [61, 44], [60, 44], [60, 45], [4, 45], [4, 44], [3, 44], [3, 4], [4, 4]];
    for (const y of [12, 24, 36]) for (const x of [12, 24, 36, 48]) tinyPoints.push([x, y]);
    const tinySource: SourceMesh = {
      points: tinyPoints,
      uvs: tinyPoints.flatMap(([x, y]) => [x / tinyW, y / tinyH]),
      triangles: [0, 14, 1, 0, 11, 12, 0, 12, 13, 0, 13, 14, 1, 15, 2, 1, 14, 15, 2, 15, 3, 3, 19, 4, 3, 15, 19, 4, 23, 5, 4, 19, 23, 5, 23, 6, 6, 22, 7, 6, 23, 22, 7, 20, 8, 7, 21, 20, 7, 22, 21, 8, 20, 9, 9, 16, 10, 9, 20, 16, 10, 12, 11, 10, 16, 12, 12, 16, 13, 13, 17, 14, 13, 16, 17, 14, 18, 15, 14, 17, 18, 15, 18, 19, 16, 20, 17, 17, 21, 18, 17, 20, 21, 18, 22, 19, 18, 21, 22, 19, 22, 23],
      hull: 12,
      weights: null,
    };
    const tinyRegion: RefinementRegion = { name: 'soft', polygon: [[30, 22], [34, 22], [34, 26], [30, 26]], maxEdgeLength: 2, transition: 2, grade: 1, approximation: null };
    const tinyBounds: ArtFitBounds = { minCoverage: 1, maxOvershoot: 2, maxUndercut: 0 };
    const tinyInput: MeshReductionInput = mqReduceInput(tinySource, {
      art: { mask: tinyMask, threshold: 1, frame: mqFrame(tinyW, tinyH) },
      sourceBounds: tinyBounds,
      targets: { artFit: tinyBounds, maxBoundaryDeviation: 1, regions: [tinyRegion] },
      regionArtSamples: [{ region: 'soft', minArtSamples: 1 }],
      budget: { maxCandidates: 2000 },
    });
    const run1311 = (input: MeshReductionInput, plant: ReductionPlant | null): MeshReductionResult => {
      const rasters = artRastersOf(input.art);
      return reduceMeshWith(input, rasters, stepRastersOf(rasters), plant);
    };
    const bytes1311 = (out: MeshReductionResult): string => writeMeshQualityReport(out.report) + '\n' + JSON.stringify(out.mesh);
    /** Half the cross product of two corners about a third, drawing pixels — the test's own area, not the module's. */
    const ownArea = (a: MqPt, b: MqPt, c: MqPt): number => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
    /** What a stop says, read back out of its own words: the insertion, the triangle's three corners, its area and the band. */
    const stopOf = (t: Termination | null): { at: MqPt; corners: MqPt[]; area: number; band: number; region: string } | null => {
      if (t === null || t.reason !== 'no-further-valid-reduction') return null;
      const m = /region "([^"]+)"[^(]* at \((-?[\d.]+), (-?[\d.]+)\) would write the triangle of (.+?) — area ([\d.e-]+) px², which MQ_DEGENERATE reads as degenerate: required an area above the row's band ([\d.e-]+) px²/.exec(t.blockingConstraint);
      if (m === null) return null;
      const corners = [...m[4].matchAll(/\((-?[\d.]+), (-?[\d.]+)\)/g)].map((c): MqPt => [Number(c[1]), Number(c[2])]);
      return { region: m[1], at: [Number(m[2]), Number(m[3])], corners, area: Number(m[5]), band: Number(m[6]) };
    };
    const classCases: Array<{ label: string; input: MeshReductionInput }> = [
      { label: 'the square, its band 1/64 px beyond the row', input: l8Input(nearRow('square', 1 / 64, 0)) },
      { label: 'the same square shifted 1/256 px', input: l8Input(nearRow('square', 1 / 64 + 1 / 256, 0)) },
      { label: 'the same square turned 2°', input: l8Input(nearRow('square', 1 / 64, 2)) },
      { label: 'the coarse 12 px lattice under a 4 px square', input: tinyInput },
    ];
    const planted = classCases.map((c) => ({ ...c, out: run1311(c.input, 'refinement-writes-degenerate') }));
    const fixed = classCases.map((c) => ({ ...c, out: run1311(c.input, null) }));

    // --- MQ156: the plant — the refinement as it was writes the degenerate triangles the row then refuses ---
    {
      const probes: string[] = [];
      const readings: string[] = [];
      for (const { label, out } of planted) {
        const row = mqRow(out.report, 'MQ_DEGENERATE');
        const t = out.report.termination;
        if (row?.state !== 'fail' || !(Number(row.value) > 0)) probes.push(`${label}: ${mqSay(row)} — the fixture does not reproduce the class`);
        if (out.report.candidates[0]?.accepted !== false) probes.push(`${label}: accepted ${out.report.candidates[0]?.accepted}`);
        if (t?.reason !== 'no-further-valid-reduction' || !t.blockingConstraint.includes('before any removal')) probes.push(`${label}: ${mqSayEnd(t)}`);
        readings.push(`${label}: ${row?.value} degenerate, ${t?.reason === 'no-further-valid-reduction' ? t.blockingConstraint.slice(0, t.blockingConstraint.indexOf(' — before') > 0 ? t.blockingConstraint.indexOf(' — before') : 40) : t?.reason}`);
      }
      const held = probes.length === 0;
      say(
        'MQ156_CONTROL_THE_REFINEMENT_AS_IT_WAS_WRITES_DEGENERATE_TRIANGLES_ON_A_SQUARE_WHOSE_BAND_PASSES_A_HAIR_BEYOND_A_LATTICE_ROW_SHIFTED_OR_TURNED',
        held,
        probeDetail(held, probes, `planted 'refinement-writes-degenerate' (the refinement before #1311): ${readings.join('; ')}`),
        'issue #1311: on the public demo/bottomwear an axis-aligned square region ended MQ_DEGENERATE 3 before any removal; the cause measured there is a source vertex 0.46 px inside the band\'s outer boundary with two edges leaving it, not the region\'s side on the lattice — so the fixture reproduces that, and its shifted and turned copies, rather than the instance',
      );
    }

    // --- MQ157: the fix — no degenerate triangle written, and the stop names the insertion, the triangle and the band ---
    {
      const probes: string[] = [];
      const readings: string[] = [];
      const check = (label: string, out: MeshReductionResult, plantedOut: MeshReductionResult): string[] => {
        const found: string[] = [];
        const row = mqRow(out.report, 'MQ_DEGENERATE');
        if (row?.state !== 'pass') found.push(`${label}: ${mqSay(row)}`);
        const stop = stopOf(out.report.termination);
        if (stop === null) {
          found.push(`${label}: the stop does not name an insertion refused for a degenerate triangle: ${mqSayEnd(out.report.termination)}`);
          return found;
        }
        if (stop.corners.length !== 3) found.push(`${label}: the stop names ${stop.corners.length} corner(s)`);
        else {
          const own = ownArea(stop.corners[0], stop.corners[1], stop.corners[2]);
          if (!(own <= stop.band) || Math.abs(own - stop.area) > 1e-6) found.push(`${label}: the named corners read ${own} px² by the test's own area against the named ${stop.area} and band ${stop.band}`);
          if (!stop.corners.some((c) => c[0] === stop.at[0] && c[1] === stop.at[1])) found.push(`${label}: the named triangle does not have the named insertion (${stop.at.join(', ')}) as a corner`);
        }
        // The insertion refused is one the plant made, into a triangle the test reads under the same band.
        const pm = plantedOut.mesh;
        const hit = pm === null ? -1 : pm.points.findIndex((p) => p[0] === stop.at[0] && p[1] === stop.at[1]);
        let thin = false;
        if (pm !== null && hit !== -1) {
          for (let t = 0; t < pm.triangles.length && !thin; t += 3) {
            const tri = [pm.triangles[t], pm.triangles[t + 1], pm.triangles[t + 2]];
            if (tri.includes(hit) && ownArea(pm.points[tri[0]], pm.points[tri[1]], pm.points[tri[2]]) <= stop.band) thin = true;
          }
        }
        if (!thin) found.push(`${label}: the plant's mesh has no triangle at the refused insertion (${stop.at.join(', ')}) within the band ${stop.band} px²`);
        if (out.report.candidates[0]?.accepted !== false) found.push(`${label}: accepted ${out.report.candidates[0]?.accepted}`);
        return found;
      };
      fixed.forEach(({ label, out }, k) => {
        probes.push(...check(label, out, planted[k].out));
        const stop = stopOf(out.report.termination);
        readings.push(`${label}: ${mqSay(mqRow(out.report, 'MQ_DEGENERATE'))}, stopped at (${stop?.at.join(', ')}) — area ${stop?.area} under band ${stop?.band}, region "${stop?.region}"`);
      });
      // The mutant: the same reading over the plant's result has to fail on every case.
      const missed = planted.filter(({ label, out }, k) => check(label, out, planted[k].out).length === 0).map((c) => c.label);
      if (missed.length > 0) probes.push(`the plant passes this control on: ${missed.join('; ')}`);
      const held = probes.length === 0;
      say(
        'MQ157_THE_REFINEMENT_WRITES_NO_TRIANGLE_MQ_DEGENERATE_REFUSES_AND_ITS_STOP_NAMES_THE_INSERTION_THE_TRIANGLE_AND_THE_BAND',
        held,
        probeDetail(held, probes, `${readings.join('; ')}; the plant fails this reading on all ${planted.length}`),
        'issue #1311, the consumer\'s ask: the refinement never writes a degenerate triangle, or the refusal names which triangle and why. Refused rather than placed elsewhere because on the measured instance there is nowhere else: the vertex lies 0.460932 px inside the band, every point of its two edges that P16 allows lies within that depth of it, so no choice of the two splits gives the triangle more than 0.5 × 0.460932² = 0.106 px² against a band of 0.1135 — the corners and their distances from the polygon say which vertex the region has to clear',
      );
    }

    // --- MQ158: where no insertion writes one, the call is the refinement as it was, byte for byte ---
    {
      const probes: string[] = [];
      const readings: string[] = [];
      const clear: Array<{ label: string; input: MeshReductionInput }> = [
        { label: 'the square, its band 1/16 px beyond the row', input: l8Input(nearRow('square', 1 / 16, 0)) },
        { label: 'the square turned 5°', input: l8Input(nearRow('square', 1 / 64, 5)) },
        { label: 'a regular 16-gon', input: l8Input(sixteen) },
      ];
      let widenedCaught = 0;
      for (const { label, input } of clear) {
        const out = run1311(input, null);
        const before = run1311(input, 'refinement-writes-degenerate');
        const cand = out.report.candidates[0];
        if (bytes1311(out) !== bytes1311(before)) probes.push(`${label}: the report or mesh differs from the refinement without the check`);
        if (cand?.accepted !== true || !(cand.changes !== undefined && cand.changes.insertedVertices > 0 && cand.changes.removedVertices > 0)) probes.push(`${label}: accepted ${cand?.accepted}, changes ${JSON.stringify(cand?.changes === undefined ? null : { inserted: cand.changes.insertedVertices, removed: cand.changes.removedVertices })}`);
        if (mqRow(out.report, 'MQ_DEGENERATE')?.state !== 'pass') probes.push(`${label}: ${mqSay(mqRow(out.report, 'MQ_DEGENERATE'))}`);
        // The mutant: the check reading the band a thousand times as wide refuses insertions the row passes.
        const widened = run1311(input, 'degenerate-band-widened');
        if (bytes1311(widened) !== bytes1311(out)) widenedCaught++;
        readings.push(`${label}: ${cand?.changes?.insertedVertices} inserted, ${cand?.changes?.removedVertices} removed, accepted, identical to the plant`);
      }
      if (widenedCaught !== clear.length) probes.push(`the band read a thousand times as wide changed ${widenedCaught} of ${clear.length} call(s), not all`);
      const held = probes.length === 0;
      say(
        'MQ158_WHERE_NO_INSERTION_WRITES_A_DEGENERATE_TRIANGLE_THE_REFINEMENT_IS_THE_ONE_BEFORE_THE_CHECK_BYTE_FOR_BYTE',
        held,
        probeDetail(held, probes, `${readings.join('; ')}; the band read a thousand times as wide changes ${widenedCaught} of ${clear.length}`),
        'issue #1311: the check refuses only what the row would refuse — a rule that fired on a correct insertion would move a region that refines and reduces today, which is what the circle on demo/bottomwear does (283 + 301, reduced)',
      );
    }
  }

  // --- MQ43: minWeight 0 keeps every positive share on the grid, and protected influences over the cap are refused --
  {
    const probes: string[] = [];
    const limits = { maxInfluences: 3, minWeight: 0 };
    const run = mqReduce('a share one grid step wide', mqReduceInput(tinyShare, weightedOver(tinyShare, limits, [])));
    const { mesh, report } = run;
    let clearZero = 0;
    let borderline = 0;
    if (mesh === null) probes.push(`no mesh: ${mqSayEnd(report.termination)}`);
    else {
      for (const r of mesh.inserted) {
        // The test's own interpolation: the first source triangle holding the vertex, barycentric.
        const p = mesh.points[r];
        let shares: Map<string, number> | null = null;
        for (let t = 0; t < tinyShare.triangles.length && shares === null; t += 3) {
          const [a, b, c] = [tinyShare.triangles[t], tinyShare.triangles[t + 1], tinyShare.triangles[t + 2]].map((i) => tinyShare.points[i]);
          const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
          const l0 = ((b[1] - c[1]) * (p[0] - c[0]) + (c[0] - b[0]) * (p[1] - c[1])) / det;
          const l1 = ((c[1] - a[1]) * (p[0] - c[0]) + (a[0] - c[0]) * (p[1] - c[1])) / det;
          const lam = [l0, l1, 1 - l0 - l1];
          if (Math.min(...lam) < -1e-6) continue;
          shares = new Map();
          [tinyShare.triangles[t], tinyShare.triangles[t + 1], tinyShare.triangles[t + 2]].forEach((v, k) => {
            for (const e of tinyShare.weights![v]) shares!.set(e.bone, (shares!.get(e.bone) ?? 0) + Math.max(0, lam[k]) * e.weight);
          });
        }
        if (shares === null) {
          probes.push(`inserted vertex ${r} lies in no source triangle`);
          continue;
        }
        const kept = new Map(mesh.weights![r].map((e) => [e.bone, e.weight]));
        for (const [bone, share] of shares) {
          if (share <= 0) continue;
          const steps = share / 1e-6;
          if (steps < 0.49) {
            clearZero++;
            if (kept.has(bone)) probes.push(`vertex ${r} keeps "${bone}" at ${kept.get(bone)} for a share of ${share}, which is 0 on the grid`);
          } else if (steps > 0.51) {
            if (!(kept.get(bone)! > 0)) probes.push(`vertex ${r} lost "${bone}", a positive share of ${share} on the grid`);
          } else borderline++;
        }
        if (mesh.weights![r].some((e) => !(e.weight > 0))) probes.push(`vertex ${r} carries a binding that is not positive: ${JSON.stringify(mesh.weights![r])}`);
        if (Math.abs(mesh.weights![r].reduce((s, e) => s + e.weight, 0) - 1) > 1e-9) probes.push(`vertex ${r}'s weights sum to ${mesh.weights![r].reduce((s, e) => s + e.weight, 0)}`);
      }
      const dropped = report.candidates[0]?.changes?.sharesDroppedOnGrid ?? -1;
      if (clearZero === 0) probes.push('no inserted vertex interpolated a share under the grid, so the drop was not exercised');
      if (dropped < clearZero || dropped > clearZero + borderline) probes.push(`the report counts ${dropped} share(s) dropped on the grid; the test reads ${clearZero} clearly under it and ${borderline} within a hair of half a step`);
      if (report.candidates[0]?.changes?.sharesPruned !== 0) probes.push(`${report.candidates[0]?.changes?.sharesPruned} share(s) pruned under minWeight 0 and a cap of ${limits.maxInfluences}`);
    }
    const overCap = reduceMesh(mqReduceInput(twoBone, weightedOver(twoBone, { maxInfluences: 1, minWeight: 0 }, ['a', 'b'])));
    const ot = overCap.report.termination;
    if (ot?.reason !== 'invalid-input' || ot.code !== 'REDUCE_PROTECTED_INFLUENCES_OVER_CAP' || !ot.detail.includes('(a, b)') || !ot.detail.includes('maxInfluences = 1') || overCap.mesh !== null) probes.push(`over the cap: ${mqSayEnd(ot)}`);
    const held = probes.length === 0;
    say(
      'MQ43_MIN_WEIGHT_ZERO_KEEPS_EVERY_POSITIVE_SHARE_ON_THE_GRID_AND_PROTECTED_INFLUENCES_OVER_THE_CAP_ARE_REFUSED',
      held,
      probeDetail(
        held,
        probes,
        `${mesh?.inserted.length} vertices inserted beside a ${TINY} share: ${clearZero} interpolated share(s) under half a grid step by the test's own interpolation and ${borderline} within a hair of it, ${report.candidates[0]?.changes?.sharesDroppedOnGrid} dropped and counted in the report, every share over half a step kept, none pruned; ` +
          `two protected influences under a cap of 1: ${ot && 'code' in ot ? ot.code : ''}. The boundary is the 6-decimal grid's — representation, not motion quality. ` +
          `reduceMesh's cost on this suite's public fixtures, wall time outside the report: ${cpu.join('; ')}`,
      ),
      'P19 and rig-parts#126 (6042150608) item 1: with minWeight 0 a positive share that the grid cannot hold is dropped and counted rather than written as 0, no other floor applies, and a protected influence that cannot be kept is a named refusal',
    );
  }

  // --- MQ65 (#1240): the cached and the uncached path agree on every row, and a reduction over the cache is reduceMesh's --
  // One rasters object per art, shared across every measurement of that art (the reduction's shape), against a fresh
  // measureMeshQuality per input. The fixtures between them read every art-only quantity: the rectangle (fills agree),
  // the pinch (fills differ, so the 4-connected distance is read, and the tracer refuses), a region (the art bits the
  // fill distance walks) and art under its sample floor (no silhouette read at all).
  {
    const probes: string[] = [];
    const rectRasters = artRastersOf({ mask: rectMask, threshold: 1, frame });
    const pinchRasters = artRastersOf({ mask: pinchMask, threshold: 1, frame: pinchFrame });
    const cases: Array<[string, MeshMeasureInput, ArtRasters]> = [
      ['exact against its own hull', mqInput(rectMask, frame, exact, { artFit: strict, maxBoundaryDeviation: 0, regions: [] }, { referenceHull: hull }), rectRasters],
      ['moved inward', mqInput(rectMask, frame, inward, { artFit: strict, maxBoundaryDeviation: null, regions: [] }), rectRasters],
      ['pushed out', mqInput(rectMask, frame, pushed, { artFit: strict, maxBoundaryDeviation: null, regions: [] }), rectRasters],
      ['the lattice with a region', mqInput(rectMask, frame, lattice, { artFit: strict, maxBoundaryDeviation: null, regions: [dense] }), rectRasters],
      ['under its sample floor', mqInput(rectMask, frame, exact, noTargets, { minArtSamples: artCount(rectMask, 1) + 1 }), rectRasters],
      ['the pinch, no targets', mqInput(pinchMask, pinchFrame, hexMesh, noTargets), pinchRasters],
      ['the pinch, strict', mqInput(pinchMask, pinchFrame, hexMesh, { artFit: strict, maxBoundaryDeviation: null, regions: [] }), pinchRasters],
    ];
    let rows = 0;
    for (const [label, input, rasters] of cases) {
      const freshReport = measureMeshQuality(input);
      const fresh = writeMeshQualityReport(freshReport);
      const cached = writeMeshQualityReport(measureMeshQualityWith(input, rasters));
      rows += mqRows(freshReport).length;
      if (cached !== fresh) {
        let at = 0;
        while (at < fresh.length && fresh[at] === cached[at]) at++;
        probes.push(`${label}: the cached report differs from the uncached one at byte ${at} (${JSON.stringify(fresh.slice(at, at + 40))} against ${JSON.stringify(cached.slice(at, at + 40))})`);
      }
    }
    const pinchRead = measureMeshQuality(cases[5][1]);
    if (mqRows(pinchRead).filter((r) => r.code === 'MQ_OVERSHOOT').length !== 2) probes.push('the pinch reads one overshoot row, so the 4-connected silhouette was not read and agreement on it compared nothing');
    if (mqRow(pinchRead, 'MQ_TRACE_DEVIATION')?.state !== 'not-measurable') probes.push("the pinch's trace row is measured, so the tracer's refusal was not carried through the cache");
    const tallies = [rectRasters.tally, pinchRasters.tally];
    for (const field of ['artBits', 'fills', 'toFilled8', 'toFilled4', 'islands', 'traced'] as const) {
      if (tallies.every((t) => t[field] === 0)) probes.push(`no fixture read ${field}, so its agreement is vacuous`);
      for (const t of tallies) if (t[field] > 1) probes.push(`${field} was computed ${t[field]} times on one rasters object`);
    }
    // The reduction: reduceMesh (rasters made inside) and reduceMeshWith over rasters made here, report and mesh bytes.
    const input = mqReduceInput(lattice, regionTargets(dense));
    const plain = reduceMesh(input);
    const over = reduceMeshWith(input, artRastersOf(input.art));
    const plainText = writeMeshQualityReport(plain.report) + JSON.stringify(plain.mesh);
    const overText = writeMeshQualityReport(over.report) + JSON.stringify(over.mesh);
    if (plainText !== overText) probes.push(`reduceMeshWith's report and mesh (${overText.length} bytes) are not reduceMesh's (${plainText.length})`);
    if (plain.mesh === null) probes.push(`the reduction returned no mesh (${mqSayEnd(plain.report.termination)}), so its bytes compared the empty case only`);
    const held = probes.length === 0;
    say(
      'MQ65_CONTROL_THE_CACHED_AND_UNCACHED_PATHS_AGREE_ON_EVERY_ROW_AND_A_REDUCTION_OVER_THE_CACHE_IS_REDUCE_MESH',
      held,
      probeDetail(
        held,
        probes,
        `${cases.length} measurements over two shared rasters objects, ${rows} rows, byte-identical to a fresh measureMeshQuality each (rectangle tally ${JSON.stringify(rectRasters.tally)}; pinch ${JSON.stringify(pinchRasters.tally)}); ` +
          `the lattice with a region reduced both ways: ${plainText.length} bytes of report and mesh, identical`,
      ),
      'issue #1240: the art-derived rasters are taken once per reduceMesh call and handed to every step; that is only a cost change if no row reads differently through them',
    );
  }

  // --- MQ66 (#1240): rasters taken at another threshold, mask size or mask are refused by name, never read --
  {
    const probes: string[] = [];
    const base = mqInput(rectMask, frame, exact, { artFit: strict, maxBoundaryDeviation: null, regions: [] });
    const refusedWith = (rasters: ArtRasters): { code: string; message: string } | null => {
      try {
        measureMeshQualityWith(base, rasters);
        return null;
      } catch (err) {
        if (err instanceof MeshReductionError) return { code: err.code, message: err.message };
        return { code: '(not a MeshReductionError)', message: (err as Error).message };
      }
    };
    const plants: Array<[string, ArtRasters, string[]]> = [
      ['another threshold', artRastersOf({ mask: rectMask, threshold: 2, frame }), ['art.threshold 2', 'required art.threshold 1']],
      ['another mask size', artRastersOf({ mask: pinchMask, threshold: 1, frame: pinchFrame }), [`art.mask size ${pinchMask.width}x${pinchMask.height}`, `required art.mask size ${W}x${H}`]],
      ['another mask of the same size', artRastersOf({ mask: { ...rectMask, alpha: rectMask.alpha.slice() }, threshold: 1, frame }), ['art.mask.alpha another array']],
    ];
    const said: string[] = [];
    for (const [label, rasters, needles] of plants) {
      const r = refusedWith(rasters);
      if (r === null) probes.push(`${label}: accepted`);
      else if (r.code !== 'REDUCE_ART_RASTERS_MISMATCH' || !r.message.includes('probe-slot/probe') || needles.some((n) => !r.message.includes(n))) probes.push(`${label}: ${r.code}: ${r.message}`);
      else said.push(`${label}: ${r.code}`);
      if (Object.values(rasters.tally).some((n) => n !== 0)) probes.push(`${label}: the refused rasters were read (${JSON.stringify(rasters.tally)})`);
    }
    // The reduction refuses the same plant at admission, before any step.
    const stale = artRastersOf({ mask: rectMask, threshold: 2, frame });
    let reduceSaid = '';
    try {
      reduceMeshWith(mqReduceInput(lattice), stale);
      probes.push('reduceMeshWith accepted rasters taken at threshold 2 for an input at 1');
    } catch (err) {
      reduceSaid = err instanceof MeshReductionError ? err.code : `(not a MeshReductionError) ${(err as Error).message}`;
      if (reduceSaid !== 'REDUCE_ART_RASTERS_MISMATCH') probes.push(`reduceMeshWith over stale rasters: ${reduceSaid}`);
    }
    // The unplanted control: rasters from an equal art object holding the same mask are accepted.
    const same = refusedWith(artRastersOf({ mask: rectMask, threshold: 1, frame: { ...frame } }));
    if (same !== null) probes.push(`rasters from an equal art over the same mask were refused: ${same.code}: ${same.message}`);
    const held = probes.length === 0;
    say(
      'MQ66_RASTERS_TAKEN_AT_ANOTHER_THRESHOLD_MASK_SIZE_OR_MASK_ARE_REFUSED_BY_NAME_AND_NEVER_READ',
      held,
      probeDetail(held, probes, `${said.join('; ')}; reduceMeshWith over the threshold plant: ${reduceSaid} at admission; rasters from an equal art over the same mask accepted`),
      'issue #1240: rasters handed across measurements are one stale read away from a wrong report, so they name the art they were taken at and a measurement of any other art refuses them — the field, the value found and the value required',
    );
  }

  // --- MQ67 (#1240): one reduceMesh call computes each art-only quantity once, however many steps it measures --
  {
    const probes: string[] = [];
    const input = mqReduceInput(lattice, regionTargets(dense));
    const rasters = artRastersOf(input.art);
    // Issue #1279: a removal the deviation floor refuses is decided without a measurement, so it is counted beside them.
    let floored = 0;
    const out = reduceMeshWith(input, rasters, stepRastersOf(rasters), null, (a) => {
      if (a.decidedByFloor) floored++;
    });
    const t = out.report.termination;
    const tried = t !== null && 'candidatesTried' in t ? t.candidatesTried : 0;
    const { uses, ...computed } = rasters.tally;
    if (!(tried >= 2)) probes.push(`the fixture tried ${tried} candidate(s), so "once across the steps" is not exercised`);
    if (!(uses + floored >= tried)) probes.push(`${uses} measurement(s) read the rasters and the deviation floor decided ${floored} over ${tried} candidate(s) tried — a step measured without them`);
    for (const [field, n] of Object.entries(computed)) if (n > 1) probes.push(`${field} was computed ${n} times in one call`);
    for (const field of ['artBits', 'fills', 'toFilled8', 'islands', 'traced'] as const) if (computed[field] !== 1) probes.push(`${field} was computed ${computed[field]} time(s); the rows read it, so once was required`);
    // The source half: the module never measures through the public, uncached measurement, and makes rasters in one place.
    const reduceCode = codeOnly(readFileSync(join(ROOT, 'src', 'meshreduce.ts'), 'utf8'));
    const publicCalls = (reduceCode.match(/\bmeasureMeshQuality\s*\(/g) ?? []).length;
    const made = (reduceCode.match(/\bartRastersOf\s*\(/g) ?? []).length;
    if (publicCalls !== 0) probes.push(`src/meshreduce.ts calls measureMeshQuality ${publicCalls} time(s), each of which takes the art's rasters afresh`);
    if (made !== 1) probes.push(`src/meshreduce.ts calls artRastersOf ${made} time(s); required once, in reduceMesh`);
    // The plant: the same number of measurements, each over fresh rasters — the per-step behaviour this replaced — reads as a fault.
    let perStep = 0;
    for (let i = 0; i < uses; i++) {
      const r = artRastersOf(input.art);
      measureMeshQualityWith(mqInput(rectMask, frame, lattice, { artFit: strict, maxBoundaryDeviation: null, regions: [dense] }), r);
      perStep += r.tally.artBits;
    }
    if (!(perStep > 1)) probes.push(`the per-step plant computed the art bits ${perStep} time(s) over ${uses} measurement(s), so the count cannot tell the two apart`);
    const held = probes.length === 0;
    say(
      'MQ67_ONE_REDUCE_MESH_CALL_COMPUTES_EACH_ART_ONLY_QUANTITY_ONCE_ACROSS_ITS_STEPS',
      held,
      probeDetail(
        held,
        probes,
        `the lattice with a region: ${tried} candidate(s) tried, ${uses} measurement(s) read one rasters object and the deviation floor decided ${floored} without one, computed ${JSON.stringify(computed)}; src/meshreduce.ts calls measureMeshQuality ${publicCalls} times and artRastersOf ${made}; the per-step plant computed the art bits ${perStep} times over ${uses} measurements`,
      ),
      'issue #1240: 98.98 % of a 1101-step reduction was the per-step measurement and at least 40 % of it functions of the art alone, recomputed every step; the count is what says they now are not',
    );
  }

  // --- MQ68 / MQ69 (#1246): a reduction step is measured carried from the last one, and reads what the full one reads --
  // A sequence of meshes measured in order through one StepRasters, each against a fresh measureMeshQuality: the
  // lattice, then one vertex moved at a time — an interior vertex (no centre flips, the outline unchanged), a hull
  // vertex out and in (centres flip, the outline moves), a corner cut (the outline's distances to the reference
  // carried edge by edge), a fold (centres covered twice), then a fan of another topology (built from nothing) and
  // back. The pinch carries the 4-connected silhouette and the tracer's refusal. Beside each report, the step's
  // coverage and distance transform are held to rasteriseTriangles and squaredDistanceToSet pixel by pixel, so a
  // fault the rows happen not to show is still named by its pixel.
  type CarriedStep = { label: string; input: MeshMeasureInput };
  /** The mesh with vertex `v` moved, its triangles as they were (a move past a neighbour folds rather than being re-turned). */
  const movedVertex = (mesh: SourceMesh, v: number, dx: number, dy: number, width: number, height: number): SourceMesh => {
    const points = mesh.points.map((p, i): MqPt => (i === v ? [p[0] + dx, p[1] + dy] : [p[0], p[1]]));
    return { ...mesh, points, uvs: points.flatMap(([x, y]) => [x / width, y / height]) };
  };
  const rectTargets: MeasureTargets = { artFit: strict, maxBoundaryDeviation: 0, regions: [] };
  const rectSteps: CarriedStep[] = (
    [
      ['the lattice', lattice],
      ['an interior vertex moved', movedVertex(lattice, 15, 1.5, 1.25, W, H)],
      ['a hull vertex pushed out', movedVertex(lattice, 1, 0, -3, W, H)],
      ['the same vertex pulled in', movedVertex(lattice, 1, 0.5, 2.5, W, H)],
      ['a corner pulled in', movedVertex(lattice, 7, -2.5, -1.5, W, H)],
      ['the lattice again', lattice],
      ['a corner cut', movedVertex(lattice, 0, 6, 6, W, H)],
      ['a fold', movedVertex(lattice, 15, 9, 0, W, H)],
      ['a fan', exact],
      ['the lattice once more', lattice],
      ['a side vertex pushed out', movedVertex(lattice, 5, 4, 0.5, W, H)],
    ] as Array<[string, SourceMesh]>
  ).map(([label, mesh]) => ({ label, input: mqInput(rectMask, frame, mesh, rectTargets, { referenceHull: hull }) }));
  const pinchTargets: MeasureTargets = { artFit: strict, maxBoundaryDeviation: null, regions: [] };
  const pinchSteps: CarriedStep[] = (
    [
      ['the pinch', hexMesh],
      ['the pinch again', hexMesh],
      ['the pinch, one vertex moved', movedVertex(hexMesh, 0, 1.5, 1, pinchFrame.width, pinchFrame.height)],
    ] as Array<[string, SourceMesh]>
  ).map(([label, mesh]) => ({ label, input: mqInput(pinchMask, pinchFrame, mesh, pinchTargets) }));
  /** The sequence through one StepRasters (planted or not) against the full measurement: every difference, named. */
  const runCarried = (steps: CarriedStep[], plant: StepRasterPlant | null): { found: string[]; tally: StepRasterTally; rows: number } => {
    const stepRasters = stepRastersOf(artRastersOf(steps[0].input.art), plant);
    const found: string[] = [];
    let rows = 0;
    steps.forEach(({ label, input }, k) => {
      const freshReport = measureMeshQuality(input);
      const carriedReport = measureMeshQualityStep(input, stepRasters);
      rows += mqRows(freshReport).length;
      if (writeMeshQualityReport(freshReport) !== writeMeshQualityReport(carriedReport)) {
        const fresh = mqRows(freshReport);
        const carried = mqRows(carriedReport);
        const at = fresh.findIndex((r, i) => JSON.stringify(r) !== JSON.stringify(carried[i]));
        found.push(at === -1 ? `step ${k} (${label}): the reports differ outside the rows` : `step ${k} (${label}): row ${mqSay(carried[at])} carried; required ${mqSay(fresh[at])}`);
      }
      // The coverage under the rows, pixel by pixel — read again with the same triangles, which draws nothing.
      const { width: w, height: h } = input.art.mask;
      const scale = input.art.frame.pageScale;
      const onGrid = input.source.points.map(([x, y]): [number, number] => [x * scale, y * scale]);
      const reading = stepRasters.coverage(onGrid, input.source.triangles);
      const covered = rasteriseTriangles(onGrid, input.source.triangles, w, h);
      const dist = squaredDistanceToSet(covered, w, h);
      for (let i = 0; i < covered.length; i++) {
        if (reading.covered[i] !== covered[i] || !Object.is(reading.toCovered[i], dist[i])) {
          found.push(
            `step ${k} (${label}): pixel (${i % w}, ${Math.floor(i / w)}) carried as covered ${reading.covered[i]} at squared distance ${reading.toCovered[i]}; required covered ${covered[i]} at ${dist[i]}`,
          );
          break;
        }
      }
    });
    return { found, tally: stepRasters.tally, rows };
  };
  {
    const probes: string[] = [];
    const rect = runCarried(rectSteps, null);
    const pinch = runCarried(pinchSteps, null);
    probes.push(...rect.found, ...pinch.found);
    // Not vacuous: each carried rule ran on something.
    const t = rect.tally;
    const exercised: Array<[string, number]> = [
      ['readings built from nothing', t.rebuilt],
      ['triangles drawn by carried readings', t.trianglesDrawn],
      ['centres flipped', t.pixelsFlipped],
      ['distance-transform columns redone', t.columnsRedone],
      ['distance-transform rows redone', t.rowsRedone],
      ['outline readings handed back whole', t.outlinesReused],
      ['distance lists handed back whole', t.distanceListsReused],
      ['distance lists carried edge by edge', t.distanceListsCarried],
      ['edge distances carried', t.edgesCarried],
    ];
    for (const [what, n] of exercised) if (!(n > 0)) probes.push(`the rectangle's sequence exercised no ${what} (${n})`);
    if (!(t.rebuilt >= 2)) probes.push(`the sequence built ${t.rebuilt} reading(s) from nothing; the fan and the lattice after it were meant to make two`);
    if (!(t.trianglesKept > t.trianglesDrawn)) probes.push(`carried readings kept ${t.trianglesKept} triangle(s) and drew ${t.trianglesDrawn}, so nothing was carried`);
    const pinchRead = measureMeshQuality(pinchSteps[0].input);
    if (mqRows(pinchRead).filter((r) => r.code === 'MQ_OVERSHOOT').length !== 2) probes.push('the pinch reads one overshoot row, so the carried 4-connected silhouette compared nothing');
    if (mqRow(pinchRead, 'MQ_TRACE_DEVIATION')?.state !== 'not-measurable') probes.push("the pinch's trace row is measured, so the tracer's refusal was not carried");
    // The reduction: reduceMesh (carried), reduceMeshWith over step rasters made here, and reduceMeshWith with none (every step full).
    const reductions: string[] = [];
    for (const [label, input] of [
      ['the lattice', mqReduceInput(lattice)],
      ['the lattice with a region', mqReduceInput(lattice, regionTargets(dense))],
    ] as Array<[string, MeshReductionInput]>) {
      const bytes = (r: { report: MeshQualityReport; mesh: ReducedMesh | null }): string => writeMeshQualityReport(r.report) + JSON.stringify(r.mesh);
      const plain = bytes(reduceMesh(input));
      const rasters = artRastersOf(input.art);
      const stepRasters = stepRastersOf(rasters);
      const carriedRun = reduceMeshWith(input, rasters, stepRasters);
      const carried = bytes(carriedRun);
      const full = bytes(reduceMeshWith(input, artRastersOf(input.art), null));
      if (carried !== full || plain !== full) {
        let at = 0;
        const other = carried !== full ? carried : plain;
        while (at < full.length && full[at] === other[at]) at++;
        probes.push(`${label}: the carried reduction differs from the full one at byte ${at} (${JSON.stringify(other.slice(at, at + 40))} against ${JSON.stringify(full.slice(at, at + 40))})`);
      }
      if (carriedRun.mesh === null) probes.push(`${label}: the reduction returned no mesh (${mqSayEnd(carriedRun.report.termination)}), so its bytes compared the empty case only`);
      const st = stepRasters.tally;
      if (!(st.carried > 0 && st.trianglesKept > st.trianglesDrawn)) probes.push(`${label}: the reduction carried ${st.carried} reading(s), keeping ${st.trianglesKept} triangle(s) against ${st.trianglesDrawn} drawn — its steps were not carried`);
      reductions.push(`${label}: ${full.length} bytes identical three ways, ${st.readings} readings (${st.rebuilt} from nothing, ${st.carried} carried: ${st.trianglesDrawn} triangles drawn, ${st.trianglesKept} kept), outlines ${st.outlinesMeasured} measured and ${st.outlinesReused} handed back`);
    }
    const held = probes.length === 0;
    say(
      'MQ68_CONTROL_A_STEP_MEASURED_CARRIED_FROM_THE_LAST_READS_EVERY_ROW_AND_PIXEL_THE_FULL_MEASUREMENT_READS',
      held,
      probeDetail(
        held,
        probes,
        `${rectSteps.length + pinchSteps.length} measurements in order through two step-rasters objects, ${rect.rows + pinch.rows} rows byte-identical to a fresh measureMeshQuality each, and every pixel's coverage and squared distance identical to rasteriseTriangles and squaredDistanceToSet (rectangle tally ${JSON.stringify(t)}); ` +
          reductions.join('; '),
      ),
      'issue #1246: a reduction step redraws only the triangles its removal changed, redoes the distance transform only where coverage flipped, and reads an outline again only where it moved; that is a cost change only if no row and no pixel reads differently',
    );
  }
  {
    const probes: string[] = [];
    const caught: string[] = [];
    const plants: Array<[StepRasterPlant, string]> = [
      ['skip-a-triangle', 'pixel ('],
      ['skip-a-column', 'pixel ('],
      ['skip-a-row', 'pixel ('],
      ['stale-outline', 'row MQ_BOUNDARY_DEVIATION'],
      ['skip-an-edge', 'row MQ_BOUNDARY_DEVIATION'],
    ];
    for (const [plant, names] of plants) {
      const { found } = runCarried(rectSteps, plant);
      const named = found.find((f) => f.includes(names));
      if (found.length === 0) probes.push(`${plant}: no step read differently`);
      else if (named === undefined) probes.push(`${plant}: caught, but nothing named ${names.trim()}: ${found[0]}`);
      else caught.push(`${plant}: ${named}`);
    }
    const held = probes.length === 0;
    say(
      'MQ69_A_CARRIED_STEP_THAT_SKIPS_A_TOUCHED_TRIANGLE_COLUMN_ROW_OUTLINE_OR_EDGE_IS_CAUGHT_NAMING_IT',
      held,
      probeDetail(held, probes, caught.join('; ')),
      'issue #1246: the carried path is one skipped update away from a stale reading, so each thing it carries — a triangle drawn, a column or row of the distance transform redone, an outline reading, an edge distance — is planted skipped once and must surface as the pixel or the row it changed',
    );
  }

  // --- MQ70 / MQ71 (#1253): a region's rows carried from the last step read what the full measurement reads ----
  // A region over most of the art, so its fill row reads pixels near every vertex and the hull, and its band holds
  // the lattice's edges. Measured in order through one StepRasters, each against a fresh measureMeshQuality: the
  // lattice, an interior vertex moved (edges change, the vertex nearest some pixels goes), the lattice again, a fold
  // (that vertex nine pixels away), the lattice, a corner cut (the hull moves inward across region pixels with its
  // vertex count unchanged), the lattice, then the same lattice under the region moved five pixels (an equal vertex
  // count, another polygon), an interior vertex moved under it, and the region with two corners swapped (refused).
  const wide: RefinementRegion = { name: 'wide', polygon: mqSquare(C[0], C[1], 15), maxEdgeLength: 4, transition: 8, grade: 1, approximation: null };
  const wideMoved: RefinementRegion = { ...wide, polygon: mqSquare(C[0] + 5, C[1], 15) };
  const [q0, q1, q2, q3] = wideMoved.polygon;
  /** The moved square with two corners swapped: as many vertices, and its sides cross — refused. */
  const wideCrossed: RefinementRegion = { ...wide, polygon: [q0, q2, q1, q3] };
  const regionSteps: CarriedStep[] = (
    [
      ['the lattice', lattice, wide],
      ['an interior vertex moved', movedVertex(lattice, 15, 1.5, 1.25, W, H), wide],
      ['the lattice again', lattice, wide],
      ['a fold', movedVertex(lattice, 15, 9, 0, W, H), wide],
      ['the lattice once more', lattice, wide],
      ['a corner cut', movedVertex(lattice, 0, 6, 6, W, H), wide],
      ['the lattice before the region moves', lattice, wide],
      ['the lattice, the region moved', lattice, wideMoved],
      ['an interior vertex moved, the region moved', movedVertex(lattice, 15, 1.5, 1.25, W, H), wideMoved],
      ['the lattice, the region crossed', lattice, wideCrossed],
    ] as Array<[string, SourceMesh, RefinementRegion]>
  ).map(([label, mesh, region]) => ({ label, input: mqInput(rectMask, frame, mesh, { artFit: strict, maxBoundaryDeviation: 0, regions: [region] }, { referenceHull: hull }) }));
  {
    const probes: string[] = [];
    const carried = runCarried(regionSteps, null);
    probes.push(...carried.found);
    const t = carried.tally;
    const exercised: Array<[string, number]> = [
      ['region pixel sets handed back', t.regionSetsReused],
      ['region polygon checks handed back', t.polygonChecksReused],
      ['region edge answers carried', t.regionEdgesCarried],
      ['region edge answers computed', t.regionEdgesComputed],
      ['fill hulls handed back', t.fillHullsReused],
      ['fill hulls carried by the edges that changed', t.fillHullsCarried],
      ["pixels measured again in a changed hull's box", t.fillHullPixelsMeasured],
      ['nearest distances carried', t.fillNearestCarried],
      ['nearest distances measured again for a vertex gone', t.fillNearestMeasured],
    ];
    for (const [what, n] of exercised) if (!(n > 0)) probes.push(`the region sequence exercised no ${what} (${n})`);
    if (t.regionSetsComputed !== 2) probes.push(`the sequence computed ${t.regionSetsComputed} region pixel set(s); two polygons were measured, so two were required`);
    if (t.polygonChecksComputed !== 3) probes.push(`the sequence checked ${t.polygonChecksComputed} region polygon(s) for a crossing; three were read, so three were required`);
    const fills = regionSteps.slice(0, -1).map(({ input }) => mqRow(measureMeshQuality(input), 'MQ_FILL_DISTANCE', input.targets.regions[0].name));
    if (fills.some((r) => typeof r?.value !== 'number')) probes.push(`a fill row has no value: ${fills.map(mqSay).join(' | ')}`);
    if (new Set(fills.map((r) => `${r?.value}/${r?.art?.samples}`)).size < 3) probes.push(`the fill rows read ${[...new Set(fills.map((r) => `${r?.value}/${r?.art?.samples}`))].join(', ')} over the sequence, so the steps did not move what they carry`);
    // A reduction under a region small enough to leave removals to take: refinement and removal steps carried,
    // against every step measured in full.
    const input = mqReduceInput(lattice, regionTargets(dense));
    const bytes = (r: { report: MeshQualityReport; mesh: ReducedMesh | null }): string => writeMeshQualityReport(r.report) + JSON.stringify(r.mesh);
    const rasters = artRastersOf(input.art);
    const stepRasters = stepRastersOf(rasters);
    const carriedRun = reduceMeshWith(input, rasters, stepRasters);
    const full = bytes(reduceMeshWith(input, artRastersOf(input.art), null));
    const other = bytes(carriedRun);
    if (other !== full) {
      let at = 0;
      while (at < full.length && full[at] === other[at]) at++;
      probes.push(`the reduction under the region differs from the full one at byte ${at} (${JSON.stringify(other.slice(at, at + 40))} against ${JSON.stringify(full.slice(at, at + 40))})`);
    }
    const st = stepRasters.tally;
    const ch = carriedRun.report.candidates[0]?.changes;
    if (!(st.regionEdgesCarried > 0 && st.fillNearestCarried > 0 && st.regionSetsReused > 0)) probes.push(`the reduction under the region carried ${st.regionEdgesCarried} edge answer(s) and ${st.fillNearestCarried} nearest distance(s), and handed back ${st.regionSetsReused} pixel set(s)`);
    if (!((ch?.insertedVertices ?? 0) > 0 && (ch?.removedVertices ?? 0) > 0)) probes.push(`the reduction under the region inserted ${ch?.insertedVertices} and removed ${ch?.removedVertices}; both phases were meant to run`);
    const held = probes.length === 0;
    say(
      'MQ70_CONTROL_A_REGION_READ_CARRIED_FROM_THE_LAST_STEP_READS_EVERY_ROW_THE_FULL_MEASUREMENT_READS',
      held,
      probeDetail(
        held,
        probes,
        `${regionSteps.length} measurements under a region through one step-rasters object, ${carried.rows} rows byte-identical to a fresh measureMeshQuality each (fill rows ${fills.map((r) => `${r?.value} over ${r?.art?.samples}`).join(', ')}; tally ${JSON.stringify({ regionSetsComputed: t.regionSetsComputed, regionSetsReused: t.regionSetsReused, polygonChecksComputed: t.polygonChecksComputed, polygonChecksReused: t.polygonChecksReused, regionEdgesCarried: t.regionEdgesCarried, regionEdgesComputed: t.regionEdgesComputed, fillHullsReused: t.fillHullsReused, fillHullsCarried: t.fillHullsCarried, fillHullsMeasured: t.fillHullsMeasured, fillHullPixelsMeasured: t.fillHullPixelsMeasured, fillNearestRebuilt: t.fillNearestRebuilt, fillNearestCarried: t.fillNearestCarried, fillNearestMeasured: t.fillNearestMeasured })}); the reduction under it: ${full.length} bytes identical carried and in full, ${ch?.insertedVertices} inserted and ${ch?.removedVertices} removed, ${st.regionEdgesCarried} edge answers carried, ${st.fillNearestCarried} nearest distances carried`,
      ),
      "issue #1253: a region's art pixels, its edge answers and its fill distances are carried from the last step (its pixel set computed once per polygon) — a cost change only if no row reads differently",
    );
  }
  {
    const probes: string[] = [];
    const caught: string[] = [];
    const plants: Array<[StepRasterPlant, string]> = [
      ['stale-region', 'MQ_FILL_DISTANCE'],
      ['stale-polygon-check', '] refused'],
      ['stale-region-edge', 'row MQ_'],
      ['stale-fill-hull', 'MQ_FILL_DISTANCE'],
      ['stale-fill-nearest', 'MQ_FILL_DISTANCE'],
    ];
    for (const [plant, names] of plants) {
      const { found } = runCarried(regionSteps, plant);
      const named = found.find((f) => f.includes(names));
      if (found.length === 0) probes.push(`${plant}: no step read differently`);
      else if (named === undefined) probes.push(`${plant}: caught, but nothing named ${names}: ${found[0]}`);
      else caught.push(`${plant}: ${named}`);
    }
    const held = probes.length === 0;
    say(
      'MQ71_A_REGION_READ_CARRIED_FROM_A_STALE_POLYGON_CHECK_EDGE_HULL_OR_NEAREST_VERTEX_IS_CAUGHT_NAMING_THE_ROW',
      held,
      probeDetail(held, probes, caught.join('; ')),
      "issue #1253: each thing a region's carried read keeps — the pixel set and the crossing check per polygon, an edge's answers, a pixel's place in the hull near a changed hull edge, a pixel's nearest vertex — is planted stale once and must surface as the row it changed",
    );
  }

  // --- MQ72 / MQ73 (#1254): an overshoot or undercut bound declared null is measured, reported undeclared, and gates nothing --
  // A 4 × 3 lattice shifted two pixels right of the art: it overshoots the art's right edge and leaves a strip at its
  // left uncovered, so either distance bound at 0 refuses it as a source and blocks it as a target. Declared null on
  // both sourceBounds and targets.artFit, it is admitted, reduced, and accepted on the rows still required.
  const NULL_SHIFT = 2;
  const shifted = mqGrid(X0 + NULL_SHIFT, Y0, X1 + NULL_SHIFT, Y1, 4, 3, W, H);
  const absent: ArtFitBounds = { minCoverage: 0, maxOvershoot: null, maxUndercut: null };
  const underNulls = (sourceBounds: ArtFitBounds, artFit: ArtFitBounds): MeshReductionInput => mqReduceInput(shifted, { sourceBounds, targets: { artFit, maxBoundaryDeviation: 0, regions: [] } });
  /** The null semantics read off one reduction: empty when held. MQ72 holds it on the nulls; MQ73's plants must break it. */
  const nullReading = (out: { mesh: ReducedMesh | null; report: MeshQualityReport }): string[] => {
    const why: string[] = [];
    const t = out.report.termination;
    if (t?.reason === 'invalid-input') why.push(`refused: ${mqSayEnd(t)}`);
    if (out.mesh === null) why.push(`no mesh (${mqSayEnd(t)})`);
    else if ((out.report.candidates[0]?.changes?.removedVertices ?? 0) === 0) why.push('no step taken');
    if (out.report.candidates[0]?.accepted !== true) why.push(`accepted ${out.report.candidates[0]?.accepted}`);
    for (const code of ['MQ_OVERSHOOT', 'MQ_UNDERCUT']) {
      const row = mqRow(out.report, code, null, code === 'MQ_OVERSHOOT' ? 8 : undefined);
      if (row === undefined) why.push(`${code}: no row`);
      else if (row.state !== 'undeclared' || row.bound !== null || row.value === null || row.worst === null || row.raster?.nearBound !== 'clear') why.push(`${mqSay(row)} near ${row.raster?.nearBound}, not undeclared with its value, its worst and no bound`);
    }
    return why;
  };

  {
    const probes: string[] = [];
    const nul = mqReduce('null distance bounds', underNulls(absent, absent));
    for (const w of nullReading(nul)) probes.push(`null: ${w}`);
    const und = mqRow(nul.report, 'MQ_UNDERCUT');
    const ovr = mqRow(nul.report, 'MQ_OVERSHOOT', null, 8);
    if (!((und?.value ?? 0) > 0) || !((ovr?.value ?? 0) > 0)) probes.push(`the fixture measured undercut ${und?.value} and overshoot ${ovr?.value}, so a bound of 0 would not fail and the null proves nothing`);
    const summary = nul.report.candidates[0]?.geometry?.summary;
    if (summary === undefined || summary.undeclared < 2 || summary.measured !== summary.pass + summary.fail) probes.push(`the summary ${JSON.stringify(summary)} does not count the two undeclared rows apart from measured`);
    // EffectiveSettings and the document echo the nulls.
    const e = nul.report.effective;
    for (const [name, fit] of [
      ['sourceBounds', e.sourceBounds],
      ['targets.artFit', e.targets?.artFit ?? undefined],
    ] as const) {
      if (fit === undefined || fit === null || fit.maxOvershoot !== null || fit.maxUndercut !== null) probes.push(`effective ${name} is ${JSON.stringify(fit)}, not null on both distances`);
    }
    const text = writeMeshQualityReport(nul.report);
    const nullsWritten = [(text.match(/"maxOvershoot": null/g) ?? []).length, (text.match(/"maxUndercut": null/g) ?? []).length];
    if (nullsWritten[0] !== 2 || nullsWritten[1] !== 2) probes.push(`the document writes maxOvershoot null ${nullsWritten[0]} and maxUndercut null ${nullsWritten[1]} time(s), not twice each (sourceBounds, targets.artFit)`);
    // The remaining required rows still decide: the same nulls under a coverage target the shifted lattice misses.
    const covered = mqReduce('null distances, full coverage asked', underNulls(absent, { ...absent, minCoverage: 1 }));
    const ct = covered.report.termination;
    if (ct?.reason !== 'no-further-valid-reduction' || !ct.blockingConstraint.startsWith('MQ_COVERAGE:') || covered.report.candidates[0]?.accepted === true) probes.push(`null distances under minCoverage 1: ${mqSayEnd(ct)}, accepted ${covered.report.candidates[0]?.accepted}, not blocked by MQ_COVERAGE`);
    // The numbers restored: each distance at 0 refuses the source by its own row, and blocks the target by it.
    const restored: string[] = [];
    for (const [field, code] of [
      ['maxUndercut', 'MQ_UNDERCUT'],
      ['maxOvershoot', 'MQ_OVERSHOOT'],
    ] as const) {
      const zero: ArtFitBounds = { ...absent, [field]: 0 };
      const asSource = mqReduce(`${field} 0 on sourceBounds`, underNulls(zero, absent));
      const st = asSource.report.termination;
      if (st?.reason !== 'invalid-input' || st.code !== 'REDUCE_SOURCE_FAILS_ITS_ART_BOUNDS' || !st.detail.includes(`source's ${code} is`)) probes.push(`${field} 0 on sourceBounds: ${mqSayEnd(st)}, not refused naming ${code}`);
      const asTarget = mqReduce(`${field} 0 on targets.artFit`, underNulls(absent, zero));
      const tt = asTarget.report.termination;
      if (tt?.reason !== 'no-further-valid-reduction' || !tt.blockingConstraint.startsWith(`${code}:`) || asTarget.report.candidates[0]?.accepted === true) probes.push(`${field} 0 on targets.artFit: ${mqSayEnd(tt)}, accepted ${asTarget.report.candidates[0]?.accepted}, not blocked by ${code}`);
      restored.push(`${field} 0: ${st !== null && 'code' in st ? st.code : st?.reason} as a source, ${tt?.reason === 'no-further-valid-reduction' ? tt.blockingConstraint.slice(0, tt.blockingConstraint.indexOf(':')) : tt?.reason} as a target`);
    }
    // The carried path and the full path under the nulls: one case, report and mesh bytes (MQ65's pattern).
    const input = underNulls(absent, absent);
    const rasters = artRastersOf(input.art);
    const full = reduceMeshWith(input, rasters, null);
    const carried = reduceMeshWith(input, rasters, stepRastersOf(rasters));
    const fullText = writeMeshQualityReport(full.report) + JSON.stringify(full.mesh);
    const carriedText = writeMeshQualityReport(carried.report) + JSON.stringify(carried.mesh);
    const plainText = writeMeshQualityReport(nul.report) + JSON.stringify(nul.mesh);
    if (fullText !== carriedText || plainText !== carriedText) probes.push(`under null bounds the full path (${fullText.length} bytes), the carried path (${carriedText.length}) and reduceMesh (${plainText.length}) do not agree byte for byte`);
    // A measurement reads the same nulls the same way.
    const measured = measureMeshQuality(mqInput(rectMask, frame, shifted, { artFit: absent, maxBoundaryDeviation: null, regions: [] }));
    for (const code of ['MQ_OVERSHOOT', 'MQ_UNDERCUT']) {
      const row = mqRow(measured, code, null, code === 'MQ_OVERSHOOT' ? 8 : undefined);
      if (row?.state !== 'undeclared' || row.value === null || row.bound !== null) probes.push(`measureMeshQuality: ${mqSay(row)}, not undeclared with its value`);
    }
    if (measured.candidates[0]?.accepted !== true) probes.push(`measureMeshQuality under null distances and minCoverage 0: accepted ${measured.candidates[0]?.accepted}`);
    const held = probes.length === 0;
    say(
      'MQ72_CONTROL_AN_OVERSHOOT_OR_UNDERCUT_BOUND_DECLARED_NULL_IS_MEASURED_UNDECLARED_AND_GATES_NOTHING_AND_ITS_NUMBER_RESTORED_REFUSES_AND_BLOCKS',
      held,
      probeDetail(
        held,
        probes,
        `the lattice shifted ${NULL_SHIFT} px: ${mqSay(und)}, ${mqSay(ovr)}; admitted, ${nul.report.candidates[0]?.changes?.removedVertices} vertices removed, accepted (summary ${JSON.stringify(summary)}); effective settings and the document echo null; ` +
          `full coverage asked: ${mqSayEnd(ct)}; ${restored.join('; ')}; full, carried and reduceMesh paths ${carriedText.length} bytes, identical; measureMeshQuality undeclared on both`,
      ),
      'issue #1254 (rig-parts#126 items 4–5): a bound declared absent is measured and reported, never a pass and never a block — and the same fixture with the number restored is refused and blocked, so the null is what admitted it',
    );
  }

  // --- MQ73 (#1254): a null misread as 0 or as a passing bound is caught; a field left out, NaN, a negative and minCoverage null stay refused --
  {
    const probes: string[] = [];
    const caught: string[] = [];
    const truth = nullReading(mqReduce('null, the reading the plants are judged against', underNulls(absent, absent)));
    if (truth.length > 0) probes.push(`the true null reading fails the check the plants are judged by: ${truth.join('; ')}`);
    // Plant: null read as 0 — what a misreading would run is refused, and the check sees it.
    const asZero = nullReading(mqReduce('null read as 0', underNulls({ ...absent, maxOvershoot: 0, maxUndercut: 0 }, { ...absent, maxOvershoot: 0, maxUndercut: 0 })));
    if (asZero.length === 0) probes.push('null read as 0 passes the null check, so the check cannot tell them apart');
    else caught.push(`read as 0: ${asZero[0]}`);
    // Plant: null read as a bound nothing reaches — the rows would pass, and a passing row is not an undeclared one.
    const big = W * H;
    const wide: ArtFitBounds = { ...absent, maxOvershoot: big, maxUndercut: big };
    const asPass = nullReading(mqReduce('null read as a passing bound', underNulls(wide, wide)));
    if (asPass.length === 0) probes.push('null read as a passing bound passes the null check, so pass and undeclared are not told apart');
    else caught.push(`read as ${big}: ${asPass[0]}`);
    // Refusals: a field left out is not a null; NaN, a negative and a null coverage are refused by name.
    const refusals: Array<['sourceBounds' | 'targets.artFit', 'minCoverage' | 'maxOvershoot' | 'maxUndercut', unknown, string]> = [
      ['targets.artFit', 'maxUndercut', undefined, 'targets.artFit.maxUndercut is undefined'],
      ['sourceBounds', 'maxUndercut', undefined, 'sourceBounds.maxUndercut is undefined'],
      ['sourceBounds', 'maxOvershoot', undefined, 'sourceBounds.maxOvershoot is undefined'],
      ['targets.artFit', 'maxOvershoot', Number.NaN, 'targets.artFit.maxOvershoot is null'],
      ['sourceBounds', 'maxUndercut', -1, 'sourceBounds.maxUndercut is -1'],
      ['targets.artFit', 'minCoverage', null, 'targets.artFit.minCoverage is null'],
      ['sourceBounds', 'minCoverage', null, 'sourceBounds.minCoverage is null'],
    ];
    for (const [where, field, value, says] of refusals) {
      const fit: Record<string, unknown> = { ...absent };
      if (value === undefined) delete fit[field];
      else fit[field] = value;
      const forged = fit as unknown as ArtFitBounds;
      const got = reduceRefusalOf(where === 'sourceBounds' ? underNulls(forged, absent) : underNulls(absent, forged));
      if (got?.code !== 'REDUCE_INPUT_MISSING' || !got.message.includes(says)) probes.push(`${where}.${field} = ${String(value)}: ${got === null ? 'accepted' : `${got.code}: ${got.message}`}, not REDUCE_INPUT_MISSING saying "${says}"`);
      else caught.push(`${where}.${field} ${String(value)} refused`);
    }
    // A measurement refuses a null coverage the same way.
    const nullCoverage = { ...absent, minCoverage: null } as unknown as ArtFitBounds;
    const measuredRefusal = refusalOf(mqInput(rectMask, frame, shifted, { artFit: nullCoverage, maxBoundaryDeviation: null, regions: [] }));
    if (measuredRefusal?.code !== 'REDUCE_INPUT_MISSING' || !measuredRefusal.message.includes('minCoverage is null')) probes.push(`measureMeshQuality with minCoverage null: ${JSON.stringify(measuredRefusal)}`);
    else caught.push('measureMeshQuality minCoverage null refused');
    const held = probes.length === 0;
    say(
      'MQ73_A_NULL_BOUND_READ_AS_0_OR_AS_A_PASSING_BOUND_IS_CAUGHT_AND_A_FIELD_LEFT_OUT_NAN_A_NEGATIVE_OR_A_NULL_COVERAGE_IS_REFUSED_BY_NAME',
      held,
      probeDetail(held, probes, caught.join('; ')),
      'issue #1254: null is a declared absence, and the two ways to misread it — as 0, which refuses, and as a bound nothing reaches, which passes — must each be visible; an omitted field is not a declaration and stays refused',
    );
  }

  // --- MQ75 / MQ76 (#1262): measureAuthoredMeshFit's connectivity — 8 reads the rows' fill, 4 (the default) reads what it always read --
  // The pinch fixture (MQ04) is the diagonal-only background pocket: its clear centre block meets the clear corner
  // block at one corner only, so the 8-connected flood reaches it and the 4-connected one does not. The pushed fan
  // (MQ02) over the rectangle is the mask with no such pocket. What a call reads is held to the row it is meant to
  // equal by value and by the pixel the overshoot is read at, so a fit reading the other fill is named by pixel.
  /** Where a fit read at one connectivity parts from that connectivity's MQ_OVERSHOOT row: empty when it agrees. */
  const fitAgainstRow = (label: string, fit: { report: { overshoot: number }; overshootAt: number }, row: MeasureRow | undefined, w: number): string[] => {
    if (row === undefined) return [`${label}: no MQ_OVERSHOOT row to read it against`];
    const at = fit.overshootAt === -1 ? null : [fit.overshootAt % w, Math.floor(fit.overshootAt / w)];
    const rowAt = row.worst?.at.pixel ?? null;
    const found: string[] = [];
    if (fit.report.overshoot !== row.value) found.push(`${label}: overshoot ${fit.report.overshoot} at pixel ${JSON.stringify(at)}, the ${row.art?.connectivity}-connected MQ_OVERSHOOT ${row.value} at pixel ${JSON.stringify(rowAt)}`);
    else if (JSON.stringify(at) !== JSON.stringify(rowAt)) found.push(`${label}: overshoot ${fit.report.overshoot} read at pixel ${JSON.stringify(at)}, MQ_OVERSHOOT at pixel ${JSON.stringify(rowAt)}`);
    return found;
  };
  const pinchRep = measureMeshQuality(mqInput(pinchMask, pinchFrame, hexMesh, noTargets));
  const pinch8Row = mqRow(pinchRep, 'MQ_OVERSHOOT', null, 8);
  {
    const probes: string[] = [];
    const sayFit = (f: { artPixels: number; coveredArt: number; coverage: number; overshoot: number }): string => `${f.overshoot} (coverage ${f.coverage}, ${f.coveredArt}/${f.artPixels})`;
    // The pocket: the default, an explicit 4, and 8.
    const byDefault = measureAuthoredMeshFit(pinchMask, 1, hexMesh.points, hexMesh.triangles);
    const four = measureAuthoredMeshFit(pinchMask, 1, hexMesh.points, hexMesh.triangles, 4);
    const eight = measureAuthoredMeshFit(pinchMask, 1, hexMesh.points, hexMesh.triangles, 8);
    const over4 = mqRow(pinchRep, 'MQ_OVERSHOOT', null, 4);
    if (JSON.stringify(byDefault) !== JSON.stringify(four)) probes.push(`the default reads ${JSON.stringify(byDefault)} and an explicit 4 ${JSON.stringify(four)}`);
    if (over4 === undefined || four.overshoot !== over4.value) probes.push(`(…, 4) reads ${four.overshoot}; the labelled 4-connected row, the legacy reading MQ04 holds, is ${mqSay(over4)}`);
    if (pinch8Row === undefined || eight.overshoot !== pinch8Row.value) probes.push(`(…, 8) reads ${eight.overshoot}; MQ_OVERSHOOT (8) is ${mqSay(pinch8Row)}`);
    if (!(eight.overshoot > four.overshoot)) probes.push(`(…, 8) reads ${eight.overshoot}, not above (…, 4)'s ${four.overshoot}: the pocket did not part the two fills`);
    if (eight.artPixels !== four.artPixels || eight.coveredArt !== four.coveredArt || eight.coverage !== four.coverage) probes.push(`coverage moved with the fill: ${sayFit(four)} against ${sayFit(eight)}`);
    probes.push(...fitAgainstRow('the pocket, 8', authoredMeshFitOf(pinchMask, 1, hexMesh.points, hexMesh.triangles, 8, null), pinch8Row, pinchMask.width));
    probes.push(...fitAgainstRow('the pocket, 4', authoredMeshFitOf(pinchMask, 1, hexMesh.points, hexMesh.triangles, 4, null), over4, pinchMask.width));
    // No pocket: the three agree, and the report exposes one fill.
    const rectRep = measureMeshQuality(mqInput(rectMask, frame, pushed, noTargets));
    const rect8 = mqRow(rectRep, 'MQ_OVERSHOOT', null, 8);
    const rectFits = [measureAuthoredMeshFit(rectMask, 1, pushed.points, pushed.triangles), measureAuthoredMeshFit(rectMask, 1, pushed.points, pushed.triangles, 4), measureAuthoredMeshFit(rectMask, 1, pushed.points, pushed.triangles, 8)];
    if (new Set(rectFits.map((f) => JSON.stringify(f))).size !== 1) probes.push(`with no pocket the default, 4 and 8 read ${rectFits.map(sayFit).join(', ')}`);
    if (rect8 === undefined || rectFits[2].overshoot !== rect8.value || !(rect8.value > 0)) probes.push(`with no pocket the fits read ${rectFits[2].overshoot} and MQ_OVERSHOOT ${mqSay(rect8)}, not one figure above 0`);
    if (mqRow(rectRep, 'MQ_OVERSHOOT', null, 4) !== undefined) probes.push('with no pocket the report still carries a 4-connected row');
    probes.push(...fitAgainstRow('no pocket, 8', authoredMeshFitOf(rectMask, 1, pushed.points, pushed.triangles, 8, null), rect8, rectMask.width));
    // Any other connectivity is refused by name.
    let refused = '';
    try {
      measureAuthoredMeshFit(rectMask, 1, pushed.points, pushed.triangles, 6 as unknown as 4);
    } catch (err) {
      refused = err instanceof MeshError ? err.message : `(not a MeshError) ${(err as Error).message}`;
    }
    if (!refused.includes('connectivity is 6')) probes.push(`connectivity 6 was ${refused === '' ? 'read' : `refused as "${refused}"`}, not refused naming the value`);
    const held = probes.length === 0;
    say(
      'MQ75_CONTROL_MEASURE_AUTHORED_MESH_FIT_AT_8_READS_MQ_OVERSHOOT_AND_AT_4_OR_BY_DEFAULT_READS_THE_LEGACY_FILL',
      held,
      probeDetail(held, probes, `the diagonal pocket: default = (…, 4) = ${sayFit(four)} = the 4-connected row, (…, 8) = ${sayFit(eight)} = ${mqSay(pinch8Row)} at pixel ${JSON.stringify(pinch8Row?.worst?.at.pixel)}; no pocket: default, 4, 8 and ${mqSay(rect8)} all ${rectFits[0].overshoot}; connectivity 6 refused: ${refused}`),
      "issue #1262: the promised symbol keeps its 4-connected default for every existing call, and its 8 is the very fill the rows read (P12), so a consumer's gate can read the rows' number; they differ only across a background pocket joined diagonally",
    );
  }
  {
    const probes: string[] = [];
    const planted = authoredMeshFitOf(pinchMask, 1, hexMesh.points, hexMesh.triangles, 8, 'fill-4-under-8');
    const found = fitAgainstRow('passed 8, filled 4', planted, pinch8Row, pinchMask.width);
    if (found.length === 0) probes.push(`a fit passed 8 that filled 4 read ${planted.report.overshoot}, the same as MQ_OVERSHOOT (8)`);
    else if (!/at pixel \[\d+,\d+\]/.test(found[0])) probes.push(`caught, but naming no pixel: ${found[0]}`);
    // The plant is invisible where the fills agree, which is why the pocket is the fixture.
    const rect8 = mqRow(measureMeshQuality(mqInput(rectMask, frame, pushed, noTargets)), 'MQ_OVERSHOOT', null, 8);
    const quiet = fitAgainstRow('no pocket, passed 8, filled 4', authoredMeshFitOf(rectMask, 1, pushed.points, pushed.triangles, 8, 'fill-4-under-8'), rect8, rectMask.width);
    if (quiet.length !== 0) probes.push(`the plant read differently with no pocket: ${quiet[0]}`);
    const held = probes.length === 0;
    say(
      'MQ76_A_FIT_PASSED_8_THAT_FILLS_4_IS_CAUGHT_ON_THE_DIAGONAL_POCKET_NAMING_THE_PIXEL',
      held,
      probeDetail(held, probes, `${found[0]}; with no pocket the same plant reads MQ_OVERSHOOT's figure, so only the pocket can see it`),
      'issue #1262: the option is worth something only if 8 is the fill the rows read, so a fit that takes 8 and floods 4 must surface where the two fills part, by the pixel',
    );
  }

  // --- MQ77 / MQ78 (#1263): a region's pixel centres by scanline are inClosedPolygon's, pixel for pixel ----------
  // Polygons whose vertices sit on pixel centres and whose sides run through them — straight, horizontal, at a slope
  // of one half — a concave notch, a loop that touches itself at one vertex, vertices at a row's centre height off
  // the centres, sides past the grid, and an irregular one; each at scale 1 and, moved a quarter pixel so its
  // vertices land on the finer grid's centres, at scale 2. Every centre of every grid is decided both ways.
  const scanFixtures: Array<{ name: string; poly: MqPt[] }> = [
    { name: 'concave notch', poly: [[2.5, 2.5], [18.5, 2.5], [18.5, 14.5], [12.5, 14.5], [12.5, 8.5], [8.5, 8.5], [8.5, 14.5], [2.5, 14.5]] },
    { name: 'self-touching vertex', poly: [[2.5, 2.5], [10.5, 10.5], [18.5, 2.5], [18.5, 17.5], [10.5, 10.5], [2.5, 17.5]] },
    { name: 'half slope', poly: [[1.5, 1.5], [21.5, 11.5], [1.5, 17.5]] },
    { name: 'vertices at centre heights', poly: [[0.7, 5.5], [10.25, 0.3], [22.9, 5.5], [10.25, 19.6]] },
    { name: 'past the grid', poly: [[-5, -3], [30, 4], [12, 26]] },
    { name: 'irregular', poly: [[3.2, 4.7], [19.9, 1.1], [15.3, 18.6], [9, 9], [4.4, 16.1]] },
  ];
  const scanGrids = scanFixtures.flatMap(({ name, poly }) => [
    { name: `${name}, scale 1`, poly, w: 24, h: 20, scale: 1 },
    { name: `${name}, scale 2`, poly: poly.map(([x, y]): MqPt => [x - 0.25, y - 0.25]), w: 48, h: 40, scale: 2 },
  ]);
  /** The first centre where the scanline and the predicate part, per grid, or none. */
  const scanAgainstPredicate = (plant: 'crossing-half-pixel' | null): { parted: string[]; centres: number; inside: number; onSide: number; atVertex: number } => {
    const parted: string[] = [];
    let centres = 0;
    let inside = 0;
    let onSide = 0;
    let atVertex = 0;
    for (const g of scanGrids) {
      const marks = closedPolygonCentres(g.poly, g.w, g.h, g.scale, plant);
      let first: string | null = null;
      for (let y = 0; y < g.h; y++) {
        for (let x = 0; x < g.w; x++) {
          const p: MqPt = [(x + 0.5) / g.scale, (y + 0.5) / g.scale];
          const want = inClosedPolygon(p, g.poly);
          centres++;
          if (want) inside++;
          if (g.poly.some((v, i) => mqPointSegment(p, v, g.poly[(i + 1) % g.poly.length]) === 0)) onSide++;
          if (g.poly.some((v) => v[0] === p[0] && v[1] === p[1])) atVertex++;
          if (first === null && (marks[y * g.w + x] === 1) !== want) first = `${g.name}: pixel [${x},${y}] (centre ${p[0]}, ${p[1]}) scanline ${marks[y * g.w + x] === 1 ? 'in' : 'out'}, inClosedPolygon ${want ? 'in' : 'out'}`;
        }
      }
      if (first !== null) parted.push(first);
    }
    return { parted, centres, inside, onSide, atVertex };
  };
  {
    const probes: string[] = [];
    const r = scanAgainstPredicate(null);
    probes.push(...r.parted);
    if (!(r.onSide > 0 && r.atVertex > 0)) probes.push(`the fixtures put ${r.onSide} centre(s) on a side and ${r.atVertex} on a vertex; both were meant to be exercised`);
    if (!(r.inside > 0 && r.inside < r.centres)) probes.push(`${r.inside} of ${r.centres} centres inside: the fixtures decide nothing`);
    const held = probes.length === 0;
    say(
      'MQ77_CONTROL_A_REGIONS_PIXEL_CENTRES_BY_SCANLINE_ARE_IN_CLOSED_POLYGONS_ON_EDGES_VERTICES_HORIZONTAL_SIDES_A_NOTCH_AND_A_SELF_TOUCHING_VERTEX',
      held,
      probeDetail(held, probes, `${scanGrids.length} grids, ${r.centres} centres decided the same both ways: ${r.inside} in, ${r.onSide} on a side (${r.atVertex} at a vertex)`),
      "issue #1263: the region's art pixels are computed by scanline rather than by testing every centre against every side, and that is a cost change only if every centre — on a side, at a vertex, on a horizontal side's row — lands where inClosedPolygon puts it",
    );
  }
  {
    const probes: string[] = [];
    const r = scanAgainstPredicate('crossing-half-pixel');
    if (r.parted.length === 0) probes.push('crossings moved half a pixel decided every centre as inClosedPolygon does');
    else if (!/pixel \[\d+,\d+\]/.test(r.parted[0])) probes.push(`caught, but naming no pixel: ${r.parted[0]}`);
    const held = probes.length === 0;
    say(
      'MQ78_A_SCANLINE_WHOSE_CROSSINGS_ARE_SHIFTED_HALF_A_PIXEL_IS_CAUGHT_NAMING_THE_PIXEL',
      held,
      probeDetail(held, probes, `${r.parted.length} of ${scanGrids.length} grids part from the predicate; first ${r.parted[0]}`),
      "issue #1263: the scanline's crossing rule is the predicate's to the bit, so a crossing moved by half a pixel must surface as a named centre",
    );
  }

  // --- MQ81–MQ84 (#1268): replay to an accepted step — `acceptedAt` and `stopAfterAccepted` -----------------------
  // The subject is #1266's reproducer, the strict run (`mvSource`, the policy MQ79 runs). The dump of every accepted
  // step is taken by the path that existed before the field did — the budget cut at the attempt the step was taken
  // (`budget.maxCandidates = acceptedAt[k - 1]`), which #1266's M3 held byte-identical to a scratch copy recording
  // every accepted mesh, 119 of 119 — so the replay is compared with an answer it did not produce. A stated sample of
  // k rather than every k, for cost: a dump and a replay are each as long as the prefix, so every k is quadratic —
  // measured 4.3 s for the dump and 4.2 s for one replay of every k on this fixture (darwin, M4), against 0.12 s for
  // the full run. The sample is derived from the run, never typed: the first three steps, every 8th, the last three,
  // and the two steps either side of the widest gap in acceptedAt (the longest run of refused candidates between two
  // steps taken, where a stop could most easily land on the wrong side). An off-by-one in the stop is a property of every k, so it shows at the
  // first sampled one. Every k was measured once, out of tree, when the field landed: 119 of 119 identical to the
  // budget cut, termination named (docs/MESH_REDUCTION.md §7, mechanism 2).
  const rpSource = mvSource(false);
  const rpHull = rpSource.points.slice(0, rpSource.hull);
  const rpMask = mqMask(dir, 'ramp-replay', MV_W, MV_H, (x, y) => (inClosedPolygon([x + 0.5, y + 0.5], rpHull) ? 1 : 0));
  const rpStrict: ArtFitBounds = { minCoverage: 1, maxOvershoot: 3, maxUndercut: 0 };
  const rpInput = (over: Partial<MeshReductionInput> = {}): MeshReductionInput => ({
    attachment: { skin: null, slot: 'ramp', attachment: 'ramp' },
    art: { mask: rpMask, threshold: 1, frame: mqFrame(MV_W, MV_H) },
    source: rpSource,
    sourceBounds: rpStrict,
    targets: { artFit: rpStrict, maxBoundaryDeviation: 1, regions: [] },
    protect: noProtection,
    influences: { maxInfluences: 4, minWeight: 0 },
    boneOrder: ['root', 'a', 'b'],
    preset: null,
    budget: { maxCandidates: 5000 },
    minArtSamples: 1,
    regionArtSamples: [],
    deform: [],
    linkedMeshes: [],
    ...over,
  });
  const rpRasters = artRastersOf(rpInput().art);
  const rpReduce = (input: MeshReductionInput, plant: ReplayPlant | null = null): { mesh: ReducedMesh | null; report: MeshQualityReport } =>
    reduceMeshWith(input, rpRasters, stepRastersOf(rpRasters), plant);
  const rpFull = rpReduce(rpInput());
  const rpOps = rpFull.report.candidates[0]?.changes?.acceptedAt ?? [];
  const rpAt = rpOps.map((a) => a.step);
  const rpTried = rpFull.report.termination !== null && 'candidatesTried' in rpFull.report.termination ? rpFull.report.termination.candidatesTried : -1;
  /** The dump: each accepted step's mesh, by the budget cut that existed before the field. */
  const rpWidest = rpAt.reduce((best, at, i) => (i > 0 && at - rpAt[i - 1] > rpAt[best] - rpAt[best - 1] ? i : best), 1);
  const rpSample = [...new Set([1, 2, 3, ...rpAt.map((_, i) => i + 1).filter((k) => k % 8 === 0), rpWidest, rpWidest + 1, rpAt.length - 2, rpAt.length - 1, rpAt.length])]
    .filter((k) => k >= 1 && k <= rpAt.length)
    .sort((a, b) => a - b);
  const rpDump = new Map(rpSample.map((k) => [k, rpReduce(rpInput({ budget: { maxCandidates: rpAt[k - 1] } })).mesh]));
  /** Replay each sampled k through `stopAfterAccepted`, planted or not, and name the first step whose mesh, termination or list is not the dump's. */
  const rpReplayAll = (plant: ReplayPlant | null): { parted: string[]; checked: number } => {
    const parted: string[] = [];
    for (const k of rpSample) {
      if (parted.length > 0) break;
      const r = rpReduce(rpInput({ stopAfterAccepted: k }), plant);
      const t = r.report.termination;
      const listed = r.report.candidates[0]?.changes?.acceptedAt;
      const dumped = rpDump.get(k) ?? null;
      if (dumped === null || JSON.stringify(r.mesh) !== JSON.stringify(dumped)) {
        parted.push(`step ${k} (attempt ${rpAt[k - 1]}): the replayed mesh is not the dump's — ${r.mesh?.points.length ?? 'no'} vertices against ${dumped?.points.length ?? 'no'}`);
      } else if (t?.reason !== 'replayed-to-accepted-step' || t.acceptedSteps !== k || t.candidatesTried !== rpAt[k - 1]) {
        parted.push(`step ${k} (attempt ${rpAt[k - 1]}): termination ${JSON.stringify(t)}`);
      } else if (JSON.stringify(listed) !== JSON.stringify(rpOps.slice(0, k))) {
        parted.push(`step ${k} (attempt ${rpAt[k - 1]}): acceptedAt ${JSON.stringify(listed)} is not the full run's first ${k}`);
      }
    }
    return { parted, checked: rpSample.length };
  };
  {
    const probes: string[] = [];
    const k = rpFull.report.candidates[0]?.changes;
    if (rpFull.mesh === null || k === undefined) probes.push('the strict run returned no mesh');
    else {
      if (rpAt.length !== k.removedVertices + k.insertedVertices) probes.push(`acceptedAt has ${rpAt.length} entries; removed ${k.removedVertices} + inserted ${k.insertedVertices}`);
      const bent = rpAt.findIndex((at, i) => !Number.isInteger(at) || at < 1 || (i > 0 && at <= rpAt[i - 1]));
      if (bent !== -1) probes.push(`acceptedAt[${bent}] is ${rpAt[bent]} after ${rpAt[bent - 1]}; required whole, 1-based, strictly ascending`);
      if (rpAt.length > 0 && rpAt[rpAt.length - 1] > rpTried) probes.push(`the last accepted step is at attempt ${rpAt[rpAt.length - 1]}, past the run's ${rpTried} candidates`);
      if (rpAt.length < 2) probes.push(`the strict run accepted ${rpAt.length} step(s); the replay needs some`);
    }
    const replay = rpReplayAll(null);
    probes.push(...replay.parted);
    // The same promise across a refinement: the lattice and the dense region, whose insertions are accepted steps too.
    const composedInput = (over: Partial<MeshReductionInput> = {}): MeshReductionInput => ({ ...mqReduceInput(lattice, regionTargets(dense)), ...over });
    const composed = reduceMesh(composedInput());
    const ck = composed.report.candidates[0]?.changes;
    const cAt = (ck?.acceptedAt ?? []).map((a) => a.step);
    if (ck === undefined || ck.insertedVertices === 0 || ck.removedVertices === 0) probes.push(`the composed run: ${JSON.stringify(ck)}; required insertions and removals both`);
    else {
      if (cAt.length !== ck.removedVertices + ck.insertedVertices) probes.push(`the composed run's acceptedAt has ${cAt.length} entries; removed ${ck.removedVertices} + inserted ${ck.insertedVertices}`);
      // A refinement step has no budget-cut dump (a budget spent inside the refinement returns no mesh), so it is read
      // by its own counts: after k insertions the replay holds k inserted vertices and has removed none.
      const ins = ck.insertedVertices;
      for (const kk of [1, ins]) {
        const r = reduceMesh(composedInput({ stopAfterAccepted: kk }));
        const rk = r.report.candidates[0]?.changes;
        if (r.mesh?.inserted.length !== kk || rk?.removedVertices !== 0) probes.push(`composed replay to step ${kk} (an insertion): ${r.mesh?.inserted.length} inserted, ${rk?.removedVertices} removed`);
      }
      for (const kk of [ins + 1, cAt.length]) {
        const r = reduceMesh(composedInput({ stopAfterAccepted: kk }));
        const cut = reduceMesh(composedInput({ budget: { maxCandidates: cAt[kk - 1] } }));
        if (cut.mesh === null || JSON.stringify(r.mesh) !== JSON.stringify(cut.mesh)) probes.push(`composed replay to step ${kk} (a removal, attempt ${cAt[kk - 1]}) is not the budget cut's mesh`);
      }
    }
    const held = probes.length === 0;
    say(
      'MQ81_CONTROL_STOP_AFTER_ACCEPTED_K_RETURNS_THE_MESH_OF_THE_KTH_ACCEPTED_STEP_ON_THE_REPRODUCERS_STRICT_RUN',
      held,
      probeDetail(
        held,
        probes,
        `strict run: ${rpAt.length} accepted steps in ${rpTried} candidates, acceptedAt ${rpAt[0]}..${rpAt[rpAt.length - 1]} strictly ascending; stopAfterAccepted k returned the budget cut's mesh at acceptedAt[k - 1], termination replayed-to-accepted-step { acceptedSteps k, candidatesTried acceptedAt[k - 1] } and the full run's first k entries, at ${replay.checked} of the ${rpAt.length} steps (k = ${rpSample.join(', ')}; the widest gap ends at k ${rpWidest + 1}); composed (lattice + dense region): ${ck?.insertedVertices} insertions and ${ck?.removedVertices} removals in ${cAt.length} accepted steps, replayed at its first and last insertion and its first and last removal`,
      ),
      "issue #1268: the replay promise is the contract parts's retry stands on — stopAfterAccepted n is the mesh the unreplayed run held after its n-th accepted step — so it is held against a dump the new field did not produce, at every step",
    );
  }
  {
    const probes: string[] = [];
    const text = (r: { report: MeshQualityReport }): string => writeMeshQualityReport(r.report);
    // n = 0: no step taken, named.
    const none = rpReduce(rpInput({ stopAfterAccepted: 0 }));
    const zero = rpReduce(rpInput({ budget: { maxCandidates: 0 } }));
    const t0 = none.report.termination;
    if (t0?.reason !== 'replayed-to-accepted-step' || t0.acceptedSteps !== 0 || t0.candidatesTried !== 0) probes.push(`stopAfterAccepted 0 ended ${JSON.stringify(t0)}; required replayed-to-accepted-step, acceptedSteps 0, candidatesTried 0`);
    if (zero.mesh === null || JSON.stringify(none.mesh) !== JSON.stringify(zero.mesh) || none.mesh?.points.length !== rpSource.points.length) probes.push('stopAfterAccepted 0 is not the canonical source a budget of 0 returns');
    if (JSON.stringify(none.report.candidates[0]?.changes?.acceptedAt) !== '[]') probes.push(`stopAfterAccepted 0 reports acceptedAt ${JSON.stringify(none.report.candidates[0]?.changes?.acceptedAt)}`);
    // n beyond: the run ends as it would have, and its own termination says the stop was not reached.
    const beyond: string[] = [];
    for (const n of [rpAt.length + 1, 5000]) {
      const r = rpReduce(rpInput({ stopAfterAccepted: n }));
      const t = r.report.termination;
      if (t?.reason !== 'no-further-valid-reduction' || t.stopAfterAccepted?.requested !== n || t.stopAfterAccepted.acceptedSteps !== rpAt.length) {
        probes.push(`stopAfterAccepted ${n} ended ${JSON.stringify(t)}; required the run's own no-further-valid-reduction carrying stopAfterAccepted { requested ${n}, acceptedSteps ${rpAt.length} }`);
      } else beyond.push(`${n} → ${t.reason} carrying { requested ${t.stopAfterAccepted.requested}, acceptedSteps ${t.stopAfterAccepted.acceptedSteps} }`);
      if (JSON.stringify(r.mesh) !== JSON.stringify(rpFull.mesh)) probes.push(`stopAfterAccepted ${n} returned another mesh than the run without it`);
      const doc = JSON.parse(text(r));
      if (doc.effective.stopAfterAccepted !== n) probes.push(`stopAfterAccepted ${n} is echoed as ${JSON.stringify(doc.effective.stopAfterAccepted)} in effective`);
      delete doc.effective.stopAfterAccepted;
      delete doc.termination.stopAfterAccepted;
      if (`${JSON.stringify(doc, null, 2)}\n` !== text(rpFull)) probes.push(`stopAfterAccepted ${n}'s report differs from the run without it in more than the echo and the termination's stopAfterAccepted`);
    }
    // A budget the replay outlives is still the budget: the stop is never read as the budget, nor the budget as the stop.
    const cut = rpReduce(rpInput({ budget: { maxCandidates: rpAt[9] }, stopAfterAccepted: 20 }));
    const tc = cut.report.termination;
    if (tc?.reason !== 'budget-exhausted' || tc.stopAfterAccepted?.requested !== 20 || tc.stopAfterAccepted.acceptedSteps !== 10) probes.push(`budget ${rpAt[9]} with stopAfterAccepted 20 ended ${JSON.stringify(tc)}; required budget-exhausted carrying { requested 20, acceptedSteps 10 }`);
    // Opt-out: with the field left out, the document has no stopAfterAccepted key and no replay termination, and
    // `changes` is the seven keys it had plus acceptedAt, last — the one key a pre-#1268 reader meets that it did not know.
    const outText = text(rpFull);
    if (outText.includes('stopAfterAccepted') || outText.includes('replayed-to-accepted-step')) probes.push('the run without the field writes stopAfterAccepted or the replay termination');
    const changeKeys = Object.keys(JSON.parse(outText).candidates[0]?.changes ?? {}).join(',');
    if (changeKeys !== 'removedVertices,insertedVertices,sharesDroppedOnGrid,sharesPruned,deformRemapped,deformReevaluated,linkedMeshes,acceptedAt') probes.push(`changes keys ${changeKeys}`);
    const held = probes.length === 0;
    say(
      'MQ82_CONTROL_A_REPLAY_TERMINATES_REPLAYED_TO_ACCEPTED_STEP_ZERO_TAKES_NO_STEP_AND_A_STOP_BEYOND_THE_RUN_KEEPS_ITS_OWN_TERMINATION_NAMING_IT',
      held,
      probeDetail(
        held,
        probes,
        `0 → replayed-to-accepted-step { acceptedSteps 0, candidatesTried 0 }, the canonical source; ${beyond.join('; ')}, each the full run's mesh and report but for the echo and that field; budget ${rpAt[9]} with stop 20 → budget-exhausted carrying { requested 20, acceptedSteps 10 }; without the field: no stopAfterAccepted key, changes keys ${changeKeys}`,
      ),
      "issue #1268 (parts's Q2): parts accepts by termination name, so a replay must never read as an exhausted budget, a stop the run never reaches must say so rather than pass for one that was, and a call without the field must write what it wrote before but for acceptedAt",
    );
  }
  {
    const probes: string[] = [];
    const caught: string[] = [];
    for (const plant of ['stop-one-early', 'stop-one-late'] as const) {
      const r = rpReplayAll(plant);
      if (r.parted.length === 0) probes.push(`a replay planted ${plant} matched the dump at every step`);
      else if (!/^step \d+ \(attempt \d+\)/.test(r.parted[0])) probes.push(`${plant} caught, naming no step: ${r.parted[0]}`);
      else caught.push(`${plant}: ${r.parted[0]}`);
    }
    const held = probes.length === 0;
    say(
      'MQ83_A_REPLAY_PLANTED_TO_STOP_ONE_ACCEPTED_STEP_EARLY_OR_LATE_IS_CAUGHT_NAMING_THE_STEP',
      held,
      probeDetail(held, probes, caught.join('; ')),
      'issue #1268: an off-by-one in where the replay stops returns a valid, accepted mesh of the same source that is simply not the one asked for — nothing in its own report looks wrong, so only the dump can see it',
    );
  }
  {
    const probes: string[] = [];
    const seen: string[] = [];
    for (const wrong of [-1, 1.5, Number.NaN, null, '3']) {
      const r = reduceRefusalOf({ ...rpInput(), stopAfterAccepted: wrong as unknown as number });
      if (r === null || r.code !== 'REDUCE_INPUT_MISSING' || !r.message.includes('stopAfterAccepted is')) probes.push(`stopAfterAccepted ${JSON.stringify(wrong)}: ${r === null ? 'accepted' : `${r.code} ${r.message}`}`);
      else seen.push(typeof wrong === 'string' ? JSON.stringify(wrong) : String(wrong));
    }
    const left = reduceRefusalOf({ ...rpInput(), stopAfterAccepted: undefined });
    if (left !== null) probes.push(`stopAfterAccepted undefined was refused: ${left.code}`);
    const held = probes.length === 0;
    say(
      'MQ84_A_STOP_AFTER_ACCEPTED_THAT_IS_NOT_A_WHOLE_NUMBER_0_OR_MORE_IS_REFUSED_NAMING_THE_FIELD',
      held,
      probeDetail(held, probes, `${seen.join(', ')} refused REDUCE_INPUT_MISSING naming stopAfterAccepted; undefined admitted as the field left out`),
      'issue #1268: the field is a count of steps and the operation never guesses one — a fraction, a negative, NaN, null or a string names no step to stop at',
    );
  }

  // --- MQ120–MQ127 (#1280): the five allocation rows and the amplitude they read ------------------------------------
  // Numbered from MQ120, not from the next free code: `mesh-quality` and `mesh-compare` share the MQ prefix, and another
  // change was opening codes from MQ91 in `mesh-compare` while this one was written — so this one starts clear of it
  // (TY17: a code names one control). The subjects are §8's six fixtures (`alFixtures`, rebuilt here — every figure
  // compared is read off this build), the suite's own fixtures above, and #1266's reproducer (`rpFull`, the strict run
  // MQ81 takes). Every plant is an `AllocationPlant` passed through `measureMeshQualityPlanted`; `measureMeshQuality`
  // plants none.
  const ALLOCATION_CODES = ['MQ_ALLOCATION_CONTRAST', 'MQ_BOUNDARY_NECESSARY', 'MQ_DEFORM_LOAD', 'MQ_GRADE', 'MQ_MIN_ANGLE_P10'];
  const alFx = alFixtures();
  const alFrame = mqFrame(AL_W, AL_H);
  const alMasks = new Map(alFx.map((f) => [f.id, mqMask(dir, `allocation-${f.id}`, AL_W, AL_H, (x, y) => (inClosedPolygon([x + 0.5, y + 0.5], f.mesh.points.slice(0, f.mesh.hull)) ? 1 : 0))]));
  const alHull = (f: AlFixture): MqPt[] => f.mesh.points.slice(0, f.mesh.hull);
  const alInput = (f: AlFixture, over: Partial<MeshMeasureInput> = {}): MeshMeasureInput =>
    mqInput(alMasks.get(f.id)!, alFrame, f.mesh, { artFit: null, maxBoundaryDeviation: 1, regions: f.regions }, { referenceHull: alHull(f), motionAmplitude: alAmplitude(), ...over });
  const alRows = (report: MeshQualityReport): MeasureRow[] => mqRows(report).filter((r) => ALLOCATION_CODES.includes(r.code));
  const alValue = (report: MeshQualityReport, code: string): number | null => mqRow(report, code)?.value ?? null;
  const byId = (id: AlFixture['id']): AlFixture => alFx.find((f) => f.id === id)!;
  const alReports = new Map(alFx.map((f) => [f.id, measureMeshQuality(alInput(f))]));
  /** A row's value on each named fixture, under `read`, as `id value` phrases and as numbers. */
  const readOn = (ids: Array<AlFixture['id']>, code: string, read: (f: AlFixture) => MeshQualityReport = (f) => alReports.get(f.id)!): number[] => ids.map((id) => alValue(read(byId(id)), code) ?? NaN);
  /** The report's text with the five allocation rows taken out and every summary recounted from the rows left. */
  const withoutAllocation = (text: string): string => {
    const doc = JSON.parse(text) as { candidates: Array<{ geometry: { rows: Array<{ code: string; state: string }>; summary: Record<string, number> } | null }> };
    for (const c of doc.candidates) {
      if (c.geometry === null) continue;
      c.geometry.rows = c.geometry.rows.filter((r) => !ALLOCATION_CODES.includes(r.code));
      const s = c.geometry.summary;
      for (const k of Object.keys(s)) s[k] = 0;
      for (const r of c.geometry.rows) {
        if (r.state === 'pass') s.pass++;
        else if (r.state === 'fail') s.fail++;
        else if (r.state === 'undeclared') s.undeclared++;
        else if (r.state === 'refused') s.refused++;
        else s.notMeasurable++;
      }
      s.measured = s.pass + s.fail;
    }
    return `${JSON.stringify(doc, null, 2)}\n`;
  };
  const fmt = (v: number, places: number): string => v.toFixed(places);

  // --- MQ120: §8's separations, read off the six fixtures ------------------------------------------------------------
  {
    const probes: string[] = [];
    const lines: string[] = [];
    for (const f of alFx) {
      const rep = alReports.get(f.id)!;
      const rows = alRows(rep);
      if (rows.length !== 5 || rows.some((r) => r.state !== 'undeclared' || r.bound !== null || r.allocation?.reading === undefined)) {
        probes.push(`${f.id}: ${rows.map(mqSay).join('; ')} — not five undeclared rows with a reading and no bound`);
      }
      lines.push(`${f.id} ${ALLOCATION_CODES.map((c) => `${c.slice(3)} ${alValue(rep, c)}`).join(' ')}`);
    }
    /** One row's separation: every must-accept on one side of every must-flag, and the two extremes §8 prints. */
    const separates = (code: string, accept: Array<AlFixture['id']>, flag: Array<AlFixture['id']>, flagIsHigh: boolean, printed: [string, string], places: number, read?: (f: AlFixture) => MeshQualityReport): string | null => {
      const a = readOn(accept, code, read);
      const g = readOn(flag, code, read);
      const worstAccept = flagIsHigh ? Math.max(...a) : Math.min(...a);
      const bestFlag = flagIsHigh ? Math.min(...g) : Math.max(...g);
      const apart = flagIsHigh ? worstAccept < bestFlag : worstAccept > bestFlag;
      const said = `${code}: must-accept [${accept.join(', ')}] worst ${worstAccept}, must-flag [${flag.join(', ')}] best ${bestFlag}`;
      if (!apart) return `${said} — not separated`;
      if (fmt(worstAccept, places) !== printed[0] || fmt(bestFlag, places) !== printed[1]) return `${said} — §8 prints ${printed[0]} → ${printed[1]}`;
      return null;
    };
    const checks = (read?: (f: AlFixture) => MeshQualityReport, gradation?: number): string[] =>
      [
        separates('MQ_GRADE', ['F+', 'N2', 'N3', 'N4'], ['N1', 'N2a'], true, ['0.998', '2.694'], 3, read),
        separates('MQ_MIN_ANGLE_P10', ['F+', 'N2', 'N2a', 'N3', 'N4'], ['N1'], false, ['17.10', '3.53'], 2, read),
        separates('MQ_ALLOCATION_CONTRAST', ['F+', 'N2', 'N2a', 'N3'], ['N1', 'N4'], true, [gradation === 1.64 ? '0.124' : '0.000', '0.510'], 3, read),
      ].filter((p): p is string => p !== null);
    probes.push(...checks());
    // §8: "holds for gradation G 0.5–1.64 (accept ≤ 0.124)".
    for (const gradation of [0.5, 1.0, 1.64]) {
      const at = new Map(alFx.map((f) => [f.id, measureMeshQuality(alInput(f, { motionAmplitude: alAmplitude(gradation) }))]));
      const sep = separates('MQ_ALLOCATION_CONTRAST', ['F+', 'N2', 'N2a', 'N3'], ['N1', 'N4'], true, [gradation === 1.64 ? '0.124' : fmt(Math.max(...readOn(['F+', 'N2', 'N2a', 'N3'], 'MQ_ALLOCATION_CONTRAST', (f) => at.get(f.id)!)), 3), '0.510'], 3, (f) => at.get(f.id)!);
      if (sep !== null) probes.push(`gradation ${gradation}: ${sep}`);
    }
    // N3 and N4 are one mesh: the geometry rows read alike, and only the contrast tells them apart.
    const [n3, n4] = [alReports.get('N3')!, alReports.get('N4')!];
    for (const code of ['MQ_GRADE', 'MQ_MIN_ANGLE_P10']) if (alValue(n3, code) !== alValue(n4, code)) probes.push(`${code} reads N3 ${alValue(n3, code)} and N4 ${alValue(n4, code)} on one mesh`);
    // The plant: the deformation need dropped — the reading §8 rejected — has to lose a separation.
    const planted = new Map(alFx.map((f) => [f.id, measureMeshQualityPlanted(alInput(f), 'contrast-without-amplitude')]));
    const plantedSaid = checks((f) => planted.get(f.id)!);
    if (plantedSaid.length === 0) probes.push('planted contrast-without-amplitude: every separation still held, so the separations do not read the amplitude');
    const held = probes.length === 0;
    say(
      'MQ120_THE_ALLOCATION_ROWS_SEPARATE_SECTION_8S_FIXTURES_AT_THE_FIGURES_IT_PRINTS_AND_EVERY_ROW_IS_UNDECLARED',
      held,
      probeDetail(held, probes, `${lines.join('; ')} — grade 0.998 → 2.694, P10 17.10° → 3.53°, Δ 0.000 → 0.510 (0.124 → 0.510 at gradation 1.64), N3 and N4 alike but for Δ; planted contrast-without-amplitude: ${plantedSaid.join('; ')}`),
      'issue #1280 and §8: each row is reported because it separates fixtures built to be accepted from fixtures built to be flagged — read off this build, not restated — and the dense-share reading separates nothing without a declared amplitude',
    );
  }

  // --- MQ121: grade, P10 and the load equal the suite's own derivation ------------------------------------------------
  {
    const probes: string[] = [];
    /** The suite's own readings — not the module's code read twice. */
    const own = (mesh: SourceMesh): { grade: number; gradeEdge: string; p10: number; load: number } => {
      const edges = new Map<string, [number, number]>();
      for (let t = 0; t < mesh.triangles.length; t += 3) {
        for (const [a, b] of [
          [mesh.triangles[t], mesh.triangles[t + 1]],
          [mesh.triangles[t + 1], mesh.triangles[t + 2]],
          [mesh.triangles[t + 2], mesh.triangles[t]],
        ]) {
          const k: [number, number] = a < b ? [a, b] : [b, a];
          edges.set(`${k[0]},${k[1]}`, k);
        }
      }
      const sorted = [...edges.values()].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
      const lens = new Map<number, number[]>();
      for (const [a, b] of sorted) {
        const L = alDistance(mesh.points[a], mesh.points[b]);
        lens.set(a, [...(lens.get(a) ?? []), L]);
        lens.set(b, [...(lens.get(b) ?? []), L]);
      }
      const h = (v: number): number => lens.get(v)!.reduce((s, x) => s + x, 0) / lens.get(v)!.length;
      let grade = -1;
      let gradeEdge = '';
      let load = 0;
      for (const [a, b] of sorted) {
        const L = alDistance(mesh.points[a], mesh.points[b]);
        const g = Math.abs(h(a) - h(b)) / L;
        if (g > grade) {
          grade = g;
          gradeEdge = `${a},${b}`;
        }
        const share = (v: number): number => mesh.weights![v].find((x) => x.bone === 'b')?.weight ?? 0;
        load = Math.max(load, (L * Math.abs(share(a) - share(b)) * AL_THETA) / 4);
      }
      const angles: number[] = [];
      for (let t = 0; t < mesh.triangles.length; t += 3) {
        const [A, B, C] = [mesh.points[mesh.triangles[t]], mesh.points[mesh.triangles[t + 1]], mesh.points[mesh.triangles[t + 2]]];
        const [a, b, c] = [alDistance(B, C), alDistance(A, C), alDistance(A, B)];
        const at = (o: number, p: number, q: number): number => (Math.acos(Math.max(-1, Math.min(1, (p * p + q * q - o * o) / (2 * p * q)))) * 180) / Math.PI;
        angles.push(Math.min(at(a, b, c), at(b, a, c), at(c, a, b)));
      }
      const ranked = angles.slice().sort((x, y) => x - y);
      return { grade, gradeEdge, p10: ranked[Math.round((ranked.length - 1) * 0.1)], load };
    };
    const lines: string[] = [];
    const disagree = (read: (f: AlFixture) => MeshQualityReport): string[] => {
      const out: string[] = [];
      for (const f of alFx) {
        const o = own(f.mesh);
        const rep = read(f);
        const gradeRow = mqRow(rep, 'MQ_GRADE');
        if (Math.abs((gradeRow?.value ?? NaN) - o.grade) > 1e-6 || JSON.stringify(gradeRow?.worst?.at.edge) !== `[${o.gradeEdge}]`) out.push(`${f.id}: ${mqSay(gradeRow)}, the suite reads ${r6(o.grade)} at [${o.gradeEdge}]`);
        if (Math.abs((alValue(rep, 'MQ_MIN_ANGLE_P10') ?? NaN) - o.p10) > 1e-6) out.push(`${f.id}: MQ_MIN_ANGLE_P10 ${alValue(rep, 'MQ_MIN_ANGLE_P10')}, the suite reads ${r6(o.p10)}`);
        if (Math.abs((alValue(rep, 'MQ_DEFORM_LOAD') ?? NaN) - o.load) > 1e-6) out.push(`${f.id}: MQ_DEFORM_LOAD ${alValue(rep, 'MQ_DEFORM_LOAD')}, the suite reads ${r6(o.load)}`);
      }
      return out;
    };
    probes.push(...disagree((f) => alReports.get(f.id)!));
    for (const f of alFx) {
      const o = own(f.mesh);
      lines.push(`${f.id} grade ${r6(o.grade)} P10 ${r6(o.p10)} load ${r6(o.load)}`);
    }
    const caught: string[] = [];
    for (const plant of ['grade-undivided', 'p10-is-min', 'load-without-theta'] as AllocationPlant[]) {
      const said = disagree((f) => measureMeshQualityPlanted(alInput(f), plant));
      if (said.length === 0) probes.push(`planted ${plant}: every reading still agreed with the suite's`);
      else caught.push(`${plant} (${said[0]})`);
    }
    const held = probes.length === 0;
    say(
      'MQ121_GRADE_MIN_ANGLE_P10_AND_DEFORM_LOAD_EQUAL_THE_SUITES_OWN_DERIVATION_ON_EVERY_FIXTURE',
      held,
      probeDetail(held, probes, `${lines.join('; ')}, each equal to its row and the grade at the same edge; planted: ${caught.join('; ')}`),
      'issue #1280: a row is its definition — max |h_u − h_v| / L with h the mean incident edge, the nearest-rank tenth percentile of the smallest angles, the largest L · Δshare · θ / 4 — read by a second implementation (the law of cosines, a string-keyed edge set), so a wrong reading is not compared with itself',
    );
  }

  // --- MQ122: what each row needs, and the sentence it says when the input does not give it ------------------------
  {
    const probes: string[] = [];
    const n4 = byId('N4');
    const stateOf = (rep: MeshQualityReport): string => alRows(rep).map((r) => `${r.code.slice(3)} ${r.state}`).join(', ');
    const missingSaid = (label: string, rep: MeshQualityReport, codes: string[], words: string): string[] => {
      const out: string[] = [];
      for (const code of ALLOCATION_CODES) {
        const row = mqRow(rep, code);
        const missing = codes.includes(code);
        if (missing && (row?.state !== 'not-measurable' || !(row.reason ?? '').includes(words) || row.value !== null)) out.push(`${label}: ${mqSay(row)} — not not-measurable naming "${words}": ${row?.reason}`);
        if (!missing && row?.state !== 'undeclared') out.push(`${label}: ${mqSay(row)} — ${row?.reason ?? ''}, not undeclared`);
      }
      return out;
    };
    const expectMissing = (label: string, rep: MeshQualityReport, codes: string[], words: string): void => {
      probes.push(...missingSaid(label, rep, codes, words));
    };
    const leftOut = measureMeshQuality(alInput(n4, { motionAmplitude: undefined }));
    expectMissing('motionAmplitude left out', leftOut, ['MQ_ALLOCATION_CONTRAST', 'MQ_DEFORM_LOAD'], 'motionAmplitude is not declared');
    if ('motionAmplitude' in leftOut.effective) probes.push('motionAmplitude left out is echoed in effective');
    const declaredNull = measureMeshQuality(alInput(n4, { motionAmplitude: null }));
    expectMissing('motionAmplitude null', declaredNull, ['MQ_ALLOCATION_CONTRAST', 'MQ_DEFORM_LOAD'], 'declared absent (null)');
    if (declaredNull.effective.motionAmplitude !== null) probes.push('motionAmplitude null is not echoed as null');
    expectMissing('motionAmplitude given', alReports.get('N4')!, [], '');
    const unweighted = measureMeshQuality(alInput(n4, { source: { ...n4.mesh, weights: null } }));
    expectMissing('source.weights null', unweighted, ['MQ_ALLOCATION_CONTRAST', 'MQ_DEFORM_LOAD'], 'source.weights is null');
    const noDelta = measureMeshQuality(alInput(n4, { targets: { artFit: null, maxBoundaryDeviation: null, regions: [] } }));
    expectMissing('maxBoundaryDeviation null', noDelta, ['MQ_ALLOCATION_CONTRAST', 'MQ_BOUNDARY_NECESSARY'], 'targets.maxBoundaryDeviation is null');
    const noReference = measureMeshQuality(alInput(n4, { referenceHull: null }));
    expectMissing('referenceHull null', noReference, ['MQ_BOUNDARY_NECESSARY'], 'no referenceHull was given');
    // A third bone the track does not move: `b`'s share is `c`'s at x >= 128, so the edges across x = 128 move a share
    // between `c` and both of the others — pairs no track declares.
    const threeBone: SourceMesh = { ...n4.mesh, weights: n4.mesh.weights!.map((v, i) => (n4.mesh.points[i][0] >= 128 ? v.map((x) => (x.bone === 'b' ? { bone: 'c', weight: x.weight } : x)) : v)) };
    const undeclaredPair = measureMeshQuality(alInput(n4, { source: threeBone }));
    expectMissing('a pair no track declares', undeclaredPair, ['MQ_ALLOCATION_CONTRAST', 'MQ_DEFORM_LOAD'], 'and "c", and a share moves between them across');
    const declaredToo = measureMeshQuality(
      alInput(n4, {
        source: threeBone,
        motionAmplitude: {
          ...alAmplitude(),
          tracks: [
            ...alAmplitude().tracks,
            {
              track: 'still',
              pairs: [
                { bones: ['c', 'b'], theta: 0 },
                { bones: ['a', 'c'], theta: 0 },
              ],
              epsilon: 1,
            },
          ],
        },
      }),
    );
    expectMissing('the same pair declared with θ 0', declaredToo, [], '');
    // The plants: the rejected reading measured without an amplitude, and an undeclared pair read as rigid.
    const plantedAbsent = measureMeshQualityPlanted(alInput(n4, { motionAmplitude: undefined }), 'contrast-without-amplitude');
    if (missingSaid('planted', plantedAbsent, ['MQ_ALLOCATION_CONTRAST', 'MQ_DEFORM_LOAD'], 'motionAmplitude is not declared').length === 0) probes.push('planted contrast-without-amplitude: the left-out check still held');
    const plantedRigid = measureMeshQualityPlanted(alInput(n4, { source: threeBone }), 'undeclared-pair-is-rigid');
    if (missingSaid('planted', plantedRigid, ['MQ_ALLOCATION_CONTRAST', 'MQ_DEFORM_LOAD'], 'and "c", and a share moves between them across').length === 0) probes.push('planted undeclared-pair-is-rigid: the undeclared-pair check still held');
    const held = probes.length === 0;
    say(
      'MQ122_CONTRAST_AND_LOAD_ARE_NOT_MEASURABLE_WITHOUT_A_DECLARED_AMPLITUDE_OR_WEIGHTS_OR_FOR_AN_UNDECLARED_PAIR_NAMING_THE_FIELD',
      held,
      probeDetail(
        held,
        probes,
        `left out: ${stateOf(leftOut)}; null: ${stateOf(declaredNull)}, echoed null; given: ${stateOf(alReports.get('N4')!)}; unweighted, no deviation bound, no reference hull and a share moving to a bone \`c\` no track declares each leave exactly the rows that read them not-measurable with the reason naming the field or the pair; those pairs declared at θ 0 are measured (${mqRow(declaredToo, 'MQ_DEFORM_LOAD')?.value} px); planted, the rejected reading reads ${mqRow(plantedAbsent, 'MQ_ALLOCATION_CONTRAST')?.value} without an amplitude and the undeclared pair ${mqRow(plantedRigid, 'MQ_DEFORM_LOAD')?.value} as if rigid — each caught as not the tree's not-measurable`,
      ),
      '§8 and rig-parts#126 (Q2): without {θ, ε} no reading of justification separates anything (the dense share reads 0.920 on the even fixture and 0.981 on the worst), so such a row is not-measurable, never a pass; and no amplitude is assumed for a pair the caller did not declare',
    );
  }

  // --- MQ123: the rows never block, never pass, never count towards acceptance -------------------------------------
  {
    const probes: string[] = [];
    const strictFit: ArtFitBounds = { minCoverage: 1, maxOvershoot: 3, maxUndercut: 0 };
    const subjects: Array<[string, MeshMeasureInput]> = [
      ...alFx.map((f): [string, MeshMeasureInput] => [f.id, alInput(f, { targets: { artFit: strictFit, maxBoundaryDeviation: 1, minAngle: 0, regions: f.regions } })]),
      ['exact', mqInput(rectMask, frame, exact, { artFit: strict, maxBoundaryDeviation: 0, regions: [] }, { referenceHull: hull })],
      ['lattice, a region', mqInput(rectMask, frame, twoBone, { artFit: strict, maxBoundaryDeviation: 0, regions: [dense] }, { referenceHull: hull, motionAmplitude: { tracks: [{ track: 't', pairs: [{ bones: ['a', 'b'], theta: 0.1 }], epsilon: 0.5 }], gradation: 1 } })],
    ];
    const verdicts: string[] = [];
    const compareWith = (plant: AllocationPlant | null): string[] => {
      const out: string[] = [];
      for (const [label, input] of subjects) {
        const rep = plant === null ? measureMeshQuality(input) : measureMeshQualityPlanted(input, plant);
        const base = measureMeshQualityPlanted(input, 'omit-rows');
        const c = rep.candidates[0];
        const b = base.candidates[0];
        if (c.accepted !== b.accepted || c.geometry?.verdict !== b.geometry?.verdict || c.geometry?.summary.pass !== b.geometry?.summary.pass || c.geometry?.summary.fail !== b.geometry?.summary.fail) {
          out.push(`${label}: accepted ${c.accepted} verdict ${c.geometry?.verdict} pass ${c.geometry?.summary.pass} fail ${c.geometry?.summary.fail}, without the rows ${b.accepted} ${b.geometry?.verdict} ${b.geometry?.summary.pass} ${b.geometry?.summary.fail}`);
        }
        for (const r of alRows(rep)) if (r.bound !== null || (r.state !== 'undeclared' && r.state !== 'not-measurable')) out.push(`${label}: ${mqSay(r)}`);
        if (plant === null) verdicts.push(`${label} ${c.geometry?.verdict}/${c.accepted ? 'accepted' : 'not accepted'}`);
      }
      return out;
    };
    probes.push(...compareWith(null));
    // The reduction: its result report carries the rows, and no step stops on one.
    const reduced = alRows(rpFull.report);
    const end = rpFull.report.termination;
    if (reduced.length !== 5) probes.push(`the reduction's report carries ${reduced.length} allocation rows, not 5`);
    if (end === null || !('blockingConstraint' in end) || ALLOCATION_CODES.some((c) => end.blockingConstraint.includes(c))) probes.push(`the reduction ended ${mqSayEnd(end)}`);
    if (!rpFull.report.candidates[0].accepted) probes.push('the reduction\'s result is not accepted');
    const plantedSaid = compareWith('rows-required');
    if (plantedSaid.length === 0) probes.push('planted rows-required: every verdict unchanged, so the comparison cannot see a required row');
    const held = probes.length === 0;
    say(
      'MQ123_NO_ALLOCATION_ROW_IS_REQUIRED_SO_NONE_BLOCKS_A_STEP_PASSES_OR_MOVES_A_VERDICT',
      held,
      probeDetail(held, probes, `${verdicts.join(', ')} — each the verdict, acceptance and pass/fail counts of the same report without the rows; the reduction's result carries the five and ends ${mqSayEnd(end)}; planted rows-required: ${plantedSaid[0]}`),
      'issue #1280 and rig-parts#126 (Q7): parts declares a bound on none of the five, so each is undeclared or not-measurable — out of the pass count, never required, never the constraint a step is refused on',
    );
  }

  // --- MQ124: the opt-out — every report is today's but for the five rows ------------------------------------------
  {
    const probes: string[] = [];
    const rpRef = rpSource.points.slice(0, rpSource.hull);
    const subjects: Array<[string, MeshMeasureInput]> = [
      ['exact', mqInput(rectMask, frame, exact, noTargets)],
      ['pushed-out against its hull', mqInput(rectMask, frame, pushed, { artFit: strict, maxBoundaryDeviation: 0, regions: [] }, { referenceHull: hull })],
      ['lattice, two bones, a region', mqInput(rectMask, frame, twoBone, { artFit: strict, maxBoundaryDeviation: 0, regions: [dense] })],
      ['the reproducer, its own hull', mqInput(rpMask, mqFrame(MV_W, MV_H), rpSource, { artFit: rpStrict, maxBoundaryDeviation: 1, regions: [] }, { referenceHull: rpRef })],
      ...alFx.map((f): [string, MeshMeasureInput] => [f.id, alInput(f, { motionAmplitude: undefined })]),
    ];
    const sizes: string[] = [];
    const differing = (plant: AllocationPlant | null): string[] => {
      const out: string[] = [];
      for (const [label, input] of subjects) {
        const copy: MeshMeasureInput = { ...input, source: { ...input.source, triangles: input.source.triangles.slice() } };
        const full = writeMeshQualityReport(plant === null ? measureMeshQuality(copy) : measureMeshQualityPlanted(copy, plant));
        const base = writeMeshQualityReport(measureMeshQualityPlanted(input, 'omit-rows'));
        if (withoutAllocation(full) !== base) out.push(`${label}: the report without its allocation rows is not the report the tree writes without them`);
        if (plant === null) sizes.push(`${label} ${base.length} + ${full.length - base.length}`);
      }
      return out;
    };
    probes.push(...differing(null));
    const plantedSaid = differing('mutates-input');
    if (plantedSaid.length === 0) probes.push('planted mutates-input: every report still matched, so the comparison cannot see a measurement that changes its input');
    const held = probes.length === 0;
    say(
      'MQ124_EVERY_REPORT_WITHOUT_ITS_FIVE_ALLOCATION_ROWS_IS_THE_REPORT_WITHOUT_THEM_BYTE_FOR_BYTE',
      held,
      probeDetail(held, probes, `bytes without the rows + bytes they add: ${sizes.join(', ')} — each identical once the five rows are taken out and the summary recounted; planted mutates-input: ${plantedSaid.length} of ${subjects.length} caught, first ${plantedSaid[0]}`),
      'issue #1280: the opt-out path — an existing caller declares nothing new and reads every row it read before, byte for byte; measured on the recorded consumer inputs out of suite (docs/MESH_REDUCTION.md §8, implemented)',
    );
  }

  // --- MQ125: B* — an outline of that many reference hull vertices holds every static row ---------------------------
  {
    const probes: string[] = [];
    const lines: string[] = [];
    const fit: ArtFitBounds = { minCoverage: 1, maxOvershoot: null, maxUndercut: 0 };
    const outlineFails = (f: AlFixture, plant: AllocationPlant | null): string | null => {
      const ref = alHull(f);
      const mask = alMasks.get(f.id)!;
      const found = boundaryNecessity(ref, 1, { mask, bits: Uint8Array.from(mask.alpha, (a) => (a >= 1 ? 1 : 0)), scale: 1 }, plant);
      const pts = found.path.map((i) => ref[i]);
      const outline = mqMesh(pts, earClip(pts), pts.length, AL_H, AL_W);
      const rep = measureMeshQuality(mqInput(mask, alFrame, outline, { artFit: fit, maxBoundaryDeviation: 1, regions: [] }, { referenceHull: ref }));
      const bad = ['MQ_COVERAGE', 'MQ_UNDERCUT', 'MQ_BOUNDARY_DEVIATION', 'MQ_ORIENTATION', 'MQ_DEGENERATE'].map((c) => mqRow(rep, c)).filter((r) => r?.state !== 'pass');
      if (plant === null) lines.push(`${f.id} B* ${found.count} of ${ref.length} (${found.tests} of at most ${found.bound} shortcuts tested)`);
      if (plant === null && found.tests > found.bound) probes.push(`${f.id}: ${found.tests} shortcuts tested against a bound of ${found.bound}`);
      return bad.length === 0 ? null : `${f.id}: B* ${found.count} outline ${bad.map(mqSay).join('; ')}`;
    };
    for (const f of alFx) {
      const said = outlineFails(f, null);
      if (said !== null) probes.push(said);
      const row = mqRow(alReports.get(f.id)!, 'MQ_BOUNDARY_NECESSARY');
      const search = row?.allocation?.search;
      if (search === undefined || search.bound !== f.mesh.hull * (f.mesh.hull - 2)) probes.push(`${f.id}: the row's search is ${JSON.stringify(search)}, not tests against n × (n − 2) = ${f.mesh.hull * (f.mesh.hull - 2)}`);
    }
    // A rectangle sampled along its sides keeps its four corners and nothing else.
    for (const id of ['F+', 'N1', 'N3', 'N4'] as const) {
      const v = alValue(alReports.get(id)!, 'MQ_BOUNDARY_NECESSARY');
      if (v !== 4) probes.push(`${id}: B* ${v} on a rectangle's outline, not its 4 corners`);
    }
    // The reproducer's strict run keeps exactly B* boundary vertices (§8) — read off the reduction's own report.
    const kept = rpFull.report.candidates[0].counts?.boundaryVertices;
    const necessary = mqRow(rpFull.report, 'MQ_BOUNDARY_NECESSARY');
    if (necessary?.value !== kept) probes.push(`the strict run keeps ${kept} boundary vertices and its report reads ${mqSay(necessary)}`);
    const planted = alFx.map((f) => outlineFails(f, 'bstar-ignores-art')).filter((p): p is string => p !== null);
    if (planted.length === 0) probes.push('planted bstar-ignores-art: every outline still held its rows, so the art test is not what keeps them');
    const held = probes.length === 0;
    say(
      'MQ125_AN_OUTLINE_OF_B_STAR_REFERENCE_HULL_VERTICES_HOLDS_COVERAGE_UNDERCUT_AND_DEVIATION_AND_THE_SEARCH_STAYS_UNDER_ITS_BOUND',
      held,
      probeDetail(held, probes, `${lines.join('; ')} — each outline, ear-clipped, passes coverage, undercut, deviation, orientation and degeneracy against its reference; a rectangle's is its 4 corners; the reproducer's strict run keeps ${kept} = B* ${necessary?.value} (worst ${JSON.stringify(necessary?.worst?.at)}); planted bstar-ignores-art: ${planted[0]}`),
      '§8: B* is the number that says boundary is kept beyond what the silhouette needs — so the outline it counts has to be one every static row holds, and its search has to be bounded (n × (n − 2) shortcut tests)',
    );
  }

  // --- MQ126: one input, one text — and the amplitude echoed in the type's key order --------------------------------
  {
    const probes: string[] = [];
    const n2 = byId('N2');
    const text = writeMeshQualityReport(measureMeshQuality(alInput(n2)));
    if (writeMeshQualityReport(measureMeshQuality(alInput(n2))) !== text) probes.push('two measurements of one input wrote different bytes');
    const a = alAmplitude();
    const reversed = {
      gradation: a.gradation,
      tracks: a.tracks.map((t) => ({ epsilon: t.epsilon, pairs: t.pairs.map((p) => ({ theta: p.theta, bones: p.bones })), track: t.track })),
    } as MotionAmplitude;
    if (writeMeshQualityReport(measureMeshQuality(alInput(n2, { motionAmplitude: reversed }))) !== text) probes.push('the amplitude built in reverse key order wrote different bytes');
    const echo = /"motionAmplitude": \{\s*"tracks": \[\s*\{\s*"track": "bend",\s*"pairs": \[\s*\{\s*"bones": \[\s*"a",\s*"b"\s*\],\s*"theta": [0-9.e-]+\s*\}\s*\],\s*"epsilon": [0-9.e-]+\s*\}\s*\],\s*"gradation": [0-9.e-]+\s*\}/;
    if (!echo.test(text)) probes.push('effective.motionAmplitude is not written tracks, track, pairs, bones, theta, epsilon, gradation');
    const allocationKeys = (text.match(/"allocation": \{\s*"reading"/g) ?? []).length;
    if (allocationKeys !== 5) probes.push(`"allocation" is written ${allocationKeys} times, reading first; required once on each of the five rows`);
    const moved = writeMeshQualityReport(measureMeshQuality(alInput(n2, { motionAmplitude: { ...a, tracks: [{ ...a.tracks[0], pairs: [{ bones: ['a', 'b'], theta: AL_THETA * 2 }] }] } })));
    if (moved === text) probes.push('doubling θ did not change the bytes, so the comparison above compared nothing');
    const leftOut = writeMeshQualityReport(measureMeshQuality(alInput(n2, { motionAmplitude: undefined })));
    if (leftOut.includes('"motionAmplitude"')) probes.push('motionAmplitude left out is written');
    const held = probes.length === 0;
    say(
      'MQ126_THE_ALLOCATION_ROWS_AND_THE_AMPLITUDE_ECHO_ARE_BYTE_IDENTICAL_FOR_ONE_INPUT_IN_ANY_KEY_ORDER',
      held,
      probeDetail(held, probes, `${text.length} bytes twice, and again from the amplitude built in reverse key order; the echo in the type's order, "allocation" on the five rows only, reading first; θ doubled changes the bytes; left out, no echo`),
      "A18's standard and MQ25's: the bytes depend on the values alone, never on the key order an input object was built in — the new field and the new row detail are rebuilt like every other object of the document",
    );
  }

  // --- MQ127: a malformed amplitude is refused by name ---------------------------------------------------------------
  {
    const probes: string[] = [];
    const n4 = byId('N4');
    const a = alAmplitude();
    const track = a.tracks[0];
    const cases: Array<[string, unknown, string]> = [
      ['not an object', 5, 'motionAmplitude is 5'],
      ['tracks not a list', { gradation: 1, tracks: {} }, 'motionAmplitude is'],
      ['gradation a string', { ...a, gradation: '0.75' }, 'motionAmplitude.gradation is "0.75"'],
      ['gradation negative', { ...a, gradation: -1 }, 'motionAmplitude.gradation is -1'],
      ['gradation NaN', { ...a, gradation: NaN }, 'motionAmplitude.gradation is NaN'],
      ['gradation infinite', { ...a, gradation: Infinity }, 'motionAmplitude.gradation is Infinity'],
      ['a track unnamed', { ...a, tracks: [{ ...track, track: '' }] }, 'motionAmplitude.tracks[0] is'],
      ['epsilon 0', { ...a, tracks: [{ ...track, epsilon: 0 }] }, 'motionAmplitude.tracks[0].epsilon is 0'],
      ['epsilon left out', { ...a, tracks: [{ track: 'bend', pairs: track.pairs }] }, 'motionAmplitude.tracks[0].epsilon is undefined'],
      ['theta negative', { ...a, tracks: [{ ...track, pairs: [{ bones: ['a', 'b'], theta: -0.1 }] }] }, 'motionAmplitude.tracks[0].pairs[0].theta is -0.1'],
      ['one bone', { ...a, tracks: [{ ...track, pairs: [{ bones: ['a'], theta: 0.1 }] }] }, 'motionAmplitude.tracks[0].pairs[0].bones is ["a"]'],
      ['a bone with itself', { ...a, tracks: [{ ...track, pairs: [{ bones: ['a', 'a'], theta: 0.1 }] }] }, 'motionAmplitude.tracks[0].pairs[0].bones is ["a","a"]'],
    ];
    const seen: string[] = [];
    for (const [label, value, words] of cases) {
      const refusal = refusalOf(alInput(n4, { motionAmplitude: value as MotionAmplitude }));
      if (refusal === null || refusal.code !== 'REDUCE_INPUT_MISSING' || !refusal.message.includes(words) || !refusal.message.includes('probe-slot/probe')) probes.push(`${label}: ${refusal === null ? 'admitted' : `${refusal.code}: ${refusal.message}`} — not refused naming "${words}"`);
      else seen.push(label);
    }
    for (const [label, value] of [
      ['left out', undefined],
      ['null', null],
      ['no tracks', { tracks: [], gradation: 0 }],
      ['gradation left out', { tracks: a.tracks }],
      ['gradation null', { tracks: a.tracks, gradation: null }],
    ] as Array<[string, MotionAmplitude | null | undefined]>) {
      const refusal = refusalOf(alInput(n4, { motionAmplitude: value }));
      if (refusal !== null) probes.push(`${label}: refused ${refusal.code}: ${refusal.message}`);
    }
    const held = probes.length === 0;
    say(
      'MQ127_A_MOTION_AMPLITUDE_THAT_IS_NOT_A_MOTION_AMPLITUDE_IS_REFUSED_NAMING_THE_FIELD',
      held,
      probeDetail(held, probes, `${seen.join(', ')} — each refused REDUCE_INPUT_MISSING naming the field and the attachment, a non-finite gradation by its own value rather than JSON's null; left out, null, a declaration of no track, and gradation left out or null admitted (MQ128 reads what those two leave unmeasured)`),
      'issue #1280: the declaration has no default inside the operation — a field the rows would read is either a number they can use or a refusal by name, never a value filled in; issue #1291: gradation is the author\'s, so left out or null it is admitted and named by the one row that reads it',
    );
  }

  // --- MQ128 (#1291): gradation is the author's — without it the load is measured and Δ names the field ---------------
  {
    const probes: string[] = [];
    const n4 = byId('N4');
    const a = alAmplitude();
    const withG = alReports.get('N4')!;
    const leftOut = measureMeshQuality(alInput(n4, { motionAmplitude: { tracks: a.tracks } }));
    const declaredNull = measureMeshQuality(alInput(n4, { motionAmplitude: { tracks: a.tracks, gradation: null } }));
    /** Every row but Δ, and the verdict: what an absent gradation may not move. */
    const besideContrast = (rep: MeshQualityReport): string => JSON.stringify([mqRows(rep).filter((r) => r.code !== 'MQ_ALLOCATION_CONTRAST'), rep.candidates[0]?.geometry?.verdict, rep.candidates[0]?.accepted]);
    const words = { leftOut: 'motionAmplitude.gradation is not declared (the field is left out)', declaredNull: 'motionAmplitude.gradation is declared absent (null)' };
    for (const [label, rep, said] of [
      ['left out', leftOut, words.leftOut],
      ['null', declaredNull, words.declaredNull],
    ] as Array<[string, MeshQualityReport, string]>) {
      const contrast = mqRow(rep, 'MQ_ALLOCATION_CONTRAST');
      if (contrast?.state !== 'not-measurable' || contrast.value !== null || !(contrast.reason ?? '').includes(said)) probes.push(`gradation ${label}: ${mqSay(contrast)} (${contrast?.reason}) — required not-measurable naming "${said}"`);
      const load = mqRow(rep, 'MQ_DEFORM_LOAD');
      if (load?.state !== 'undeclared' || JSON.stringify(load) !== JSON.stringify(mqRow(withG, 'MQ_DEFORM_LOAD'))) probes.push(`gradation ${label}: ${mqSay(load)} — required the load the amplitude with gradation reads, ${mqSay(mqRow(withG, 'MQ_DEFORM_LOAD'))}`);
      if (besideContrast(rep) !== besideContrast(withG)) probes.push(`gradation ${label}: a row other than MQ_ALLOCATION_CONTRAST, the verdict or the acceptance moved`);
    }
    // The echo says which: no key for a gradation left out, null for one declared absent.
    const echoed = (rep: MeshQualityReport): string => JSON.stringify(JSON.parse(writeMeshQualityReport(rep)).effective.motionAmplitude);
    const echoLeftOut = echoed(leftOut);
    const echoNull = echoed(declaredNull);
    if (echoLeftOut.includes('gradation')) probes.push(`gradation left out is echoed: ${echoLeftOut}`);
    if (!echoNull.endsWith(',"gradation":null}')) probes.push(`gradation null is echoed ${echoNull}; required "gradation": null, last`);
    // The plants: an absent gradation read at the fixtures' 0.75, and the load refused for want of it.
    const defaulted = mqRow(measureMeshQualityPlanted(alInput(n4, { motionAmplitude: { tracks: a.tracks } }), 'gradation-defaulted'), 'MQ_ALLOCATION_CONTRAST');
    if (defaulted?.state === 'not-measurable') probes.push('planted gradation-defaulted: Δ still not-measurable, so the plant did not reach the row');
    else if (defaulted?.state !== 'undeclared' || defaulted.value !== mqRow(withG, 'MQ_ALLOCATION_CONTRAST')?.value) probes.push(`planted gradation-defaulted: ${mqSay(defaulted)} — not the value at 0.75, so the plant is not the default it names`);
    const loadPlanted = mqRow(measureMeshQualityPlanted(alInput(n4, { motionAmplitude: { tracks: a.tracks } }), 'load-needs-gradation'), 'MQ_DEFORM_LOAD');
    if (loadPlanted?.state !== 'not-measurable') probes.push('planted load-needs-gradation: the load still measured');
    const held = probes.length === 0;
    say(
      'MQ128_AN_AMPLITUDE_WITHOUT_GRADATION_MEASURES_THE_LOAD_AND_LEAVES_THE_CONTRAST_NOT_MEASURABLE_NAMING_GRADATION',
      held,
      probeDetail(
        held,
        probes,
        `N4, the amplitude without gradation: MQ_DEFORM_LOAD ${mqRow(leftOut, 'MQ_DEFORM_LOAD')?.value} px as with it, MQ_ALLOCATION_CONTRAST not-measurable naming the field left out; with gradation null, the same, naming it declared absent; every other row, the verdict and the acceptance those of the amplitude with gradation; echoed ${echoLeftOut} and ${echoNull}; planted, an absent gradation read at 0.75 measures Δ ${defaulted?.value}, and the load refused for want of it reads ${loadPlanted?.state} — each caught`,
      ),
      'issue #1291 (rig-parts#126, the STOP): §8 measured that G derives from nothing a rig declares and that Δ moves with it, so no default is chosen — a caller with θ and ε and no G still reads the load, which never reads G, and Δ says which field it is missing',
    );
  }

  // --- MQ129 (#1291): G is a reading's input, not a constant either limit can stand in for -------------------------
  // §8 *G — what it derives from*: the two constant-free readings of the need field each lose a separation — carried at
  // its source only (G → ∞, read at 1e12, finite so the validator admits it) flags the must-accept N2 at §8's bar, and
  // carried everywhere (G = 0) leaves nothing removable on MQ79's motion-accepted replay — and inside the range the
  // fixtures allow, MQ79's uniformly over-dense source and its uneven replay swap order. The replay is step 94 of the
  // strict run (§7, §8: the step the motion comparison accepts); the bar is §8's printed midpoint.
  {
    const probes: string[] = [];
    const BAR = 0.25;
    const at = (f: AlFixture, gradation: number, plant: AllocationPlant | null): number => {
      const input = alInput(f, { motionAmplitude: alAmplitude(gradation) });
      return mqRow(plant === null ? measureMeshQuality(input) : measureMeshQualityPlanted(input, plant), 'MQ_ALLOCATION_CONTRAST')?.value ?? NaN;
    };
    const mvSrc = mvSource(false);
    const mvHull = mvSrc.points.slice(0, mvSrc.hull);
    const mvMask = mqMask(dir, 'allocation-ramp', MV_W, MV_H, (x, y) => (inClosedPolygon([x + 0.5, y + 0.5], mvHull) ? 1 : 0));
    const mvArt = { mask: mvMask, threshold: 1, frame: mqFrame(MV_W, MV_H) };
    const mvFit: ArtFitBounds = { minCoverage: 1, maxOvershoot: 3, maxUndercut: 0 };
    const replay = reduceMesh({
      attachment: { skin: null, slot: 'probe-slot', attachment: 'probe' },
      art: mvArt,
      source: mvSrc,
      sourceBounds: mvFit,
      targets: { artFit: mvFit, maxBoundaryDeviation: 1, regions: [] },
      protect: { hull: false, vertices: [], edges: [], regionBoundaries: [], weightJump: null, influences: [] },
      influences: { maxInfluences: 4, minWeight: 0 },
      boneOrder: ['root', 'a', 'b'],
      preset: null,
      budget: { maxCandidates: 5000 },
      minArtSamples: 1,
      regionArtSamples: [],
      deform: [],
      linkedMeshes: [],
      stopAfterAccepted: 94,
    }).mesh;
    const mvTheta = 2 * Math.sin((MV_BEND * Math.PI) / 360);
    const ramp = (mesh: SourceMesh, gradation: number, plant: AllocationPlant | null): { contrast: number; economy: number } => {
      const input = mqInput(mvMask, mvArt.frame, mesh, { artFit: mvFit, maxBoundaryDeviation: 1, regions: [] }, { referenceHull: mvHull, motionAmplitude: { tracks: [{ track: 'idle', pairs: [{ bones: ['a', 'b'], theta: mvTheta }], epsilon: 1 }], gradation } });
      const row = mqRow(plant === null ? measureMeshQuality(input) : measureMeshQualityPlanted(input, plant), 'MQ_ALLOCATION_CONTRAST');
      return { contrast: row?.value ?? NaN, economy: row?.allocation?.contrast?.economy ?? NaN };
    };
    const lines: string[] = [];
    const claims = (plant: AllocationPlant | null): string[] => {
      const out: string[] = [];
      const n2 = at(byId('N2'), 1e12, plant);
      if (!(n2 >= BAR)) out.push(`G 1e12: N2, which must be accepted, reads Δ ${n2} — not at or above the bar ${BAR}`);
      if (replay === null) return [...out, 'no replay at step 94'];
      const zero = ramp(replay, 0, plant);
      const usual = ramp(replay, 0.75, plant);
      if (!(zero.contrast === 0 && zero.economy === 0 && usual.contrast > 0)) out.push(`G 0: MQ79's replay reads Δ ${zero.contrast}, E ${zero.economy} against Δ ${usual.contrast} at 0.75 — not nothing removable`);
      const [srcLow, repLow, srcMid, repMid] = [ramp(mvSrc, 0.5, plant).contrast, ramp(replay, 0.5, plant).contrast, ramp(mvSrc, 0.75, plant).contrast, usual.contrast];
      if (!(srcLow > repLow && srcMid < repMid)) out.push(`MQ79 source / replay: ${srcLow} / ${repLow} at G 0.5 and ${srcMid} / ${repMid} at 0.75 — not swapped`);
      if (plant === null) lines.push(`N2 at G 1e12 ${n2}; the replay at G 0 Δ ${zero.contrast} E ${zero.economy} (at 0.75: ${usual.contrast}); source / replay ${srcLow} / ${repLow} at 0.5, ${srcMid} / ${repMid} at 0.75`);
      return out;
    };
    probes.push(...claims(null));
    const ignored = claims('gradation-ignored');
    if (ignored.length === 0) probes.push('planted gradation-ignored: every claim still held, so they do not read the declared G');
    const held = probes.length === 0;
    say(
      'MQ129_NEITHER_LIMIT_OF_GRADATION_KEEPS_THE_SEPARATIONS_AND_MQ79_SWAPS_ORDER_INSIDE_THE_FIXTURES_RANGE_SO_G_IS_DECLARED',
      held,
      probeDetail(held, probes, `${lines.join('')}; planted gradation-ignored (the need relaxed at 0.75 whatever is declared): ${ignored.join('; ')}`),
      'issue #1291: whether G could leave the declaration — a derivation that drops it has to be one of its limits or a constant, and the limits each lose a separation §8 relies on while the order of two readings already moves inside the range the six fixtures allow',
    );
  }

  // --- MQ162–MQ165 (#1326): an interior feature line — the current API's three readings, on the synthetic blink -----
  //
  // fixtures/blink.ts rebuilds rig-parts#160's blink from rig-c alone: a block with a 24 × 6 hole whose upper edge is
  // the lid's, a lid bone whose share falls from 1 at the upper edge to 0 at the lower, and a translation by the
  // hole's height that closes it. The dense reference is the rule at every point; a mesh's edge displacement is
  // |w̄(p) − rule(p)|·|T| along the hole's ring (`edgeDisplacement`, the fixture's own reading, not the module's). Three
  // sources: lattices at 8 and 4 px (no vertex can sit on the edge) and the 8 px lattice with the ring's grid lines
  // added (`blinkSource(8, 4)` — every ring edge a grid edge by construction). Each control states a fact of the API as
  // it stood before stage B; docs/MESH_REDUCTION.md §11 is the contract, and MQ166–MQ175 below hold its implementation
  // (`lines`, `REDUCE_INPUT_LINE`, `MQ_LINE_DEVIATION`).
  {
    const blinkPlate = mqMask(dir, 'blink', BLINK.width, BLINK.height, (x, y) => blinkAlpha(x, y) / 255);
    const blinkFrame = mqFrame(BLINK.width, BLINK.height);
    const samples = blinkEdgeSamples();
    /** The weights are on the six-place grid, so a figure derived by hand is compared within ten of its units. */
    const EPS = 1e-5;
    const lattice8 = blinkSource(8, null);
    const lattice4 = blinkSource(4, null);
    const lined = blinkSource(8, 4);
    const ring = lined.line;
    const [hx, hy, hw, hh] = BLINK.hole;
    const corners: MqPt[] = [[hx, hy], [hx + hw, hy], [hx + hw, hy + hh], [hx, hy + hh]];
    const onRing = (p: MqPt): boolean => corners.some((c, k) => mqPointSegment(p, c, corners[(k + 1) % 4]) <= 1e-9);
    /**
     * The lattice error by hand: rows at multiples of s, the upper edge `a` px below the row above it; the rule is 1 down
     * to the edge and falls by 1/hh a px after it, so the row below carries (s − a)/hh less, the edge interpolates a/s of
     * that, and |T| = hh turns a share into px — a(s − a)/s.
     */
    const byHand = (s: number): number => {
      const a = hy - Math.floor(hy / s) * s;
      return ((a / s) * (s - a) * (1 / hh)) * Math.hypot(BLINK_T[0], BLINK_T[1]);
    };
    const triangleEdges = (triangles: readonly number[]): Set<string> => {
      const out = new Set<string>();
      for (let t = 0; t + 2 < triangles.length; t += 3) for (let k = 0; k < 3; k++) {
        const a = triangles[t + k];
        const b = triangles[t + ((k + 1) % 3)];
        out.add(`${Math.min(a, b)},${Math.max(a, b)}`);
      }
      return out;
    };
    const reduceBlink = (label: string, source: SourceMesh, protect: Partial<ProtectedFeatures>, maxResidual: number | null): { mesh: ReducedMesh | null; report: MeshQualityReport } =>
      mqReduce(`blink ${label}`, blinkReductionInput(blinkPlate, source, protect, maxResidual));
    const keptOf = (mesh: ReducedMesh, vertices: readonly number[]): number[] => vertices.filter((v) => mesh.indexMap[v] !== null);
    /** The kept line as a closed chain through its surviving vertices in ring order, and the furthest removed line vertex from it — the test's own geometry. */
    const chainDeviation = (mesh: ReducedMesh): number => {
      const kept = keptOf(mesh, ring).map((v) => lined.mesh.points[v]);
      if (kept.length < 2) return Infinity;
      let worst = 0;
      for (const v of ring) {
        if (mesh.indexMap[v] !== null) continue;
        let d = Infinity;
        for (let k = 0; k < kept.length; k++) d = Math.min(d, mqPointSegment(lined.mesh.points[v], kept[k], kept[(k + 1) % kept.length]));
        worst = Math.max(worst, d);
      }
      return worst;
    };
    const verdictOf = (report: MeshQualityReport): string => `${report.candidates[0]?.accepted}/${report.candidates[0]?.geometry?.verdict}`;
    const lineEdges = ring.map((v, k): [number, number] => [v, ring[(k + 1) % ring.length]]);
    const simplified = simplifiedLine(lined, BLINK_BOUND);

    // --- MQ162: the fixture — three valid sources, a line of source edges, and a reader that reads the line ---
    {
      const probes: string[] = [];
      const fit: ArtFitBounds = { minCoverage: 1, maxOvershoot: 2, maxUndercut: 0 };
      for (const [label, src] of [
        ['lattice 8', lattice8],
        ['lattice 4', lattice4],
        ['lined', lined],
      ] as const) {
        const rep = measureMeshQuality(mqInput(blinkPlate, blinkFrame, src.mesh, { artFit: fit, maxBoundaryDeviation: 1, regions: [] }, { referenceHull: src.mesh.points.slice(0, src.mesh.hull) }));
        if (rep.candidates[0]?.geometry?.verdict !== 'pass') probes.push(`${label}: the source's own measurement is ${rep.candidates[0]?.geometry?.verdict}, not pass`);
        src.mesh.points.forEach((p, v) => {
          const w = src.mesh.weights?.[v] ?? [];
          const lid = w.find((e) => e.bone === 'lid')?.weight ?? 0;
          const sum = w.reduce((n, e) => n + e.weight, 0);
          if (Math.abs(lid - blinkShare(p)) > EPS || Math.abs(sum - 1) > EPS) probes.push(`${label}: vertex ${v} at (${p.join(', ')}) binds the lid at ${lid} (sum ${sum}) against the rule's ${blinkShare(p)}`);
        });
        const read = blinkEdgeDisplacement(src.mesh, samples);
        if (read.carried !== samples.length) probes.push(`${label}: ${read.uncarried} of ${samples.length} edge samples carried by no triangle`);
      }
      // The lid's edge is the ring's upper side: a lattice row never lies on it (y = 19 is no multiple of 8 or 4), which is the case the card names.
      const onLidEdge = (p: MqPt): boolean => mqPointSegment(p, corners[0], corners[1]) <= 1e-9;
      if (lattice8.mesh.points.some(onLidEdge) || lattice4.mesh.points.some(onLidEdge)) probes.push('a lattice source has a vertex on the lid\'s edge, so it is not the case the card names');
      const onRingCount = lined.mesh.points.filter(onRing).length;
      const edgesOfSource = triangleEdges(lined.mesh.triangles);
      const notEdges = lineEdges.filter(([a, b]) => !edgesOfSource.has(`${Math.min(a, b)},${Math.max(a, b)}`));
      if (ring.length !== onRingCount || ring.length < 3) probes.push(`the line lists ${ring.length} vertices; the test finds ${onRingCount} source vertices on the ring`);
      if (notEdges.length > 0) probes.push(`${notEdges.length} consecutive pair(s) of the line are not source edges: ${notEdges.slice(0, 3).map((e) => e.join('–')).join(', ')}`);
      if (!corners.every((c) => ring.some((v) => lined.mesh.points[v][0] === c[0] && lined.mesh.points[v][1] === c[1]))) probes.push('the line does not carry the hole\'s four corners');
      const r8 = blinkEdgeDisplacement(lattice8.mesh, samples).max;
      const r4 = blinkEdgeDisplacement(lattice4.mesh, samples).max;
      const rl = blinkEdgeDisplacement(lined.mesh, samples).max;
      if (Math.abs(r8 - byHand(8)) > EPS || Math.abs(r4 - byHand(4)) > EPS) probes.push(`the lattices read ${r8} and ${r4} px against ${byHand(8)} and ${byHand(4)} by hand`);
      if (!(rl <= EPS)) probes.push(`the lined source reads ${rl} px, not 0`);
      // The plant: the lined source with its line vertices' lid shares replaced by what the 8 px lattice carries there — a
      // reader that did not read the line's weights would still print 0.
      const borrowed: SourceMesh = {
        ...lined.mesh,
        weights: lined.mesh.points.map((p, v) => {
          if (!ring.includes(v)) return lined.mesh.weights![v];
          const s = blinkCarriedShare(lattice8.mesh, 'lid', p) ?? 0;
          return [{ bone: 'lid', weight: s }, { bone: 'root', weight: 1 - s }];
        }),
      };
      const planted = blinkEdgeDisplacement(borrowed, samples).max;
      if (!(planted > BLINK_BOUND)) probes.push(`planted (the line's shares borrowed from the 8 px lattice): reads ${planted} px, not over ${BLINK_BOUND} — the reader does not see the line's weights`);
      const held = probes.length === 0;
      say(
        'MQ162_THE_BLINK_FIXTURE_IS_THREE_VALID_SOURCES_A_LINE_OF_SOURCE_EDGES_AND_A_DENSE_REFERENCE_THAT_READS_THE_LATTICE_ERROR_DERIVED_BY_HAND',
        held,
        probeDetail(
          held,
          probes,
          `lattice 8: ${lattice8.mesh.hull}+${lattice8.mesh.points.length - lattice8.mesh.hull}, lattice 4: ${lattice4.mesh.hull}+${lattice4.mesh.points.length - lattice4.mesh.hull}, lined: ${lined.mesh.hull}+${lined.mesh.points.length - lined.mesh.hull} with a line of ${ring.length} vertices, every consecutive pair a source edge; each source passes its own art rows and binds the lid by the rule; on the ${samples.length} edge samples the lattices read ${r8.toFixed(6)} and ${r4.toFixed(6)} px (a(s − a)/s by hand: ${byHand(8)} and ${byHand(4)}), the lined source ${rl.toFixed(6)}; planted, the line's shares borrowed from the 8 px lattice read ${planted.toFixed(6)} px`,
        ),
        'issue #1326, item 1: the blink rig-parts#160 measured with rig-parts\'s builders, rebuilt from rig-c alone — a tensor grid makes the line a line without a triangulator, which rig-c does not have',
      );
    }

    // --- MQ163: (a) no line — a lattice source cannot place the edge, and its reduction is accepted with the edge over the bound ---
    {
      const probes: string[] = [];
      const lines: string[] = [];
      for (const [s, src] of [
        [8, lattice8],
        [4, lattice4],
      ] as const) {
        const { mesh, report } = reduceBlink(`(a) lattice ${s}`, src.mesh, {}, BLINK_BOUND);
        if (mesh === null) {
          probes.push(`lattice ${s}: no mesh — ${mqSayEnd(report.termination)}`);
          continue;
        }
        const before = blinkEdgeDisplacement(src.mesh, samples).max;
        const after = blinkEdgeDisplacement(mesh, samples);
        const removed = report.candidates[0]?.changes?.removedVertices ?? 0;
        const residual = mqRow(report, 'MQ_SKINNING_RESIDUAL');
        if (verdictOf(report) !== 'true/pass') probes.push(`lattice ${s}: accepted/verdict ${verdictOf(report)}`);
        if (!(removed > 0)) probes.push(`lattice ${s}: nothing removed, so the reading is the source's and says nothing of the reduction`);
        if (residual?.state !== 'pass') probes.push(`lattice ${s}: ${mqSay(residual)}`);
        if (after.carried !== samples.length) probes.push(`lattice ${s}: ${after.uncarried} edge sample(s) uncarried`);
        if (!(after.max >= before - EPS)) probes.push(`lattice ${s}: the result reads ${after.max} px, under the source's ${before}`);
        if (s === 8 && !(after.max > BLINK_BOUND && Math.abs(after.max - byHand(8)) <= EPS)) probes.push(`lattice 8: the result reads ${after.max} px — required the source's ${byHand(8)} by hand, over ${BLINK_BOUND}`);
        lines.push(`lattice ${s}: ${src.mesh.points.length} → ${mesh.points.length} vertices, accepted with ${mqSay(residual)}, edge ${before.toFixed(6)} → ${after.max.toFixed(6)} px`);
      }
      const held = probes.length === 0;
      say(
        'MQ163_A_LATTICE_SOURCE_CANNOT_PLACE_THE_LID_EDGE_AND_ITS_REDUCTION_IS_ACCEPTED_WITH_THE_EDGE_WHERE_THE_LATTICE_PUT_IT',
        held,
        probeDetail(held, probes, `${lines.join('; ')} — every required row passes and the veto holds the result to its source, so nothing reads the dense reference: at 8 px the edge stays ${byHand(8)} px off it (over ${BLINK_BOUND}), and at 4 px the reduction moves it further than the source had it`),
        'issue #1326, reading (a): rig-parts#160 measured 1.875 / 0.95 px on its lattice builds; the same holds of a lattice rig-c builds, because the veto bounds drift from the source, not from the rule',
      );
    }

    // --- MQ164: (b) the line as protect.edges — every vertex it has survives, though its own simplification at the bound needs fewer ---
    {
      const probes: string[] = [];
      const { mesh, report } = reduceBlink('(b) line edges', lined.mesh, { edges: lineEdges }, BLINK_BOUND);
      const free = reduceBlink('(b) unprotected', lined.mesh, {}, BLINK_BOUND).mesh;
      let detail = '';
      if (mesh === null || free === null) probes.push(`no mesh: ${mqSayEnd(report.termination)}`);
      else {
        const kept = keptOf(mesh, ring);
        const edges = triangleEdges(mesh.triangles);
        const lost = lineEdges.filter(([a, b]) => {
          const p = mesh.indexMap[a];
          const q = mesh.indexMap[b];
          return p === null || q === null || !edges.has(`${Math.min(p, q)},${Math.max(p, q)}`);
        });
        const edge = blinkEdgeDisplacement(mesh, samples).max;
        const freeKept = keptOf(free, ring).length;
        // The line's own shape: its simplification at the bound, and the furthest line vertex from that polygon.
        const shape = simplified.map((v) => lined.mesh.points[v]);
        const off = Math.max(...ring.map((v) => Math.min(...shape.map((p, k) => mqPointSegment(lined.mesh.points[v], p, shape[(k + 1) % shape.length])))));
        if (verdictOf(report) !== 'true/pass') probes.push(`accepted/verdict ${verdictOf(report)}`);
        if (kept.length !== ring.length) probes.push(`${kept.length} of ${ring.length} line vertices survive`);
        if (lost.length > 0) probes.push(`${lost.length} line edge(s) are not result edges`);
        if (!(edge <= EPS)) probes.push(`edge displacement ${edge} px, not 0`);
        // The positive half: unprotected, the reduction does take line vertices — so the survival above is the protection's.
        if (!(freeKept < ring.length)) probes.push(`unprotected, ${freeKept} of ${ring.length} line vertices survive — the protection is not what keeps them`);
        if (!(simplified.length < ring.length && off <= EPS)) probes.push(`the line's simplification at ${BLINK_BOUND} px keeps ${simplified.length} of ${ring.length} with the rest ${off} px off it — not fewer at no deviation`);
        detail = `${lined.mesh.points.length} → ${mesh.points.length} vertices, accepted; ${kept.length} of ${ring.length} line vertices and all ${lineEdges.length} line edges kept, edge ${edge.toFixed(6)} px; the line's simplification at ${BLINK_BOUND} px keeps ${simplified.length}, every other line vertex ${off} px off its polygon, so ${ring.length - simplified.length} of the kept vertices hold nothing of the line's shape; unprotected, ${freeKept} of ${ring.length} survive`;
      }
      const held = probes.length === 0;
      say(
        'MQ164_A_LINE_PROTECTED_AS_EDGES_KEEPS_EVERY_VERTEX_IT_HAS_THOUGH_ITS_OWN_SIMPLIFICATION_AT_THE_BOUND_NEEDS_FEWER',
        held,
        probeDetail(held, probes, detail),
        'issue #1326, reading (b): `protectionOf` adds both ends of every protected edge to the protected vertices, so a line kept as a line is kept whole — the all-or-nothing half of the gap rig-parts#160 named, against the hull, which `MQ_BOUNDARY_DEVIATION` lets thin under a bound',
      );
    }

    // --- MQ165: (c) the simplified corners in protect.vertices — the line thins, and nothing but the veto bounds it ---
    {
      const probes: string[] = [];
      const lines: string[] = [];
      const { mesh, report } = reduceBlink('(c) corners', lined.mesh, { vertices: simplified }, BLINK_BOUND);
      if (mesh === null) probes.push(`corners: no mesh — ${mqSayEnd(report.termination)}`);
      else {
        const kept = keptOf(mesh, ring);
        const edge = blinkEdgeDisplacement(mesh, samples).max;
        if (verdictOf(report) !== 'true/pass') probes.push(`corners: accepted/verdict ${verdictOf(report)}`);
        if (!simplified.every((v) => mesh.indexMap[v] !== null)) probes.push('corners: a protected corner was removed');
        if (!(kept.length < ring.length)) probes.push(`corners: ${kept.length} of ${ring.length} line vertices survive — the line did not thin`);
        lines.push(`the ${simplified.length} corners protected: ${kept.length} of ${ring.length} line vertices kept, chain ${chainDeviation(mesh).toFixed(6)} px off the removed ones, edge ${edge.toFixed(6)} px, accepted`);
      }
      // The two-sided half: one corner left out, with the veto at the bound and declared absent. With it the edge stays
      // within the bound; without it the corner goes, the edge leaves the bound and every required row still passes —
      // so what holds the line is the veto, and no row reads the line itself.
      const three = simplified.slice(0, -1);
      const left = simplified[simplified.length - 1];
      const VETO_ABSENT = null;
      const runs = [
        { said: `veto ${BLINK_BOUND} px`, veto: true, out: reduceBlink(`(c) three corners, veto ${BLINK_BOUND}`, lined.mesh, { vertices: three }, BLINK_BOUND) },
        { said: 'veto absent', veto: false, out: reduceBlink('(c) three corners, veto absent', lined.mesh, { vertices: three }, VETO_ABSENT) },
      ];
      for (const { said, veto, out } of runs) {
        if (out.mesh === null) {
          probes.push(`three corners, ${said}: no mesh — ${mqSayEnd(out.report.termination)}`);
          continue;
        }
        const edge = blinkEdgeDisplacement(out.mesh, samples).max;
        const gone = out.mesh.indexMap[left] === null;
        const residual = mqRow(out.report, 'MQ_SKINNING_RESIDUAL');
        if (verdictOf(out.report) !== 'true/pass') probes.push(`three corners, ${said}: accepted/verdict ${verdictOf(out.report)}`);
        if (veto && !(edge <= BLINK_BOUND && residual?.state === 'pass')) probes.push(`three corners, ${said}: edge ${edge} px, ${mqSay(residual)} — not held within ${BLINK_BOUND} by the veto`);
        if (!veto && !(gone && edge > BLINK_BOUND && residual?.state === 'undeclared')) probes.push(`three corners, ${said}: the corner ${gone ? 'removed' : 'kept'}, edge ${edge} px, ${mqSay(residual)} — not over ${BLINK_BOUND} with the veto undeclared, so the claim that only the veto bounds the line is not shown`);
        lines.push(`three corners, ${said}: the fourth ${gone ? 'removed' : 'kept'}, chain ${chainDeviation(out.mesh).toFixed(6)} px, edge ${edge.toFixed(6)} px, ${mqSay(residual)}, accepted ${out.report.candidates[0]?.accepted}`);
      }
      const held = probes.length === 0;
      say(
        'MQ165_A_LINE_THINNED_THROUGH_PROTECT_VERTICES_IS_BOUNDED_BY_NOTHING_BUT_THE_SKINNING_VETO',
        held,
        probeDetail(held, probes, lines.join('; ')),
        'issue #1326, reading (c): protecting the simplified corners is the nearest the API comes to thinning a line under a bound, and it is not one — no row reads the line\'s deviation from itself; rig-parts#160\'s build (iv) is this reading on its ring source',
      );
    }

    // --- MQ166–MQ175 (#1326, stage B): named lines — `lines`, `REDUCE_INPUT_LINE`, `MQ_LINE_DEVIATION` -----------------
    //
    // §11's contract as implemented. The subjects are the blink's lined source (its ring the line, closed) and small
    // lines over the 8 px lattice found by walking its grid — every index below is derived from the fixture's own
    // coordinates and edges, none typed. The rasters are taken once over the blink's art and every call reads them,
    // so a refusal "before any work" is one after which they were never used.
    {
      const lnRasters = artRastersOf(blinkReductionInput(blinkPlate, lattice8.mesh, {}, null).art);
      const lnInput = (source: SourceMesh, protect: Partial<ProtectedFeatures>, maxResidual: number | null, over: Partial<MeshReductionInput> = {}): MeshReductionInput => ({
        ...blinkReductionInput(blinkPlate, source, protect, maxResidual),
        ...over,
      });
      const lnRun = (input: MeshReductionInput, plant: ReductionPlant | null = null, observe: AttemptObserver | null = null): MeshReductionResult =>
        reduceMeshWith(input, lnRasters, stepRastersOf(lnRasters), plant, observe);
      const ringLine = (maxDeviation: number): NamedLine => ({ name: 'lid', vertices: ring, closed: true, maxDeviation });
      const edgeName = (a: number, b: number): string => `${Math.min(a, b)},${Math.max(a, b)}`;
      /** Consecutive kept vertices of a line, by source index, that are not an edge of the result — the test's own reading. */
      const unjoined = (mesh: ReducedMesh, vertices: readonly number[], closed: boolean): string[] => {
        const edges = triangleEdges(mesh.triangles);
        const kept = vertices.filter((v) => mesh.indexMap[v] !== null);
        const out: string[] = [];
        const pairs = closed ? kept.length : kept.length - 1;
        for (let k = 0; k < pairs; k++) {
          const a = kept[k];
          const b = kept[(k + 1) % kept.length];
          if (!edges.has(edgeName(mesh.indexMap[a]!, mesh.indexMap[b]!))) out.push(`${a}–${b}`);
        }
        return out;
      };
      /**
       * The test's own two-sided distance between a kept chain and its source polyline: the furthest removed vertex from
       * the chain, and the chain sampled every `step` px against the polyline — exact on the first half, within `step` on
       * the second.
       */
      const OWN_STEP = 0.05;
      const ownDeviation = (points: ReadonlyArray<MqPt>, vertices: readonly number[], keptOf: (v: number) => boolean, closed: boolean): number => {
        const line = vertices.map((v) => points[v]);
        const kept = vertices.filter(keptOf).map((v) => points[v]);
        const toPoly = (p: MqPt, poly: ReadonlyArray<MqPt>): number => {
          if (poly.length === 1) return Math.hypot(p[0] - poly[0][0], p[1] - poly[0][1]);
          let d = Infinity;
          const pairs = closed ? poly.length : poly.length - 1;
          for (let k = 0; k < pairs; k++) d = Math.min(d, mqPointSegment(p, poly[k], poly[(k + 1) % poly.length]));
          return d;
        };
        let worst = 0;
        for (const p of line) worst = Math.max(worst, toPoly(p, kept));
        const pairs = closed ? kept.length : kept.length - 1;
        for (let k = 0; k < pairs; k++) {
          const a = kept[k];
          const b = kept[(k + 1) % kept.length];
          const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / OWN_STEP));
          for (let m = 0; m <= n; m++) worst = Math.max(worst, toPoly([a[0] + ((b[0] - a[0]) * m) / n, a[1] + ((b[1] - a[1]) * m) / n], line));
        }
        return worst;
      };
      const lineRows = (report: MeshQualityReport): MeasureRow[] => mqRows(report).filter((r) => r.code === 'MQ_LINE_DEVIATION');
      // The 8 px lattice's grid, by its own coordinates and edges.
      const gx = [...new Set(lattice8.mesh.points.map((p) => p[0]))].sort((a, b) => a - b);
      const gy = [...new Set(lattice8.mesh.points.map((p) => p[1]))].sort((a, b) => a - b);
      const gridAt = (i: number, j: number): number => lattice8.mesh.points.findIndex((p) => p[0] === gx[i] && p[1] === gy[j]);
      const latticeEdges = triangleEdges(lattice8.mesh.triangles);
      const joined = (a: number, b: number): boolean => a >= 0 && b >= 0 && latticeEdges.has(edgeName(a, b));
      /** The first column i, 1 ≤ i ≤ the last but one, whose vertex at row j satisfies `ok` — rows above the hole, so every share is the lid's alone. */
      const findColumn = (j: number, ok: (i: number) => boolean): number => {
        for (let i = 1; i + 1 < gx.length; i++) if (gy[j + 1] < hy && ok(i)) return i;
        return -1;
      };
      const lnRefusal = (input: MeshReductionInput): { code: string; message: string; uses: number } | null => {
        const rasters = artRastersOf(input.art);
        try {
          reduceMeshWith(input, rasters, stepRastersOf(rasters));
          return null;
        } catch (err) {
          if (err instanceof MeshReductionError) return { code: err.code, message: err.message, uses: rasters.tally.uses };
          return { code: `(not a MeshReductionError: ${(err as Error).name})`, message: (err as Error).message, uses: rasters.tally.uses };
        }
      };
      const measureRefusal = (input: MeshMeasureInput): { code: string; message: string } | null => {
        try {
          measureMeshQuality(input);
          return null;
        } catch (err) {
          if (err instanceof MeshReductionError) return { code: err.code, message: err.message };
          return { code: `(not a MeshReductionError: ${(err as Error).name})`, message: (err as Error).message };
        }
      };
      const blinkAttachment = blinkReductionInput(blinkPlate, lined.mesh, {}, null).attachment;
      const lineMeasure = (mesh: SourceMesh, extra: Partial<MeshMeasureInput>): MeshMeasureInput =>
        mqInput(blinkPlate, blinkFrame, mesh, { artFit: null, maxBoundaryDeviation: null, regions: [] }, { attachment: blinkAttachment, ...extra });

      // --- MQ166: every malformed line is refused REDUCE_INPUT_LINE by name, before any work, in both operations ---
      {
        const probes: string[] = [];
        const r0 = ring[0];
        const r1 = ring[1];
        const r2 = ring[2];
        const r3 = ring[3];
        const n = lined.mesh.points.length;
        // A source with one more point at a line vertex's position (isolated: no triangle reads it).
        const doubled: SourceMesh = { ...lined.mesh, points: [...lined.mesh.points, [lined.mesh.points[r0][0], lined.mesh.points[r0][1]]], uvs: [...lined.mesh.uvs, lined.mesh.uvs[r0 * 2], lined.mesh.uvs[r0 * 2 + 1]], weights: [...lined.mesh.weights!, lined.mesh.weights![r0]] };
        // A source with the ring's first vertex moved off the block (outside the hull polygon), indices and triangles kept.
        const [bx, by] = BLINK.block;
        const off: SourceMesh = { ...lined.mesh, points: lined.mesh.points.map((p, v): [number, number] => (v === r0 ? [bx / 2, by / 2] : [p[0], p[1]])) };
        // A folded source: the ring's second vertex moved below the hole by half its height, so its edge to the first
        // crosses the bottom side's edge nearest the bottom-left corner — two source edges that meet at no shared vertex.
        const bottomLeft = ring.findIndex((v) => lined.mesh.points[v][0] === hx && lined.mesh.points[v][1] === hy + hh);
        const qLeft = ring[bottomLeft];
        const q = ring[bottomLeft - 1];
        const folded: SourceMesh = { ...lined.mesh, points: lined.mesh.points.map((p, v): [number, number] => (v === r1 ? [p[0], hy + hh + hh / 2] : [p[0], p[1]])) };
        const P = folded.points;
        const cross = (a: MqPt, b: MqPt, c: MqPt): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        const crossesOwn = Math.sign(cross(P[r0], P[r1], P[qLeft])) * Math.sign(cross(P[r0], P[r1], P[q])) < 0 && Math.sign(cross(P[qLeft], P[q], P[r0])) * Math.sign(cross(P[qLeft], P[q], P[r1])) < 0;
        if (!crossesOwn) probes.push('the folded source does not make its two edges cross by the test\'s own orientation test, so the crossing cases test nothing');
        const leftSideDown = [...ring.slice(bottomLeft + 1)].reverse();
        const valid = { name: 'lid', vertices: [r0, r1, r2], closed: false, maxDeviation: 1 };
        type Case = { rule: string; lines: unknown; source?: SourceMesh; expect: string[] };
        const cases: Case[] = [
          { rule: 'a list', lines: null, expect: ['lines is null', 'required a list'] },
          { rule: 'a line object', lines: [7], expect: ['lines[0] is 7'] },
          { rule: 'a non-empty name', lines: [{ ...valid, name: '' }], expect: ['lines[0].name is ""'] },
          { rule: 'closed a boolean', lines: [{ ...valid, closed: 'yes' }], expect: ['lines[0] ("lid").closed is "yes"'] },
          { rule: 'maxDeviation left out', lines: [{ name: 'lid', vertices: [r0, r1], closed: false }], expect: ['lines[0] ("lid").maxDeviation is missing (undefined)', 'no default'] },
          { rule: 'maxDeviation null', lines: [{ ...valid, maxDeviation: null }], expect: ['lines[0] ("lid").maxDeviation is null', 'no declared-absent form'] },
          { rule: 'maxDeviation 0 or more', lines: [{ ...valid, maxDeviation: -1 }], expect: ['lines[0] ("lid").maxDeviation is -1'] },
          { rule: 'maxDeviation finite', lines: [{ ...valid, maxDeviation: Number.NaN }], expect: ['lines[0] ("lid").maxDeviation is NaN'] },
          { rule: 'vertices a list', lines: [{ ...valid, vertices: 'x' }], expect: ['lines[0] ("lid").vertices is "x"'] },
          { rule: 'closed: 3 vertices or more', lines: [{ ...valid, vertices: [r0, r1], closed: true }], expect: ['is closed with 2 vertex(es)', 'at least 3'] },
          { rule: 'open: 2 vertices or more', lines: [{ ...valid, vertices: [r0] }], expect: ['is open with 1 vertex(es)', 'at least 2'] },
          { rule: 'a source vertex', lines: [{ ...valid, vertices: [r0, n] }], expect: [`vertices[1] is ${n}`, `0..${n - 1}`] },
          { rule: 'each vertex once', lines: [{ ...valid, vertices: [r0, r1, r2, r1] }], expect: [`lists vertex ${r1} twice (vertices[1] and vertices[3])`] },
          { rule: 'each pair a source edge', lines: [{ ...valid, vertices: [r0, r2] }], expect: [`the pair ${r0}–${r2} (vertices[0], vertices[1]) is not an edge of a source triangle`] },
          { rule: 'the closing pair a source edge', lines: [{ ...valid, vertices: [r0, r1, r2], closed: true }], expect: [`the pair ${r2}–${r0} (vertices[2], vertices[0])`, 'the last–first pair'] },
          { rule: 'a position no other vertex has', lines: [valid], source: doubled, expect: [`vertex ${r0} at`, `shares its position with source vertex ${n}`] },
          { rule: 'one name per line', lines: [{ ...valid, vertices: [r0, r1] }, { ...valid, vertices: [r2, r3] }], expect: ['lines[1] is named "lid", as lines[0] is'] },
          { rule: 'inside the outline', lines: [{ ...valid, vertices: [r0, r1] }], source: off, expect: [`the segment ${r0}–${r1} leaves the source's outline`] },
          { rule: 'no crossing between lines', lines: [{ ...valid, name: 'a', vertices: [r0, r1] }, { ...valid, name: 'b', vertices: [qLeft, q] }], source: folded, expect: [`lines[0] ("a")'s segment ${r0}–${r1} meets lines[1] ("b")'s segment ${qLeft}–${q} other than at a vertex both list`] },
          { rule: 'no crossing of a line with itself', lines: [{ ...valid, name: 'self', vertices: [r1, r0, ...leftSideDown, qLeft, q] }], source: folded, expect: [`segment ${r1}–${r0} meets its own segment ${qLeft}–${q}`] },
        ];
        const seen: string[] = [];
        for (const c of cases) {
          const input = lnInput(c.source ?? lined.mesh, {}, null, { lines: c.lines as NamedLine[] });
          const got = lnRefusal(input);
          if (got === null) {
            probes.push(`${c.rule}: not refused`);
            continue;
          }
          const missing = c.expect.filter((e) => !got.message.includes(e));
          if (got.code !== 'REDUCE_INPUT_LINE' || missing.length > 0 || !got.message.includes('attachment (no skin)/blink/blink')) probes.push(`${c.rule}: ${got.code} "${got.message.slice(0, 200)}" — missing ${JSON.stringify(missing)}`);
          else if (got.uses !== 0) probes.push(`${c.rule}: refused after the rasters were read ${got.uses} time(s) — not before any work`);
          else seen.push(c.rule);
        }
        // The measurement: the same rule in the same words, and its own two (lines and lineSource together or neither).
        const asReduced = lnRefusal(lnInput(lined.mesh, {}, null, { lines: [{ ...valid, vertices: [r0, r2] }] }));
        const asMeasured = measureRefusal(lineMeasure(lined.mesh, { lines: [{ ...valid, vertices: [r0, r2] }], lineSource: { id: 'lined', mesh: lined.mesh } }));
        if (asReduced === null || asMeasured === null || asReduced.message !== asMeasured.message || asMeasured.code !== 'REDUCE_INPUT_LINE') probes.push(`the measurement refuses the non-edge pair as ${JSON.stringify(asMeasured)}; the reduction as ${JSON.stringify(asReduced)} — not one code in one set of words`);
        const noSource = measureRefusal(lineMeasure(lined.mesh, { lines: [valid] }));
        const noLines = measureRefusal(lineMeasure(lined.mesh, { lineSource: { id: 'lined', mesh: lined.mesh } }));
        if (noSource?.code !== 'REDUCE_INPUT_LINE' || !noSource.message.includes('lineSource is missing (undefined)')) probes.push(`lines without lineSource: ${JSON.stringify(noSource)}`);
        if (noLines?.code !== 'REDUCE_INPUT_LINE' || !noLines.message.includes('lineSource is set and lines is left out')) probes.push(`lineSource without lines: ${JSON.stringify(noLines)}`);
        // The positive controls: the ring, two lines sharing a run, and the measurement with both fields, refused by nothing.
        const okRing = lnRefusal(lnInput(lined.mesh, {}, null, { lines: [ringLine(BLINK_BOUND)] }));
        const p = gridAt(1, 1);
        const x = gridAt(2, 1);
        const sharedRun = lnRefusal(lnInput(lattice8.mesh, {}, null, { lines: [{ ...valid, name: 'one', vertices: [p, x, gridAt(3, 1)] }, { ...valid, name: 'two', vertices: [p, x, gridAt(2, 2)] }] }));
        const okMeasure = measureRefusal(lineMeasure(lined.mesh, { lines: [ringLine(BLINK_BOUND)], lineSource: { id: 'lined', mesh: lined.mesh } }));
        if (okRing !== null || sharedRun !== null || okMeasure !== null) probes.push(`a valid input was refused: ring ${JSON.stringify(okRing)}, a shared run ${JSON.stringify(sharedRun)}, the measurement ${JSON.stringify(okMeasure)}`);
        const held = probes.length === 0;
        say(
          'MQ166_A_MALFORMED_LINE_IS_REFUSED_REDUCE_INPUT_LINE_NAMING_THE_LINE_THE_INDEX_OR_PAIR_AND_THE_RULE_BEFORE_ANY_WORK',
          held,
          probeDetail(held, probes, `${seen.length} of ${cases.length} rules refused REDUCE_INPUT_LINE with the rasters never read (${seen.join('; ')}); the measurement refuses the non-edge pair in the reduction's words and its own two (lines without lineSource, lineSource without lines); the ring, two lines sharing a run, and a measurement with both fields are refused by nothing`),
          'issue #1326, §11: every rule the contract lists refuses by name before any work — a crossing is the caller\'s to list as a shared vertex, never resolved — and the measurement, which already refuses under the REDUCE_ family, refuses the same value in the same words',
        );
      }

      // --- MQ167: the blink's ring thins to its four corners under its own bound, and the row reads the chain ---
      {
        const probes: string[] = [];
        const input = lnInput(lined.mesh, {}, BLINK_BOUND, { lines: [ringLine(BLINK_BOUND)] });
        const out = lnRun(input);
        const planted = lnRun(input, 'line-rows-unread');
        let detail = '';
        if (out.mesh === null || planted.mesh === null) probes.push(`no mesh: ${mqSayEnd(out.report.termination)} / ${mqSayEnd(planted.report.termination)}`);
        else {
          const kept = keptOf(out.mesh, ring);
          const rows = lineRows(out.report);
          const row = rows[0];
          const own = ownDeviation(lined.mesh.points, ring, (v) => out.mesh!.indexMap[v] !== null, true);
          const lost = unjoined(out.mesh, ring, true);
          const isCorner = (v: number): boolean => corners.some((c) => c[0] === lined.mesh.points[v][0] && c[1] === lined.mesh.points[v][1]);
          if (verdictOf(out.report) !== 'true/pass') probes.push(`accepted/verdict ${verdictOf(out.report)}`);
          if (kept.length !== corners.length || !kept.every(isCorner)) probes.push(`${kept.length} of ${ring.length} line vertices kept (${kept.join(', ')}), not the hole's ${corners.length} corners`);
          if (lost.length > 0) probes.push(`kept line vertices not joined by a result edge: ${lost.join(', ')}`);
          if (rows.length !== 1 || row.object.line !== 'lid' || row.object.region !== null || row.unit !== 'px' || row.state !== 'pass' || row.bound?.op !== '<=' || row.bound.value !== BLINK_BOUND) probes.push(`the row: ${JSON.stringify(rows).slice(0, 300)}`);
          else if (!(Math.abs(row.value! - own) <= OWN_STEP + 1e-6 && own <= BLINK_BOUND)) probes.push(`the row reads ${row.value} and the test ${own} px against the bound ${BLINK_BOUND}`);
          // The measurement reads the same row off the result against the source, by position.
          const remeasured = lineRows(measureMeshQuality(lineMeasure(out.mesh, { lines: [ringLine(BLINK_BOUND)], lineSource: { id: 'lined', mesh: lined.mesh } })));
          if (JSON.stringify(remeasured) !== JSON.stringify(rows)) probes.push(`measuring the result reads ${JSON.stringify(remeasured).slice(0, 200)}, not the reduction's row`);
          // The plant: no step reads the row, the chain thins past the bound, and both the reduction's and a measurement's row say so.
          const plantedOwn = ownDeviation(lined.mesh.points, ring, (v) => planted.mesh!.indexMap[v] !== null, true);
          const plantedRow = lineRows(planted.report)[0];
          const plantedMeasured = lineRows(measureMeshQuality(lineMeasure(planted.mesh, { lines: [ringLine(BLINK_BOUND)], lineSource: { id: 'lined', mesh: lined.mesh } })))[0];
          if (!(plantedOwn > BLINK_BOUND)) probes.push(`planted line-rows-unread: the chain reads ${plantedOwn} px, not over ${BLINK_BOUND} — the plant is not seen`);
          if (plantedRow?.state !== 'fail' || planted.report.candidates[0]?.accepted !== false || Math.abs(plantedRow.value! - plantedOwn) > OWN_STEP + 1e-6) probes.push(`planted: the result's row ${mqSay(plantedRow)}, accepted ${planted.report.candidates[0]?.accepted}, the test ${plantedOwn}`);
          if (JSON.stringify(plantedMeasured) !== JSON.stringify(plantedRow)) probes.push('planted: a measurement of the result does not read the reduction\'s row');
          // An open line, measured: the top side from the first corner to the second, against the planted result.
          const topEnd = ring.findIndex((v) => lined.mesh.points[v][0] === hx + hw && lined.mesh.points[v][1] === hy);
          const top = ring.slice(0, topEnd + 1);
          const openRow = lineRows(measureMeshQuality(lineMeasure(planted.mesh, { lines: [{ name: 'top', vertices: top, closed: false, maxDeviation: BLINK_BOUND }], lineSource: { id: 'lined', mesh: lined.mesh } })))[0];
          const openOwn = ownDeviation(lined.mesh.points, top, (v) => planted.mesh!.indexMap[v] !== null, false);
          if (openRow === undefined || openRow.value === null || Math.abs(openRow.value - openOwn) > OWN_STEP + 1e-6) probes.push(`the open top side measured on the planted result: ${mqSay(openRow)}, the test ${openOwn}`);
          detail = `${lined.mesh.points.length} → ${out.mesh.points.length} vertices, accepted; ${ring.length} → ${kept.length} line vertices, the hole's corners, every consecutive pair a result edge; ${mqSay(row)} (the test: ${own.toFixed(6)}), edge ${blinkEdgeDisplacement(out.mesh, samples).max.toFixed(6)} px; a measurement of the result reads the same row; planted line-rows-unread: ${keptOf(planted.mesh, ring).length} kept, the chain ${plantedOwn.toFixed(6)} px, ${mqSay(plantedRow)}, not accepted; the open top side (${top.length} vertices) measured on it reads ${openRow?.value} (the test ${openOwn.toFixed(6)})`;
        }
        const held = probes.length === 0;
        say(
          'MQ167_A_LINE_THINS_UNDER_ITS_OWN_BOUND_TO_THE_HOLES_FOUR_CORNERS_JOINED_BY_RESULT_EDGES_AND_MQ_LINE_DEVIATION_READS_ITS_CHAIN',
          held,
          probeDetail(held, probes, detail),
          'issue #1326, §11: MQ_LINE_DEVIATION is the boundary row\'s exact symmetric Hausdorff distance between the kept chain and the source polyline, one required row per line, and a line vertex leaves only under it — on the blink, at 1 px, 18 → 4, where protect.edges kept 18 (MQ164)',
        );
      }

      // --- MQ168: a removal that would leave two consecutive kept line vertices unjoined is refused by name ---
      {
        const probes: string[] = [];
        // A vee over the lattice: v at row 1, a and c diagonally below it either side, w straight below on the chord a–c —
        // so no triangulation of the hole v leaves can hold a–c while w is kept.
        const i = findColumn(1, (k) => joined(gridAt(k, 1), gridAt(k - 1, 2)) && joined(gridAt(k, 1), gridAt(k + 1, 2)) && gridAt(k, 2) >= 0);
        const v = gridAt(i, 1);
        const a = gridAt(i - 1, 2);
        const c = gridAt(i + 1, 2);
        const w = gridAt(i, 2);
        const vee = [a, v, c];
        const lines: string[] = [];
        if (i === -1) probes.push('no vee found on the lattice');
        else {
          const veeLine: NamedLine = { name: 'vee', vertices: vee, closed: false, maxDeviation: Math.hypot(gx[i + 1] - gx[i - 1], gy[2] - gy[1]) };
          const attempt = (plant: ReductionPlant | null): { kept: boolean; said: string[]; lost: string[] } => {
            const said: string[] = [];
            const out = lnRun(lnInput(lattice8.mesh, { vertices: [w] }, null, { lines: [veeLine] }), plant, (rec) => {
              if (rec.sourceVertices.includes(v)) said.push(rec.refusedBy === null ? 'taken' : rec.refusedBy());
            });
            return { kept: out.mesh?.indexMap[v] !== null && out.mesh !== null, said, lost: out.mesh === null ? ['(no mesh)'] : unjoined(out.mesh, vee, false) };
          };
          const plain = attempt(null);
          const chordless = attempt('line-chord-unconstrained');
          const unchecked = attempt('line-join-unchecked');
          if (!plain.kept || plain.lost.length > 0 || plain.said.length === 0 || !plain.said.every((s) => s.startsWith(`line "vee" (a): the kept line vertices ${a}–${c} on either side of vertex ${v} cannot be joined`))) probes.push(`unplanted: v ${plain.kept ? 'kept' : 'removed'}, unjoined ${plain.lost.join(', ')}, refused as ${JSON.stringify(plain.said.slice(0, 1))}`);
          if (!chordless.kept || chordless.said.length === 0 || !chordless.said.every((s) => s.startsWith(`line "vee" (a): the consecutive kept line vertices ${a}–${c} are no longer joined by an edge`))) probes.push(`planted line-chord-unconstrained (the hole ear-clipped whole): v ${chordless.kept ? 'kept' : 'removed'}, refused as ${JSON.stringify(chordless.said.slice(0, 1))} — the check after the structure does not name it`);
          if (unchecked.kept || unchecked.lost.length === 0) probes.push(`planted line-join-unchecked: v ${unchecked.kept ? 'kept' : 'removed'}, unjoined ${JSON.stringify(unchecked.lost)} — the plant is not seen`);
          lines.push(`the vee ${a}–${v}–${c} over w ${w} (protected): v kept, refused ${plain.said.length} time(s) as "${plain.said[0]?.slice(0, 120)}"; with the hole ear-clipped whole, refused by the edge check as "${chordless.said[0]?.slice(0, 90)}"; with neither, v removed and ${unchecked.lost.join(', ')} left unjoined`);
        }
        const held = probes.length === 0;
        say(
          'MQ168_A_STEP_THAT_WOULD_LEAVE_TWO_CONSECUTIVE_KEPT_LINE_VERTICES_UNJOINED_IS_REFUSED_BY_NAME',
          held,
          probeDetail(held, probes, lines.join('; ')),
          'issue #1326, §11: consecutive kept line vertices are result edges — the hole a line vertex leaves is cut along its chord, refused by name when the chord is not a diagonal of it, and the edge check after the structure names what that misses, as protect (a) does',
        );
      }

      // --- MQ169: line runs under the boundaryRuns opt-in — one step each, kind 'line-run'; none without the opt-in ---
      {
        const probes: string[] = [];
        const maxVertices = 4;
        const withRuns = lnInput(lined.mesh, {}, BLINK_BOUND, { lines: [ringLine(BLINK_BOUND)], boundaryRuns: { maxVertices } });
        const without = lnInput(lined.mesh, {}, BLINK_BOUND, { lines: [ringLine(BLINK_BOUND)] });
        const ops = (r: MeshReductionResult): AcceptedOperation[] => r.report.candidates[0]?.changes?.acceptedAt ?? [];
        const runs = lnRun(withRuns);
        const singles = lnRun(without);
        const lineRuns = ops(runs).filter((o) => o.kind === 'line-run');
        const position = new Map(ring.map((v, k) => [v, k]));
        let detail = '';
        if (runs.mesh === null || singles.mesh === null) probes.push('no mesh');
        else {
          if (lineRuns.length === 0) probes.push('no line run was accepted');
          for (const o of lineRuns) {
            const at = o.sourceVertices.map((v) => position.get(v));
            const inOrder = at.every((k, m) => k !== undefined && (m === 0 || (k - at[m - 1]! + ring.length) % ring.length >= 1));
            if (o.count !== o.sourceVertices.length || o.count < 2 || o.count > maxVertices || !inOrder || !o.sourceVertices.every((v) => runs.mesh!.indexMap[v] === null)) probes.push(`line run ${JSON.stringify(o)}: count, listed order or removal wrong`);
          }
          if (unjoined(runs.mesh, ring, true).length > 0 || lineRows(runs.report)[0]?.state !== 'pass') probes.push(`with runs: unjoined ${unjoined(runs.mesh, ring, true).join(', ')}, ${mqSay(lineRows(runs.report)[0])}`);
          if (ops(singles).some((o) => o.kind === 'line-run' || o.count !== 1)) probes.push('without the opt-in an operation is not a single removal');
          const split = lnRun(withRuns, 'run-split-per-vertex');
          if (!ops(split).every((o) => o.kind !== 'line-run')) probes.push('planted run-split-per-vertex: a line-run entry survived');
          else if (ops(split).length === ops(runs).length) probes.push('planted run-split-per-vertex: acceptedAt has as many entries as the unplanted run — the split is not seen');
          const leaked = lnRun(without, 'runs-without-opt-in');
          if (!ops(leaked).some((o) => o.kind === 'line-run')) probes.push('planted runs-without-opt-in: no line run tried without the opt-in — the plant is not seen');
          detail = `maxVertices ${maxVertices}: ${lineRuns.length} line run(s) accepted (${lineRuns.map((o) => `${o.count} at step ${o.step}`).join(', ')}), every one counted once, its vertices removed in listed order; ${runs.mesh.points.length} vertices, ${keptOf(runs.mesh, ring).length} line vertices kept and joined, ${mqSay(lineRows(runs.report)[0])}; without the opt-in ${ops(singles).length} single removals and no run (${singles.mesh.points.length} vertices); planted: split per vertex ${ops(split).length} entries, runs without the opt-in ${ops(leaked).filter((o) => o.kind === 'line-run').length} line run(s)`;
        }
        const held = probes.length === 0;
        say(
          'MQ169_LINE_RUNS_UNDER_THE_BOUNDARY_RUNS_OPT_IN_ARE_ONE_STEP_EACH_KIND_LINE_RUN_AND_NONE_IS_TRIED_WITHOUT_IT',
          held,
          probeDetail(held, probes, detail),
          'issue #1326, §11: a run of consecutive kept line vertices replaced by one chord is one step under the existing boundaryRuns opt-in — the setting is the longest chord a pass tries, not a property of the outline — and counted once in acceptedAt',
        );
      }

      // --- MQ170: the Delaunay post-pass flips no line edge ---
      {
        const probes: string[] = [];
        // A straight line along row 1 through a vertex with only its four axis neighbours: removing it leaves a diamond
        // cut by the line's chord, an edge the Delaunay criterion would flip (the angles opposite it sum past π).
        const i = findColumn(1, (k) => !joined(gridAt(k, 1), gridAt(k - 1, 0)) && !joined(gridAt(k, 1), gridAt(k + 1, 0)) && !joined(gridAt(k, 1), gridAt(k - 1, 2)) && !joined(gridAt(k, 1), gridAt(k + 1, 2)));
        const a = gridAt(i - 1, 1);
        const v = gridAt(i, 1);
        const c = gridAt(i + 1, 1);
        const up = lattice8.mesh.points[gridAt(i, 0)];
        const down = lattice8.mesh.points[gridAt(i, 2)];
        const pa = lattice8.mesh.points[a];
        const pc = lattice8.mesh.points[c];
        const angle = (o: MqPt): number => Math.abs(Math.atan2(pa[1] - o[1], pa[0] - o[0]) - Math.atan2(pc[1] - o[1], pc[0] - o[0]));
        const sum = angle(up) + angle(down);
        const others = lattice8.mesh.points.map((_, k) => k).filter((k) => k !== v);
        const rowLine: NamedLine = { name: 'row', vertices: [a, v, c], closed: false, maxDeviation: BLINK_BOUND };
        const pass = (r: MeshReductionResult): Retriangulation | undefined => r.report.candidates[0]?.changes?.retriangulation;
        const withLine = lnRun(lnInput(lattice8.mesh, { vertices: others }, null, { lines: [rowLine], retriangulate: 'delaunay' }));
        const noLine = lnRun(lnInput(lattice8.mesh, { vertices: others }, null, { retriangulate: 'delaunay' }));
        const planted = lnRun(lnInput(lattice8.mesh, { vertices: others }, null, { lines: [rowLine], retriangulate: 'delaunay' }), 'line-flips-unguarded');
        const ringRun = lnRun(lnInput(lined.mesh, {}, BLINK_BOUND, { lines: [ringLine(BLINK_BOUND)], retriangulate: 'delaunay' }));
        const lostOf = (r: MeshReductionResult, vs: readonly number[], closed: boolean): string[] => (r.mesh === null ? ['(no mesh)'] : unjoined(r.mesh, vs, closed));
        if (i === -1 || !(sum > Math.PI)) probes.push(`no straight line over a four-neighbour vertex whose chord is not locally Delaunay (column ${i}, opposite angles ${sum})`);
        if (withLine.mesh?.indexMap[v] !== null || lostOf(withLine, [a, v, c], false).length > 0 || pass(withLine)?.taken !== true) probes.push(`with the line: v ${withLine.mesh?.indexMap[v] === null ? 'removed' : 'kept'}, unjoined ${lostOf(withLine, [a, v, c], false).join(', ')}, the pass ${JSON.stringify(pass(withLine))?.slice(0, 80)}`);
        if (!(noLine.mesh?.indexMap[v] === null && lostOf(noLine, [a, v, c], false).length > 0)) probes.push('without the line the pass keeps the chord, so it is not an edge the pass would flip — the control shows nothing');
        if (lostOf(planted, [a, v, c], false).length === 0) probes.push('planted line-flips-unguarded: the chord survives — the plant is not seen');
        if (lostOf(ringRun, ring, true).length > 0 || pass(ringRun)?.taken !== true) probes.push(`the blink's ring under the pass: unjoined ${lostOf(ringRun, ring, true).join(', ')}, ${JSON.stringify(pass(ringRun))?.slice(0, 80)}`);
        const held = probes.length === 0;
        say(
          'MQ170_THE_DELAUNAY_POST_PASS_FLIPS_NO_LINE_EDGE',
          held,
          probeDetail(
            held,
            probes,
            `the line ${a}–${v}–${c} thinned to its chord (opposite angles ${((sum * 180) / Math.PI).toFixed(3)}°): with the line the pass flips ${pass(withLine)?.flips} and the chord stays; without it, and planted line-flips-unguarded, the pass flips ${pass(noLine)?.flips} / ${pass(planted)?.flips} and the chord is lost; the blink's ring under the pass: ${pass(ringRun)?.flips} flip(s), every kept line edge kept`,
          ),
          'issue #1326, §11: the post-pass holds every edge between consecutive kept line vertices as it holds a protected edge',
        );
      }

      // --- MQ171: a vertex two lines list — a crossing or a shared run's end — is kept ---
      {
        const probes: string[] = [];
        // The run's end: lines one and two share p–x and part at x, one straight on to q, two down to r, whose chord p–r is
        // a lattice edge — so x is removable unless the shared vertex is kept.
        const i = findColumn(1, (k) => joined(gridAt(k - 1, 1), gridAt(k, 2)) && !joined(gridAt(k, 1), gridAt(k - 1, 2)) && !joined(gridAt(k, 1), gridAt(k + 1, 2)));
        const p = gridAt(i - 1, 1);
        const x = gridAt(i, 1);
        const q = gridAt(i + 1, 1);
        const r = gridAt(i, 2);
        const loose = Math.hypot(gx[i + 1] - gx[i - 1], gy[2] - gy[0]);
        const runEnd: NamedLine[] = [
          { name: 'one', vertices: [p, x, q], closed: false, maxDeviation: loose },
          { name: 'two', vertices: [p, x, r], closed: false, maxDeviation: loose },
        ];
        // The crossing: a horizontal and a vertical line through one vertex two columns on.
        const k = i + 2;
        const xc = gridAt(k, 1);
        const crossing: NamedLine[] = [
          { name: 'across', vertices: [gridAt(k - 1, 1), xc, gridAt(k + 1, 1)], closed: false, maxDeviation: loose },
          { name: 'along', vertices: [gridAt(k, 0), xc, gridAt(k, 2)], closed: false, maxDeviation: loose },
        ];
        const keptAt = (lines: NamedLine[], at: number, plant: ReductionPlant | null): { kept: boolean; lost: string[] } => {
          const out = lnRun(lnInput(lattice8.mesh, {}, null, { lines }), plant);
          return { kept: out.mesh !== null && out.mesh.indexMap[at] !== null, lost: out.mesh === null ? ['(no mesh)'] : lines.flatMap((l) => unjoined(out.mesh!, l.vertices, l.closed)) };
        };
        const run = keptAt(runEnd, x, null);
        const runPlanted = keptAt(runEnd, x, 'line-crossings-unkept');
        const cross = keptAt(crossing, xc, null);
        const crossPlanted = keptAt(crossing, xc, 'line-crossings-unkept');
        if (i === -1 || xc < 0) probes.push('no run end or crossing found on the lattice');
        if (!run.kept || run.lost.length > 0) probes.push(`the run's end: x ${run.kept ? 'kept' : 'removed'}, unjoined ${run.lost.join(', ')}`);
        if (!cross.kept || cross.lost.length > 0) probes.push(`the crossing: ${cross.kept ? 'kept' : 'removed'}, unjoined ${cross.lost.join(', ')}`);
        if (runPlanted.kept) probes.push('planted line-crossings-unkept: the run\'s end is still kept — the plant is not seen');
        const held = probes.length === 0;
        say(
          'MQ171_A_VERTEX_TWO_LINES_LIST_A_CROSSING_OR_A_SHARED_RUNS_END_IS_KEPT',
          held,
          probeDetail(
            held,
            probes,
            `the run's end ${x} (lines one and two share ${p}–${x}) kept, both chains joined; the crossing ${xc} kept; planted line-crossings-unkept: the run's end ${runPlanted.kept ? 'kept' : 'removed'} (each line's chord through it is an edge the hole can hold), the crossing ${crossPlanted.kept ? 'kept' : 'removed'} (two chords that cross cannot both be edges, so its own chords keep it whatever is protected)`,
          ),
          'issue #1326, §11: a vertex two lines list is where their chains meet — removing it would make them disagree about where — so it is kept rather than resolved',
        );
      }

      // --- MQ172: a line vertex on the hull obeys the stricter of the two rules; protect.hull keeps it outright ---
      {
        const probes: string[] = [];
        // v on the hull's top side, c its hull neighbour, a diagonally inside: v's line deviation is its distance from a–c.
        const i = findColumn(0, (k) => joined(gridAt(k, 0), gridAt(k - 1, 1)) && joined(gridAt(k, 0), gridAt(k + 1, 0)) && gridAt(k, 0) < lattice8.mesh.hull);
        const v = gridAt(i, 0);
        const a = gridAt(i - 1, 1);
        const c = gridAt(i + 1, 0);
        const dev = mqPointSegment(lattice8.mesh.points[v], lattice8.mesh.points[a], lattice8.mesh.points[c]);
        const attempt = (bound: number | null, protect: Partial<ProtectedFeatures>, plant: ReductionPlant | null): { removed: boolean; said: string[]; lost: string[] } => {
          const said: string[] = [];
          const lines = bound === null ? {} : { lines: [{ name: 'rim', vertices: [a, v, c], closed: false, maxDeviation: bound }] };
          const out = lnRun(lnInput(lattice8.mesh, protect, null, lines), plant, (rec) => {
            if (rec.sourceVertices.includes(v)) said.push(rec.refusedBy === null ? 'taken' : rec.refusedBy());
          });
          return { removed: out.mesh !== null && out.mesh.indexMap[v] === null, said, lost: out.mesh === null ? ['(no mesh)'] : unjoined(out.mesh, [a, v, c], false) };
        };
        const free = attempt(null, {}, null);
        const tight = attempt(dev / 2, {}, null);
        const room = attempt(dev * 2, {}, null);
        const hull = attempt(dev * 2, { hull: true }, null);
        const plantedTight = attempt(dev / 2, {}, 'line-rows-unread');
        if (i === -1) probes.push('no hull vertex with a diagonal line found');
        if (!free.removed) probes.push('without the line the hull vertex is kept, so the boundary row alone does not let it go — the control shows nothing');
        if (tight.removed || tight.said.length === 0 || !tight.said.every((s) => s.startsWith('MQ_LINE_DEVIATION[line rim]'))) probes.push(`the line's bound under v's deviation: v ${tight.removed ? 'removed' : 'kept'}, refused as ${JSON.stringify(tight.said.slice(0, 1))}`);
        if (!room.removed || room.lost.length > 0) probes.push(`the line's bound over v's deviation: v ${room.removed ? 'removed' : 'kept'}, unjoined ${room.lost.join(', ')}`);
        if (hull.removed || hull.said.length > 0) probes.push(`protect.hull: v ${hull.removed ? 'removed' : 'kept'}, ${hull.said.length} attempt(s) on it`);
        if (!plantedTight.removed) probes.push('planted line-rows-unread: v still kept under the tight bound — the plant is not seen');
        const held = probes.length === 0;
        say(
          'MQ172_A_LINE_VERTEX_ON_THE_HULL_LEAVES_ONLY_WHEN_BOTH_ROWS_HOLD_AND_PROTECT_HULL_KEEPS_IT_OUTRIGHT',
          held,
          probeDetail(
            held,
            probes,
            `hull vertex ${v} on the line ${a}–${v}–${c}, ${dev.toFixed(6)} px from its chord: no line — removed (the boundary row passes it); the line at ${(dev / 2).toFixed(6)} — kept, refused as "${tight.said[0]?.slice(0, 80)}"; at ${(dev * 2).toFixed(6)} — removed, the chord a result edge; protect.hull — kept, never attempted; planted line-rows-unread at the tight bound — ${plantedTight.removed ? 'removed' : 'kept'}`,
          ),
          'issue #1326, §11: a vertex on both the hull and a line is held by both rows and both chains — the stricter wins — and protect.hull keeps it outright',
        );
      }

      // --- MQ173: lines that touch no step leave every byte as the call without them ---
      {
        const probes: string[] = [];
        const ringEdges = ring.map((v, k): [number, number] => [v, ring[(k + 1) % ring.length]]);
        const withoutLines = (text: string): string => {
          const doc = JSON.parse(text) as { effective: Record<string, unknown>; candidates: Array<{ geometry: { rows: Array<{ code: string; state: string }>; summary: Record<string, number> } | null }> };
          delete doc.effective.lines;
          delete doc.effective.lineSource;
          for (const c of doc.candidates) {
            if (c.geometry === null) continue;
            c.geometry.rows = c.geometry.rows.filter((r) => r.code !== 'MQ_LINE_DEVIATION');
            const s = c.geometry.summary;
            for (const k of Object.keys(s)) s[k] = 0;
            for (const r of c.geometry.rows) {
              if (r.state === 'pass') s.pass++;
              else if (r.state === 'fail') s.fail++;
              else if (r.state === 'undeclared') s.undeclared++;
              else if (r.state === 'refused') s.refused++;
              else s.notMeasurable++;
            }
            s.measured = s.pass + s.fail;
          }
          return JSON.stringify(doc);
        };
        // The line held whole by protect.edges in both calls — so no line vertex is ever a candidate — under every opt-in a line reads.
        const base = lnInput(lined.mesh, { edges: ringEdges }, BLINK_BOUND, { boundaryRuns: { maxVertices: 4 }, retriangulate: 'delaunay' });
        const lined_ = { ...base, lines: [ringLine(BLINK_BOUND)] };
        const plain = lnRun(base);
        const declared = lnRun(lined_);
        const sameMesh = JSON.stringify(plain.mesh) === JSON.stringify(declared.mesh);
        const sameReport = withoutLines(writeMeshQualityReport(plain.report)) === withoutLines(writeMeshQualityReport(declared.report));
        if (!sameMesh || !sameReport) probes.push(`the reduction with the line declared and held whole: mesh ${sameMesh ? 'identical' : 'differs'}, report without its line row and echo ${sameReport ? 'identical' : 'differs'}`);
        if (lineRows(declared.report).length !== 1 || (declared.report.effective.lines?.length ?? 0) !== 1) probes.push('the declared call carries no line row or no echo, so the identity compared nothing it adds');
        // The measurement: the same mesh with and without the line.
        const m0 = writeMeshQualityReport(measureMeshQuality(lineMeasure(lined.mesh, {})));
        const m1 = writeMeshQualityReport(measureMeshQuality(lineMeasure(lined.mesh, { lines: [ringLine(BLINK_BOUND)], lineSource: { id: 'lined', mesh: lined.mesh } })));
        if (withoutLines(m0) !== withoutLines(m1) || m0 === m1) probes.push(`the measurement with the line: ${withoutLines(m0) === withoutLines(m1) ? 'the same without the row, and nothing added' : 'differs beyond the row and the echo'}`);
        const leaked = lnRun(lined_, 'line-sweep-counts-steps');
        if (withoutLines(writeMeshQualityReport(leaked.report)) === withoutLines(writeMeshQualityReport(plain.report))) probes.push('planted line-sweep-counts-steps: the report is still the call\'s without the line — the comparison does not see a line path that leaves a trace');
        const held = probes.length === 0;
        say(
          'MQ173_A_LINE_NO_STEP_TOUCHES_LEAVES_THE_MESH_AND_EVERY_REPORT_BYTE_BUT_ITS_ROW_AND_ECHO_AS_THE_CALL_WITHOUT_IT',
          held,
          probeDetail(held, probes, `the blink's ring held whole by protect.edges, under boundaryRuns and the post-pass: with the line declared the mesh is identical and the report differs by its one row and its echo only (${writeMeshQualityReport(declared.report).length - writeMeshQualityReport(plain.report).length} bytes); a measurement likewise; planted line-sweep-counts-steps: caught`),
          'issue #1326: left out, `lines` is the call it was — measured byte for byte against main on the recorded inputs out of suite (docs/MESH_REDUCTION.md §11); in suite, the line machinery is held to leave no trace on a step it does not touch',
        );
      }

      // --- MQ174: a replay with lines is the full run's prefix, byte for byte ---
      {
        const probes: string[] = [];
        const input = (over: Partial<MeshReductionInput> = {}): MeshReductionInput => lnInput(lined.mesh, {}, BLINK_BOUND, { lines: [ringLine(BLINK_BOUND)], boundaryRuns: { maxVertices: 4 }, ...over });
        const full = lnRun(input());
        const ops = full.report.candidates[0]?.changes?.acceptedAt ?? [];
        const lineRunAt = ops.map((o, k) => (o.kind === 'line-run' ? k + 1 : 0)).filter((k) => k > 0);
        const sample = [...new Set([1, 2, ...lineRunAt, ...lineRunAt.map((k) => k + 1), ops.length])].filter((k) => k >= 1 && k <= ops.length).sort((x, y) => x - y);
        const replayAll = (plant: ReductionPlant | null): string[] => {
          const parted: string[] = [];
          for (const k of sample) {
            if (parted.length > 0) break;
            const r = lnRun(input({ stopAfterAccepted: k }), plant);
            const cut = lnRun(input({ budget: { maxCandidates: ops[k - 1].step } }));
            const t = r.report.termination;
            if (JSON.stringify(r.mesh) !== JSON.stringify(cut.mesh)) parted.push(`step ${k}: the replayed mesh is not the budget cut's`);
            else if (t?.reason !== 'replayed-to-accepted-step' || t.acceptedSteps !== k) parted.push(`step ${k}: termination ${JSON.stringify(t)}`);
            else if (JSON.stringify(r.report.candidates[0]?.changes?.acceptedAt) !== JSON.stringify(ops.slice(0, k))) parted.push(`step ${k}: acceptedAt is not the full run's first ${k}`);
          }
          return parted;
        };
        if (lineRunAt.length === 0) probes.push('the full run took no line run, so the replay crosses none');
        probes.push(...replayAll(null));
        const early = replayAll('stop-one-early');
        if (early.length === 0) probes.push('planted stop-one-early: every sampled replay still matched — the comparison does not see a stop on the wrong step');
        const held = probes.length === 0;
        say(
          'MQ174_A_REPLAY_WITH_LINES_IS_THE_FULL_RUNS_PREFIX_BYTE_FOR_BYTE_ACROSS_LINE_RUNS',
          held,
          probeDetail(held, probes, `the blink's ring under boundaryRuns: ${ops.length} accepted operations, line runs at k = ${lineRunAt.join(', ')}; stopAfterAccepted k is the budget cut at acceptedAt[k − 1] with the full run's first k entries at k = ${sample.join(', ')}; planted stop-one-early: ${early[0]?.slice(0, 80)}`),
          'issue #1326: a line run is one accepted operation and one unit of stopAfterAccepted, so the replay promise (#1268) holds across it',
        );
      }

      // --- MQ175: the line rows read before the structure decide nothing the full path would not ---
      {
        const probes: string[] = [];
        const bytesOf = (r: MeshReductionResult): string => `${JSON.stringify(r.mesh)}\n${writeMeshQualityReport(r.report)}`;
        const hullI = findColumn(0, (k) => joined(gridAt(k, 0), gridAt(k - 1, 1)) && joined(gridAt(k, 0), gridAt(k + 1, 0)) && gridAt(k, 0) < lattice8.mesh.hull);
        const subjects: Array<[string, MeshReductionInput]> = [
          ['the ring at 1 px', lnInput(lined.mesh, {}, BLINK_BOUND, { lines: [ringLine(BLINK_BOUND)] })],
          ['the ring at 1 px, runs', lnInput(lined.mesh, {}, BLINK_BOUND, { lines: [ringLine(BLINK_BOUND)], boundaryRuns: { maxVertices: 4 } })],
          ['the ring at 0.5 px, veto absent', lnInput(lined.mesh, {}, null, { lines: [ringLine(BLINK_BOUND / 2)] })],
          ['a hull vertex on a line, its bound under its deviation', lnInput(lattice8.mesh, {}, null, { lines: [{ name: 'rim', vertices: [gridAt(hullI - 1, 1), gridAt(hullI, 0), gridAt(hullI + 1, 0)], closed: false, maxDeviation: BLINK_BOUND }] })],
        ];
        let early = 0;
        const caught: string[] = [];
        for (const [label, input] of subjects) {
          let own: string;
          try {
            own = bytesOf(lnRun(input, null, (rec) => {
              if (rec.decidedByFloor && rec.refusedBy !== null && rec.refusedBy().startsWith('MQ_LINE_DEVIATION')) early++;
            }));
          } catch (err) {
            probes.push(`${label}: reading an early refusal threw — ${(err as Error).message.slice(0, 120)}`);
            continue;
          }
          if (own !== bytesOf(lnRun(input, 'measure-every-candidate'))) probes.push(`${label}: the run that reads the line rows first differs from the one that measures every candidate`);
          try {
            caught.push(`${label}: ${bytesOf(lnRun(input, 'line-early-short')) === own ? 'the same bytes' : 'bytes differ'}`);
          } catch (err) {
            caught.push(`${label}: threw — ${(err as Error).message.slice(0, 80)}`);
          }
        }
        if (early === 0) probes.push('no attempt was decided by a line row before the structure, so the identity compared nothing it changed');
        if (caught.every((c) => c.endsWith('the same bytes'))) probes.push(`the plant — the early reading half a pixel short of the bound — wrote the same bytes on every subject (${caught.join('; ')})`);
        const held = probes.length === 0;
        say(
          'MQ175_CONTROL_THE_LINE_ROWS_READ_BEFORE_THE_STRUCTURE_REFUSE_ONLY_WHAT_THE_FULL_PATH_REFUSES_AND_CHANGE_NO_BYTE',
          held,
          probeDetail(held, probes, `${subjects.length} subjects byte-identical with the early reading and with every candidate measured; ${early} attempt(s) refused by a line row before any structure, each named as the full path names it; the plant: ${caught.join('; ')}`),
          'issue #1326, §11\'s floor clause: a line row reads only the line vertices\' positions, which an attempt fixes before anything is built, so it is read whole there rather than bounded — the extension of the deviation floor is the row itself, held verdict-identical here',
        );
      }

      // --- MQ176–MQ177 (#1374): `explainKept` — what refused each kept source vertex in the last removal pass ------------
      //
      // The oracle is the attempt observer over the same run: the single removals of the highest pass it saw, each read
      // in the state it was tried in. The block is held to it vertex for vertex — the refusal's text equal, the reason the
      // test's own reading of that text (before its first colon, a row's `[object]` and a line's name dropped) — and its
      // rows to the test's own tally of the list. With the field left out the report and the mesh are the call's as they
      // were; with it set they differ by the echo and the block alone. Every subject is the blink's lined source or the
      // 8 px lattice, under bounds the suite already reads; none of the figures below is typed.
      {
        type KeptSeen = { pass: number; vertex: number; text: string | null };
        const UNREACHED = ['protected', 'budget-exhausted', 'replayed-to-accepted-step', 'no-removal-pass'];
        const ownReason = (text: string): string => (text.startsWith('line "') ? 'line' : text.slice(0, text.indexOf(':')).replace(/\[.*\]$/, ''));
        const keptRun = (input: MeshReductionInput, explain: 'by-row' | 'by-vertex', plant: ReductionPlant | null): { run: MeshReductionResult; seen: KeptSeen[] } => {
          const seen: KeptSeen[] = [];
          const run = lnRun({ ...input, explainKept: explain }, plant, (rec) => {
            if (rec.kind === 'removal') seen.push({ pass: rec.pass, vertex: rec.sourceVertices[0], text: rec.refusedBy === null ? null : rec.refusedBy() });
          });
          return { run, seen };
        };
        /** The block held to the observer and to the test's own tally; each disagreement named by vertex or row. */
        const keptAgainstObserver = (label: string, source: SourceMesh, run: MeshReductionResult, seen: KeptSeen[], expectUnreached: string | null): { faults: string[]; compared: number; reasons: Set<string>; boundary: number; interior: number } => {
          const faults: string[] = [];
          const reasons = new Set<string>();
          let compared = 0;
          let boundary = 0;
          let interior = 0;
          const kept = run.report.candidates[0]?.changes?.kept;
          const mesh = run.mesh;
          if (kept === undefined || mesh === null) return { faults: [`${label}: no kept block (${mqSayEnd(run.report.termination)})`], compared, reasons, boundary, interior };
          const list = kept.vertices ?? [];
          const keptSource = mesh.indexMap.map((r, v) => (r === null ? -1 : v)).filter((v) => v >= 0);
          if (JSON.stringify(list.map((k) => k.vertex)) !== JSON.stringify(keptSource)) faults.push(`${label}: the list names ${list.length} vertices, the mesh keeps ${keptSource.length} source vertices — not the same, in ascending order`);
          const last = seen.length === 0 ? null : Math.max(...seen.map((s) => s.pass));
          const final = new Map(seen.filter((s) => s.pass === last).map((s) => [s.vertex, s.text]));
          if (expectUnreached === null) {
            if (kept.pass !== last) faults.push(`${label}: the block reads pass ${kept.pass}, the observer's last is ${last}`);
            for (const [v, text] of final) if (text === null) faults.push(`${label}: the observer saw vertex ${v} taken in pass ${last}, so that pass took something`);
          } else if (kept.pass !== null) faults.push(`${label}: the block reads pass ${kept.pass} on a run that ended ${expectUnreached}`);
          for (const k of list) {
            if (k.boundary !== k.vertex < source.hull) faults.push(`${label}: vertex ${k.vertex} reads boundary ${k.boundary} against the source hull of ${source.hull}`);
            if (k.boundary) boundary++;
            else interior++;
            reasons.add(k.reason);
            if (expectUnreached !== null) {
              if (k.reason !== 'protected' && k.reason !== expectUnreached) faults.push(`${label}: vertex ${k.vertex} reads ${k.reason}, required ${expectUnreached}`);
              continue;
            }
            const text = final.get(k.vertex);
            if (text === undefined) {
              if (k.reason !== 'protected' || k.refusal !== null) faults.push(`${label}: vertex ${k.vertex} was not attempted in pass ${last}, yet reads ${k.reason}${k.refusal === null ? '' : ` "${k.refusal.slice(0, 60)}"`}`);
              continue;
            }
            compared++;
            if (text === null) continue;
            if (k.reason !== ownReason(text)) faults.push(`${label}: vertex ${k.vertex} — the block names ${k.reason}, the observer read ${ownReason(text)} ("${text.slice(0, 60)}")`);
            else if (k.refusal !== text) faults.push(`${label}: vertex ${k.vertex} — the block's refusal "${(k.refusal ?? 'null').slice(0, 60)}" is not the observer's "${text.slice(0, 60)}"`);
          }
          if (expectUnreached === null) for (const v of final.keys()) if (!list.some((k) => k.vertex === v)) faults.push(`${label}: the observer saw vertex ${v} refused in pass ${last}; the block does not list it`);
          const own = new Map<string, { boundary: number; interior: number }>();
          for (const k of list) {
            const row = own.get(k.reason) ?? { boundary: 0, interior: 0 };
            if (k.boundary) row.boundary++;
            else row.interior++;
            own.set(k.reason, row);
          }
          const ownRows = [...own.keys()].sort().map((reason) => ({ reason, ...own.get(reason)! }));
          if (JSON.stringify(ownRows) !== JSON.stringify(kept.rows)) faults.push(`${label}: rows ${JSON.stringify(kept.rows)} against the list's own tally ${JSON.stringify(ownRows)}`);
          return { faults, compared, reasons, boundary, interior };
        };
        const ringInput = lnInput(lined.mesh, {}, BLINK_BOUND, { lines: [ringLine(BLINK_BOUND)] });
        const noRemovalBase = lnInput(lined.mesh, {}, null);
        const subjects: Array<[string, MeshReductionInput, string | null]> = [
          ['the ring at 1 px', ringInput, null],
          ['the ring at 1 px, runs, load order, delaunay', { ...ringInput, boundaryRuns: { maxVertices: 4 }, removalOrder: 'deformation-load', retriangulate: 'delaunay' }, null],
          ['the ring at 0.5 px, veto absent', lnInput(lined.mesh, {}, null, { lines: [ringLine(BLINK_BOUND / 2)] }), null],
          ['the lined source, the veto', lnInput(lined.mesh, {}, BLINK_BOUND), null],
          ['the 8 px lattice, the veto, protect.hull', lnInput(lattice8.mesh, { hull: true }, BLINK_BOUND), null],
          ['the ring, a budget of 5', { ...ringInput, budget: { maxCandidates: 5 } }, 'budget-exhausted'],
          ['the ring, replayed to step 1', { ...ringInput, stopAfterAccepted: 1 }, 'replayed-to-accepted-step'],
          ['the lined source, minAngle 59°', { ...noRemovalBase, targets: { ...noRemovalBase.targets, minAngle: 59 } }, 'no-removal-pass'],
        ];
        const stripped = (r: MeshReductionResult): string => {
          const c = r.report.candidates[0];
          const report: MeshQualityReport = {
            ...r.report,
            effective: { ...r.report.effective, explainKept: undefined },
            candidates: c === undefined || c.changes === undefined ? r.report.candidates : [{ ...c, changes: { ...c.changes, kept: undefined } }],
          };
          return `${JSON.stringify(r.mesh)}\n${writeMeshQualityReport(report)}`;
        };
        const bytesOff = (r: MeshReductionResult): string => `${JSON.stringify(r.mesh)}\n${writeMeshQualityReport(r.report)}`;
        {
          const probes: string[] = [];
          const lines: string[] = [];
          let compared = 0;
          const reasons = new Set<string>();
          let boundary = 0;
          let interior = 0;
          for (const [label, input, unreached] of subjects) {
            const off = lnRun(input);
            const offText = bytesOff(off);
            if (/"explainKept"|"kept"/.test(offText)) probes.push(`${label}: the report without the field writes an explainKept or kept key`);
            const byVertex = keptRun(input, 'by-vertex', null);
            const byRow = lnRun({ ...input, explainKept: 'by-row' });
            if (stripped(byVertex.run) !== offText) probes.push(`${label}: with explainKept 'by-vertex', the mesh or the report less its echo and its block differ from the call without the field`);
            if (stripped(byRow) !== offText) probes.push(`${label}: with explainKept 'by-row', the mesh or the report less its echo and its block differ from the call without the field`);
            if (byRow.report.effective.explainKept !== 'by-row' || byVertex.run.report.effective.explainKept !== 'by-vertex') probes.push(`${label}: effective does not echo explainKept`);
            const rowBlock = byRow.report.candidates[0]?.changes?.kept;
            const vertexBlock = byVertex.run.report.candidates[0]?.changes?.kept;
            if (rowBlock === undefined || rowBlock.vertices !== undefined) probes.push(`${label}: 'by-row' wrote ${rowBlock === undefined ? 'no block' : 'the vertex list'}`);
            else if (vertexBlock !== undefined && (rowBlock.pass !== vertexBlock.pass || JSON.stringify(rowBlock.rows) !== JSON.stringify(vertexBlock.rows))) probes.push(`${label}: 'by-row' reads pass ${rowBlock.pass} rows ${JSON.stringify(rowBlock.rows)}, 'by-vertex' pass ${vertexBlock.pass} rows ${JSON.stringify(vertexBlock.rows)}`);
            const held = keptAgainstObserver(label, input.source, byVertex.run, byVertex.seen, unreached);
            probes.push(...held.faults);
            compared += held.compared;
            boundary += held.boundary;
            interior += held.interior;
            for (const r of held.reasons) reasons.add(r);
            lines.push(`${label}: pass ${vertexBlock?.pass ?? '?'}, ${(vertexBlock?.rows ?? []).map((r) => `${r.reason} ${r.boundary}+${r.interior}`).join(', ')}`);
          }
          for (const wrong of [null, 'yes', 'by-pass']) {
            let said = 'not refused';
            try {
              lnRun({ ...ringInput, explainKept: wrong as unknown as 'by-row' });
            } catch (err) {
              said = err instanceof MeshReductionError ? `${err.code} ${err.message}` : (err as Error).message;
            }
            if (!said.startsWith('REDUCE_INPUT_MISSING') || !said.includes(`explainKept is ${JSON.stringify(wrong)}`)) probes.push(`explainKept ${JSON.stringify(wrong)}: ${said.slice(0, 120)}`);
          }
          const refusalReasons = [...reasons].filter((r) => !UNREACHED.includes(r));
          if (refusalReasons.length < 2) probes.push(`the subjects' kept vertices were refused by ${refusalReasons.length} reason(s) (${refusalReasons.join(', ')}), so a vertex named by another vertex's reason could go unseen`);
          if (compared === 0 || boundary === 0 || interior === 0) probes.push(`${compared} vertices compared, ${boundary} boundary and ${interior} interior — a side of the split is not exercised`);
          for (const r of UNREACHED) if (!reasons.has(r)) probes.push(`no subject's block reads ${r}`);
          const held = probes.length === 0;
          say(
            'MQ176_EXPLAIN_KEPT_NAMES_THE_REFUSAL_THE_OBSERVER_READ_FOR_EVERY_KEPT_VERTEX_OF_THE_LAST_PASS_AND_LEFT_OUT_CHANGES_NO_BYTE',
            held,
            probeDetail(held, probes, `${subjects.length} subjects, ${compared} kept vertices each named by the refusal the observer read in the last pass (reasons ${[...reasons].sort().join(', ')}; ${boundary} boundary, ${interior} interior); with the field left out the mesh and the report are the call's, and set they differ by the echo and the block alone; ${lines.join('; ')}`),
            'issue #1374: the reading rig-c/parts took through reduceMeshWith\'s observer (tools/veto_tally.ts, tools/auto_policy_survey.ts) is now on the report, and the observer is what it is held to',
          );
        }
        {
          const probes: string[] = [];
          const caught: string[] = [];
          for (const [label, input, unreached] of subjects) {
            if (unreached !== null) continue;
            const planted = keptRun(input, 'by-vertex', 'kept-reason-shifted');
            const named = keptAgainstObserver(label, input.source, planted.run, planted.seen, null).faults.filter((f) => f.includes('— the block names'));
            if (named.length > 0) caught.push(`${label}: ${named.length} — ${named[0]}`);
          }
          if (caught.length === 0) probes.push('planted kept-reason-shifted: on no subject did the comparison name a vertex whose reason did not refuse it');
          const held = probes.length === 0;
          say(
            'MQ177_CONTROL_A_KEPT_VERTEX_NAMED_BY_ANOTHER_VERTEXS_REFUSAL_IS_RED_BY_VERTEX_AND_ROW',
            held,
            probeDetail(held, probes, `planted kept-reason-shifted (each kept vertex named by the next refused vertex's refusal): ${caught.join('; ')}`),
            'issue #1374: the block is only worth reading if a row that did not refuse the vertex cannot pass for one that did',
          );
        }
      }
    }
  }

  rmSync(dir, { recursive: true, force: true });
  return bad;
}

export { runMeshQualitySuite };
