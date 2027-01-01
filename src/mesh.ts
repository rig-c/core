/**
 * Public mesh entry. Geometry builders and measurements depend directly on
 * their shared primitives. Only the entry binds the result to model types.
 * CUR128 plants a change in segmentDistance here. CT14 exercises this entry
 * with the fill in mesh/silhouette.ts changed in its private copy.
 */
import type { ModelBinding, ModelVertices } from './model.ts';
import { MeshError, r6, type MeshGeometry, type MeshVertexWeight } from './mesh/geometry.ts';
import { traceAlphaOutline } from './mesh/silhouette.ts';
import { contourFromTrace, type ContourSpecInput } from './mesh/contour.ts';
import {
  falloffWeights, influenceWeights, type EntrySegment, type InfluencePlant, type InfluenceShares,
  type SegmentsFalloff, type SegmentsInfluence, type WorldSegment,
} from './mesh/weights.ts';

export { traceAlphaOutline };
export * from './mesh/mask.ts';
export * from './mesh/polygon.ts';
export * from './mesh/raster.ts';
export * from './mesh/geometry.ts';
export * from './mesh/ring.ts';
export * from './mesh/ribbon.ts';
export * from './mesh/grid.ts';
export { earClip } from './mesh/triangulation.ts';
export * from './mesh/fit.ts';
export * from './mesh/outline.ts';
export * from './mesh/lattice.ts';
export { CONTOUR_MIN_COVERAGE, type ContourSpecInput } from './mesh/contour.ts';
export {
  influencePull, type EntrySegment, type InfluencePlant, type InfluenceShares,
  type SegmentsFalloff, type SegmentsInfluence, type WorldSegment,
} from './mesh/weights.ts';

export * from './meshquality.ts';
export * from './meshreduce.ts';
export * from './meshskinning.ts';

/**
 * Build a mesh cut to the part's own alpha silhouette.
 *
 * Trace, simplify, push out, clamp to the window, triangulate, and then MEASURE
 * the result against the mask it came from. Every vertex is pinned to the slot
 * bone at weight 1 — see mesh/contour.ts for why that is the whole weighting
 * model and what to reach for instead when a bone has to bend the art.
 */
export function buildContourMesh(input: ContourSpecInput): MeshGeometry {
  return contourFromTrace(input, traceAlphaOutline);
}

/**
 * One bone a weighted vertex can bind to: its NAME, and its world inverse.
 *
 * It carried the bone's index into the emitted bone array until issue #917; the
 * index is the Spine emitter's now (`emitVertices` in `src/emit_spine.ts`), so a
 * binding made here names its bone and survives a bone inserted ahead of it.
 */
export interface MeshBoneRef {
  name: string;
  /** Spine world point -> this bone's local space, at the setup pose. */
  toBind: (worldX: number, worldY: number) => [number, number];
}

/**
 * Bind a generated mesh's vertices to their bones by name: per vertex, one
 * `{ bone, x, y, weight }` per influence, `x, y` the vertex in that bone's LOCAL
 * setup space and `weight` on the generator's grid (`r6`).
 *
 * Bind coordinates are in each bone's LOCAL space, so a rotated bone needs a real
 * inverse transform — see `src/transform.ts` for why the old "world minus origin"
 * shortcut had to go and what it would have failed like.
 *
 * Returned as the model's `ModelVertices`, weighted, and not as Spine's run: the
 * run's bone INDEX is written by the Spine emitter at emission (issue #917), and
 * the encoding it chooses by a length comparison alone is said here outright.
 * The caller puts the numbers on the float32 grid, as it did the run's.
 */
export function bindWeightedVertices(
  geometry: MeshGeometry,
  /** Part-local pixel -> Spine world. */
  toWorld: (x: number, y: number) => [number, number],
  bones: { anchor: MeshBoneRef; controls: MeshBoneRef[] },
): Extract<ModelVertices, { weighted: true }> {
  const bindings: ModelBinding[][] = [];
  geometry.points.forEach(([px, py], i) => {
    const [wx, wy] = toWorld(px, py);
    const vertex: ModelBinding[] = [];
    for (const { bone, control, weight } of geometry.weights[i]) {
      const ref = bone === 'anchor' ? bones.anchor : bones.controls[control ?? 0];
      if (!ref) throw new MeshError(`vertex ${i} binds to control bone ${control ?? 0}, which the rig does not have`);
      const [bx, by] = ref.toBind(wx, wy);
      vertex.push({ bone: ref.name, x: bx, y: by, weight: r6(weight) });
    }
    bindings.push(vertex);
  });
  return { weighted: true, bindings };
}

/**
 * Distance from `p` to the segment `a -> b`, a zero-length segment being its point.
 * Promised through `rig-c/mesh` (issue #1450). All three points must use the
 * same coordinate frame and length unit; the returned non-negative distance
 * uses that unit. The segments compiler supplies setup-world points in part
 * pixels, measured through its exact setup frame.
 *
 * `sqrt(dx*dx + dy*dy)` rather than `Math.hypot`, whose last bit can differ:
 * a weight is written on a 6-decimal grid, and that is where one ulp becomes a
 * different number in the file.
 */
export function segmentDistance(p: readonly [number, number], a: readonly [number, number], b: readonly [number, number]): number {
  if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(a[0]) ||
      !Number.isFinite(a[1]) || !Number.isFinite(b[0]) || !Number.isFinite(b[1])) {
    throw new MeshError(`segmentDistance requires finite coordinates, got point (${p}) and segment (${a}) to (${b})`);
  }
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const len2 = abx * abx + aby * aby;
  let t = 0;
  if (len2 > 0) {
    t = ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby) / len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
  }
  const dx = p[0] - (a[0] + t * abx);
  const dy = p[1] - (a[1] + t * aby);
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * The shares on one vertex, strongest first and closing at exactly 1 on the
 * generator's 6-decimal grid — or, when every share the kept bones carry is
 * under `minWeight`, the unrounded shares that were dropped, for the refusal to
 * print. A vertex is never given a bone the falloff did not choose.
 */
export function segmentShares(
  p: readonly [number, number],
  segments: readonly WorldSegment[],
  falloff: SegmentsFalloff,
): { weights: MeshVertexWeight[] } | { dropped: Array<{ bone: number; share: number }> } {
  return falloffWeights(segmentDistance, p, segments, falloff);
}

/**
 * The shares on one vertex under an `influence` block — see mesh/weights.ts.
 * The three-argument call is promised through `rig-c/mesh` (issue #1450). `p`
 * and every segment endpoint share one frame; `radius` uses that frame's length
 * unit. `bone` indexes the caller's distinct mesh-bone list and `entry` indexes
 * its authored segment entries. Returned mesh weights use `bone: 'control'`
 * and `control` for that same distinct-bone index. Returns weights closing at one
 * on the six-decimal grid, with the pre-cap in-reach bone count; or the nearest
 * bone and its distance in the input unit when no link reaches the vertex.
 * The compiler uses exact setup-world positions measured in part pixels.
 * `plant` exists for the selftest's negative controls: each key switches one
 * step off, so a control can show its own check going red on weights that
 * break exactly that step. A build never passes it.
 */
export function influenceShares(
  p: readonly [number, number],
  segments: readonly EntrySegment[],
  influence: SegmentsInfluence,
  plant: InfluencePlant = {},
): InfluenceShares {
  return influenceWeights(segmentDistance, p, segments, influence, plant);
}
