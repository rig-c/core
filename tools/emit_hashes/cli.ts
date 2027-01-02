/**
 * CLI entrypoint for `tools/emit_hashes.ts`.
 */
import { existsSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { readKeepWork, WorkDirectory } from '../work_dir.ts';
import { baseVerdict, compareHashes, comparisonLines, readHashes } from './compare.ts';
import { readRecipes, recipesText } from './recipes.ts';
import { hashesText, runRecipes, spineFilesOnly } from './run.ts';
import { galleryRecipes, treeRecipes } from './tree.ts';
import { BASE_COMMAND, BASE_FILE, HashesInputError, TREE_ROOT } from './types.ts';

const USAGE = [
  'usage:',
  '  bun tools/emit_hashes.ts recipes --out <recipes.json>',
  '  bun tools/emit_hashes.ts run --recipes <recipes.json> --out <hashes.json> [--work <dir> | --keep-work] [--root <dir>]',
  '  bun tools/emit_hashes.ts compare <a.json> <b.json>',
  '  bun tools/emit_hashes.ts base [--check] [--file <hashes.json>] [--work <dir> | --keep-work] [--root <dir>]',
  '  (a work directory made without --work is removed when the command ends; --keep-work keeps it and names it)',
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
    if (!known.includes(arg)) throw new HashesInputError(`unknown flag ${arg}; this command takes ${[...known, ...switches].join(', ')}`);
    const value = args[i + 1];
    if (value === undefined || value.startsWith('--')) throw new HashesInputError(`${arg} needs a value`);
    if (flags.has(arg)) throw new HashesInputError(`${arg} given twice`);
    flags.set(arg, value);
    i++;
  }
  return { positional, flags };
}

/** The command; returns the exit code. */
export function hashesMain(argv: readonly string[], print: (line: string) => void = console.log, warn: (line: string) => void = console.error): number {
  const [command, ...args] = argv;
  const scope = new WorkDirectory('emit_hashes');
  try {
    // `--keep-work` is read only where a work directory is made; elsewhere the parser refuses it as unknown.
    const { argv: rest, keep } = command === 'run' || command === 'base' ? readKeepWork(args, ['--check'], (m) => new HashesInputError(m)) : { argv: args, keep: false };
    if (command === 'recipes') {
      const { positional, flags } = parseFlags(rest, ['--out']);
      if (positional.length > 0) throw new HashesInputError(`recipes takes no path, got ${positional.join(' ')}`);
      const out = flags.get('--out');
      if (out === undefined) throw new HashesInputError('recipes: --out <recipes.json> is required');
      const recipes = treeRecipes(TREE_ROOT, warn);
      writeFileSync(out, recipesText(recipes));
      print(`emit_hashes: ${recipes.length} recipe(s) from ${TREE_ROOT} → ${out}`);
      return 0;
    }
    if (command === 'run') {
      const { positional, flags } = parseFlags(rest, ['--recipes', '--out', '--work', '--root']);
      if (positional.length > 0) throw new HashesInputError(`run takes no path, got ${positional.join(' ')}`);
      const recipesPath = flags.get('--recipes');
      const out = flags.get('--out');
      if (recipesPath === undefined) throw new HashesInputError('run: --recipes <recipes.json> is required');
      if (out === undefined) throw new HashesInputError('run: --out <hashes.json> is required');
      const root = resolve(flags.get('--root') ?? TREE_ROOT);
      if (!existsSync(root) || !statSync(root).isDirectory()) throw new HashesInputError(`--root ${root} is not a directory`);
      const recipes = readRecipes(recipesPath);
      const unstaged = recipes.flatMap((r) =>
        r.stage.filter((e) => !existsSync(isAbsolute(e.from) ? e.from : join(root, e.from))).map((e) => `recipe ${JSON.stringify(r.name)} stages ${JSON.stringify(e.from)}, and nothing is at ${isAbsolute(e.from) ? e.from : join(root, e.from)}`),
      );
      if (unstaged.length > 0) throw new HashesInputError(`${unstaged.length} input(s) missing before anything ran: ${unstaged.join('; ')}`);
      const work = scope.open(flags.get('--work'), keep, 'rigc-emit-hashes-', (m) => new HashesInputError(m));
      warn(`emit_hashes: ${recipes.length} recipe(s), work directory ${work}`);
      const started = performance.now();
      const doc = runRecipes(recipes, work, root, print);
      const seconds = (performance.now() - started) / 1000;
      writeFileSync(out, hashesText(doc));
      const refused = doc.recipes.filter((r) => r.exits.some((e) => e !== 0)).length;
      print(`emit_hashes: ${doc.recipes.length} recipe(s), ${doc.recipes.length - refused} exit 0, ${refused} refused → ${out}`);
      warn(`emit_hashes: wall time ${seconds.toFixed(1)} s`);
      return 0;
    }
    if (command === 'base') {
      const { positional, flags } = parseFlags(rest, ['--file', '--work', '--root'], ['--check']);
      if (positional.length > 0) throw new HashesInputError(`base takes no path, got ${positional.join(' ')}`);
      const check = flags.has('--check');
      const file = resolve(flags.get('--file') ?? join(TREE_ROOT, BASE_FILE));
      const shown = flags.has('--file') ? file : BASE_FILE;
      const root = resolve(flags.get('--root') ?? TREE_ROOT);
      if (!existsSync(root) || !statSync(root).isDirectory()) throw new HashesInputError(`--root ${root} is not a directory`);
      const recipes = galleryRecipes(root, warn);
      const work = scope.open(flags.get('--work'), keep, 'rigc-emit-hashes-base-', (m) => new HashesInputError(m));
      warn(`emit_hashes: ${recipes.length} gallery recipe(s), work directory ${work}`);
      const started = performance.now();
      const doc = spineFilesOnly(runRecipes(recipes, work, root, print));
      warn(`emit_hashes: wall time ${((performance.now() - started) / 1000).toFixed(1)} s`);
      if (check) {
        const verdict = baseVerdict(file, shown, doc, flags.has('--file') ? `${BASE_COMMAND} --file ${file}` : BASE_COMMAND);
        for (const line of verdict.lines) print(line);
        return verdict.current ? 0 : 1;
      }
      const refused = doc.recipes.filter((r) => r.exits.some((e) => e !== 0));
      if (refused.length > 0) {
        throw new HashesInputError(
          `${refused.length} gallery build(s) refused, and a base is a record of green builds — nothing written: ` +
            refused.map((r) => `${r.name} exited ${JSON.stringify(r.exits)} (log beside ${work}${scope.removalNote()})`).join('; '),
        );
      }
      writeFileSync(file, hashesText(doc));
      print(`emit_hashes: base of ${doc.recipes.length} gallery recipe(s), ${doc.recipes.reduce((n, r) => n + r.files.length, 0)} file(s) → ${shown}`);
      return 0;
    }
    if (command === 'compare') {
      const { positional } = parseFlags(rest, []);
      if (positional.length !== 2) throw new HashesInputError(`compare: expected <a.json> <b.json>, got ${positional.length} path(s)`);
      const a = readHashes(positional[0]);
      const b = readHashes(positional[1]);
      const c = compareHashes(a, b);
      print(`emit_hashes compare A=${positional[0]} B=${positional[1]}`);
      for (const line of comparisonLines(c)) print(line);
      return c.identical ? 0 : 1;
    }
    throw new HashesInputError(command === undefined ? 'no command' : `unknown command ${JSON.stringify(command)}`);
  } catch (err) {
    if (err instanceof HashesInputError) {
      warn(`emit_hashes: ${err.message}`);
      if (err.message.startsWith('no command') || err.message.startsWith('unknown command')) warn(USAGE);
      return 2;
    }
    throw err;
  } finally {
    scope.close(warn);
  }
}
