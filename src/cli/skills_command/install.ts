import { realDir } from '../run_stamp.ts';
import { SkillsInstallError } from '../shared.ts';
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync, symlinkSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { DiscoveredSkillSource } from './discovery.ts';
import { selectSkills } from './selection.ts';

type SkillsInstallAction = 'linked' | 'copied' | 'already linked' | 'already copied';

interface SkillsInstallEntry {
  /** `<dir>/<name>`. */
  target: string;
  /** `<package>/skills/<name>`. */
  source: string;
  realFrom: string;
  /** Which package the skill came from (`package.json` `name`, or its `node_modules` directory name). */
  packageName: string;
  action: SkillsInstallAction;
  /** The link text, relative to the directory it sits in, when the entry is a link. */
  link: string;
  /** Other copies of the same product that this copy was chosen over, when more than one copy was present. */
  chosenOver?: Array<{ packageName: string; source: string }>;
}

/** Every file under `root`, relative and sorted, so two trees compare in one order. */
function filesUnder(root: string, prefix = ''): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(root, prefix)).sort()) {
    const rel = prefix === '' ? name : `${prefix}/${name}`;
    if (lstatSync(join(root, rel)).isDirectory()) out.push(...filesUnder(root, rel));
    else out.push(rel);
  }
  return out;
}

/** The first mismatch between the copy and its source, comparing links as links. */
function firstDifference(copy: string, original: string): string | null {
  const theirs = filesUnder(copy);
  const ours = filesUnder(original);
  for (const rel of ours) {
    if (!theirs.includes(rel)) return `${rel} is missing from it`;
    const copied = join(copy, rel);
    const source = join(original, rel);
    const copiedStat = lstatSync(copied);
    const sourceStat = lstatSync(source);
    if (copiedStat.isSymbolicLink() && sourceStat.isSymbolicLink()) {
      // cpSync spells the source link's destination from the copy. Compare the
      // destinations without following a dangling link or a cycle.
      if (resolve(dirname(copied), readlinkSync(copied)) !== resolve(dirname(source), readlinkSync(source))) return `${rel} differs`;
    } else if (!copiedStat.isFile() || !sourceStat.isFile() || !readFileSync(copied).equals(readFileSync(source))) {
      return `${rel} differs`;
    }
  }
  for (const rel of theirs) if (!ours.includes(rel)) return `${rel} is in it and not in the package`;
  return null;
}

/**
 * Install every discovered skill into `dir`, or refuse and write nothing.
 *
 * Classify every target as absent, already installed, or in the way before writing.
 * If any entry is in the way, name every such entry and refuse the whole plan.
 */
export function installSkills(sources: readonly DiscoveredSkillSource[], dir: string, copy: boolean): SkillsInstallEntry[] {
  const { discovered, sourceDirs } = selectSkills(sources);
  if (existsSync(dir) && !statSync(dir).isDirectory()) {
    throw new SkillsInstallError(`${dir} exists and is not a directory, so no skill can be installed into it; nothing was written`);
  }
  const realHome = realDir(dir);
  for (const source of sourceDirs) {
    const fromSource = relative(source, realHome);
    if (fromSource !== '..' && !fromSource.startsWith(`..${sep}`) && !isAbsolute(fromSource)) {
      throw new SkillsInstallError(`${dir} would install into the source skills at ${source}; pass --dir outside the source tree, nothing was written`);
    }
  }
  const planned: SkillsInstallEntry[] = [];
  const refused: string[] = [];
  for (const item of discovered) {
    const { name, packageName, source: from, realFrom, chosenOver } = item;
    const target = join(dir, name);
    const link = relative(realHome, realFrom);
    let action: SkillsInstallAction = copy ? 'copied' : 'linked';
    let found: string | null = null;
    const stat = existsSync(target) || isLink(target) ? lstatSync(target) : null;
    if (stat === null) {
      // absent: this command writes it
    } else if (stat.isSymbolicLink()) {
      const text = readlinkSync(target);
      const pointsAt = resolve(realHome, text);
      const lands = existsSync(pointsAt) ? realpathSync(pointsAt) : null;
      if (lands === realFrom && !copy) action = 'already linked';
      else if (lands === realFrom) found = `a symlink to ${text}, the package's own folder, and --copy asks for a directory in its place`;
      else found = `a symlink to ${text}, ${lands === null ? 'which resolves to nothing' : `which resolves to ${lands}`}`;
    } else if (stat.isDirectory()) {
      const difference = copy ? firstDifference(target, realFrom) : null;
      if (!copy) found = 'a directory';
      else if (difference === null) action = 'already copied';
      else found = `a directory that is not the package's copy (${difference})`;
    } else {
      found = 'a plain file';
    }
    if (found !== null) refused.push(`${target} is ${found}; ${copy ? `a copy of ${from}` : `a symlink to ${link}`} was required`);
    else planned.push({ target, source: from, realFrom, packageName, action, link, chosenOver });
  }
  if (refused.length > 0) {
    throw new SkillsInstallError(
      `${refused.length} of the ${discovered.length} skill(s) cannot be installed into ${dir}, and nothing was written:\n` +
        refused.map((line) => `  ${line}`).join('\n') +
        '\nRemove the entries named above, or pass --dir to install somewhere else.',
    );
  }
  mkdirSync(dir, { recursive: true });
  for (const entry of planned) {
    if (entry.action === 'linked') symlinkSync(entry.link, entry.target, 'dir');
    else if (entry.action === 'copied') cpSync(entry.realFrom, entry.target, { recursive: true, errorOnExist: true, force: false });
  }
  return planned;
}

/** A dangling link is not `existsSync`, and is still an entry in the way. */
function isLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}
