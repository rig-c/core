/**
 * Reading and comparing `emit-hashes/1` documents and checking the tracked base.
 */
import { existsSync, readFileSync } from 'node:fs';
import { recipeProblems } from './recipes.ts';
import { hashesText } from './run.ts';
import {
  BASE_COMMAND,
  HASHES_SPEC,
  HashesInputError,
  type HashedFile,
  type HashedRecipe,
  type HashesDocument,
} from './types.ts';

function asHashesDocument(value: unknown, path: string): HashesDocument {
  const record = value as Record<string, unknown>;
  if (typeof value !== 'object' || value === null || record.spec !== HASHES_SPEC) {
    throw new HashesInputError(`${path}: spec is ${JSON.stringify(typeof value === 'object' && value !== null ? record.spec : value)}, not ${JSON.stringify(HASHES_SPEC)}`);
  }
  if (!Array.isArray(record.recipes)) throw new HashesInputError(`${path}: recipes is not an array`);
  const problems: string[] = [];
  const recipes: HashedRecipe[] = [];
  const seenNames = new Set<string>();
  record.recipes.forEach((entry, i) => {
    const e = entry as Record<string, unknown>;
    const base = recipeProblems(
      typeof entry === 'object' && entry !== null ? { name: e.name, stage: e.stage, commands: e.commands } : entry,
      `recipes[${i}]`,
    );
    problems.push(...base.problems);
    if (base.recipe !== null) {
      if (seenNames.has(base.recipe.name)) problems.push(`recipe ${JSON.stringify(base.recipe.name)} is named twice`);
      seenNames.add(base.recipe.name);
    }
    const exitsOk = Array.isArray(e?.exits) && e.exits.every((x) => x === null || Number.isInteger(x));
    if (!exitsOk) problems.push(`recipes[${i}].exits is not an array of integers or null`);
    const files: HashedFile[] = [];
    const seenPaths = new Set<string>();
    if (!Array.isArray(e?.files)) problems.push(`recipes[${i}].files is not an array`);
    else {
      e.files.forEach((f, j) => {
        const file = f as Record<string, unknown>;
        if (
          typeof f !== 'object' ||
          f === null ||
          typeof file.path !== 'string' ||
          !Number.isInteger(file.size) ||
          (file.size as number) < 0 ||
          typeof file.sha256 !== 'string' ||
          !/^[0-9a-f]{64}$/.test(file.sha256)
        ) {
          problems.push(`recipes[${i}].files[${j}] is not { path, size, sha256 }`);
          return;
        }
        if (seenPaths.has(file.path)) {
          problems.push(`recipes[${i}].files[${j}] duplicates path ${JSON.stringify(file.path)}`);
          return;
        }
        seenPaths.add(file.path);
        files.push({ path: file.path, size: file.size as number, sha256: file.sha256 });
      });
    }
    if (base.recipe !== null && exitsOk) recipes.push({ ...base.recipe, exits: e.exits as Array<number | null>, files });
  });
  if (problems.length > 0) throw new HashesInputError(`${path}: not an ${HASHES_SPEC} document — ${problems.join('; ')}`);
  return { spec: HASHES_SPEC, recipes };
}

export function readHashes(path: string): HashesDocument {
  if (!existsSync(path)) throw new HashesInputError(`compare: no such file ${path}`);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new HashesInputError(`${path}: not JSON — ${(err as Error).message}`);
  }
  return asHashesDocument(value, path);
}

export interface RecipeDifference {
  name: string;
  findings: string[];
}

export interface HashesComparison {
  identical: boolean;
  recipes: number;
  files: number;
  onlyA: string[];
  onlyB: string[];
  differ: RecipeDifference[];
}

/** Two documents; throws HashesInputError when a name means two recipes. */
export function compareHashes(a: HashesDocument, b: HashesDocument): HashesComparison {
  const inB = new Map(b.recipes.map((r) => [r.name, r]));
  const inA = new Map(a.recipes.map((r) => [r.name, r]));
  const mismatched: string[] = [];
  for (const ra of a.recipes) {
    const rb = inB.get(ra.name);
    if (rb === undefined) continue;
    const normStage = (s: HashedRecipe['stage']) => s.map((e) => [e.from, e.to]);
    if (JSON.stringify([normStage(ra.stage), ra.commands]) !== JSON.stringify([normStage(rb.stage), rb.commands])) {
      mismatched.push(`recipe ${JSON.stringify(ra.name)} runs ${JSON.stringify(ra.commands)} over ${JSON.stringify(ra.stage)} in A and ${JSON.stringify(rb.commands)} over ${JSON.stringify(rb.stage)} in B`);
    }
  }
  if (mismatched.length > 0) {
    throw new HashesInputError(`the two documents come from different recipe sets — ${mismatched.length} name(s) stand for different builds: ${mismatched.join('; ')}`);
  }
  const onlyA = a.recipes.filter((r) => !inB.has(r.name)).map((r) => r.name);
  const onlyB = b.recipes.filter((r) => !inA.has(r.name)).map((r) => r.name);
  const differ: RecipeDifference[] = [];
  let files = 0;
  for (const ra of a.recipes) {
    const rb = inB.get(ra.name);
    if (rb === undefined) continue;
    files += ra.files.length;
    const findings: string[] = [];
    if (JSON.stringify(ra.exits) !== JSON.stringify(rb.exits)) findings.push(`exit codes ${JSON.stringify(ra.exits)} in A, ${JSON.stringify(rb.exits)} in B`);
    const fb = new Map(rb.files.map((f) => [f.path, f]));
    const fa = new Map(ra.files.map((f) => [f.path, f]));
    for (const f of ra.files) {
      const g = fb.get(f.path);
      if (g === undefined) findings.push(`${f.path} only in A (${f.size} bytes)`);
      else if (f.sha256 !== g.sha256 || f.size !== g.size) findings.push(`${f.path} differs: ${f.size} bytes ${f.sha256.slice(0, 12)} in A, ${g.size} bytes ${g.sha256.slice(0, 12)} in B`);
    }
    for (const g of rb.files) if (!fa.has(g.path)) findings.push(`${g.path} only in B (${g.size} bytes)`);
    if (findings.length > 0) differ.push({ name: ra.name, findings });
  }
  const identical = onlyA.length === 0 && onlyB.length === 0 && differ.length === 0;
  return { identical, recipes: a.recipes.length - onlyA.length, files, onlyA, onlyB, differ };
}

export function comparisonLines(c: HashesComparison): string[] {
  const lines: string[] = [];
  for (const d of c.differ) {
    lines.push(`  DIFF  ${d.name}`);
    for (const f of d.findings) lines.push(`          ${f}`);
  }
  for (const name of c.onlyA) lines.push(`  ONLY-A  ${name}`);
  for (const name of c.onlyB) lines.push(`  ONLY-B  ${name}`);
  if (c.identical) lines.push(`IDENTICAL — ${c.recipes} recipe(s), ${c.files} file(s), every exit code, size and hash equal`);
  else {
    const parts = [
      `${c.differ.length} of ${c.recipes} shared recipe(s) differ${c.differ.length > 0 ? ` (${c.differ.map((d) => d.name).join(', ')})` : ''}`,
      ...(c.onlyA.length > 0 ? [`${c.onlyA.length} only in A`] : []),
      ...(c.onlyB.length > 0 ? [`${c.onlyB.length} only in B`] : []),
    ];
    lines.push(`DIFF — ${parts.join('; ')}`);
  }
  return lines;
}

export interface BaseVerdict {
  current: boolean;
  lines: string[];
}

/**
 * The file at `file` against `fresh`, a run of the gallery's recipes on this
 * tree: CURRENT only when the file is byte-identical to what `base` writes.
 * `shown` is how the file is named in the lines.
 */
export function baseVerdict(file: string, shown: string, fresh: HashesDocument, command: string = BASE_COMMAND): BaseVerdict {
  const files = fresh.recipes.reduce((n, r) => n + r.files.length, 0);
  const refresh = `regenerate it with \`${command}\` in the same change, and say in the pull request which rows moved and why`;
  if (!existsSync(file)) return { current: false, lines: [`STALE — there is no base at ${shown}; ${refresh}`] };
  if (readFileSync(file, 'utf8') === hashesText(fresh)) {
    return { current: true, lines: [`CURRENT — ${shown} is byte-identical to a fresh run of the gallery's ${fresh.recipes.length} recipe(s), ${files} file(s)`] };
  }
  const lines: string[] = [];
  try {
    const c = compareHashes(readHashes(file), fresh);
    if (c.identical) lines.push(`  ${shown} agrees with this tree on every exit code, size and hash, but not in its bytes: it was not written by \`${command}\``);
    else lines.push(...comparisonLines(c).filter((l) => l.startsWith('  ')));
  } catch (err) {
    if (!(err instanceof HashesInputError)) throw err;
    lines.push(`  ${err.message}`);
  }
  lines.push(`STALE — ${shown} is not what \`${command}\` writes on this tree (A = the file, B = this tree); a change that moves a gallery build's bytes on purpose must ${refresh}`);
  return { current: false, lines };
}
