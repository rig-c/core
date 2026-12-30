import { checkPixels, type RasterGrid } from './bounds.ts';
import { coordKey, flat, pointKey, samePolygon } from './coordinates.ts';
import type { RegionFillQuestion, RegionFillReading, StepRasterPlant, StepRasterTally } from './readings.ts';

/**
 * How far beyond the box of a hull's changed edges a pixel centre must lie for
 * its answer to be carried, in the hull's units. Far larger than any rounding
 * of a crossing's abscissa and than the boundary tolerance the test reads.
 */
const HULL_CARRY_MARGIN = 1;

/** One region's carried fill state: the pixels it was read for, the hull and the positions inside it, and per pixel the nearest vertex. */
interface FillSlot {
  polygon: Float64Array;
  pixels: Int32Array;
  /** The last hull's directed edges by both ends' exact coordinates, with their counts, and per pixel whether it lay in that hull. */
  hullEdges: Map<string, { a: readonly [number, number]; b: readonly [number, number]; n: number }> | null;
  inHull: Uint8Array;
  points: Map<string, { p: readonly [number, number]; n: number }> | null;
  nearest: Float64Array;
  nearX: Float64Array;
  nearY: Float64Array;
}

export function fillReader(art: RasterGrid, tally: StepRasterTally, plant: StepRasterPlant | null) {
  const fillSlots: FillSlot[] = [];
  return (polygon: ReadonlyArray<readonly [number, number]>, q: RegionFillQuestion): RegionFillReading => {
    checkPixels(art, q.pixels);
    let slot = fillSlots.find((r) => samePolygon(polygon, r.polygon));
    if (slot === undefined) {
      slot = { polygon: flat(polygon), pixels: q.pixels, hullEdges: null, inHull: new Uint8Array(0), points: null, nearest: new Float64Array(0), nearX: new Float64Array(0), nearY: new Float64Array(0) };
      fillSlots.push(slot);
    }
    const n = q.pixels.length;
    // The vertices, as a multiset of exact coordinates, against the last reading's.
    const points = new Map<string, { p: readonly [number, number]; n: number }>();
    for (const p of q.points) {
      const k = pointKey(p);
      const e = points.get(k);
      if (e === undefined) points.set(k, { p, n: 1 });
      else e.n++;
    }
    const measure = (k: number): void => {
      let best = Infinity;
      let bx = NaN;
      let by = NaN;
      for (const p of q.points) {
        const d = q.distance(q.pixels[k], p);
        if (d < best) {
          best = d;
          bx = p[0];
          by = p[1];
        }
      }
      slot!.nearest[k] = best;
      slot!.nearX[k] = bx;
      slot!.nearY[k] = by;
    };
    // A vertex whose coordinates are gone, and one whose coordinates are new; a count that only moved changes no minimum.
    let gone: Set<string> | null = null;
    const added: Array<readonly [number, number]> = [];
    const samePixels = slot.points !== null && slot.pixels === q.pixels;
    if (samePixels) {
      gone = new Set();
      let kept = 0;
      let differ = 0;
      for (const [k, { p, n: now }] of points) {
        const was = slot.points!.get(k)?.n ?? 0;
        kept += Math.min(was, now);
        differ += Math.max(0, now - was);
        if (was === 0) added.push(p);
      }
      for (const [k, { n: was }] of slot.points!) {
        const now = points.get(k)?.n ?? 0;
        differ += Math.max(0, was - now);
        if (now === 0) gone.add(k);
      }
      if (differ > kept) gone = null;
    }
    if (gone === null) {
      tally.fillNearestRebuilt++;
      slot.pixels = q.pixels;
      slot.nearest = new Float64Array(n);
      slot.nearX = new Float64Array(n);
      slot.nearY = new Float64Array(n);
      for (let k = 0; k < n; k++) measure(k);
    } else {
      for (let k = 0; k < n; k++) {
        if (plant !== 'stale-fill-nearest' && gone.has(`${coordKey(slot.nearX[k])},${coordKey(slot.nearY[k])}`)) {
          tally.fillNearestMeasured++;
          measure(k);
          continue;
        }
        tally.fillNearestCarried++;
        for (const p of added) {
          const d = q.distance(q.pixels[k], p);
          if (d < slot.nearest[k]) {
            slot.nearest[k] = d;
            slot.nearX[k] = p[0];
            slot.nearY[k] = p[1];
          }
        }
      }
    }
    slot.points = points;
    // The pixels in the hull: carried outside the box of the hull edges that changed, measured again inside it.
    const hullEdges = new Map<string, { a: readonly [number, number]; b: readonly [number, number]; n: number }>();
    for (let k = 0; k < q.hull.length; k++) {
      const a = q.hull[k];
      const b = q.hull[(k + 1) % q.hull.length];
      const key = `${pointKey(a)}>${pointKey(b)}`;
      const e = hullEdges.get(key);
      if (e === undefined) hullEdges.set(key, { a, b, n: 1 });
      else e.n++;
    }
    if (!samePixels || slot.hullEdges === null) {
      tally.fillHullsMeasured++;
      slot.inHull = new Uint8Array(n);
      for (let k = 0; k < n; k++) slot.inHull[k] = q.inHull(q.pixels[k]) ? 1 : 0;
    } else {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      const widen = (p: readonly [number, number]): void => {
        minX = Math.min(minX, p[0]);
        maxX = Math.max(maxX, p[0]);
        minY = Math.min(minY, p[1]);
        maxY = Math.max(maxY, p[1]);
      };
      for (const [key, e] of hullEdges) if ((slot.hullEdges.get(key)?.n ?? 0) !== e.n) (widen(e.a), widen(e.b));
      for (const [key, e] of slot.hullEdges) if ((hullEdges.get(key)?.n ?? 0) !== e.n) (widen(e.a), widen(e.b));
      if (minX === Infinity) tally.fillHullsReused++;
      else {
        tally.fillHullsCarried++;
        minX -= HULL_CARRY_MARGIN;
        minY -= HULL_CARRY_MARGIN;
        maxX += HULL_CARRY_MARGIN;
        maxY += HULL_CARRY_MARGIN;
        for (let k = 0; k < n; k++) {
          const c = q.centre(q.pixels[k]);
          if (c[0] < minX || c[0] > maxX || c[1] < minY || c[1] > maxY) continue;
          if (plant === 'stale-fill-hull') continue;
          tally.fillHullPixelsMeasured++;
          slot.inHull[k] = q.inHull(q.pixels[k]) ? 1 : 0;
        }
      }
    }
    slot.hullEdges = hullEdges;
    const kept: number[] = [];
    for (let k = 0; k < n; k++) if (slot.inHull[k]) kept.push(k);
    const inside = new Int32Array(kept.length);
    const nearest = new Float64Array(kept.length);
    kept.forEach((k, j) => {
      inside[j] = q.pixels[k];
      nearest[j] = slot!.nearest[k];
    });
    return { inside, nearest };
  };
}
