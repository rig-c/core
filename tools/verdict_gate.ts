/**
 * verdict_gate — compares spine-core's and the model side's verdict lines over
 * built recipes (issues #1025, #1054).
 *
 * Checks `skeleton.json`, `skeleton.atlas`, and `skeleton.model.json` under
 * each built directory. Exit codes:
 *   0 — every compared line set and fact family matched
 *   1 — at least one difference was reported
 *   2 — nothing compared or invalid input (`VerdictInputError` / `HashesInputError`)
 *   3 — identical except for documented `CoreInputError` refusals by name
 */
import { verdictMain } from './verdict_gate/cli.ts';

export { sumPosedTallies } from './verdict_gate/ask.ts';
export { verdictMain } from './verdict_gate/cli.ts';
export { documentDurations, documentRig, modelGivenOf, modelGivenOfBuild } from './verdict_gate/inputs.ts';
export { codeLines, coreRefusalOf, DOCUMENTED_CORE_REFUSALS, documentedCoreRefusal } from './verdict_gate/refusals.ts';
export { verdictLines } from './verdict_gate/report.ts';
export { verdictRow, verdictRows } from './verdict_gate/rows.ts';
export {
  askedAnimations, factSpellings, modelFactSet, walkSpelling, wholeFamilyReading, type FactSet,
} from './verdict_gate/spellings.ts';
export {
  CUT_4C1_FAMILIES, CUT_4C5_FAMILIES, FACT_CUTS, FAMILIES_BY_CUT, POSED_FACT_FAMILIES,
  STEPPED_FACT_FAMILIES, VERDICT_PROFILES, VerdictInputError,
  type Cut4c1Family, type Cut4c5Family, type FactCut, type FactFamily, type FamilyTally,
  type PosedFactFamily, type PosedFactTally, type QuestionFamily, type SteppedFactFamily,
  type VerdictCell, type VerdictRow,
} from './verdict_gate/types.ts';
export {
  compareCut4c5Facts, compareFactFamilies, compareFacts, comparePosedFacts, compareSteppedPoses,
} from './verdict_gate/walk.ts';

if (import.meta.main) process.exit(verdictMain(process.argv.slice(2)));
