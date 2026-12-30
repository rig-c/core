import { packInputsOf, packFixture } from '../../support/atlas-fixture-probes.ts';
import { refusalOf } from '../../support/build-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { optsForFixture } from '../../support/legacy-fixtures.ts';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildAtlasText, compile } from '../../../src/compile.ts';
import { type CompiledImage } from '../../../src/types.ts';
import { DEFAULT_PADDING, DEFAULT_PAGE_SIZE, packAtlas, parseAtlasText, type PackInput } from '../../../src/atlas.ts';
import { SLIDE_MOTION } from '../../support/slide-probe-motion.ts';
import { losslessReport, renderDelta } from './sampling.ts';
import type { PackerContext } from './context.ts';

export function checkArrangement(
  { OVERLAY, say, PACK_FIXTURES }: PackerContext,
) {
  // --- PK01: the arrangement itself -----------------------------------------
  const overlayCompile = compile(optsForFixture(OVERLAY));
  const overlayPack = packAtlas(packInputsOf(overlayCompile.images), {});
  const isPot = (n: number): boolean => n > 0 && (n & (n - 1)) === 0;
  const placedRegions = new Set(overlayPack.placements.map((p) => p.region));
  say(
    'PK01_PACK_PUTS_EVERY_PART_ONTO_SHARED_PAGES',
    overlayPack.pages.length === 1 &&
      overlayCompile.images.length > 1 &&
      placedRegions.size === overlayCompile.images.length &&
      overlayPack.pages.every((p) => isPot(p.width) && isPot(p.height)) &&
      overlayPack.pages.every((p) => p.width <= DEFAULT_PAGE_SIZE && p.height <= DEFAULT_PAGE_SIZE),
    `${overlayCompile.images.length} loose part(s) -> ${overlayPack.pages.length} page(s) of ` +
      `${overlayPack.pages.map((p) => `${p.width}x${p.height} at ${(p.occupancy * 100).toFixed(1)}%`).join(', ')}`,
    'the npm keyword "atlas" promised this and nine loose PNGs used to compile to pages=9 regions=9 (issue #4, W14)',
  );
  say(
    'PK01B_PAGE_EDGES_ARE_POWERS_OF_TWO',
    overlayPack.pages.every((p) => isPot(p.width) && isPot(p.height)),
    `${overlayPack.pages.map((p) => `${p.width}x${p.height}`).join(', ')}`,
    'a region is sampled through `x / pageWidth`, and only a power-of-two denominator makes that division exact ' +
      'in binary floating point — which is what keeps a packed sample on the same grid as an unpacked one',
  );

  // --- PK02: the exact claim -------------------------------------------------
  const lossless = PACK_FIXTURES.map(([name, fixture]) => [name, losslessReport(fixture, DEFAULT_PADDING)] as const);
  const losslessWrong = lossless.flatMap(([name, r]) => r.wrong.map((w) => `${name}/${w}`));
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). This is the shape
  // that helper is FOR and the only site in this tranche that is: the verdict is
  // one list's emptiness and its contents are what a FAIL has to print. Planted
  // with the packer sampling one source column over as it extrudes a cell, the
  // old detail printed `15 region(s) across 3 fixtures lifted back off their
  // page and compared byte for byte against the loose PNG` — the claim itself,
  // with zero data, on the run where all 15 differed. `P01`/`B01`'s shape, which
  // this card ranked fourth and #507 repaired one surface over.
  const losslessHeld = losslessWrong.length === 0;
  say(
    'PK02_EVERY_PACKED_REGION_IS_A_LOSSLESS_COPY',
    losslessHeld,
    probeDetail(
      losslessHeld,
      losslessWrong,
      `${lossless.reduce((n, [, r]) => n + r.regions, 0)} region(s) across ${lossless.length} fixtures lifted back ` +
        'off their page and compared byte for byte against the loose PNG',
      (count) => `${count} region(s) are not the bytes they were packed from:`,
    ),
    'this is the whole promise of the feature: packing is an arrangement of bytes, and a packer that resampled, ' +
      'scaled, trimmed or turned anything would be changing the art while claiming to move it',
  );
  if (losslessWrong.length > 0) console.log(`          wrong: ${losslessWrong.slice(0, 5).join('; ')}`);

  // --- PK03: determinism ----------------------------------------------------
  // Two independent compiles, and the second one's images handed over SHUFFLED:
  // the packer's own sort has to be the thing that decides the layout, because
  // `Bun.Glob` and `readdirSync` are unsorted and a caller that ever gathered
  // images that way would otherwise write a different page every run.
  const againImages = compile(optsForFixture(OVERLAY)).images;
  const shuffled = packInputsOf(againImages).slice().reverse();
  const packA = packAtlas(packInputsOf(overlayCompile.images), {});
  const packB = packAtlas(shuffled, {});
  const pageBytes = (result: ReturnType<typeof packAtlas>): string =>
    result.pages.map((p) => `${p.name}:${Buffer.from(p.plate.data).toString('base64').length}`).join('|');
  const pngHash = (result: ReturnType<typeof packAtlas>): string =>
    result.pages
      .map((p) => {
        const path = join(OVERLAY.dir, `det_${p.name}`);
        p.plate.writePng(path);
        return `${p.name}:${readFileSync(path).length}:${Buffer.from(readFileSync(path)).toString('base64').slice(-32)}`;
      })
      .join('|');
  // ⚠️ The clause asserted the identity while the figures beside it were the
  // PLACEMENT and PAGE counts — not a reading of anything compared (issue #638).
  // Planted with the second pack given one more pixel of gutter, the line printed
  // `atlas text and every page's pixels identical across two independent
  // compiles` over two layouts that were not. Each half is bound so it can be
  // named, which is also what puts a reading of the compared thing on the line.
  //
  // 🔸 The reading is the byte the two part at — `PK09`'s, one control below,
  // for the same claim. A length against a length is not a reading of an
  // identity, which this repair's own first run demonstrated by printing
  // `atlas text (394 B against 394 B)` over two different files.
  const partingByte = (a: string, b: string): number => {
    const shared = Math.min(a.length, b.length);
    for (let i = 0; i < shared; i++) if (a[i] !== b[i]) return i;
    return a.length === b.length ? -1 : shared;
  };
  const texelsOff = packA.pages.reduce((total, p, i) => {
    const other = packB.pages[i];
    if (other === undefined) return total + p.plate.data.length;
    return total + p.plate.data.reduce((n, v, k) => (v === other.plate.data[k] ? n : n + 1), 0);
  }, 0);
  // Bound once each: `pngHash` writes a PNG to read its length back, so naming
  // it in both the verdict and the reading would write four files to answer one
  // question.
  const bytesA = pageBytes(packA);
  const bytesB = pageBytes(packB);
  const hashA = pngHash(packA);
  const hashB = pngHash(packB);
  const packSame = [
    [
      'atlas text',
      packA.atlasText === packB.atlasText,
      `parting at byte ${partingByte(packA.atlasText, packB.atlasText)} of ${packA.atlasText.length}`,
    ],
    ['page bytes', bytesA === bytesB, `${bytesA} against ${bytesB}`],
    ['page PNGs', hashA === hashB, `${hashA} against ${hashB}`],
    [
      'page pixels',
      packA.pages.length === packB.pages.length &&
        packA.pages.every((p, i) => p.plate.data.every((v, k) => v === packB.pages[i].plate.data[k])),
      `${texelsOff} channel byte(s) differ over ${packA.pages.length} page(s) against ${packB.pages.length}`,
    ],
  ] as const;
  const packMoved = packSame.filter(([, same]) => !same);
  say(
    'PK03_TWO_PACKS_OF_THE_SAME_PARTS_ARE_BYTE_IDENTICAL',
    packMoved.length === 0,
    (packMoved.length === 0
      ? `atlas text and every page's pixels identical across two independent compiles`
      : `two independent compiles DIFFER in ${packMoved.map(([what, , reading]) => `${what} (${reading})`).join('; ')}`) +
      `, the second handed to the ` +
      `packer in reverse order (${packA.placements.length} placements, ${packA.pages.length} page(s))`,
    'a packer whose layout depended on the order it happened to receive its inputs would make every rebuild a ' +
      'different artifact, and A18 would be checking one arbitrary run against another',
  );

  // --- PK04: padding ---------------------------------------------------------
  // The gutter each region reserves is `padding` on every side, so two
  // neighbours end up at least 2*padding apart and every region sits at least
  // `padding` from the page edge. Measured as the smallest gap that exists.
  let minGap = Infinity;
  let minEdge = Infinity;
  for (const [, fixture] of PACK_FIXTURES) {
    const result = compile(optsForFixture(fixture));
    const packed = packAtlas(packInputsOf(result.images), { padding: DEFAULT_PADDING });
    for (const page of packed.pages) {
      const on = packed.placements.filter((p) => packed.pages[p.page].name === page.name);
      for (const a of on) {
        minEdge = Math.min(minEdge, a.x, a.y, page.width - (a.x + a.width), page.height - (a.y + a.height));
        for (const b of on) {
          if (a === b) continue;
          // Chebyshev gap between two axis-aligned rectangles: negative means overlap.
          const dx = Math.max(a.x - (b.x + b.width), b.x - (a.x + a.width));
          const dy = Math.max(a.y - (b.y + b.height), b.y - (a.y + a.height));
          minGap = Math.min(minGap, Math.max(dx, dy));
        }
      }
    }
  }
  say(
    'PK04_NO_TWO_REGIONS_ARE_CLOSER_THAN_THE_PADDING',
    minGap >= DEFAULT_PADDING && minEdge >= DEFAULT_PADDING,
    `closest pair ${minGap === Infinity ? 'n/a' : minGap}px apart, closest page edge ${minEdge}px, ` +
      `--padding ${DEFAULT_PADDING} across ${PACK_FIXTURES.length} fixtures`,
    'the gutter is what the edge extrusion is written into, and two regions in adjacent texels put one drawing ' +
      "inside the other's bilinear tap — which is PK06",
  );

  // --- PK05 / PK06: the rendered claim, and the control that gives it teeth ---
  const deltas = PACK_FIXTURES.map(([name, fixture]) => {
    const packed = packFixture(fixture, DEFAULT_PADDING);
    return [name, renderDelta(packed.result, optsForFixture(fixture).outDir, packed.atlasText, packed.dir)] as const;
  });
  const exact = deltas.filter(([, d]) => d.samples === 0).map(([n]) => n);
  say(
    'PK05_A_PACKED_RENDER_NEVER_READS_A_WRONG_TEXEL',
    deltas.every(([, d]) => d.frames > 0 && d.worst <= 1),
    deltas
      .map(
        ([name, d]) =>
          `${name}: ${d.frames} frame(s), ${d.samples}/${d.total} channel samples differ, worst ${d.worst}`,
      )
      .join('; ') + (exact.length ? ` — byte-identical on ${exact.join(', ')}` : ''),
    'a wrong texel is the failure this whole feature can have, and it cannot hide under a bound of 1: the only ' +
      "thing that reaches 1 is the sampling coordinate's last bit, because a packed region's UVs are x/pageWidth " +
      'rather than 0..1. Anything that reads the wrong pixel is PK06-shaped',
  );
  const bleeds = PACK_FIXTURES.map(([name, fixture]) => {
    const packed = packFixture(fixture, 0);
    return [name, renderDelta(packed.result, optsForFixture(fixture).outDir, packed.atlasText, packed.dir)] as const;
  });
  say(
    'PK06_A_MISSING_GUTTER_IS_LOUD_NOT_SUBTLE',
    bleeds.every(([, d]) => d.worst > 1 && d.samples > 1000),
    bleeds.map(([name, d]) => `${name}: ${d.samples} samples differ, worst ${d.worst}`).join('; ') +
      ` — against ${deltas.map(([, d]) => d.samples).join('/')} and worst 1 at --padding ${DEFAULT_PADDING}`,
    "red-first control for PK05: with --padding 0 the regions touch, bilinear reaches into the neighbour and the " +
      'difference is three orders of magnitude bigger. If this ever stopped being loud, PK05 would stop meaning ' +
      'anything',
  );

  // --- PK07 / PK08: the page's limits ---------------------------------------
  const tooBig = refusalOf(() =>
    packAtlas([{ region: 'wide', absPath: '/nowhere/wide.png', width: 200, height: 20 }], { pageSize: 128 }),
  );
  say(
    'PK07_A_PART_TOO_BIG_FOR_THE_PAGE_IS_REFUSED_BY_NAME',
    tooBig !== null &&
      tooBig.includes('"wide"') &&
      tooBig.includes('200x20') &&
      tooBig.includes('204x24') &&
      tooBig.includes('128x128') &&
      tooBig.includes('--page-size'),
    tooBig === null ? 'packed a 200px part onto a 128px page' : tooBig.slice(0, 170),
    'the format cannot split one drawing across two pages, so the only alternatives are a bigger page and no ' +
      'pack — and the message has to name both rather than leaving a part silently unplaced',
  );
  const spillDirs = writeProbeRig();
  const spillResult = compile({
    rigPath: spillDirs.rigPath,
    motionPath: (() => {
      const p = join(spillDirs.dir, 'probe.motion.json');
      writeFileSync(p, `${JSON.stringify(SLIDE_MOTION, null, 2)}\n`);
      return p;
    })(),
    outDir: spillDirs.outDir,
    imagesDir: spillDirs.dir,
  });
  // block.png is 12x8 and marker.png is 6x6; a 16x16 page holds one padded cell
  // and not two, so this is the smallest possible spill.
  const spilled = packAtlas(packInputsOf(spillResult.images), { pageSize: 16, padding: 1 });
  // ⚠️ The PAIRS that share a rectangle rather than the boolean that used to
  // stand here: a bound boolean gives the sentence below nothing to print, and
  // it printed `2 part(s) on a 16x16 page -> 2 page(s): block@skeleton.png,
  // marker@skeleton.png` — the spill reported as done — on a run where the two
  // regions were laid over each other (issue #498). Measured by making the
  // packer record every placement's page as 0.
  const overlapping = spilled.placements.flatMap((a) =>
    spilled.placements
      .filter(
        (b) =>
          a !== b &&
          a.page === b.page &&
          a.x < b.x + b.width &&
          b.x < a.x + a.width &&
          a.y < b.y + b.height &&
          b.y < a.y + a.height,
      )
      .map((b) => `${a.region} over ${b.region} on ${spilled.pages[a.page].name}`),
  );
  say(
    'PK08_A_SET_THAT_WILL_NOT_FIT_SPILLS_TO_ANOTHER_PAGE',
    spilled.pages.length === 2 &&
      spilled.placements.length === spillResult.images.length &&
      overlapping.length === 0 &&
      parseAtlasText(spilled.atlasText).pages.length === 2,
    `${spillResult.images.length} part(s) on a 16x16 page -> ${spilled.pages.length} page(s): ` +
      spilled.placements
        .map((p) => `${p.region}@${spilled.pages[p.page].name} at ${p.x},${p.y} ${p.width}x${p.height}`)
        .join(', ') +
      `; ${overlapping.length} pair(s) share a rectangle and the floor is 0` +
      (overlapping.length === 0 ? '' : ` — ${overlapping.join('; ')}`),
    'the alternative to a second page is overlapping two regions, which loads clean and draws one part over ' +
      'another',
  );

  // --- PK08B: and each spilled page is only as big as it needs to be ---------
  // ⭐ The oracle is the packer's OWN single-page path, which PK01 already holds
  // to picking the smallest power-of-two page a set fits: hand it one spilled
  // page's regions on their own and it must choose exactly the size that page
  // was written at. So this is a cross-check between the two paths rather than a
  // second opinion about what "smallest" means — and it is the whole of issue
  // #266's third follow-up, which is that a spill used to write `pageSize x
  // pageSize` for every page and charge a set that overflowed by one small part
  // a second full page of transparency.
  const spillInputs = new Map(packInputsOf(spillResult.images).map((input) => [input.region, input]));
  const pageSizeFaults: string[] = [];
  spilled.pages.forEach((page, index) => {
    const own = spilled.placements.filter((p) => p.page === index).map((p) => spillInputs.get(p.region));
    if (own.some((input) => input === undefined)) {
      pageSizeFaults.push(`${page.name}: a placement names a region no input has`);
      return;
    }
    const alone = packAtlas(own.filter((input): input is PackInput => input !== undefined), {
      pageSize: 16,
      padding: 1,
    });
    if (alone.pages.length !== 1) {
      pageSizeFaults.push(`${page.name}: its own ${own.length} region(s) re-pack to ${alone.pages.length} page(s)`);
      return;
    }
    if (alone.pages[0].width !== page.width || alone.pages[0].height !== page.height) {
      pageSizeFaults.push(
        `${page.name} is ${page.width}x${page.height} but its own regions fit ` +
          `${alone.pages[0].width}x${alone.pages[0].height}`,
      );
    }
  });
  say(
    'PK08B_A_SPILLED_PAGE_IS_ONLY_AS_BIG_AS_WHAT_IS_ON_IT',
    pageSizeFaults.length === 0 && spilled.pages.length > 1,
    `${spilled.pages.length} spilled page(s): ` +
      spilled.pages.map((p) => `${p.name} ${p.width}x${p.height} at ${(p.occupancy * 100).toFixed(1)}%`).join(', ') +
      (pageSizeFaults.length === 0 ? '' : ` — ${pageSizeFaults.join('; ')}`),
    'red-first: with every spilled page written at the maximum, this fixture\'s second page is 16x16 holding one ' +
      '6x6 part, and the same shape on gallery/portrait at --page-size 1024 is a second 1024x1024 page at 40.4% ' +
      'occupancy — 8.000 MiB of decoded RAM against 6.000 once the page is 1024x512. The page count is the ' +
      'positive control: with no spill there is nothing here to be too big',
  );

  // --- PK09: the default emit, spelled out ----------------------------------
  // Literal rather than a comparison against another run: `writeAtlasText` is
  // now shared with the packer, and the thing that must not move is the exact
  // text a build with no new flags has always written.
  const oneImage: CompiledImage[] = [
    { region: 'torso', page: '../parts/torso.png', absPath: '/x/torso.png', width: 40, height: 80, hasAlpha: true, isBase: false },
    { region: 'head', page: '../parts/head.png', absPath: '/x/head.png', width: 24, height: 24, hasAlpha: true, isBase: false },
  ];
  const expectedDefault =
    '../parts/torso.png\nsize: 40, 80\nfilter: Linear, Linear\npma: false\ntorso\nbounds: 0, 0, 40, 80\n' +
    'offsets: 0, 0, 40, 80\nrotate: 0\n\n' +
    '../parts/head.png\nsize: 24, 24\nfilter: Linear, Linear\npma: false\nhead\nbounds: 0, 0, 24, 24\n' +
    'offsets: 0, 0, 24, 24\nrotate: 0\n';
  // "Byte for byte" is the claim, so the byte the two part at is the detail.
  // The sentence used to describe the literal and nothing else, which is true
  // of the literal on every run including the one where the emit left it.
  const defaultAtlas = buildAtlasText(oneImage);
  const partsAtByte = (() => {
    const shared = Math.min(defaultAtlas.length, expectedDefault.length);
    for (let i = 0; i < shared; i++) if (defaultAtlas[i] !== expectedDefault[i]) return i;
    return defaultAtlas.length === expectedDefault.length ? -1 : shared;
  })();
  say(
    'PK09_THE_UNPACKED_EMIT_IS_BYTE_FOR_BYTE_WHAT_IT_ALWAYS_WAS',
    defaultAtlas === expectedDefault,
    'one page per part, one blank line between pages, no indentation, `rotate: 0`, asserted as the literal text: ' +
      `${defaultAtlas.length} byte(s) emitted against the literal's ${expectedDefault.length}, ` +
      (partsAtByte === -1
        ? 'identical byte for byte'
        : `parting at byte ${partsAtByte} — the emit reads ` +
          `${JSON.stringify(defaultAtlas.slice(partsAtByte, partsAtByte + 32))} where the literal reads ` +
          `${JSON.stringify(expectedDefault.slice(partsAtByte, partsAtByte + 32))}`),
    'the body of the default emit moved into src/atlas.ts so the packer could share it, and "the defaults change ' +
      'nothing" has to be a checked property of that move rather than a claim about two functions that look alike',
  );

  // --- PK10: the flag combinations that are refused -------------------------
  const combos: Array<[string, string[], string]> = [
    ['page-size without pack', ['--page-size', '512'], 'only means something with --pack'],
    ['padding without pack', ['--padding', '4'], 'only means something with --pack'],
    ['pack with copy-images', ['--pack', '--copy-images'], 'Drop --copy-images'],
    // `pack with spine-html` was the fourth pair until issue #266's second
    // follow-up. It is now an ordinary build — PK19 gates one — and the pair that
    // survives here is the two that really do ask one question twice.
  ];
  const comboDirs = writeProbeRig();
  writeFileSync(join(comboDirs.dir, 'probe.motion.json'), `${JSON.stringify(SLIDE_MOTION, null, 2)}\n`);
  const comboBase = [
    'build',
    '--rig', comboDirs.rigPath,
    '--motion', join(comboDirs.dir, 'probe.motion.json'),
    '--images', comboDirs.dir,
    '--out', comboDirs.outDir,
  ];
  const comboResults = combos.map(([label, extra, needle]) => {
    const run = runCli([...comboBase, ...extra]);
    return { label, ok: run.status !== 0 && run.stderr.includes(needle), status: run.status, first: run.stderr.split('\n')[0] };
  });
  say(
    'PK10_CONTRADICTORY_FLAG_PAIRS_ARE_REFUSED_BY_NAME',
    comboResults.every((r) => r.ok),
    comboResults.map((r) => `${r.label}: exit=${String(r.status)}`).join('; '),
    'each pair asks one question twice and answers it differently; resolving one silently would ship an artifact ' +
      'the caller did not describe',
  );
  if (!comboResults.every((r) => r.ok)) {
    for (const r of comboResults.filter((x) => !x.ok)) console.log(`          ${r.label}: ${r.first}`);
  }

  return { overlayCompile };
}
