/**
 * Which pixels of a `w`x`h` grid a triangle set draws over.
 *
 * A pixel counts as covered when its CENTRE is in or on a triangle, which is the
 * same convention `src/render.ts` rasterises by. A degenerate triangle — zero
 * doubled area — is skipped rather than given an orientation it does not have.
 */
export function rasteriseTriangles(points: Array<[number, number]>, triangles: number[], w: number, h: number): Uint8Array {
  const covered = new Uint8Array(w * h);
  for (let t = 0; t + 2 < triangles.length; t += 3) {
    const a = points[triangles[t]];
    const b = points[triangles[t + 1]];
    const c = points[triangles[t + 2]];
    const box = triangleRasterBox(a, b, c, w, h);
    if (box === null) continue;
    for (let y = box.minY; y <= box.maxY; y++) {
      for (let x = box.minX; x <= box.maxX; x++) {
        if (covered[y * w + x]) continue;
        if (pixelCentreInTriangle(x, y, a, b, c, box.orient)) covered[y * w + x] = 1;
      }
    }
  }
  return covered;
}

/**
 * The pixels of a `w`x`h` grid one triangle can cover under `rasteriseTriangles`'s
 * rule — the box of its corners widened by a pixel and clamped to the grid —
 * and the orientation its centre test reads; null for a degenerate triangle
 * (zero doubled area), which covers nothing. `rasteriseTriangles` and the
 * per-step coverage of `src/meshrasters.ts` both read the rule from here and
 * from `pixelCentreInTriangle`, so the two cannot drift apart.
 */
export function triangleRasterBox(
  a: readonly [number, number],
  b: readonly [number, number],
  c: readonly [number, number],
  w: number,
  h: number,
): { orient: number; minX: number; maxX: number; minY: number; maxY: number } | null {
  const twice = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (Math.abs(twice) < 1e-12) return null;
  return {
    orient: twice > 0 ? 1 : -1,
    minX: Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]) - 1)),
    maxX: Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0]) + 1)),
    minY: Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]) - 1)),
    maxY: Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1]) + 1)),
  };
}

/**
 * Is the centre of pixel (`x`, `y`) in or on the triangle — `rasteriseTriangles`'s
 * test, with the orientation `triangleRasterBox` gave. `pointInTriangle` at
 * `[x + 0.5, y + 0.5]`, written out without the point array: the same three
 * products, in the same order, against the same tolerance.
 */
export function pixelCentreInTriangle(x: number, y: number, a: readonly [number, number], b: readonly [number, number], c: readonly [number, number], orient: number): boolean {
  const px = x + 0.5;
  const py = y + 0.5;
  return (
    ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])) * orient >= -1e-9 &&
    ((c[0] - b[0]) * (py - b[1]) - (c[1] - b[1]) * (px - b[0])) * orient >= -1e-9 &&
    ((a[0] - c[0]) * (py - c[1]) - (a[1] - c[1]) * (px - c[0])) * orient >= -1e-9
  );
}

/**
 * Exact squared Euclidean distance from every pixel to the nearest set pixel of
 * `inside`, by the two-pass lower-envelope transform (Felzenszwalb-Huttenlocher).
 *
 * Two one-dimensional passes — down each column, then along each row of the
 * result — because the squared Euclidean distance separates across axes:
 * `min_p (x-px)² + (y-py)²` is the lower envelope of one parabola per candidate,
 * and a pass builds that envelope in one sweep. Exact, and linear in the number
 * of pixels, which is the reason it is here at all: the bounded neighbourhood
 * search `measureContourFit` uses costs `radius²` per pixel and has to be told
 * where to stop, and the authored path has nowhere to stop.
 *
 * `INF` is one past the furthest two pixels of this grid can be, so a column with
 * no set pixel survives the first pass as "nothing in this column" rather than as
 * a distance. A grid with no set pixel at all comes back all `INF`; the one caller
 * never asks (a mask with no art has no covered-outside pixel to ask about).
 */
export function squaredDistanceToSet(inside: Uint8Array, w: number, h: number): Float64Array {
  const passes = distancePassesOf(w, h);
  const dist = new Float64Array(w * h);
  for (let x = 0; x < w; x++) {
    const out = passes.column(inside, x);
    for (let y = 0; y < h; y++) dist[y * w + x] = out[y];
  }
  for (let y = 0; y < h; y++) {
    const out = passes.row(dist, y);
    for (let x = 0; x < w; x++) dist[y * w + x] = out[x];
  }
  return dist;
}

/**
 * `squaredDistanceToSet`'s two passes over one `w`x`h` grid, one column or one
 * row per call, so a caller holding the previous grid's passes can redo only
 * the columns whose set changed and the rows whose column values changed.
 * `column(inside, x)` is column `x`'s pass over the set (`INF` where the
 * column has no set pixel); `row(columns, y)` is row `y`'s pass over the
 * column results. Each returns a scratch array whose first `h` (column) or
 * `w` (row) entries are the result, valid until the next call. A column's
 * result depends on that column of `inside` alone and a row's on that row of
 * `columns` alone, which is what makes redoing a subset exact: every output
 * is this one function of the same input.
 */
export function distancePassesOf(w: number, h: number): { column(inside: Uint8Array, x: number): Float64Array; row(columns: Float64Array, y: number): Float64Array } {
  const INF = w * w + h * h + 1;
  const span = Math.max(w, h);
  const f = new Float64Array(span);
  const out = new Float64Array(span);
  /** The parabolas still on the envelope, as the sample index each rises from. */
  const v = new Int32Array(span);
  /** Where consecutive envelope parabolas cross. One longer than `v` by nature. */
  const z = new Float64Array(span + 1);
  const envelope = (n: number): void => {
    let k = 0;
    v[0] = 0;
    z[0] = -Infinity;
    z[1] = Infinity;
    for (let q = 1; q < n; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      out[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
  };

  return {
    column: (inside, x) => {
      for (let y = 0; y < h; y++) f[y] = inside[y * w + x] ? 0 : INF;
      envelope(h);
      return out;
    },
    row: (columns, y) => {
      for (let x = 0; x < w; x++) f[x] = columns[y * w + x];
      envelope(w);
      return out;
    },
  };
}
