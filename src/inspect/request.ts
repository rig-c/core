import type { Candidate } from '../render_shared.ts';
import type { FoldPlant } from '../folds.ts';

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
