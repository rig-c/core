import { MeshError } from './geometry.ts';
import { findSelfIntersection, signedArea } from './polygon.ts';

/** Is `p` inside (or on) the triangle `a,b,c` wound in `orient`? */
function pointInTriangle(
  p: readonly [number, number],
  a: readonly [number, number],
  b: readonly [number, number],
  c: readonly [number, number],
  orient: number,
): boolean {
  const side = (u: readonly [number, number], v: readonly [number, number]): number =>
    ((v[0] - u[0]) * (p[1] - u[1]) - (v[1] - u[1]) * (p[0] - u[0])) * orient;
  return side(a, b) >= -1e-9 && side(b, c) >= -1e-9 && side(c, a) >= -1e-9;
}

/**
 * Ear clipping over one strictly simple polygon, concave welcome.
 *
 * ## What it does
 *
 * Repeatedly find a vertex whose two edges make a convex turn in the polygon's
 * own winding and whose triangle holds no other vertex, emit it as a triangle,
 * and remove it. The emitted triples carry the polygon's own winding — the
 * order its list runs in — and nothing else decides it: clipping the same
 * outline mirrored picks the same ears in the same order and writes the same
 * triples. ⚠️ A y flip does NOT turn that winding over. Flipping y changes the
 * sign of a signed area, but the y-up frame is drawn with y up, so the loop
 * turns the same way on screen as it does in Spine world: an outline that is
 * clockwise on screen (positive `signedArea` in y-down pixels) yields
 * triangles that are clockwise in Spine world. A caller that emits them turns
 * them with `windCounterClockwiseInSpineWorld` (issue #1236: this paragraph
 * said the opposite, and `contour` emitted clockwise for that reason).
 *
 * ## What it refuses, and why by name
 *
 * - **Holes.** There is no bridging step here, so a polygon is an outline and
 *   nothing else. `traceAlphaOutline` therefore hands over the OUTER boundary and
 *   reports the enclosed transparent area rather than cutting it out; those
 *   pixels are inside the mesh and draw nothing, because their alpha is still 0.
 * - **Self-intersection**, including a polygon that merely touches itself:
 *   refused by `findSelfIntersection`, because the two-ears theorem — the
 *   guarantee that this loop terminates — is a statement about a strictly simple
 *   polygon.
 * - **No ear found** while three or more vertices remain. On a strictly simple
 *   polygon that cannot happen, so reaching it means an input this function was
 *   promised it would not get, and it says so instead of emitting a fan of
 *   slivers that would load and render as folded art.
 *
 * O(n²) per ear, O(n³) overall, and deliberately so: `maxVertices` bounds n at
 * the tens, an outline that needs thousands of vertices is not a mesh anybody
 * wants in a runtime's inner loop, and a sweep-line would be a second geometry
 * kernel to be wrong in.
 */
export function earClip(poly: Array<[number, number]>): number[] {
  const n = poly.length;
  if (n < 3) throw new MeshError(`a polygon needs at least 3 vertices to triangulate, got ${n}`);
  for (let i = 0; i < n; i++) {
    const [x, y] = poly[i];
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new MeshError(`polygon vertex ${i} (${x},${y}) needs finite coordinates`);
    }
  }
  // Keep the original no-area and stalled-ear diagnostics. Even a complete
  // list of ears can cover both lobes of a crossing with opposite windings.
  const triangles = triangulateSimplePolygon(poly);
  const crossing = findSelfIntersection(poly);
  if (crossing) {
    throw new MeshError(`polygon edge ${crossing[0]} meets edge ${crossing[1]}. Triangulation requires a strictly simple outline`);
  }
  return triangles;
}

/** The contour builder checks intersections itself to report the offending margin. */
export function triangulateSimplePolygon(poly: Array<[number, number]>): number[] {
  const n = poly.length;
  const area = signedArea(poly);
  if (!Number.isFinite(area) || Math.abs(area) < 1e-9) throw new MeshError('the polygon encloses no area, so it has no triangles');
  const orient = area > 0 ? 1 : -1;
  const live: number[] = [];
  for (let i = 0; i < n; i++) live.push(i);
  const triangles: number[] = [];
  while (live.length > 3) {
    let clipped = false;
    for (let k = 0; k < live.length; k++) {
      const ia = live[(k + live.length - 1) % live.length];
      const ib = live[k];
      const ic = live[(k + 1) % live.length];
      const a = poly[ia];
      const b = poly[ib];
      const c = poly[ic];
      const turn = ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) * orient;
      if (turn <= 1e-12) continue; // reflex or straight: not an ear
      let blocked = false;
      for (const j of live) {
        if (j === ia || j === ib || j === ic) continue;
        if (pointInTriangle(poly[j], a, b, c, orient)) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      triangles.push(ia, ib, ic);
      live.splice(k, 1);
      clipped = true;
      break;
    }
    if (!clipped) {
      throw new MeshError(
        `ear clipping stalled with ${live.length} of ${n} vertices left: every remaining corner is reflex or ` +
          'covers another vertex, which a strictly simple polygon cannot be — the outline is degenerate',
      );
    }
  }
  triangles.push(live[0], live[1], live[2]);
  return triangles;
}
