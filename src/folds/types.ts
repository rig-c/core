import type { FOLDS_SPEC } from './constants.ts';

/** The rest geometry the reading needs: the triangles, the UVs and the setup pose's vertices. */
export interface FoldRest {
  slot: string;
  attachment: string;
  kind: 'region' | 'mesh';
  vertices: readonly number[];
  triangles: readonly number[];
  uvs?: readonly number[];
}

/** One posed attachment: its slot, its name, its world vertices `x, y` per vertex. */
export interface FoldPose {
  slot: string;
  attachment: string;
  vertices: readonly number[];
}

/** One sampled frame: its index on the grid, its time and every attachment it shows. */
export interface FoldFrame {
  index: number;
  time: number;
  attachments: readonly FoldPose[];
}

/** A mesh's triangles that are wrong at the setup pose — reported once, never counted. */
export interface SetupFaults {
  /** Thinner than the posed numbers resolve, in world space or in the UVs — by triangle index. */
  degenerate: number[];
  /** Drawn mirrored against the rest of its mesh at the setup pose — by triangle index. */
  inverted: number[];
}

/** A world box `[minX, minY, maxX, maxY]`, world units, y up. */
export type FoldBox = [number, number, number, number];

/** Where a set of folded triangles is at one pose, and how big they are (issue #1386). */
export interface FoldExtent {
  /** The world box of the folded triangles' vertices as posed at this frame — every vertex of each, nothing else. */
  box: FoldBox;
  /** Their summed area at the setup pose, world units² — each triangle's unsigned area in the rest table. */
  area: number;
  /** `area` over the mesh's own setup-pose area (every triangle's, unsigned): the share of the mesh's art that is turned over. */
  share: number;
}

/** One frame on which a mesh has a folded triangle. */
export interface FoldedFrame extends FoldExtent {
  index: number;
  time: number;
  /** The folded triangles, by index (`triangles[3i..3i+2]` of the rest table), ascending. */
  triangles: number[];
}

/** One mesh's reading over one frame set. */
export interface MeshFolds {
  slot: string;
  attachment: string;
  /** How many triangles the mesh has. */
  triangleCount: number;
  /** The mesh's area at the setup pose, world units²: every triangle's unsigned area in the rest table, summed — what `share` is over. */
  area: number;
  setup: SetupFaults;
  /** Every frame with a folded triangle, in frame order; empty when the mesh never folds. */
  frames: FoldedFrame[];
  /** The frame with the most folded triangles — the earliest, on a tie — or `null` when it never folds. */
  worst: FoldedFrame | null;
  /** Every triangle folded on some frame, ascending. */
  folded: number[];
}

/** `folds.json`: one frame set's reading, every mesh any frame shows. */
export interface FoldsFile {
  spec: typeof FOLDS_SPEC;
  /** The animation, or `null` for a skeleton with none (its one frame is the setup pose). */
  animation: string | null;
  skin?: string;
  fps: number;
  /** What the numbers mean, stated in the file so a reader does not need this module. */
  reading: { folded: string; degenerate: string; inverted: string; index: string; box: string; area: string };
  /** Every mesh any frame of the set shows, in the order the rest table lists them. */
  meshes: MeshFolds[];
}

/**
 * A planted defect, for the suite's mutants only (`FO` controls in
 * `selftest.ts`). Production passes none.
 */
export interface FoldPlant {
  /** Count a triangle whose sign AGREES with the setup pose's, rather than the one opposite it. */
  signFlipped?: boolean;
  /** Read each frame against the frame before it — a flip detector — rather than against the setup pose. */
  againstPreviousFrame?: boolean;
  /** Count the setup pose's degenerate and inverted triangles like any other. */
  countSetupFaults?: boolean;
  /** Box every vertex of the mesh at the frame, rather than the folded triangles' vertices. */
  boxWholeMesh?: boolean;
  /** Size the folded triangles by their unsigned area as posed at the frame, rather than at the setup pose. */
  areaPosed?: boolean;
  /** Read degeneracy against this share of the largest coordinate rather than `DEGENERATE_SHARE` — 0 drops the line (issue #1390). */
  degenerateShare?: number;
}
