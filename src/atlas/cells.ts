import type { PackFootprint, Rect } from './packing.ts';

// ---------------------------------------------------------------------------
// footprints — `shape: 'polygon'` (issue #1099)
// ---------------------------------------------------------------------------

/**
 * A cell as `shape: 'polygon'` places it: the region plus `padding` on every
 * side, and the cell texels the region OWNS — its protected set.
 *
 * ## The protected set, and why it is the footprint test
 *
 * A region attachment owns its whole cell, exactly the cell `shape: 'rect'`
 * keeps apart from every other: it draws its whole quad, and its gutter is what
 * makes its edge sample as the loose page's does (`extrudeCell`).
 *
 * A mesh region owns every cell texel `t` whose unit square, grown by `reach =
 * max(padding, 1)` texels on every side (a Chebyshev dilation), meets one of
 * the region's footprint polygons, closed — boundary contact counts. Then:
 *
 *   * it holds every texel the mesh can sample. A bilinear tap at a point `q`
 *     inside a triangle reads the four texels whose centres are within one
 *     texel of `q`, and each of those squares lies within half a texel of `q`;
 *     `reach` ≥ 1 covers that with room for the float32 page UVs the runtime
 *     stores (`src/atlas.ts`'s header: worst 3.15e-5 texels);
 *   * it keeps the padding the rectangle keeps. A rectangle's cell is the
 *     rectangle grown by `padding`, and this is the hull grown by `padding` —
 *     for a hull that covers its whole drawing, texel for texel the same cell,
 *     which is why such a mesh is placed exactly as a rectangle is;
 *   * it is clipped to the cell, so a region never claims a texel outside the
 *     cell its own pixels are extruded into.
 *
 * ⇒ **Two cells may be placed with their rectangles overlapping exactly when
 * their protected sets share no texel.** For two rectangles that is today's
 * rule — two cells share no texel — so a pack with no mesh region is placed
 * by `rect`'s arithmetic, decision for decision. For any two footprints it
 * means their Chebyshev distance is at least `2 · padding`: if a point of one
 * were within `2 · padding` of a point of the other, the texel under their
 * midpoint would be in both protected sets.
 *
 * ## Exactness — where it rounds, and in which direction
 *
 * The polygons are doubles: a UV as `skeleton.json` states it, times the
 * region's integer size. The set is computed row by row — the band
 * `[row − reach, row + 1 + reach]` against each polygon: every edge clipped to
 * the band, and the polygon's even-odd spans on the band's two lines, which
 * together are the polygon's exact extent inside the band — and every
 * comparison that could decide "outside" is made `FOOTPRINT_SLACK` in the
 * polygon's favour. **The only rounding grows the set**, by at most that slack
 * (1e-6 texels, against a double's 1e-13 on these magnitudes), so it can make
 * two footprints keep further apart than they had to and never lets two
 * touch.
 */
export interface CellShape {
  /** The cell: the region plus `padding` on every side. */
  width: number;
  height: number;
  /** 1 on every texel the region owns, row-major over the cell. */
  mask: Uint8Array;
  /** `mask` rounded out to bands of `FOOTPRINT_BAND_ROWS` rows, as disjoint rectangles in cell texels, top to bottom — what the free list is split by. */
  rects: Rect[];
  /** The bounding box of `mask`, in cell texels. */
  bbox: Rect;
  /** The mask is the whole cell: the region is placed exactly as `shape: 'rect'` places it. */
  whole: boolean;
  /** How many texels the mask owns — what the `free` search's area bound sums, since owned sets are disjoint and cells may not be. */
  owned: number;
}

/** How far in a polygon's favour every footprint comparison is made. See `CellShape`, *Exactness*. */
export const FOOTPRINT_SLACK = 1e-6;

/**
 * How many rows of a cell's owned set one free-list rectangle spans — the
 * resolution the footprint pass's free list keeps, not the resolution of the
 * footprint test (which is the exact set, texel by texel). Splitting the free
 * list by one rectangle per row of a curved hull made it thousands long: a
 * 60-part set of ellipse hulls ran over ten minutes on a `free` page. See
 * `packOnePageByFootprint` for what the bands cost.
 */
export const FOOTPRINT_BAND_ROWS = 8;

/**
 * The closed x-extent of one polygon inside the band `y0 ≤ y ≤ y1`, as a list
 * of closed intervals whose union is exactly that extent: each edge clipped to
 * the band, and the even-odd spans on the band's two lines (a point inside the
 * polygon and the band either reaches a band line vertically without leaving
 * the polygon, or meets an edge inside the band on the way).
 */
function bandExtent(poly: readonly number[], offset: number, y0: number, y1: number, out: Array<[number, number]>): void {
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const ax = poly[2 * i] + offset;
    const ay = poly[2 * i + 1] + offset;
    const j = (i + 1) % n;
    const bx = poly[2 * j] + offset;
    const by = poly[2 * j + 1] + offset;
    if (Math.max(ay, by) < y0 || Math.min(ay, by) > y1) continue;
    if (ay === by) {
      out.push([Math.min(ax, bx), Math.max(ax, bx)]);
      continue;
    }
    let t0 = (y0 - ay) / (by - ay);
    let t1 = (y1 - ay) / (by - ay);
    if (t0 > t1) [t0, t1] = [t1, t0];
    t0 = Math.max(0, t0);
    t1 = Math.min(1, t1);
    if (t0 > t1) continue;
    const xa = ax + (bx - ax) * t0;
    const xb = ax + (bx - ax) * t1;
    out.push([Math.min(xa, xb), Math.max(xa, xb)]);
  }
  for (const y of [y0, y1]) {
    const crossings: number[] = [];
    for (let i = 0; i < n; i++) {
      const ay = poly[2 * i + 1] + offset;
      const j = (i + 1) % n;
      const by = poly[2 * j + 1] + offset;
      if ((ay <= y && y < by) || (by <= y && y < ay)) {
        const ax = poly[2 * i] + offset;
        const bx = poly[2 * j] + offset;
        crossings.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
      }
    }
    crossings.sort((a, b) => a - b);
    for (let k = 0; k + 1 < crossings.length; k += 2) out.push([crossings[k], crossings[k + 1]]);
  }
}

/**
 * A region's cell and protected set (`CellShape`) — the rectangle when
 * `footprint` is absent, the dilated footprint polygons when it is given.
 * Exported so the selftest can hold the pages to the sets the packer kept
 * apart (`PK79`) without restating the rule.
 */
export function footprintCell(width: number, height: number, padding: number, footprint?: PackFootprint): CellShape {
  const cw = width + 2 * padding;
  const ch = height + 2 * padding;
  const whole = (): CellShape => {
    const cell = { x: 0, y: 0, w: cw, h: ch };
    return { width: cw, height: ch, mask: new Uint8Array(cw * ch).fill(1), rects: [cell], bbox: { ...cell }, whole: true, owned: cw * ch };
  };
  if (footprint === undefined) return whole();
  const mask = new Uint8Array(cw * ch);
  const reach = Math.max(padding, 1);
  const spans: Array<[number, number]> = [];
  for (let row = 0; row < ch; row++) {
    spans.length = 0;
    const y0 = row - reach - FOOTPRINT_SLACK;
    const y1 = row + 1 + reach + FOOTPRINT_SLACK;
    for (const poly of footprint.polygons) if (poly.length >= 6) bandExtent(poly, padding, y0, y1, spans);
    const at = row * cw;
    for (const [a, b] of spans) {
      const from = Math.max(0, Math.ceil(a - 1 - reach - FOOTPRINT_SLACK));
      const to = Math.min(cw - 1, Math.floor(b + reach + FOOTPRINT_SLACK));
      for (let x = from; x <= to; x++) mask[at + x] = 1;
    }
  }
  if (mask.every((v) => v === 1)) return whole();
  // The rectangles the free list is split by: the set rounded OUT to bands of
  // `FOOTPRINT_BAND_ROWS` rows — each band the columns any of its rows owns,
  // as runs, merged downwards while a run repeats exactly. Disjoint, a superset
  // of the set, and in a fixed order (top to bottom, then left to right), so
  // the free list is split the same way every time. Only the free list reads
  // them; what a cell owns, what is drawn and what the footprint test compares
  // is the exact set.
  const rects: Rect[] = [];
  let open = new Map<number, Rect>();
  const columns = new Uint8Array(cw);
  for (let band = 0; band < ch; band += FOOTPRINT_BAND_ROWS) {
    const rows = Math.min(FOOTPRINT_BAND_ROWS, ch - band);
    columns.fill(0);
    for (let row = band; row < band + rows; row++) for (let x = 0; x < cw; x++) if (mask[row * cw + x] === 1) columns[x] = 1;
    const next = new Map<number, Rect>();
    let x = 0;
    while (x < cw) {
      if (columns[x] === 0) {
        x++;
        continue;
      }
      const start = x;
      while (x < cw && columns[x] === 1) x++;
      const key = start * (cw + 1) + x;
      const continued = open.get(key);
      if (continued !== undefined && continued.y + continued.h === band) {
        continued.h += rows;
        next.set(key, continued);
      } else {
        const rect = { x: start, y: band, w: x - start, h: rows };
        rects.push(rect);
        next.set(key, rect);
      }
    }
    open = next;
  }
  // The bounding box is the exact set's: a candidate is placed so that box
  // lies in a free rectangle, which no other cell's bands reach.
  let minX = cw;
  let minY = ch;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      if (mask[y * cw + x] === 0) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x + 1);
      maxY = Math.max(maxY, y + 1);
    }
  }
  // A footprint that owns nothing (no polygon of three vertices) still owns a
  // texel: a cell that claimed no texel could be placed on top of another and
  // the packer would have nothing to keep apart. Its top-left texel is the
  // smallest claim, and it is the cell's own.
  if (rects.length === 0) {
    mask[0] = 1;
    rects.push({ x: 0, y: 0, w: 1, h: 1 });
    minX = 0;
    minY = 0;
    maxX = 1;
    maxY = 1;
  }
  let count = 0;
  for (const v of mask) count += v;
  return { width: cw, height: ch, mask, rects, bbox: { x: minX, y: minY, w: maxX - minX, h: maxY - minY }, whole: false, owned: count };
}

/** Whether two placed cells' protected sets share a texel. */
export function shapesMeet(a: CellShape, ax: number, ay: number, b: CellShape, bx: number, by: number): boolean {
  const x0 = Math.max(ax, bx);
  const y0 = Math.max(ay, by);
  const x1 = Math.min(ax + a.width, bx + b.width);
  const y1 = Math.min(ay + a.height, by + b.height);
  for (let y = y0; y < y1; y++) {
    const rowA = (y - ay) * a.width - ax;
    const rowB = (y - by) * b.width - bx;
    for (let x = x0; x < x1; x++) if (a.mask[rowA + x] === 1 && b.mask[rowB + x] === 1) return true;
  }
  return false;
}
