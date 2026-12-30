import { type MqPt } from '../../support/mesh-quality-probes.ts';
import { type SourceMesh, type RefinementRegion, type MotionAmplitude, r6, inClosedPolygon } from '../../../src/mesh.ts';
import { cropToSpineY } from '../../../src/transform.ts';
import { mqPointSegment } from './geometry.ts';

export const AL_W = 160;
export const AL_H = 52;
/** θ, the declared amplitude: a 5° bend, as its small-angle reading in radians. */
export const AL_THETA = (5 * Math.PI) / 180;
const AL_EPSILON = 0.035;
const AL_GRADATION = 0.75;

/** The declared amplitude of the fixtures: one track bending `a` against `b` by θ, tolerating ε, need relaxing at `gradation`. */
export const alAmplitude = (gradation = AL_GRADATION): MotionAmplitude => ({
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

export const alDistance = (a: MqPt, b: MqPt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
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
export interface AlFixture {
  id: 'F+' | 'N1' | 'N2' | 'N2a' | 'N3' | 'N4';
  role: string;
  mesh: SourceMesh;
  regions: RefinementRegion[];
}

/** §8's six fixtures, in its table's order. */
export function alFixtures(): AlFixture[] {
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
