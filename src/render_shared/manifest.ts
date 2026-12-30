import type { RGBA } from '../../tools/plate.ts';
import type { EnvironmentStep } from '../environment.ts';

/** Opaque, and light: both of rung 3's parts are dark slate, so is every ground. */
export const BACKGROUND: RGBA = [232, 232, 232, 255];
/** Transparent canvas for `render --sheet`, leaving diagnostic `f####.png` and `contact.png` on `BACKGROUND`. */
export const TRANSPARENT_BACKGROUND: RGBA = [0, 0, 0, 0];

// ---------------------------------------------------------------------------
// the frame-set sidecar
// ---------------------------------------------------------------------------
//
// ⭐ A rendered frame set is a picture of a world box, and the box used to be
// nowhere. That cost two things. An author measuring a distance in pixels had no
// way to turn it into the units a rig is authored in except by finding something
// of a known size in the shot; and nothing could render a SECOND skeleton onto
// the same pixel grid, because the grid was a number that existed only inside one
// run of `render_reference.ts`. `frames.json` writes it down.

/** The sidecar's file name and format tag. */
export const FRAMES_SIDECAR = 'frames.json';
export const FRAMES_SPEC = 'rigc-frames/1';

/**
 * The contact sheet beside a frame set, and the one number its layout needs.
 *
 * ⭐ A sheet is **part of the frame set**, not an illustration of it: a long shot
 * commits a couple of stills and folds every sampled frame into one PNG, so for
 * such a set the sheet is the only picture of the 309 frames in between, and
 * `check` compares against its tiles (issue #36). That makes the layout a
 * contract between two programs — `bench/render_reference.ts` writes the grid and
 * `src/check.ts` reads it — so the column count lives here rather than in either.
 *
 * The tile SIZE is deliberately not here. It is a `--tile` choice per run, and a
 * reader can measure it exactly off the sheet's own dimensions given the frame
 * count and the column count (`check`'s `sheetGeometry` does), so recording it
 * would be a second definition of something already written down in pixels.
 */
export const SHEET_COLUMNS = 8;
/** The sheet's file name inside a frame directory. */
export const SHEET_FILE = 'contact.png';
/** One pixel of rule between tiles, and one around the outside. */
export const SHEET_GAP = 1;
/** Default long side of one contact-sheet tile, in pixels. */
export const SHEET_TILE = 128;
/** The rule between tiles, and the frame number drawn in each. */
export const SHEET_RULE: RGBA = [176, 176, 176, 255];
export const SHEET_LABEL: RGBA = [96, 96, 96, 255];

/** One rendered frame directory: which animation, at what rate, and what is on disk. */
export interface FrameSet {
  /** Directory name under the skeleton root — `heavy`, or `heavy@24fps`. */
  dir: string;
  /** The animation these frames show, or `null` for a skeleton with none. */
  animation: string | null;
  fps: number;
  /** How many frames the animation sampled to at this rate. */
  sampled: number;
  /** How many were actually written (a stride writes fewer). */
  written: number;
  stride: number;
  /**
   * The last sampled frame's time, in seconds — the full take's end time, even
   * when `render --frames-at` writes only a selection of frames.
   *
   * ⚠️ On a full or strided render, which indices are on disk is NOT recorded
   * here (the directory is the only author of that fact, and `frames` is
   * omitted so every full render's `frames.json` stays byte-identical). Under
   * `render --frames-at`, `frames` below lists the selected frames under their
   * original indices and times.
   */
  duration: number;
  /**
   * The selected frames written under `render --frames-at` (issue #1831), in
   * ascending index order, each under its original `index` and `time` on the
   * `--fps` grid.
   *
   * ⭐ Absent on a full render, for `skin`'s reason in `FramesSidecar`: a full
   * render's `frames.json` stays byte-identical to what it was before this
   * field existed. Present whenever `--frames-at` was given — even when every
   * frame of a short take was named — while `sampled` and `duration` stay the
   * full take's values and `written` counts `frames.length`, so a reader of the
   * sidecar can always tell a selection from an unselected short take.
   */
  frames?: Array<{ index: number; time: number }>;
  /** Whole warm-up loops selected for this set by the loop-seam bar. */
  preroll?: number;
  /**
   * Whether the physics ran while these frames were posed (issue #1467): how
   * many physics constraints the poser stepped on at least one frame of this
   * set, and the rate it stepped them at — the set's own `fps`, one skeleton
   * update a frame. `render` prints the same two figures on its `physics:` line.
   *
   * ⭐ Absent on a rig that declares no physics constraint, for `skin`'s
   * reason in `FramesSidecar`: there is nothing for the field to count, and
   * every frame set written before it existed says the same. Present, a 0 is a
   * claim — the rig declares physics and no constraint took a step on any
   * frame — and that is what tells a reading taken with physics from one
   * taken without.
   */
  physics?: { stepped: number; fps: number };
  /**
   * The overlap reading, when `render --overlaps` asked for it (issue #1480):
   * the file it wrote, how many slot pairs cover anything on any frame, how
   * many of those are static layering (the same pixels on every frame), how
   * many outline plates were drawn, and every pair that moves — under, over,
   * the frames it covers on and the frame it covers the most pixels on.
   *
   * ⭐ Absent unless asked for, for `skin`'s reason in `FramesSidecar`: a render
   * without the flag stays the bytes it always was.
   */
  overlaps?: {
    file: string;
    pairs: number;
    static: number;
    plates: number;
    moving: Array<{ under: string; over: string; frames: number; most: { index: number; px: number } }>;
  };
  /**
   * The spritesheet export, when `render --sheet` asked for it (issue #1560):
   * the set's manifest file, the table format, the page-edge policy, how many
   * pages were written, how many frames were packed, and how many of them were
   * empty (`1x1` transparent sentinel).
   *
   * ⭐ Absent unless asked for, for `skin`'s reason in `FramesSidecar`: a render
   * without the flag stays the bytes it always was.
   */
  sheet?: {
    manifest: string;
    format: 'json-hash';
    pageEdges: 'pot' | 'free';
    pages: number;
    frames: number;
    emptyFrames: number;
  };
}

export interface FramesSidecar {
  /** Absent means on, including frame sets written before this field existed. */
  physicsMode?: 'off';
  spec: string;
  example?: string;
  rung?: string;
  skeleton?: string;
  /**
   * The skin these frames were posed under, when one was asked for (issue #571).
   *
   * ⭐ **Absent is not `"default"`.** A render with no skin sets none — every
   * slot resolves through `SkeletonData.defaultSkin` alone — and a frame set
   * written before this field existed says nothing either, so the two are the
   * same fact on disk and the field is omitted for both. That is what keeps
   * every frame set in this repository byte-identical across this change, and it
   * is why `check` can refuse a mismatch it can SEE (`skin` present and
   * different, or present where the run asked for none) and can only NOTE the
   * one it cannot (`skin` absent while the run asked for one).
   */
  skin?: string;
  /**
   * The slots these frames draw, when `render --slot` narrowed them to a subset
   * (issue #835) — in the skeleton's draw order, whatever order they were named in.
   *
   * ⭐ Absent on a render of every slot, for the reason `skin` is: that is what
   * every frame set written before this field existed says too, so the whole-rig
   * render stays byte-identical and the key's presence is the claim. A frame set
   * carrying this or `hidden` is a picture of PART of the rig, and `check` refuses
   * it as a reference by name rather than scoring a whole candidate against it.
   */
  slots?: string[];
  /** The slots these frames leave out, when `render --hide` named them — see `slots`. */
  hidden?: string[];
  /**
   * The schedule the physics answered, when `render --environment` gave one
   * (issue #1416) — its steps as read, each `{ t, wind?, gravity? }`.
   *
   * ⭐ Absent on a render without it, for `skin`'s reason: every frame set
   * written before the field existed says the same. A frame set carrying it is
   * a picture of the rig in a world `check` does not pose, so `check` refuses
   * it as a reference by name.
   */
  environment?: EnvironmentStep[];
  /**
   * The whole loops each set walked on a looping track before the loop its
   * frames record, when `render --preroll` gave them (issue #1684).
   *
   * ⭐ Absent on a render without it, for `skin`'s reason: every frame set
   * written before the field existed is a render from rest, and says the same.
   * A frame set carrying it shows the physics warm, which `check` does not
   * pose, so `check` refuses it as a reference by name.
   */
  preroll?: number;
  /**
   * The box was given rather than fitted, when `render --viewport` or
   * `render --viewport-from` gave it (issue #1414): which flag, and every slot
   * that reaches past the box, by set and frame — what lies past it is not in
   * the frames, since each frame is the box.
   *
   * ⭐ Absent on a fitted render, for `skin`'s reason: every frame set written
   * before the field existed says the same, and a fitted box is measured over
   * the rig's own poses (every animation at `FRAMING_FPS`), padded, rather than
   * stated by anyone.
   */
  pinned?: PinnedViewport;
  /** The colour the frames were cleared to, straight RGBA 0..255. */
  background: RGBA;
  viewport: {
    /** World box, y up, matching Spine's own coordinates. */
    x: number;
    y: number;
    width: number;
    height: number;
    /** Frame pixels per world unit. */
    scale: number;
    pixelWidth: number;
    pixelHeight: number;
  };
  sets: FrameSet[];
}

/** How a given box was given, and what it leaves out — `FramesSidecar.pinned`. */
export interface PinnedViewport {
  by: '--viewport' | '--viewport-from';
  /** Every slot whose drawn geometry reaches past the box, per set, in the order the sets were drawn and the slots first reached past it. */
  outside: Array<{ set: string; slot: string; frames: number[] }>;
}
