import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The files the repository tracks and the working tree still has, repo-relative,
 * in `git ls-files` order.
 *
 * ⭐ This is the population of every control that reads the tree's TEXT and
 * calls it the tree (issue #827). A directory walk reads the machine instead: a
 * squad's untracked `PR_BODY.md` at the root, describing the part its change
 * moved, turned `CUR110` red on a commit that contains no such file and that CI
 * passed. The package is packed from a checkout, so a file git does not track
 * ships in no release either. A path git tracks and the tree has deleted is left
 * out, because the tree being measured does not have it.
 *
 * git failing to answer is thrown rather than returned as an empty list: every
 * caller would read an empty universe as a clean one.
 */
function trackedFiles(root: string): string[] {
  const listed = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 });
  if (listed.error !== undefined || listed.status !== 0) {
    throw new Error(
      `git could not list the tracked files under ${root} (${listed.error?.message ?? `exit ${String(listed.status)}: ${listed.stderr.toString('utf8').trim()}`})`,
    );
  }
  return listed.stdout
    .toString('utf8')
    .split('\u0000')
    .filter((path) => path !== '' && existsSync(join(root, path)));
}

/** The tracked files directly inside `dir` (`.` is the root) whose name passes `keep`, repo-relative and sorted. */
function trackedIn(root: string, dir: string, keep: (name: string) => boolean): string[] {
  const prefix = dir === '.' ? '' : `${dir}/`;
  return trackedFiles(root)
    .filter((path) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/') && keep(path.slice(prefix.length)))
    .sort();
}

/** Source checks on the rig spec include the declarations behind its public entry. */
export function rigSources(root: string): string[] {
  return ['src/rig.ts', ...trackedFiles(root).filter((path) => path.startsWith('src/rig/') && path.endsWith('.ts'))];
}

// Readers of spec declarations and their comments must follow the types facade.
function typeSources(root: string): string[] {
  return trackedFiles(root).filter((rel) => rel === 'src/types.ts' || (rel.startsWith('src/types/') && rel.endsWith('.ts')));
}

export { trackedFiles, trackedIn, typeSources };
