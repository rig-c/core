/**
 * The art-derived rasters one mesh measurement reads — every quantity of
 * `measureMeshQuality`'s raster rows (`src/meshquality.ts`) whose only input is
 * the art: the art bits at the threshold, the filled silhouette at both
 * background connectivities and each one's distance transform, the
 * 4-connected island labels, and the traced outline in drawing pixels.
 *
 * ## Why it is a value and not a cache
 *
 * `reduceMesh` measures one candidate per step against art that never changes
 * within the call, and recomputing these per step was nearly all of its cost
 * (issue #1240: 98.98 % of a 1101-step call's samples in the measurement, at
 * least 40 % in functions of the art alone). So the call takes them once, at
 * admission, and hands this object to every measurement it makes. There is no
 * module-level cache and no hidden state: the object is created by the caller,
 * passed explicitly, and dropped with the call. `measureMeshQuality` itself
 * makes a fresh one per call, so its behaviour is the uncached one.
 *
 * Each quantity is computed on first read and kept, so a measurement that
 * never reaches a row (a source that is not one loop, art under its sample
 * floor) computes no more than it did before. `tally` counts every
 * computation and every measurement handed the object — the count a control
 * reads to see that a reduction computed each quantity once.
 *
 * ## What it is taken at, and the refusal
 *
 * The object holds the `ArtInput` it was made from. A measurement handed it
 * for a different art is refused, not served stale numbers: the mask array,
 * the mask's size, the threshold and the frame's scale and size are each
 * compared, and a difference is `REDUCE_ART_RASTERS_MISMATCH` naming the field,
 * the value the rasters were taken at and the value the input requires
 * (`checkArtRasters`, `src/meshquality.ts`).
 *
 * Not re-exported by `src/mesh.ts`: nothing here is on `rig-c/mesh`.
 */
import { MeshError } from './mesh/geometry.ts';
import { artOf, fillEnclosed, labelIslands } from './mesh/mask.ts';
import { prunePolygon } from './mesh/polygon.ts';
import { squaredDistanceToSet } from './mesh/raster.ts';
import { traceAlphaOutline } from './mesh/silhouette.ts';
import type { ArtInput } from './meshquality/contract.ts';
import { checkGrid } from './meshrasters/bounds.ts';
import { coverageReader } from './meshrasters/coverage.ts';
import { fillReader } from './meshrasters/fill.ts';
import { polygonReaders } from './meshrasters/polygons.ts';
import type {
  CoverageReading, OutlineMemo, RegionEdgeReading, RegionFillQuestion, RegionFillReading, StepRasterPlant, StepRasterTally,
} from './meshrasters/readings.ts';

export type {
  CoverageReading, OutlineMemo, RegionEdgeReading, RegionEdgeRecord, RegionFillQuestion, RegionFillReading,
  SilhouetteReading, StepRasterPlant, StepRasterTally,
} from './meshrasters/readings.ts';

/** How many times each quantity was computed, and how many measurements were handed the object. */
export interface ArtRasterTally {
  /** Measurements that read the object (each after its own check). */
  uses: number;
  artBits: number;
  fills: number;
  toFilled8: number;
  toFilled4: number;
  islands: number;
  traced: number;
}

/** The traced art outline in drawing pixels, pruned — or the tracer's refusal, as its message. */
export type TracedArt = { outline: Array<[number, number]> } | { refused: string };

export interface ArtRasters {
  /** The art these were taken from: its mask array, size, threshold and frame. */
  readonly art: ArtInput;
  readonly tally: ArtRasterTally;
  /** `artOf(mask, threshold)`: 1 where alpha >= threshold. */
  artBits(): Uint8Array;
  /** The number of art pixels in `artBits()`. */
  artCount(): number;
  /** `fillEnclosed` of the art at both background connectivities, and whether they differ anywhere. */
  fills(): { fill8: Uint8Array; fill4: Uint8Array; differ: boolean };
  /** `squaredDistanceToSet` of the filled silhouette at one connectivity. */
  toFilled(connectivity: 4 | 8): Float64Array;
  /** `labelIslands` of the art: 4-connected labels, 1-based, and each island's size. */
  islands(): { label: Int32Array; sizes: number[] };
  /** `traceAlphaOutline` at the threshold, carried to drawing pixels by `pageScale` and pruned. */
  traced(): TracedArt;
}

/**
 * The rasters of one art, each computed on first read. Reads nothing at
 * construction, so it may be made before the art is validated; direct reads
 * check the grid before computing a raster.
 */
export function artRastersOf(art: ArtInput): ArtRasters {
  const tally: ArtRasterTally = { uses: 0, artBits: 0, fills: 0, toFilled8: 0, toFilled4: 0, islands: 0, traced: 0 };
  let bits: { bits: Uint8Array; count: number } | null = null;
  let fills: { fill8: Uint8Array; fill4: Uint8Array; differ: boolean } | null = null;
  let toFilled8: Float64Array | null = null;
  let toFilled4: Float64Array | null = null;
  let islands: { label: Int32Array; sizes: number[] } | null = null;
  let traced: TracedArt | null = null;
  const artBitsOf = (): { bits: Uint8Array; count: number } => {
    if (bits === null) {
      checkGrid(art);
      tally.artBits++;
      const b = artOf(art.mask, art.threshold);
      let count = 0;
      for (const bit of b) count += bit;
      bits = { bits: b, count };
    }
    return bits;
  };
  const fillsOf = (): { fill8: Uint8Array; fill4: Uint8Array; differ: boolean } => {
    if (fills === null) {
      tally.fills++;
      const { width: w, height: h } = art.mask;
      const b = artBitsOf().bits;
      const fill8 = fillEnclosed(b, w, h, 8).filled;
      const fill4 = fillEnclosed(b, w, h, 4).filled;
      let differ = false;
      for (let i = 0; i < fill8.length; i++) {
        if (fill8[i] !== fill4[i]) {
          differ = true;
          break;
        }
      }
      fills = { fill8, fill4, differ };
    }
    return fills;
  };
  return {
    art,
    tally,
    artBits: () => artBitsOf().bits,
    artCount: () => artBitsOf().count,
    fills: fillsOf,
    toFilled: (connectivity) => {
      const { width: w, height: h } = art.mask;
      if (connectivity === 8) {
        if (toFilled8 === null) {
          tally.toFilled8++;
          toFilled8 = squaredDistanceToSet(fillsOf().fill8, w, h);
        }
        return toFilled8;
      }
      if (toFilled4 === null) {
        tally.toFilled4++;
        toFilled4 = squaredDistanceToSet(fillsOf().fill4, w, h);
      }
      return toFilled4;
    },
    islands: () => {
      if (islands === null) {
        tally.islands++;
        islands = labelIslands(artBitsOf().bits, art.mask.width, art.mask.height);
      }
      return islands;
    },
    traced: () => {
      if (traced === null) {
        checkGrid(art);
        const scale = art.frame?.pageScale;
        if (!Number.isFinite(scale) || scale <= 0) throw new MeshError(`RASTER_SCALE: art.frame.pageScale is ${scale}, required a finite number greater than zero`);
        tally.traced++;
        try {
          const t = traceAlphaOutline(art.mask, art.threshold);
          traced = { outline: prunePolygon(t.outline.map(([x, y]): [number, number] => [x / scale, y / scale])) };
        } catch (err) {
          if (!(err instanceof MeshError)) throw err;
          traced = { refused: err.message };
        }
      }
      return traced;
    },
  };
}

/**
 * The per-step state of one reduction (issue #1246): the last coverage
 * reading and the last outline deviations, so the next measurement redoes only
 * what its mesh changed. Like `ArtRasters` it is a value made by the caller,
 * passed explicitly and dropped with the call; nothing is kept at module level.
 *
 * ## Why every reading equals the full one
 *
 * A reduction step changes the triangles of one vertex's link and nothing
 * else, yet the full measurement redraws every triangle and redoes the whole
 * distance transform. Here each quantity is carried from the last reading by a
 * rule under which it is the same function of the same input:
 *
 * - **Coverage** is held as a count per pixel centre of the triangles whose
 *   centre test (`triangleRasterBox`, `pixelCentreInTriangle` — the rule
 *   `rasteriseTriangles` reads) holds there. The triangles are compared with
 *   the last reading's as a multiset keyed by their three corners' exact
 *   coordinates in the order given (a zero's sign included); a triangle taken
 *   away is drawn with −1 and one added with +1, so every count is the exact
 *   number of triangles covering that centre, and a centre is covered exactly
 *   when its count is positive — `rasteriseTriangles`'s union.
 * - **The distance transform** is `squaredDistanceToSet`'s two passes
 *   (`distancePassesOf`). A column's pass reads that column of the coverage
 *   alone, so only columns holding a flipped centre are redone; a row's pass
 *   reads that row of the column results alone, so only rows where a redone
 *   column's value changed are redone. Every other value is the output of the
 *   same pass over the same input.
 * - **Covered art and islands** are integer counts updated at each flipped
 *   centre: art pixels covered, centres covered, and covered pixels per island
 *   label; the islands touched are the labels whose count is positive.
 * - **Outline deviations** (`outline`) are handed back only when the outline
 *   and the polygon it is read against are equal, coordinate by coordinate
 *   with a zero's sign, to the last ones of that slot — the same pure function
 *   of the same input.
 *
 * - **A region's art pixels** (`regionPixels`, issue #1253) — the art pixels
 *   whose centre lies in a region's closed polygon, which `MQ_FILL_DISTANCE`
 *   reads — are a function of the art and the polygon alone, so a set is
 *   handed back whenever the polygon equals, coordinate by coordinate with a
 *   zero's sign, one already read through this object. A region polygon's
 *   self-intersection check (`polygonCrossing`), a function of the polygon
 *   alone, is handed back the same way.
 * - **A region's edge answers** (`regionEdges`, issue #1253) — whether an
 *   edge meets the closed polygon, and whether the region holds it and how far
 *   it lies — are functions of the edge's two ends and the region's polygon and
 *   band alone, so each is carried from the last reading of that region for an
 *   edge with both ends equal, coordinate by coordinate, in the same order.
 * - **A region's fill distances** (`regionFill`, issue #1253) — which of its
 *   art pixels lie in the hull, and each one's distance to the nearest vertex.
 *   Whether a pixel lies in the hull is measured again only inside the box of
 *   the hull edges that changed (directed, both ends exact), widened by
 *   `HULL_CARRY_MARGIN`: outside it the edges the two hulls share answer the
 *   same, a changed edge is further than the boundary tolerance, and the
 *   changed edges cross a horizontal ray from the pixel an even number of
 *   times between them — none when the pixel is right of, above or below the
 *   box, and when it is left of it, every changed edge that spans its row,
 *   whose count is even because the removed and added edges meet each vertex
 *   an even number of times — so the crossing parity is the last one's.
 *   A pixel's nearest distance is carried by the vertices that differ
 *   from the last reading's, compared as a multiset of exact coordinates: when
 *   the vertex that attained it is still there, the minimum over the vertices
 *   kept is the last minimum, and the new one is the smaller of it and the
 *   distances to the vertices added; when that vertex is gone, the pixel is
 *   measured again over every vertex. A minimum is exact, so either way it is
 *   the same number. A reading whose vertices differ from the last in more than
 *   they share is built from nothing.
 *
 * A reading whose triangles differ from the last in more triangles than they
 * share is built from nothing, as the first one is; which way a reading is
 * built changes its cost and never its values.
 */
export interface StepRasters {
  readonly rasters: ArtRasters;
  readonly tally: StepRasterTally;
  /** The coverage reading of these triangles over the drawing-pixel `points`; its arrays are valid until the next reading. */
  coverage(points: Array<[number, number]>, triangles: number[]): CoverageReading;
  /** The fault planted for a control, or null. */
  readonly plant: StepRasterPlant | null;
  /**
   * `measure(memo)`'s value, or the last one of `slot` when `outline` and
   * `against` equal the last ones exactly; `memo` is the slot's carried
   * distances, which `measure` reads and keeps current.
   */
  outline<T>(slot: string, outline: ReadonlyArray<readonly [number, number]>, against: ReadonlyArray<readonly [number, number]>, measure: (memo: OutlineMemo) => T): T;
  /**
   * `compute()`'s value — the art pixels, ascending, whose centre lies in the
   * closed `polygon` — or the set already computed for a polygon equal to it
   * coordinate by coordinate. The art is this object's, so the polygon is the
   * whole of the key.
   */
  regionPixels(polygon: ReadonlyArray<readonly [number, number]>, compute: () => Int32Array): Int32Array;
  /** `compute()`'s value — `findSelfIntersection` of `polygon` — or the one already computed for a polygon equal to it coordinate by coordinate. */
  polygonCrossing(polygon: ReadonlyArray<readonly [number, number]>, compute: () => [number, number] | null): [number, number] | null;
  /**
   * One reading's answers per edge for the region with this polygon and band:
   * `entry(a, b)` is the edge's record, carried from the last reading of the
   * region when an edge with the same two ends (exact coordinates, this order)
   * was read there, else empty for the caller to fill. Records not read again
   * are dropped at the next reading.
   */
  regionEdges(polygon: ReadonlyArray<readonly [number, number]>, transition: number): RegionEdgeReading;
  /** The region's fill reading, carried from the last one of the region with this polygon; valid until the next. */
  regionFill(polygon: ReadonlyArray<readonly [number, number]>, question: RegionFillQuestion): RegionFillReading;
}

/** Step rasters over `rasters`' art. Reads nothing until the first reading. */
export function stepRastersOf(rasters: ArtRasters, plant: StepRasterPlant | null = null): StepRasters {
  const tally: StepRasterTally = {
    readings: 0,
    rebuilt: 0,
    carried: 0,
    trianglesDrawn: 0,
    trianglesKept: 0,
    pixelsFlipped: 0,
    columnsRedone: 0,
    rowsRedone: 0,
    outlinesMeasured: 0,
    outlinesReused: 0,
    distanceLists: 0,
    distanceListsReused: 0,
    distanceListsCarried: 0,
    edgesCarried: 0,
    edgesComputed: 0,
    regionSetsComputed: 0,
    regionSetsReused: 0,
    polygonChecksComputed: 0,
    polygonChecksReused: 0,
    regionEdgesCarried: 0,
    regionEdgesComputed: 0,
    fillHullsReused: 0,
    fillHullsCarried: 0,
    fillHullsMeasured: 0,
    fillHullPixelsMeasured: 0,
    fillNearestRebuilt: 0,
    fillNearestCarried: 0,
    fillNearestMeasured: 0,
  };
  const { outline, regionPixels, polygonCrossing, regionEdges } = polygonReaders(rasters.art, tally, plant);
  return {
    rasters,
    tally,
    coverage: coverageReader(rasters, tally, plant),
    plant,
    outline,
    regionPixels,
    polygonCrossing,
    regionFill: fillReader(rasters.art, tally, plant),
    regionEdges,
  };
}
