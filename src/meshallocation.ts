/**
 * Where a mesh's vertices sit, read as five `undeclared` rows of
 * `mesh-quality-report/1` (issue #1280, Stage B of #1271): docs/MESH_REDUCTION.md
 * §8, *Measured — spatial measurements of allocation*, gives each definition
 * and the fixtures it separates; this module computes them for
 * `measureMeshQuality` (`src/meshquality.ts`), which turns them into rows.
 *
 * - `MQ_GRADE` — the largest |h_u − h_v| / L over the mesh's edges, h a
 *   vertex's mean incident edge length: an uncontrolled transition, dense
 *   beside sparse, whether or not the density is justified.
 * - `MQ_MIN_ANGLE_P10` — the tenth percentile of the triangles' smallest
 *   angles: the sliver fans a dense boundary leaves against an emptied interior.
 * - `MQ_ALLOCATION_CONTRAST` — Δ, the share of the dense vertices removable
 *   alone by a half-edge collapse judged against declared needs only, minus
 *   that share among the rest; economy E, the share of all, beside it.
 * - `MQ_DEFORM_LOAD` — the largest L · Δshare · θ / 4 over the edges: the chord
 *   error bound of the mesh's own weight field under the declared amplitude.
 *   A location reading; it is not predicted motion (§8's correction).
 * - `MQ_BOUNDARY_NECESSARY` — B\*, the fewest vertices of the reference hull a
 *   closed outline can keep with every skipped run within the declared
 *   deviation of its chord both ways and no art pixel centre cut off.
 *
 * None of them takes a bound: there is no field to declare one in, so every
 * row is `undeclared` when measured and `not-measurable`, with a reason
 * naming what is missing, when not. None is required, so none can block a
 * step, refuse a source or satisfy acceptance.
 *
 * Pure, as `src/meshquality.ts` is: no clock, no randomness, no runtime. Every
 * loop runs in index order and every sort breaks its ties by index, so one
 * input reads one answer (A18's standard).
 *
 * ⚠️ This module and `src/meshquality.ts` import each other. As with
 * `src/mesh.ts`, it is safe only because neither reads the other's bindings at
 * the top level: every use is inside a function.
 */
import { regionEdgeBound, type MotionAmplitude, type RefinementRegion } from './meshquality.ts';
import type { AllocationArt, AllocationPlant, Pt, Reading, Weights } from './meshallocation/contract.ts';
import { measureContrast, type AllocationContrast } from './meshallocation/contrast.ts';

export type { AllocationArt, AllocationPlant, Reading } from './meshallocation/contract.ts';
export { gradeMax, minAngleP10, smallestAngles } from './meshallocation/metrics.ts';
export { deformLoad, PairAmplitudes, shareJump } from './meshallocation/amplitude.ts';
export { shortcutTest } from './meshallocation/shortcuts.ts';
export { boundaryNecessity, boundaryNecessityOnce, type BoundaryNecessity } from './meshallocation/boundary.ts';
export type { AllocationContrast } from './meshallocation/contrast.ts';

/** Only the entry reads the region rule from the report module, and only at call time. */
export function allocationContrast(
  points: readonly Pt[],
  triangles: readonly number[],
  hull: number,
  weights: Weights,
  delta: number,
  art: AllocationArt,
  regions: readonly RefinementRegion[],
  declared: MotionAmplitude,
  gradation: number,
  silhouette: number[],
  plant: AllocationPlant | null,
): Reading<AllocationContrast> {
  return measureContrast(regionEdgeBound, points, triangles, hull, weights, delta, art, regions, declared, gradation, silhouette, plant);
}
