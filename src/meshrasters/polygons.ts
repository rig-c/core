import { checkPixels, type RasterGrid } from './bounds.ts';
import { flat, pointKey, samePolygon } from './coordinates.ts';
import type { OutlineMemo, RegionEdgeReading, RegionEdgeRecord, StepRasterPlant, StepRasterTally } from './readings.ts';

type Polygon = ReadonlyArray<readonly [number, number]>;

/** Answers carried by exact polygon or directed edge equality. */
export function polygonReaders(art: RasterGrid, tally: StepRasterTally, plant: StepRasterPlant | null) {
  const outlines = new Map<string, { outline: Float64Array; against: Float64Array; value: unknown }>();
  const memos = new Map<string, OutlineMemo>();
  const regionSets: Array<{ polygon: Float64Array; pixels: Int32Array }> = [];
  const polygonChecks: Array<{ polygon: Float64Array; crossing: [number, number] | null }> = [];
  const regionEdgeSlots: Array<{ polygon: Float64Array; transition: number; last: Map<string, RegionEdgeRecord> }> = [];

  return {
    outline: <T>(slot: string, outline: Polygon, against: Polygon, measure: (memo: OutlineMemo) => T): T => {
      const last = outlines.get(slot);
      if (last !== undefined) {
        const same =
          plant === 'stale-outline'
            ? last.outline.length === outline.length * 2 && last.against.length === against.length * 2
            : samePolygon(outline, last.outline) && samePolygon(against, last.against);
        if (same) {
          tally.outlinesReused++;
          return last.value as T;
        }
      }
      tally.outlinesMeasured++;
      let memo = memos.get(slot);
      if (memo === undefined) {
        memo = { against: null, toAgainst: new Map(), outlineEdges: null, toOutline: new Map(), readings: 0 };
        memos.set(slot, memo);
      }
      const value = measure(memo);
      outlines.set(slot, { outline: flat(outline), against: flat(against), value });
      return value;
    },
    regionPixels: (polygon: Polygon, compute: () => Int32Array) => {
      const kept = regionSets.find((r) => (plant === 'stale-region' ? r.polygon.length === polygon.length * 2 : samePolygon(polygon, r.polygon)));
      if (kept !== undefined) {
        tally.regionSetsReused++;
        return kept.pixels;
      }
      tally.regionSetsComputed++;
      const pixels = compute();
      checkPixels(art, pixels);
      regionSets.push({ polygon: flat(polygon), pixels });
      return pixels;
    },
    polygonCrossing: (polygon: Polygon, compute: () => [number, number] | null) => {
      const kept = polygonChecks.find((r) => (plant === 'stale-polygon-check' ? r.polygon.length === polygon.length * 2 : samePolygon(polygon, r.polygon)));
      if (kept !== undefined) {
        tally.polygonChecksReused++;
        return kept.crossing;
      }
      tally.polygonChecksComputed++;
      const crossing = compute();
      polygonChecks.push({ polygon: flat(polygon), crossing });
      return crossing;
    },
    regionEdges: (polygon: Polygon, transition: number): RegionEdgeReading => {
      let slot = regionEdgeSlots.find((r) => Object.is(r.transition, transition) && samePolygon(polygon, r.polygon));
      if (slot === undefined) {
        slot = { polygon: flat(polygon), transition, last: new Map() };
        regionEdgeSlots.push(slot);
      }
      const last = slot.last;
      const now = new Map<string, RegionEdgeRecord>();
      slot.last = now;
      return {
        entry: (a, b) => {
          const key = plant === 'stale-region-edge' ? pointKey(a) : `${pointKey(a)};${pointKey(b)}`;
          let record = now.get(key);
          if (record !== undefined) return record;
          record = last.get(key);
          if (record === undefined) {
            tally.regionEdgesComputed++;
            record = {};
          } else tally.regionEdgesCarried++;
          now.set(key, record);
          return record;
        },
      };
    },
  };
}
