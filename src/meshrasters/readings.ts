/**
 * Overshoot and holes against one filled silhouette: the covered centre
 * outside it furthest from it (the first in pixel order among equals; −1 when
 * none) with its squared distance, and the covered centres inside it that are
 * not art — how many, and the first in pixel order (−1 when none).
 */
export interface SilhouetteReading {
  overAt: number;
  overSq: number;
  holes: number;
  holeAt: number;
}

/**
 * What one step's coverage reads, from either path: the covered pixel centres,
 * their distance transform, the covered art pixels, whether any centre is
 * covered, the uncovered art pixel furthest from the covered set (the first in
 * pixel order among equals; −1 when none) with its squared distance, the
 * silhouette reading at either connectivity, and the 4-connected art islands
 * the coverage touches — how many, and the second-smallest label among them
 * (0 when fewer than two).
 */
export interface CoverageReading {
  covered: Uint8Array;
  toCovered: Float64Array;
  coveredArt: number;
  anyCovered: boolean;
  undercut: { at: number; sq: number };
  silhouette(connectivity: 4 | 8): SilhouetteReading;
  islandsTouched: number;
  secondIsland: number;
}

/** How a step-rasters object came by each reading, and what it redid. */
export interface StepRasterTally {
  /** Coverage readings handed out. */
  readings: number;
  /** Readings built from nothing: the first, and any whose triangles differ from the last in more than they share. */
  rebuilt: number;
  /** Readings carried from the last one by the triangles that differ. */
  carried: number;
  /** Triangles drawn (taken away or added) by carried readings. */
  trianglesDrawn: number;
  /** Triangles a carried reading did not draw because the last reading held them already. */
  trianglesKept: number;
  /** Pixel centres whose coverage changed between readings. */
  pixelsFlipped: number;
  /** Columns and rows of the distance transform carried readings redid. */
  columnsRedone: number;
  rowsRedone: number;
  /** Outline deviations measured, and handed back because the outline and the polygon it is read against equal the last ones. */
  outlinesMeasured: number;
  outlinesReused: number;
  /** Point-to-edge distance lists an outline measurement asked for, and how each was had: handed back whole, carried edge by edge from the last list of the same point, or computed. */
  distanceLists: number;
  distanceListsReused: number;
  distanceListsCarried: number;
  /** Edges a carried list took from the last list of its point, and edges it computed because the edge is new. */
  edgesCarried: number;
  edgesComputed: number;
  /** Region pixel sets (`regionPixels`) computed, and handed back because the polygon equals one already read. */
  regionSetsComputed: number;
  regionSetsReused: number;
  /** Region polygons checked for a self-intersection (`polygonCrossing`), and checks handed back for an equal polygon. */
  polygonChecksComputed: number;
  polygonChecksReused: number;
  /** Region edge readings (`regionEdges`): an edge's answers carried from the last reading of its region, or computed. */
  regionEdgesCarried: number;
  regionEdgesComputed: number;
  /** Fill readings (`regionFill`): the region pixels in the hull handed back for an equal hull, carried by the hull edges that changed, or measured from nothing; and pixels measured again inside a changed hull's box. */
  fillHullsReused: number;
  fillHullsCarried: number;
  fillHullsMeasured: number;
  fillHullPixelsMeasured: number;
  /** Fill readings whose nearest-vertex distances were built from nothing, and pixels carried or measured again in the others. */
  fillNearestRebuilt: number;
  fillNearestCarried: number;
  fillNearestMeasured: number;
}

/**
 * A fault planted on purpose in the carried path, for the mesh-quality
 * controls to show they catch it: one added triangle not drawn, one changed
 * column or row of the distance transform not redone, an outline reading
 * reused when only the vertex counts match, or a region's art pixels handed
 * back, or a region polygon's self-intersection check handed back, for a
 * polygon that only has as many vertices as one read before, or a region
 * edge's answers carried from an edge that shares only its first end,
 * the region pixels near a changed hull edge not measured again, or a pixel's
 * nearest vertex kept after that vertex was removed. `reduceMesh` plants none.
 */
export type StepRasterPlant = 'skip-a-triangle' | 'skip-a-column' | 'skip-a-row' | 'stale-outline' | 'skip-an-edge' | 'stale-region' | 'stale-polygon-check' | 'stale-region-edge' | 'stale-fill-hull' | 'stale-fill-nearest';

/**
 * One outline slot's carried distances (`src/meshquality.ts`, `hausdorff`): a
 * directed Hausdorff reading asks, for points along one polygon, the distance
 * to every edge of the other, and those lists are kept from the last reading
 * of the slot by the point they were asked for, keyed by its exact
 * coordinates.
 *
 * - `toAgainst` — lists of distances to the edges of the polygon the outline
 *   is read against (fixed for a reduction). Kept while that polygon is equal;
 *   an entry not asked for by the last two readings is dropped.
 * - `toOutline` — lists of distances to the outline's own edges, which a step
 *   changes. Kept for the last reading's outline only, with its edges
 *   (`outlineEdges`, keyed by both ends), so the next reading copies each
 *   distance whose edge it still has and computes the rest.
 */
export interface OutlineMemo {
  against: Float64Array | null;
  toAgainst: Map<string, { list: Float64Array; used: number }>;
  outlineEdges: Map<string, number> | null;
  toOutline: Map<string, Float64Array>;
  readings: number;
}

/** A region edge's answers, as `src/meshquality.ts`'s `regionRows` reads them; a field absent is not yet computed. */
export interface RegionEdgeRecord {
  /** `segmentMeetsPolygon` of the edge against the closed polygon. */
  meets?: boolean;
  /** The edge's distance from the closed polygon when the region holds it (`edgeIsHeldByRegion`), else null. */
  held?: number | null;
}

export interface RegionEdgeReading {
  entry(a: readonly [number, number], b: readonly [number, number]): RegionEdgeRecord;
}

/** What `regionFill` is handed: the definitions it reads, which stay `src/meshquality.ts`'s. */
export interface RegionFillQuestion {
  /** The region's art pixels, ascending (`regionPixels`). */
  pixels: Int32Array;
  /** The centre of art pixel `i`, in the hull's units. */
  centre(i: number): readonly [number, number];
  hull: ReadonlyArray<readonly [number, number]>;
  points: ReadonlyArray<readonly [number, number]>;
  /** Does the centre of art pixel `i` lie in the closed hull? */
  inHull(i: number): boolean;
  /** The distance from the centre of art pixel `i` to `p`. */
  distance(i: number, p: readonly [number, number]): number;
}

/** The region pixels in the hull, ascending, and each one's distance to its nearest vertex. */
export interface RegionFillReading {
  inside: Int32Array;
  nearest: Float64Array;
}
