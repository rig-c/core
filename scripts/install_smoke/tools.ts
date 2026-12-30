import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ROOT } from './package.ts';
import { CORE_BROWSER_CASE } from './core-probe.ts';
import { type TimePhase } from './timing.ts';
import { installProblem, type RunCommand } from './child.ts';

/** The CLI cleans up these shared installs and the registry fetch after all cases. */
export const LEFT_BEHIND: string[] = [];

/**
 * The bundler, installed once per run into a directory of its own — never
 * into a case's install, which is the subject and has to stay the install a
 * user receives — at the version this tree's lockfile resolves (`bun.lock`),
 * or failing that the range `devDependencies` declares. It is a tool here, not
 * the package under test: the bundle resolves the entry from the case's
 * install, through the importer's own directory.
 */
let bundler: { js: string; version: string; faults: string[] } | null = null;
export function bundlerOnce(timePhase: TimePhase, run: RunCommand): { js: string; version: string; faults: string[] } {
  if (bundler !== null) return bundler;
  const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { devDependencies?: Record<string, string> };
  const lock = existsSync(join(ROOT, 'bun.lock')) ? readFileSync(join(ROOT, 'bun.lock'), 'utf8') : '';
  const wanted = /"vite": \["vite@([^"]+)"/.exec(lock)?.[1] ?? manifest.devDependencies?.vite ?? null;
  if (wanted === null) {
    bundler = { js: '', version: '', faults: [`${CORE_BROWSER_CASE}: this tree declares no vite in devDependencies and bun.lock resolves none, so there is no bundler version to install — the step will not guess one`] };
    return bundler;
  }
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'rigc-smoke-bundler-')));
  LEFT_BEHIND.push(dir);
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ name: 'rigc-install-smoke-bundler', private: true, version: '0.0.0' }, null, 2)}\n`);
  const installed = timePhase('install', 'vite', () => run('npm', ['install', `vite@${wanted}`, '--no-audit', '--no-fund', '--no-package-lock'], dir));
  const js = join(dir, 'node_modules', 'vite', 'bin', 'vite.js');
  const pkg = join(dir, 'node_modules', 'vite', 'package.json');
  const viteProblem = installProblem(installed, existsSync(js) && existsSync(pkg), js);
  if (viteProblem !== null) {
    bundler = { js: '', version: wanted, faults: [`${CORE_BROWSER_CASE}: npm install vite@${wanted} ${viteProblem}. ${installed.out.trim().slice(0, 1500)}`] };
    return bundler;
  }
  bundler = { js, version: (JSON.parse(readFileSync(pkg, 'utf8')) as { version?: string }).version ?? wanted, faults: [] };
  return bundler;
}

/**
 * The TypeScript compiler and `@types/bun`, installed once per run into a
 * directory of their own — never into a case's install, so `node_modules` in
 * the install stays the runtime-free install a user receives (issue #1679).
 */
let typechecker: { js: string; typeRoots: string[]; version: string; faults: string[] } | null = null;
export function typecheckerOnce(timePhase: TimePhase, run: RunCommand): { js: string; typeRoots: string[]; version: string; faults: string[] } {
  if (typechecker !== null) return typechecker;
  const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { devDependencies?: Record<string, string> };
  const lock = existsSync(join(ROOT, 'bun.lock')) ? readFileSync(join(ROOT, 'bun.lock'), 'utf8') : '';
  const tsWanted = /"typescript": \["typescript@([^"]+)"/.exec(lock)?.[1] ?? manifest.devDependencies?.typescript ?? null;
  const bunTypesWanted = /"@types\/bun": \["@types\/bun@([^"]+)"/.exec(lock)?.[1] ?? manifest.devDependencies?.['@types/bun'] ?? null;
  if (tsWanted === null || bunTypesWanted === null) {
    typechecker = {
      js: '',
      typeRoots: [],
      version: '',
      faults: [`SMOKE_ENTRIES_STATE_WHAT_THEY_NEED: this tree declares no typescript (${String(tsWanted)}) or @types/bun (${String(bunTypesWanted)}) in devDependencies and bun.lock resolves none`],
    };
    return typechecker;
  }
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'rigc-smoke-tsc-')));
  LEFT_BEHIND.push(dir);
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ name: 'rigc-install-smoke-tsc', private: true, version: '0.0.0' }, null, 2)}\n`);
  const installed = timePhase('install', 'typescript', () => run('npm', ['install', `typescript@${tsWanted}`, `@types/bun@${bunTypesWanted}`, '--no-audit', '--no-fund', '--no-package-lock'], dir));
  const js = join(dir, 'node_modules', 'typescript', 'bin', 'tsc');
  const pkg = join(dir, 'node_modules', 'typescript', 'package.json');
  const bunTypesPkg = join(dir, 'node_modules', '@types', 'bun', 'package.json');
  const tscProblem = installProblem(installed, existsSync(js) && existsSync(pkg) && existsSync(bunTypesPkg), `${js} or ${bunTypesPkg}`);
  if (tscProblem !== null) {
    typechecker = {
      js: '',
      typeRoots: [],
      version: tsWanted,
      faults: [`SMOKE_ENTRIES_STATE_WHAT_THEY_NEED: npm install typescript@${tsWanted} @types/bun@${bunTypesWanted} ${tscProblem}. ${installed.out.trim().slice(0, 1500)}`],
    };
    return typechecker;
  }
  typechecker = {
    js,
    typeRoots: [join(dir, 'node_modules', '@types')],
    version: (JSON.parse(readFileSync(pkg, 'utf8')) as { version?: string }).version ?? tsWanted,
    faults: [],
  };
  return typechecker;
}
