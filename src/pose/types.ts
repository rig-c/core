import { type PoseBackground } from './pixels.ts';
import { type PoseLegibility, type PosePlacement } from './legibility.ts';
import { type PoseCoarseGrid } from './settings.ts';

// ---------------------------------------------------------------------------
// the report
// ---------------------------------------------------------------------------

export type PoseRefusalReason = 'empty-part' | 'larger-than-canvas' | 'no-match';

export interface PoseRefusal {
  reason: PoseRefusalReason;
  detail: string;
}

/**
 * One wall of the search window a reported placement stands ON.
 *
 * ⭐ A fact about the search, not about the picture: the refinement is clamped
 * to the window, so a value held by a wall is the bound itself — which is what
 * lets "on" be told from "near". A placement that settled inside stops short of
 * the wall by at least the polish's last step; one that was held by it sits on
 * it exactly (issue #737).
 */
export interface PoseWall {
  axis: 'scale' | 'rotation';
  edge: 'floor' | 'ceiling';
  /** The window as its flag spells it, `min,max` — `--scale 0.5,2`'s is `"0.5,2"`. */
  window: string;
}

export interface PosePart {
  /** The PNG's file name — how the report names the part everywhere. */
  part: string;
  path: string;
  width: number;
  height: number;
  /**
   * The walls of the search window `placement` stands on — empty when it settled
   * inside the window, and always empty when there is no placement.
   *
   * 🔒 Set whatever the verdict, and read by one function (`placementWalls`) for
   * both: a `no-match` quotes these in its `refusal.detail`, an accepted part
   * carries them on its console line. Until issue #737 only the refusal said so,
   * and an accepted `scale=2.000` under `--scale 0.5,2` over a part whose truth
   * was 2.30 carried no mark at all.
   *
   * ⚠️ A wall here is not a claim about which side the truth is on. Measured over
   * the rendered corpus, a floor holds two kinds of answer — a truth below the
   * window, and a part shrunk into the region it came from while its truth sits
   * inside the window — and nothing in one frame separates them. What is certain
   * is that the value is where the search was held, not where it came to rest.
   */
  walls: PoseWall[];
  /**
   * Why this part's answer should not be taken at face value, or `null`.
   *
   * ⚠️ `placement` is still filled in under a `no-match` refusal, on purpose: a
   * refusal here names why you should not trust a number, it does not hide it.
   * `empty-part` and `larger-than-canvas` leave it `null` because nothing was
   * searched.
   */
  refusal: PoseRefusal | null;
  placement: PosePlacement | null;
  /** Other optima worth reporting, best first. Non-empty means the answer was not unique. */
  alternates: PosePlacement[];
  /** True when at least one alternate sits inside the ambiguity margin. */
  ambiguous: boolean;
  /** True when the part is self-similar under rotation, so `rotationDeg` is yours to choose. */
  rotationFree: boolean;
  /**
   * Worst residual the part scores against itself over eleven rotations, 0..1.
   *
   * The number `rotationFree` is a threshold on — reported because "how round is
   * this part" is a spectrum, and a part just over the line is worth knowing about.
   */
  rotationSelfSimilarity: number;
  /**
   * The grid this part was actually looked for on: the frame reduction the
   * exhaustive pass ran at, its anchor grid, and the step between anchors in
   * those reduced pixels. A coarse grid of a handful of cells is a warning that
   * the part is small relative to the frame and the first pass had little to go on.
   */
  coarse: { reduction: number; cols: number; rows: number; stride: number } | null;
  /**
   * What the part itself gave the search to work with, and how the search's
   * answers stood against each other — `null` only when nothing was searched
   * (`empty-part`, `larger-than-canvas`). See `PoseLegibility`.
   */
  legibility: PoseLegibility | null;
  /** Plain-language versions of everything above, in the order they were found. */
  notes: string[];
}

export interface PoseSearch {
  scale: { min: number; max: number; steps: number };
  /**
   * The rotation window, and the ladder it produced.
   *
   * 🔒 `stepDeg` is read off `degrees` rather than off `COARSE_ROTATION_STEP`,
   * and `degrees` is the array the coarse pass iterated — so the two cannot say
   * different things about the same run (issue #719). `steps` is how many angles
   * that is, which is `degrees.length`.
   */
  rotation: { minDeg: number; maxDeg: number; stepDeg: number; steps: number; degrees: number[] };
  /**
   * How the exhaustive first pass was sized. The level it runs at is chosen PER
   * PART — see `PosePart.coarse` — because it depends on how big the part is.
   */
  coarse: { frameLongSide: number; partSpan: number; strideFraction: number; framePyramid: number };
  maxResidual: number;
  ambiguity: { absolute: number; relative: number };
}

export interface PoseReport {
  spec: string;
  /** The coordinate contract, spelled out in the file rather than assumed. */
  space: string;
  images: string;
  frame: { path: string; width: number; height: number; background: PoseBackground };
  search: PoseSearch;
  /** What the numbers above cannot see. Read before consuming them. */
  caveats: string[];
  parts: PosePart[];
}

export interface PoseOptions {
  /** Directory of loose part PNGs. */
  imagesDir: string;
  /** One pose frame. */
  framePath: string;
  /**
   * The parts to place, when the caller already knows which they are. Default:
   * every `.png` in `imagesDir`, in name order — which is what the CLI does.
   *
   * ⭐ The one thing `src/chainfit.ts` needs from this signature. It holds a
   * candidate rig, so it knows exactly which images are parts and which of the
   * directory's PNGs the figure never draws, and searching the rest would spend
   * the pass and add refusals to read past. A directory is still the CLI's
   * contract — this narrows it, it does not replace it.
   */
  parts?: string[];
  scale?: { min: number; max: number };
  rotation?: { minDeg: number; maxDeg: number };
  maxResidual?: number;
  /**
   * An instrument's sink, never read by the search itself: when present, every
   * level of every part's refinement is appended to it. See `PoseTrace`.
   */
  trace?: PoseTrace;
  /**
   * The coarse grid to search on — default `COARSE_GRID`, which is what the CLI
   * always uses and has no flag to change.
   *
   * ⚠️ A plant, not a tuning knob. It exists so the selftest can run the search
   * on the quarter-span grid releases before 1.4.0 used and watch a control go
   * red there: two near-identical parts 0.6 of a span apart came back as ONE
   * placement on that grid, printed `PLACE` with no alternate (issue #1519). A
   * control nobody has seen fail holds nothing, and the only honest way to see
   * this one fail is to search on the grid that failed. The report states the
   * stride fraction in force in `search.coarse.strideFraction`.
   */
  coarseGrid?: PoseCoarseGrid;
  /** Historical-search control for instruments; the CLI uses short-support coverage. */
  coarsePolicy?: 'legacy-only' | 'short-support';
}

/** A search candidate as the trace states it: where the part image's centre would land, frame pixels. */
export interface PoseTraceCandidate {
  x: number;
  y: number;
  rotationDeg: number;
  scale: number;
  /** The level's own sampled objective — not the reported, every-pixel residual. */
  residual: number;
}

/** One accepted move of a polish: the residual it moved to and the steps it moved with. */
export interface PoseTraceStep {
  residual: number;
  translate: number;
  rotate: number;
  scale: number;
  /** The accepted probe's scale or rotation was held by its window rather than taken as stepped. */
  clamped: boolean;
  /** A restart from a converged point to a different scale, rather than a step of the pattern. */
  escape: boolean;
}

export interface PoseTraceLevel {
  part: string;
  /** Pyramid index; 0 is full resolution. */
  level: number;
  reduction: number;
  /** How many of the candidates handed down this level took, before any rotation branching. */
  keep: number;
  /** The seeds this level polished, in the order they were ranked going in. */
  seeds: PoseTraceCandidate[];
  /** Per seed, this level's objective at the seed — where its polish started from. */
  starts: number[];
  /** Per seed, the moves its polish accepted, in order. */
  paths: PoseTraceStep[][];
  /** Per seed, where its polish ended. */
  polished: PoseTraceCandidate[];
  /** The candidates this level hands on, ranked and deduplicated. */
  out: PoseTraceCandidate[];
  /** This level's objective at `PoseTrace.probe`, when one was given. */
  probeResidual: number | null;
  /**
   * At the coarse level only, and `null` on every other (issue #892): the
   * rotation ladder the coarse field scanned, and per seed the field's own
   * objective at that seed's anchor cell and scale for every rung of it, in
   * ladder order — the numbers the field picked the seed's one rotation from.
   * Computed with the field's arithmetic, so the rung a seed carries reads the
   * least value of its row.
   */
  coarseRotations: { ladder: number[]; residuals: number[][] } | null;
}

/**
 * The refinement written down level by level, for an instrument that knows
 * where the truth is and needs to say where the search left it (issue #877).
 * Pure bookkeeping: a search with a trace returns the same report as one without.
 */
export interface PoseTrace {
  /** A placement, in the report's own space, to score at every level alongside the candidates. */
  probe?: { x: number; y: number; rotationDeg: number; scale: number };
  levels: PoseTraceLevel[];
  /** Per part, every candidate that reached the report, with its every-pixel residual, best first. */
  measured: { part: string; candidates: PoseTraceCandidate[] }[];
  /** The independent coverage lane; `levels` retains the original lane's pyramid. */
  supplemental?: { part: string; levels: PoseTraceLevel[] }[];
}
