import type { AttachmentRef, NamedLine } from '../../meshquality/contract/geometry.ts';
import type { MeshReductionInput } from '../../meshquality/contract/inputs.ts';
import type { AcceptedOperation } from '../../meshquality/contract.ts';
import type { ArtRasters, StepRasters } from '../../meshrasters.ts';
import type { SkinningCarry, SkinningMeasureArgs } from '../../meshskinning.ts';
import type { CarryReading } from '../../meshskinning/carry/types.ts';
import type { SkinningResidualInput } from '../../meshquality/contract/skinning.ts';
import type { AttemptObserver, EdgeSetAudit, FloorAudit, ReductionPlant, SkinningHooks } from './controls.ts';
import type { Refusal } from './refusals.ts';
import type { Tally, Work } from './work.ts';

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
