import { readdirSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Every motion spec committed to this repository, for the corpus control.
 *
 * "Committed" is read off the disk, so what the walk skips is part of the claim:
 * `node_modules` and the fetched `examples/` corpus are not this repository's
 * specs; `scratch/` is the gitignored local-only preservation area (its README
 * says so) and may hold anything; a dot-directory is somebody's tooling. And the
 * walk reads entries with `lstat`, not `stat`: a tree preserved under `scratch/`
 * carried a symlink whose target had not travelled with it, `statSync` threw
 * ENOENT on the link, and the whole suite exited 1 on a file no assertion was
 * reading (2026-09-04). A link is not a committed file either way, so it is
 * skipped rather than followed.
 */
function everySpec(dir: string, marker: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir).sort()) {
    if (name === 'node_modules' || name === 'examples' || name === 'scratch' || name.startsWith('.')) continue;
    const path = join(dir, name);
    const entry = lstatSync(path);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      everySpec(path, marker, out);
      continue;
    }
    if (!name.endsWith('.json')) continue;
    if (readFileSync(path, 'utf8').includes(marker)) out.push(path);
  }
  return out;
}

export { everySpec };
