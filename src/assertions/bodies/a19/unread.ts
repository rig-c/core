/**
 * The SKIP's reason over the pages carrying a part that this rule did not
 * read: `missing` (not on disk, which A17 names — issue #1055) and
 * `unreadable` (on disk and not a PNG rigc can read, which A06 names — issue
 * #1064). With only missing pages it is #1055's sentence to the byte; each
 * group names its own owner, so one file is pointed at the one rule that
 * names it.
 */
export function unreadAlpha(pagesWithParts: number, missing: readonly string[], unreadable: readonly string[]): string {
  const A17 = 'A17_ATLAS_PAGE_FILES_EXIST';
  const A06 = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';
  const names = (pages: readonly string[]): string => pages.map((name) => JSON.stringify(name)).join(', ');
  const total = missing.length + unreadable.length;
  if (total === pagesWithParts) {
    if (unreadable.length === 0) {
      return (
        `no part's alpha was read: none of the ${pagesWithParts} page file(s) carrying a part is on disk, which ` +
        `${A17} names file by file, and that is not a pass while every part is unread`
      );
    }
    if (missing.length === 0) {
      return (
        `no part's alpha was read: none of the ${pagesWithParts} page file(s) carrying a part can be read as PNG, ` +
        `which ${A06} names file by file, and that is not a pass while every part is unread`
      );
    }
    return (
      `no part's alpha was read: of the ${pagesWithParts} page file(s) carrying a part, ${missing.length} are not ` +
      `on disk, which ${A17} names file by file, and ${unreadable.length} cannot be read as PNG, which ${A06} ` +
      'names file by file, and that is not a pass while every part is unread'
    );
  }
  const because = [
    ...(missing.length > 0 ? [`${names(missing)} — because the file is not on disk, which ${A17} names`] : []),
    ...(unreadable.length > 0 ? [`${names(unreadable)} — because the file cannot be read as PNG, which ${A06} names`] : []),
  ].join(', and — ');
  return (
    `${total} of the ${pagesWithParts} page(s) carrying a part were not read — ${because}. Every part on the ` +
    `${pagesWithParts - total} page(s) that were read can draw a transparent pixel, and that is not a pass while ` +
    "a part's alpha is unread"
  );
}
