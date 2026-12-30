import type { AcceptedOperation, AttachmentRef, MeshCounts, MeshQualityReport, MeshReductionInput, NamedLine, SourceMesh } from '../meshquality.ts';
import type { ArtRasters, StepRasters } from '../meshrasters.ts';
import type { CarryCheck, CarryPlant, CarryReading, CarryTally, SkinningCarry, SkinningMeasureArgs, SkinningResidualInput } from '../meshskinning.ts';

// ---------------------------------------------------------------------------
// the result
// ---------------------------------------------------------------------------

/** A `vertices` key after the remap: the run rewritten over the result's vertex order. */
export interface RemappedDeformKey {
  animation: string;
  attachment: AttachmentRef;
  /** The key's position in its timeline's `keys`. */
  key: number;
  time: number;
  /** Into the RESULT's deform array, as the compiler emits it. */
  offset: number;
  vertices: number[];
  /** Source vertices whose offsets the run carried and whose vertex the reduction removed — dropped, never moved onto another vertex. */
  droppedVertices: number[];
}

/** A `transform` key: re-evaluated over the new geometry at compile, so it has no run to rewrite. */
export interface DeformKeyRef {
  animation: string;
  attachment: AttachmentRef;
  key: number;
  time: number;
}

/**
 * The reduced mesh: §1's `SourceMesh` in the canonical output order, plus what a
 * consumer needs to carry anything indexed by the old vertices across.
 */
export interface ReducedMesh extends SourceMesh {
  /** `meshEdges`' list, in the export encoding (index × 2), outline loop first. */
  edges: number[];
  /** Source index → result index; null where the reduction removed the vertex. */
  indexMap: Array<number | null>;
  /** Result indices of the vertices the refinement inserted, ascending. */
  inserted: number[];
  /** Every linked mesh of the source, echoed: each inherits this topology. */
  linkedMeshes: AttachmentRef[];
  /** P18: what happened to every deform key the input listed. */
  deform: { remapped: RemappedDeformKey[]; reevaluated: DeformKeyRef[] };
  counts: MeshCounts;
}

export interface MeshReductionResult {
  /** Null when no mesh is returned: a refusal, or a budget that ran out before any candidate met the targets. */
  mesh: ReducedMesh | null;
  report: MeshQualityReport;
}

// ---------------------------------------------------------------------------
// refusals and small helpers
// ---------------------------------------------------------------------------

export type Pt = readonly [number, number];

export type Binding = { bone: string; weight: number };

export function nameOf(ref: AttachmentRef): string {
  return `${ref.skin ?? '(no skin)'}/${ref.slot}/${ref.attachment}`;
}

export function sameRef(a: AttachmentRef, b: AttachmentRef): boolean {
  return a.skin === b.skin && a.slot === b.slot && a.attachment === b.attachment;
}

/** A refusal the operation reports rather than throws: the input is well formed and the request cannot be met. */
export class Stop extends Error {
  constructor(
    readonly reason: 'invalid-input' | 'unsupported-topology',
    readonly code: string,
    readonly detail: string,
  ) {
    super(`${code}: ${detail}`);
  }
}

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

// ---------------------------------------------------------------------------
// the working mesh — vertices by stable id: source index, then insertion order
// ---------------------------------------------------------------------------

export interface Work {
  /** Number of source vertices: ids below it are source indices, ids from it are insertions in order. */
  nSource: number;
  pos: Pt[];
  uv: Array<[number, number]>;
  weights: Binding[][] | null;
  alive: boolean[];
  triangles: Array<[number, number, number]>;
  /** For an inserted id, the source triangle its UV and weights were interpolated in. */
  sourceTriangle: Map<number, number>;
}

export interface Canonical {
  mesh: SourceMesh;
  /** Result index → working id. */
  order: number[];
  /** Working id → result index. */
  indexOf: Map<number, number>;
}

// ---------------------------------------------------------------------------
// what an inserted vertex carries — §6: interpolate, then prune
// ---------------------------------------------------------------------------

export interface Tally {
  sharesDroppedOnGrid: number;
  sharesPruned: number;
}

export interface Interpolated {
  uv: [number, number];
  weights: Binding[] | null;
  sourceTriangle: number;
}

// ---------------------------------------------------------------------------
// the composed operation's shared state
// ---------------------------------------------------------------------------

export interface Run {
  input: MeshReductionInput;
  who: string;
  work: Work;
  boneRank: Map<string, number>;
  sourceTurn: number;
  sourceHull: Array<[number, number]>;
  /** Steps tried so far, refinement insertions and removal attempts alike. */
  steps: number;
  /** Issue #1268, per operation since #1279: every insertion made, removal taken and boundary run taken, in order. */
  acceptedAt: AcceptedOperation[];
  /** The fault planted for a control, or null. */
  plant: ReductionPlant | null;
  /** What a control reads of every removal-phase attempt, or null. */
  observe: AttemptObserver | null;
  tally: Tally;
  keyed: Map<number, { animation: string; ref: AttachmentRef; key: number; time: number }>;
  protectedVertices: Set<number>;
  protectedEdges: Array<[number, number]>;
  /** The source's edges, `pairKey` over `work.nSource` (issue #1307). */
  sourceEdges: Set<number>;
  /** Issue #1307's audit of the edge sets, or null. */
  edgeAudit: EdgeSetAudit | null;
  /** Issue #1309's audit of the early deviation floor against the late one, or null. */
  floorAudit: FloorAudit | null;
  /** The current outline's canonical walk, for the working triangles it was read off (issue #1309); null until read. */
  walk: { triangles: Array<[number, number, number]>; walk: number[] } | null;
  /** The art's rasters, taken once for the call and read by every measurement in it (issue #1240). */
  rasters: ArtRasters;
  /** The step state each removal and insertion is measured through, carried from the last measurement (issue #1246); null measures every step in full. */
  stepRasters: StepRasters | null;
  /** Issue #1295: the residual every step is held to, or null when the call did not declare a bound for it. */
  skinning: SkinningRun | null;
  /** Issue #1295: the controls' faults and inspector, or null. */
  hooks: SkinningHooks | null;
  /** Issue #1326: the declared lines, or null when the input left `lines` out. */
  lines: LineRun | null;
  /** Issue #1374: the refusals of the current pass's single removals, and the last pass's once it took nothing — null when the input left `explainKept` out. */
  kept: KeptLog | null;
}

/**
 * Issue #1374: what `explainKept` reads. `attempts` is the current pass's single removals refused, by source vertex,
 * as tried — a floor's refusal still a thunk, read only if the pass takes nothing; `final` is that pass's, read in
 * the state it was tried in, once a pass ends having taken nothing.
 */
interface KeptLog {
  attempts: Map<number, Refusal>;
  final: { pass: number; refusals: Map<number, string> } | null;
}

/** Issue #1326: the input's lines as the steps read them. */
export interface LineRun {
  lines: NamedLine[];
  /** Source vertex → the indices of the lines that list it, ascending. */
  of: Map<number, number[]>;
  /** Per line, source vertex → its position in the line's list. */
  at: Array<Map<number, number>>;
}

/**
 * Issue #1295: the residual a reduction's steps are vetoed by — the bound, the measurement input the result's own row
 * is read with, and either the carried state (`SkinningCarry`), a reading the admission could not measure (every step
 * is then blocked by it), or neither, under the full-recompute control, which measures each candidate whole.
 */
export interface SkinningRun {
  bound: number;
  input: SkinningResidualInput;
  carry: SkinningCarry | null;
  unmeasured: CarryReading | null;
  args: Omit<SkinningMeasureArgs, 'candidate'>;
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

/** Where `insertPoint` puts `p`: on an edge of the working triangle that holds it, inside that triangle, or nowhere. */
export type Placement = { kind: 'edge'; a: number; b: number } | { kind: 'inside'; tri: [number, number, number] } | null;

/** A triangle an insertion would write that `MQ_DEGENERATE` reads as degenerate (issue #1311). */
export interface DegenerateWrite {
  /** Working ids, `NEW_VERTEX` for the inserted one, in the triangle's own winding. */
  corners: [number, number, number];
  /** The smallest magnitude of its area over the three corners it can be read from, px². */
  area: number;
  /** `areaBand` of the mesh the insertion would leave, px². */
  band: number;
}

export type PhaseEnd =
  | { kind: 'done' }
  | { kind: 'budget' }
  | { kind: 'stuck'; constraint: string }
  | { kind: 'replayed' };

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

// ---------------------------------------------------------------------------
// reduction (§1, §6)
// ---------------------------------------------------------------------------

/**
 * One removal tried: the working triangles after it and the edges it added — read through `added()`, built only when
 * read (issue #1307) — or the structural reason it cannot be made.
 */
export type Removal = { triangles: Array<[number, number, number]>; added: () => Array<[number, number]> } | { blocked: string };

/**
 * Issue #1326: a line's chord through a removed vertex — its kept neighbours along the line, `a` before and `c` after
 * in listed order, which the hole the vertex leaves has to join by an edge.
 */
export interface Chord {
  a: number;
  c: number;
  line: string;
}

/** Issue #1326: the chords a removal of `v` must keep, the vertices in `gone` already removed by the same operation; null when no line is declared. */
export type ChordsFor = ((v: number, gone: ReadonlySet<number>) => Chord[]) | null;

/**
 * Why an attempt was refused: the constraint's name, or — when the deviation floor refused it without a
 * measurement — a thunk that measures the attempt in full and returns the name the measurement gives, so whatever
 * reads it reads what an unfloored run would have written.
 */
export type Refusal = string | FloorRefusal;

/**
 * A refusal the deviation floor decided (issue #1279), read since issue #1309 before any structure is built for the
 * attempt. Reading it names the attempt as the full path does — its structural reason when the structure refuses
 * it, else the rows' — in the state it was tried in. `decidedByFloor` is what the observer reads: whether the path
 * before #1309, which read the floor after every structural check, would have been decided by it — so an attempt
 * the structure refuses reads false, as it did. It is computed only when an observer or the floor audit is attached;
 * with neither it reads true and nothing reads it.
 */
export interface FloorRefusal {
  (): string;
  decidedByFloor: boolean;
}

export function refusalText(refusal: Refusal): string {
  return typeof refusal === 'string' ? refusal : refusal();
}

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

export type FlipResult = { triangles: Array<[number, number, number]>; flips: number; sweeps: number } | { bound: string; flips: number; sweeps: number };
