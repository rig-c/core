/**
 * Where a cloth slot passes through a leg slot — the reading behind
 * `rigc render --pass-through <cloth>:<leg>[,…]` (issue #1413).
 *
 * ⭐ **A reading, not a gate**, as `--folds` is. A skirt drawn over a thigh can
 * swing its side straight through the thigh on a build that passes every
 * assertion and every check, and until this it was found by a person looking at
 * the right frame. A real skirt cannot do that while it is in front of the leg:
 * the leg is inside it and leaves through the hem. So this names the frames where
 * the cloth's drawn side lies inside the leg's drawn outline, and decides nothing.
 *
 * ## What "passes through" means here
 *
 * At a frame where both slots draw and the cloth slot draws **over** the leg slot
 * (the frame's own draw order, so a draw-order key is honoured — a leg drawn over
 * the cloth is not read at that frame):
 *
 * 1. **The cloth's rows are its setup pose's.** The cloth is drawn onto a grid in
 *    its own setup-pose geometry (the rest table's vertices: the setup pose's
 *    bones, no deform), at the frame's page UVs and tint. A cell is drawn when the
 *    renderer's own traversal (`rasterisePiece`) paints its centre at half
 *    opacity or more — the half-opacity line is where an antialiased edge sits.
 *    The cell is one texel of the cloth's drawing as the setup pose lays it out
 *    (`texelSize`), so the grid is the drawing's own resolution, not a number
 *    chosen here. Reading the rows in the setup pose's frame rather than the
 *    world's is what keeps a cloth swung or bent by the pose readable: its side
 *    is still its side. Read in world rows, a waist or hem the pose tilts becomes
 *    a "side" on the rows it spans, and a leg under it reads as passing through —
 *    measured on the suite's probe, where a 2.5° swing read a run of 16 off the
 *    tilted waist (`PX11`).
 * 2. **The hem's corner bounds the rows.** On each side, the corner is the
 *    outermost drawn cell in the lower half of the cloth's drawn rows, the lowest
 *    on a tie. Rows from the corner up to the cloth's top are read; rows below it
 *    are the hem's own curve, under which a leg is meant to show.
 * 3. **The run.** On a read row, from the centre of the outermost drawn cell as
 *    the frame poses it, step outward in **world units** — along the setup pose's
 *    outward direction carried to the frame by the affine map of the cloth
 *    triangle that holds that centre, normalised — one step at a time, and count
 *    the steps whose world point the leg's drawing covers at half opacity, until
 *    the first it does not. A step is one texel of the **coarser** of the two
 *    drawings at the setup pose, so the run is in the outlines' own resolution
 *    and in the units the picture shows. That count is how far the leg's outline
 *    passes the cloth's outline on that row, in steps.
 * 4. **A frame passes through** when some read row's run is more than one step
 *    (`PASS_THROUGH_RUN` = 2): one step is the resolution of the outlines themselves.
 *
 * ⚠️ The run is in world steps, not in the cloth's setup-pose cells, for a
 * reason that was measured (issue #1413). Stepped in setup cells, a cloth
 * squashed at a frame reads a longer run than the picture holds: the line
 * printed a depth in units over a box narrower than that depth. The rows are the
 * setup pose's because they say *which* part of the cloth is its side; the run
 * is the world's because it says *how far* the leg shows.
 *
 * Its known blind spots, stated rather than discovered: a cloth whose side widens
 * all the way to its waist has its corner at mid-height and the rows below it
 * unread; a leg the cloth's side never meets on a read row (the leg wholly beside
 * the cloth, entering above its top) has no run to count; and the rows are the
 * setup pose's, so a cloth authored lying on its side reads its side as a hem.
 *
 * Pure: no clock, no randomness, no runtime. The pieces, the attachments and the
 * rest table are handed in by whichever poser drew the frames.
 */

import type { Plate } from '../../tools/plate.ts';
import type { AttachmentRest } from '../render_shared/poser.ts';
import { drawingOf, restTable } from './evidence.ts';
import { runsAt } from './runs.ts';
import { type PairReading, type PassDepth, type PassFrame, type PassPair, type PassPlant, PASS_THROUGH_RUN, PassThroughError } from './types.ts';

/**
 * Every pair's reading over one frame set: `rest` the rest table, `frames` the
 * frames as the sampler returned them (pieces in draw order, attachments whole),
 * `pages` the atlas pages the pieces sample. Refused by name: a cloth a clip cuts
 * at a frame, whose outline is no longer its attachment's, and a cloth whose
 * drawing has no area.
 */
export function passThroughOf(
  pairs: readonly PassPair[],
  rest: readonly AttachmentRest[],
  frames: readonly PassFrame[],
  pages: ReadonlyMap<string, Plate>,
  plant: PassPlant = {},
): PairReading[] {
  const restOf = restTable(rest);
  const need = plant.run ?? PASS_THROUGH_RUN;
  return Array.from(pairs, (pair, i) => {
    if (pair == null) throw new PassThroughError(`pair[${i}] is missing: expected a cloth and leg slot`);
    const { cloth, leg } = pair;
    if (typeof cloth !== 'string' || cloth === '' || typeof leg !== 'string' || leg === '') {
      throw new PassThroughError(`pair[${i}] has cloth ${JSON.stringify(cloth)} and leg ${JSON.stringify(leg)}: expected two non-empty slot names`);
    }
    const reading: PairReading = { cloth, leg, drawn: 0, over: 0, frames: [], deepest: null };
    for (const [position, frame] of frames.entries()) {
      if (frame == null) throw new PassThroughError(`frames[${position}] is missing: expected a sampled frame`);
      const ci = frame.pieces.findIndex((p) => p.slot === cloth);
      const li = frame.pieces.findIndex((p) => p.slot === leg);
      if (ci < 0 || li < 0) continue;
      reading.drawn++;
      if (!plant.ignoreDrawOrder && ci <= li) continue;
      reading.over++;
      if (!Number.isSafeInteger(frame.index) || frame.index < 0) {
        throw new PassThroughError(`frames[${position}] index ${frame.index}: expected a nonnegative safe integer`);
      }
      if (!Number.isFinite(frame.time)) throw new PassThroughError(`frame ${frame.index} time ${frame.time}: expected finite seconds`);
      const clothDrawing = drawingOf(frame, frame.pieces[ci], 'cloth', restOf, pages, plant.rowsInWorld);
      const legDrawing = drawingOf(frame, frame.pieces[li], 'leg', restOf, pages);
      const step = Math.max(clothDrawing.cell, legDrawing.cell);
      const runs = runsAt(clothDrawing, legDrawing, step, need, plant, frame.index);
      const depth: PassDepth = { index: frame.index, time: frame.time, cells: runs.cells, depth: runs.cells * step, cell: step, side: runs.side };
      if (reading.deepest === null || depth.cells > reading.deepest.cells) reading.deepest = depth;
      if (runs.cells >= need && runs.box !== null) reading.frames.push({ ...depth, attachment: clothDrawing.attachment, rows: runs.rows, box: runs.box });
    }
    return reading;
  });
}
