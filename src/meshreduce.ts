import { MeshReductionError } from './mesh/geometry.ts';
import { lineDeviationRows, measureMeshQualityStep, measureMeshQualityWith, validateLines, validateMotionAmplitude } from './meshquality.ts';
import type { MeshReductionInput } from './meshquality/contract/inputs.ts';
import { artRastersOf, stepRastersOf, type ArtRasters, type StepRasters } from './meshrasters.ts';
import { validateReduction } from './meshreduce/admission.ts';
import type { ReductionReaders } from './meshreduce/measure.ts';
import { reduceValidated } from './meshreduce/operation.ts';
import { Stop, nameOf, type AttemptObserver, type EdgeSetAudit, type FloorAudit, type MeshReductionResult, type ReductionPlant, type SkinningHooks } from './meshreduce/state.ts';
import { SkinningCarry, skinningContract, skinningResidual, validateReductionSkinning } from './meshskinning.ts';

export type {
  AmplitudePlant,
  AttemptObserver,
  AttemptRecord,
  DeformKeyRef,
  EdgeSetAudit,
  FloorAudit,
  KeptPlant,
  LinePlant,
  MeshReductionResult,
  OrderPlant,
  ReducedMesh,
  ReductionPlant,
  RefinementPlant,
  RemappedDeformKey,
  ReplayPlant,
  RetriangulationPlant,
  SkinningHooks,
  SkinningInspection,
  SkinningVetoPlant,
} from './meshreduce/state.ts';

function refuse(code: string, message: string): never {
  throw new MeshReductionError(code, message);
}

/** The entry supplies the shared quality and skinning readers to the reduction stages. */
function reductionReaders(): ReductionReaders {
  return {
    quality: (input, rasters, steps) => steps === null ? measureMeshQualityWith(input, rasters) : measureMeshQualityStep(input, steps),
    lineDeviationRows,
    skinning: {
      contract: skinningContract,
      residual: skinningResidual,
      createCarry: (...args) => {
        try {
          return new SkinningCarry(...args);
        } catch (err) {
          if (err instanceof MeshReductionError && err.code === 'COMPARE_UV_CARRIER_NOT_UNIQUE') throw new Stop('invalid-input', 'SKINNING_UV_CARRIER_NOT_UNIQUE', err.message);
          throw err;
        }
      },
    },
  };
}

/**
 * Reduce one mesh towards the caller's targets, refining it first where a
 * region asks for density — §1, §5 and §6 of docs/MESH_REDUCTION.md, geometry
 * only. Throws a `MeshReductionError` for a malformed input (a missing or
 * out-of-range field, a threshold, a mask or a UV out of range); reports
 * everything else, with exactly one `Termination`:
 *
 * - `invalid-input`: the source fails its own art bounds
 *   (`REDUCE_SOURCE_FAILS_ITS_ART_BOUNDS`, `sourceBounds` only — correction 3),
 *   a region is refused (`REGION_*`), full coverage is asked of a source that
 *   leaves an art island untouched (`REDUCE_ISLAND_UNREACHED`), or an inserted
 *   vertex's protected influences cannot be written
 *   (`REDUCE_PROTECTED_INFLUENCES_OVER_CAP`, `REDUCE_PROTECTED_INFLUENCE_BELOW_GRID`);
 * - `unsupported-topology`: the source is not one loop
 *   (`REDUCE_SOURCE_NOT_ONE_LOOP`) or a deform key cannot be carried
 *   (`REDUCE_DEFORM_INDEXED`);
 * - `budget-exhausted`: `budget.maxCandidates` steps were tried — the result is
 *   returned when it meets every required bound, and none is when it does not;
 * - `no-further-valid-reduction`: a pass took no step, naming what blocked the
 *   last one. A local stop: nothing here says the result is the smallest.
 * - `replayed-to-accepted-step`: the input's `stopAfterAccepted` was reached —
 *   the mesh is the one the same call without it held after that many accepted
 *   steps, byte for byte (issue #1268). Never reported as an exhausted budget; a
 *   stop the run does not reach leaves the run's own termination, which then
 *   carries `stopAfterAccepted: { requested, acceptedSteps }`.
 */
export function reduceMesh(input: MeshReductionInput): MeshReductionResult {
  validateReduction(input, { refuse, validateLines, validateMotionAmplitude, validateReductionSkinning });
  const rasters = artRastersOf(input.art);
  return reduceValidated(reductionReaders(), refuse, input, rasters, stepRastersOf(rasters));
}

/**
 * `reduceMesh` over art rasters the caller made (`artRastersOf`,
 * `src/meshrasters.ts`) — the result is `reduceMesh`'s for the same input, byte
 * for byte, and every measurement of the call reads the one object, so its
 * `tally` is the count of what the call computed. Rasters taken from another
 * art are refused at admission (`REDUCE_ART_RASTERS_MISMATCH`). Each step is
 * measured through `steps` (`stepRastersOf(rasters)` unless given), carried
 * from the last measurement (issue #1246); `null` measures every step in full,
 * which is the path the carried one is held equal to. Step rasters made over
 * another rasters object are refused by the same code.
 *
 * Internal: it is on `rig-c/mesh` only because that entry re-exports this
 * module with `export *`, and a symbol that is merely exported is not promised
 * (RELEASING.md, *The import surface*).
 */
export function reduceMeshWith(
  input: MeshReductionInput,
  rasters: ArtRasters,
  steps: StepRasters | null = stepRastersOf(rasters),
  plant: ReductionPlant | null = null,
  observe: AttemptObserver | null = null,
  skinning: SkinningHooks | null = null,
  edgeAudit: EdgeSetAudit | null = null,
  floorAudit: FloorAudit | null = null,
): MeshReductionResult {
  validateReduction(input, { refuse, validateLines, validateMotionAmplitude, validateReductionSkinning }, plant);
  if (steps !== null && steps.rasters !== rasters) {
    refuse('REDUCE_ART_RASTERS_MISMATCH', `attachment ${nameOf(input.attachment)}: the step rasters were made over another rasters object; required step rasters made over the rasters passed beside them (stepRastersOf(rasters))`);
  }
  return reduceValidated(reductionReaders(), refuse, input, rasters, steps, plant, observe, skinning, edgeAudit, floorAudit);
}
