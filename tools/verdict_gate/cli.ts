import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildRecipes } from '../core_gate.ts';
import { HashesInputError, readRecipes, treeRecipes, TREE_ROOT, type Recipe } from '../emit_hashes.ts';
import { readKeepWork, WorkDirectory } from '../work_dir.ts';
import { verdictLines } from './report.ts';
import { verdictRows } from './rows.ts';
import { VerdictInputError } from './types.ts';

function parseFlags(args: readonly string[], known: readonly string[]): Map<string, string> {
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!known.includes(arg)) throw new VerdictInputError(`unknown argument ${arg}; this command takes ${known.join(', ')}`);
    const value = args[i + 1];
    if (value === undefined || value.startsWith('--')) throw new VerdictInputError(`${arg} needs a value`);
    if (flags.has(arg)) throw new VerdictInputError(`${arg} given twice`);
    flags.set(arg, value);
    i++;
  }
  return flags;
}

/** The command; returns the exit code. */
export function verdictMain(
  argv: readonly string[],
  print: (line: string) => void = console.log,
  warn: (line: string) => void = console.error,
): number {
  const scope = new WorkDirectory('verdict_gate');
  try {
    const { argv: args, keep } = readKeepWork(argv, [], (m) => new VerdictInputError(m));
    const flags = parseFlags(args, ['--recipes', '--root', '--work']);
    const root = resolve(flags.get('--root') ?? TREE_ROOT);
    if (!existsSync(root) || !statSync(root).isDirectory()) throw new VerdictInputError(`--root ${root} is not a directory`);
    const named = flags.get('--recipes');
    const recipes: Recipe[] = named === undefined ? treeRecipes(root, warn) : readRecipes(named);
    if (recipes.length === 0) throw new VerdictInputError('no recipes to run');
    const workFlag = flags.get('--work');
    const work = scope.open(workFlag, keep, 'rigc-verdict-gate-', (m) => new VerdictInputError(m));
    warn(`verdict_gate: ${recipes.length} recipe(s), work directory ${work}`);
    const verdict = verdictLines(verdictRows(buildRecipes(recipes, work, root, warn)));
    for (const line of verdict.lines) print(line);
    return verdict.empty ? 2 : !verdict.ok ? 1 : verdict.refusedByCore > 0 ? 3 : 0;
  } catch (err) {
    if (err instanceof VerdictInputError || err instanceof HashesInputError) {
      warn(`verdict_gate: ${err.message}`);
      return 2;
    }
    throw err;
  } finally {
    scope.close(warn);
  }
}
