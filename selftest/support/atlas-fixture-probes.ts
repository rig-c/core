import { type TextureAtlasRegion, MeshAttachment } from '@esotericsoftware/spine-core';
import type { Fixture } from '../../fixtures/public.ts';
import { writeFileSync, mkdirSync, mkdtempSync, copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { harnessTemp } from './harness-temp.ts';
import { optsForFixture, OVERLAY } from './legacy-fixtures.ts';
import { writeProbePng } from './probe-rig.ts';
import { seriesFrame } from './series-probe.ts';
import type { ModelTwin } from './supplier-journal.ts';
import { packAtlas, DEFAULT_PADDING, parseAtlasText } from '../../src/atlas.ts';
import { compile } from '../../src/compile.ts';
import { pagesOfAtlas } from '../../src/model.ts';
import type { CompiledImage, CompileResult } from '../../src/types.ts';

/**
 * The twin of an edit to the ATLAS text (issue #1025, cut 4c-1): the document's
 * `pages` as the writer spells them from the atlas the call was handed —
 * `pagesOfAtlas`, the one function `build` writes that section with — so the
 * wrongness reaches the model through the section's own derivation rather than
 * a hand-written copy of each edit. Since issue #1026 each page's `pma` and
 * `scale` are in the section too, so an edit of either reaches the model the
 * same way — `M15`'s `pma: true` among them.
 */
const ATLAS_EDIT_TWIN: ModelTwin = {
  forge: (doc, call) => {
    doc.pages = pagesOfAtlas(call.atlasText);
  },
};

/**
 * The frame sizes of the unequal series pack (issue #795): chosen, all
 * different, and the first is the size the probe states — the setup frame's,
 * which is what an editor writes for a series that mixes image sizes.
 */
const SERIES_PACK_SIZES = [16, 24, 32] as const;

/**
 * A pack holding the series probe's frames at `sizes`, square, left to right on
 * one page, each with an `offsets` line stating its original size. `trim`
 * takes that many texels off every edge of each region, so the region's bounds
 * and its original size are two different numbers and a reader of one cannot
 * pass for a reader of the other.
 */
function writeSeriesPack(dir: string, sizes: readonly number[], trim = 0): string {
  const width = sizes.reduce((sum, size) => sum + size, 0);
  const height = Math.max(...sizes);
  writeProbePng(join(dir, 'series_pack.png'), width, height, [90, 60, 40, 255]);
  let x = 0;
  const regions = sizes.map((size, i) => {
    const block =
      `${seriesFrame(i)}\n\tbounds: ${x + trim}, ${trim}, ${size - 2 * trim}, ${size - 2 * trim}\n` +
      `\toffsets: ${trim}, ${trim}, ${size}, ${size}\n`;
    x += size;
    return block;
  });
  const path = join(dir, 'series_pack.atlas');
  writeFileSync(path, `series_pack.png\n\tsize: ${width}, ${height}\n\tfilter: Linear, Linear\n${regions.join('')}`);
  return path;
}

/** Every image of a compile, in the shape `packAtlas` takes. */
function packInputsOf(images: CompiledImage[]): Array<{ region: string; absPath: string; width: number; height: number }> {
  return images.map((img) => ({ region: img.region, absPath: img.absPath, width: img.width, height: img.height }));
}

/**
 * The rectangle of page texels the RUNTIME samples for a region, read off
 * `MeshAttachment.computeUVs` (issue #579).
 *
 * The kept rectangle's four corner texel centres are expressed in the drawing's
 * own normalised coordinates — what a mesh vertex over that corner carries — and
 * handed to the routine that decides where a region's texels are. The page
 * texels that come back bound the region's footprint. Four corners rather than
 * every texel because the mapping is a rotation of a rectangle; `PKR02` walks
 * every texel of the same population for a different claim.
 *
 * 🔒 **It exists so that the controls below do not take their expectation from
 * `pageFootprint`, which is the function they are measuring.** That is not a
 * hypothetical: `PK56`'s first draft did exactly that, and under the 90-only
 * mutant it printed a clean list of rectangles — "each the footprint its
 * region's bounds and rotation give" — because the control's own "want" had
 * moved with the defect. Under the never-transpose mutant it went further and
 * reported PASS. An oracle inside the subject is not an oracle.
 */
function runtimePageRect(region: TextureAtlasRegion): { x: number; y: number; width: number; height: number } {
  const top = region.originalHeight - region.offsetY - region.height;
  const uvIn: number[] = [];
  for (const [x, y] of [
    [region.offsetX, top],
    [region.offsetX + region.width - 1, top],
    [region.offsetX + region.width - 1, top + region.height - 1],
    [region.offsetX, top + region.height - 1],
  ]) {
    uvIn.push((x + 0.5) / region.originalWidth, (y + 0.5) / region.originalHeight);
  }
  const uvOut = new Array<number>(uvIn.length).fill(0);
  MeshAttachment.computeUVs(region, uvIn, uvOut);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let k = 0; k < uvOut.length; k += 2) {
    const px = Math.floor(uvOut[k] * region.page.width);
    const py = Math.floor(uvOut[k + 1] * region.page.height);
    minX = Math.min(minX, px);
    maxX = Math.max(maxX, px);
    minY = Math.min(minY, py);
    maxY = Math.max(maxY, py);
  }
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** Pack a fixture's parts and write the pages, so the atlas can be loaded from disk. */
function packFixture(
  fixture: Fixture,
  padding: number,
  pageEdges: 'pot' | 'free' = 'pot',
): { dir: string; atlasText: string; result: CompileResult; pages: string[] } {
  const opts = optsForFixture(fixture);
  const result = compile(opts);
  // The default keeps its directory name, so every control that packed here
  // before `--page-edges` existed still reads and writes the same path.
  const dir = join(fixture.dir, pageEdges === 'pot' ? `packed_p${padding}` : `packed_p${padding}_${pageEdges}`);
  mkdirSync(dir, { recursive: true });
  const packed = packAtlas(packInputsOf(result.images), { padding, pageEdges });
  for (const page of packed.pages) page.plate.writePng(join(dir, page.name));
  writeFileSync(join(dir, 'skeleton.atlas'), packed.atlasText);
  writeFileSync(join(dir, 'skeleton.json'), result.skeletonText);
  return { dir, atlasText: packed.atlasText, result, pages: packed.pages.map((p) => p.name) };
}

/**
 * An atlas re-declared on its page files' own grid — the repair
 * `A06_ATLAS_PAGE_SIZE_MATCHES_PNG` prints for a uniformly rescaled page,
 * carried out on the text an author is holding.
 *
 * ⭐ A line rewrite rather than a trip through `writeAtlasText`, and that is the
 * point of it: the case that uses this is asking whether the ADVICE works, so
 * re-serialising the pack through rigc's own writer would be the emitter
 * agreeing with itself. Each line keeps its own indentation, because the editor
 * writes these fields with a tab and rigc writes them flush.
 */
function atlasOnItsFilesOwnGrid(atlasText: string, ratio: number): string {
  const scaled = (list: string): string =>
    list
      .split(',')
      .map((n) => String(Number(n.trim()) * ratio))
      .join(', ');
  const out: string[] = [];
  for (const line of atlasText.replace(/\n$/, '').split('\n')) {
    const field = /^([ \t]*)(size|bounds|offsets|orig|xy):[ \t]*(.*)$/.exec(line);
    if (field === null) {
      out.push(line);
      continue;
    }
    out.push(`${field[1]}${field[2]}: ${scaled(field[3])}`);
    if (field[2] === 'size') out.push(`${field[1]}scale: ${ratio}`);
  }
  return `${out.join('\n')}\n`;
}

// ---------------------------------------------------------------------------
// the atlas reader against the runtime that owns the format — issue #4
// ---------------------------------------------------------------------------
//
// 🚨 `src/atlas.ts` holds a SECOND parser for a format `spine-core` already
// parses, and it holds one because `src/compile.ts` must stay independent of the
// runtime. A second opinion about a file format is a liability, so it is measured
// rather than asserted: every `.atlas` in the example corpus is parsed both ways
// and every field of every region compared. The corpus is the right subject
// because it is the only atlas collection here that rigc did not write — 13 to 50
// regions a page, two `rotate: 90`, one `rotate: 270`, one `pma: true`, five
// `scale:` lines and trims throughout.
//
// Returns null when `examples/` is absent, and the run says so rather than
// counting a suite that never ran.
//
// ⚠️ It used to return that null before printing anything at all, so on a
// machine with no corpus this suite left NO trace: the other five corpus-
// dependent suites printed a header and a SKIP, and this one printed a blank
// where a reader had no way to tell a suite that was skipped from a suite that
// does not exist. The header is now unconditional and `tallyFaults` refuses the
// shape outright — a suite that reports it did not run and opened no section is
// a HOLE nobody can see (issue #451).
/**
 * The smallest file that is a WebP by every byte a signature reader looks at: a
 * RIFF container whose form type is `WEBP`, holding one `VP8L` chunk with the
 * lossless signature byte and a 14-bit width and height minus one (issue #732).
 * Hand-written and content-neutral — no encoder produced it and it decodes to
 * nothing, because the only question put to it is what its first bytes say it
 * is. The size is the caller's, so the page it replaces keeps the size its
 * atlas declares and nothing but the format differs.
 */
function minimalWebp(width: number, height: number): Uint8Array {
  const le32 = (n: number): number[] => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  const header = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14) | (1 << 28);
  const payload = [0x2f, ...le32(header >>> 0), 0, 0, 0];
  const body = [...Buffer.from('WEBP'), ...Buffer.from('VP8L'), ...le32(payload.length), ...payload];
  return new Uint8Array([...Buffer.from('RIFF'), ...le32(body.length), ...body]);
}

/**
 * The overlay fixture's shared pack, copied into a directory of its own with
 * its first page's bytes replaced by what `forge` returns for them. A copy
 * because several suites walk `packed_p2` for the pages it holds; the atlas
 * text, the skeleton and every other page are the pack's own, byte for byte.
 */
function packWithFirstPageReplaced(forge: (png: Uint8Array, page: { width: number; height: number }) => Uint8Array): {
  dir: string;
  atlasPath: string;
  pagePath: string;
  page: { name: string; width: number; height: number };
  atlasText: string;
  result: CompileResult;
} {
  const packed = packFixture(OVERLAY, DEFAULT_PADDING);
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-page-bytes-'));
  for (const name of [...packed.pages, 'skeleton.atlas', 'skeleton.json']) copyFileSync(join(packed.dir, name), join(dir, name));
  const page = parseAtlasText(packed.atlasText).pages[0];
  const pagePath = join(dir, page.name);
  writeFileSync(pagePath, forge(readFileSync(pagePath), page));
  return {
    dir,
    atlasPath: join(dir, 'skeleton.atlas'),
    pagePath,
    page: { name: page.name, width: page.width, height: page.height },
    atlasText: packed.atlasText,
    result: packed.result,
  };
}

export {
  ATLAS_EDIT_TWIN,
  SERIES_PACK_SIZES,
  writeSeriesPack,
  packInputsOf,
  runtimePageRect,
  packFixture,
  atlasOnItsFilesOwnGrid,
  minimalWebp,
  packWithFirstPageReplaced,
};
