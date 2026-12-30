import { type Candidate, SHEET_LABEL, SHEET_RULE } from '../render_shared.ts';
import { Plate, type RGBA } from '../../tools/plate.ts';
import type { FoldBox, FoldPlant } from '../folds.ts';

/** The legend's format tag. */
export const INSPECT_SPEC = 'rigc-inspect/1';

/** Every word `--show` takes, in the order the picture draws them (bottom first). `weights` is spelled `weights:<bone>`. */
export const SHOW_WORDS = ['art', 'grid', 'density', 'weights', 'folds', 'mesh', 'hull', 'declared', 'bones', 'axes', 'slots', 'names'] as const;

export type ShowWord = (typeof SHOW_WORDS)[number];

/** The words as a refusal lists them — `weights` with the bone it needs. */
export const SHOW_SPELLINGS: readonly string[] = SHOW_WORDS.map((w) => (w === 'weights' ? 'weights:<bone>' : w));

/** What `--show` draws when it is not given. */
export const DEFAULT_SHOW: readonly ShowWord[] = ['art', 'bones'];

/** The frame rate a time is read on when `--fps` is not given — `render`'s own default, so the two grids are one. */
export const INSPECT_DEFAULT_FPS = 12;

/**
 * How far from a whole frame `t·fps` may be and still name that frame, in
 * frames. Not a tolerance on the pose: it absorbs the binary spelling of a
 * decimal time (`0.1 · 12` is `1.2000000000000002`), and the frame posed is the
 * whole one, filed under `index / fps` in the legend.
 */
export const ON_GRID_FRAMES = 1e-6;

/** A zoom with no pad stated is padded by this share of the zoomed box's longer side, on every side. */
export const DEFAULT_ZOOM_PAD_SHARE = 0.25;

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

type ColourName = keyof typeof INSPECT_COLOURS;

export const colour = (name: ColourName): RGBA => [...INSPECT_COLOURS[name].rgba] as RGBA;

/** A refusal of the invocation: a name the build does not have, a time off the grid, a box that cannot be drawn. Exit 2, nothing written. */
export class InspectError extends Error {}

/** What to frame a picture to. */
export type InspectFrame =
  | { kind: 'shot' }
  | { kind: 'zoom'; target: string; pad: number | null }
  | { kind: 'viewport'; x: number; y: number; width: number; height: number };

/** `--bone` / `--hide-bone`: which bones the bone views draw, by glob. */
export interface BoneFilter {
  /** Draw only the bones some pattern matches; absent draws every bone. */
  include?: readonly string[];
  /** Draw none of the bones a pattern matches — applied after `include`. */
  exclude?: readonly string[];
}

/**
 * `--overlay-slot` / `--hide-overlay-slot`: which slots the per-slot views
 * (`mesh`, `hull`, `weights:<bone>`, `density`, `slots`) draw, by glob. The art
 * is not filtered — it is what the geometry is read against — and neither is the
 * figure a density is measured against.
 */
export interface SlotFilter {
  /** Draw only the slots some pattern matches; absent draws every slot. */
  include?: readonly string[];
  /** Draw none of the slots a pattern matches — applied after `include`. */
  exclude?: readonly string[];
}

/** One `rigc inspect` invocation, its flags read but not yet checked against the build. */
export interface InspectRequest {
  show: readonly ShowWord[];
  /** The bone `weights:<bone>` names — present exactly when `show` holds `weights`. */
  weightsBone?: string;
  /** Which bones `bones`, `axes` and `names` draw; absent is every one. */
  boneFilter?: BoneFilter;
  /** Which slots `mesh`, `hull`, `weights`, `density` and `slots` draw; absent is every one. */
  slotFilter?: SlotFilter;
  dim: boolean;
  /** `null` is the setup pose. */
  animation: string | null;
  /** Seconds, in the order given; empty with no animation. */
  times: readonly number[];
  fps: number;
  skin: string | undefined;
  frame: InspectFrame;
  maxSide: number;
}

/** What the picture is made from besides the poser: the build's own texts. */
export interface InspectTexts {
  /** `skeleton.json` — read for each bone's `length`, which no pose carries, and for each attachment's weights. */
  skeletonText: string;
  /** The `skeleton.model.json` that is this skeleton's, or `undefined` — what `declared` reads `rig.axes` from. */
  modelText: string | undefined;
}

/** The second build `--compare` draws beside the first. */
export interface InspectCompare {
  candidate: Candidate;
  texts: InspectTexts;
}

/**
 * A planted defect, for the suite's mutants only (`IN` controls in
 * `selftest.ts`). Each one is a way the picture or the legend can be wrong that
 * a control has to catch by name; production passes none.
 */
export interface InspectPlant {
  /** Draw every bone mark this many pixels off where the legend says it is. */
  overlayShift?: [number, number];
  /** State every bone mark this many pixels off where the picture draws it. */
  legendShift?: [number, number];
  /** Read the grid step as pixels rather than world units. */
  gridInPixels?: boolean;
  /** Map world y to image y without turning it over. */
  unflipped?: boolean;
  /** Zoom to this bone, whatever the request named. */
  zoomBone?: string;
  /** Draw every mesh edge this many pixels off the vertices the legend states. */
  meshShift?: [number, number];
  /** Paint (and state) this bone's weights, whatever `weights:<bone>` named. */
  weightsOf?: string;
  /** Number the slots in the reverse of the posed draw order. */
  slotsReversed?: boolean;
  /** Draw every triangle edge in the hull's colour. */
  hullAllEdges?: boolean;
  /** One label per bone, stacked under a shared pixel as cut 1 printed them. */
  noFold?: boolean;
  /** Place every label where it begins, over whatever is there. */
  noAvoid?: boolean;
  /** Draw every bone whatever `--bone`/`--hide-bone` say. */
  ignoreFilter?: boolean;
  /** Draw every slot's geometry whatever `--overlay-slot`/`--hide-overlay-slot` say. */
  ignoreSlotFilter?: boolean;
  /** Draw the first build in both halves of a `--compare`. */
  compareFirstTwice?: boolean;
  /** Density: take a part's area as its posed vertices' bounding box — the image's box, for an unrotated region — rather than its triangles'. */
  densityAreaOfBox?: boolean;
  /** Density: state and paint the figure's density over the part's, upside down. */
  densityRatioInverted?: boolean;
  /** Density: interpolate the ramp linearly in the ratio, not in its log. */
  densityLinearRamp?: boolean;
  /** Density: take the figure's totals over the slots the filter keeps, not over every slot. */
  densityTotalsFiltered?: boolean;
  /** Folds: fill every triangle of every kept mesh, folded or not. */
  foldsFillAll?: boolean;
  /** Folds: a planted fold reading (`../folds.ts`) for the box and area the legend states and `--zoom folds` frames to. */
  foldPlant?: FoldPlant;
}

/** A point in both spaces. */
export interface LegendPoint {
  /** Spine world, y up, world units. */
  world: [number, number];
  /** The picture's pixels, y down, from its top-left corner; pixel (i, j) covers [i, i+1) x [j, j+1). */
  pixel: [number, number];
}

/** One bone in one tile. */
export interface LegendBone {
  name: string;
  parent: string | null;
  /** The skeleton's `length` for it, world units (0 where the file states none). */
  length: number;
  /** `length` is 0: origin and tip are one point, marked by the `zero` square. */
  zeroLength: boolean;
  /** `null` when the bone is drawn; otherwise why it is not (its world matrix is 0, or a bone filter left it out). */
  undrawn: string | null;
  origin: LegendPoint;
  tip: LegendPoint;
  /** The ends of its drawn world x and y axes — present when `axes` is shown and the bone is drawn. */
  axes?: { x: LegendPoint; y: LegendPoint };
}

/** A box of picture pixels: columns `x .. x+width-1`, rows `y .. y+height-1`. */
export interface PixelBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One name label in one tile. */
export interface LegendLabel {
  text: string;
  /** Every bone the label stands for, in declaration order — the first is the one named, the rest are the "+N". */
  bones: string[];
  /** The origin pixel the bones share. */
  anchor: [number, number];
  /** Where the text is drawn. */
  box: PixelBox;
  /** It was moved down to clear an earlier label, and a leader joins it to `anchor`. */
  moved: boolean;
  /** No place within `LABEL_TRIES` lines was clear, so it stays where it began, over an earlier label. */
  overlaps: boolean;
}

/** One region or mesh the frame shows, when `mesh`, `hull`, `weights` or `density` is drawn — and, with a slot filter, that it keeps. */
export interface LegendMesh {
  slot: string;
  attachment: string;
  kind: 'region' | 'mesh';
  vertexCount: number;
  triangleCount: number;
  /** A mesh's hull vertex count (vertices 0..hull−1); `null` for a region. */
  hull: number | null;
  /** Its unique triangle edges, each `[i, j]` with `i < j`, in the order the triangles first name them. */
  edges: Array<[number, number]>;
  /** Posed vertices, `x, y` per vertex: world units, and the picture's pixels. */
  world: number[];
  pixel: number[];
  /** With `weights:<bone>`: that bone's weight at each vertex. */
  weights?: number[];
}

/** One slot that shows a region or mesh at this tile's pose. */
export interface LegendSlot {
  /** Its place in the posed draw order among the slots that show a region or mesh — 0 is drawn first. */
  order: number;
  slot: string;
  attachment: string;
  bone: string;
  /** The centre of its posed vertices' box, where its number is drawn from. */
  anchor: LegendPoint;
  /** Where the number is drawn: the white box under it, text 1 px inside. */
  box: PixelBox;
  moved: boolean;
  overlaps: boolean;
}

/** One `invariants.axes` entry in one tile. */
export interface LegendDeclared {
  name: string;
  through: [string, string];
  tolerance: number;
  /** The line's direction in world degrees (CCW from +x), or `null` when the two origins coincide (`why`). */
  degrees: number | null;
  why: string | null;
  from: LegendPoint | null;
  to: LegendPoint | null;
  /** Each held bone's world x axis, and how far off the line it lies, as A51 measures it, at this tile's pose. */
  bones: Array<{ name: string; degrees: number | null; off: number | null }>;
}

/** One slot's row of the density table: one region or mesh the pose shows. */
export interface LegendDensitySlot {
  /** Its place in the posed draw order (0 is drawn first) — the number `slots` draws, filtered or not. */
  order: number;
  slot: string;
  attachment: string;
  kind: 'region' | 'mesh';
  /** The slot colour × attachment colour alpha at this pose: a part at 0 is in the totals and draws nothing. */
  alpha: number;
  vertices: number;
  triangles: number;
  /** A mesh's hull vertex count; `null` for a region. */
  hull: number | null;
  /** The posed area: the sum of its triangles' absolute areas, world units². */
  area: number;
  /** `triangles / area`, per world unit²; `null` with `why` when the area is 0. */
  trianglesPerArea: number | null;
  /** `trianglesPerArea` over the figure's: the number to read. `null` with `why`. */
  ratio: number | null;
  /** The colour the part is painted, or `null` when it is not (no ratio, or a slot filter left it out of the picture — then it is not listed). */
  rgba: number[] | null;
  /** How many bones its vertices are weighted to (weight above 0) — a region's or an unweighted mesh's is its slot's one bone. */
  bones: number;
  /** Those bones, in the order the skeleton declares them. */
  boneNames: string[];
  /** `null`, or why `trianglesPerArea` or `ratio` has no value. */
  why: string | null;
}

/** The figure's density at one tile's pose, and each kept slot's row. */
export interface LegendDensity {
  /** Over EVERY slot whose attachment at this pose is a region or mesh, whatever a slot filter keeps. */
  figure: { slots: number; triangles: number; area: number; trianglesPerArea: number | null; why: string | null };
  /** The slots the filter keeps, in the posed draw order. */
  slots: LegendDensitySlot[];
}

/** One kept mesh with a folded triangle, or a setup fault, at one tile's pose (issue #1383). */
export interface LegendFold {
  slot: string;
  attachment: string;
  /** How many triangles the mesh has. */
  triangleCount: number;
  /** The triangles folded at this pose, by index (`triangles[3i..3i+2]` of the rest table), ascending — the ones filled. */
  folded: number[];
  /** Thinner than the posed numbers resolve at the setup pose, never counted — by index. */
  degenerate: number[];
  /** Drawn mirrored against the rest of the mesh at the setup pose, never counted — by index. */
  inverted: number[];
  /** The world box of the folded triangles' vertices at this pose, `[minX, minY, maxX, maxY]`; `null` when none is folded (issue #1386). */
  box: FoldBox | null;
  /** The folded triangles' summed setup-pose area, world units² — 0 when none is folded. */
  area: number;
  /** `area` over the mesh's setup-pose area. */
  share: number;
}

export interface LegendTile {
  /** With `--compare`: which build this tile is — `A` is `--candidate`, `B` is `--compare`. */
  build?: 'A' | 'B';
  /** `null` for the setup pose. */
  animation: string | null;
  /** The frame of `render --fps <fps>` this pose is, and its time `frame / fps`. */
  frame: number;
  time: number;
  /** Where the tile sits in the picture: its top-left pixel and its size. */
  box: { x: number; y: number; width: number; height: number };
  /** The tile's transform. `px = x0 + (x - minX)·scale`, `py = y0 + (maxY - y)·scale`; back: `x = minX + (px - x0)/scale`, `y = maxY - (py - y0)/scale`. */
  transform: { minX: number; maxY: number; scale: number; x0: number; y0: number };
  /** On a sheet or a compare: the tile's label and the box it is drawn on. */
  label?: { text: string; box: PixelBox };
  bones: LegendBone[];
  labels?: LegendLabel[];
  meshes?: LegendMesh[];
  slots?: LegendSlot[];
  /** With `density`: the figure's totals and every kept slot's row. */
  density?: LegendDensity;
  /** With `folds`: every kept mesh with a triangle folded at this pose or a setup fault, in draw order; empty when none. */
  folds?: LegendFold[];
  declared?: LegendDeclared[];
  grid?: { step: number; x: number[]; y: number[] };
}

export interface InspectLegend {
  spec: typeof INSPECT_SPEC;
  /** The poser that posed `--candidate`; with `--compare`, `builds` names both. */
  poser: 'core' | 'spine';
  show: string[];
  dim: boolean;
  skin?: string;
  animation: string | null;
  fps: number;
  framing:
    | { kind: 'shot'; note: string }
    | { kind: 'zoom'; bone?: string; slot?: string; folds?: string; pad: number; padFrom: 'stated' | 'default' }
    | { kind: 'viewport' };
  /** `--bone` / `--hide-bone` as given — each bone they leave out says so in its `undrawn`. */
  boneFilter?: { include: string[] | null; exclude: string[] | null };
  /** `--overlay-slot` / `--hide-overlay-slot` as given — `meshes[]` and `slots[]` then list only the slots they keep. */
  slotFilter?: { include: string[] | null; exclude: string[] | null };
  /** With `weights:<bone>`: the bone, the ramp a weight is painted with, and how a pixel's weight is read. */
  weights?: { bone: string; ramp: Array<{ weight: number; rgba: number[] }>; floor: number; reading: string };
  /** With `density`: the ramp, its scale, and how area, totals and ratio are read. */
  density?: { ramp: Array<{ ratio: number; rgba: number[] }>; scale: string; area: string; totals: string; ratio: string; reading: string };
  /** With `folds`: the colour a folded triangle is filled with, the degenerate share, and what folded, degenerate and inverted mean. */
  folds?: { rgba: number[]; meaning: string; degenerateShare: number; folded: string; degenerate: string; inverted: string; index: string; box: string; area: string };
  /** With `--compare`: each build, the poser that posed it and its `skeleton.json`'s sha256; a tile names its own in `build`. */
  builds?: Array<{ build: 'A' | 'B'; poser: 'core' | 'spine'; skeletonSha256: string }>;
  coordinates: { world: string; image: string; toPixel: string; toWorld: string };
  /** The world box every tile is a picture of, and its pixels — one for the whole picture, both builds of a compare included. */
  viewport: { minX: number; minY: number; maxX: number; maxY: number; scale: number; width: number; height: number };
  size: { width: number; height: number };
  colours: Record<ColourName, { rgba: number[]; meaning: string }>;
  tiles: LegendTile[];
}

/** The picture and its legend, and which poser posed it and why. */
export interface InspectResult {
  plate: Plate;
  legend: InspectLegend;
  poserNote: string;
  /** With `--compare`: the second build's poser line. */
  comparePoserNote?: string;
  /** Lines worth printing beside the picture: what a view drew nothing for, and why. */
  notes: string[];
}
