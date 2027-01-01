/**
 * Which slot a frame drew over which — the reading behind `rigc render --overlaps`
 * (issue #1480).
 *
 * ⭐ **A reading, not a gate**, as `--folds` and `--pass-through` are. An agent
 * authoring a motion cannot see its frames: an arm the draw order puts behind
 * the torso simply vanishes from them, on a build that passes everything, and
 * nothing names it. This names it — **who covers whom, on which frames, by how
 * many pixels** — and decides nothing. Who *should* be in front is the author's,
 * stated in the motion's draw-order keys; the render says what was drawn.
 *
 * ## What "covers" means here
 *
 * Per frame, every piece is rasterised **in the frame's own draw order** (the
 * order `Frame.pieces` lists them in, which both posers return in applied draw
 * order, so a draw-order key is honoured) on the render's own viewport, so a
 * pixel here is a pixel of `f<NNNN>.png`. A pixel is **drawn** by a piece when
 * the renderer's own traversal (`rasterisePiece`) paints it at `DRAWN_ALPHA` of
 * 255 or more — the half-opacity line every other reading draws outlines at; no
 * other threshold enters.
 *
 * Each pixel keeps the slots that have drawn it so far, in draw order. When a
 * slot draws a pixel that earlier slots already drew, it **covers** each of them
 * there: pair (earlier, later) gains one pixel, and its box grows to hold it.
 * `under` is the earlier-drawn slot, `over` the later-drawn one — the slot drawn
 * later covers the earlier one, whatever either looks like. Pairs are keyed by
 * slot name, so `a` under `b` and `b` under `a` — one draw-order key apart —
 * are two pairs, never one.
 *
 * ## Layering the motion does not move
 *
 * A pair that covers on **every** frame of the set, and on each either by the
 * **same** pixel count or with the slot in front drawn **wholly on** the one
 * behind (every pixel `over` draws is one `under` drew first — `inside`), is
 * **static layering** (`varies: false`): a backdrop under a part that never
 * leaves it, a face drawn over the head that carries it. It is counted, listed
 * in the file and not printed pair by pair. Every other pair that covers
 * anything is printed (`varies: true`).
 *
 * ⚠️ The pixel count alone was the first rule, and it was measured not to hold
 * its own examples (issue #1480): on `gallery/walk`, a part turning over the
 * backdrop changes its pixel count from frame to frame by rasterisation alone,
 * so no pair of its 35 read as static, and 14 backdrop lines
 * buried the one that mattered. Containment is what "layering" means there.
 *
 * Known blind spots, stated rather than discovered: a pixel is drawn or not at
 * the half-opacity line, so a fringe painted fainter than that covers nothing
 * here although it tints the frame; a slot that draws more than one piece on a
 * frame is one slot, entered at a pixel by the first of its pieces to draw there;
 * and the count is of pixels at the
 * render's `--max`, so the same motion at another size reads other numbers —
 * quote the size beside a figure. A slot in front that lies wholly on the one
 * behind on every frame is layering, however it moves across it — an arm swung
 * over the torso without ever leaving it reads as static.
 *
 * Pure: no clock, no randomness, no runtime. The pieces and pages are handed in
 * by whichever poser drew the frames.
 */

export { OverlapError } from './overlaps/frame.ts';
export { dashOn, overlapPlate, overlapPlateLabelled, PLATE_BACKGROUND, PLATE_COLOURS } from './overlaps/plate.ts';
export { overlapsOf, plateParticipants } from './overlaps/reading.ts';
export { groupedPx, overlapLine, OVERLAPS_FILE, OVERLAPS_RULE, overlapsFileOf, overlapsPlateFile, overlapsText, staticLine } from './overlaps/report.ts';
export { OVERLAPS_SPEC, type FrameDraw, type FramePair, type LabelledPlate, type OverlapBox, type OverlapFrame, type OverlapPlant, type OverlapPlatePlant, type OverlapReading, type OverlapsFile, type PairTotal, type PlateLabel } from './overlaps/types.ts';
