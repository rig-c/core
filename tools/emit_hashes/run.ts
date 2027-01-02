/**
 * Running recipes and serializing `emit-hashes/1` documents.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import { RUN_STAMP_FILE } from '../../src/cli/run_stamp.ts';
import { MODEL_DOCUMENT_FILE } from '../../src/model.ts';
import {
  byCodeUnit,
  HASHES_SPEC,
  HashesInputError,
  TREE_ROOT,
  type HashedFile,
  type HashedRecipe,
  type HashesDocument,
  type Recipe,
} from './types.ts';

const CLI = join(TREE_ROOT, 'cli.ts');

/** A gallery run as the tracked base records it: every row without the model document (see `## base`). */
export function spineFilesOnly(doc: HashesDocument): HashesDocument {
  return { ...doc, recipes: doc.recipes.map((r) => ({ ...r, files: r.files.filter((f) => f.path !== MODEL_DOCUMENT_FILE) })) };
}

/** Every file under `dir`, relative, `/`-separated, in code-unit order. */
function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  const walk = (at: string): void => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const full = join(at, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isSymbolicLink()) continue;
      else if (relative(dir, full) !== RUN_STAMP_FILE) out.push(relative(dir, full).split(sep).join('/'));
    }
  };
  walk(dir);
  return out.sort(byCodeUnit);
}

function resolveArg(arg: string, work: string, out: string): string {
  return arg.split('{{work}}').join(work).split('{{out}}').join(out);
}

/**
 * One recipe into `work`, which must not exist yet: stage, run the chain,
 * hash `{{out}}`. The logs are written beside `out/`, never under it.
 */
export function runRecipe(recipe: Recipe, work: string, root: string): HashedRecipe {
  const out = join(work, 'out');
  mkdirSync(work, { recursive: true });
  for (const entry of recipe.stage) {
    const from = isAbsolute(entry.from) ? entry.from : join(root, entry.from);
    if (!existsSync(from)) throw new HashesInputError(`recipe ${JSON.stringify(recipe.name)}: stage from ${JSON.stringify(entry.from)} — nothing at ${from}`);
    cpSync(from, join(work, entry.to), { recursive: true, dereference: true });
  }
  const exits: Array<number | null> = [];
  recipe.commands.forEach((command, i) => {
    if (exits.some((code) => code !== 0)) return;
    const args = command.map((arg) => resolveArg(arg, work, out));
    const result = spawnSync(process.execPath, [CLI, ...args], { cwd: work, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    const spawnErr = result.error !== undefined ? `\n--- spawn error ---\n${result.error.message}` : '';
    writeFileSync(join(work, `log-${i}.txt`), `$ rigc ${args.join(' ')}\n${result.stdout ?? ''}\n--- stderr ---\n${result.stderr ?? ''}${spawnErr}`);
    exits.push(result.status);
  });
  const files = filesUnder(out).map((path): HashedFile => {
    const bytes = readFileSync(join(out, path));
    return { path, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  });
  return { name: recipe.name, stage: recipe.stage, commands: recipe.commands, exits, files };
}

export function hashesText(doc: HashesDocument): string {
  const ordered: HashesDocument = {
    spec: doc.spec,
    recipes: doc.recipes.map((r) => ({
      name: r.name,
      stage: r.stage.map((s) => ({ from: s.from, to: s.to })),
      commands: r.commands,
      exits: r.exits,
      files: r.files.map((f) => ({ path: f.path, size: f.size, sha256: f.sha256 })),
    })),
  };
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

/** Every recipe, each in `<work>/<NNN>` (name order), into one document. */
export function runRecipes(recipes: readonly Recipe[], work: string, root: string, progress: (line: string) => void): HashesDocument {
  const width = String(recipes.length).length;
  const hashed = recipes.map((recipe, i) => {
    const r = runRecipe(recipe, join(work, String(i).padStart(width, '0')), root);
    const code = r.exits.find((e) => e !== 0);
    progress(`  exit ${code === undefined ? 0 : code}  ${String(r.files.length).padStart(3)} file(s)  ${r.name}`);
    return r;
  });
  return { spec: HASHES_SPEC, recipes: hashed };
}
