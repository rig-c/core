import type { RGBA } from '../../tools/plate.ts';
import { SHEET_LABEL, SHEET_RULE } from '../render_shared/manifest.ts';

/** The grid's step is the smallest 1, 2 or 5 × 10ⁿ world units at least this many pixels apart. */
export const GRID_MIN_PIXELS = 32;

/** An axis is drawn this many pixels long for a bone whose world scale on it is 1 — longer or shorter as it scales. */
export const AXIS_PIXELS = 24;

/** `--dim`: every art pixel is moved toward white, keeping this share of its distance from white. */
export const DIM_KEEP = 0.4;

/**
 * The weight heat's colour ramp: piecewise linear between these stops, each
 * channel rounded to the nearest whole value. A pixel whose weight is below
 * `WEIGHT_FLOOR` is not painted, so the art shows where the bone does not reach.
 */
export const WEIGHT_RAMP: ReadonlyArray<{ weight: number; rgba: readonly [number, number, number, number] }> = [
  { weight: 0, rgba: [40, 80, 230, 255] },
  { weight: 0.5, rgba: [250, 205, 0, 255] },
  { weight: 1, rgba: [215, 20, 20, 255] },
];

/**
 * The density ramp (issue #1371): a part's ratio — its triangles per world
 * unit² over the figure's — painted at its colour here, interpolated **in log₂
 * of the ratio** between the two stops either side, each channel rounded, and
 * clamped to the end stops outside 1/16..16. Log because the ratio is a
 * quotient: 4× and 1/4× are the same distance from the figure, and a linear
 * ramp would spend half its colours between 8× and 16×.
 *
 * ⭐ **1× is a mid grey, neither hue, and not the background.** A part as dense
 * as the figure reads as neutral, and is still visibly a part (the background is
 * `[232, 232, 232]`, `--dim`'s art is paler still).
 *
 * ⭐ **Green to magenta, never blue to red** — ColorBrewer's PiYG ends with
 * the light stops between them. The weights ramp says blue is 0 and red is 1,
 * and an agent may read the two pictures side by side; a density ramp that ran
 * blue to red would put "sparse" and "weight 0" in one colour. Neither end is a
 * mark colour either: the mesh edge and hull drawn over a fill stay readable.
 */
export const DENSITY_RAMP: ReadonlyArray<{ ratio: number; rgba: readonly [number, number, number, number] }> = [
  { ratio: 1 / 16, rgba: [39, 100, 25, 255] },
  { ratio: 1 / 4, rgba: [161, 215, 106, 255] },
  { ratio: 1, rgba: [185, 185, 185, 255] },
  { ratio: 4, rgba: [233, 163, 201, 255] },
  { ratio: 16, rgba: [142, 1, 82, 255] },
];

/** Below this weight a heat pixel is not painted. Not a rounding of any weight: it only keeps a weight of 0 that a barycentric sum spelled as 1e-17 off the picture. */
export const WEIGHT_FLOOR = 1e-6;

/**
 * How many lines down a label is moved, one text line at a time, looking for a
 * place no earlier label holds. Past this it stays where it began and the
 * legend says it overlaps.
 */
export const LABEL_TRIES = 16;

/** What each colour the picture draws means — the legend repeats this table. */
export const INSPECT_COLOURS = {
  bone: { rgba: [0, 110, 255, 255], meaning: "a bone's line, from its origin to its tip (origin + length along its world x axis)" },
  origin: { rgba: [235, 0, 190, 255], meaning: "a bone's origin: a filled 3x3 square centred on the origin's pixel" },
  tip: { rgba: [255, 140, 0, 255], meaning: "a bone's tip: a hollow 3x3 square centred on the tip's pixel" },
  zero: { rgba: [255, 210, 0, 255], meaning: 'a bone of length 0: a hollow 5x5 square around its origin, which is also its tip' },
  name: {
    rgba: [25, 25, 25, 255],
    meaning:
      "a name label, starting 4 px right of and 3 px below its origin's pixel: one per pixel, so bones whose origins share a pixel " +
      'are one label, the first by declaration order and "+N" for the rest (the legend\'s labels list every bone in it); a label ' +
      'that would overprint an earlier one is moved down a line at a time, with a leader back to its origin',
  },
  leader: { rgba: [120, 120, 120, 255], meaning: "a label's leader, from its anchor pixel to the label — drawn where the label was moved to clear an earlier one" },
  axisX: { rgba: [215, 30, 30, 255], meaning: `a bone's world x axis from its origin, ${AXIS_PIXELS} px long at a world scale of 1` },
  axisY: { rgba: [20, 160, 40, 255], meaning: `a bone's world y axis from its origin, ${AXIS_PIXELS} px long at a world scale of 1` },
  grid: { rgba: [150, 150, 150, 255], meaning: 'a grid line at a whole multiple of the step, in world units, with its value at the edge' },
  gridZero: { rgba: [70, 70, 70, 255], meaning: 'the grid line at world x = 0 or y = 0' },
  declared: { rgba: [0, 190, 190, 255], meaning: 'an invariants.axes line, through its two bones\' origins, across the whole tile' },
  held: { rgba: [0, 95, 95, 255], meaning: 'the line of a bone an invariants.axes entry holds to its line, in place of the bone colour' },
  mesh: { rgba: [90, 30, 160, 255], meaning: "a mesh's triangle edge between two posed vertices — meshes only; a region is not drawn" },
  hull: { rgba: [0, 150, 90, 255], meaning: "a mesh's hull, vertex 0 to 1 to … to hull−1 and back, drawn over its triangle edges — meshes only" },
  slot: { rgba: [150, 0, 120, 255], meaning: "a slot's place in the posed draw order (0 is drawn first), from the centre of its attachment's box, on a white box" },
  slotBack: { rgba: [255, 255, 255, 255], meaning: 'the box under a slot number' },
  label: { rgba: [...SHEET_LABEL], meaning: "a tile's build and poser (with --compare), time and frame (on a sheet), at its bottom-left corner" },
  rule: { rgba: [...SHEET_RULE], meaning: 'the gap between two tiles' },
} as const satisfies Record<string, { rgba: readonly number[]; meaning: string }>;

/**
 * The `folds` view's colour (issue #1383). Kept out of `INSPECT_COLOURS`, which
 * every legend lists whole: a colour added there would move the bytes of every
 * legend written without `folds`. It is stated in the legend's `folds` block
 * instead, only when the view is drawn — as the weights and density ramps are.
 * Pure red at full alpha: neither ramp reaches it (the weights ramp's red end is
 * `[215, 20, 20]`), and the mesh edges drawn over a fill stay readable.
 */
export const FOLD_COLOUR = {
  rgba: [255, 0, 0, 255],
  meaning: 'a mesh triangle folded over at this pose — its world orientation the opposite of the setup pose\'s: every pixel whose centre it holds',
} as const;

export type ColourName = keyof typeof INSPECT_COLOURS;

export const colour = (name: ColourName): RGBA => [...INSPECT_COLOURS[name].rgba] as RGBA;
