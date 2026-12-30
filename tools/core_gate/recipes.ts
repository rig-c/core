import { join } from 'node:path';
import { runRecipes, type Recipe } from '../emit_hashes.ts';

/** One recipe built: its name, its `{{out}}` and the chain's exit codes. */
export interface BuiltRow {
  name: string;
  out: string;
  exits: Array<number | null>;
}

/** Every recipe built into `work` (`runRecipes`' layout), in name order. */
export function buildRecipes(recipes: readonly Recipe[], work: string, root: string, progress: (line: string) => void = () => {}): BuiltRow[] {
  const built = runRecipes(recipes, work, root, progress);
  const width = String(recipes.length).length;
  return built.recipes.map((r, i) => ({ name: r.name, out: join(work, String(i).padStart(width, '0'), 'out'), exits: r.exits }));
}

/** A failed or interrupted chain may still have written readable output. */
export function buildFailed(row: BuiltRow): boolean {
  return row.exits.length === 0 || row.exits.some((exit) => exit !== 0);
}
