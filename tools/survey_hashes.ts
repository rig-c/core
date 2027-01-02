/**
 * survey_hashes — the deform survey of every build in every corpus hashed, and
 * two such documents compared across commits (issue #969, step 3e of issue
 * #380).
 *
 *   bun tools/survey_hashes.ts run --recipes <recipes.json> --out <hashes.json>
 *                                  [--source auto|spine-core|model] [--work <dir> | --keep-work] [--root <dir>]
 *   bun tools/survey_hashes.ts compare <a.json> <b.json>
 *   bun tools/survey_hashes.ts hooks --recipes <recipes.json> [--work <dir> | --keep-work] [--root <dir>]
 *   bun tools/survey_hashes.ts structure --recipes <recipes.json> [--work <dir> | --keep-work] [--root <dir>]
 *
 * Exit codes throughout: 0 done (or IDENTICAL, or every hook or read exact), 1
 * DIFF (or a hook or read off), 2 a bad input by name.
 *
 * Implementation lives in acyclic sub-modules under `tools/survey_hashes/`.
 */
export {
  SURVEY_HASHES_SPEC,
  type HashedText,
  type HookTally,
  type SurveyComparison,
  type SurveyHash,
  type SurveyHashesDocument,
  type SurveyRow,
  type SurveySourceFlag,
} from './survey_hashes/types.ts';
export { canonicalJson, deformBlockOf } from './survey_hashes/format.ts';
export { compareSurveyHashes, readSurveyHashes, recipesFrom, surveyComparisonLines, surveyHashesText } from './survey_hashes/document.ts';
export { surveyRow, surveyRows } from './survey_hashes/run.ts';
export { HOOKS, hookCensus, hookLines, type Hook, type HookCensus } from './survey_hashes/hooks.ts';
export { STRUCTURE_RAW, STRUCTURE_READS, structureCensus, structureLines, type StructureCensus, type StructureRaw, type StructureRead } from './survey_hashes/structure.ts';
import { SURVEY_HASHES_USAGE, surveyHashesMain } from './survey_hashes/cli.ts';
export { SURVEY_HASHES_USAGE, surveyHashesMain };

if (import.meta.main) process.exit(surveyHashesMain(process.argv.slice(2)));
