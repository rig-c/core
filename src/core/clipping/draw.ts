import { coordinateProblem, turnProblem } from './polygon.ts';
import { clipTriangles, type TriangleClipper } from './triangles.ts';
import { clipShapeOf, type ClipShape } from './shape.ts';
import { clipThrough, type ShapeClipper } from './through.ts';

/** One row of `clipped`: `[slot, attachment, clipped, vertices, uvs, triangles]`, the oracle's row. */
export type CoreClippedRow = [string, string, 0 | 1, Array<number | null>, Array<number | null>, number[]];

/** One step of the draw walk: a slot, what its bone's activity is, and what it shows as the walk reads it. */
export type DrawStep =
  | { slot: string; kind: 'clip'; attachment: string; active: boolean; end: string | null; polygon: number[]; inverse: boolean; convex: boolean }
  | { slot: string; kind: 'draw'; attachment: string; vertices: readonly number[]; triangles: readonly number[]; uvs: readonly number[] }
  | { slot: string; kind: 'none' };

/**
 * The local UVs the oracle hands a region's four corners to the clipper with, in the corner order (bottom-left, upper-left, upper-right, bottom-right).
 * Frozen (issue #1530): every drawn region of every pose hands out this one array (`rawDrawn` in `../raw.ts`), so a write to it would reach every
 * frame a consumer holds — frozen, the write throws instead.
 */
export const REGION_UVS: readonly number[] = Object.freeze([0, 1, 0, 0, 1, 0, 1, 1]);

/** A region's two triangles over its four corners — the runtime's quad triangulation (`src/render.ts`'s `QUAD_TRIANGLES`). Frozen, as `REGION_UVS` is and for its reason. */
export const REGION_TRIANGLES: readonly number[] = Object.freeze([0, 1, 2, 2, 3, 0]);

/**
 * The `clipped` block from the draw walk (the header's first table), every
 * number through `round`, or why it is absent: a clip that starts over a
 * polygon the core does not reproduce the runtime's triangle list for (not
 * strictly convex, or inverse), each named.
 *
 * Beside it, `drawn`: the same walk's rows as the core DRAWS them — the block's
 * own rows wherever the block is posed, and, where a clip that is not strictly
 * convex or is inverse starts, that clip cut through `clipThrough` (a
 * decomposition of the core's own, held to the runtime by the render's pixels,
 * issue #964). `drawnWhy` names a clip the core does not draw at all (a
 * polygon that is not simple).
 */
export function poseClipped(
  walk: readonly DrawStep[],
  round: (v: number) => number | null,
  clip: TriangleClipper = clipTriangles,
  through: ShapeClipper = (shape, v, t, uv) => clipThrough(shape, v, t, uv, clip),
): { rows: CoreClippedRow[] | null; why: string | null; drawn: CoreClippedRow[] | null; drawnWhy: string | null } {
  const rows: CoreClippedRow[] = [];
  const refused: string[] = [];
  const undrawn: string[] = [];
  let active: { end: string | null; shape: ClipShape } | null = null;
  for (const step of walk) {
    if (step.kind === 'clip') {
      if (active !== null && active.end === step.slot) active = null;
      if (step.active && active === null) {
        const shape: ClipShape = { polygon: step.polygon, inverse: step.inverse, convex: step.convex };
        const plan = clipShapeOf(shape);
        if (plan.kind === 'refused' && coordinateProblem(step.polygon) !== null) {
          const why = `slot "${step.slot}" starts clip "${step.attachment}", and ${plan.why}`;
          return { rows: null, why, drawn: null, drawnWhy: why };
        }
        const why = step.inverse ? 'it is inverse' : turnProblem(step.polygon);
        if (why !== null) refused.push(`slot "${step.slot}" starts clip "${step.attachment}", and ${why}`);
        if (plan.kind === 'refused') undrawn.push(`slot "${step.slot}" starts clip "${step.attachment}", and ${plan.why}`);
        active = { end: step.end, shape };
      }
      continue;
    }
    if (step.kind === 'draw' && active !== null) {
      const r = through(active.shape, step.vertices, step.triangles, step.uvs);
      if (r !== null) rows.push([step.slot, step.attachment, r.clipped ? 1 : 0, r.vertices.map(round), r.uvs.map(round), r.triangles]);
    }
    if (active !== null && active.end === step.slot) active = null;
  }
  const drawnWhy = undrawn.length === 0
    ? null
    : `${undrawn.join('; ')} — the runtime's coverage of a polygon that is not simple is its own triangulation's, measured not to be the polygon's area (src/core/clipping.ts)`;
  const drawn = drawnWhy === null ? rows : null;
  if (refused.length > 0) {
    return { rows: null, why: `${refused.join('; ')} — the runtime decomposes such a polygon into convex pieces of its own choosing, or clips the outside of an inverse one, and neither was reproduced from the dump (src/core/clipping.ts)`, drawn, drawnWhy };
  }
  return { rows, why: null, drawn, drawnWhy };
}
