import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

export interface DiscoveredSkillSource {
  packageName: string;
  skillsDir: string;
  /** Whether this source lives inside a `node_modules` tree reached walking up from `process.cwd()`. */
  inProjectNodeModules?: boolean;
}

function statThere(path: string): ReturnType<typeof statSync> | undefined {
  try {
    return statSync(path, { throwIfNoEntry: false });
  } catch {
    return undefined;
  }
}

function isDirectoryThere(path: string): boolean {
  return statThere(path)?.isDirectory() === true;
}

/** Every `<name>/` under `source` that holds a `SKILL.md`, in name order, so two runs print the same lines. */
export function shippedSkills(source: string): string[] {
  if (!isDirectoryThere(source)) return [];
  return readdirSync(source)
    .filter((name) => statThere(join(source, name, 'SKILL.md'))?.isFile() === true)
    .sort();
}

/** Read `<pkgDir>/package.json`'s `name` when present and non-empty, falling back to `fallback`. */
function readPackageName(pkgDir: string, fallback: string): string {
  const manifestPath = join(pkgDir, 'package.json');
  if (!existsSync(manifestPath)) return fallback;
  try {
    const raw = JSON.parse(readFileSync(manifestPath, 'utf8')) as { name?: unknown };
    return typeof raw.name === 'string' && raw.name.trim() !== '' ? raw.name.trim() : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Whether an unscoped `<node_modules>/<entry>` directory is a rig-c alias package (issue #1672):
 *   1. it resolves (`realpathSync`) into a `@rig-c/*` directory, or
 *   2. its `package.json` `repository` (string or `{url}`) points at `github.com/rig-c/`.
 * A directory or package name alone never qualifies, because any third party can publish an unscoped `rig-<anything>`
 * package.
 */
function isRigcAliasDir(pkgDir: string): boolean {
  try {
    if (realpathSync(pkgDir).replaceAll('\\', '/').includes('/@rig-c/')) return true;
  } catch {
    return false;
  }
  const manifestPath = join(pkgDir, 'package.json');
  if (!existsSync(manifestPath)) return false;
  try {
    const raw = JSON.parse(readFileSync(manifestPath, 'utf8')) as { repository?: unknown };
    const repo =
      typeof raw.repository === 'string'
        ? raw.repository.trim()
        : typeof raw.repository === 'object' && raw.repository !== null && typeof (raw.repository as { url?: unknown }).url === 'string'
          ? (raw.repository as { url: string }).url.trim()
          : '';
    return /^(?:(?:git\+)?https?:\/\/|(?:git\+)?ssh:\/\/git@|git:\/\/)?github\.com[:/]rig-c\/[A-Za-z0-9._-]+(?:\.git)?\/?$/.test(repo);
  } catch {
    return false;
  }
}

/**
 * Every `node_modules` directory reachable from `cwd` (walking up `<dir>/node_modules`) and from an installed
 * `packageRoot` (every ancestor directory named `node_modules`, which covers flat `@rig-c/core`, unscoped `rig-c`, and
 * isolated `node_modules/.bun/.../node_modules/@rig-c/core` layouts), deduplicated by `realpathSync`.
 */
function nodeModulesRoots(cwd: string, packageRoot: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (nm: string): void => {
    if (!isDirectoryThere(nm)) return;
    const real = realpathSync(nm);
    if (seen.has(real)) return;
    seen.add(real);
    out.push(nm);
  };
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    add(join(dir, 'node_modules'));
    if (dirname(dir) === dir) break;
  }
  for (let dir = dirname(resolve(packageRoot)); dirname(dir) !== dir; dir = dirname(dir)) {
    if (basename(dir) === 'node_modules') add(dir);
  }
  return out;
}

/**
 * Every skill-shipping package source `rigc skills install` scans (issue #1672):
 *   1. `join(packageRoot, 'skills')` — the package this command ran from, always first;
 *   2. every `node_modules/@rig-c/<pkg>/skills` and every rig-c alias package's `skills/` reachable from the project's
 *      `node_modules`, in deterministic sorted order.
 */
export function discoverSkillSources(cwd: string, packageRoot: string): DiscoveredSkillSource[] {
  const projectNmReals = new Set<string>();
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    const nm = join(dir, 'node_modules');
    if (isDirectoryThere(nm)) projectNmReals.add(realpathSync(nm));
    if (dirname(dir) === dir) break;
  }
  const sources: DiscoveredSkillSource[] = [
    {
      packageName: readPackageName(packageRoot, basename(packageRoot)),
      skillsDir: join(packageRoot, 'skills'),
      inProjectNodeModules: false,
    },
  ];
  for (const nm of nodeModulesRoots(cwd, packageRoot)) {
    const inProjectNodeModules = projectNmReals.has(realpathSync(nm));
    const scopeDir = join(nm, '@rig-c');
    if (isDirectoryThere(scopeDir)) {
      for (const sub of readdirSync(scopeDir).sort()) {
        const pkgDir = join(scopeDir, sub);
        const skillsDir = join(pkgDir, 'skills');
        if (isDirectoryThere(pkgDir) && shippedSkills(skillsDir).length > 0) {
          sources.push({ packageName: readPackageName(pkgDir, `@rig-c/${sub}`), skillsDir, inProjectNodeModules });
        }
      }
    }
    for (const entry of readdirSync(nm).sort()) {
      if (entry.startsWith('@') || entry.startsWith('.')) continue;
      const pkgDir = join(nm, entry);
      const skillsDir = join(pkgDir, 'skills');
      if (isDirectoryThere(pkgDir) && isRigcAliasDir(pkgDir) && shippedSkills(skillsDir).length > 0) {
        sources.push({ packageName: readPackageName(pkgDir, entry), skillsDir, inProjectNodeModules });
      }
    }
  }
  return sources;
}
