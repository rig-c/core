/**
 * render_hashes — every render of every build in every corpus hashed, and two
 * such documents compared across commits (issue #965, step 3a of issue #380).
 *
 *   bun tools/render_hashes.ts run --recipes <recipes.json> --out <hashes.json>
 *                                  [--work <dir> | --keep-work] [--root <dir>]
 *   bun tools/render_hashes.ts compare <a.json> <b.json>
 *   bun tools/render_hashes.ts base [--check] [--file <hashes.json>]
 *                                   [--work <dir> | --keep-work] [--root <dir>]
 *
 * ## base
 *
 * `tools/render_hashes.base.json` holds the gallery rows' PNG pixel hashes
 * only (framing left out) so cross-machine libm/deflate differences do not turn
 * the tracked base stale. Regenerate with `bun tools/render_hashes.ts base`.
 *
 * Exit codes throughout: 0 done (or IDENTICAL, or CURRENT), 1 DIFF (or STALE),
 * 2 a bad input by name.
 *
 * Implementation lives in acyclic sub-modules under `tools/render_hashes/`.
 */
export {
  RENDER_BASE_COMMAND,
  RENDER_BASE_FILE,
  RENDER_COMMAND,
  RENDER_HASHES_SPEC,
  type Framing,
  type PixelHash,
  type RenderFile,
  type RenderHashesDocument,
  type RenderRow,
} from './render_hashes/types.ts';
export { pixelHash, pixelsOnly, renderHashesText } from './render_hashes/format.ts';
export { filesUnder, renderRow, renderRows } from './render_hashes/run.ts';
export {
  compareRenderHashes,
  readRenderHashes,
  recipesFrom,
  renderBaseVerdict,
  renderComparisonLines,
  type RenderComparison,
} from './render_hashes/compare.ts';
import { RENDER_HASHES_USAGE, renderHashesMain } from './render_hashes/cli.ts';
export { RENDER_HASHES_USAGE, renderHashesMain };

if (import.meta.main) process.exit(renderHashesMain(process.argv.slice(2)));
