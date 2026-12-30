import { existsSync, readFileSync, rmSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { packWithFirstPageReplaced, minimalWebp } from '../../support/atlas-fixture-probes.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { OVERLAY, optsForFixture } from '../../support/legacy-fixtures.ts';
import { buildRootIn } from '../../support/omission-builds.ts';
import { probeDetail, firstFew } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { validate, threadedModel } from '../../support/supplier-journal.ts';
import { parseAtlasText } from '../../../src/atlas.ts';
import { compile } from '../../../src/compile.ts';
import { readPngInfo } from '../../../src/png.ts';
import { type ValidateProfile } from '../../../src/validate.ts';
import { readPlate, PNG_SIGNATURE } from '../../../tools/plate.ts';

export function runPng(atlases: string[], say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  // PKR49–PKR54: a page whose bytes are not a PNG (issue #732).
  //
  // The subjects are FORGED rather than found, for PKR45's reason: every page
  // of the example corpus is a PNG, so the corpus is this change's negative
  // control (PKR54) and cannot be its subject. Each forgery replaces the bytes
  // of the shared pack's first page and nothing else — same name, same `size:`
  // line, same regions — so whatever the gate says differently is about what
  // the file IS. Two of the forgeries are signatures only (a WebP container, a
  // JPEG start-of-image); the truncations are cuts of the real page, placed by
  // the file's own structure rather than at a byte count typed here.
  {
    const A06 = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';
    const A19 = 'A19_OVERLAY_PNGS_HAVE_ALPHA';
    const honestPack = packWithFirstPageReplaced((png) => png);
    const webpPack = packWithFirstPageReplaced((_png, page) => minimalWebp(page.width, page.height));
    const jpegPack = packWithFirstPageReplaced(() => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...Buffer.from('JFIF'), 0x00]));
    // Inside the IHDR chunk: past its eight-byte header, short of its body.
    const inHeaderPack = packWithFirstPageReplaced((png) => png.subarray(0, PNG_SIGNATURE.length + 8 + 4));
    // Halfway through the file, which on any page this packer writes is past
    // the IHDR and inside the pixel data — the cut the old length floor passed.
    const halfwayPack = packWithFirstPageReplaced((png) => png.subarray(0, Math.floor(png.length / 2)));
    const gateOf = (pack: ReturnType<typeof packWithFirstPageReplaced>, profile: ValidateProfile): ReturnType<typeof validate> =>
      validate({
        skeletonText: pack.result.skeletonText,
        atlasText: pack.atlasText,
        atlasDir: pack.dir,
        declaredDurations: pack.result.declaredDurations,
        modelText: threadedModel(pack.result, pack.atlasText),
        rig: pack.result.rig,
        profile,
      });
    const detailsOf = (report: ReturnType<typeof validate>, code: string): string[] =>
      report.failures.filter((f) => f.assertion === code).map((f) => f.detail);
    const honestSpine = gateOf(honestPack, 'spine');
    const honestHtml = gateOf(honestPack, 'rig-play');
    const declared = `declares ${webpPack.page.width}x${webpPack.page.height}`;

    // PKR49 — the card's own case, at the gate.
    const webpSaid = detailsOf(gateOf(webpPack, 'spine'), A06);
    const webpProbes = [
      ...(honestSpine.passed.includes(A06) ? [] : ['the same pack with its real page is not green at A06, so a red below is not the forgery\'s']),
      ...(webpSaid.length === 1 ? [] : [`A06 raised ${webpSaid.length} failure(s) on the WebP page, where one page is one failure`]),
      ...webpSaid.flatMap((detail) => [
        ...(detail.startsWith('threw:') ? [`A06 still reports the reader's throw: ${detail.slice(0, 160)}`] : []),
        ...(detail.includes('is a WebP image') ? [] : [`the detail does not name the format it found: ${detail.slice(0, 160)}`]),
        ...(detail.includes(webpPack.pagePath) ? [] : ['the detail does not carry the page\'s path']),
        ...(detail.includes(declared) ? [] : [`the detail does not state the size the atlas declares (${declared})`]),
        ...(detail.includes('rigc reads PNG') ? [] : ['the detail does not say what rigc reads']),
      ]),
    ];
    const webpHeld = webpProbes.length === 0;
    say(
      'PKR49_A_WEBP_PAGE_BEHIND_A_PNG_NAME_IS_REFUSED_AT_A06_BY_ITS_FORMAT_AND_PATH',
      webpHeld,
      probeDetail(
        webpHeld,
        webpProbes,
        `one A06 failure on the forged page, naming it a WebP image at its own path, the ${webpPack.page.width}x` +
          `${webpPack.page.height} the atlas declares, and that rigc reads PNG; the real page beside it passes`,
      ),
      'the production pack behind #732 printed `threw: not a PNG (bad signature)` — the verdict right and the ' +
        'sentence a stack message, sending the author after corruption in a well-formed image of another format',
    );

    // PKR50 — up front, where `build --atlas-in` opens the pack.
    // Inside the pack's own directory (issue #1127): the build re-anchors the pack's page names to its output directory.
    const pressRoot = buildRootIn(honestPack.dir, 'rigc-page-bytes-build-');
    const pressWith = (pack: ReturnType<typeof packWithFirstPageReplaced>, out: string): { status: number | null; stdout: string; stderr: string } =>
      runCli(['build', '--rig', OVERLAY.rigPath, '--motion', OVERLAY.motionPath, '--manifest', OVERLAY.manifestPath, '--atlas-in', pack.atlasPath, '--out', out]);
    const honestOut = join(pressRoot, 'honest');
    const webpOut = join(pressRoot, 'webp');
    const honestBuild = pressWith(honestPack, honestOut);
    const webpBuild = pressWith(webpPack, webpOut);
    const stackLines = webpBuild.stderr.split('\n').filter((line) => /^\s+at /.test(line));
    const upFrontProbes = [
      ...(honestBuild.status === 0 ? [] : [`the pack with its real page did not build (exit ${String(honestBuild.status)})`]),
      ...(webpBuild.status === 1 ? [] : [`the WebP pack's build exited ${String(webpBuild.status)}, where a compile refusal is 1`]),
      ...(webpBuild.stderr.includes(`rigc compile error: --atlas-in ${webpPack.atlasPath}`) ? [] : ['the refusal is not the compile error that names the pack']),
      ...(webpBuild.stderr.includes('is a WebP image') && webpBuild.stderr.includes(webpPack.pagePath) ? [] : ['the refusal does not name the page\'s path and its format']),
      ...firstFew(stackLines.map((line) => `a stack frame reached the author: ${line.trim()}`), 'frame(s)'),
      ...(webpBuild.stdout.includes('validate (spine-core') ? ['the build reached the gate before saying so, which is not up front'] : []),
      ...(existsSync(webpOut) ? [`${webpOut} exists after the refusal, which is emit-before-green`] : []),
    ];
    const upFrontHeld = upFrontProbes.length === 0;
    say(
      'PKR50_BUILD_ATLAS_IN_NAMES_A_PAGE_THAT_IS_NOT_A_PNG_WHERE_IT_OPENS_THE_PACK',
      upFrontHeld,
      probeDetail(
        upFrontHeld,
        upFrontProbes,
        'the pack with its real page builds green; with the WebP page it is refused by a compile error naming the ' +
          `pack, the page's path and its format, exit ${String(webpBuild.status)}, with no stack frame, before the ` +
          'gate runs, and nothing under --out',
      ),
      'the author must not wait for the gate: every page the pack names reaches it (the emitted atlas is the pack\'s ' +
        'own text), so the pack is where the page can be named first — and on the branch point this run was a raw ' +
        'stack trace out of the header reader, a line of source code above the message',
    );

    // PKR51 — a second foreign signature, so the naming is not one special case.
    const jpegSaid = detailsOf(gateOf(jpegPack, 'spine'), A06);
    const jpegProbes = [
      ...(jpegSaid.length === 1 ? [] : [`A06 raised ${jpegSaid.length} failure(s) on the JPEG page`]),
      ...jpegSaid.flatMap((detail) => [
        ...(detail.includes('is a JPEG image') ? [] : [`the detail does not name JPEG: ${detail.slice(0, 160)}`]),
        ...(detail.includes('FF D8 FF') ? [] : ['the detail does not print the bytes it found']),
        ...(detail.includes(jpegPack.pagePath) ? [] : ['the detail does not carry the page\'s path']),
      ]),
    ];
    const jpegHeld = jpegProbes.length === 0;
    say(
      'PKR51_A_JPEG_SIGNATURE_IS_NAMED_AS_JPEG_WITH_THE_BYTES_IT_FOUND',
      jpegHeld,
      probeDetail(jpegHeld, jpegProbes, 'one A06 failure naming the page a JPEG image at its own path, its first bytes printed in hex'),
      'a reader that recognised WebP alone would be the card\'s one production case, special-cased; a second ' +
        'signature is what shows the sentence comes from the table and not from the example',
    );

    // PKR52 — a truncated PNG is still called what it is, wherever it was cut.
    const truncations: Array<[string, ReturnType<typeof packWithFirstPageReplaced>]> = [
      ['cut inside its IHDR chunk', inHeaderPack],
      ['cut halfway through the file', halfwayPack],
    ];
    const truncationProbes = truncations.flatMap(([label, pack]) => {
      const said = detailsOf(gateOf(pack, 'spine'), A06);
      let plateSaid = '';
      try {
        readPlate(pack.pagePath);
        plateSaid = 'decoded';
      } catch (err) {
        plateSaid = (err as Error).message;
      }
      return [
        ...(said.length === 1 ? [] : [`${label}: A06 raised ${said.length} failure(s), where the page is one`]),
        ...said.flatMap((detail) => (detail.includes('is a truncated PNG') && detail.includes(pack.pagePath) ? [] : [`${label}: A06 says ${detail.slice(0, 160)}`])),
        ...(plateSaid.includes('is a truncated PNG') ? [] : [`${label}: the pixel reader says ${plateSaid.slice(0, 160)}`]),
      ];
    });
    const truncationHeld = truncationProbes.length === 0;
    say(
      'PKR52_A_TRUNCATED_PNG_IS_CALLED_TRUNCATED_BY_THE_GATE_AND_THE_PIXEL_READER_WHEREVER_IT_WAS_CUT',
      truncationHeld,
      probeDetail(
        truncationHeld,
        truncationProbes,
        `${truncations.length} cuts of the real page — ${truncations.map(([label]) => label).join(', ')} — each one A06 ` +
          'failure and one pixel-reader refusal, all saying truncated and naming the path',
      ),
      'the header reader\'s old floor (26 bytes, "too short") never said truncated, and a cut past the IHDR passed it: ' +
        'on the branch point the halfway cut was A06 PASS and a default build wrote a skeleton whose page no reader ' +
        'could decode. Two cuts, because a floor and a walk disagree only on the second',
    );

    // PKR53 — one reader: every reader of the page states the same sentence.
    const sentence = (() => {
      try {
        readPlate(webpPack.pagePath);
        return null;
      } catch (err) {
        return (err as Error).message;
      }
    })();
    const compileSaid = (() => {
      try {
        compile({ ...optsForFixture(OVERLAY), outDir: join(pressRoot, 'library'), atlasInPath: webpPack.atlasPath });
        return 'compiled';
      } catch (err) {
        return (err as Error).message;
      }
    })();
    // Since issue #1064 A19 names the page by SKIPping, pointing at A06, rather
    // than by a second FAIL (#732's `not measured … belongs to A06`): one
    // unreadable file is one red line, A06's. What this case holds of A19 is
    // that it still says it did not read the page, and points at the rule
    // that names it — and that no failure line of A19 is about it at all.
    const webpHtml = gateOf(webpPack, 'rig-play');
    const alphaSaid = detailsOf(webpHtml, A19);
    const alphaSkip = webpHtml.skipped.find((s) => s.assertion === A19)?.reason ?? '';
    // The every-page form names no page (#1055's, which leaves the file-by-file naming to the owner).
    const namesThePage = alphaSkip.includes(`"${webpPack.page.name}"`) || alphaSkip.startsWith("no part's alpha was read");
    const oneReaderProbes = [
      ...(sentence === null ? ['the pixel reader decoded a WebP page'] : []),
      ...(sentence !== null && sentence.includes('is a WebP image') ? [] : [`the pixel reader says ${String(sentence).slice(0, 160)}`]),
      ...(sentence !== null && webpSaid.every((detail) => detail.endsWith(sentence)) ? [] : ['A06\'s detail does not end with the pixel reader\'s sentence']),
      ...(sentence !== null && compileSaid.includes(sentence) ? [] : [`the compiler says ${compileSaid.slice(0, 160)}`]),
      ...firstFew(alphaSaid.map((detail) => `A19 raised a failure on a page A06 already names: ${detail.slice(0, 160)}`), 'failure(s)'),
      ...(alphaSkip.includes(A06) && alphaSkip.includes('be read as PNG') && namesThePage
        ? []
        : [`A19 does not SKIP naming the page and pointing at A06: ${JSON.stringify(alphaSkip.slice(0, 200))}`]),
    ];
    const oneReaderHeld = oneReaderProbes.length === 0;
    say(
      'PKR53_EVERY_READER_OF_THE_PAGE_STATES_THE_ONE_READERS_SENTENCE_AND_A19_POINTS_AT_A06',
      oneReaderHeld,
      probeDetail(
        oneReaderHeld,
        oneReaderProbes,
        'the pixel reader, A06 and the compiler all state one sentence about the WebP page, and A19 under the ' +
          `renderer profile raises no failure about it and SKIPs pointing at A06: ${alphaSkip}`,
      ),
      'three readers used to say three things about one file — `not a PNG (bad signature)`, `unexpected end of ' +
        'file` and a stack trace — and none of them what it was. One derivation, the way `pageFootprint` is one, is ' +
        'what stops the next reader from growing a fourth',
    );

    // PKR54 — the positive control: every real page is left exactly alone.
    const corpusPages = [
      ...new Set(atlases.flatMap((path) => parseAtlasText(readFileSync(path, 'utf8')).pages.map((page) => resolve(dirname(path), page.name)))),
    ];
    const corpusRefused = corpusPages.flatMap((path) => {
      try {
        readPngInfo(path);
        return [];
      } catch (err) {
        return [(err as Error).message.slice(0, 160)];
      }
    });
    const newWords = ['cannot be read as PNG', 'is a truncated PNG', 'not a PNG'];
    const positiveProbes = [
      ...floorProbes([[corpusPages.length, 1, `${corpusPages.length} corpus page(s) found`]], 'a positive control over no page measures nothing'),
      ...firstFew(corpusRefused.map((said) => `a corpus page is refused: ${said}`), 'page(s)'),
      ...[
        ['the real pack', honestSpine],
        ['the real pack under the renderer profile', honestHtml],
      ].flatMap(([label, report]) => {
        const r = report as ReturnType<typeof validate>;
        return [
          ...(r.passed.includes(A06) ? [] : [`${String(label)}: A06 is not a PASS`]),
          ...firstFew(
            r.failures.filter((f) => newWords.some((word) => f.detail.includes(word))).map((f) => `${String(label)}: ${f.assertion} says ${f.detail.slice(0, 120)}`),
            'row(s)',
          ),
        ];
      }),
      ...(honestHtml.passed.includes(A19) ? [] : ['the real pack under the renderer profile: A19 is not a PASS']),
    ];
    const positiveHeld = positiveProbes.length === 0;
    say(
      'PKR54_EVERY_CORPUS_PAGE_READS_AS_PNG_AND_THE_REAL_PACK_PASSES_A06_AND_A19_UNTOUCHED',
      positiveHeld,
      probeDetail(
        positiveHeld,
        positiveProbes,
        `${corpusPages.length} page(s) named by the corpus atlases read as PNG through the one reader, and the pack the ` +
          'forgeries were made from passes A06 under both profiles and A19 under the renderer\'s, with no row in ' +
          'either report saying a page is not a PNG',
      ),
      'a refusal of a foreign file is worth having only if it leaves every real one alone; the corpus pages are ' +
        'editor exports this tree did not write, which is what makes them the negative control rather than the ' +
        'fixture that agreed with the reader it was made for',
    );
    for (const pack of [honestPack, webpPack, jpegPack, inHeaderPack, halfwayPack]) rmSync(pack.dir, { recursive: true, force: true });
    rmSync(pressRoot, { recursive: true, force: true });
  }
}
