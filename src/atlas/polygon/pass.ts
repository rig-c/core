import type { FootprintAnchors, Rect, PassTally } from '../packing.ts';
import { type CellShape, shapesMeet } from '../cells.ts';
import { splitFreeByCell } from './partition.ts';

interface PassOptions {
  minW: number;
  minH: number;
  maxBottom: number;
  stopAtMiss: boolean;
  edgeIndex: boolean;
  tally?: PassTally;
  anchors: FootprintAnchors;
  partition: boolean;
}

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
export function placeFootprints(
  shapes: readonly CellShape[],
  pageW: number,
  pageH: number,
  { minW, minH, maxBottom, stopAtMiss, edgeIndex, tally, anchors, partition }: PassOptions,
) {
  // The free list is `free`'s first `freeLength` entries (`splitFree`).
  const free: Rect[] = [{ x: 0, y: 0, w: pageW, h: pageH }];
  let freeLength = 1;
  const placed: Array<Rect | null> = [];
  const owned: Array<{ shape: CellShape; x: number; y: number }> = [];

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
        return { shape, put, other };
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
