import type { Plate } from '../../tools/plate.ts';
import type { FoldBox } from '../folds.ts';
import type { ColourName } from './paint.ts';

/** The legend's format tag. */
export const INSPECT_SPEC = 'rigc-inspect/1';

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
