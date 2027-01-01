/**
 * `TextureAtlasReader.readEntry`, to the value.
 *
 * Returns null when the line is blank or carries no colon — the caller's signal
 * that this is a name line or a block separator. Four values maximum, because that is where the runtime stops (`if (i
 * === 4) return 4`) and a fifth would silently mean something here that it does
 * not mean there.
 *
 * Exported for `src/repack.ts` (issue #1169), which reads the keys a page and a
 * region state — the ones this parser drops (`filter`, `format`, `repeat`,
 * `split`, `pad`) included — with this function rather than a second spelling
 * of the format, and holds what it walked to `parseAtlasText`'s regions.
 */
export function readEntry(line: string | null): { key: string; values: string[] } | null {
  if (line === null) return null;
  const trimmed = line.trim();
  if (trimmed.length === 0) return null;
  const colon = trimmed.indexOf(':');
  if (colon === -1) return null;
  const key = trimmed.slice(0, colon).trim();
  const values: string[] = [];
  let lastMatch = colon + 1;
  for (;;) {
    const comma = trimmed.indexOf(',', lastMatch);
    if (comma === -1) {
      values.push(trimmed.slice(lastMatch).trim());
      break;
    }
    values.push(trimmed.slice(lastMatch, comma).trim());
    lastMatch = comma + 1;
    if (values.length === 4) break;
  }
  return { key, values };
}
