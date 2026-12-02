import { trackedFiles } from './tracked-paths.ts';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

// ---------------------------------------------------------------------------
// the published package's own links — issue #333
// ---------------------------------------------------------------------------
//
// ⭐ The published package is an allowlist, not the repository. A shipped doc
// that RELATIVE-links a file which does not ship resolves to nothing at all
// inside `node_modules/rig-c/` — a dead pointer that is invisible here,
// because in the repository the file is right where the link says. It is the one
// class of doc defect that a reader of this checkout structurally cannot see.
//
// 🚨 It was found three times before anything checked for it: the README's six
// dead published links (#222), RIGGING → BENCHMARK (#330) and AUTHORING →
// BENCHMARK (#332), the last two on the same day. So it regrows, and the two
// repairs the earlier fixes established are both still available and are what
// the refusal names:
//
//   1. an absolute GitHub URL, for material that belongs to the repository and
//      is not going to ship — `#332`'s form, which also says so in the prose;
//   2. restating the fact inline and dropping the link — `#330`'s form, for a
//      pointer that existed to carry one sentence.
//
// ⚠️ Scope, stated because both edges matter. Anchor-only links (`#section`) and
// absolute URLs pass — neither resolves through the filesystem. Image links are
// in scope, being the same failure mode with a broken picture instead of a
// broken link. Fenced code blocks are skipped: a relative path inside one is
// example text, not a link. The remaining hole is a link inside an INLINE code
// span, which would be read as a link and refused — a false refusal, which is
// the safe direction, and the repair is to fence the example.
// ---------------------------------------------------------------------------

/**
 * The files `npm publish` ships on top of `files`, whatever that array says.
 *
 * npm adds these unconditionally, so they are part of the shipped set for the
 * purpose of resolving a link INTO them — the README in particular, which is
 * what several docs point back at. Recorded here rather than derived because the
 * scan has to work in a fresh clone with no npm on PATH; verified against
 * `npm pack --dry-run` (npm 10.9.7, 46 files) on 2026-09-03, which ships exactly
 * these three beyond the allowlist and no CHANGELOG. Re-run that command if npm
 * changes what it forces.
 */
const NPM_ALWAYS_SHIPS = ['package.json', 'README.md', 'LICENSE'];

/** One relative link found in a doc: where it was written and where it points. */
interface DocLink {
  doc: string;
  line: number;
  /** The link target exactly as written, fragment and all. */
  target: string;
  /** Repo-relative path the target resolves to, or null when it escapes the repository. */
  resolved: string | null;
}

/**
 * Every RELATIVE link target in one markdown file, with its line number.
 *
 * Three spellings, because supporting one silently would leave the others as a
 * hole rather than a refusal:
 *
 *   - inline links and images — `[t](x)`, `![a](x)`, `[t](<x>)`, `[t](x "title")`
 *   - reference definitions — `[label]: x`
 *   - inline HTML attributes — `<img src="x">`, `<a href="x">`
 *
 * ⭐ The third is not hypothetical padding: **every image in README.md is an HTML
 * `<img>` tag**, so a check that read only markdown syntax would cover none of
 * them. They are relative paths, and PKG02 holds each to a file the repository
 * tracks — the README is the package page, which renders a relative image from
 * the repository rather than from the installed copy.
 *
 * Anchor-only targets, absolute URLs and protocol-relative URLs drop out here:
 * none of them resolves through the filesystem, so none of them can be a link to
 * a file that did not ship.
 */
function relativeLinks(root: string, doc: string): DocLink[] {
  const found: DocLink[] = [];
  const lines = readFileSync(join(root, doc), 'utf8').split('\n');
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const marker = /^ {0,3}(```+|~~~+)/.exec(line);
    if (marker !== null) {
      // Closed only by its own character, so a ``` inside a ~~~ block stays inside it.
      if (fence === null) fence = marker[1][0];
      else if (marker[1][0] === fence) fence = null;
      continue;
    }
    if (fence !== null) continue;
    const targets = [
      ...[...line.matchAll(/!?\[(?:[^\]\\]|\\.)*\]\(\s*(<[^>]*>|[^()\s]*)/g)].map((m) => m[1]),
      ...[...line.matchAll(/^ {0,3}\[(?:[^\]\\]|\\.)+\]:\s*(<[^>]*>|\S+)/g)].map((m) => m[1]),
      ...[...line.matchAll(/\b(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => m[1] ?? m[2]),
    ];
    for (const raw of targets) {
      const target = raw.startsWith('<') ? raw.slice(1, -1) : raw;
      if (target === '' || target.startsWith('#') || target.startsWith('//') || /^[a-z][a-z\d+.-]*:/i.test(target)) {
        continue;
      }
      let path: string;
      try {
        path = decodeURIComponent(target.split('#')[0].split('?')[0]);
      } catch {
        path = target.split('#')[0].split('?')[0];
      }
      if (path === '') continue;
      const rel = relative(root, resolve(root, dirname(doc), path)).replace(/\/$/, '');
      found.push({ doc, line: i + 1, target, resolved: rel === '' || rel.startsWith('..') ? null : rel });
    }
  }
  return found;
}

/**
 * The published package's file set, expanded rather than guessed.
 *
 * An entry this expander cannot read comes back in `unreadable` so the caller can
 * refuse it by name: an unexpanded pattern would silently SHRINK the set, and
 * every question asked of the files it should have covered would then be answered
 * for the wrong reason. Two suites derive from this — PKG02 (links out of a
 * shipped doc) and the currency gate below (claims made inside one) — and both
 * need the same set, so it is computed in one place.
 */
function expandShippedSet(root: string, allowlist: string[]): { shipped: Set<string>; unreadable: string[] } {
  const shipped = new Set(NPM_ALWAYS_SHIPS);
  const unreadable: string[] = [];
  const tracked = trackedFiles(root);
  for (const entry of allowlist) {
    if (/[*?[\]{}!]/.test(entry)) {
      unreadable.push(`${entry} (a pattern this expander does not read — teach it, or the shipped set is wrong)`);
      continue;
    }
    if (!existsSync(join(root, entry))) {
      unreadable.push(`${entry} (in \`files\` and not on disk)`);
      continue;
    }
    // A directory entry expands to what git tracks under it (issue #827): npm
    // would pack an untracked file too, but the package is packed from a checkout.
    if (statSync(join(root, entry)).isDirectory()) for (const file of tracked.filter((path) => path.startsWith(`${entry}/`))) shipped.add(file);
    else shipped.add(entry);
  }
  return { shipped, unreadable };
}

/**
 * The name a tree's package installs under, read from that tree's own
 * `package.json` and never written into a control (issue #1258): the package
 * was renamed once, and every `node_modules/<name>/` a doc prints, a simulated
 * install lays down and a smoke run asks the registry for is spelled from it.
 */
function packageNameOf(dir: string): string {
  const name = (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name?: unknown }).name;
  if (typeof name !== 'string' || name === '') throw new Error(`selftest: ${join(dir, 'package.json')} declares no name, so there is no installed path to read`);
  return name;
}

/** `node_modules/<name>/<path>` as a doc prints it, the path captured — after a word boundary when `bounded`. */
function installedPathPattern(name: string, path: string, bounded = false): RegExp {
  return new RegExp(`${bounded ? '\\b' : ''}node_modules\\/${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\/(${path})`, 'g');
}

export { NPM_ALWAYS_SHIPS, relativeLinks, expandShippedSet, packageNameOf, installedPathPattern };
export type { DocLink };
