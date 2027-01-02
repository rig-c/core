/**
 * pack_anchor — where a `polygon` pack's candidates may put a cell, measured
 * over a corpus (`FOOTPRINT_ANCHORS` and `POLYGON_CANDIDATE_RULES`, issue #1104).
 *
 *   bun tools/pack_anchor.ts [--recipes <recipes.json>] [--root <dir>] [--regions <set.json>]…
 *                            [--seeds <n,n,…>] [--padding <n>] [--page-size <n>] [--work <dir> | --keep-work] [--json <out.json>]
 *                            [--trace-regions <tolerance>]
 *
 * Exit codes: 0 at least one set measured; 2 no set measured, or a bad input
 * by name. The wall time is printed on stderr only.
 *
 * Implementation lives in acyclic sub-modules under `tools/pack_anchor/`.
 */
export {
  ANCHOR_COLUMNS,
  AnchorInputError,
  PACK_ANCHOR_SPEC,
  type AnchorColumn,
  type AnchorRow,
  type EdgeRow,
  type PageSet,
  type SearchCost,
  type TracedPack,
  type TracedRow,
} from './pack_anchor/types.ts';
export { inputsOfBuild, readRegionSet } from './pack_anchor/inputs.ts';
export { anchorRow, measuredRow, tracedInputs, tracedPack, tracedRow } from './pack_anchor/measure.ts';
export { anchorTable, anchorText, tracedTable } from './pack_anchor/report.ts';
import { anchorMain, recipeRows } from './pack_anchor/cli.ts';
export { anchorMain, recipeRows };

if (import.meta.main) process.exit(anchorMain(process.argv.slice(2)));
