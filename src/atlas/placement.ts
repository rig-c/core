import { type FootprintAnchors, DEFAULT_FOOTPRINT_ANCHORS, type Rect, type PassTally } from './packing.ts';
import type { CellShape } from './cells.ts';
import { packOnePageByFootprint } from './polygon.ts';

/**
 * One `free` candidate, unbounded: the cells placed at `width` on a page
 * `maxEdge` tall, and the height that placement needs — or `null` when they do
 * not all fit. It is the pass `freePageSearch` runs at each width with no
 * bound, exported so the selftest can rebuild a reference search from the same
 * placement (`PK74`'s 32-px grid, `PK75`'s every width, `PK76`'s `pot` search).
 */
export function placeAtWidth(
  cells: Array<{ w: number; h: number }>,
  width: number,
  height: number,
): { width: number; height: number; rects: Array<{ x: number; y: number; w: number; h: number }> } | null {
  const attempt = packOnePage(cells, width, height);
  if (attempt.some((r) => r === null)) return null;
  const rects = attempt as Rect[];
  let bottom = 0;
  for (const r of rects) bottom = Math.max(bottom, r.y + r.h);
  return { width, height: bottom, rects };
}

/**
 * MaxRects with Best Short Side Fit, no rotation.
 *
 * The free list starts as the whole page and every placement splits every free
 * rectangle it overlaps into up to four new ones, after which rectangles wholly
 * contained in another are pruned. It is the standard formulation (Jylänki 2010)
 * and it is here rather than in a dependency because rigc has one dependency and
 * a bin packer is 90 lines.
 *
 * 🔒 **Determinism.** BSSF's score can tie, and a tie broken by "whichever came
 * first in the free list" makes the output depend on the order splits happened
 * to be pushed. So the tie-break is spelled out and total — smallest long-side
 * leftover, then topmost, then leftmost — and the caller sorts its input before
 * calling. Same inputs, byte-identical page.
 *
 * `maxBottom` is the `free` search's abandon bound (see `freePageSearch`): once a
 * placed cell's bottom edge passes it the pass stops, and the cells not placed
 * are `null`. The default, `Infinity`, never stops a pass — which is every `pot`
 * call, so a `pot` page is placed exactly as it was before the bound existed.
 */
function packOnePage(
  cells: Array<{ w: number; h: number }>,
  pageW: number,
  pageH: number,
  maxBottom = Infinity,
): Array<Rect | null> {
  const free: Rect[] = [{ x: 0, y: 0, w: pageW, h: pageH }];
  const placed: Array<Rect | null> = [];

  for (const cell of cells) {
    let best: Rect | null = null;
    let bestShort = Infinity;
    let bestLong = Infinity;
    for (const fr of free) {
      if (fr.w < cell.w || fr.h < cell.h) continue;
      const leftoverW = fr.w - cell.w;
      const leftoverH = fr.h - cell.h;
      const short = Math.min(leftoverW, leftoverH);
      const long = Math.max(leftoverW, leftoverH);
      if (best !== null) {
        if (short > bestShort) continue;
        if (short === bestShort) {
          if (long > bestLong) continue;
          if (long === bestLong) {
            if (fr.y > best.y) continue;
            if (fr.y === best.y && fr.x >= best.x) continue;
          }
        }
      }
      best = fr;
      bestShort = short;
      bestLong = long;
    }
    if (best === null) {
      placed.push(null);
      continue;
    }
    const put: Rect = { x: best.x, y: best.y, w: cell.w, h: cell.h };
    placed.push(put);
    if (put.y + put.h > maxBottom) {
      while (placed.length < cells.length) placed.push(null);
      return placed;
    }

    // Split every free rectangle the placement overlaps, then prune.
    const next: Rect[] = [];
    for (const fr of free) {
      const overlaps = put.x < fr.x + fr.w && put.x + put.w > fr.x && put.y < fr.y + fr.h && put.y + put.h > fr.y;
      if (!overlaps) {
        next.push(fr);
        continue;
      }
      if (put.x > fr.x) next.push({ x: fr.x, y: fr.y, w: put.x - fr.x, h: fr.h });
      if (put.x + put.w < fr.x + fr.w) {
        next.push({ x: put.x + put.w, y: fr.y, w: fr.x + fr.w - (put.x + put.w), h: fr.h });
      }
      if (put.y > fr.y) next.push({ x: fr.x, y: fr.y, w: fr.w, h: put.y - fr.y });
      if (put.y + put.h < fr.y + fr.h) {
        next.push({ x: fr.x, y: put.y + put.h, w: fr.w, h: fr.y + fr.h - (put.y + put.h) });
      }
    }
    const contains = (a: Rect, b: Rect): boolean =>
      b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;
    free.length = 0;
    for (let i = 0; i < next.length; i++) {
      if (next[i].w <= 0 || next[i].h <= 0) continue;
      let contained = false;
      for (let j = 0; j < next.length && !contained; j++) {
        if (i === j || next[j].w <= 0 || next[j].h <= 0) continue;
        // On a mutual containment (two identical rectangles) the later index
        // loses, so exactly one survives and it is always the same one.
        if (contains(next[j], next[i]) && (j < i || !contains(next[i], next[j]))) contained = true;
      }
      if (!contained) free.push(next[i]);
    }
  }
  return placed;
}

/**
 * One placement pass: the rectangle pass (`packOnePage`) when `shapes` is
 * absent, which is every `shape: 'rect'` call and so every pack made before the
 * option existed, and the footprint pass (`packOnePageByFootprint`) when it is
 * given.
 */
export function placePass(
  cells: Array<{ w: number; h: number }>,
  shapes: readonly CellShape[] | undefined,
  pageW: number,
  pageH: number,
  maxBottom = Infinity,
  pass: PassOptions = {},
): Array<Rect | null> {
  const wholeOrNothing = pass.wholeOrNothing ?? false;
  const tally = pass.tally;
  if (shapes === undefined || shapes.every((s) => s.whole)) {
    const byRect = packOnePage(cells, pageW, pageH, maxBottom);
    if (tally !== undefined) tally.rectPlaced += placedCount(byRect);
    return byRect;
  }
  // ⭐ `wholeOrNothing` is the page searches' question (issue #1102): they keep
  // a pass only when it placed every cell, so a pass that has missed one is
  // already discarded, whatever it does next. Two savings follow, and neither
  // can change a page the search keeps:
  //
  //   * the rectangle pass is not run when the cells' own area exceeds the
  //     page — disjoint rectangles cannot all fit, so it could not place every
  //     cell, and the pass it would have lost or won against is discarded either
  //     way (a footprint pass that placed every cell beats a rectangle pass that
  //     did not, on the first key);
  //   * the footprint pass stops at its first miss (`packOnePageByFootprint`'s
  //     `stopAtMiss`), returning the cells after it as not placed.
  //
  // What is returned can then differ from the full answer only in which of two
  // failed passes it is, or in how many cells a failed pass placed — and the
  // searches read neither. The spill's assignment pass, which keeps the cells
  // a pass did place, never asks this (`packAtlas`).
  //
  // Measured on a replica of a production rig (31 meshes, a two-page `free`
  // spill at 2048, padding 2), where the pack took 260–304 s against `rect`'s
  // 0.14–0.24 s: the single-page search ran a full footprint pass at every one of its
  // 854 widths (54 % of the time), because nothing fits and so no best page
  // ever bounds a width, and the first page's own search ran one at every width
  // it did not abandon (46 %). The largest cell's owned box does not start at
  // its cell's corner, so on an empty page that cell is every footprint pass's
  // first miss — all 1,709 of them — and every one of those passes was thrown
  // away (issue #1104 measures the anchor that causes it). With the early stop the pack takes 0.15–0.7 s by the load, the
  // same pages.
  const rectCanFit = !wholeOrNothing || cellAreaOf(cells) <= pageW * pageH;
  const byRect = rectCanFit ? packOnePage(cells, pageW, pageH, maxBottom) : null;
  if (tally !== undefined && byRect !== null) tally.rectPlaced += placedCount(byRect);
  // ⭐ `polygon` never costs a page anything `rect` would have saved. Both passes
  // are run on the same page and the better one is kept: more cells placed,
  // then the higher bottom edge, then — on a tie — the rectangle pass. Two
  // disjoint cells never share a protected texel, so the rectangle pass is
  // itself a legal footprint placement, and keeping it where it is better is
  // choosing between two legal answers, not giving the mode up. Measured
  // before this rule existed: the footprint pass alone wrote larger pages
  // than `rect` on two of the five gallery rigs that carry a mesh, because a
  // greedy pass that places one cell differently places every later one
  // differently too.
  const anchors = pass.anchors ?? DEFAULT_FOOTPRINT_ANCHORS;
  let byFootprint = packOnePageByFootprint(shapes, pageW, pageH, maxBottom, wholeOrNothing, pass.edgeIndex ?? true, tally, anchors === 'best-of' ? 'box' : anchors, pass.partition ?? true);
  if (anchors === 'best-of') {
    // Issue #1104's fourth candidate: both searches on the same page, the
    // better kept and the first anchor's on a tie — so a pass is never worse
    // than the first anchor's on that page.
    if (tally !== undefined) tally.footprintPlaced += placedCount(byFootprint);
    const byTwo = packOnePageByFootprint(shapes, pageW, pageH, maxBottom, wholeOrNothing, pass.edgeIndex ?? true, tally, 'box-or-cell', pass.partition ?? true);
    const bottom = (placed: Array<Rect | null>): number => placed.reduce((n, r) => (r === null ? n : Math.max(n, r.y + r.h)), 0);
    const placedBox = placedCount(byFootprint);
    const placedTwo = placedCount(byTwo);
    if (placedTwo > placedBox || (placedTwo === placedBox && bottom(byTwo) < bottom(byFootprint))) byFootprint = byTwo;
    if (tally !== undefined) tally.footprintPlaced += placedTwo;
  } else if (tally !== undefined) tally.footprintPlaced += placedCount(byFootprint);
  if (byRect === null) return byFootprint;
  const bottomOf = (placed: Array<Rect | null>): number => placed.reduce((n, r) => (r === null ? n : Math.max(n, r.y + r.h)), 0);
  const placedRect = placedCount(byRect);
  const placedFoot = placedCount(byFootprint);
  if (placedFoot !== placedRect) return placedFoot > placedRect ? byFootprint : byRect;
  return bottomOf(byFootprint) < bottomOf(byRect) ? byFootprint : byRect;
}

/** How `placePass` runs — what the page searches ask of it (issue #1102). */
interface PassOptions {
  /** Only a pass that places every cell is kept by the caller. See `placePass`. */
  wholeOrNothing?: boolean;
  /** Where to count what the passes placed. */
  tally?: PassTally;
  /** `splitFree`'s edge index (default on); off only for the selftest's plant. */
  edgeIndex?: boolean;
  /** Where a candidate may anchor a cell (`FOOTPRINT_ANCHORS`). */
  anchors?: FootprintAnchors;
  /** `splitFreeByCell`'s partition (default on); off only for the selftest's plant. */
  partition?: boolean;
}

/** How many cells a pass placed. */
function placedCount(pass: ReadonlyArray<Rect | null>): number {
  let n = 0;
  for (const r of pass) if (r !== null) n++;
  return n;
}

/** The cells' own area — what disjoint rectangles need of a page at least. */
function cellAreaOf(cells: ReadonlyArray<{ w: number; h: number }>): number {
  let area = 0;
  for (const cell of cells) area += cell.w * cell.h;
  return area;
}
