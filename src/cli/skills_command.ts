import { resolve } from 'node:path';
import { PACKAGE_ROOT, DEFAULT_SKILLS_DIR, requireSkillsInstall } from './shared.ts';
import { discoverSkillSources } from './skills_command/discovery.ts';
import { installSkills } from './skills_command/install.ts';

export { type DiscoveredSkillSource, discoverSkillSources } from './skills_command/discovery.ts';

export function cmdSkills(flags: Record<string, string>, positional: string[]): void {
  requireSkillsInstall(positional);
  const copy = flags.copy !== undefined;
  const dir = resolve(process.cwd(), flags.dir ?? DEFAULT_SKILLS_DIR);
  const entries = installSkills(discoverSkillSources(process.cwd(), PACKAGE_ROOT), dir, copy);
  for (const entry of entries) {
    const choiceNote =
      entry.chosenOver !== undefined && entry.chosenOver.length > 0
        ? `  (chose ${entry.packageName} at ${entry.source} over ${entry.chosenOver.map((o) => `${o.packageName} at ${o.source}`).join(', ')})`
        : '';
    const ends = entry.action.endsWith('linked')
      ? `${entry.target} -> ${entry.link}  (${entry.source})  [${entry.packageName}]${choiceNote}`
      : `${entry.target} <- ${entry.source}  [${entry.packageName}]${choiceNote}`;
    console.log(`  ${entry.action.padEnd(14)}  ${ends}`);
  }
  const wrote = entries.filter((entry) => entry.action === 'linked' || entry.action === 'copied').length;
  const verb = copy ? 'copied' : 'linked';
  console.log(
    wrote === 0
      ? `rigc skills install: nothing to do — all ${entries.length} skill(s) are already ${verb} into ${dir}`
      : `rigc skills install: ${wrote} of ${entries.length} skill(s) ${verb} into ${dir}` +
          (wrote < entries.length ? `, ${entries.length - wrote} already there` : ''),
  );
}
