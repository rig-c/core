import {
  type PageEdges,
  FREE_EDGE_STEP,
  type FootprintAnchors,
  DEFAULT_FOOTPRINT_ANCHORS,
  type Rect,
  type PassTally,
  emptyTally,
} from './packing.ts';
import { placePass } from './placement.ts';
import type { CellShape } from './cells.ts';

/**
 * The largest power of two that is at most `n`.
 *
 * `--page-size 1000` therefore means 512, not 1024: the flag is a ceiling the
 * page may not exceed, and page edges are powers of two (see `packAtlas`). A
 * value that is already a power of two passes through unchanged, which is every
 * value anybody types.
 */
export function floorPowerOfTwo(n: number): number {
  let p = 1;
  while (p * 2 <= n) p *= 2;
  return p;
}

/**
 * The smallest power-of-two page that holds these cells, and where they land on
 * it — or `null` when they do not fit `maxEdge x maxEdge` at all.
 *
 * Every power-of-two pair up to the maximum is tried in order of increasing
 * area, then increasing width, so the answer is a total order and two packs of
 * the same set choose the same page. Powers of two are not decoration:
 * `region.x / page.width` is the coordinate every texel is read through, and a
 * power-of-two denominator makes that division exact in binary floating point.
 *
 * ⭐ One search, two callers, and that is the point. It picks the single page a
 * set that fits gets, and it picks each SPILLED page's own size — so "the page
 * written is the smallest that holds what is on it" is one rule with one
 * implementation rather than a rule and an exception.
 */
export function smallestPageFor(
  cells: Array<{ w: number; h: number }>,
  maxEdge: number,
  pageEdges: PageEdges,
  shapes?: readonly CellShape[],
  anchors: FootprintAnchors = DEFAULT_FOOTPRINT_ANCHORS,
  tally?: PassTally,
  stopAtMiss = true,
  partition = true,
): { width: number; height: number; rects: Rect[] } | null {
  if (pageEdges === 'free') return smallestFreePageFor(cells, maxEdge, shapes, anchors, tally, stopAtMiss, partition);
  const edges: number[] = [];
  for (let e = 1; e <= maxEdge; e *= 2) edges.push(e);
  const candidates: Array<{ w: number; h: number }> = [];
  for (const w of edges) for (const h of edges) candidates.push({ w, h });
  candidates.sort((a, b) => a.w * a.h - b.w * b.h || a.w - b.w);
  for (const candidate of candidates) {
    const attempt = placePass(cells, shapes, candidate.w, candidate.h, Infinity, { wholeOrNothing: stopAtMiss, anchors, tally, partition });
    if (attempt.some((r) => r === null)) continue;
    return { width: candidate.w, height: candidate.h, rects: attempt as Rect[] };
  }
  return null;
}

/**
 * The smallest `free` page that holds these cells, and where they land on it —
 * or `null` when they do not fit `maxEdge x maxEdge` at all.
 *
 * The rule, which `docs/AUTHORING.md` §0.1 states in the same words:
 *
 *   * the candidate WIDTHS are every whole width from the widest cell up to
 *     `maxEdge` (`FREE_EDGE_STEP` is 1);
 *   * at each width the cells are placed by the same MaxRects pass as a `pot`
 *     page, on a page `maxEdge` tall, and the HEIGHT is the bottom edge of the
 *     lowest cell — what that placement needs, not rounded;
 *   * the page with the least area wins, then the squarer (smaller |width −
 *     height|), then the narrower. Every candidate has a distinct width, so that
 *     last key makes the order total and the answer a function of the cells.
 *
 * ⚠️ The height is read off one placement rather than searched for, and that is
 * a definition, not an approximation of one: MaxRects' success is not monotonic
 * in the page height (a shorter page changes which free rectangle scores best),
 * so "the least height that fits" is not a quantity a bisection could find, and a
 * definition that could not be computed exactly would not be deterministic.
 *
 * ⭐ **Two bounds make every width cheap, and neither can change the answer**
 * (issue #872). Both compare against the best page found so far, and both are
 * strict, so a width that could still TIE the best — and win on the squarer or
 * narrower key — is always placed to the end:
 *
 *   * a width is not placed at all when the cells' own area exceeds
 *     `width x maxEdge` (it cannot fit), or when `width x` the tallest cell
 *     already exceeds the best area (no page at that width is shorter than its
 *     tallest cell);
 *   * a placement is abandoned the moment its lowest cell's bottom edge makes
 *     `width x bottom` exceed the best area. The bottom edge only grows as cells
 *     are added, so the page that placement would have finished is larger still.
 *
 * Neither changes a placement that runs to the end — the pass is the `pot` pass,
 * on the same page, and abandoning it only stops it early — so the winner is the
 * every-width winner, and `PK75` compares the two on every set it builds. What
 * they save, measured on the twelve sets: 391,854 cell placements for an
 * unbounded every-width search, 47,978 bounded, against 12,361 for the retired
 * 32-px grid.
 */
function smallestFreePageFor(
  cells: Array<{ w: number; h: number }>,
  maxEdge: number,
  shapes?: readonly CellShape[],
  anchors: FootprintAnchors = DEFAULT_FOOTPRINT_ANCHORS,
  tally?: PassTally,
  stopAtMiss = true,
  partition = true,
): { width: number; height: number; rects: Rect[] } | null {
  const search = freePageSearch(cells, maxEdge, shapes, { anchors, stopAtMiss, partition });
  if (tally !== undefined) for (const key of Object.keys(tally) as Array<keyof PassTally>) tally[key] += search.tally[key];
  return search.page;
}

/** What one `free` page search did: the page it chose, and what each width cost. */
export interface FreePageSearch {
  page: { width: number; height: number; rects: Array<{ x: number; y: number; w: number; h: number }> } | null;
  /** Candidate widths, from the widest cell to `maxEdge`. */
  widths: number;
  /** Widths whose placement ran to the end. */
  completed: number;
  /** Widths whose placement stopped once its lowest cell made the page larger than the best so far. */
  abandoned: number;
  /** Widths never placed: too narrow for the cells' area, or wide enough that the tallest cell alone loses. */
  skipped: number;
  /** What the passes placed, by kind (`PassTally`). */
  tally: PassTally;
}

/**
 * How `freePageSearch` runs its passes — for the selftest's plants only
 * (`PK94`, `PK95`, `PK106`). Each turns one saving off: `stopAtMiss: false`
 * runs every footprint pass to its end and `edgeIndex: false` splits and
 * prunes the whole free list by scanning all of it (issue #1102's two);
 * `partition: false` splits every band over the whole list but keeps the edge
 * index (issue #1165's). The page is the same either way; only what it costs
 * differs, and the plants hold that.
 */
export interface FreePageSearchOptions {
  stopAtMiss?: boolean;
  /** `false` splits the whole free list and scans all of it for a piece's containers (`splitFree`), as the prune did before issue #1102. */
  edgeIndex?: boolean;
  /** `false` splits every band over the whole free list (`splitFreeByCell`), as before issue #1165 — the plant of `PK106`. */
  partition?: boolean;
  /** Where a candidate may anchor a cell (`FOOTPRINT_ANCHORS`) — `tools/pack_anchor.ts`'s candidate rules; default `box`. */
  anchors?: FootprintAnchors;
}

/**
 * `smallestFreePageFor`'s search with its bookkeeping — exported so the
 * selftest can compare its page against an unbounded every-width reference and
 * see that the bounds did prune (`PK75`). The page is the whole of what the
 * packer uses; the counts are for the control. `shapes`, one per cell, is
 * `shape: 'polygon'`'s placement (`placePass`); absent, the rectangle pass.
 */
export function freePageSearch(
  cells: Array<{ w: number; h: number }>,
  maxEdge: number,
  shapes?: readonly CellShape[],
  options: FreePageSearchOptions = {},
): FreePageSearch {
  const wholeOrNothing = options.stopAtMiss ?? true;
  let widest = 0;
  let tallest = 0;
  let cellArea = 0;
  for (const cell of cells) {
    widest = Math.max(widest, cell.w);
    tallest = Math.max(tallest, cell.h);
    cellArea += cell.w * cell.h;
  }
  // 🔒 Under `polygon` cells may overlap, so their area is no bound on the page;
  // what is, is the texels they OWN, which are disjoint (issue #1099). Bounding
  // by the cells' area skipped every width a polygon spill page needed, and a
  // spilled page whose cells overlapped was refused as fitting no page at all.
  if (shapes !== undefined) {
    cellArea = 0;
    for (const shape of shapes) cellArea += shape.owned;
  }
  const out: FreePageSearch = { page: null, widths: 0, completed: 0, abandoned: 0, skipped: 0, tally: emptyTally() };
  let best: { width: number; height: number; rects: Rect[] } | null = null;
  for (let width = Math.ceil(widest / FREE_EDGE_STEP) * FREE_EDGE_STEP; width <= maxEdge; width += FREE_EDGE_STEP) {
    out.widths++;
    const bestArea = best === null ? Infinity : best.width * best.height;
    if (cellArea > width * maxEdge || width * tallest > bestArea) {
      out.skipped++;
      continue;
    }
    const maxBottom = best === null ? Infinity : Math.floor(bestArea / width);
    const attempt = placePass(cells, shapes, width, maxEdge, maxBottom, { wholeOrNothing, tally: out.tally, edgeIndex: options.edgeIndex ?? true, anchors: options.anchors, partition: options.partition ?? true });
    let height = 0;
    for (const r of attempt) if (r !== null) height = Math.max(height, r.y + r.h);
    if (height > maxBottom) {
      out.abandoned++;
      continue;
    }
    out.completed++;
    if (attempt.some((r) => r === null)) continue;
    const rects = attempt as Rect[];
    if (best !== null) {
      const area = width * height;
      if (area > bestArea) continue;
      if (area === bestArea) {
        const square = Math.abs(width - height);
        const bestSquare = Math.abs(best.width - best.height);
        if (square > bestSquare) continue;
        if (square === bestSquare && width >= best.width) continue;
      }
    }
    best = { width, height, rects };
  }
  out.page = best;
  return out;
}
