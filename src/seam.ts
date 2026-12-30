/**
 * Where two slots that meet stop meeting — the reading behind
 * `rigc render --seam <a>:<b>[,…]` (issue #1456).
 *
 * ⭐ **A reading, not a gate**, as `--folds` and `--pass-through` are. A cut rig
 * can tear in motion: two pieces that meet at a joint pull apart and the
 * background shows between them, or one piece swings clear of the piece it was
 * painted to tuck under and the overlap band it carries shows where nothing was.
 * Either can be intended, so this names the frames and decides nothing — it
 * never changes an exit code.
 *
 * ## The frame of reference
 *
 * A seam cannot be read in the world: a limb that swings moves both of its pieces
 * away from where they were at the setup pose, and that is motion, not a tear.
 * It is read **from each piece's own point of view**. A world point `q` of a
 * frame is carried back into a piece's setup pose by the affine map of that
 * piece's triangle holding `q` as the frame poses it — so the point a piece
 * draws at `q` at the frame is the point it drew at the carried-back position at
 * the setup pose, by construction. Outside the piece's mesh the map of the
 * triangle `q` is least outside of (the largest smallest barycentric weight,
 * the lowest index on a tie) is extended to it: exact for a region and for any
 * mesh one bone moves, and the nearest affine piece of a skinned one.
 *
 * Two pieces that move together carry `q` back to one point, so whatever the
 * pose does to the pair as a whole reads nothing.
 *
 * ## What the reading counts
 *
 * Every number is a cell of one world grid per frame: cells one texel of the
 * coarser of the two drawings at the setup pose (`texelSize`, the step
 * `--pass-through` already steps by), on multiples of that texel from the world
 * origin. A cell is drawn by a piece when the renderer's own traversal paints
 * its centre at `DRAWN_ALPHA` or more — the half-opacity line the pass-through
 * reading draws outlines at; no other threshold enters.
 *
 * - **The band** is the cells both drawings draw at the setup pose — where the
 *   two were painted to overlap. A frame where the band is empty has no seam to
 *   read, and a pair whose band is empty on every frame both draw is a **SKIP**,
 *   never a pass. The band has no width of its own: it is the overlap the art
 *   states, dilated by nothing.
 * - **gap** — neither drawing paints the cell, and at least one inverse
 *   attachment map finds setup art there. The candidate must lie in both the
 *   outer hull of the transported band centres AND a local sweep joining the
 *   SAME setup band cell through the two attachment maps. Local sweeps are
 *   convex hulls of that cell's eight carried corners; they do not bridge
 *   unrelated overlap islands or concave notches. The rig's alpha and triangle
 *   maps supply this joint support, with no pivot radius. This is an explicit
 *   geometric reading, not an inference of artistic intent or all possible tears.
 * - **ghost** — a one-sided drawing carried from the setup band whose partner's
 *   inverse map finds no setup art. Count it only if that slot still contributes
 *   after source-over in frame draw order: later opaque art hides it, partial
 *   alpha retains a contribution. All fragments of later slots participate.
 * - **exposureA/B** — whole-drawing positive-alpha cells of each named slot
 *   where removing all fragments of that slot leaves alpha zero. Other slots
 *   exclude exposure regardless of draw order, even below half opacity. Exposure
 *   is independent of the band and is measured with an absent partner too; it
 *   never enters opens/maxPx. It is not a difference from setup.
 *
 * Hits carry cell count, area and whole-cell world box; sparse spans and earliest
 * worst-frame summaries share one derivation. gapOpen/gapCovered still partition
 * gap by zero/positive alpha of the transparent whole-skeleton composite.
 * Shared transforms read closed. The outer-hull reach remains bounded: tears
 * outside the transported setup overlap are not certified absent by a zero.
 *
 * `jointContact` separately observes material connectivity on that same grid.
 * Initially overlapping, single-component drawings are joined if their posed
 * union is edge-connected, separated otherwise. Missing bands or non-single
 * components are unavailable. Joined does not rule out local holes or notches;
 * separated does not infer artistic intent. Raw gap can include an external
 * rotational crescent of a joined pair and is deliberately unchanged.
 *
 * Pure: no clock, no randomness, no runtime. The pieces, the attachments and the
 * rest table are handed in by whichever poser drew the frames.
 */

import type { Plate } from '../tools/plate.ts';
import type { AttachmentRest } from './render_shared.ts';
import { slotCells } from './seam/cells.ts';
import { checkFrame, checkPairs } from './seam/evidence.ts';
import { type Contact, readFrame, unavailableContact } from './seam/frame.ts';
import { pairGrid, restTable } from './seam/grid.ts';
import { SeamError, type SeamContactFrame, type SeamFrame, type SeamHit, type SeamKindReading, type SeamOptions, type SeamPair, type SeamPairReading, type SeamPlant, type SeamSpan } from './seam/types.ts';

export * from './seam/types.ts';
export { readSeamPairs } from './seam/evidence.ts';
export { setupCellReader } from './seam/cells.ts';
export { carry } from './seam/geometry.ts';
export { seamGridOf } from './seam/grid.ts';
export { SEAM_READING, seamFileOf, seamLine, seamText } from './seam/report.ts';

/** `frames` as spans of consecutive indices, each with its first and last time and its most cells. */
function spansOf(frames: readonly SeamHit[]): SeamSpan[] {
  const spans: SeamSpan[] = [];
  for (const f of frames) {
    const last = spans[spans.length - 1];
    if (last !== undefined && last.frames[1] === f.index - 1) {
      last.frames[1] = f.index;
      last.times[1] = f.time;
      last.maxPx = Math.max(last.maxPx, f.px);
    } else spans.push({ frames: [f.index, f.index], times: [f.time, f.time], maxPx: f.px });
  }
  return spans;
}

function kindOf(frames: SeamHit[]): SeamKindReading {
  let worst: SeamHit | null = null;
  for (const f of frames) if (worst === null || f.px > worst.px) worst = f;
  return { frames, spans: spansOf(frames), worst };
}

/**
 * Every pair's reading over one frame set: `rest` the rest table, `frames` the
 * frames as the sampler returned them (pieces in draw order, attachments whole),
 * `pages` the atlas pages the pieces sample. Refused by name: a slot a clip cuts
 * at a frame, whose drawing is no longer its attachment's, and a drawing with no
 * area at its setup pose, which has no texel to grid by.
 */
export function seamsOf(
  pairs: readonly SeamPair[],
  rest: readonly AttachmentRest[],
  frames: readonly SeamFrame[],
  pages: ReadonlyMap<string, Plate>,
  plant: SeamPlant = {},
  options: SeamOptions = {},
): SeamPairReading[] {
  checkPairs(pairs);
  const restOf = restTable(rest);
  for (const [i, frame] of frames.entries()) {
    if (frame == null) throw new SeamError(`frames[${i}] is missing: expected a sampled frame`);
    checkFrame(frame);
  }
  return pairs.map(({ a, b }) => {
    let drawn = 0;
    let banded = 0;
    const gaps: SeamHit[] = [];
    const ghosts: SeamHit[] = [];
    const ghostsA: SeamHit[] = [];
    const ghostsB: SeamHit[] = [];
    const openGaps: SeamHit[] = [];
    const coveredGaps: SeamHit[] = [];
    const exposuresA: SeamHit[] = [], exposuresB: SeamHit[] = [];
    const contacts: SeamContactFrame[] = [];
    for (const frame of frames) {
      const { A, B, grid: exposureGrid } = pairGrid({ a, b }, restOf, frame, pages);
      const contact = (reading: Contact): void => { contacts.push({ index: frame.index, time: frame.time, ...reading }); };
      if (A === null || B === null) contact(unavailableContact('both named slots must draw on this frame'));
      if (exposureGrid === null) continue;
      const exposureCell = exposureGrid.cell;
      const exposure = slotCells(frame, pages, exposureGrid, [a, b]);
      for (const [i, into] of [[0, exposuresA], [1, exposuresB]] as const) {
        const cells = exposure[i].exposure;
        if (cells.px > 0 && cells.box !== null) into.push({ index: frame.index, time: frame.time, px: cells.px, cell: exposureCell, area: cells.px * exposureCell * exposureCell, box: cells.box });
      }
      if (A === null || B === null) continue;
      drawn++;
      const cell = exposureCell;
      const read = readFrame(A, B, cell, plant, frame, pages, exposureGrid, exposure.map((m) => m.visible), options);
      if (read === null) { contact(unavailableContact('no shared half-opacity cell at the setup pose; no band to identify a joint')); continue; }
      const fragmented = [a, b].some(slot => frame.pieces.filter(p => p.slot === slot).length !== 1);
      contact(fragmented ? unavailableContact('each named slot must draw exactly one fragment for material contact') : read.contact);
      banded++;
      if (options.cells) {
        options.cells(read.gapOpen.cells!, cell);
        options.cells(read.gapCovered.cells!, cell);
      }
      for (const [cells, into] of [[read.gap, gaps], [read.ghost, ghosts], [read.ghostA, ghostsA], [read.ghostB, ghostsB], [read.gapOpen, openGaps], [read.gapCovered, coveredGaps]] as const) {
        if (cells.px > 0 && cells.box !== null) into.push({ index: frame.index, time: frame.time, px: cells.px, cell, area: cells.px * cell * cell, box: cells.box, ...(cells.cells === undefined ? {} : { cells: cells.cells }) });
      }
    }
    const gap = kindOf(gaps);
    const ghost = kindOf(ghosts);
    const opens = [...new Set([...gaps, ...ghosts].map((f) => f.index))].sort((x, y) => x - y);
    const maxPx = Math.max(0, ...gaps.map((f) => f.px), ...ghosts.map((f) => f.px));
    const status = banded === 0 && !plant.skipAsRead ? 'skip' : 'read';
    return { a, b, drawn, banded, status, opens, maxPx, gap, ghost, ghostA: kindOf(ghostsA), ghostB: kindOf(ghostsB), gapOpen: kindOf(openGaps), gapCovered: kindOf(coveredGaps), exposureA: kindOf(exposuresA), exposureB: kindOf(exposuresB), jointContact: { frames: contacts } };
  });
}
