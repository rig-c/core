/**
 * Reading, validating, and serializing `emit-hashes-recipes/1` files.
 */
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, normalize, sep } from 'node:path';
import {
  byCodeUnit,
  HASHES_SPEC,
  HashesInputError,
  RECIPES_SPEC,
  type Recipe,
  type RecipesDocument,
  type StageEntry,
} from './types.ts';

const PLACEHOLDER = /\{\{([^}]*)\}\}/g;

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

/** One recipe checked field by field; every problem is pushed, none thrown. */
export function recipeProblems(value: unknown, where: string): { recipe: Recipe | null; problems: string[] } {
  const problems: string[] = [];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { recipe: null, problems: [`${where} is not an object`] };
  const record = value as Record<string, unknown>;
  const name = record.name;
  if (typeof name !== 'string' || name === '') problems.push(`${where}.name is not a non-empty string`);
  const label = typeof name === 'string' ? `recipe ${JSON.stringify(name)}` : where;
  const stage: StageEntry[] = [];
  if (!Array.isArray(record.stage)) problems.push(`${label}: stage is not an array`);
  else {
    record.stage.forEach((entry, i) => {
      const e = entry as Record<string, unknown>;
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry) || typeof e.from !== 'string' || typeof e.to !== 'string') {
        problems.push(`${label}: stage[${i}] is not { "from": <string>, "to": <string> }`);
        return;
      }
      const to = e.to;
      if (to === '' || isAbsolute(to) || normalize(to).split(sep).includes('..')) {
        problems.push(`${label}: stage[${i}].to ${JSON.stringify(to)} is not a relative path inside {{work}}`);
      }
      stage.push({ from: e.from, to });
    });
  }
  const commands: string[][] = [];
  if (!Array.isArray(record.commands) || record.commands.length === 0) problems.push(`${label}: commands is not a non-empty array`);
  else {
    record.commands.forEach((command, i) => {
      if (!isStringArray(command) || command.length === 0) {
        problems.push(`${label}: commands[${i}] is not a non-empty array of strings`);
        return;
      }
      for (const arg of command) {
        for (const m of arg.matchAll(PLACEHOLDER)) {
          if (m[1] !== 'work' && m[1] !== 'out') problems.push(`${label}: commands[${i}] names {{${m[1]}}}; the placeholders are {{work}} and {{out}}`);
        }
      }
      commands.push(command);
    });
    const last = commands[commands.length - 1];
    if (last !== undefined && commands.length === record.commands.length) {
      const outFlags = last.filter((a) => a === '--out' || a.startsWith('--out='));
      const at = last.indexOf('--out');
      if (outFlags.length > 1) {
        problems.push(`${label}: the last command specifies --out more than once`);
      } else if (at < 0 || last[at + 1] !== '{{out}}') {
        problems.push(`${label}: the last command's --out is ${at < 0 ? 'absent' : JSON.stringify(last[at + 1])}; it must be {{out}}, the directory that is hashed`);
      }
    }
  }
  for (const key of Object.keys(record)) {
    if (key !== 'name' && key !== 'stage' && key !== 'commands') problems.push(`${label}: unknown key ${JSON.stringify(key)}`);
  }
  return { recipe: problems.length === 0 ? { name: name as string, stage, commands } : null, problems };
}

/** A recipes file, read whole; every problem named in one refusal. */
export function readRecipes(path: string): Recipe[] {
  if (!existsSync(path)) throw new HashesInputError(`no such recipes file ${path}`);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new HashesInputError(`${path}: not JSON — ${(err as Error).message}`);
  }
  const record = value as Record<string, unknown>;
  const spec = typeof value === 'object' && value !== null ? record.spec : undefined;
  if (spec !== RECIPES_SPEC && spec !== HASHES_SPEC) {
    throw new HashesInputError(`${path}: spec is ${JSON.stringify(spec ?? value)}, not ${JSON.stringify(RECIPES_SPEC)} or ${JSON.stringify(HASHES_SPEC)}`);
  }
  return recipesOfValue(record.recipes, path, spec === HASHES_SPEC);
}

/**
 * A recipes array as a recipes file or a hash document holds it, checked field
 * by field and refused whole (every problem named). `measured` says the entries
 * carry what a run measured beside their `name`, `stage` and `commands`, which
 * is not read back as an input. Exported so `tools/render_hashes.ts` reads the
 * recipes of its own documents with this reader rather than a second one.
 */
export function recipesOfValue(value: unknown, path: string, measured: boolean): Recipe[] {
  if (!Array.isArray(value) || value.length === 0) throw new HashesInputError(`${path}: recipes is not a non-empty array`);
  const problems: string[] = [];
  const recipes: Recipe[] = [];
  value.forEach((entry, i) => {
    const e = entry as Record<string, unknown>;
    const r = recipeProblems(
      measured && typeof entry === 'object' && entry !== null ? { name: e.name, stage: e.stage, commands: e.commands } : entry,
      `recipes[${i}]`,
    );
    problems.push(...r.problems);
    if (r.recipe !== null) recipes.push(r.recipe);
  });
  const seen = new Set<string>();
  for (const r of recipes) {
    if (seen.has(r.name)) problems.push(`recipe ${JSON.stringify(r.name)} is named twice`);
    seen.add(r.name);
  }
  if (problems.length > 0) throw new HashesInputError(`${path}: ${problems.length} problem(s): ${problems.join('; ')}`);
  return recipes.sort((a, b) => byCodeUnit(a.name, b.name));
}

export function recipesText(recipes: readonly Recipe[]): string {
  const doc: RecipesDocument = {
    spec: RECIPES_SPEC,
    recipes: recipes.map((r) => ({ name: r.name, stage: r.stage.map((s) => ({ from: s.from, to: s.to })), commands: r.commands })),
  };
  return `${JSON.stringify(doc, null, 2)}\n`;
}
