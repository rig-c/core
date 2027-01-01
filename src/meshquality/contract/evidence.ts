import type { AttachmentRef } from './geometry.ts';
import type { FrameRef } from './motion.ts';
import type { SkinningDetail } from './skinning.ts';

export type MeasureState = 'pass' | 'fail' | 'undeclared' | 'refused' | 'not-measurable';

export interface MeasureRow {
  /** Stable code, e.g. `MQ_COVERAGE`. */
  code: string;
  /** The object measured: attachment always; region when the row is a region's; `line` on `MQ_LINE_DEVIATION` only (issue #1326), the line's name. */
  object: { attachment: AttachmentRef; region: string | null; line?: string };
  state: MeasureState;
  /** The measured value: present on pass, fail and undeclared; null otherwise. */
  value: number | null;
  /** The declared bound, inclusive: present on pass and fail; null on undeclared, refused, not-measurable. */
  bound: { op: '<=' | '>='; value: number } | null;
  unit: 'px' | 'world' | 'fraction' | 'degrees' | 'ratio' | 'count';
  /** Where the worst value was taken: present whenever `value` is. `{ at: {} }` when nothing is worse than ideal. */
  worst: WorstSample | null;
  /** Required on refused and not-measurable: a sentence naming what was missing. */
  reason: string | null;
  /** Raster and sampled rows: the art the row was taken against — never read across thresholds. */
  art?: { threshold: number; connectivity: 4 | 8 | null; samples: number };
  /** Raster rows only — correction 2. */
  raster?: RasterSensitivity;
  /** Sampled rows — correction 2. */
  sampling?: { domain: string; count: number };
  /** Motion rows only (stage C, `src/meshcompare.ts`): how the row's value was taken over the schedule. */
  motion?: MotionRowDetail;
  /** The five allocation rows only (issue #1280): what the value is a reading of, and what it was read from. */
  allocation?: AllocationDetail;
  /** `MQ_SKINNING_RESIDUAL` when measured (issue #1294): the source, the samples, the worst sample's terms and the contract's own figures. */
  skinning?: SkinningDetail;
}

/** Issue #1280: an allocation row's own fields. Written on those five rows, measured or not, and on no other. */
export interface AllocationDetail {
  /** One sentence: what the value is a reading of — and, for `MQ_DEFORM_LOAD`, that it is not predicted motion. */
  reading: string;
  /** `MQ_ALLOCATION_CONTRAST` when measured: economy E, and the counts Δ and E are taken from. */
  contrast?: { economy: number; dense: { vertices: number; removableAlone: number }; rest: { vertices: number; removableAlone: number } };
  /** `MQ_BOUNDARY_NECESSARY` when measured: the shortcuts the search tested, and the bound n × (n − 2) it is held to. */
  search?: { shortcutsTested: number; bound: number };
}

/** Correction 2: the spatial grid and the value's own granularity are two fields. */
export interface RasterSensitivity {
  grid: { width: number; height: number; pageScale: number };
  /** One texel, in the drawing's pixels: 1 / pageScale. */
  spatialQuantum: number;
  /** The smallest step the VALUE can take, in the row's own unit. */
  valueIncrement: number;
  /** A diagnostic: it changes no verdict and bounds no error. */
  nearBound: 'at-bound' | 'within-increment' | 'clear';
}

export interface WorstSample {
  at: { pixel?: [number, number]; triangle?: number; edge?: [number, number]; vertex?: number; uv?: [number, number] };
  /** Motion rows only — P7, P11. */
  frame?: FrameRef;
}

export interface EvidenceSection {
  rows: MeasureRow[];
  /** Counts per state. `measured` = pass + fail. Never summed across sections. */
  summary: { pass: number; fail: number; undeclared: number; refused: number; notMeasurable: number; measured: number };
  /** pass only when every REQUIRED row is pass AND at least one row is pass. */
  verdict: 'pass' | 'fail' | 'not-measured';
}

/** One group of frames a motion row was also taken over — a phase, or a role (P11). */
export interface MotionReading {
  /** The group's worst value; null when no frame of the group drew the attachment. */
  value: number | null;
  /** The value against the row's bound, by the row's own rule; `undeclared` with no bound, `not-measurable` with no value. */
  state: MeasureState;
  /** The frame the group's worst value was taken at, by `FrameRef.id`. */
  frame: string | null;
}

/**
 * How a motion row's value was taken over the schedule (stage C). The row's own
 * `value` is the worst over every frame measured; these keep apart what the
 * contract says must not be folded together.
 */
export interface MotionRowDetail {
  /** Frames at which the attachment was drawn and measured, and the ids of those at which its slot drew something else or nothing. */
  frames: { measured: number; notDrawn: string[] };
  /**
   * §4 *Transition in time*: the row taken per sample phase — `grid` and `irr`
   * for the frames a rate generated, `null` for the setup frame and for frames
   * the caller gave as explicit times (no phase applies to those).
   */
  byPhase: Array<{ phase: 'grid' | 'irr' | null } & MotionReading>;
  /** When one phase passes and another fails: the worst frame of each, by id, and a sentence naming both. Null otherwise. */
  phasesDisagree: { pass: string; fail: string; sentence: string } | null;
  /** P11: the row per role. `heldOut` is null when no held-out frame was measured — no held-out claim is made. */
  byRole: { baseline: MotionReading | null; selection: MotionReading | null; heldOut: MotionReading | null };
  /**
   * Correction 4, world rows: the declared setup map of the attachment's slot
   * bone — its world 2×2 at the setup pose, `[a, b, c, d]` as the core poses it
   * from the bones' declared fields — and its two singular scales. Never a
   * single world-per-pixel ratio, and never fitted to output vertices.
   */
  setupMap?: { bone: string; linear: [number, number, number, number]; singularScales: [number, number] };
  /** §3: samples no non-degenerate UV triangle carries, listed by UV — in the reference's mesh and in this candidate's. */
  uncarried?: { reference: Array<[number, number]>; candidate: Array<[number, number]> };
  /** §3, `MQ_INVERSION` on a slot `invariants.deformMayFold` names: every reversed triangle with its frame — listed, never zeroed. */
  folds?: Array<{ triangle: number; frame: string }>;
  /** Triangles that have no area at the setup pose (the A39 band), so no sign and no stretch is read off them. */
  degenerateAtSetup?: number;
}
