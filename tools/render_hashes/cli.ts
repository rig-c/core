/**
 * CLI entrypoint for `tools/render_hashes.ts`.
 */
import { existsSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { galleryRecipes, HashesInputError, TREE_ROOT } from '../emit_hashes.ts';
import { readKeepWork, WorkDirectory } from '../work_dir.ts';
import { compareRenderHashes, readRenderHashes, recipesFrom, renderBaseVerdict, renderComparisonLines } from './compare.ts';
import { pixelsOnly, renderHashesText } from './format.ts';
import { renderRows } from './run.ts';
import { RENDER_BASE_COMMAND, RENDER_BASE_FILE } from './types.ts';

export const RENDER_HASHES_USAGE = [
  'usage:',
  '  bun tools/render_hashes.ts run --recipes <recipes.json> --out <hashes.json> [--work <dir> | --keep-work] [--root <dir>]',
  '  bun tools/render_hashes.ts compare <a.json> <b.json>',
  '  bun tools/render_hashes.ts base [--check] [--file <hashes.json>] [--work <dir> | --keep-work] [--root <dir>]',
  '  (a work directory made without --work is removed when the command ends; --keep-work keeps it and names it)',
  '  (the tree\'s 19 recipes: bun tools/emit_hashes.ts recipes --out <recipes.json>)',
].join('\n');

function parseFlags(args: readonly string[], known: readonly string[], switches: readonly string[] = []): { positional: string[]; flags: Map<string, string> } {
  const positional: string[] = [];
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    if (switches.includes(arg)) {
      if (flags.has(arg)) throw new HashesInputError(`${arg} given twice`);
      flags.set(arg, '');
      continue;
    }
    if (!known.includes(arg)) throw new HashesInputError(`unknown flag ${arg}; this command takes ${[...known, ...switches].join(', ') || 'no flag'}`);
    const value = args[i + 1];
    if (value === undefined || value.startsWith('--')) throw new HashesInputError(`${arg} needs a value`);
    if (flags.has(arg)) throw new HashesInputError(`${arg} given twice`);
    flags.set(arg, value);
    i++;
  }
  return { positional, flags };
}

function rootOf(flags: Map<string, string>): string {
  const root = resolve(flags.get('--root') ?? TREE_ROOT);
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new HashesInputError(`--root ${root} is not a directory`);
  return root;
}

/** The command; returns the exit code. */
export function renderHashesMain(argv: readonly string[], print: (line: string) => void = console.log, warn: (line: string) => void = console.error): number {
  const [command, ...args] = argv;
  const scope = new WorkDirectory('render_hashes');
  try {
    // `--keep-work` is read only where a work directory is made; elsewhere the parser refuses it as unknown.
    const { argv: rest, keep } = command === 'run' || command === 'base' ? readKeepWork(args, ['--check'], (m) => new HashesInputError(m)) : { argv: args, keep: false };
    if (command === 'run') {
      const { positional, flags } = parseFlags(rest, ['--recipes', '--out', '--work', '--root']);
      if (positional.length > 0) throw new HashesInputError(`run takes no path, got ${positional.join(' ')}`);
      const recipesPath = flags.get('--recipes');
      const out = flags.get('--out');
      if (recipesPath === undefined) throw new HashesInputError('run: --recipes <recipes.json> is required');
      if (out === undefined) throw new HashesInputError('run: --out <hashes.json> is required');
      const root = rootOf(flags);
      const recipes = recipesFrom(recipesPath);
      const unstaged = recipes.flatMap((r) =>
        r.stage.filter((e) => !existsSync(resolve(root, e.from))).map((e) => `recipe ${JSON.stringify(r.name)} stages ${JSON.stringify(e.from)}, and nothing is at ${resolve(root, e.from)}`),
      );
      if (unstaged.length > 0) throw new HashesInputError(`${unstaged.length} input(s) missing before anything ran: ${unstaged.join('; ')}`);
      const work = scope.open(flags.get('--work'), keep, 'rigc-render-hashes-', (m) => new HashesInputError(m));
      warn(`render_hashes: ${recipes.length} recipe(s), work directory ${work}`);
      const started = performance.now();
      const doc = renderRows(recipes, work, root, print);
      const seconds = (performance.now() - started) / 1000;
      writeFileSync(out, renderHashesText(doc));
      const green = doc.recipes.filter((r) => r.renderExit === 0).length;
      print(`render_hashes: ${doc.recipes.length} recipe(s), ${green} rendered, ${doc.recipes.length - green} refused → ${out}`);
      warn(`render_hashes: wall time ${seconds.toFixed(1)} s`);
      return 0;
    }
    if (command === 'base') {
      const { positional, flags } = parseFlags(rest, ['--file', '--work', '--root'], ['--check']);
      if (positional.length > 0) throw new HashesInputError(`base takes no path, got ${positional.join(' ')}`);
      const file = resolve(flags.get('--file') ?? join(TREE_ROOT, RENDER_BASE_FILE));
      const shown = flags.has('--file') ? file : RENDER_BASE_FILE;
      const root = rootOf(flags);
      const recipes = galleryRecipes(root, warn);
      const work = scope.open(flags.get('--work'), keep, 'rigc-render-hashes-base-', (m) => new HashesInputError(m));
      warn(`render_hashes: ${recipes.length} gallery recipe(s), work directory ${work}`);
      const started = performance.now();
      const doc = pixelsOnly(renderRows(recipes, work, root, print));
      warn(`render_hashes: wall time ${((performance.now() - started) / 1000).toFixed(1)} s`);
      if (flags.has('--check')) {
        const verdict = renderBaseVerdict(file, shown, doc, flags.has('--file') ? `${RENDER_BASE_COMMAND} --file ${file}` : RENDER_BASE_COMMAND);
        for (const line of verdict.lines) print(line);
        return verdict.current ? 0 : 1;
      }
      const refused = doc.recipes.filter((r) => r.renderExit !== 0);
      if (refused.length > 0) {
        throw new HashesInputError(
          `${refused.length} gallery row(s) did not render, and a base is a record of green renders — nothing written: ` +
            refused.map((r) => `${r.name} build exits ${JSON.stringify(r.exits)}, render exit ${String(r.renderExit)} (logs beside ${work}${scope.removalNote()})`).join('; '),
        );
      }
      writeFileSync(file, renderHashesText(doc));
      print(`render_hashes: base of ${doc.recipes.length} gallery recipe(s), ${doc.recipes.reduce((n, r) => n + r.files.length, 0)} file(s) → ${shown}`);
      return 0;
    }
    if (command === 'compare') {
      const { positional } = parseFlags(rest, []);
      if (positional.length !== 2) throw new HashesInputError(`compare: expected <a.json> <b.json>, got ${positional.length} path(s)`);
      const c = compareRenderHashes(readRenderHashes(positional[0]), readRenderHashes(positional[1]));
      print(`render_hashes compare A=${positional[0]} B=${positional[1]}`);
      for (const line of renderComparisonLines(c)) print(line);
      return c.identical ? 0 : 1;
    }
    throw new HashesInputError(command === undefined ? 'no command' : `unknown command ${JSON.stringify(command)}`);
  } catch (err) {
    if (err instanceof HashesInputError) {
      warn(`render_hashes: ${err.message}`);
      if (err.message.startsWith('no command') || err.message.startsWith('unknown command')) warn(RENDER_HASHES_USAGE);
      return 2;
    }
    throw err;
  } finally {
    scope.close(warn);
  }
}
