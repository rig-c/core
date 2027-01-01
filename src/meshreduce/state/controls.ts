import type { CarryCheck, CarryPlant, CarryReading, CarryTally } from '../../meshskinning/carry/types.ts';

/**
 * Issue #1307's audit, for the `mesh-compare` suite's control: every edge set the removal and boundary-run paths
 * build is built a second time the string-keyed way it was before the issue and compared — the added edges as a list
 * (membership and order, the order condition (b) reads), the triangulation's edge set the protected edges are looked
 * up in as a set (its order is never read). A difference is recorded, not thrown, so the control reads every one.
 * `plant` is the fault applied to the numeric construction before the comparison: one edge dropped from each list
 * and each set, or each added list of two or more reversed. With the audit and no plant, the call's result is the
 * call's without it.
 */
export interface EdgeSetAudit {
  plant?: 'drop-one' | 'reorder';
  /** Added-edge lists compared, and the edges in them. */
  addedLists: number;
  addedEdges: number;
  /** Lists among them whose order a difference could move — two edges or more. */
  orderedLists: number;
  /** Triangulation edge sets compared (one per operation reaching the protected-edge check), and the edges in them. */
  edgeSets: number;
  edgeSetEdges: number;
  /** Each difference found, named; the first few in full. */
  differences: string[];
}

/**
 * Issue #1295's faults, for the `mesh-compare` suite's controls: the carried state's own (`CarryPlant`); the residual
 * measured whole on every trial — not a fault, the path the carried state is held equal to and the cost is measured
 * against; the post-pass taken without the residual's recheck; `effective` echoing `targets.skinning: null` for a
 * call that left it out; and a residual refusal read as the end of the search rather than one refusal among others.
 */
export type SkinningVetoPlant = CarryPlant | 'full-recompute' | 'post-pass-unchecked' | 'echo-when-unset' | 'veto-ends-search';

/** One decision the residual took part in, as a control reads it (issue #1295). */
export interface SkinningInspection {
  phase: 'insertion' | 'removal' | 'boundary-run' | 'line-run' | 'delaunay';
  /** `candidatesTried` when it was decided. */
  step: number;
  /** Whether the working mesh now holds the trial (an insertion always does). */
  accepted: boolean;
  /** The residual's reading of the trial. */
  reading: CarryReading;
  /** The carried state's work so far; null under the full-recompute control. */
  tally: CarryTally | null;
  memoryBytes: () => number;
  /** The carried state as it now stands held to the full recompute over the working mesh as it now stands; null under the full-recompute control. */
  check: () => CarryCheck | null;
}

/** What a control hands `reduceMeshWith` for issue #1295: a fault, and a callback after every decision the residual took part in. */
export interface SkinningHooks {
  plant?: SkinningVetoPlant;
  inspect?: (inspection: SkinningInspection) => void;
}

/**
 * A fault planted on purpose in the replay, for the mesh-quality suite's controls (issue #1268): the stop taken
 * one accepted step before or after the one asked for. `reduceMesh` plants none.
 */
export type ReplayPlant = 'stop-one-early' | 'stop-one-late';

/**
 * Every fault a control plants in a reduction (`reduceMeshWith`'s `plant`); `reduceMesh` plants none. Beside the
 * replay's two (issue #1268), issue #1279's: boundary runs tried by a call that did not opt in; a run recorded as one
 * `removal` entry per vertex (the shape before #1279); a run taken without its rows measured; every candidate
 * measured, with no deviation floor (the path the floor is held equal to); and the floor read half a pixel short
 * of the bound, so it refuses steps the rows would take.
 */
export type ReductionPlant =
  | ReplayPlant
  | 'runs-without-opt-in'
  | 'run-split-per-vertex'
  | 'run-skips-rows'
  | 'measure-every-candidate'
  | 'floor-half-a-pixel-short'
  | RetriangulationPlant
  | OrderPlant
  | AmplitudePlant
  | RefinementPlant
  | LinePlant
  | KeptPlant;

/**
 * Issue #1374's fault, for the `mesh-quality` suite's control: each kept vertex named by the refusal of the next
 * vertex refused in the last pass (the first's for the last) — a reason that did not refuse it.
 */
export type KeptPlant = 'kept-reason-shifted';

/**
 * Issue #1326's faults in the line mechanism, for the `mesh-quality` suite's controls: the line rows read by no step
 * (neither before the structure nor beside the measurement); the hole a line vertex leaves ear-clipped whole rather
 * than along the line's chord, so only the edge check after it can refuse an unjoined chain; that check skipped as
 * well; the post-pass flipping line edges; a vertex two lines list left removable; the line-run sweep counting a
 * step at every start, whether or not it tries a run there; and the rows read before the structure half a pixel
 * short of each line's bound, so they refuse steps the rows would take.
 */
export type LinePlant = 'line-rows-unread' | 'line-chord-unconstrained' | 'line-join-unchecked' | 'line-flips-unguarded' | 'line-crossings-unkept' | 'line-sweep-counts-steps' | 'line-early-short';

/**
 * Issue #1311's faults in the refinement: the insertion its rule chose written without asking whether it writes a
 * triangle `MQ_DEGENERATE` refuses — the refinement as it was before the check; and the check reading the row's band
 * a thousand times as wide, so it refuses insertions the row would pass.
 */
export type RefinementPlant = 'refinement-writes-degenerate' | 'degenerate-band-widened';

/**
 * Issue #1283's faults in the triangulation post-pass: the pass run on a call that did not opt in; the pass skipped
 * when a replay stops the run, so a replay is not the budget cut at the same step; the flip
 * criterion inverted, so the pass flips edges that are locally Delaunay — the flips a declared row can refuse — with
 * its result measured as the pass's is, or taken without the measurement; and the pass flipping edges a region holds.
 */
export type RetriangulationPlant = 'flips-without-opt-in' | 'flips-not-on-replay' | 'flips-against-delaunay' | 'flips-against-delaunay-unmeasured' | 'flips-ignore-regions';

/** Issue #1283's faults in the removal order: the load order used by a call that did not opt in, and the loads ranked descending. */
export type OrderPlant = 'order-without-opt-in' | 'order-descending';

/**
 * Issue #1287's faults in carrying `motionAmplitude`: the amplitude not handed to the result's measurement; an
 * amplitude invented (every pair of the source's bones at θ 1, ε 1, gradation 0) when the field is left out or
 * `null`; `null` passed to the measurement as the field left out; the field not validated by the reduction; a
 * measured allocation row read as blocking a step; and `effective` echoing `null` for a field left out. And one path
 * that is not a fault, held equal to the call: the amplitude handed to every measurement of the call — the admission,
 * each step, the post-pass — which is what the decision to carry it on the result's measurement only is measured
 * against.
 */
export type AmplitudePlant =
  | 'amplitude-not-carried'
  | 'amplitude-invented'
  | 'null-read-as-left-out'
  | 'amplitude-unvalidated'
  | 'amplitude-gates-steps'
  | 'echo-when-unset'
  | 'amplitude-every-measurement';

/** One removal-phase attempt as a control reads it (issue #1279): what was tried, and what refused it or null when taken. */
export interface AttemptRecord {
  step: number;
  kind: 'removal' | 'boundary-run' | 'line-run';
  sourceVertices: number[];
  /** Null when taken; else reads the name of what refused it — measuring the attempt in full when the floor decided it. Read it only inside the observer, while the working mesh is the one the attempt was tried on. */
  refusedBy: (() => string) | null;
  /** Whether the deviation floor refused it without a measurement. */
  decidedByFloor: boolean;
  /** The removal pass it was tried in, 1-based (issue #1283). */
  pass: number;
  /** A single removal under `removalOrder: 'deformation-load'`: the load it was ranked by (Infinity when the removal cannot be made); else null (issue #1283). */
  predictedLoad: number | null;
}

/** Called once per removal-phase attempt, after it. */
export type AttemptObserver = (attempt: AttemptRecord) => void;

/**
 * Issue #1309's audit, for the `mesh-compare` suite's control and the population run: on every attempt the floor is
 * read on, the path before the issue is run beside the early floor — every structural check, then the floor read off
 * the canonical candidate, decided at `FLOOR_MARGIN` — and compared. Where the structure passes, the two floors are
 * held equal bit for bit and their decisions equal; where the early floor refuses and the structure would have refused
 * first, the name a reader of the refusal is shown is held to the structure's, and the observer's `decidedByFloor` to
 * false. A difference is recorded, not thrown. `plant` is the fault applied to the early refusal: its name read off
 * the floor (`MQ_BOUNDARY_DEVIATION`), never reaching the structural check that would have refused first. With the
 * audit and no plant, the call's result is the call's without it.
 */
export interface FloorAudit {
  plant?: 'refusal-named-by-the-floor';
  /** Attempts the floor was read on. */
  attempts: number;
  /** Among them, those whose structure passes — where the early floor and the late one are compared. */
  compared: number;
  /** Among those, the ones whose predicted outline `canonicalise` walks the other way from the current walk. */
  turned: number;
  /** Attempts the early floor refused, and among them those whose structure refuses them first. */
  refused: number;
  refusedStructurally: number;
  /** Each difference found, named. */
  differences: string[];
}
