/**
 * The whole shot against the contact sheet beside it — the frames `check` has no
 * file for.
 *
 * ## Why a sheet is a frame set and not a picture of one
 *
 * A long shot does not commit 311 near-duplicate PNGs. It commits a couple of
 * stills and folds every sampled frame into one `contact.png`, and `check` used to
 * read the two stills, say `2 compared`, and mean it — an honest number with a hole
 * behind it: nothing whatever was measured about the other 309 frames, so a clean
 * table said nothing about the shot (issue #36). A sheet is the same thing a frame
 * is, at a smaller scale and with a frame number burned into the corner, and
 * reading it reads no reference skeleton.
 *
 * So the candidate is sampled at the set's own rate, rendered into the same world
 * box the set was framed in at the sheet's own scale, and each frame is compared
 * against its own tile. The prototype this replaces was written in-run by the
 * second rung-2 attempt, which found with it what the two-still table could not:
 * flat MAE 4.85–4.95 over all 1,244 frames of four shots, no spikes — evidence
 * that trajectories, ring rates and attachment swaps land where and when they
 * should.
 *
 * ## What it deliberately does not measure: the per-frame change
 *
 * The tiles are adjacent, so `FrameChange` looks reachable here, and it is not:
 * `CHANGE_EXCESS` is two dozen pixels at frame scale, and a quarter-scale tile has
 * a sixteenth of the pixels to move. The thresholds would have to be re-derived
 * against sheets before that column could mean anything, and a figure printed at
 * the wrong scale is worse than one not printed. MAE only, and the report says so.
 */
export interface SheetCheck {
  /** The sheet itself, so a worst-tile line is openable. */
  file: string;
  /** The grid, measured off the sheet — see `sheetGeometry`. */
  columns: number;
  tileWidth: number;
  tileHeight: number;
  /** Frame pixels per tile pixel: how much smaller a tile is than a frame. */
  tileScale: number;
  /** How many tiles the sheet holds, and how many the candidate could be compared on. */
  tiles: number;
  compared: number;
  /** Mean and worst over the tiles, in the same two denominators the frames use. */
  meanMae: number;
  meanMaeReference: number;
  worstMae: number;
  worstTile: number;
  /** The worst tiles by MAE, worst first — at most `WORST_FRAMES` of them. */
  worst: Array<{ index: number; mae: number }>;
}
