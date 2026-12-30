import { type MqPt } from '../../support/mesh-quality-probes.ts';
import { buildContourMesh, traceOutline, inClosedPolygon, r6, reduceMeshWith, type AlphaMask, type SourceMesh } from '../../../src/mesh.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from '../../../src/compile.ts';
import { modelDocument } from '../../../src/model.ts';
import { cropToSpineY } from '../../../src/transform.ts';

/*
 * The #1271 reproducer: a boundary the static reduction keeps beside an
 * interior it empties. docs/MESH_REDUCTION.md §8 carries the measurements made
 * on it, and this is the fixture they were made on, at the same scale.
 *
 * A superellipse "bean" (exponent 2.5, half-axes 148 × 56 px times AB_SCALE)
 * whose centre line arches toward its ends, its radius in each direction
 * perturbed by AB_RIPPLE × (0.6 sin 37θ + 0.4 sin(61θ + 1.3)) — an organic
 * edge whose amplitude is the order of the tolerance. The boundary is the
 * tree's own `buildContourMesh` at tolerance 1 and margin 1: the alpha traced
 * on the pixel-corner lattice, simplified at 1 px, pushed out 1 px — so the
 * outline is sampled at the same 1 px the reduction then allows it to deviate
 * by, which is the mechanism §8 measures. The interior is a grid every
 * AB_SPACING px kept AB_CLEARANCE px clear of the boundary, triangulated with
 * it by `abDelaunay` (fixture construction only: the tree has no Delaunay and
 * the reduction never calls one). Three bones a → b → c along the long axis;
 * `b`'s and `c`'s shares ramp by smoothstep over two bands, rigid outside them.
 * Two animations, each an isolated ±AB_BEND° bend of one joint over 2 s.
 *
 * ⏱ Scale 1.3 is the record's primary, kept rather than shrunk: the control's
 * printed figures are then §8's figures, and the whole of MQ85–MQ90 measured
 * about 9–12 s on darwin under load (the bisection's seven replays and
 * comparisons are most of it). Scale 1 reproduces the boundary half too (§8)
 * and was measured at about the same cost, so shrinking would buy little.
 */
export const AB_SCALE = 1.3;
const AB_RIPPLE = 1.5;
export const AB_W = Math.round(320 * AB_SCALE);
export const AB_H = Math.round(150 * AB_SCALE);
export const AB_SPACING = 18;
const AB_CLEARANCE = 6;
export const AB_BEND = 5;
export const AB_JOINT_B = r6(120 * AB_SCALE);
export const AB_JOINT_C = r6(210 * AB_SCALE);
const AB_RAMP_B: [number, number] = [r6(90 * AB_SCALE), r6(150 * AB_SCALE)];
const AB_RAMP_C: [number, number] = [r6(180 * AB_SCALE), r6(240 * AB_SCALE)];

/** Whether a part-local point lies inside the bean. */
export function abInside(x: number, y: number): boolean {
  const u = (x - AB_W / 2) / (148 * AB_SCALE);
  const yc = AB_H / 2 - 10 * AB_SCALE + 12 * AB_SCALE * Math.min(1, u * u);
  const qx = x - AB_W / 2;
  const qy = y - yc;
  const r = Math.hypot(qx, qy);
  if (r === 0) return true;
  const c = Math.abs(qx / r);
  const s = Math.abs(qy / r);
  const R = ((c / (148 * AB_SCALE)) ** 2.5 + (s / (56 * AB_SCALE)) ** 2.5) ** (-1 / 2.5);
  const th = Math.atan2(qy, qx);
  return r <= R + AB_RIPPLE * (0.6 * Math.sin(37 * th) + 0.4 * Math.sin(61 * th + 1.3));
}

/** The weight field at part-local x: `b` ramps in over AB_RAMP_B, `c` over AB_RAMP_C, by smoothstep; zero shares omitted. */
export function abWeightAt(x: number): Array<{ bone: string; weight: number }> {
  const step = (v: number, [a, b]: [number, number]): number => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const wa = r6(1 - step(x, AB_RAMP_B));
  const wc = r6(step(x, AB_RAMP_C));
  const wb = r6(1 - wa - wc);
  return [
    { bone: 'a', weight: wa },
    { bone: 'b', weight: wb },
    { bone: 'c', weight: wc },
  ].filter((s) => s.weight > 0);
}

/** Bowyer–Watson Delaunay over the points, deterministic in input order; index triples. Fixture construction only. */
function abDelaunay(pts: readonly MqPt[]): number[] {
  const n = pts.length;
  const big = 1e5;
  const all: MqPt[] = [...pts, [-big, -big], [big * 2, -big], [-big, big * 2]];
  let tris: Array<[number, number, number]> = [[n, n + 1, n + 2]];
  const circle = (t: [number, number, number]): [number, number, number] => {
    const [a, b, c] = t.map((i) => all[i]);
    const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
    const ux = ((a[0] ** 2 + a[1] ** 2) * (b[1] - c[1]) + (b[0] ** 2 + b[1] ** 2) * (c[1] - a[1]) + (c[0] ** 2 + c[1] ** 2) * (a[1] - b[1])) / d;
    const uy = ((a[0] ** 2 + a[1] ** 2) * (c[0] - b[0]) + (b[0] ** 2 + b[1] ** 2) * (a[0] - c[0]) + (c[0] ** 2 + c[1] ** 2) * (b[0] - a[0])) / d;
    return [ux, uy, (a[0] - ux) ** 2 + (a[1] - uy) ** 2];
  };
  for (let i = 0; i < n; i++) {
    const p = all[i];
    const bad: Array<[number, number, number]> = [];
    const keep: Array<[number, number, number]> = [];
    for (const t of tris) {
      const [ux, uy, r2] = circle(t);
      if ((p[0] - ux) ** 2 + (p[1] - uy) ** 2 < r2 * (1 - 1e-12)) bad.push(t);
      else keep.push(t);
    }
    const edges = new Map<string, [number, number]>();
    for (const t of bad) {
      for (const [u, v] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]] as Array<[number, number]>) {
        const k = u < v ? `${u},${v}` : `${v},${u}`;
        if (edges.has(k)) edges.delete(k);
        else edges.set(k, [u, v]);
      }
    }
    tris = keep;
    for (const [u, v] of edges.values()) tris.push([u, v, i]);
  }
  const out: number[] = [];
  for (const t of tris) if (t.every((i) => i < n)) out.push(...t);
  return out;
}

/**
 * A mesh over `boundary` (walk order, first) and `interior`: Delaunay, triangles
 * kept by centroid inside the boundary, each turned counter-clockwise in Spine
 * world through `cropToSpineY`; its traced outline must be the boundary walk.
 */
export function abMeshOver(boundary: readonly MqPt[], interior: readonly MqPt[], weigh: (i: number) => Array<{ bone: string; weight: number }>): SourceMesh {
  const points: MqPt[] = [...boundary, ...interior].map(([x, y]) => [r6(x), r6(y)]);
  const raw = abDelaunay(points);
  const triangles: number[] = [];
  for (let t = 0; t < raw.length; t += 3) {
    const [a, b, c] = [points[raw[t]], points[raw[t + 1]], points[raw[t + 2]]];
    if (!inClosedPolygon([(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3], boundary)) continue;
    const ay = cropToSpineY(a[1], AB_H);
    const twice = (b[0] - a[0]) * (cropToSpineY(c[1], AB_H) - ay) - (c[0] - a[0]) * (cropToSpineY(b[1], AB_H) - ay);
    if (twice < 0) triangles.push(raw[t], raw[t + 2], raw[t + 1]);
    else triangles.push(raw[t], raw[t + 1], raw[t + 2]);
  }
  const outline = traceOutline(points.length, triangles);
  if (outline.hull !== boundary.length || outline.walk.some((v) => v >= boundary.length)) {
    throw new Error(`abMeshOver: the triangulation's outline holds ${outline.hull} vertices against a boundary of ${boundary.length}`);
  }
  return { points, uvs: points.flatMap(([x, y]) => [r6(x / AB_W), r6(y / AB_H)]), triangles, hull: boundary.length, weights: points.map((_, i) => weigh(i)) };
}

/** The source: boundary by `buildContourMesh` (tolerance 1, margin 1), interior grid with each point's grid column and row. */
export function abSource(mask: AlphaMask): { mesh: SourceMesh; boundary: MqPt[]; interior: MqPt[]; cell: Array<[number, number]> } {
  const contour = buildContourMesh({ mask, threshold: 1, tolerance: 1, margin: 1, maxVertices: 4000 });
  const boundary = contour.points.map(([x, y]) => [x, y] as MqPt);
  const toBoundary = (p: MqPt): number => {
    let d = Infinity;
    for (let i = 0; i < boundary.length; i++) {
      const [a, b] = [boundary[i], boundary[(i + 1) % boundary.length]];
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const l2 = dx * dx + dy * dy;
      const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
      d = Math.min(d, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
    }
    return d;
  };
  const interior: MqPt[] = [];
  const cell: Array<[number, number]> = [];
  for (let y = AB_SPACING / 2, row = 0; y < AB_H; y += AB_SPACING, row++) {
    for (let x = AB_SPACING / 2 + 1, col = 0; x < AB_W; x += AB_SPACING, col++) {
      if (inClosedPolygon([x, y], boundary) && toBoundary([x, y]) >= AB_CLEARANCE) {
        interior.push([x, y]);
        cell.push([col, row]);
      }
    }
  }
  const points = [...boundary, ...interior];
  return { mesh: abMeshOver(boundary, interior, (i) => abWeightAt(points[i][0])), boundary, interior, cell };
}

/** Compile the three-bone rig around one mesh with the tree's own compiler; the model document. */
export function abBuild(dir: string, name: string, mesh: SourceMesh): string {
  const at = join(dir, name);
  mkdirSync(at, { recursive: true });
  const boneX: Record<string, number> = { a: 0, b: AB_JOINT_B, c: AB_JOINT_C };
  const weights = mesh.points.map(([x, y], v) => (mesh.weights ?? [])[v].map((bnd) => ({ bone: bnd.bone, x: r6(x - boneX[bnd.bone]), y: r6(AB_H / 2 - y), weight: bnd.weight })));
  const bend = (bone: string): Record<string, unknown> => ({
    duration: 2,
    tracks: [{ bone, property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [AB_BEND] }, { t: 1.5, v: [-AB_BEND] }, { t: 2, v: [0] }] }],
  });
  writeFileSync(
    join(at, 'rig.json'),
    JSON.stringify({
      spec: 'rigc-rig/1',
      name: 'bean',
      images: '../plates',
      skeleton: { x: 0, y: 0, width: 600, height: 300 },
      bones: [
        { name: 'root' },
        { name: 'a', parent: 'root', x: 50, y: 100 },
        { name: 'b', parent: 'a', x: AB_JOINT_B, y: 0 },
        { name: 'c', parent: 'b', x: AB_JOINT_C - AB_JOINT_B, y: 0 },
      ],
      slots: [{ name: 'bean', bone: 'a', attachment: 'bean' }],
      skins: { default: { bean: { bean: { type: 'mesh', image: 'bean.png', uvs: mesh.uvs, triangles: mesh.triangles, weights } } } },
    }),
  );
  writeFileSync(join(at, 'motion.json'), JSON.stringify({ spec: 'rigc-motion/1', archetype: 'bean', cut: 'bean', easings: {}, animations: { bend_b: bend('b'), bend_c: bend('c') } }));
  const built = compile({ rigPath: join(at, 'rig.json'), motionPath: join(at, 'motion.json'), outDir: join(at, 'out') });
  return modelDocument(built.model, built.skeletonText, built.atlasText);
}

/**
 * Issue #1302: the fewest-vertex closed outline over the traced boundary's own vertices, each allowed to sit at one of
 * `offsets` px out along its outward normal (0 keeps it where the source has it) — §8's C2 construction, which a
 * removal-only reduction cannot reach because it never moves a vertex. A chord is nominated when (1) every source
 * hull vertex and edge sample it skips is within `tol` of it, (2) every sample of it is within `tol` of the source
 * hull, and (3) no art pixel centre lies between it and the arc it skips; the local tests only nominate — the control
 * measures what it built with `measureMeshQuality`, which decides. A shortest cycle over the unrolled loop from every
 * start, spans up to `maxSpan`; deterministic (ascending start, offset, span). Fixture construction only.
 */
export function abRelocatedOutline(hull: readonly MqPt[], mask: AlphaMask, offsets: readonly number[], tol: number, maxSpan = 40): MqPt[] {
  const n = hull.length;
  const O = offsets.length;
  const seg = (p: MqPt, a: MqPt, b: MqPt): number => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  };
  let area = 0;
  for (let i = 0; i < n; i++) area += hull[i][0] * hull[(i + 1) % n][1] - hull[(i + 1) % n][0] * hull[i][1];
  const sgn = area > 0 ? 1 : -1;
  const normal = hull.map((b, i): MqPt => {
    const [a, c] = [hull[(i - 1 + n) % n], hull[(i + 1) % n]];
    const [l1, l2] = [Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - b[0], c[1] - b[1])];
    const nx = sgn * ((b[1] - a[1]) / l1 + (c[1] - b[1]) / l2);
    const ny = sgn * (-(b[0] - a[0]) / l1 - (c[0] - b[0]) / l2);
    const l = Math.hypot(nx, ny) || 1;
    return [nx / l, ny / l];
  });
  const pos = (i: number, o: number): MqPt => [hull[i][0] + offsets[o] * normal[i][0], hull[i][1] + offsets[o] * normal[i][1]];
  const outward = offsets.findIndex((x) => x > 0);
  if (outward >= 0 && inClosedPolygon(pos(0, outward), hull)) throw new Error('abRelocatedOutline: the normal points inward');
  const hullDist = (p: MqPt): number => {
    let d = Infinity;
    for (let i = 0; i < n; i++) d = Math.min(d, seg(p, hull[i], hull[(i + 1) % n]));
    return d;
  };
  const near: MqPt[] = [];
  for (let y = 0; y < mask.height; y++) {
    for (let x = 0; x < mask.width; x++) {
      if (mask.alpha[y * mask.width + x] === 0) continue;
      const p: MqPt = [x + 0.5, y + 0.5];
      if (hullDist(p) < tol + 3) near.push(p);
    }
  }
  const inBox = (p: MqPt, poly: readonly MqPt[]): boolean => {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const q of poly) [x0, y0, x1, y1] = [Math.min(x0, q[0]), Math.min(y0, q[1]), Math.max(x1, q[0]), Math.max(y1, q[1])];
    return p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1;
  };
  const valid = (i: number, ao: number, span: number, bo: number): boolean => {
    const [a, b] = [pos(i, ao), pos((i + span) % n, bo)];
    for (let k = 0; k < span; k++) {
      const [v, w] = [hull[(i + k) % n], hull[(i + k + 1) % n]];
      for (let t = 0; t <= 8; t++) if (seg([v[0] + ((w[0] - v[0]) * t) / 8, v[1] + ((w[1] - v[1]) * t) / 8], a, b) > tol) return false;
    }
    const m = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.25));
    for (let t = 0; t <= m; t++) if (hullDist([a[0] + ((b[0] - a[0]) * t) / m, a[1] + ((b[1] - a[1]) * t) / m]) > tol) return false;
    const sliver: MqPt[] = [a];
    for (let k = 0; k <= span; k++) sliver.push(hull[(i + k) % n]);
    sliver.push(b);
    return !near.some((p) => inBox(p, sliver) && inClosedPolygon(p, sliver));
  };
  const cache = new Uint8Array(n * O * (maxSpan + 1) * O);
  const ok = (i: number, ao: number, span: number, bo: number): boolean => {
    const at = ((i * O + ao) * (maxSpan + 1) + span) * O + bo;
    if (cache[at] === 0) cache[at] = valid(i, ao, span, bo) ? 1 : 2;
    return cache[at] === 1;
  };
  let best: MqPt[] | null = null;
  const dist = new Float64Array((n + 1) * O);
  const prev = new Int32Array((n + 1) * O);
  for (let s = 0; s < n; s++) {
    for (let so = 0; so < O; so++) {
      dist.fill(Infinity);
      prev.fill(-1);
      dist[so] = 1;
      for (let k = 0; k < n; k++) {
        for (let o = 0; o < O; o++) {
          if (k === 0 && o !== so) continue;
          const dk = dist[k * O + o];
          if (!Number.isFinite(dk)) continue;
          for (let span = 1; span <= Math.min(maxSpan, n - k); span++) {
            for (let o2 = 0; o2 < O; o2++) {
              if (k + span === n && o2 !== so) continue;
              const at = (k + span) * O + o2;
              if (dk + 1 >= dist[at] || !ok((s + k) % n, o, span, o2)) continue;
              dist[at] = dk + 1;
              prev[at] = k * O + o;
            }
          }
        }
      }
      const total = dist[n * O + so] - 1;
      if (!Number.isFinite(total) || (best !== null && total >= best.length)) continue;
      const path: MqPt[] = [];
      for (let at = prev[n * O + so]; at >= 0 && Math.floor(at / O) > 0; at = prev[at]) path.push(pos((s + Math.floor(at / O)) % n, at % O));
      path.push(pos(s, so));
      best = path.reverse();
    }
  }
  if (best === null) throw new Error('abRelocatedOutline: no closed outline holds the tests');
  return best.map(([x, y]): MqPt => [r6(x), r6(y)]);
}

export type AbRun = ReturnType<typeof reduceMeshWith>;
