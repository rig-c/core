/**
 * core_gate — the equivalence gate of issue #380 run over a corpus: every
 * recipe built through the CLI, its Spine build posed by spine-core and its
 * model document posed by rigc's own core, the two compared, and the census of
 * what the corpus reaches (issue #925, step 2a; the slots, issue #928; the
 * attachments' world vertices and the clipping polygons, issue #931).
 *
 *   bun tools/core_gate.ts [--recipes <recipes.json>] [--root <dir>] [--work <dir> | --keep-work] [--raw | --walk]
 *
 * `--raw` (issue #966) runs the corpus dumps under `pose_oracle.ts dump
 * --raw` — full doubles, both dumpers — and every `compare` at tolerance 0
 * in ulps: the census of last-bit gaps the grid hides. The verdict line is
 * prefixed `RAW`, each row's worst deltas are in ulps, and before it one
 * `RAW` line per block (`rawCensusLines`) counts the rows exact, off and
 * skipped, the worst distance and its row, then the stepped and per-skin
 * runs the same way.
 *
 * With no `--recipes`, the tree's own: `tools/emit_hashes.ts`'s `treeRecipes`
 * (every fetched editor export and every gallery rig — nineteen when
 * `examples/` is fetched), staged and built exactly as `emit_hashes run`
 * builds them (`runRecipes`), so the same rows are measured here and there.
 * `--recipes` takes an `emit-hashes-recipes/1` or `emit-hashes/1` document and
 * `--root` resolves its stages, which is how a private corpus is run: its
 * recipes live with it and only the printed figures leave it.
 *
 * The command lives in core_gate/cli.ts. The gate, stepped, walk, no-skin,
 * bounds and runtime modules document their comparison rules. The census
 * tables and reach reports consume the same rows as the verdict.
 *
 * Bad command input exits 2. A failed comparison or refusal exits 1.
 * The walk must compare a pose, the bounds pass must compare a box or
 * a pair of empty results, and every slider probe must agree.
 */
import { GateInputError, gateMain } from './core_gate/cli.ts';

export { GATE_OPTIONS, STEPPED_OPTIONS, UV_TOL, RAW_TOLERANCE, rawOptions } from './core_gate/options.ts';
export {
  STEPPED_CENSUS_FIELDS,
  type SteppedCensusField,
  type SteppedCensusRow,
  type SteppedRow,
  CENSUS_FIELDS,
  type CensusField,
  type CensusRow,
  SLOT_CENSUS_FIELDS,
  type SlotCensusField,
  type SlotCensusRow,
  ATTACHMENT_CENSUS_FIELDS,
  type AttachmentCensusField,
  type AttachmentCensusRow,
  CONSTRAINT_CENSUS_FIELDS,
  type ConstraintCensusField,
  type ConstraintCensusRow,
  PATH_CENSUS_FIELDS,
  type PathCensusField,
  type PathCensusRow,
  GATE_BLOCKS,
  type GateBlock,
  ANIMATION_CENSUS_FIELDS,
  REMAINDER_CENSUS_BLOCKS,
  type AnimationCensusField,
  type AnimationCensusRow,
  type AnimationVerdict,
  type GateVerdict,
  type BlockVerdict,
  type GateRow,
  type SkinRun,
  CLIPPED_CENSUS_FIELDS,
  type ClippedCensusRow,
  UV_CENSUS_FIELDS,
  type UvCensusRow,
} from './core_gate/schema.ts';
export { censusOf, slotCensusOf, animationCensusOf, attachmentCensusOf } from './core_gate/model-census.ts';
export { constraintCensusOf, steppedCensusOf, pathCensusOf } from './core_gate/constraint-census.ts';
export { clippedCensusOf, uvDrawnOf, uvCensusOf, isTrimmed } from './core_gate/drawing-census.ts';
export { steppedRun } from './core_gate/stepped.ts';
export { type BuiltRow, buildRecipes } from './core_gate/recipes.ts';
export { gateBuild, gateBuilt, gateRecipes } from './core_gate/gate.ts';
export {
  censusTable,
  slotCensusTable,
  animationCensusTable,
  attachmentCensusTable,
  constraintCensusTable,
  pathCensusTable,
  steppedCensusTable,
} from './core_gate/tables.ts';
export {
  animationReachLines,
  timelineKindLines,
  slotReachLines,
  attachmentReachLines,
  constraintReachLines,
  constraintKindLines,
  reachLines,
  pathReachLines,
  steppedReachLines,
  skinReachLines,
  clippedReachLines,
  uvReachLines,
} from './core_gate/reach.ts';
export { rawCensusLines, gateVerdict } from './core_gate/verdict.ts';
export {
  type WalkRow,
  walkBuild,
  walkPair,
  inactiveHistoryProbe,
  INACTIVE_HISTORY_PROBES,
  walkProbes,
  walkBuilt,
  walkLines,
} from './core_gate/walk.ts';
export {
  NOSKIN_PROBE_ATLAS,
  NOSKIN_PROBE_VARIANTS,
  type NoSkinVariant,
  noSkinProbeSkeleton,
  buildSpineSkeleton,
  noSkinProbeBuilds,
  noSkinWalkProbes,
} from './core_gate/no-skin-probes.ts';
export { NOSKIN_OPTIONS, noSkinClass, type NoSkinRow, noSkinRun, noSkinBuilt, noSkinLines } from './core_gate/no-skin.ts';
export { type BoundsRow, boundsRow, boundsOfTexts, boundsBuilt, boundsLines } from './core_gate/bounds.ts';
export { strictPoseDiff } from './core_gate/pose-cells.ts';
export { type RuntimeRow, missingSummary, runtimeRow, runtimeOfTexts, runtimeBuilt, runtimeLines } from './core_gate/runtime.ts';
export {
  type SliderPhysicsShape,
  sliderPhysicsPair,
  SLIDER_PHYSICS_PROBES,
  sliderPhysicsShape,
  sliderPhysicsWalkRows,
  sliderPhysicsSteppedLines,
} from './core_gate/slider-physics.ts';
export { GateInputError, gateMain };

if (import.meta.main) process.exit(gateMain(process.argv.slice(2)));
