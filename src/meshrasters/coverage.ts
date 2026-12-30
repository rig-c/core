import { distancePassesOf, pixelCentreInTriangle, triangleRasterBox } from '../mesh/raster.ts';
import { checkCoverage, checkGrid, type RasterGrid } from './bounds.ts';
import { pointKey } from './coordinates.ts';
import type { CoverageReading, SilhouetteReading, StepRasterPlant, StepRasterTally } from './readings.ts';

/** Only the art readings used by the coverage passes. */
interface CoverageArt {
  readonly art: RasterGrid;
  artBits(): Uint8Array;
  fills(): { fill8: Uint8Array; fill4: Uint8Array };
  toFilled(connectivity: 4 | 8): Float64Array;
  islands(): { label: Int32Array; sizes: number[] };
}

type Corners = [readonly [number, number], readonly [number, number], readonly [number, number]];

interface HeldTriangles {
  corners: Corners;
  n: number;
}

interface CoverageState {
  held: Map<string, HeldTriangles>;
  /** Triangles covering each pixel centre. */
  count: Int32Array;
  covered: Uint8Array;
  /** The column pass of the distance transform, and the transform. */
  columns: Float64Array;
  dist: Float64Array;
  coveredArt: number;
  coveredTotal: number;
  /** Covered pixels per island label (index 0 unused). */
  islandHits: Int32Array;
  islandsTouched: number;
  /** Art pixels not covered. */
  uncoveredArt: Set<number>;
  /** Per connectivity, once read: covered centres outside the filled silhouette, and covered centres inside it that are not art. */
  silhouettes: Map<4 | 8, { outside: Set<number>; holes: Set<number> }>;
}

export function coverageReader(rasters: CoverageArt, tally: StepRasterTally, plant: StepRasterPlant | null) {
  const { width: w, height: h } = rasters.art.mask;
  let state: CoverageState | null = null;

  /** Add `sign` to the count of every centre the triangle covers, pushing each such centre to `touched`. */
  const draw = (count: Int32Array, corners: Corners, sign: number, touched: number[] | null): void => {
    const [a, b, c] = corners;
    const box = triangleRasterBox(a, b, c, w, h);
    if (box === null) return;
    for (let y = box.minY; y <= box.maxY; y++) {
      for (let x = box.minX; x <= box.maxX; x++) {
        if (!pixelCentreInTriangle(x, y, a, b, c, box.orient)) continue;
        count[y * w + x] += sign;
        if (touched !== null) touched.push(y * w + x);
      }
    }
  };

  const readingOf = (s: CoverageState): CoverageReading => {
    let second = 0;
    if (s.islandsTouched >= 2) {
      let seen = 0;
      for (let l = 1; l < s.islandHits.length; l++) {
        if (s.islandHits[l] > 0 && ++seen === 2) {
          second = l;
          break;
        }
      }
    }
    // The worst of a set by the full scan's rule: the largest value, the smallest index among equals.
    const worstOf = (set: Set<number>, value: Float64Array): { at: number; sq: number } => {
      let at = -1;
      let sq = 0;
      for (const i of set) {
        const v = value[i];
        if (at === -1 || v > sq || (v === sq && i < at)) {
          at = i;
          sq = v;
        }
      }
      return { at, sq };
    };
    const silhouette = (connectivity: 4 | 8): SilhouetteReading => {
      let sets = s.silhouettes.get(connectivity);
      if (sets === undefined) {
        const fills = rasters.fills();
        const filled = connectivity === 8 ? fills.fill8 : fills.fill4;
        const artBits = rasters.artBits();
        sets = { outside: new Set(), holes: new Set() };
        for (let i = 0; i < s.covered.length; i++) {
          if (!s.covered[i]) continue;
          if (!filled[i]) sets.outside.add(i);
          else if (!artBits[i]) sets.holes.add(i);
        }
        s.silhouettes.set(connectivity, sets);
      }
      const over = worstOf(sets.outside, rasters.toFilled(connectivity));
      let holeAt = -1;
      for (const i of sets.holes) if (holeAt === -1 || i < holeAt) holeAt = i;
      return { overAt: over.at, overSq: over.sq, holes: sets.holes.size, holeAt };
    };
    return {
      covered: s.covered,
      toCovered: s.dist,
      coveredArt: s.coveredArt,
      anyCovered: s.coveredTotal > 0,
      undercut: worstOf(s.uncoveredArt, s.dist),
      silhouette,
      islandsTouched: s.islandsTouched,
      secondIsland: second,
    };
  };

  const rebuild = (held: Map<string, HeldTriangles>): CoverageState => {
    tally.rebuilt++;
    const artBits = rasters.artBits();
    const { label, sizes } = rasters.islands();
    const count = new Int32Array(w * h);
    for (const { corners, n } of held.values()) for (let k = 0; k < n; k++) draw(count, corners, 1, null);
    const covered = new Uint8Array(w * h);
    const islandHits = new Int32Array(sizes.length + 1);
    let coveredArt = 0;
    let coveredTotal = 0;
    let islandsTouched = 0;
    const uncoveredArt = new Set<number>();
    for (let i = 0; i < covered.length; i++) {
      if (count[i] <= 0) {
        if (artBits[i]) uncoveredArt.add(i);
        continue;
      }
      covered[i] = 1;
      coveredTotal++;
      if (artBits[i]) coveredArt++;
      if (label[i] && islandHits[label[i]]++ === 0) islandsTouched++;
    }
    const passes = distancePassesOf(w, h);
    const columns = new Float64Array(w * h);
    for (let x = 0; x < w; x++) {
      const out = passes.column(covered, x);
      for (let y = 0; y < h; y++) columns[y * w + x] = out[y];
    }
    const dist = new Float64Array(w * h);
    for (let y = 0; y < h; y++) {
      const out = passes.row(columns, y);
      for (let x = 0; x < w; x++) dist[y * w + x] = out[x];
    }
    return { held, count, covered, columns, dist, coveredArt, coveredTotal, islandHits, islandsTouched, uncoveredArt, silhouettes: new Map() };
  };

  /** Carry `s` to the triangles `held` by drawing the ones that differ, then redo the distance transform where it changed. */
  const carry = (s: CoverageState, held: Map<string, HeldTriangles>, removed: Corners[], added: Corners[]): void => {
    tally.carried++;
    tally.trianglesDrawn += removed.length + added.length;
    const touched: number[] = [];
    for (const corners of removed) draw(s.count, corners, -1, touched);
    added.forEach((corners, k) => {
      if (plant === 'skip-a-triangle' && k === 0) return;
      draw(s.count, corners, 1, touched);
    });
    s.held = held;
    // Flip the centres whose count crossed zero, keeping the integer counts with them.
    const artBits = rasters.artBits();
    const { label } = rasters.islands();
    const fills = s.silhouettes.size > 0 ? rasters.fills() : null;
    const dirtyColumns = new Uint8Array(w);
    for (const i of touched) {
      const now = s.count[i] > 0 ? 1 : 0;
      if (now === s.covered[i]) continue;
      s.covered[i] = now;
      tally.pixelsFlipped++;
      dirtyColumns[i % w] = 1;
      const d = now === 1 ? 1 : -1;
      s.coveredTotal += d;
      if (artBits[i]) {
        s.coveredArt += d;
        if (now === 1) s.uncoveredArt.delete(i);
        else s.uncoveredArt.add(i);
      }
      for (const [connectivity, sets] of s.silhouettes) {
        if (now === 0) {
          sets.outside.delete(i);
          sets.holes.delete(i);
          continue;
        }
        const filled = connectivity === 8 ? fills!.fill8 : fills!.fill4;
        if (!filled[i]) sets.outside.add(i);
        else if (!artBits[i]) sets.holes.add(i);
      }
      const l = label[i];
      if (l) {
        const before = s.islandHits[l];
        s.islandHits[l] += d;
        if (before === 0) s.islandsTouched++;
        else if (s.islandHits[l] === 0) s.islandsTouched--;
      }
    }
    // Redo the columns holding a flipped centre, then the rows where a column value changed.
    const passes = distancePassesOf(w, h);
    const dirtyRows = new Uint8Array(h);
    let skipColumn = plant === 'skip-a-column';
    for (let x = 0; x < w; x++) {
      if (!dirtyColumns[x]) continue;
      if (skipColumn) {
        skipColumn = false;
        continue;
      }
      tally.columnsRedone++;
      const out = passes.column(s.covered, x);
      for (let y = 0; y < h; y++) {
        if (Object.is(s.columns[y * w + x], out[y])) continue;
        s.columns[y * w + x] = out[y];
        dirtyRows[y] = 1;
      }
    }
    let skipRow = plant === 'skip-a-row';
    for (let y = 0; y < h; y++) {
      if (!dirtyRows[y]) continue;
      if (skipRow) {
        skipRow = false;
        continue;
      }
      tally.rowsRedone++;
      const out = passes.row(s.columns, y);
      for (let x = 0; x < w; x++) s.dist[y * w + x] = out[x];
    }
  };

  return (points: Array<[number, number]>, triangles: number[]): CoverageReading => {
    checkGrid(rasters.art);
    checkCoverage(points, triangles);
    tally.readings++;
    const held = new Map<string, HeldTriangles>();
    for (let t = 0; t + 2 < triangles.length; t += 3) {
      const corners: Corners = [points[triangles[t]], points[triangles[t + 1]], points[triangles[t + 2]]];
      const key = `${pointKey(corners[0])},${pointKey(corners[1])},${pointKey(corners[2])}`;
      const entry = held.get(key);
      if (entry === undefined) held.set(key, { corners, n: 1 });
      else entry.n++;
    }
    if (state === null) {
      state = rebuild(held);
      return readingOf(state);
    }
    // The multiset difference against the last reading's triangles.
    const removed: Corners[] = [];
    const added: Corners[] = [];
    let kept = 0;
    for (const [key, { corners, n }] of held) {
      const was = state.held.get(key)?.n ?? 0;
      kept += Math.min(was, n);
      for (let k = was; k < n; k++) added.push(corners);
    }
    for (const [key, { corners, n }] of state.held) {
      const now = held.get(key)?.n ?? 0;
      for (let k = now; k < n; k++) removed.push(corners);
    }
    if (removed.length + added.length > kept) {
      state = rebuild(held);
      return readingOf(state);
    }
    tally.trianglesKept += kept;
    carry(state, held, removed, added);
    return readingOf(state);
  };
}
