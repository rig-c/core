import { CompileError } from '../errors.ts';
import { type FootprintAnchors, DEFAULT_FOOTPRINT_ANCHORS, type Rect, type PassTally, emptyTally } from './packing.ts';
import { type CellShape, shapesMeet } from './cells.ts';

/**
 * MaxRects' split of every free rectangle `put` overlaps, then its prune —
 * `packOnePage`'s, over the first `length` entries of `free`, written back in
 * place; returns the new length. Four savings, none of which changes a
 * rectangle or the list's order:
 *
 *   * a free rectangle the placement did not touch is never tested for
 *     containment. Before the split no free rectangle lay inside another (the
 *     prune's own postcondition), and every new piece lies inside the
 *     rectangle it was cut from, so an untouched rectangle inside a new piece
 *     would have lain inside that one — the test `packOnePage` makes for it
 *     always answers "not contained";
 *   * ⭐ (issue #1099, measured on production rigs) a free rectangle narrower
 *     than `minW` or shorter than `minH` is dropped. The caller passes the
 *     least bounding box of every cell the pass places, so such a rectangle can
 *     never be a candidate, and neither can any piece later cut from it (a
 *     piece lies inside the rectangle it was cut from); and a rectangle a
 *     dropped one contains is itself too small. So every rectangle that could
 *     ever be a candidate is kept, in the order the full prune keeps it. What
 *     it removes is the staircase of slivers an irregular hull's bands cut
 *     along its edge: on a production-shaped set (30 regions, 200 to 900 px,
 *     hulls near their rectangles, a `free` page about 2023x2046) the pack took
 *     18.5 s with the slivers kept and spent 95 % of it in this prune. A piece
 *     that would be dropped is not made at all (issue #1165): it takes part in
 *     no test and is not written back, so it changes no other entry's index
 *     order either;
 *   * the edge index (issue #1102), below;
 *   * (issue #1165) the rebuilt list, each entry's side and the edge lists are
 *     kept between calls (`splitNext` and its neighbours) and the list is
 *     written back over itself by index, never emptied and refilled: on the
 *     production rigs the emptying and the pushes that refilled it were most
 *     of this function's time, and none of it was arithmetic.
 */
function splitFree(free: Rect[], length: number, put: Rect, minW: number, minH: number, edgeIndex: boolean, tally?: PassTally): number {
  const px0 = put.x;
  const py0 = put.y;
  const px1 = put.x + put.w;
  const py1 = put.y + put.h;
  // A touched entry yields at most four pieces.
  if (splitSide.length < length * 4) {
    const capacity = Math.max(64, length * 8);
    splitSide = new Int8Array(capacity);
    splitLeft = new Int32Array(capacity);
    splitRight = new Int32Array(capacity);
    splitAbove = new Int32Array(capacity);
    splitBelow = new Int32Array(capacity);
  }
  const next = splitNext;
  const side = splitSide;
  let n = 0;
  for (let k = 0; k < length; k++) {
    const fr = free[k];
    const fx1 = fr.x + fr.w;
    const fy1 = fr.y + fr.h;
    if (!(px0 < fx1 && px1 > fr.x && py0 < fy1 && py1 > fr.y)) {
      next[n] = fr;
      side[n++] = UNTOUCHED;
      continue;
    }
    if (px0 > fr.x && px0 - fr.x >= minW && fr.h >= minH) {
      next[n] = { x: fr.x, y: fr.y, w: px0 - fr.x, h: fr.h };
      side[n++] = LEFT_OF_PUT;
    }
    if (px1 < fx1 && fx1 - px1 >= minW && fr.h >= minH) {
      next[n] = { x: px1, y: fr.y, w: fx1 - px1, h: fr.h };
      side[n++] = RIGHT_OF_PUT;
    }
    if (py0 > fr.y && fr.w >= minW && py0 - fr.y >= minH) {
      next[n] = { x: fr.x, y: fr.y, w: fr.w, h: py0 - fr.y };
      side[n++] = ABOVE_PUT;
    }
    if (py1 < fy1 && fr.w >= minW && fy1 - py1 >= minH) {
      next[n] = { x: fr.x, y: py1, w: fr.w, h: fy1 - py1 };
      side[n++] = BELOW_PUT;
    }
  }
  // ⭐ The edge index (issue #1102): a piece's containers are looked for only
  // among the entries that share the edge it was cut along. A piece cut from
  // the left of `put` ends at `put.x` and keeps its parent's rows, which meet
  // `put`'s rows (the parent overlapped `put`). A rectangle containing it covers
  // those rows from the piece's left edge to at least `put.x`; if it reached
  // past `put.x` it would overlap `put` — and no entry of `next` does (an
  // untouched rectangle by definition, a piece by construction). So every
  // container of a left piece ENDS at `put.x`; likewise a right piece's starts
  // at `put.x + put.w`, an upper piece's ends at `put.y` and a lower piece's
  // starts at `put.y + put.h`. The test is the full prune's test, asked of the
  // only entries that can answer it yes, so `contained` is the same boolean and
  // the list the same list in the same order. Measured where the footprint
  // pass does work (`fixtures/polypack_shapes.ts`, seed 1105, the searches a
  // `polygon` pack of it runs): 415,916,651 containment tests by the full scan,
  // 15,407,179 by the index, 3.2 s → 2.3 s; with the early stop off as well,
  // 11,928,721,590 → 537,215,014 and 101 s → 14.5 s. `edgeIndex: false` is
  // that scan — every usable entry in `left` — kept so the selftest can hold
  // that the index finds what the scan finds (`PK94`) and for nothing else.
  const left = splitLeft;
  const right = splitRight;
  const above = splitAbove;
  const below = splitBelow;
  let nLeft = 0;
  let nRight = 0;
  let nAbove = 0;
  let nBelow = 0;
  for (let j = 0; j < n; j++) {
    const r = next[j];
    if (r.w < minW || r.h < minH) continue;
    if (!edgeIndex) {
      left[nLeft++] = j;
      continue;
    }
    if (r.x + r.w === px0) left[nLeft++] = j;
    if (r.x === px1) right[nRight++] = j;
    if (r.y + r.h === py0) above[nAbove++] = j;
    if (r.y === py1) below[nBelow++] = j;
  }
  let w = 0;
  let tests = 0;
  for (let i = 0; i < n; i++) {
    const piece = next[i];
    if (piece.w < minW || piece.h < minH) continue;
    const cut = side[i];
    if (cut === UNTOUCHED) {
      free[w++] = piece;
      continue;
    }
    const list = !edgeIndex || cut === LEFT_OF_PUT ? left : cut === RIGHT_OF_PUT ? right : cut === ABOVE_PUT ? above : below;
    const count = !edgeIndex || cut === LEFT_OF_PUT ? nLeft : cut === RIGHT_OF_PUT ? nRight : cut === ABOVE_PUT ? nAbove : nBelow;
    let contained = false;
    for (let t = 0; t < count; t++) {
      const j = list[t];
      if (i === j) continue;
      tests++;
      const other = next[j];
      // On a mutual containment (two identical rectangles) the later index
      // loses, so exactly one survives and it is always the same one.
      if (rectContains(other, piece) && (j < i || !rectContains(piece, other))) {
        contained = true;
        break;
      }
    }
    if (!contained) free[w++] = piece;
  }
  if (tally !== undefined) {
    tally.bandSplits++;
    tally.containmentTests += tests;
    tally.entriesRead += length;
  }
  return w;
}

/** Whether `a` contains `b`. */
function rectContains(a: Rect, b: Rect): boolean {
  return b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;
}

/**
 * `splitFree`'s working storage, kept between calls so a split allocates
 * nothing but the pieces it cuts (issue #1165). `splitFree` is never
 * re-entered and reads no entry past the `n` it wrote this call, so what an
 * earlier call left behind is never read.
 */
const splitNext: Rect[] = [];
let splitSide = new Int8Array(0);
let splitLeft = new Int32Array(0);
let splitRight = new Int32Array(0);
let splitAbove = new Int32Array(0);
let splitBelow = new Int32Array(0);
/** `splitFreeByCell`'s near list, kept between calls for the same reason. */
const splitNear: Rect[] = [];

/**
 * Every band of one placed cell split out of the first `length` entries of
 * `free` (`splitFree`, once per band, top to bottom); returns the new length.
 *
 * ⭐ **The list is split near the cell only** (issue #1165). Before a cell's
 * bands are split, the list is parted once into the entries that touch the
 * bands' bounding box — overlapping it or sharing an edge with it — and the
 * rest; every band is then split over the near part alone, and the far part is
 * written back first, the near part after it. Nothing the far part holds could
 * have been read:
 *
 *   * a far entry does not overlap any band (every band lies inside the box),
 *     so every split leaves it untouched — kept as it is, never tested;
 *   * a far entry contains no piece any band cuts. A piece cut from the left of
 *     a band ends at the band's left edge `x` and keeps a row `y` of the band
 *     (its parent overlapped the band), so a container of it holds the texel
 *     `(x − 1, y)` — inside the box or against its left edge, which an entry
 *     that neither overlaps the box nor shares an edge with it cannot hold.
 *     Likewise for the other three sides. And every piece is cut from a near
 *     entry, so it is in the near part for the next band.
 *
 * So every split makes the decisions over the near part that it makes over the
 * whole list, and the far part comes through every split unchanged. ⚠️ What
 * changes is the ORDER of the list: the far entries move ahead of the near ones.
 * That decides nothing, because nothing that reads the list reads its order:
 *
 *   * a split keeps every untouched entry, and keeps a piece unless another
 *     usable entry contains it, the later index losing only between two equal
 *     rectangles — and which of two equal rectangles survives is invisible,
 *     they are the same rectangle — so the SET of rectangles after a split is
 *     a function of the set before it;
 *   * a candidate is chosen by a total order on its score, its free
 *     rectangle's corner and its anchor (`packOnePageByFootprint`); two free
 *     rectangles that tie on all of those put the cell at the same place.
 *
 * So the placements are the ones the whole-list split makes, decision for
 * decision. What it saves: on three production rigs the near part is 10 to 22 %
 * of the list (about 90 entries of 940 on the slowest), and each of a cell's
 * 50 or so bands read the whole list. `partition: false` splits every band over
 * the whole list in order, as before — kept so the selftest can plant the
 * work back (`PK106`) and hold that the pages do not move (`PK94`, through
 * `edgeIndex: false`, which splits the whole list too).
 */
function splitFreeByCell(
  free: Rect[],
  length: number,
  cellX: number,
  cellY: number,
  rects: readonly Rect[],
  minW: number,
  minH: number,
  edgeIndex: boolean,
  partition: boolean,
  tally?: PassTally,
): number {
  if (!edgeIndex || !partition) {
    let n = length;
    for (const r of rects) n = splitFree(free, n, { x: cellX + r.x, y: cellY + r.y, w: r.w, h: r.h }, minW, minH, edgeIndex, tally);
    return n;
  }
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of rects) {
    x0 = Math.min(x0, cellX + r.x);
    y0 = Math.min(y0, cellY + r.y);
    x1 = Math.max(x1, cellX + r.x + r.w);
    y1 = Math.max(y1, cellY + r.y + r.h);
  }
  const near = splitNear;
  let nNear = 0;
  let nFar = 0;
  for (let k = 0; k < length; k++) {
    const fr = free[k];
    if (fr.x <= x1 && fr.x + fr.w >= x0 && fr.y <= y1 && fr.y + fr.h >= y0) near[nNear++] = fr;
    else free[nFar++] = fr;
  }
  if (tally !== undefined) tally.entriesRead += length;
  for (const r of rects) nNear = splitFree(near, nNear, { x: cellX + r.x, y: cellY + r.y, w: r.w, h: r.h }, minW, minH, true, tally);
  for (let k = 0; k < nNear; k++) free[nFar + k] = near[k];
  return nFar + nNear;
}

/** Which side of the placed rectangle a free-list piece was cut from (`splitFree`) — an index into its edge lists. */
const LEFT_OF_PUT = 0;
const RIGHT_OF_PUT = 1;
const ABOVE_PUT = 2;
const BELOW_PUT = 3;
const UNTOUCHED = -1;

/**
 * `packOnePage` with the free-space test replaced by the footprint test
 * (issue #1099) — the placement `shape: 'polygon'` makes.
 *
 * What changes is what the free list is the free space OF. `packOnePage`
 * splits it by each placed cell; this splits it by each placed cell's
 * protected set rounded out to bands of `FOOTPRINT_BAND_ROWS` rows
 * (`CellShape.rects`), so a free rectangle may lie inside an earlier cell
 * wherever that cell's region draws nothing. The bands only make the free list
 * coarser — a free rectangle is still clear of every owned texel — and they
 * are what keeps it short: per row, a 60-part set of ellipse hulls packed on a
 * `free` page in over ten minutes; in bands of 8 rows, in 14.9 s against the
 * rectangle pass's 0.6 s, the same page — and with `splitFree`'s sliver drop
 * beside them, in 5.8 s against 2.2 s (a loaded machine). Everything else is
 * MaxRects as `packOnePage` runs it:
 *
 *   * a candidate is a free rectangle that holds the cell's protected set's
 *     bounding box, anchored at its top-left corner — the cell placed so that
 *     box's corner lands there, which may put the cell's own unclaimed
 *     texels over a neighbour's — and whose cell stays on the page
 *     (*Candidates*, below, for the rules measured beside it);
 *   * the score is Best Short Side Fit over the part of the free rectangle the
 *     box uses from its corner (the box itself, under the default anchor),
 *     with the same total tie-break (smallest long-side leftover, then
 *     topmost, then leftmost, then the first anchor);
 *   * the free list is split and pruned by the same code (`splitFree`), once
 *     per rectangle of the protected set.
 *
 * ⇒ For a cell whose set is the whole cell (`CellShape.whole`), the box IS the
 * cell, the anchor IS the free rectangle's corner and the split IS the cell's:
 * a pack with no mesh region makes `packOnePage`'s decisions one for one
 * (`PK82`).
 *
 * ## Candidates — the second anchor (issue #1104)
 *
 * The first anchor puts the owned box's corner on the free rectangle's corner,
 * the cell then reaching up and left of it by the box's offset. So a cell whose
 * box is inset by `(dx, dy)` can only go where a free rectangle starts at least
 * `dx` from the page's left and `dy` from its top — on an empty page, nowhere.
 * A large region whose mesh draws a small part of it is then every footprint
 * pass's first miss: on `fixtures/polypack_shapes.ts`'s seed 1107, and on the
 * production rig it stands for, every footprint pass lost to the rectangle pass
 * and the polygon pack was the `rect` pack to the texel.
 *
 * The second anchor puts the cell's own corner there instead, the box inset by
 * its offset, and is a candidate when the free rectangle holds the box where it
 * then lies. The two coincide when the box starts at the cell's corner, so it
 * is only tried for an inset box — never for a whole cell, which is why a pack
 * with no mesh region is unchanged by it. Both keep the box inside a free
 * rectangle and the cell on the page, so no texel test, gutter or atlas field
 * changes: `bounds` stays inside `size`, as the runtime's UVs assume. Which
 * free rectangles get it is the rule (`FOOTPRINT_ANCHORS`); which rule's pack
 * is written is `packAtlas`'s choice by Σ page area.
 *
 * 🔒 **The footprint test is then stated outright rather than trusted to the
 * bookkeeping.** A candidate inside a free rectangle cannot meet a placed set,
 * because no free rectangle overlaps one; every placement is nevertheless
 * checked texel for texel against every set already placed, and a meeting is
 * an internal error, not a placement.
 *
 * It terminates and is deterministic for `packOnePage`'s reasons: one pass
 * over the cells in the caller's order, each over a finite free list, every
 * choice made by a total order, and no input but the cells and the page.
 */
export function packOnePageByFootprint(
  shapes: readonly CellShape[],
  pageW: number,
  pageH: number,
  maxBottom = Infinity,
  stopAtMiss = false,
  edgeIndex = true,
  tally?: PassTally,
  anchors: FootprintAnchors = DEFAULT_FOOTPRINT_ANCHORS,
  partition = true,
): Array<Rect | null> {
  // The free list is `free`'s first `freeLength` entries (`splitFree`).
  const free: Rect[] = [{ x: 0, y: 0, w: pageW, h: pageH }];
  let freeLength = 1;
  const placed: Array<Rect | null> = [];
  const owned: Array<{ shape: CellShape; x: number; y: number }> = [];
  // The least box any cell of this pass needs — what a free rectangle must
  // hold to be a candidate for anything (`splitFree`, the second saving).
  let minW = Infinity;
  let minH = Infinity;
  for (const shape of shapes) {
    minW = Math.min(minW, shape.bbox.w);
    minH = Math.min(minH, shape.bbox.h);
  }

  for (const shape of shapes) {
    const box = shape.bbox;
    let best: { x: number; y: number; frX: number; frY: number; anchor: number } | null = null;
    let bestShort = Infinity;
    let bestLong = Infinity;
    let held = false;
    // The second anchor differs from the first only when the box is inset.
    const anchorCount = anchors !== 'box' && (box.x !== 0 || box.y !== 0) ? 2 : 1;
    for (let f = 0; f < freeLength; f++) {
      const fr = free[f];
      if (fr.w < box.w || fr.h < box.h) continue;
      held = true;
      let firstOffPage = false;
      for (let anchor = 0; anchor < anchorCount; anchor++) {
        // Anchor 0: the owned box's corner on the free corner. Anchor 1: the
        // cell's own corner there, the box then inset by its own offset.
        const x = anchor === 0 ? fr.x - box.x : fr.x;
        const y = anchor === 0 ? fr.y - box.y : fr.y;
        const usedW = anchor === 0 ? box.w : box.x + box.w;
        const usedH = anchor === 0 ? box.h : box.y + box.h;
        if (usedW > fr.w || usedH > fr.h) continue;
        const offPage = x < 0 || y < 0 || x + shape.width > pageW || y + shape.height > pageH;
        if (anchor === 0) firstOffPage = offPage;
        // `box-else-cell`: the second anchor only where the first left the page.
        if (anchor === 1 && anchors === 'box-else-cell' && !firstOffPage) continue;
        if (offPage) {
          if (anchor === 0 && tally !== undefined) tally.boxAnchorRefused++;
          continue;
        }
        const leftoverW = fr.w - usedW;
        const leftoverH = fr.h - usedH;
        const short = Math.min(leftoverW, leftoverH);
        const long = Math.max(leftoverW, leftoverH);
        if (best !== null) {
          if (short > bestShort) continue;
          if (short === bestShort) {
            if (long > bestLong) continue;
            if (long === bestLong) {
              if (fr.y > best.frY) continue;
              if (fr.y === best.frY) {
                if (fr.x > best.frX) continue;
                if (fr.x === best.frX && anchor >= best.anchor) continue;
              }
            }
          }
        }
        best = { x, y, frX: fr.x, frY: fr.y, anchor };
        bestShort = short;
        bestLong = long;
      }
    }
    if (best === null) {
      if (held && tally !== undefined) tally.missedByAnchor++;
      placed.push(null);
      // A caller that keeps only a pass placing every cell has its answer
      // (`placePass`, `wholeOrNothing`): the rest are not placed.
      if (stopAtMiss) {
        while (placed.length < shapes.length) placed.push(null);
        return placed;
      }
      continue;
    }
    if (best.anchor === 1 && tally !== undefined) tally.secondAnchorPlaced++;
    const put: Rect = { x: best.x, y: best.y, w: shape.width, h: shape.height };
    for (const other of owned) {
      // Two cells that do not overlap cannot share a texel, and that answer
      // takes no texel to read; only an overlap is scanned, and only over the
      // overlap's own box (`shapesMeet`).
      const apart =
        put.x >= other.x + other.shape.width || other.x >= put.x + put.w || put.y >= other.y + other.shape.height || other.y >= put.y + put.h;
      if (apart) continue;
      if (shapesMeet(shape, put.x, put.y, other.shape, other.x, other.y)) {
        throw new CompileError(
          `internal: the footprint pass placed a ${shape.width}x${shape.height} cell at ${put.x},${put.y} over ` +
            `the footprint of the ${other.shape.width}x${other.shape.height} cell at ${other.x},${other.y}`, 'CE_ATLAS_INTERNAL_FOOTPRINT_OVERLAP',
        );
      }
    }
    placed.push(put);
    owned.push({ shape, x: put.x, y: put.y });
    if (put.y + put.h > maxBottom) {
      while (placed.length < shapes.length) placed.push(null);
      return placed;
    }
    freeLength = splitFreeByCell(free, freeLength, put.x, put.y, shape.rects, minW, minH, edgeIndex, partition, tally);
  }
  return placed;
}

/**
 * One footprint pass on an empty `pageW x pageH` page, run to its end, with
 * what it counted — exported for `tools/pack_anchor.ts` (issue #1104).
 */
export function footprintPass(
  shapes: readonly CellShape[],
  pageW: number,
  pageH: number,
  anchors: FootprintAnchors = DEFAULT_FOOTPRINT_ANCHORS,
): { rects: Array<{ x: number; y: number; w: number; h: number } | null>; tally: PassTally } {
  const tally = emptyTally();
  const rects = packOnePageByFootprint(shapes, pageW, pageH, Infinity, false, true, tally, anchors);
  return { rects, tally };
}
