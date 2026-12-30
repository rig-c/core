import { edgeIsHeldByRegion } from '../meshquality/polygon.ts';
import { edgeKey, pairKey } from './edges.ts';
import type { FlipResult, ReductionPlant, Run } from './state.ts';
import { oppositeAngleSine, orient } from './triangles.ts';
import { weightJump } from './weights.ts';

// ---------------------------------------------------------------------------
// the triangulation post-pass (issue #1283)
// ---------------------------------------------------------------------------

/**
 * How far past π the two angles opposite an edge have to sum before the edge is flipped, read as the sine of their
 * sum: the flip is made when that sine is below `-FLIP_MARGIN`. The flip turns the sum into 2π minus it, so its sine
 * changes sign and the new edge is never flipped back in the same or a later sweep; cocircular quads (sine within the
 * margin) are left as they are.
 */
const FLIP_MARGIN = 1e-9;

/** The sentence every report of a call with `retriangulate` carries (§8 Q4, [agreed, rig-parts#126]). */
export const MONOTONICITY_NOT_PROMISED =
  'not promised: the pass re-triangulates whatever mesh the removals leave, so along acceptedAt a step whose result passes a comparison may be followed by one that fails and then by one that passes again; a bisection over acceptedAt finds a passing step, not necessarily the last (§8 Q4, agreed on rig-parts#126)';

/**
 * Lawson's edge flips over the working mesh's interior edges, toward the Delaunay triangulation of the same vertices
 * constrained by what the mesh must keep. A sweep visits every interior edge (two triangles) in ascending (smaller id,
 * larger id), skipping an edge whose triangles a flip of this sweep already replaced, and flips it when:
 *
 * - the quad its two triangles form is strictly convex, so both new triangles keep the winding;
 * - the angles opposite it sum past π by `FLIP_MARGIN` (`oppositeAngleSine`) — the Delaunay criterion;
 * - it is not a protected edge (`protect.edges`, and every source edge over `protect.weightJump`);
 * - no declared region holds it, and none would hold the new edge (`edgeIsHeldByRegion`), so every region row reads
 *   the same edges and lengths after the pass as before it;
 * - the new edge is a source edge, or its ends' weight vectors are within `protect.weightJump` (condition (b), as a
 *   removal's new edges are held).
 *
 * The outline is never touched (an outline edge has one triangle) and no vertex is added, moved or removed. Sweeps
 * continue until one flips nothing. **Bounded work:** every flip made is one the criterion allows, which lowers the
 * triangulation's lifting onto the paraboloid strictly, so an edge flipped away never comes back and a pass makes at
 * most n(n − 1)/2 flips over n vertices; a sweep that continues has flipped at least one, so there are at most one more
 * sweeps than flips, and each visits at most 3n interior edges. The bound is also held by count: reaching it ends the
 * pass with the bound named rather than the triangles, which the criterion makes unreachable.
 */
export function delaunayFlips(run: Run, plant: ReductionPlant | null): FlipResult {
  const { work, input } = run;
  const P = work.pos;
  const tris = work.triangles.map((t): [number, number, number] => [t[0], t[1], t[2]]);
  const alive = work.alive.reduce((n, a) => n + (a ? 1 : 0), 0);
  const maxFlips = (alive * (alive - 1)) / 2;
  const guarded = new Set(run.protectedEdges.map(([a, b]) => edgeKey(a, b)));
  // Issue #1326: every edge between consecutive kept line vertices is held as a protected edge is — the pass flips none.
  if (run.lines !== null && plant !== 'line-flips-unguarded') {
    for (const line of run.lines.lines) {
      const chain = line.vertices.filter((v) => work.alive[v]);
      const pairs = line.closed ? chain.length : chain.length - 1;
      for (let k = 0; k < pairs; k++) guarded.add(edgeKey(chain[k], chain[(k + 1) % chain.length]));
    }
  }
  const jump = input.protect.weightJump;
  const regions = plant === 'flips-ignore-regions' ? [] : input.targets.regions;
  const heldCache = new Map<string, boolean>();
  const held = (a: number, b: number): boolean => {
    if (regions.length === 0) return false;
    const key = edgeKey(a, b);
    let hit = heldCache.get(key);
    if (hit === undefined) {
      hit = regions.some((r) => edgeIsHeldByRegion(P[a], P[b], r));
      heldCache.set(key, hit);
    }
    return hit;
  };
  const against = plant === 'flips-against-delaunay' || plant === 'flips-against-delaunay-unmeasured';
  let flips = 0;
  let sweeps = 0;
  for (;;) {
    sweeps++;
    const sides = new Map<string, number[]>();
    tris.forEach((t, i) => {
      for (let k = 0; k < 3; k++) {
        const key = edgeKey(t[k], t[(k + 1) % 3]);
        const list = sides.get(key);
        if (list === undefined) sides.set(key, [i]);
        else list.push(i);
      }
    });
    const interior: Array<[number, number]> = [];
    for (const [key, list] of sides) {
      if (list.length !== 2) continue;
      const [a, b] = key.split(',').map(Number);
      interior.push([a, b]);
    }
    interior.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const replaced = new Set<number>();
    let flipped = 0;
    for (const [u, w] of interior) {
      const [i, j] = sides.get(edgeKey(u, w))!;
      if (replaced.has(i) || replaced.has(j)) continue;
      if (guarded.has(edgeKey(u, w))) continue;
      // Rotate so the edge is t1's a → b in its own winding; t2 then holds b → a.
      const t1 = tris[i];
      const k1 = t1.findIndex((x, k) => (x === u && t1[(k + 1) % 3] === w) || (x === w && t1[(k + 1) % 3] === u));
      const a = t1[k1];
      const b = t1[(k1 + 1) % 3];
      const c = t1[(k1 + 2) % 3];
      const t2 = tris[j];
      const k2 = t2.findIndex((x, k) => x === b && t2[(k + 1) % 3] === a);
      if (k2 === -1) continue;
      const d = t2[(k2 + 2) % 3];
      if (c === d) continue;
      const turn = Math.sign(orient(P[a], P[b], P[c]));
      const o1 = orient(P[a], P[d], P[c]);
      const o2 = orient(P[d], P[b], P[c]);
      if (Math.sign(o1) !== turn || Math.sign(o2) !== turn || Math.abs(o1) < 1e-9 || Math.abs(o2) < 1e-9) continue;
      const sine = oppositeAngleSine(P[a], P[b], P[c], P[d]);
      if (against ? !(sine > FLIP_MARGIN) : !(sine < -FLIP_MARGIN)) continue;
      if (held(a, b) || held(c, d)) continue;
      if (jump !== null && !(c < work.nSource && d < work.nSource && run.sourceEdges.has(pairKey(c, d, work.nSource))) && weightJump(work, c, d) > jump) continue;
      if (flips >= maxFlips) return { bound: `the flip bound n(n - 1)/2 = ${maxFlips} over ${alive} vertices was reached`, flips, sweeps };
      tris[i] = [a, d, c];
      tris[j] = [d, b, c];
      replaced.add(i);
      replaced.add(j);
      flips++;
      flipped++;
    }
    // The inverted criterion is a plant: one sweep, since flipping a Delaunay edge makes a non-Delaunay one it would
    // flip straight back.
    if (flipped === 0 || against) return { triangles: tris, flips, sweeps };
  }
}
