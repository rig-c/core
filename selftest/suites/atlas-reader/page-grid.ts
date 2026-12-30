import { TextureAtlas } from '@esotericsoftware/spine-core';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { packFixture, atlasOnItsFilesOwnGrid, ATLAS_EDIT_TWIN } from '../../support/atlas-fixture-probes.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { OVERLAY, optsForFixture } from '../../support/legacy-fixtures.ts';
import { probeDetail, firstFew } from '../../support/report.ts';
import { type ModelTwin, validate, threadedModel } from '../../support/supplier-journal.ts';
import { parseAtlasText, DEFAULT_PADDING } from '../../../src/atlas.ts';
import { compile } from '../../../src/compile.ts';
import { type CompiledImage } from '../../../src/types.ts';
import { type ValidateProfile } from '../../../src/validate.ts';
import { Plate, readPlate } from '../../../tools/plate.ts';

export function runPageGrid(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  // PKR45–PKR48: a page whose image is not the size its atlas declares for it
  // (issue #715).
  //
  // The subject is BUILT here out of the public fixture's own parts, packed onto
  // a shared page and then written again at half resolution. It is not found:
  // every page of the example corpus matches its `size:` line, so the corpus is
  // this change's negative control and cannot be its subject. Both page edges
  // come out of `packAtlas` as powers of two, so halving them is exact and the
  // factor is the file's own rather than a number written down here.
  const halved = (() => {
    const packed = packFixture(OVERLAY, DEFAULT_PADDING);
    const pages = parseAtlasText(packed.atlasText).pages;
    if (pages.length === 0 || pages.some((page) => page.width % 2 !== 0 || page.height % 2 !== 0)) return null;
    // A temp directory of its own rather than a child of the pack's, because
    // several suites walk `packed_p2` for the pages it holds and a subdirectory
    // in there is a file that appeared in somebody else's subject.
    const dir = mkdtempSync(join(harnessTemp(), 'rigc-page-grid-'));
    for (const name of packed.pages) {
      const full = readPlate(join(packed.dir, name));
      const half = new Plate(full.width / 2, full.height / 2);
      for (let y = 0; y < half.height; y++) {
        for (let x = 0; x < half.width; x++) half.set(x, y, full.get(x * 2, y * 2));
      }
      half.writePng(join(dir, name));
    }
    const ratio = 0.5;
    const honestText = atlasOnItsFilesOwnGrid(packed.atlasText, ratio);
    writeFileSync(join(dir, 'honest.atlas'), honestText);
    // `twin` (issue #1025, cut 4c-1): the pack's atlas, as the document's pages spell it, beside a call that breaks a moved assertion.
    const gate = (atlasText: string, atlasDir: string, profile: ValidateProfile, twin?: ModelTwin): ReturnType<typeof validate> =>
      validate({
        skeletonText: packed.result.skeletonText,
        atlasText,
        atlasDir,
        declaredDurations: packed.result.declaredDurations,
        modelText: threadedModel(packed.result, packed.result.atlasText),
        rig: packed.result.rig,
        profile,
      }, twin);
    return { packed, pages, dir, ratio, honestText, gate };
  })();
  if (halved === null) {
    console.log(
      '  SKIP  the page-grid cases (PKR45, PKR46, PKR47, PKR48) did not run: the packer put this fixture on a ' +
        'page with an odd edge, so there is no exact half-resolution copy of it to measure.',
    );
  } else {
    const A06 = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';
    const A19 = 'A19_OVERLAY_PNGS_HAVE_ALPHA';
    /** Which of the four lists an assertion came back in — a probe that says so states it. */
    const rowOf = (report: ReturnType<typeof validate>, name: string): string[] => {
      const where: string[] = [];
      if (report.passed.includes(name)) where.push('PASS');
      if (report.failures.some((f) => f.assertion === name)) where.push('FAIL');
      if (report.skipped.some((s) => s.assertion === name)) where.push('SKIP');
      if (report.profileSkipped.some((p) => p.assertion === name)) where.push('PROF');
      return where;
    };

    // PKR45 — the card's own question, asked of the routine that answers it.
    const mappingProbes: string[] = [];
    let uvs = 0;
    for (const region of new TextureAtlas(halved.packed.atlasText).regions) {
      uvs++;
      const want = [
        ['u', region.u, region.x / region.page.width],
        ['v', region.v, region.y / region.page.height],
        ['u2', region.u2, (region.x + (region.degrees === 90 ? region.height : region.width)) / region.page.width],
        ['v2', region.v2, (region.y + (region.degrees === 90 ? region.width : region.height)) / region.page.height],
      ] as const;
      for (const [field, got, fromTheDeclaredSize] of want) {
        if (got === fromTheDeclaredSize) continue;
        mappingProbes.push(
          `region ${JSON.stringify(region.name.trim())}.${field} is ${got} and the declared size gives ` +
            `${fromTheDeclaredSize}`,
        );
      }
    }
    const declaredSizes = halved.pages.map((page) => `${page.width}x${page.height}`).join(', ');
    for (const page of new TextureAtlas(halved.packed.atlasText).pages) {
      const stated = halved.pages.find((p) => p.name === page.name);
      if (stated === undefined || (page.width === stated.width && page.height === stated.height)) continue;
      mappingProbes.push(`page ${JSON.stringify(page.name)} loaded as ${page.width}x${page.height} and the text says ${stated.width}x${stated.height}`);
    }
    const mappingHeld = mappingProbes.length === 0;
    say(
      'PKR45_EVERY_REGIONS_UVS_ARE_ITS_RECTANGLE_OVER_THE_DECLARED_SIZE_AND_NOTHING_IN_THE_MAPPING_OPENS_THE_FILE',
      mappingHeld,
      probeDetail(
        mappingHeld,
        mappingProbes,
        `${uvs} region(s) over ${halved.pages.length} page(s) declared ${declaredSizes}: every u/v/u2/v2 is the ` +
          "region's own rectangle divided by the `size:` line, and the page loads at the size the text states",
      ),
      "the card behind #715 turns on this and nothing else: if the runtime read the texture's own size anywhere in " +
        'the region mapping, a page whose PNG is a rescale would draw wrong and `A06` would be plain validity. It ' +
        'does not — so what a wrong page grid breaks is texel READERS, which is a different argument and the one ' +
        'the refusal now makes. Derived from the loaded regions rather than quoted from the runtime source, so a ' +
        'runtime that started reading the file would be caught here',
    );

    // PKR46 — the refusal, and whether the repair it prints actually works.
    const coarse = halved.gate(halved.packed.atlasText, halved.dir, 'spine', ATLAS_EDIT_TWIN);
    const coarseSaid = coarse.failures.find((f) => f.assertion === A06)?.detail ?? null;
    const honest = halved.gate(halved.honestText, halved.dir, 'spine');
    const honestPack = join(halved.dir, 'honest.atlas');
    const rebuilt = (() => {
      try {
        return compile({ ...optsForFixture(OVERLAY), outDir: join(halved.dir, 'rebuilt'), atlasInPath: honestPack });
      } catch (err) {
        return err instanceof Error ? err.message : String(err);
      }
    })();
    const sizesOf = (images: readonly CompiledImage[]): string =>
      images
        .map((img) => `${img.region} ${img.width}x${img.height}`)
        .sort()
        .join('; ');
    const repairProbes = [
      ...(coarseSaid === null ? [`A06 was ${rowOf(coarse, A06).join(', ') || 'in no list'} on the half-resolution pages`] : []),
      ...(coarseSaid !== null && coarseSaid.includes(`${halved.ratio.toFixed(4)} of the declared width`) ? [] : ['the refusal does not name the ratio it measured']),
      ...(typeof rebuilt === 'string'
        ? [`the header the refusal prints does not build: ${rebuilt}`]
        : [
            ...(honest.failures.filter((f) => f.assertion === A06).length === 0
              ? []
              : [`the re-declared pack is still refused: ${honest.failures.find((f) => f.assertion === A06)?.detail ?? ''}`]),
            ...(sizesOf(rebuilt.images) === sizesOf(halved.packed.result.images)
              ? []
              : [
                  `the parts changed size through the repair: ${sizesOf(rebuilt.images)} against ` +
                    `${sizesOf(halved.packed.result.images)}`,
                ]),
          ]),
    ];
    const repairHeld = repairProbes.length === 0;
    say(
      'PKR46_THE_HALF_RESOLUTION_PACK_IS_REFUSED_AND_THE_HEADER_THE_REFUSAL_PRINTS_BUILDS_THE_SAME_PARTS',
      repairHeld,
      probeDetail(
        repairHeld,
        repairProbes,
        `the same pages under an atlas that lies about their size are refused at ${halved.ratio.toFixed(4)}, and ` +
          `under the \`size:\`/\`scale:\` pair the message names they gate green and rebuild ` +
          `${typeof rebuilt === 'string' ? 0 : rebuilt.images.length} part(s) at the sizes they already had`,
      ),
      'the validator\'s messages are the UI, so the strongest thing a control can do with one is carry out its ' +
        'instruction and see whether it lands. This is also what makes the clause a rule rather than a taste: it ' +
        'refuses a file whose own format can state the same art truthfully, and the refusal hands over the text ' +
        'that does',
    );

    // PKR47 — the instrument the card named, on the page it cannot locate.
    const coarsePolicy = halved.gate(halved.packed.atlasText, halved.dir, 'rig-play', ATLAS_EDIT_TWIN);
    const declaredPolicy = halved.gate(halved.packed.atlasText, halved.packed.dir, 'rig-play');
    const alphaSaid = coarsePolicy.failures.filter((f) => f.assertion === A19).map((f) => f.detail);
    const declaredAlpha = declaredPolicy.failures.filter((f) => f.assertion === A19).map((f) => f.detail);
    // 🔑 Keyed on the GRID sentence and not on "is not measured", and the
    // difference is the whole case. #705's clause says the same three words
    // about a rectangle with no texel on the page, and a rescaled pack produces
    // those in quantity all by itself — measured: with the guard removed this
    // ran GREEN on a reader that had located nothing, because the regions it
    // could still open found a gutter texel and printed no verdict at all.
    const gridSaid = (detail: string): boolean => detail.includes('opens the page at the coordinates the atlas states');
    const alphaProbes = [
      ...firstFew(
        alphaSaid.filter((detail) => !gridSaid(detail)).map((detail) => `an A19 row on a page nothing located that is not the page-grid sentence: ${detail.slice(0, 120)}`),
        'A19 row(s)',
      ),
      ...(alphaSaid.some((detail) => gridSaid(detail) && detail.includes(A06))
        ? []
        : ['no A19 row on the half-resolution pages names the page grid and points at the rule that owns it']),
      ...(declaredAlpha.every((detail) => !gridSaid(detail))
        ? []
        : ['the DECLARED-size pages produced a page-grid non-measurement too, so the red above is not the half-resolution pages\'']),
      ...floorProbes(
        [[alphaSaid.filter(gridSaid).length, 2, `${alphaSaid.length} A19 row(s) came back`]],
        'one region saying so could be a rectangle that happens to miss the page entirely, which is #705\'s clause ' +
          'and would make this case pass over the one it is for',
      ),
    ];
    const alphaHeld = alphaProbes.length === 0;
    say(
      'PKR47_THE_ALPHA_SCAN_ON_A_PAGE_IT_CANNOT_LOCATE_IS_A_NAMED_NON_MEASUREMENT_RATHER_THAN_A_VERDICT',
      alphaHeld,
      probeDetail(
        alphaHeld,
        alphaProbes,
        `${alphaSaid.length} A19 row(s) on the half-resolution pages, every one of them the page-grid non-measurement naming ` +
          `${A06}; the same rule on the same atlas beside the declared-size pages printed ${declaredAlpha.length} ` +
          'row(s) and not one of them was that sentence',
      ),
      "#705's clause covers a rectangle with NO texel on the page and does not cover this: a rescaled page leaves " +
        'most rectangles partly on it, at coordinates that address a different part of the picture, so the scan ' +
        'came back with a confident verdict about texels nobody had located. Two-sided, because a guard that ' +
        'answered "not measured" everywhere would pass the first half of this on its own',
    );

    // PKR48 — the positive control, and the one this change most risks failing.
    const declaredSpine = halved.gate(halved.packed.atlasText, halved.packed.dir, 'spine');
    const honestPolicy = halved.gate(halved.honestText, halved.dir, 'rig-play');
    const ratioWords = ['of the declared width', 'of the declared height', 'is not measured'];
    const untouchedProbes = [
      ...[
        ['the declared-size pack', declaredSpine],
        ['the declared-size pack under the renderer profile', declaredPolicy],
        ['the re-declared half-resolution pack', honest],
        ['the re-declared half-resolution pack under the renderer profile', honestPolicy],
      ].flatMap(([label, report]) => {
        const said = (report as ReturnType<typeof validate>).failures;
        const caught = said.filter((f) => ratioWords.some((word) => f.detail.includes(word)));
        return [
          ...((report as ReturnType<typeof validate>).passed.includes(A06) ? [] : [`${String(label)}: A06 is ${rowOf(report as ReturnType<typeof validate>, A06).join(', ') || 'in no list'}`]),
          ...firstFew(caught.map((f) => `${String(label)}: ${f.assertion} says ${f.detail.slice(0, 120)}`), 'row(s)'),
        ];
      }),
    ];
    const untouchedHeld = untouchedProbes.length === 0;
    say(
      'PKR48_A_PACK_WHOSE_PAGES_ARE_THE_SIZE_THEY_SAY_IS_UNTOUCHED_BY_ANY_OF_THIS',
      untouchedHeld,
      probeDetail(
        untouchedHeld,
        untouchedProbes,
        'both well-formed packs — the declared-size one and the half-resolution one re-declared on its own grid — ' +
          'pass A06 under both profiles, and no assertion in any of the four reports prints a ratio or a ' +
          'non-measurement',
      ),
      'a clause that refuses a lying page is only worth having if it leaves a truthful one alone, and the two ' +
        'packs here are the same art: one at full resolution and one at half, each declaring what it has. The ' +
        'corpus says the same thing at a larger scale — every page of it matches its `size:` line, which is why ' +
        'none of these cases could be built from it',
    );
  }
}
