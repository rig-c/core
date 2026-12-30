import { areaBand, triangleAreas } from '../areaband.ts';
import type { DegenerateWrite, Pt, Run } from './state.ts';
import { splitPieces } from './triangles.ts';
import { cropToSpineY } from '../transform.ts';

/** The vertex id the degenerate check reads for the vertex an insertion would add, before it exists. */
export const NEW_VERTEX = -1;

/**
 * Issue #1311: the first triangle an insertion of `p` would write whose area `MQ_DEGENERATE` reads as degenerate, or
 * null. Read as the row reads it, over the mesh the insertion would leave: every point in the art frame's world (y up,
 * `cropToSpineY` on the frame's height), every triangle's area by `triangleAreas`, and the band by `areaBand` over all of
 * them — the larger of 1e-6 of the largest triangle and the float32 noise bound of the coordinates. The row reads a
 * triangle from its smallest canonical index, which is not known before the mesh is canonicalised, so a fresh triangle
 * is read from each of its three corners and the smallest magnitude is the one compared: a triangle that any reading
 * puts within the band is refused. `fresh` uses `NEW_VERTEX` for the inserted vertex; `replaced` are the triangles it
 * takes the place of.
 */
export function degenerateInsertion(run: Run, p: Pt, replaced: ReadonlySet<readonly number[]>, fresh: ReadonlyArray<[number, number, number]>): DegenerateWrite | null {
  const { work } = run;
  const height = run.input.art.frame.height;
  const slot = new Map<number, number>();
  const world: number[] = [];
  for (let id = 0; id < work.pos.length; id++) {
    if (!work.alive[id]) continue;
    slot.set(id, world.length / 2);
    world.push(work.pos[id][0], cropToSpineY(work.pos[id][1], height));
  }
  slot.set(NEW_VERTEX, world.length / 2);
  world.push(p[0], cropToSpineY(p[1], height));
  const flat: number[] = [];
  for (const tri of work.triangles) if (!replaced.has(tri)) for (const id of tri) flat.push(slot.get(id)!);
  for (const tri of fresh) for (const id of tri) flat.push(slot.get(id)!);
  const band = areaBand(triangleAreas(world, flat), world) * (run.plant === 'degenerate-band-widened' ? 1000 : 1);
  for (const tri of fresh) {
    const [i, j, k] = tri.map((id) => slot.get(id)!);
    const area = Math.min(...triangleAreas(world, [i, j, k, j, k, i, k, i, j]).map(Math.abs));
    if (area <= band) return { corners: tri, area, band };
  }
  return null;
}

/** The triangles a split of a–b replaces, and what it writes in their place with `NEW_VERTEX` inserted. */
function splitPlan(run: Run, a: number, b: number): { replaced: Set<readonly number[]>; fresh: Array<[number, number, number]> } {
  const replaced = new Set<readonly number[]>();
  const fresh: Array<[number, number, number]> = [];
  for (const tri of run.work.triangles) {
    const pieces = splitPieces(tri, a, b, NEW_VERTEX);
    if (pieces === null) continue;
    replaced.add(tri);
    fresh.push(...pieces);
  }
  return { replaced, fresh };
}

/** Issue #1311: what a split of a–b at `p` would write that the row refuses, or null — always null under the control's plant. */
export function degenerateSplit(run: Run, a: number, b: number, p: Pt): DegenerateWrite | null {
  if (run.plant === 'refinement-writes-degenerate') return null;
  const { replaced, fresh } = splitPlan(run, a, b);
  return degenerateInsertion(run, p, replaced, fresh);
}
