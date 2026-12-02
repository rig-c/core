import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { codeOnly } from './code-only.ts';

/** Module specifiers the core may not import, as a value or as a type: the runtime, and every impure door. */
const CORE_FORBIDDEN_MODULES: readonly RegExp[] = [
  /^@esotericsoftware\/spine-core(\/|$)/,
  /^(node:)?(child_process|net|http|https|http2|dgram|dns|tls|fs|fs\/promises|os|worker_threads|cluster|perf_hooks)$/,
];
/** Calls the core may not make: a clock, randomness, the network, the process. */
const CORE_FORBIDDEN_CALLS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bDate\.now\s*\(|\bnew\s+Date\b/, 'a clock'],
  [/\bperformance\.now\s*\(/, 'a clock'],
  [/\bMath\.random\s*\(/, 'randomness'],
  [/\bfetch\s*\(/, 'the network'],
  [/\bprocess\.|\bBun\./, 'the process'],
];

/** Every module specifier a source text names: static and type imports, re-exports, dynamic imports, requires. */
function specifiersOf(code: string): Array<{ spec: string; typeOnly: boolean }> {
  const out: Array<{ spec: string; typeOnly: boolean }> = [];
  for (const m of code.matchAll(/\b(import|export)\s+(type\s+)?[^;'"]*?\bfrom\s*['"]([^'"]+)['"]/g)) out.push({ spec: m[3], typeOnly: m[2] !== undefined });
  for (const m of code.matchAll(/\bimport\s*['"]([^'"]+)['"]/g)) out.push({ spec: m[1], typeOnly: false });
  for (const m of code.matchAll(/\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push({ spec: m[1], typeOnly: false });
  return out;
}

/**
 * The core's tree rule over a population of `path -> text`: every file under
 * `src/core/`, and every module under `src/` it reaches by a value import,
 * names no forbidden module and makes no forbidden call; the core itself also
 * imports nothing outside `src/`. Comments are not code (`codeOnly`).
 */
function coreTreeProblems(population: ReadonlyMap<string, string>, prefix = 'src/core/'): string[] {
  const problems: string[] = [];
  const core = [...population.keys()].filter((p) => p.startsWith(prefix)).sort();
  const seen = new Set<string>();
  const queue = [...core];
  while (queue.length > 0) {
    const rel = queue.shift() as string;
    if (seen.has(rel)) continue;
    seen.add(rel);
    const text = population.get(rel);
    if (text === undefined) {
      problems.push(`${rel} is imported by the core and is not in the population read`);
      continue;
    }
    const code = codeOnly(text);
    const inCore = rel.startsWith(prefix);
    for (const { spec, typeOnly } of specifiersOf(code)) {
      if (CORE_FORBIDDEN_MODULES.some((re) => re.test(spec)) && (inCore || !typeOnly)) problems.push(`${rel} imports "${spec}"${inCore ? '' : ', and the core reaches it'}`);
      if (!spec.startsWith('.')) continue;
      const target = join(dirname(rel), spec).split('\\').join('/');
      if (inCore && target === 'src/transform.ts') problems.push(`${rel} imports "${spec}" — the compiler's adapter, which itself calls the core's evaluator (issue #1015, under the runtime's arithmetic since #1021), so the core reaching it would be a cycle`);
      if (!target.startsWith('src/')) {
        if (inCore) problems.push(`${rel} imports "${spec}", outside src/`);
        continue;
      }
      if (!typeOnly) queue.push(target);
    }
    for (const [re, what] of CORE_FORBIDDEN_CALLS) if (re.test(code)) problems.push(`${rel} reaches ${what} (${re.source})`);
  }
  if (core.length === 0) problems.push(`no file under ${prefix} was read, so the rule held nothing`);
  return problems;
}

/** Every `.ts` file under `src/`, read off the disk (a file not yet committed included), repo-relative. */
function srcPopulation(root: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (rel: string): void => {
    for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
      const child = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else if (entry.name.endsWith('.ts')) out.set(child, readFileSync(join(root, child), 'utf8'));
    }
  };
  walk('src');
  return out;
}

export { coreTreeProblems, specifiersOf, srcPopulation };
