import { TextureAtlas } from '@esotericsoftware/spine-core';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { resolve, join, basename, relative } from 'node:path';
import { packWithFirstPageReplaced, SERIES_PACK_SIZES, writeSeriesPack } from '../../support/atlas-fixture-probes.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { OVERLAY, optsForFixture } from '../../support/legacy-fixtures.ts';
import { gateTextsOf } from '../../support/model-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { writeSeriesProbe, buildSeriesProbe, seriesFrame } from '../../support/series-probe.ts';
import { validate } from '../../support/supplier-journal.ts';
import { parseAtlasText, extractRegion, rewritePageNames, canonicalAtlasShape, packAtlas } from '../../../src/atlas.ts';
import { CompileError } from '../../../src/errors.ts';
import { compile } from '../../../src/compile.ts';
import { modelDocument } from '../../../src/model.ts';
import { type CompileResult } from '../../../src/types.ts';
import { Plate } from '../../../tools/plate.ts';

export function runSeriesAndPacking(atlases: string[], say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  // --- PKR62: every frame of a series keeps its own `offsets` (issue #795) ---
  //
  // RF80 holds that a stated size is the attachment's one size; this holds the
  // other side of the same build — that the reader did not make the frames
  // agree to get there. Each region is trimmed, so bounds and original size
  // differ and the figure read has to be the one `offsets` states.
  {
    const trim = 2;
    const sizes = SERIES_PACK_SIZES;
    const probe = writeSeriesProbe({ sequence: { count: sizes.length, start: 1, digits: 4 }, width: sizes[0], height: sizes[0] }, null, sizes.length);
    const result = buildSeriesProbe(probe, writeSeriesPack(probe.dirs.dir, sizes, trim));
    const frameProbes = [
      ...(result.message === null ? [] : [`refused: ${result.message}`]),
      ...(result.built === null
        ? []
        : sizes.flatMap((size, i) => {
            const img = result.built?.images.find((image) => image.region === seriesFrame(i));
            const read = img === undefined ? 'absent' : `${img.width}x${img.height}, bounds ${String(img.atlas?.width)}, offset ${String(img.atlas?.offsetX)}`;
            return img !== undefined && img.width === size && img.height === size && img.atlas?.originalWidth === size &&
              img.atlas.width === size - 2 * trim && img.atlas.offsetX === trim
              ? []
              : [`frame ${i} (${seriesFrame(i)}) reads ${read}; the pack states ${size}x${size} trimmed ${trim} from every edge`];
          })),
    ];
    say(
      'PKR62_EVERY_FRAME_OF_A_PACKED_SERIES_KEEPS_ITS_OWN_ORIGINAL_SIZE',
      frameProbes.length === 0,
      probeDetail(
        frameProbes.length === 0,
        frameProbes,
        `${sizes.length} trimmed frames read as ${sizes.map((size) => `${size}x${size}`).join(', ')} from their offsets, under one ` +
          `stated ${sizes[0]}x${sizes[0]} attachment`,
      ),
      'the frames of one series are free to differ, and a reader or compiler that coerced them to the attachment\'s ' +
        'size would draw each at a scale the pack does not state — the build going green is only half the claim',
    );
  }

  // --- PKR63–PKR65: `--atlas-in` re-emits a pack in rigc's blank-line shape (issue #803) ---
  //
  // A 3.8-era packer opens every atlas with a blank line. The runtime reads any
  // run of blank lines before the first page as nothing, so such a pack loads —
  // and `--atlas-in` re-emitted the blank, which `A07` then refused as
  // `line 1: consecutive blank lines` on the text rigc itself was about to write.
  // The pack here is the overlay fixture's own, prefixed with the blank lines
  // and written BESIDE the untouched copy, so both builds resolve the same pages
  // from the same directory and whatever differs between their emissions is the
  // prefix's doing. The runtime's reading of the two texts is compared first:
  // were it to differ, normalising would be changing a file's meaning.
  {
    const pack = packWithFirstPageReplaced((png) => png);
    const outDir = join(pack.dir, 'reemitted');
    const importFrom = (atlasPath: string): CompileResult =>
      compile({ ...optsForFixture(OVERLAY), outDir, atlasInPath: atlasPath });
    const runtimeReading = (text: string): string => {
      const atlas = new TextureAtlas(text);
      return JSON.stringify([
        atlas.pages.map((page) => [page.name, page.width, page.height, page.pma]),
        atlas.regions.map((r) => [r.page.name, r.name, r.x, r.y, r.width, r.height, r.offsetX, r.offsetY, r.originalWidth, r.originalHeight, r.degrees, r.index]),
      ]);
    };
    const plain = importFrom(pack.atlasPath);
    const leadingCases: Array<[string, number]> = [
      ['PKR63_A_PACK_THAT_BEGINS_WITH_A_BLANK_LINE_BUILDS_UNDER_ATLAS_IN_AND_ITS_EMISSION_BEGINS_WITH_THE_PAGE', 1],
      ['PKR64_A_PACK_THAT_BEGINS_WITH_TWO_BLANK_LINES_BUILDS_THE_SAME', 2],
    ];
    for (const [code, blanks] of leadingCases) {
      const prefixed = `${'\n'.repeat(blanks)}${pack.atlasText}`;
      const prefixedPath = join(pack.dir, `leading_${blanks}.atlas`);
      writeFileSync(prefixedPath, prefixed);
      const probes: string[] = [];
      if (runtimeReading(prefixed) !== runtimeReading(pack.atlasText)) {
        probes.push(`spine-core reads the pack with ${blanks} leading blank line(s) differently from the pack without, so the blank is content here`);
      }
      let built: CompileResult | null = null;
      try {
        built = importFrom(prefixedPath);
      } catch (err) {
        probes.push(`the compile refused it: ${(err as Error).message.split('\n')[0]}`);
      }
      if (built !== null) {
        const gate = validate({
          skeletonText: built.skeletonText,
          atlasText: built.atlasText,
          atlasDir: outDir,
          declaredDurations: built.declaredDurations,
          rig: built.rig,
          modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
          reEmit: gateTextsOf(importFrom(prefixedPath)),
          profile: 'spine',
        });
        probes.push(...gate.failures.map((f) => `the gate refused the emission: ${f.assertion}: ${f.detail}`));
        const firstLine = built.atlasText.split('\n')[0];
        const firstPage = parseAtlasText(built.atlasText).pages[0]?.name;
        if (firstPage === undefined || firstLine !== firstPage) {
          probes.push(`the emitted atlas begins with ${JSON.stringify(built.atlasText.slice(0, 24))}, where its first page is ${JSON.stringify(firstPage)}`);
        }
        if (built.atlasText !== plain.atlasText) {
          probes.push('the emitted atlas differs from the one the same pack without the blank line(s) emits');
        }
      }
      const held = probes.length === 0;
      say(
        code,
        held,
        probeDetail(
          held,
          probes,
          `${blanks} leading blank line(s): spine-core reads the same pages and regions with and without them, the build ` +
            `is green, and the emission begins ${JSON.stringify(built?.atlasText.split('\n')[0] ?? '')} — byte for byte ` +
            'the emission of the same pack without them',
        ),
        'the blank lines are the packer\'s, not the pack\'s: the runtime reads a run of them before the first page as ' +
          'nothing, and rigc re-emitting them only to refuse its own emission at A07 made a pack every 4.x runtime loads ' +
          'unbuildable (the 3.8-era production pack behind #803)',
      );
    }

    // PKR65 — the positive control: on a pack already in the shape, nothing moves.
    const shapeProbes: string[] = [];
    const canonical: string[] = [];
    for (const [label, text] of [...atlases.map((path) => [basename(path), readFileSync(path, 'utf8')] as const), ['the overlay pack', pack.atlasText] as const]) {
      const reanchored = rewritePageNames(parseAtlasText(text), (name) => `moved/${name}`);
      if (canonicalAtlasShape(reanchored) === reanchored) canonical.push(label);
      else shapeProbes.push(`${label}: the normalised re-emission differs from the page-name rewrite it was made from`);
    }
    // The other half of the shape: a run of blank lines between two page blocks
    // is one blank to the runtime, and comes back as the one blank rigc writes.
    // Read on the overlay fixture's default atlas, which has a page per part.
    const perPart = compile(optsForFixture(OVERLAY)).atlasText;
    const runBetween = perPart.replace('\n\n', '\n\n\n');
    if (runBetween === perPart) shapeProbes.push('the per-part atlas has one page block, so no run between two could be placed');
    else if (runtimeReading(runBetween) !== runtimeReading(perPart)) shapeProbes.push('spine-core reads a doubled blank between two page blocks differently from one');
    else if (canonicalAtlasShape(runBetween) !== perPart) shapeProbes.push('a doubled blank between two page blocks is not re-emitted as the one blank rigc writes');
    const plainPasses = plain.atlasText === rewritePageNames(parseAtlasText(pack.atlasText), (name) => relative(outDir, resolve(pack.dir, name)).split('\\').join('/'));
    if (!plainPasses) shapeProbes.push('the overlay pack built under --atlas-in emits something other than its page-name rewrite');
    shapeProbes.push(...floorProbes([[atlases.length, 1, `${atlases.length} corpus atlas file(s)`]], 'a positive control over no editor export shows nothing'));
    const shapeHeld = shapeProbes.length === 0;
    say(
      'PKR65_A_PACK_ALREADY_IN_THE_SHAPE_IS_RE_EMITTED_BYTE_FOR_BYTE',
      shapeHeld,
      probeDetail(
        shapeHeld,
        shapeProbes,
        `${canonical.length} atlas text(s) — ${atlases.length} editor export(s) and the overlay pack — re-emitted byte for ` +
          'byte as the page-name rewrite alone, the overlay pack\'s --atlas-in build emits exactly that rewrite, and a ' +
          'doubled blank between two of the per-part atlas\'s page blocks — the same to spine-core — comes back as one',
      ),
      'the normalisation is licensed only by moving nothing but blank lines: on every export the editor wrote, and on ' +
        'rigc\'s own pack, the emission has to be the one it was before #803',
    );
    rmSync(pack.dir, { recursive: true, force: true });
  }

  // #1901: the padding makes even a negative width fit a positive cell.
  {
    const image = { region: 'probe', absPath: 'probe.png', width: 1, height: 1, plate: new Plate(1, 1) };
    const refuses = (act: () => void, code: string, detail: string): boolean => {
      try {
        act();
        return false;
      } catch (error) {
        return error instanceof CompileError && error.code === code && error.message.includes('region "probe"') && error.message.includes(detail);
      }
    };
    const missed: string[] = [];
    for (const edge of ['width', 'height'] as const) {
      for (const value of [0, -1, 0.5, NaN, Infinity]) {
        const input = { ...image, [edge]: value };
        const size = `${input.width}x${input.height}`;
        if (!refuses(() => packAtlas([input]), 'CE_ATLAS_REGION_DIMENSIONS', size)) missed.push(size);
      }
    }
    say('PKR66_PACKING_CHECKS_EACH_IMAGE_EDGE_BEFORE_PADDING', missed.length === 0,
      `sizes without a named dimension refusal: ${missed.join(', ') || 'none'}`,
      'a gutter can make an invalid drawing fit the page');
    const other = { ...image, plate: new Plate(1, 1) };
    other.plate.data.fill(255);
    const distinct = packAtlas([image, { ...other, region: 'other' }]);
    const regions = parseAtlasText(distinct.atlasText).regions;
    const pixels = regions.map((r) => extractRegion(distinct.pages[0].plate, r).data[0]);
    const duplicate = refuses(() => packAtlas([image, other]), 'CE_ATLAS_REGION_DUPLICATE', 'unique name');
    say('PKR67_PACKING_REQUIRES_ONE_SOURCE_PER_REGION', duplicate && pixels.join() === '255,0',
      `duplicate refused: ${duplicate}, distinct sources in name order: ${pixels.join()}`,
      'a last-write-wins lookup paints both placements from one source');
    const malformed = parseAtlasText('page.png\nsize: 1,1\nprobe\nbounds: bad,0,1,1').regions[0];
    const rejected = refuses(() => extractRegion(other.plate, malformed), 'CE_ATLAS_REGION_GEOMETRY', 'x=NaN');
    say('PKR68_EXTRACTION_REFUSES_A_NONNUMERIC_REGION_COORDINATE', Number.isNaN(malformed.x) && rejected,
      `parsed x=${malformed.x}, extraction refused: ${rejected}`,
      'the runtime reader preserves NaN but sampling it would silently supply transparent pixels');
  }
}
