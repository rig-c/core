/**
 * CLI entrypoint for `tools/hull_ceiling.ts`.
 */
import { existsSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HashesInputError, readRecipes, treeRecipes, TREE_ROOT, type Recipe } from '../emit_hashes.ts';
import { readKeepWork, WorkDirectory } from '../work_dir.ts';
import { ceilingTable, ceilingText } from './report.ts';
import { ceilingRows } from './rows.ts';
import { CeilingInputError } from './types.ts';

function parseFlags(args: readonly string[], known: readonly string[]): Map<string, string> {
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!known.includes(arg)) throw new CeilingInputError(`unknown argument ${arg}; this command takes ${known.join(', ')}`);
    const value = args[i + 1];
    if (value === undefined || value.startsWith('--')) throw new CeilingInputError(`${arg} needs a value`);
    if (flags.has(arg)) throw new CeilingInputError(`${arg} given twice`);
    flags.set(arg, value);
    i++;
  }
  return flags;
}

/** The command; returns the exit code. */
export function ceilingMain(argv: readonly string[], print: (line: string) => void = console.log, warn: (line: string) => void = console.error): number {
  const scope = new WorkDirectory('hull_ceiling');
  try {
    const { argv: args, keep } = readKeepWork(argv, [], (m) => new CeilingInputError(m));
    const flags = parseFlags(args, ['--recipes', '--root', '--work', '--json']);
    const root = resolve(flags.get('--root') ?? TREE_ROOT);
    if (!existsSync(root) || !statSync(root).isDirectory()) throw new CeilingInputError(`--root ${root} is not a directory`);
    const named = flags.get('--recipes');
    const recipes: Recipe[] = named === undefined ? treeRecipes(root, warn) : readRecipes(named);
    if (recipes.length === 0) throw new CeilingInputError('no recipes to run');
    const workFlag = flags.get('--work');
    const work = scope.open(workFlag, keep, 'rigc-hull-ceiling-', (m) => new CeilingInputError(m));
    warn(`hull_ceiling: ${recipes.length} recipe(s), work directory ${work}`);
    const started = performance.now();
    const rows = ceilingRows(recipes, work, root, {}, warn);
    for (const line of ceilingTable(rows)) print(line);
    const json = flags.get('--json');
    if (json !== undefined) writeFileSync(json, ceilingText(rows));
    const refused = rows.filter((r) => r.refused !== null);
    for (const r of refused) warn(`hull_ceiling: ${r.name} REFUSED — ${r.refused}`);
    warn(`hull_ceiling: wall time ${((performance.now() - started) / 1000).toFixed(1)} s`);
    return refused.length > 0 ? 1 : 0;
  } catch (err) {
    if (err instanceof CeilingInputError || err instanceof HashesInputError) {
      warn(`hull_ceiling: ${err.message}`);
      return 2;
    }
    throw err;
  } finally {
    scope.close(warn);
  }
}
