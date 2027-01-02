/**
 * emit_hashes — every build in every corpus hashed, and two such hash documents
 * compared across commits (issue #914, step 1a of issue #380).
 *
 *   bun tools/emit_hashes.ts recipes --out <recipes.json>
 *   bun tools/emit_hashes.ts run --recipes <recipes.json> --out <hashes.json>
 *                                [--work <dir> | --keep-work] [--root <dir>]
 *   bun tools/emit_hashes.ts compare <a.json> <b.json>
 *   bun tools/emit_hashes.ts base [--check] [--file <hashes.json>]
 *                                 [--work <dir> | --keep-work] [--root <dir>]
 *
 * Exit codes throughout: 0 done (or IDENTICAL, or CURRENT), 1 DIFF (or STALE),
 * 2 a bad input by name.
 *
 * Implementation lives in acyclic sub-modules under `tools/emit_hashes/`.
 */
export {
  BASE_COMMAND,
  BASE_FILE,
  HASHES_SPEC,
  HashesInputError,
  RECIPES_SPEC,
  TREE_ROOT,
  type HashedFile,
  type HashedRecipe,
  type HashesDocument,
  type Recipe,
  type RecipesDocument,
  type StageEntry,
} from './emit_hashes/types.ts';
export { readRecipes, recipesOfValue, recipesText } from './emit_hashes/recipes.ts';
export { hashesText, runRecipe, runRecipes, spineFilesOnly } from './emit_hashes/run.ts';
export {
  baseVerdict,
  compareHashes,
  comparisonLines,
  readHashes,
  type BaseVerdict,
  type HashesComparison,
  type RecipeDifference,
} from './emit_hashes/compare.ts';
export { galleryRecipe, galleryRecipes, treeRecipes } from './emit_hashes/tree.ts';
import { hashesMain } from './emit_hashes/cli.ts';
export { hashesMain };

if (import.meta.main) process.exit(hashesMain(process.argv.slice(2)));
