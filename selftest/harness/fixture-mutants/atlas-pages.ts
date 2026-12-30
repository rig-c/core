import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { type ValidateReport } from '../../../src/validate.ts';
import { PNG_SIGNATURE, pngChunk } from '../../../tools/plate.ts';
import { type Artifacts } from '../../support/artifact-edits.ts';

/** The first page line of an atlas: a path on a line of its own. */
function firstPageLine(atlasText: string): string {
  const line = atlasText.split('\n').find((l) => l.endsWith('.png'));
  if (!line) throw new Error('the fixture atlas declares no page');
  return line;
}

/**
 * The atlas with the pages `pick` chooses moved off the disk, and the names
 * they were moved to (issue #1055). A page line is the first line of a page
 * block; it is moved into a directory that is not there with its basename
 * kept, so the file is not on disk while its basename is untouched. `pick` sees
 * the block's lines, so a caller chooses a page by what the block states rather
 * than by position.
 */
function atlasWithPagesOffDisk(atlasText: string, pick: (block: readonly string[]) => boolean): { atlasText: string; moved: string[] } {
  const moved: string[] = [];
  const blocks = atlasText.split('\n\n').map((block) => {
    const lines = block.split('\n');
    if (lines[0] === '' || !pick(lines)) return block;
    lines[0] = lines[0].replace(/[^/]*$/, (base) => `not_on_disk/${base}`);
    moved.push(lines[0]);
    return lines.join('\n');
  });
  if (moved.length === 0) throw new Error('the fixture atlas has no page block the mutant picks');
  return { atlasText: blocks.join('\n\n'), moved };
}

/**
 * The atlas with the pages `pick` chooses replaced, on disk, by bytes rigc
 * cannot read as a PNG (issue #1064) — `atlasWithPagesOffDisk`'s other half.
 * Each chosen page is moved into a directory `unreadable_<tag>/` beside its
 * file, with its basename kept, and the file
 * written there is `bytes` of the real page: the page is on disk (`A17` has
 * nothing to say) and is not a PNG this tree can read.
 */
function atlasWithPagesUnreadable(
  atlasText: string,
  atlasDir: string,
  tag: string,
  bytes: (png: Uint8Array) => Uint8Array,
  pick: (block: readonly string[]) => boolean,
): { atlasText: string; moved: string[] } {
  return atlasWithPageBytes(atlasText, atlasDir, `unreadable_${tag}`, bytes, pick);
}

/**
 * `atlasWithPagesUnreadable` with the directory named by the caller — for an
 * edit that leaves the page readable (issue #1074's tolerance), which a
 * directory called `unreadable_` would misdescribe.
 */
function atlasWithPageBytes(
  atlasText: string,
  atlasDir: string,
  dir: string,
  bytes: (png: Uint8Array) => Uint8Array,
  pick: (block: readonly string[]) => boolean,
): { atlasText: string; moved: string[] } {
  const moved: string[] = [];
  const blocks = atlasText.split('\n\n').map((block) => {
    const lines = block.split('\n');
    if (lines[0] === '' || !pick(lines)) return block;
    const was = lines[0];
    lines[0] = was.replace(/[^/]*$/, (base) => `${dir}/${base}`);
    const target = resolve(atlasDir, lines[0]);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes(readFileSync(resolve(atlasDir, was))));
    moved.push(lines[0]);
    return lines.join('\n');
  });
  if (moved.length === 0) throw new Error('the fixture atlas has no page block the mutant picks');
  return { atlasText: blocks.join('\n\n'), moved };
}

/** Text where a PNG should be: no signature at all (issue #1064's first state). */
const notAPng = (): Uint8Array => new TextEncoder().encode('this page is text, not an image\n');

/**
 * The page cut halfway through its first IDAT chunk's data (issue #1064's
 * second state): the signature and IHDR intact, the pixel data short. The cut
 * is placed by the file's own chunk walk, not at a byte count typed here.
 */
function cutInsideFirstIdat(png: Uint8Array): Uint8Array {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  for (let at = PNG_SIGNATURE.length; at + 8 <= png.length; ) {
    const length = view.getUint32(at);
    if (String.fromCharCode(png[at + 4], png[at + 5], png[at + 6], png[at + 7]) === 'IDAT') return png.slice(0, at + 8 + Math.floor(length / 2));
    at += 12 + length;
  }
  throw new Error('the fixture page has no IDAT chunk to cut');
}

/** A PNG's chunks as the file's own walk finds them: type and data. */
function pngChunks(png: Uint8Array): Array<{ type: string; body: Uint8Array }> {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const out: Array<{ type: string; body: Uint8Array }> = [];
  for (let at = PNG_SIGNATURE.length; at + 8 <= png.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(png[at + 4], png[at + 5], png[at + 6], png[at + 7]);
    // A copy, not `slice`: on a `Buffer` that is a view into a shared pool, and an edit would land outside the chunk.
    out.push({ type, body: new Uint8Array(png.subarray(at + 8, at + 8 + length)) });
    if (type === 'IEND') break;
    at += 12 + length;
  }
  return out;
}

/** The PNG rebuilt from `chunks`, every CRC computed — so the only thing wrong with an edited file is the edit. */
function pngOfChunks(chunks: ReadonlyArray<{ type: string; body: Uint8Array }>): Uint8Array {
  const parts = [PNG_SIGNATURE, ...chunks.map((c) => pngChunk(c.type, c.body))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/**
 * The page with its IHDR width (`axis` 0) or height (`axis` 1) stated as 0
 * and the CRC recomputed (issue #1073): every chunk intact, and the file a PNG
 * of no texels, which the format forbids.
 */
function zeroDimension(axis: 0 | 1): (png: Uint8Array) => Uint8Array {
  return (png) =>
    pngOfChunks(
      pngChunks(png).map((c) => {
        if (c.type !== 'IHDR') return c;
        const body = c.body.slice();
        new DataView(body.buffer).setUint32(axis * 4, 0);
        return { ...c, body };
      }),
    );
}

/**
 * The page with the second half of its first IDAT's data inverted and the
 * chunk's CRC recomputed (issue #1074): the signature, IHDR, the chunk walk
 * and the zlib header intact, the compressed stream past them broken. The
 * half is found by the file's own walk, not typed here.
 */
function brokenStream(png: Uint8Array): Uint8Array {
  let first = true;
  return pngOfChunks(
    pngChunks(png).map((c) => {
      if (c.type !== 'IDAT' || !first) return c;
      first = false;
      const body = c.body.slice();
      for (let i = body.length >> 1; i < body.length; i++) body[i] ^= 0xff;
      return { ...c, body };
    }),
  );
}

/**
 * The page with its compressed stream re-cut into three IDAT chunks, every
 * CRC computed (issue #1074's tolerance): a legal file holding the same image
 * — the format makes the stream the concatenation of every IDAT — which a
 * stream check that inflated one chunk alone would refuse.
 */
function streamInThreeIdats(png: Uint8Array): Uint8Array {
  const chunks = pngChunks(png);
  const data = chunks.filter((c) => c.type === 'IDAT').map((c) => c.body);
  const stream = new Uint8Array(data.reduce((n, d) => n + d.length, 0));
  let at = 0;
  for (const d of data) {
    stream.set(d, at);
    at += d.length;
  }
  const firstIdat = chunks.findIndex((c) => c.type === 'IDAT');
  if (firstIdat < 0 || stream.length < 3) throw new Error('the fixture page has no stream to re-cut');
  const third = Math.ceil(stream.length / 3);
  const idats = [0, 1, 2].map((i) => ({ type: 'IDAT', body: stream.slice(i * third, (i + 1) * third) }));
  return pngOfChunks([...chunks.slice(0, firstIdat), ...idats, ...chunks.filter((c, i) => i > firstIdat && c.type !== 'IDAT')]);
}

/**
 * What the report must print on a build whose pages in `moved` are on disk and
 * cannot be read as PNG (issue #1064): A06 FAILs once per page naming it, A17
 * PASSes (every file is there), A19 raises no failure and SKIPs with a reason
 * carrying `a19` and pointing at A06 — and each moved page is named by exactly
 * one failure line of the whole report, A06's, whose subject the file is.
 */
function pagesUnreadableHold(report: ValidateReport, moved: readonly string[], a19: string): { held: boolean; read: string } {
  const A06 = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';
  const A19 = 'A19_OVERLAY_PNGS_HAVE_ALPHA';
  const reasonOf = (code: string): string => report.skipped.find((s) => s.assertion === code)?.reason ?? '';
  const verdictOf = (code: string): string =>
    report.passed.includes(code) ? 'PASS' : report.failures.some((f) => f.assertion === code) ? 'FAIL' : reasonOf(code) !== '' ? 'SKIP' : 'nothing';
  const namings = moved.map((name) => report.failures.filter((f) => f.detail.includes(`"${name}"`)));
  const a06 = report.failures.filter((f) => f.assertion === A06);
  const held =
    verdictOf(A19) === 'SKIP' &&
    reasonOf(A19).includes(a19) &&
    reasonOf(A19).includes(A06) &&
    verdictOf('A17_ATLAS_PAGE_FILES_EXIST') === 'PASS' &&
    a06.length === moved.length &&
    a06.every((f) => f.detail.includes('cannot be read as PNG')) &&
    namings.every((lines) => lines.length === 1 && lines[0].assertion === A06);
  return {
    held,
    read:
      `${moved.length} page(s) unreadable on disk; A06 failed ${a06.length} time(s); A17 ${verdictOf('A17_ATLAS_PAGE_FILES_EXIST')}; ` +
      `each page named by [${namings.map((lines) => lines.map((f) => f.assertion.slice(0, 3)).join('+') || 'nothing').join(', ')}]; ` +
      `A19 ${verdictOf(A19)}: ${reasonOf(A19)}`,
  };
}

/** M12d/M12e's break: the first page block that is not the base plate's, made unreadable on disk. */
function unreadableFirstPartPage(a: Artifacts, atlasDir: string, tag: string, bytes: (png: Uint8Array) => Uint8Array): { atlasText: string; moved: string[] } {
  return firstPartPageAs(a, atlasDir, `unreadable_${tag}`, bytes);
}

/** The first page block that is not the base plate's, rewritten as `bytes` of itself under `dir/`. */
function firstPartPageAs(a: Artifacts, atlasDir: string, dir: string, bytes: (png: Uint8Array) => Uint8Array): { atlasText: string; moved: string[] } {
  const base = coversTheStage(a.atlasText);
  let first = true;
  return atlasWithPageBytes(a.atlasText, atlasDir, dir, bytes, (block) => {
    if (!first || base(block)) return false;
    first = false;
    return true;
  });
}

/** M12d/M12e's reading: the moved page named once, by A06, and A19's SKIP counted off the broken atlas. */
function unreadableFirstPartPageHold(report: ValidateReport, broken: Artifacts, tag: string): { held: boolean; read: string } {
  const blocks = broken.atlasText.split('\n\n');
  const withParts = blocks.filter((block) => !coversTheStage(broken.atlasText)(block.split('\n'))).length;
  const moved = broken.atlasText.split('\n').filter((line) => line.includes(`/unreadable_${tag}/`));
  return pagesUnreadableHold(
    report,
    moved,
    `1 of the ${withParts} page(s) carrying a part were not read — "${moved[0]}" — because the file cannot be read as PNG`,
  );
}

/**
 * A #1064 reading, and that A06's one line about the page says `phrase` —
 * what M12f–M12h add to it: the route is #1064's, the sentence is the card's.
 */
function saidByA06(hold: { held: boolean; read: string }, report: ValidateReport, phrase: string): { held: boolean; read: string } {
  const said = report.failures.filter((f) => f.assertion === 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG' && f.detail.includes(phrase)).length;
  return { held: hold.held && said === 1, read: `${hold.read}; A06 lines saying ${JSON.stringify(phrase)}: ${said}` };
}

/** Where M12i wrote its re-cut page, for its reading to open (a reading sees the report and the atlas, not the directory). */
const M12I_WRITTEN: string[] = [];

/**
 * Whether a page block holds the region that covers the skeleton's whole stage — the base plate's page (`M77`'s reading).
 *
 * ⚠️ Read off the atlas, not the header: since issue #907 the header carries the setup-pose bounding box, which on a
 * fixture whose base plate covers its crop is the stage give or take a float32 step and need not equal it. The
 * fixtures emit one part per page, and the base plate is the part as large as the crop — no part is larger — so the
 * stage-covering page is the one whose `bounds` state the largest extent of any page.
 */
function coversTheStage(atlasText: string): (block: readonly string[]) => boolean {
  const { width, height } = stageOfAtlas(atlasText);
  return (block) => block.includes(`bounds: 0, 0, ${width}, ${height}`);
}

/** A fixture's stage read off its atlas (`coversTheStage`'s reading): the largest extent any page's region states at the page origin. */
function stageOfAtlas(atlasText: string): { width: number; height: number } {
  const extents = [...atlasText.matchAll(/^\s*bounds:\s*0,\s*0,\s*(\d+),\s*(\d+)\s*$/gm)].map((m) => [Number(m[1]), Number(m[2])]);
  const [width, height] = extents.reduce((best, e) => (e[0] * e[1] > best[0] * best[1] ? e : best), [0, 0]);
  return { width, height };
}

/**
 * What `A06` and `A19` must print on a build whose pages in `moved` are not on
 * disk (issue #1055): no PASS and no FAIL of either, a SKIP whose reason
 * carries `a06`/`a19` and points at A17, and each moved page named by exactly
 * one failure line of the whole report — A17's, whose subject it is.
 */
function pagesOffDiskHold(report: ValidateReport, moved: readonly string[], a06: string, a19: string): { held: boolean; read: string } {
  const reasonOf = (code: string): string => report.skipped.find((s) => s.assertion === code)?.reason ?? '';
  const verdictOf = (code: string): string =>
    report.passed.includes(code) ? 'PASS' : report.failures.some((f) => f.assertion === code) ? 'FAIL' : reasonOf(code) !== '' ? 'SKIP' : 'nothing';
  const namings = moved.map((name) => report.failures.filter((f) => f.detail.includes(`"${name}"`)));
  const a17 = report.failures.filter((f) => f.assertion === 'A17_ATLAS_PAGE_FILES_EXIST');
  const said = (code: string, want: string): boolean =>
    verdictOf(code) === 'SKIP' && reasonOf(code).includes(want) && reasonOf(code).includes('A17_ATLAS_PAGE_FILES_EXIST');
  const held =
    said('A06_ATLAS_PAGE_SIZE_MATCHES_PNG', a06) &&
    said('A19_OVERLAY_PNGS_HAVE_ALPHA', a19) &&
    a17.length === moved.length &&
    namings.every((lines) => lines.length === 1 && lines[0].assertion === 'A17_ATLAS_PAGE_FILES_EXIST');
  return {
    held,
    read:
      `${moved.length} page(s) off disk; A17 failed ${a17.length} time(s); each page named by [${namings.map((lines) => lines.map((f) => f.assertion.slice(0, 3)).join('+') || 'nothing').join(', ')}]; ` +
      `A06 ${verdictOf('A06_ATLAS_PAGE_SIZE_MATCHES_PNG')}: ${reasonOf('A06_ATLAS_PAGE_SIZE_MATCHES_PNG')}; ` +
      `A19 ${verdictOf('A19_OVERLAY_PNGS_HAVE_ALPHA')}: ${reasonOf('A19_OVERLAY_PNGS_HAVE_ALPHA')}`,
  };
}

/** The first region name in an atlas: the line right after its page's `pma:`. */
function firstRegionName(atlasText: string): string {
  const lines = atlasText.split('\n');
  const at = lines.findIndex((l) => l.startsWith('pma: '));
  if (at < 0 || !lines[at + 1]) throw new Error('the fixture atlas declares no region');
  return lines[at + 1];
}

export {
  firstPageLine,
  atlasWithPagesOffDisk,
  atlasWithPagesUnreadable,
  notAPng,
  cutInsideFirstIdat,
  pngChunks,
  zeroDimension,
  brokenStream,
  streamInThreeIdats,
  unreadableFirstPartPage,
  firstPartPageAs,
  unreadableFirstPartPageHold,
  saidByA06,
  M12I_WRITTEN,
  coversTheStage,
  stageOfAtlas,
  pagesOffDiskHold,
  firstRegionName,
};
