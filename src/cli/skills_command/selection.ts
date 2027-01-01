import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { PACKAGE_ROOT, SkillsInstallError } from '../shared.ts';
import { type DiscoveredSkillSource, shippedSkills } from './discovery.ts';

/**
 * Canonical product identity for a package name (issue #1672):
 * `rig-c`, `spine-rigc` and `@rig-c/core` are the same product (`@rig-c/core`), and each unscoped convenience
 * alias `rig-<name>` is the same product as `@rig-c/<name>`.
 */
function canonicalProduct(packageName: string): string {
  if (packageName === 'rig-c' || packageName === 'spine-rigc' || packageName === '@rig-c/core') {
    return '@rig-c/core';
  }
  if (packageName.startsWith('rig-')) {
    return `@rig-c/${packageName.slice('rig-'.length)}`;
  }
  return packageName;
}

interface CandidateSkill {
  name: string;
  packageName: string;
  product: string;
  source: string;
  realFrom: string;
  inProjectNodeModules: boolean;
  isScoped: boolean;
  chosenOver?: Array<{ packageName: string; source: string }>;
}

/**
 * Deduplicate aliases by realpath and refuse collisions between distinct products.
 * For copies of the same product, prefer the project copy, then the scoped package.
 */
export function selectSkills(sources: readonly DiscoveredSkillSource[]): { discovered: CandidateSkill[]; sourceDirs: Set<string> } {
  const own = sources[0];
  if (own === undefined || shippedSkills(own.skillsDir).length === 0) {
    const ownSource = own?.skillsDir ?? join(PACKAGE_ROOT, 'skills');
    throw new SkillsInstallError(
      `no skill to install: ${ownSource} ${existsSync(ownSource) ? 'holds no <name>/SKILL.md' : 'is not there'}, and it is ` +
        'the skills/ directory of the package this command ran from; nothing was written',
    );
  }
  const byName = new Map<string, CandidateSkill[]>();
  const sourceDirs = new Set<string>();
  for (const src of sources) {
    const inProject = Boolean(src.inProjectNodeModules);
    const product = canonicalProduct(src.packageName);
    const isScoped = src.packageName.startsWith('@rig-c/');
    const names = shippedSkills(src.skillsDir);
    for (const name of names) {
      const from = join(src.skillsDir, name);
      const realFrom = realpathSync(from);
      sourceDirs.add(realFrom);
      const list = byName.get(name) ?? [];
      if (list.some((item) => item.realFrom === realFrom)) {
        const existing = list.find((item) => item.realFrom === realFrom);
        if (existing !== undefined && inProject) existing.inProjectNodeModules = true;
        continue;
      }
      list.push({ name, packageName: src.packageName, product, source: from, realFrom, inProjectNodeModules: inProject, isScoped });
      byName.set(name, list);
    }
    if (names.length > 0) sourceDirs.add(realpathSync(src.skillsDir));
  }
  const collisions = [...byName.entries()]
    .filter(([, list]) => new Set(list.map((item) => item.product)).size > 1)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (collisions.length > 0) {
    throw new SkillsInstallError(
      `${collisions.length} duplicate skill name(s) across packages, and nothing was written:\n` +
        collisions
          .map(([name, list]) => `  ${name} is shipped by ${list.map((item) => `${item.packageName} (${item.source})`).join(' and ')}`)
          .join('\n'),
    );
  }
  const discovered = [...byName.values()]
    .map((list) => {
      if (list.length === 1) return list[0];
      const ranked = [...list].sort((a, b) => {
        if (a.inProjectNodeModules !== b.inProjectNodeModules) return a.inProjectNodeModules ? -1 : 1;
        if (a.isScoped !== b.isScoped) return a.isScoped ? -1 : 1;
        return 0;
      });
      return {
        ...ranked[0],
        chosenOver: ranked.slice(1).map((item) => ({ packageName: item.packageName, source: item.source })),
      };
    })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { discovered, sourceDirs };
}
