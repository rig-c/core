/**
 * hull_ceiling — how much page area polygon packing could buy over a corpus,
 * measured before any packer is written (issue #1093).
 *
 *   bun tools/hull_ceiling.ts [--recipes <recipes.json>] [--root <dir>] [--work <dir> | --keep-work] [--json <out.json>]
 *
 * With no `--recipes`, the tree's own: `tools/emit_hashes.ts`'s `treeRecipes`
 * (every fetched editor export and every gallery rig — nineteen when
 * `examples/` is fetched), built exactly as `emit_hashes run` builds them
 * (`buildRecipes`). `--recipes` takes an `emit-hashes-recipes/1` or
 * `emit-hashes/1` document and `--root` resolves its stages, the way
 * `verdict_gate` takes them.
 *
 * `--json` is `hull-ceiling/2`. Exit codes: 0 every recipe measured; 1 a
 * recipe refused or unreadable; 2 a bad input by name. The wall time is
 * printed on stderr and nowhere else, so two runs print the same table.
 *
 * Implementation lives in acyclic sub-modules under `tools/hull_ceiling/`.
 */
export {
  CEILING_SPEC,
  CeilingInputError,
  type BuildMeasure,
  type CeilingRow,
  type ContourReader,
  type ConversionReading,
  type MeasureOptions,
  type PageMeasure,
  type RegionMeasure,
  type RegionResolver,
  type ResolvedBy,
} from './hull_ceiling/types.ts';
export { clipToRect, convexArea, regionWindow, silhouetteOf, traceContour, windowCounts } from './hull_ceiling/geometry.ts';
export { coveredOf, measureBuild, runtimeRegion, samplersOf } from './hull_ceiling/measure.ts';
export { ceilingRows, conversionReach, rowOf, withPackedTwin } from './hull_ceiling/rows.ts';
export { ceilingTable, ceilingText } from './hull_ceiling/report.ts';
import { ceilingMain } from './hull_ceiling/cli.ts';
export { ceilingMain };

if (import.meta.main) process.exit(ceilingMain(process.argv.slice(2)));
