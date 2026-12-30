// ---------------------------------------------------------------------------
// contour — a mesh cut to the part's own alpha silhouette
// ---------------------------------------------------------------------------
//
// The ring and the ribbon build a shape the DEFORMATION wants. This one builds
// the shape the ART already is: trace the alpha mask, simplify the outline,
// push it out by a margin, triangulate. What it is for is the case those two
// cannot express — a part whose outline is the interesting thing, where a
// rectangle of region is either too much geometry (a whole quad of transparent
// pixels to blend) or too little (no vertices to move where the silhouette is).
//
// 🚨 **It is geometry, not a deformation model.** Every vertex is pinned to the
// slot bone at weight 1, so a contour mesh at rest draws what the region drew
// and a bone cannot bend it. What it gains over a region is a real outline and
// real triangles: a `deform` timeline has somewhere to push, `hull` states the
// silhouette other tools can read, and the shape is measured rather than
// declared. Bone-driven interior motion is what `ring` is for, and authored
// `weights` is what an editor's own auto-weighting arrives as.
//
// Every claim this builder makes about its own output it MEASURES:
// `measureContourFit` rasterises the emitted triangles against the very mask
// they were traced from and the build is refused unless the triangles cover
// `CONTOUR_MIN_COVERAGE` of the art and stay within the margin the author asked
// for. A mesh that clips the art is the one failure mode that cannot be seen in
// the numbers of a skeleton file, so it is not left to a reader to notice.

import { MeshError, r6, type MeshGeometry, type MeshVertexWeight } from './geometry.ts';
import type { AlphaMask } from './mask.ts';
import { contourOvershootBound, findSelfIntersection, offsetPolygon, prunePolygon, simplifyClosedPolygon, windCounterClockwiseInSpineWorld } from './polygon.ts';
import { triangulateSimplePolygon } from './triangulation.ts';
import { measureContourFit } from './fit.ts';

export interface ContourSpecInput {
  mask: AlphaMask;
  /** Alpha at or above this counts as art. 1 means "any pixel that is not fully transparent". */
  threshold: number;
  /** Douglas-Peucker tolerance, in the drawing's pixels. */
  tolerance: number;
  /** How far the outline is pushed out past the traced silhouette, in the drawing's pixels. */
  margin: number;
  /** Refuse rather than emit more outline vertices than this. */
  maxVertices: number;
  /**
   * The `scale:` the page the mask was lifted off STATES, when that is not 1 —
   * texels per pixel of the drawing. Absent, the mask is the drawing and
   * `tolerance` and `margin` are applied as they are.
   *
   * 📐 Present, the mask is the page's texels, and the two distances are
   * applied as `value × pageScale` texels (issue #779): they are the author's
   * statement, written in the unit every other size in the spec is in, and
   * applying them on a finer or coarser grid unconverted asked a different
   * question of each page — one spec traced 15, 11 and 66 vertices on the
   * declared-size, `scale: 0.5` and `scale: 2` restatements of one drawing.
   * Never a measured ratio: the page's header is what says how big a texel is.
   */
  pageScale?: number;
}

/**
 * The share of the art the triangles must cover, or the build is refused.
 *
 * Not 1. The outline is simplified, and a simplification that could never cut a
 * corner is not a simplification — so the guarantee is a stated fraction and the
 * measured number goes in the report, rather than an exactness nobody can hold.
 */
export const CONTOUR_MIN_COVERAGE = 0.995;

export function contourFromTrace(
  input: ContourSpecInput,
  traceAlphaOutline: (mask: AlphaMask, threshold: number) => {
    outline: Array<[number, number]>;
    artPixels: number;
    islandPixels: number;
    islands: number;
    holePixels: number;
    filled: Uint8Array;
  },
): MeshGeometry {
  const { mask, threshold, tolerance, margin, maxVertices, pageScale } = input;
  const [w, h] = [mask.width, mask.height];
  // The grid the trace runs on, and what the spec's two distances are on it.
  // Off a `scale:` page nothing is multiplied — the mask IS the drawing — so
  // the operands below are the spec's own numbers, to the bit.
  const onGrid = (value: number): number => (pageScale === undefined ? value : value * pageScale);
  const texelTolerance = onGrid(tolerance);
  const texelMargin = onGrid(margin);
  /**
   * The texel figures the trace actually ran at, for a refusal to say beside the spec's own. Handed the operands
   * themselves rather than recomputing them, so the clause cannot state a conversion the trace did not make.
   */
  const applied = (texels: readonly number[]): string =>
    pageScale === undefined
      ? ''
      : ` (the drawing's pixels — applied as ${texels.map((v) => String(r6(v))).join(' and ')} texel(s) of ` +
        `this page, whose scale: ${pageScale} makes a texel ${(1 / pageScale).toFixed(2)}px of the drawing)`;
  /** A count of mask cells: pixels of the drawing, or texels of a `scale:` page. */
  const cells = pageScale === undefined ? 'px' : 'texels';
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 255) {
    throw new MeshError(`the alpha threshold must be a whole number in 1..255, got ${threshold}`);
  }
  if (!(tolerance > 0) || !Number.isFinite(tolerance)) {
    throw new MeshError(`the simplification tolerance must be a positive number of pixels, got ${tolerance}`);
  }
  if (!(margin >= 0) || !Number.isFinite(margin)) throw new MeshError(`the margin must be 0 or more pixels, got ${margin}`);
  if (!Number.isInteger(maxVertices) || maxVertices < 3) {
    throw new MeshError(`maxVertices must be a whole number of at least 3, got ${maxVertices}`);
  }

  // A nonpositive scale can silently turn simplification off. Check the
  // distances after conversion as well as the author's drawing units.
  if (!(texelTolerance > 0) || !Number.isFinite(texelTolerance)) {
    throw new MeshError(`the simplification tolerance must be a positive number of pixels, got ${tolerance}${applied([texelTolerance])}`);
  }
  if (!Number.isFinite(texelMargin)) {
    throw new MeshError(`the margin must be 0 or more pixels, got ${margin}${applied([texelMargin])}`);
  }

  const traced = traceAlphaOutline(mask, threshold);
  // ⭐ A part with no transparent pixel at all, MEASURED rather than read off the
  // PNG's colour type. A truecolour+alpha file whose alpha is 255 everywhere has
  // an alpha channel and no transparency, so the header answers the wrong
  // question — and the silhouette of such a part is the part window, which makes
  // a contour mesh of it a region attachment with extra vertices to pose.
  if (traced.artPixels === w * h) {
    throw new MeshError(
      `every pixel of the ${w}x${h} part reaches alpha ${threshold}, so its silhouette IS the part window and a ` +
        'contour mesh of it is a region attachment with extra vertices — give the art a transparent margin, ' +
        'raise the alpha threshold, or use a region',
    );
  }
  // Islands, named before anything is triangulated. One outline encloses one
  // region, so art scattered over several would come out as missing coverage
  // further down — a true refusal with a message about margins, which is not
  // the thing to change.
  if (traced.islandPixels / traced.artPixels < CONTOUR_MIN_COVERAGE) {
    throw new MeshError(
      `the art is ${traced.islands} separate islands and one outline can only enclose the largest ` +
        `(${traced.islandPixels} of ${traced.artPixels} px, ` +
        `${((traced.islandPixels / traced.artPixels) * 100).toFixed(2)}%) — raise the alpha threshold if the ` +
        'strays are feathering, or give each island its own slot',
    );
  }
  const simplified = simplifyClosedPolygon(traced.outline, texelTolerance);
  const pushed = offsetPolygon(simplified, texelMargin);
  // Clamped to the part window, because a uv outside 0..1 is a different failure
  // (A22) and because there is no art out there to reach for anyway.
  const clamped = pushed.map(
    ([x, y]) => [Math.min(w, Math.max(0, x)), Math.min(h, Math.max(0, y))] as [number, number],
  );
  const points = prunePolygon(clamped).map(([x, y]) => [r6(x), r6(y)] as [number, number]);
  if (points.length < 3) {
    throw new MeshError(
      `the ${w}x${h} silhouette simplified to ${points.length} distinct vertices at tolerance ${tolerance}` +
        `${applied([texelTolerance])}; lower the tolerance`,
    );
  }
  if (points.length > maxVertices) {
    throw new MeshError(
      `the silhouette simplified to ${points.length} vertices at tolerance ${tolerance}${applied([texelTolerance])}, ` +
        `past the ${maxVertices} this mesh allows — raise the tolerance to spend fewer vertices, or raise ` +
        'maxVertices if the shape needs them',
    );
  }
  const crossing = findSelfIntersection(points);
  if (crossing) {
    throw new MeshError(
      `the outline crosses itself: edge ${crossing[0]} meets edge ${crossing[1]} after a margin of ${margin}px` +
        `${applied([texelMargin])} was pushed out of a silhouette narrower than that — lower the margin, or the art ` +
        'has a neck too thin to mesh',
    );
  }
  const triangles = windCounterClockwiseInSpineWorld(points, triangulateSimplePolygon(points));

  // The bound on the grid the fit is measured on: its last term is one cell of
  // that grid, which is why it is derived from the texel figures rather than
  // converted from the drawing's bound afterwards.
  const allowed = contourOvershootBound(texelMargin, texelTolerance);
  const fit = measureContourFit(mask, threshold, traced.filled, points, triangles, allowed + 1);
  if (fit.coverage < CONTOUR_MIN_COVERAGE) {
    throw new MeshError(
      `the mesh covers ${(fit.coverage * 100).toFixed(2)}% of the art (${fit.coveredArt} of ${fit.artPixels} ${cells}), ` +
        `under the ${(CONTOUR_MIN_COVERAGE * 100).toFixed(1)}% a contour mesh guarantees — raise the margin ` +
        `(now ${margin}px) above the tolerance (${tolerance}px), which is how far simplification is allowed to ` +
        `cut inward, or lower the tolerance${applied([texelMargin, texelTolerance])}`,
    );
  }
  if (fit.overshoot > allowed) {
    throw new MeshError(
      `the mesh reaches ${(pageScale === undefined ? fit.overshoot : fit.overshoot / pageScale).toFixed(2)}px past ` +
        `the silhouette, past the ${(pageScale === undefined ? allowed : allowed / pageScale).toFixed(2)}px that a ` +
        `margin of ${margin} and a tolerance of ${tolerance}${applied([texelMargin, texelTolerance])} can produce — the ` +
        'outline is not the one this builder promises, which is a defect in the builder rather than in the art',
    );
  }

  const uvs: number[] = [];
  for (const [x, y] of points) uvs.push(r6(x / w), r6(y / h));
  const weights: MeshVertexWeight[][] = points.map(() => [{ bone: 'anchor', weight: 1 }]);

  return {
    kind: 'contour',
    points,
    uvs,
    triangles,
    weights,
    hullVertices: points.length,
    contour: {
      artPixels: fit.artPixels,
      islandPixels: traced.islandPixels,
      islands: traced.islands,
      holePixels: traced.holePixels,
      tracedVertices: traced.outline.length,
      coverage: r6(fit.coverage),
      overshoot: fit.overshoot,
    },
  };
}
