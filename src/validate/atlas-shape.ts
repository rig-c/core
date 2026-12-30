/** A07 checks page boundaries before the atlas loader discards whitespace. */
export function* atlasShapeFindings(atlasLines: readonly string[]): Generator<string> {
  // A blank line at either END of the file is named as that end (issues #803,
  // #810), and a run of them is one finding stating its length. They are taken
  // off both ends before the walk below, so the walk sees the page blocks and
  // the blank lines between them and nothing else: a blank line after the last
  // region is not a page block, and "consecutive blank lines" and "the last
  // page block declares no region" are about blocks. `TextureAtlas` reads a
  // blank at either end as nothing (`TextureAtlas.js:98-100` skips the leading
  // run, `:116-118` ends a page block on each blank line), and rigc writes
  // neither (`writeAtlasText`, and `--atlas-in` through `canonicalAtlasShape`),
  // so a file that has one was written by something else and is refused.
  let leading = 0;
  while (leading < atlasLines.length && atlasLines[leading].trim().length === 0) leading++;
  if (leading > 0) {
    yield `line 1: the file begins with ${leading === 1 ? 'a blank line' : `${leading} blank lines`}`;
  }
  let trailing = 0;
  while (trailing < atlasLines.length - leading && atlasLines[atlasLines.length - 1 - trailing].trim().length === 0) trailing++;
  const blockEnd = atlasLines.length - trailing;
  let expectPage = true;
  let sawRegionForPage = false;
  for (let i = leading; i < blockEnd; i++) {
    const line = atlasLines[i];
    if (line.trim().length === 0) {
      if (expectPage) yield `line ${i + 1}: consecutive blank lines`;
      else if (!sawRegionForPage) {
        yield `line ${i + 1}: blank line before this page had any region`;
      }
      expectPage = true;
      sawRegionForPage = false;
      continue;
    }
    if (expectPage) {
      expectPage = false;
      continue; // page name line
    }
    if (line.includes(':')) continue; // key: value line
    // A bare non-key line is a region name, and it is used untrimmed.
    if (line !== line.trim()) {
      yield `line ${i + 1}: region name has stray whitespace: ${JSON.stringify(line)}`;
    }
    sawRegionForPage = true;
  }
  if (!sawRegionForPage) yield 'the last page block declares no region';
  if (trailing > 0) {
    yield `line ${blockEnd + 1}: the file ends with ${trailing === 1 ? 'a blank line' : `${trailing} blank lines`}`;
  }
}
