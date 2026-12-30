/**
 * Procedural ring geometry and directional weights.
 *
 * A deformable aperture has one requirement: **the rim is
 * nailed down and only the inside moves.** For a face cut that ring is the mouth
 * aperture, and the rim already exists as data — the mask polygon in the cut
 * manifest is exactly the contour where the generated part fades into untouched
 * base pixels. Pin those vertices to the slot bone at weight 1 and the seam
 * cannot move, which is the whole reason a mesh is safe here at all.
 *
 * Three rings and a hub:
 *
 *     rim ring    = the part WINDOW edge            weight 1.0 -> anchor bone
 *     seam ring   = the manifest polygon            weight 1.0 -> anchor bone
 *     inner ring  = the polygon scaled toward the   weight w   -> control bone
 *                   aperture centre by `inner`
 *     hub         = the aperture centre             weight 1.0 -> control bone
 *
 * The rim ring is not decoration and the first cut of this code did not have it.
 * A generated part carries alpha well OUTSIDE its mask polygon — thousands of
 * pixels of it, on the one this was measured against — and that band is the
 * feather, the soft ramp that makes generated pixels blend into the base at all.
 * A mesh whose outer ring is the polygon simply does not draw them, and a render
 * probe caught exactly that: a halo of difference reaching several pixels past
 * the polygon, versus the rigid build of the same part. So the
 * mesh covers the whole region (rim ring on the window edge, uv 0 and 1) and the
 * polygon becomes an interior ring — pinned, because it is still the seam.
 *
 * The control bone carries every key, so key count is independent of vertex
 * count and a physics constraint could later be hung on the same bone for free.
 * There are no deform timelines: deforming the vertices directly is the fallback
 * for when procedural weighting fails, and it has not.
 *
 * Everything here is pure and integer-stable: same manifest in, same floats out
 * (assertion A18 recompiles and compares bytes).
 */

import { hypot2 } from '../numeric.ts';
import { MeshError, r6, type MeshGeometry, type MeshVertexWeight } from './geometry.ts';
import { isStarShaped, windCounterClockwiseInSpineWorld } from './polygon.ts';

export interface MeshSpecInput {
  /** Polygon in part-local pixels, y down, in manifest order. */
  hull: Array<[number, number]>;
  /** Aperture centre in part-local pixels, y down. */
  center: [number, number];
  /** Inner ring position: 0 = at the centre, 1 = on the hull. */
  inner: number;
  /** Part window size in pixels, for UVs. */
  size: [number, number];
  /** Optional directional weighting across the mouth line — see `sideWeight`. */
  bias?: { axis_deg: number; ramp: [number, number] };
  /**
   * Screen-space angle of each control bone as seen from the aperture centre, in
   * control-bone order. One entry keeps the single-bone behaviour exactly; more
   * than one splits the ring's authority by angular position, which is how four
   * grips make a ring expand unevenly without a key per vertex.
   */
  controlAngles?: number[];
}

/**
 * Smoothstep falloff from the hub (r=0, full control) to the hull (r=1, none).
 *
 * A linear ramp puts a visible crease on the inner ring because the second
 * derivative jumps there; smoothstep is flat at both ends, so the deformation
 * dies into the pinned rim instead of hitting it.
 */
export function falloff(r: number): number {
  const t = Math.max(0, Math.min(1, r));
  return r6(1 - (3 * t * t - 2 * t * t * t));
}

/**
 * Directional authority across an axis: 0 on the negative side, 1 on the
 * positive side, smoothstep over `ramp`.
 *
 * This is what makes a jaw read as a jaw. A radial falloff alone deforms the
 * ring symmetrically, so opening the mouth drags the upper lip down with the
 * lower one and takes the upper teeth with it — measured on this art, the teeth
 * sit 15px on the negative side of the mouth line, squarely inside the moving
 * zone. Ramping authority across the line leaves everything above it pinned.
 */
export function sideWeight(signedDistance: number, ramp: [number, number]): number {
  const [d0, d1] = ramp;
  if (!(d1 > d0)) throw new MeshError(`bias ramp must increase, got [${d0}, ${d1}]`);
  const t = Math.max(0, Math.min(1, (signedDistance - d0) / (d1 - d0)));
  return r6(3 * t * t - 2 * t * t * t);
}

/**
 * Cast a ray from `center` through `through` and return the point where it
 * leaves the [0,w]x[0,h] window. The polygon lives inside the window, so the
 * ray always exits after it — this is what keeps the rim ring in 1:1
 * correspondence with the seam ring, and a clean quad strip between them.
 */
export function rayToWindowEdge(
  center: [number, number],
  through: [number, number],
  size: [number, number],
): [number, number] {
  const [cx, cy] = center;
  const [px, py] = through;
  const [w, h] = size;
  const dx = px - cx;
  const dy = py - cy;
  if (dx === 0 && dy === 0) throw new MeshError('a polygon vertex sits exactly on the aperture centre');
  let t = Infinity;
  if (dx > 0) t = Math.min(t, (w - cx) / dx);
  if (dx < 0) t = Math.min(t, (0 - cx) / dx);
  if (dy > 0) t = Math.min(t, (h - cy) / dy);
  if (dy < 0) t = Math.min(t, (0 - cy) / dy);
  if (!Number.isFinite(t) || t <= 0) throw new MeshError('ray to the window edge did not converge');
  return [r6(cx + dx * t), r6(cy + dy * t)];
}

export function buildRingMesh(input: MeshSpecInput): MeshGeometry {
  const { hull, center, inner, size } = input;
  const n = hull.length;
  if (n < 6) throw new MeshError(`hull needs at least 6 points, got ${n}`);
  if (!(inner > 0 && inner < 1)) throw new MeshError(`inner must be in (0,1), got ${inner}`);
  const [w, h] = size;
  if (!Number.isFinite(w) || !Number.isFinite(h) || !(w > 0 && h > 0)) throw new MeshError(`bad part size ${w}x${h}`);

  for (const [x, y] of hull) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > w || y > h) {
      throw new MeshError(`hull point (${x},${y}) is outside the ${w}x${h} part window`);
    }
  }
  if (!isStarShaped(hull, center)) {
    throw new MeshError('hull is not star-shaped about the aperture centre; the inner ring would fold');
  }
  const [cx, cy] = center;
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || cx < 0 || cy < 0 || cx > w || cy > h) {
    throw new MeshError(`aperture centre (${cx},${cy}) is outside the ${w}x${h} part window`);
  }

  const points: Array<[number, number]> = [];
  const weights: MeshVertexWeight[][] = [];
  const pin = (x: number, y: number) => {
    points.push([r6(x), r6(y)]);
    weights.push([{ bone: 'anchor', weight: 1 }]);
  };

  // ring 0 — the window edge. Covers the feather, so nothing the part draws is
  // outside the mesh; pinned, so uv 0/1 stay put.
  for (const [x, y] of hull) {
    const [ex, ey] = rayToWindowEdge(center, [x, y], size);
    pin(ex, ey);
  }
  // ring 1 — the mask contour. This IS the seam: pinned at weight 1.
  for (const [x, y] of hull) pin(x, y);
  // ring 2 — the aperture ring, shared between the two bones by the falloff and,
  // when a bias axis is declared, by which side of the mouth line it lands on.
  const wInner = falloff(inner);
  const axis = input.bias
    ? ([Math.cos((input.bias.axis_deg * Math.PI) / 180), Math.sin((input.bias.axis_deg * Math.PI) / 180)] as const)
    : null;
  // Normal of the mouth line, pointing to the jaw side (screen y down).
  const normal = axis ? ([-axis[1], axis[0]] as const) : null;
  const sideOf = (x: number, y: number): number => {
    if (!normal || !input.bias) return 1;
    return sideWeight((x - cx) * normal[0] + (y - cy) * normal[1], input.bias.ramp);
  };
  // Angular split across several control bones. With one control this collapses
  // to "all authority to control 0", which is the single-bone path byte for byte.
  const controlAngles = input.controlAngles ?? [0];
  if (controlAngles.length < 1) throw new MeshError('a ring mesh needs at least one control bone');
  const sorted = controlAngles
    .map((deg, index) => ({ index, deg: ((deg % 360) + 360) % 360 }))
    .sort((p, q) => (p.deg === q.deg ? p.index - q.index : p.deg - q.deg));
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].deg === sorted[i - 1].deg) {
      throw new MeshError(`two control bones share the angle ${sorted[i].deg} degrees about the aperture centre`);
    }
  }
  /** Which controls own the authority at this angle, and in what proportion. */
  const splitByAngle = (x: number, y: number): Array<{ index: number; share: number }> => {
    if (sorted.length === 1) return [{ index: sorted[0].index, share: 1 }];
    const deg = ((Math.atan2(y - cy, x - cx) * 180) / Math.PI + 360) % 360;
    let k = sorted.length - 1; // the wrap-around arc, unless we find a better one
    for (let i = 0; i < sorted.length; i++) {
      const next = (i + 1) % sorted.length;
      const from = sorted[i].deg;
      const to = sorted[next].deg + (next === 0 ? 360 : 0);
      const d = deg < from ? deg + 360 : deg;
      if (d >= from && d < to) {
        k = i;
        break;
      }
    }
    const next = (k + 1) % sorted.length;
    const from = sorted[k].deg;
    const to = sorted[next].deg + (next === 0 ? 360 : 0);
    const d = deg < from ? deg + 360 : deg;
    const t = to === from ? 0 : (d - from) / (to - from);
    // Smoothstep for the same reason the radial falloff uses it: a linear blend
    // puts a crease exactly on the bone's angle.
    const s = r6(3 * t * t - 2 * t * t * t);
    const out: Array<{ index: number; share: number }> = [];
    if (s < 1) out.push({ index: sorted[k].index, share: r6(1 - s) });
    if (s > 0) out.push({ index: sorted[next].index, share: s });
    return out;
  };
  const share = (x: number, y: number, base: number) => {
    const w = r6(base * sideOf(x, y));
    points.push([r6(x), r6(y)]);
    // A zero weight is not a weight: the validator rejects it (A20), and the
    // loader would happily read it as a bone that owns nothing.
    if (w <= 0) {
      weights.push([{ bone: 'anchor', weight: 1 }]);
      return;
    }
    const parts = splitByAngle(x, y);
    const vertex: MeshVertexWeight[] = [];
    if (w < 1) vertex.push({ bone: 'anchor', weight: r6(1 - w) });
    for (const part of parts) {
      const weight = r6(w * part.share);
      if (weight > 0) vertex.push({ bone: 'control', control: part.index, weight });
    }
    weights.push(vertex);
  };
  for (const [x, y] of hull) {
    share(cx + (x - cx) * inner, cy + (y - cy) * inner, wInner);
  }
  // hub — at the centre of the aperture, so the bias ramp decides its share too.
  share(cx, cy, 1);

  const uvs: number[] = [];
  for (const [x, y] of points) uvs.push(r6(x / w), r6(y / h));

  // Each triple below runs along the hull's own list order, so it carries the
  // hull's winding; `windCounterClockwiseInSpineWorld` then turns the list to
  // the winding every generator here emits (issue #1236).
  const along: number[] = [];
  const hub = 3 * n;
  const strip = (outerBase: number, innerBase: number) => {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      along.push(outerBase + i, outerBase + j, innerBase + j);
      along.push(outerBase + i, innerBase + j, innerBase + i);
    }
  };
  strip(0, n); // window edge -> seam
  strip(n, 2 * n); // seam -> aperture ring
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    along.push(2 * n + i, 2 * n + j, hub);
  }
  const triangles = windCounterClockwiseInSpineWorld(hull, along);

  return { kind: 'ring', points, uvs, triangles, weights, hullVertices: n };
}

/**
 * The angles `buildRingMesh` splits a ring's authority by, measured from where
 * the rig actually put each control bone.
 *
 * ⚠️ It is a function because it was a copy, and only one of the two callers had
 * it (issue #684). The manifest route measured these angles; the rig-spec route
 * passed none, so `controlAngles ?? [0]` collapsed the split and a rig naming two
 * grips got the single-bone geometry — the second bone on the `MESH` line, bound
 * by no vertex, and the whole gate green. What the two routes still do for
 * themselves is turn a bone's WORLD position into the part-local pixels this ring
 * is built in, because that is the part that genuinely differs: a manifest has a
 * crop to flip against, and a rig spec centres the window on its own slot bone.
 * Everything from the subtraction on is here.
 *
 * `positionOf` is a callback rather than an array so that the single-control rule
 * below is the only thing that decides whether a position is needed at all.
 *
 * One control needs no angle: it owns the whole ring, and a face rig deliberately
 * puts it ON the aperture centre, where a radial direction does not exist. That
 * is `undefined` rather than `[0]`, so the single-bone path stays byte for byte
 * what it was — and it is why the refusal below cannot fire on a ring with one
 * control, whose bone is *expected* to sit there.
 */
export function ringControlAngles(
  controls: readonly string[],
  center: readonly [number, number],
  positionOf: (name: string) => readonly [number, number],
): number[] | undefined {
  if (controls.length <= 1) return undefined;
  return controls.map((name) => {
    const [x, y] = positionOf(name);
    const dx = x - center[0];
    const dy = y - center[1];
    if (hypot2(dx, dy) < 1e-6) {
      throw new MeshError(`control bone "${name}" sits on the aperture centre, so it has no radial direction`);
    }
    return (Math.atan2(dy, dx) * 180) / Math.PI;
  });
}
