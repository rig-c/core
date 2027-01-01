/**
 * What each region of an atlas draws, in page texels, and whether two of those
 * drawings overlap — the reading `A49_PACKED_FOOTPRINTS_DO_NOT_OVERLAP` makes
 * (issue #1099, the gate half of `--pack-shape polygon`).
 *
 * ## The footprint
 *
 * A region's footprint is the part of its page some attachment samples:
 *
 *   * a region a **mesh** names (its `path`, else its name, and every frame of
 *     its `sequence` — the lookups `./region_lookups.ts` makes, the loader's
 *     own) draws the mesh's hull loop — its first `hullLength / 2` UVs, closed
 *     last to first — and each of its triangles; a **linked mesh** draws its
 *     source's, which is what `MeshEntry.regionUVs` and `triangles` already
 *     hold for one. A UV `(u, v)` lands on the page where
 *     `MeshAttachment.computeUVs` puts it, times the page size: the default
 *     case of `computeUvs` in `src/core/uvs.ts`, which the core suite holds to
 *     the runtime — `x = region.x − offsetX + u · originalWidth`,
 *     `y = region.y − (originalHeight − offsetY − height) + v · originalHeight`;
 *   * a region a **region attachment** names draws its whole rectangle, and so
 *     does a region **nothing** names (a frame no attachment reaches, the second
 *     of two regions with one name — the runtime's lookup returns the first);
 *   * a region is its rectangle, too, wherever the mesh cannot be read as a
 *     polygon over it: a mesh whose UVs leave 0..1, a hull or triangle list
 *     that does not index its vertices, a region turned by `rotate:` (the hull
 *     is not turned here; A06 refuses rotation under the profile this runs
 *     in), and every region at all when a skin entry's `sequence` is one the
 *     lookup walk will not guess at — then which regions a mesh reaches is not
 *     known, and the rectangle is the reading that assumes nothing.
 *
 * Those fallbacks are the packer's (`packFootprints` in `src/atlas.ts`), and
 * every one of them is the rectangle — the footprint A06's tiling clause gave
 * every region before this reading existed.
 *
 * ## The overlap, and why it is exactly A06's statement for rectangles
 *
 * Two regions on one page are refused when their rectangles' interiors overlap
 * **and** their footprints' interiors overlap. Touching is not overlapping, as
 * A06 never refused two rectangles that share an edge. A hull lies inside its
 * rectangle wherever it is read as a hull (UVs in 0..1, offsets 0, which is
 * every region rigc packs), so a footprint overlap implies a rectangle overlap;
 * the rectangle test runs first anyway, so that "nothing A06 accepted is
 * refused" is a property of this code rather than of the art.
 *
 * Each footprint is cut into convex pieces — a rectangle is one, a triangle is
 * one, a hull loop is ear-clipped into triangles — and two footprints overlap
 * when some piece of one and some piece of the other do. Two convex pieces are
 * apart when an edge normal of either separates their projections (the
 * separating-axis theorem, complete for two convex polygons in the plane).
 * Every such comparison is made `FOOTPRINT_SLACK` texels in favour of
 * "apart", the packer's own constant: the coordinates are doubles (a UV as the
 * file writes it times an integer size), so a pair that merely touches may
 * compute as overlapping by a few ulps, and a touch is what A06 accepts.
 * Integer rectangles are exact either way.
 *
 * Links nothing from the runtime.
 */
export { type PagePoint, earClip } from './footprints/polygon.ts';
export { type PageRect, type RegionFootprint, pageRectOf, regionFootprints } from './footprints/regions.ts';
export { type FootprintOverlap, piecesOverlap, rectanglesOverlap, footprintOverlap } from './footprints/overlap.ts';
