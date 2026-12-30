import { CompileError } from '../errors.ts';
import type { PageEdges, FootprintAnchors, PackInput, Placement, PassTally } from './packing.ts';
import { smallestPageFor } from './search.ts';
import { placePass } from './placement.ts';
import { type CellShape, footprintCell } from './cells.ts';

/** Where every part lands and the size each page is written at — one candidate's whole pack, before anything is drawn. */
export interface PackLayout {
  /** page index -> the placements on it, in packing order. */
  perPage: Placement[][];
  /** page index -> the size that page is written at. */
  pageSizes: Array<{ width: number; height: number }>;
  placements: Placement[];
}

/**
 * One whole pack's layout under one placement rule: the single-page search,
 * or — when the set does not fit one page — the spill, each page then shrunk
 * to the smallest that holds it. `shapes` absent is the rectangle pass
 * throughout (`rect`, and the first of `polygon`'s candidates); given, the
 * footprint pass under `anchors`.
 */
export function layoutPack(
  sorted: readonly PackInput[],
  cells: Array<{ w: number; h: number }>,
  shapes: readonly CellShape[] | undefined,
  maxEdge: number,
  pageEdges: PageEdges,
  padding: number,
  anchors: FootprintAnchors,
  tally?: PassTally,
  stopAtMiss = true,
  partition = true,
): PackLayout {
  const single = smallestPageFor(cells, maxEdge, pageEdges, shapes, anchors, tally, stopAtMiss, partition);

  /** page index -> the placements on it, in packing order. */
  const perPage: Placement[][] = [];
  /** page index -> the size that page is written at. */
  const pageSizes: Array<{ width: number; height: number }> = [];
  const placements: Placement[] = [];
  if (single !== null) {
    perPage.push([]);
    pageSizes.push({ width: single.width, height: single.height });
    single.rects.forEach((rect, i) => {
      const place: Placement = {
        region: sorted[i].region,
        page: 0,
        x: rect.x + padding,
        y: rect.y + padding,
        width: sorted[i].width,
        height: sorted[i].height,
      };
      perPage[0].push(place);
      placements.push(place);
    });
  } else {
    // Spill. Which parts share a page is decided at the MAXIMUM size — that is
    // what makes the boundary deterministic and independent of the shrink below
    // — and parts are taken in packing order, whatever will not fit the current
    // page opening the next one.
    let remaining = sorted.map((input, i) => ({ input, cell: cells[i], shape: shapes?.[i] }));
    const shapesOf = (list: typeof remaining): CellShape[] | undefined =>
      shapes === undefined ? undefined : list.map((r) => r.shape ?? footprintCell(r.input.width, r.input.height, padding));
    while (remaining.length > 0) {
      const pageIndex = perPage.length;
      const attempt = placePass(
        remaining.map((r) => r.cell),
        shapesOf(remaining),
        maxEdge,
        maxEdge,
        Infinity,
        { anchors, tally, partition },
      );
      const onPage: typeof remaining = [];
      const leftOver: typeof remaining = [];
      attempt.forEach((rect, i) => {
        if (rect === null) leftOver.push(remaining[i]);
        else onPage.push(remaining[i]);
      });
      if (onPage.length === 0) {
        // Unreachable: every cell was proven to fit an empty page by `packAtlas`. Kept as
        // a named stop rather than an infinite loop if that ever stops holding.
        throw new CompileError(
          `packing stalled with ${remaining.length} region(s) left and an empty ${maxEdge}x${maxEdge} page`, 'CE_ATLAS_PACKING_STALLED',
        );
      }
      // ⭐ Then the page is written at the smallest power-of-two pair that holds
      // the cells assigned to it, not at the maximum (issue #266, follow-up 3).
      // A spill used to write `pageSize x pageSize` for every page, so a set that
      // overflowed by one small part paid for a second full page of transparency
      // — 4 MiB of decoded RAM at the 2048 default for a part that might be
      // 64x64. Re-packing through the same search the single-page case uses is
      // what keeps "the page written is the smallest that holds what is on it"
      // one rule; a page whose own cells need the maximum simply gets it back.
      const shrunk = smallestPageFor(
        onPage.map((r) => r.cell),
        maxEdge,
        pageEdges,
        shapesOf(onPage),
        anchors,
        tally,
        stopAtMiss,
        partition,
      );
      if (shrunk === null) {
        // Unreachable for the same reason as the stall above: these cells were
        // just placed on a maxEdge page.
        throw new CompileError(`page ${pageIndex + 1} of the spill holds ${onPage.length} region(s) that no page fits`, 'CE_ATLAS_SPILL_UNPACKABLE');
      }
      const onThisPage: Placement[] = [];
      shrunk.rects.forEach((rect, i) => {
        const place: Placement = {
          region: onPage[i].input.region,
          page: pageIndex,
          x: rect.x + padding,
          y: rect.y + padding,
          width: onPage[i].input.width,
          height: onPage[i].input.height,
        };
        onThisPage.push(place);
        placements.push(place);
      });
      perPage.push(onThisPage);
      pageSizes.push({ width: shrunk.width, height: shrunk.height });
      remaining = leftOver;
    }
  }

  return { perPage, pageSizes, placements };
}
