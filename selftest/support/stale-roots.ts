import { existsSync, lstatSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The name a run root has and nothing else directly under `tmpdir()` has
 * (issue #1156): `rigc-selftest-` and the six characters `mkdtemp` appends.
 * Exactly that shape rather than the prefix and anything after it, because a
 * `rigc-selftest-units-XXXXXX` directly under `tmpdir()` is not a directory
 * this harness makes there any more, and a sweep is only ever entitled to the
 * one name it makes — and to the name a sweep gives a root it has claimed
 * (`.swept-<pid>`, see `sweepStaleRoots`), so a sweeper killed halfway through
 * a removal leaves something the next sweep still finds.
 */
const STALE_ROOT_NAME = /^rigc-selftest-[A-Za-z0-9]{6}(?:\.swept-\d+)?$/;

/**
 * How long a run root must have gone untouched before a later run removes it
 * (issue #1156). A root's modification time moves when an entry directly
 * inside it is made or removed, so the age counts from the run's last direct
 * child, never from its start, and the gap it must outlast is the longest a
 * live run goes without making or removing one — at most the run itself, the
 * longest of which measured on one machine is 1,378 s (#1122). Read on a
 * `--only render-hashes,packer,core --jobs 2` run of 563 s at load 6 to 8, the
 * longest stretch any root went unmoved was 96 s (the parent's; a `--unit`
 * child's root that is never touched after it is made lived at most 39 s). 24 h
 * is the longest run 62 times over, which also covers a loaded machine and one
 * that slept through part of a run; a longer age costs one directory entry
 * per killed run for the extra time, a shorter one risks a live run's root.
 */
const STALE_ROOT_AGE_HOURS = 24;

/** What one sweep did: the roots it removed and the bytes of the files they held, and each it found stale and could not remove, with the reason. */
interface StaleSweep {
  removed: string[];
  bytes: number;
  failed: string[];
}

/**
 * The bytes of the files under `path`, read with `lstat` so a link is counted
 * as itself and never followed; an entry gone before it is read counts 0.
 * Walked before a stale root is removed because it is cheap beside the
 * removal: over a root a killed `--only path-slider` run left (985 entries),
 * 26 ms against the removal's 86 ms (medians of 9, issue #1156).
 */
function treeBytes(path: string): number {
  let stat: ReturnType<typeof lstatSync>;
  try {
    stat = lstatSync(path);
  } catch {
    return 0;
  }
  if (!stat.isDirectory()) return stat.size;
  let entries: string[] = [];
  try {
    entries = readdirSync(path);
  } catch {
    return 0;
  }
  let bytes = 0;
  for (const entry of entries) bytes += treeBytes(join(path, entry));
  return bytes;
}

/**
 * Remove every directory directly in `dir` whose name `name` matches and whose
 * modification time is more than `ageMs` before `now` (issue #1156) — the roots
 * runs killed by a signal left. Pure of the clock: `now` and `ageMs` are
 * handed in, so `TY44` plants a sweep that ignores the age or widens the name
 * by calling this with another value rather than by editing it.
 *
 * Only real directories: an entry is read with `lstat`, so a symlink of a
 * root's name is neither followed nor removed — the harness makes directories
 * there and never links, so a link is something else's, and following it
 * would delete what it points to.
 *
 * Losing a race is not an error, and is made impossible to mistake for one: a
 * stale root is first CLAIMED by renaming it to `<name>.swept-<pid>`, which
 * succeeds for exactly one of n sweepers, and only the claimant walks and
 * removes it; a sweeper whose rename finds the root gone (`ENOENT`) skips it.
 * Measured without the claim, four sweepers over forty stale roots each
 * removed ten and three of them reported six roots "still present after
 * removal" — `rmSync` returned while another process was mid-way through the
 * same tree. A root still present after its claimant's removal is reported
 * with the error, never thrown: a sweep that cannot clean up after another run
 * has no reason to stop this one.
 */
function sweepStaleRoots(dir: string, now: number, ageMs: number, name: RegExp = STALE_ROOT_NAME): StaleSweep {
  const swept: StaleSweep = { removed: [], bytes: 0, failed: [] };
  for (const entry of readdirSync(dir).sort()) {
    if (!name.test(entry)) continue;
    const path = join(dir, entry);
    let stat: ReturnType<typeof lstatSync>;
    try {
      stat = lstatSync(path);
    } catch {
      continue;
    }
    if (!stat.isDirectory() || now - stat.mtimeMs <= ageMs) continue;
    const claimed = join(dir, `${entry.replace(/\.swept-\d+$/, '')}.swept-${process.pid}`);
    try {
      renameSync(path, claimed);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') swept.failed.push(`${path}: ${(err as Error).message}`);
      continue;
    }
    const bytes = treeBytes(claimed);
    let error = '';
    try {
      rmSync(claimed, { recursive: true, force: true });
    } catch (err) {
      error = (err as Error).message;
    }
    if (existsSync(claimed)) swept.failed.push(`${claimed}: ${error || 'still present after removal'}`);
    else {
      swept.removed.push(entry);
      swept.bytes += bytes;
    }
  }
  return swept;
}

export { STALE_ROOT_AGE_HOURS, STALE_ROOT_NAME, sweepStaleRoots };
