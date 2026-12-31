/**
 * Framing — putting the candidate's pixels onto the reference's pixels.
 *
 * ## Why this is its own module
 *
 * Everything `check` reports sits downstream of one decision: which world box the
 * candidate is rendered into. Get it wrong and every pixel below it is shifted or
 * rescaled, and the error arrives disguised as MAE — as motion, which is the one
 * thing `check` exists to measure. Two independent honest authoring runs measured
 * exactly that (issue #34): rung 4's `wave-by-hand` read 49.45 framed and 22.96
 * with the box pinned, on identical keys, and rung 5's first correct build read
 * 39.00 instead of 4.35 because its content box came out 0.93 % narrow.
 *
 * ## The rule: both sides are measured the same way, on pixels
 *
 * The old procedure framed the candidate by the union of its **posed quad
 * corners**. A region attachment's quad extends past its own artwork wherever the
 * art is transparent, so a corner can sit where no pixel is — and since the
 * mapping used `minX`, `maxY` and the long side only, one such corner in one frame
 * of one animation set the scale for the whole comparison.
 *
 * So the box is taken from **drawn pixels** instead, on both sides, with the same
 * predicate: a pixel is content when it differs from the frames' background by
 * more than `BACKGROUND_TOLERANCE` on any channel. The candidate's box is the
 * union over the frames it will be compared on, the reference's is the union over
 * the frames on disk, and a similarity transform (uniform scale + translation)
 * carries one onto the other.
 *
 * ⭐ The property that buys: **when the candidate is right, the framing is exact.**
 * A faithful candidate renders to the same pixels as the reference, so its content
 * box IS the reference's content box, the fit is the identity, and every
 * measurement error in this file cancels. What is left is a procedure whose noise
 * shrinks as the candidate improves, which is the only shape of noise an authoring
 * loop can work against.
 *
 * ## And one pass after that, on the MAE itself
 *
 * The extent fit has a floor it cannot see past, because the best fit of two
 * extents is not the best alignment of two pictures. On a hard shot that floor is
 * a **constant** pixel worth a tenth of the headline figure (issue #146), which a
 * loop reads as motion. So a fitted box gets one final pass — `OffsetScan` — that
 * searches whole-pixel translations in a ±`REFINE_RADIUS` window for the lowest
 * *reference-denominator MAE* and moves the box when the gain clears
 * `REFINE_MIN_GAIN`. It optimises the reported figure directly rather than a proxy
 * for it, which is what separates it from the extent refinement measured and
 * rejected in `frameByDeclaredBox`: that one walked off the answer because the
 * answer was not what it was minimising.
 */
export {
  BACKGROUND_TOLERANCE, backgroundDistance, isContent, EDGE_FRACTION, CONTENT_QUANTILE, ContrastHistogram,
} from './framing/contrast.ts';
export {
  type ContentBox, boxWidth, boxHeight, unionBoxes, type ScanWindow, contentBoxOfPlate,
} from './framing/content.ts';
export { frameContentBox } from './framing/frame.ts';
export {
  type BoxPair, type FramingFit, fitFraming, SETTLED_PIXELS, fitIsSettled, fitDistance, fitSeparation, CYCLE_PIXELS,
} from './framing/fit.ts';
export {
  REFINE_RADIUS, REFINE_MIN_GAIN, REFINE_MIN_GAIN_MAE, type OffsetGain, OffsetScan, offsetIsWorthApplying,
} from './framing/offset.ts';
export { shiftViewport, applyFit } from './framing/viewport.ts';
