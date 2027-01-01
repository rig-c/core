import type { SourceMesh } from '../meshquality/contract/geometry.ts';
import type { MeshReductionInput } from '../meshquality/contract/inputs.ts';
import type { SkinningResidualInput } from '../meshquality/contract/skinning.ts';
import type { ArtRasters } from '../meshrasters.ts';
import type { CarryPlant, CarryReading } from '../meshskinning/carry.ts';
import type { SkinningCarry, SkinningMeasureArgs, skinningContract, skinningResidual } from '../meshskinning.ts';
import { canonicalise } from './canonical.ts';
import { Stop, type Run, type SkinningInspection, type SkinningRun } from './state.ts';

/** Residual readers supplied by the reduction entry. */
export interface SkinningReaders {
  contract: typeof skinningContract;
  residual: typeof skinningResidual;
  createCarry: (...args: ConstructorParameters<typeof SkinningCarry>) => SkinningCarry;
}

/**
 * Issue #1295: what the result's own measurement is handed as `skinning` — the input's envelope and bound against the
 * call's own source, so the report's row is the measurement's, written as `measureMeshQuality` writes it; `null` as
 * `null`; nothing when the field was left out. No other measurement of the call carries it: the steps read the
 * carried state.
 */
export function skinningOfResult(run: Run): { skinning?: SkinningResidualInput | null } {
  const declared = run.input.targets.skinning;
  if (declared === undefined) return {};
  if (declared === null) return { skinning: null };
  return { skinning: skinningInputOf(run.input) };
}

function skinningInputOf(input: MeshReductionInput): SkinningResidualInput {
  const declared = input.targets.skinning!;
  return { source: { id: 'source', mesh: input.source }, envelope: declared.envelope, maxResidual: declared.maxResidual, deform: input.deform };
}

/**
 * Issue #1295: the residual of the working mesh as it now stands — a carried trial, left pending until `settleSkinning`;
 * under the full-recompute control, the measurement over the canonical candidate; or the admission's reading when it
 * could not measure.
 */
export function skinningTrial(run: Run, canonical: () => SourceMesh, residual: SkinningReaders['residual']): CarryReading {
  const sk = run.skinning!;
  if (sk.unmeasured !== null) return sk.unmeasured;
  if (sk.carry === null) {
    const reading = residual({ ...sk.args, candidate: canonical() });
    return reading.state === 'measured' ? { state: 'measured', value: reading.value } : { state: reading.state, reason: reading.reason };
  }
  return sk.carry.trial(run.work.triangles);
}

/** Issue #1295: the residual's reading as the name a refusal carries — `rowName`'s form — or null when it is within the bound. */
export function skinningVeto(sk: SkinningRun, reading: CarryReading): string | null {
  if (reading.state === 'measured') return reading.value <= sk.bound ? null : `MQ_SKINNING_RESIDUAL: ${reading.value} against <= ${sk.bound}`;
  return `MQ_SKINNING_RESIDUAL: ${reading.state} — ${reading.reason}`;
}

/** Issue #1295: keep or undo a pending trial, then let a control read the decision. The working mesh is already the one decided on. */
export function settleSkinning(run: Run, keep: boolean, phase: SkinningInspection['phase'], reading: CarryReading): void {
  const carry = run.skinning?.carry ?? null;
  if (carry !== null && run.skinning!.unmeasured === null) {
    if (keep) carry.commit();
    else carry.rollback();
  }
  const inspect = run.hooks?.inspect;
  if (inspect === undefined) return;
  inspect({
    phase,
    step: run.steps,
    accepted: keep,
    reading,
    tally: carry === null ? null : { ...carry.tally },
    memoryBytes: () => (carry === null ? 0 : carry.memoryBytes()),
    check: () => (carry === null ? null : carry.compareWithFull(canonicalise(run.work, run.sourceTurn, run.boneRank).mesh)),
  });
}

/** Issue #1295: an operation the residual does not decide — a refinement insertion, or a step a plant takes unmeasured — carried so the state follows the working mesh. */
export function followSkinning(run: Run, phase: SkinningInspection['phase']): void {
  if (run.skinning === null || run.skinning.carry === null || run.skinning.unmeasured !== null) return;
  settleSkinning(run, true, phase, run.skinning.carry.trial(run.work.triangles));
}

/**
 * Issue #1295: the residual's admission — what the source itself reads under the declared envelope, before any step.
 * Null when no step reads a residual (the field left out, `null`, or a bound declared absent). A source the
 * measurement refuses — a deform key that moves vertices outside skinning, a bone the envelope does not declare, an
 * envelope bone the source does not bind, shares that do not close, a vertex off its UV, one mesh weighted and not the
 * other — is refused here, `invalid-input` with the measurement's code and words; what it cannot measure (both meshes
 * unweighted, fewer art samples than the floor) is kept as the reading every step is then blocked by.
 */
export function admitSkinning(input: MeshReductionInput, rasters: ArtRasters, readContract: SkinningReaders['contract']): { input: SkinningResidualInput; args: Omit<SkinningMeasureArgs, 'candidate'>; unmeasured: CarryReading | null } | null {
  const declared = input.targets.skinning;
  if (declared === undefined || declared === null || declared.maxResidual === null) return null;
  const skinning = skinningInputOf(input);
  const args: Omit<SkinningMeasureArgs, 'candidate'> = {
    attachment: input.attachment,
    frame: input.art.frame,
    artBits: rasters.artBits(),
    maskWidth: input.art.mask.width,
    maskHeight: input.art.mask.height,
    minArtSamples: input.minArtSamples,
    threshold: input.art.threshold,
    skinning,
  };
  const contract = readContract({ ...args, candidate: input.source });
  if (!('state' in contract) || contract.state === 'measured') return { input: skinning, args, unmeasured: null };
  if (contract.state === 'refused') {
    const code = contract.reason.slice(0, contract.reason.indexOf(':'));
    throw new Stop('invalid-input', code, contract.reason.slice(code.length + 2));
  }
  return { input: skinning, args, unmeasured: { state: 'not-measurable', reason: contract.reason } };
}

/** Issue #1295: the run's residual — the carried state over the working mesh as the reduction starts, or what stands in for it. */
export function skinningRunOf(run: Run, admitted: ReturnType<typeof admitSkinning>, readers: SkinningReaders): SkinningRun | null {
  if (admitted === null) return null;
  const bound = admitted.input.maxResidual!;
  const base = { bound, input: admitted.input, args: admitted.args };
  if (admitted.unmeasured !== null) return { ...base, carry: null, unmeasured: admitted.unmeasured };
  const plant = run.hooks?.plant;
  if (plant === 'full-recompute') {
    const reading = readers.residual({ ...admitted.args, candidate: run.input.source });
    if (reading.state === 'refused') {
      const code = reading.reason.slice(0, reading.reason.indexOf(':'));
      throw new Stop('invalid-input', code, reading.reason.slice(code.length + 2));
    }
    return { ...base, carry: null, unmeasured: null };
  }
  const carryPlant: CarryPlant | null = plant === 'stale-carrier' || plant === 'lost-maximum' || plant === 'no-rollback' || plant === 'previous-candidate' ? plant : null;
  const carry = readers.createCarry(
    run.who,
    { pos: run.work.pos, uv: run.work.uv, weights: run.work.weights! },
    run.work.nSource,
    run.work.triangles,
    run.input.source,
    admitted.input.envelope,
    admitted.args.artBits,
    admitted.args.maskWidth,
    admitted.args.maskHeight,
    run.input.art.frame,
    carryPlant,
  );
  return { ...base, carry, unmeasured: null };
}

/** Issue #1295: the residual's verdict on the mesh the removals start from — the refinement's outcome — as a refusal name, or null. */
export function skinningStart(run: Run, canonical: () => SourceMesh, residual: SkinningReaders['residual']): string | null {
  const sk = run.skinning!;
  let reading: CarryReading;
  if (sk.unmeasured !== null) reading = sk.unmeasured;
  else if (sk.carry !== null) reading = sk.carry.reading();
  else {
    const r = residual({ ...sk.args, candidate: canonical() });
    reading = r.state === 'measured' ? { state: 'measured', value: r.value } : { state: r.state, reason: r.reason };
  }
  return skinningVeto(sk, reading);
}
