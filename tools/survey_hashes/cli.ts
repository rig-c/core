/**
 * CLI entrypoint for `tools/survey_hashes.ts`.
 */
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { MODEL_DOCUMENT_FILE } from '../../src/model.ts';
import { HashesInputError, runRecipe, TREE_ROOT } from '../emit_hashes.ts';
import { readKeepWork, WorkDirectory } from '../work_dir.ts';
import { compareSurveyHashes, readSurveyHashes, recipesFrom, surveyComparisonLines, surveyHashesText } from './document.ts';
import { byCodeUnit } from './format.ts';
import { hookCensus, hookLines, HOOKS } from './hooks.ts';
import { surveyRows } from './run.ts';
import { STRUCTURE_READS, structureCensus, structureLines } from './structure.ts';
import { SOURCES } from './types.ts';

export const SURVEY_HASHES_USAGE = [
  'usage:',
  '  bun tools/survey_hashes.ts run --recipes <recipes.json> --out <hashes.json> [--source auto|spine-core|model] [--work <dir> | --keep-work] [--root <dir>]',
  '  bun tools/survey_hashes.ts compare <a.json> <b.json>',
  '  bun tools/survey_hashes.ts hooks --recipes <recipes.json> [--work <dir> | --keep-work] [--root <dir>]',
  '  bun tools/survey_hashes.ts structure --recipes <recipes.json> [--work <dir> | --keep-work] [--root <dir>]',
  '  (a work directory made without --work is removed when the command ends; --keep-work keeps it and names it)',
  '  (the tree\'s 19 recipes: bun tools/emit_hashes.ts recipes --out <recipes.json>)',
].join('\n');

function parseFlags(args: readonly string[], known: readonly string[]): { positional: string[]; flags: Map<string, string> } {
  const positional: string[] = [];
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    if (!known.includes(arg)) throw new HashesInputError(`unknown flag ${arg}; this command takes ${known.join(', ') || 'no flag'}`);
    const value = args[i + 1];
    if (value === undefined || value.startsWith('--')) throw new HashesInputError(`${arg} needs a value`);
    if (flags.has(arg)) throw new HashesInputError(`${arg} given twice`);
    flags.set(arg, value);
    i++;
  }
  return { positional, flags };
}

/** The command; returns the exit code. */
export function surveyHashesMain(argv: readonly string[], print: (line: string) => void = console.log, warn: (line: string) => void = console.error): number {
  const [command, ...args] = argv;
  const scope = new WorkDirectory('survey_hashes');
  try {
    // `--keep-work` is read only where a work directory is made; elsewhere the parser refuses it as unknown.
    const { argv: rest, keep } = command === 'run' || command === 'structure' || command === 'hooks' ? readKeepWork(args, [], (m) => new HashesInputError(m)) : { argv: args, keep: false };
    const freshWork = (named: string | undefined): string => scope.open(named, keep, 'rigc-survey-hashes-', (m) => new HashesInputError(m));
    if (command === 'run') {
      const { positional, flags } = parseFlags(rest, ['--recipes', '--out', '--source', '--work', '--root']);
      if (positional.length > 0) throw new HashesInputError(`run takes no path, got ${positional.join(' ')}`);
      const recipesPath = flags.get('--recipes');
      const out = flags.get('--out');
      if (recipesPath === undefined) throw new HashesInputError('run: --recipes <recipes.json> is required');
      if (out === undefined) throw new HashesInputError('run: --out <hashes.json> is required');
      const asked = flags.get('--source') ?? 'auto';
      const source = SOURCES.find((s) => s === asked);
      if (source === undefined) throw new HashesInputError(`--source ${JSON.stringify(asked)} is none of ${SOURCES.join(', ')}`);
      const root = resolve(flags.get('--root') ?? TREE_ROOT);
      if (!existsSync(root) || !statSync(root).isDirectory()) throw new HashesInputError(`--root ${root} is not a directory`);
      const recipes = recipesFrom(recipesPath);
      const unstaged = recipes.flatMap((r) => r.stage.filter((e) => !existsSync(resolve(root, e.from))).map((e) => `recipe ${JSON.stringify(r.name)} stages ${JSON.stringify(e.from)}, and nothing is at ${resolve(root, e.from)}`));
      if (unstaged.length > 0) throw new HashesInputError(`${unstaged.length} input(s) missing before anything ran: ${unstaged.join('; ')}`);
      const work = freshWork(flags.get('--work'));
      warn(`survey_hashes: ${recipes.length} recipe(s), source ${source}, work directory ${work}`);
      const started = performance.now();
      const doc = surveyRows(recipes, work, root, source, print);
      writeFileSync(out, surveyHashesText(doc));
      const surveyed = doc.recipes.filter((r) => r.survey !== null).length;
      print(`survey_hashes: ${doc.recipes.length} recipe(s), ${surveyed} surveyed, ${doc.recipes.length - surveyed} refused → ${out}`);
      warn(`survey_hashes: wall time ${((performance.now() - started) / 1000).toFixed(1)} s`);
      return 0;
    }
    if (command === 'structure') {
      const { positional, flags } = parseFlags(rest, ['--recipes', '--work', '--root']);
      if (positional.length > 0) throw new HashesInputError(`structure takes no path, got ${positional.join(' ')}`);
      const recipesPath = flags.get('--recipes');
      if (recipesPath === undefined) throw new HashesInputError('structure: --recipes <recipes.json> is required');
      const root = resolve(flags.get('--root') ?? TREE_ROOT);
      if (!existsSync(root) || !statSync(root).isDirectory()) throw new HashesInputError(`--root ${root} is not a directory`);
      const recipes = [...recipesFrom(recipesPath)].sort((a, b) => byCodeUnit(a.name, b.name));
      const work = freshWork(flags.get('--work'));
      warn(`survey_hashes structure: ${recipes.length} recipe(s), work directory ${work}`);
      const width = String(recipes.length).length;
      const rows = recipes.map((recipe, i) => {
        const dir = join(work, String(i).padStart(width, '0'));
        const built = runRecipe(recipe, dir, root);
        const out = join(dir, 'out');
        const modelPath = join(out, MODEL_DOCUMENT_FILE);
        const green = built.exits.length === recipe.commands.length && built.exits.every((e) => e === 0) && existsSync(modelPath);
        const census = green ? structureCensus({ skeletonText: readFileSync(join(out, 'skeleton.json'), 'utf8'), atlasText: readFileSync(join(out, 'skeleton.atlas'), 'utf8'), modelText: readFileSync(modelPath, 'utf8') }) : null;
        const reads = census === null ? 0 : STRUCTURE_READS.reduce((n, k) => n + census.reads[k].calls, 0);
        print(`  ${census === null ? 'not built' : `${reads} read(s)`}  ${recipe.name}`);
        return { name: recipe.name, census };
      });
      const verdict = structureLines(rows);
      for (const line of verdict.lines) print(line);
      return verdict.exact ? 0 : 1;
    }
    if (command === 'hooks') {
      const { positional, flags } = parseFlags(rest, ['--recipes', '--work', '--root']);
      if (positional.length > 0) throw new HashesInputError(`hooks takes no path, got ${positional.join(' ')}`);
      const recipesPath = flags.get('--recipes');
      if (recipesPath === undefined) throw new HashesInputError('hooks: --recipes <recipes.json> is required');
      const root = resolve(flags.get('--root') ?? TREE_ROOT);
      if (!existsSync(root) || !statSync(root).isDirectory()) throw new HashesInputError(`--root ${root} is not a directory`);
      const recipes = [...recipesFrom(recipesPath)].sort((a, b) => byCodeUnit(a.name, b.name));
      const work = freshWork(flags.get('--work'));
      warn(`survey_hashes hooks: ${recipes.length} recipe(s), work directory ${work}`);
      const width = String(recipes.length).length;
      const rows = recipes.map((recipe, i) => {
        const dir = join(work, String(i).padStart(width, '0'));
        const built = runRecipe(recipe, dir, root);
        const out = join(dir, 'out');
        const modelPath = join(out, MODEL_DOCUMENT_FILE);
        const green = built.exits.length === recipe.commands.length && built.exits.every((e) => e === 0) && existsSync(modelPath);
        const census = green ? hookCensus({ skeletonText: readFileSync(join(out, 'skeleton.json'), 'utf8'), atlasText: readFileSync(join(out, 'skeleton.atlas'), 'utf8'), modelText: readFileSync(modelPath, 'utf8') }) : null;
        const calls = census === null ? 0 : HOOKS.reduce((n, h) => n + census.hooks[h].calls, 0);
        print(`  ${census === null ? 'not built' : `${calls} call(s)`}  ${recipe.name}`);
        return { name: recipe.name, census };
      });
      const verdict = hookLines(rows);
      for (const line of verdict.lines) print(line);
      return verdict.exact ? 0 : 1;
    }
    if (command === 'compare') {
      const { positional } = parseFlags(rest, []);
      if (positional.length !== 2) throw new HashesInputError(`compare: expected <a.json> <b.json>, got ${positional.length} path(s)`);
      const c = compareSurveyHashes(readSurveyHashes(positional[0]), readSurveyHashes(positional[1]));
      print(`survey_hashes compare A=${positional[0]} B=${positional[1]}`);
      for (const line of surveyComparisonLines(c)) print(line);
      return c.identical ? 0 : 1;
    }
    throw new HashesInputError(command === undefined ? 'no command' : `unknown command ${JSON.stringify(command)}`);
  } catch (err) {
    if (err instanceof HashesInputError) {
      warn(`survey_hashes: ${err.message}`);
      if (err.message.startsWith('no command') || err.message.startsWith('unknown command')) warn(SURVEY_HASHES_USAGE);
      return 2;
    }
    throw err;
  } finally {
    scope.close(warn);
  }
}
