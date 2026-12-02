import { reportCase } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { trackedFiles } from '../support/tracked-paths.ts';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NPM_ALWAYS_SHIPS, type DocLink, relativeLinks, expandShippedSet } from '../support/package-paths.ts';

/**
 * The relative links of the shipped docs that point at nothing a reader can reach.
 *
 * README.md is the package page, rendered against the repository, so its links
 * are held to `inRepository`; every other shipped doc is read from an installed
 * copy and held to `ships`. A link that leaves the repository is dead for both.
 */
function deadShippedDocLinks(
  links: DocLink[],
  ships: (path: string) => boolean,
  inRepository: (path: string) => boolean,
): DocLink[] {
  return links.filter(
    (link) => link.resolved === null || !(link.doc === 'README.md' ? inRepository(link.resolved) : ships(link.resolved)),
  );
}

function runShippedDocSuite(): number {
  console.log('\n── the published package\'s own links (issue #333) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const root = ROOT;
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { files?: string[] };
  const allowlist = pkg.files ?? [];
  const { shipped, unreadable } = expandShippedSet(root, allowlist);

  /** A target ships when it IS a shipped file, or is a directory some shipped file sits under. */
  const shipsToo = (path: string): boolean =>
    shipped.has(path) || [...shipped].some((file) => file.startsWith(`${path}/`));

  const docs = [...shipped].filter((file) => file.endsWith('.md')).sort();
  const links = docs.flatMap((doc) => relativeLinks(root, doc));

  // The scan is derived at every step — which docs, which links, which targets —
  // so it needs a floor before it is allowed to conclude anything. Without one,
  // a regex that matched nothing and an allowlist that read as empty would both
  // print green, which is the shape of false pass this whole file exists against.
  const mdInAllowlist = allowlist.filter((entry) => entry.endsWith('.md'));
  const missedDoc = mdInAllowlist.filter((entry) => !docs.includes(entry));
  const resolvedIntoTheSet = links.filter((link) => link.resolved !== null && shipsToo(link.resolved)).length;
  say(
    'PKG01_THE_SHIPPED_DOC_SCAN_READ_THE_ALLOWLIST_AND_THE_DOCS',
    unreadable.length === 0 &&
      missedDoc.length === 0 &&
      docs.includes('README.md') &&
      docs.length >= mdInAllowlist.length + 1 &&
      links.length > 0 &&
      resolvedIntoTheSet > 0,
    unreadable.length > 0
      ? `\`files\` entries this scan could not expand: ${unreadable.join('; ')}`
      : missedDoc.length > 0
        ? `in \`files\` and not scanned: ${missedDoc.join(', ')}`
        : `${shipped.size} shipped file(s) from ${allowlist.length} \`files\` entr(ies) plus ` +
          `${NPM_ALWAYS_SHIPS.join(', ')}; ${docs.length} shipped doc(s) (${docs.join(', ')}); ` +
          `${links.length} relative link(s) read, ${resolvedIntoTheSet} of them into the shipped set`,
    'PKG02 is a scan over a derived list, and every step of the derivation can come back empty — a `files` array ' +
      'read as absent, a directory entry left unexpanded, a link regex that matches nothing. Each of those makes ' +
      'PKG02 pass while checking nothing, so the numbers it stands on are asserted here first',
  );

  // The README is the package page: the registry renders its relative links and images against
  // the `repository` field (links at `blob/HEAD` with the anchor kept, images from the raw host —
  // read on published pages for both Markdown and HTML forms), so a README link is held to what
  // the repository tracks. Every other shipped doc is read from an installed copy and keeps the
  // packed set.
  const tracked = new Set(trackedFiles(root));
  const dead = deadShippedDocLinks(links, shipsToo, (path) => tracked.has(path) || [...tracked].some((file) => file.startsWith(`${path}/`)));
  say(
    'PKG02_A_SHIPPED_DOC_RELATIVE_LINKS_ONLY_WHAT_ALSO_SHIPS',
    dead.length === 0,
    dead.length === 0
      ? `${links.length} relative link(s) across ${docs.length} shipped doc(s) all resolve to files that ship`
      : `${dead.length} of ${links.length} relative link(s) point outside the published package (README.md: outside the repository's tracked files):\n` +
        dead
          .map(
            (link) =>
              `          ${link.doc}:${link.line}  ${link.target}  ->  ` +
              (link.resolved === null
                ? 'outside the repository'
                : existsSync(join(root, link.resolved))
                  ? `${link.resolved} (in the repository, NOT in \`files\`)`
                  : `${link.resolved} (not in the repository either)`),
          )
          .join('\n') +
        '\n          Two repairs, both already in the tree: link the absolute GitHub URL and say in the prose that ' +
        'it is repository material (issue #332), or restate the fact inline and drop the link (issue #330).',
    'a relative link in a shipped doc resolves inside `node_modules/rig-c/`, where a file outside `files` is ' +
      'not there at all — and the repository, where the file IS where the link says, is the one place the defect ' +
      'cannot be seen. Found three times before anything checked: #222, #330 and #332',
  );

  const plant = (doc: string, resolved: string | null): DocLink => ({ doc, line: 1, target: resolved ?? '../outside.md', resolved });
  const plantShips = (path: string): boolean => path === 'docs/SHIPPED.md';
  const plantTracked = (path: string): boolean => path === 'docs/SHIPPED.md' || path === 'docs/REPOSITORY_ONLY.md';
  const planted = deadShippedDocLinks(
    [
      plant('README.md', 'docs/SHIPPED.md'),
      plant('README.md', 'docs/REPOSITORY_ONLY.md'),
      plant('README.md', 'docs/NOWHERE.md'),
      plant('README.md', null),
      plant('docs/SHIPPED.md', 'docs/SHIPPED.md'),
      plant('docs/SHIPPED.md', 'docs/REPOSITORY_ONLY.md'),
      plant('docs/SHIPPED.md', null),
    ],
    plantShips,
    plantTracked,
  ).map((link) => `${link.doc} -> ${String(link.resolved)}`);
  const plantedWant = ['README.md -> docs/NOWHERE.md', 'README.md -> null', 'docs/SHIPPED.md -> docs/REPOSITORY_ONLY.md', 'docs/SHIPPED.md -> null'];
  say(
    'PKG03_THE_README_LINKS_WHAT_THE_REPOSITORY_TRACKS_AND_EVERY_OTHER_SHIPPED_DOC_ONLY_WHAT_SHIPS',
    planted.length === plantedWant.length && planted.every((entry, at) => entry === plantedWant[at]),
    `planted 7 links, refused ${planted.length}: ${planted.join('; ') || 'none'}`,
    'the two rules sit in one filter, so a slip in the README branch either lets a guide link repository-only ' +
      'material again (dead in every install) or refuses the README a link the package page resolves; the plant ' +
      'holds both directions, and a README link to a path the repository does not track stays refused',
  );

  return bad;
}

export { runShippedDocSuite };
