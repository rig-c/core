import { floorProbes } from '../../support/floor-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { linesOfCode, modelInputOf, threadedModel } from '../../support/supplier-journal.ts';
import {
  atlasWithPagesOffDisk,
  atlasWithPagesUnreadable,
  cutInsideFirstIdat,
  zeroDimension,
  brokenStream,
  streamInThreeIdats,
  unreadableFirstPartPage,
  firstPartPageAs,
  notAPng,
} from '../fixture-mutants.ts';
import { pagesOfAtlas } from '../../../src/model.ts';
import { pngProblem } from '../../../src/png.ts';
import { validate as validateOverSpine, VALIDATE_PROFILES, type ValidateInput, type ValidateReport } from '../../../src/validate.ts';
import { validateModel, type ModelReport } from '../../../src/assertions/model/index.ts';
import { decodePng, encodePng } from '../../../tools/plate.ts';
import type { Say } from './verdict-lines.ts';
import type { SupplierFixture } from './fixture-builds.ts';

// VF17: a page file not on disk prints the same lines on both sides (issue #1055)
//
// The twin convention (VF03) compares the lines of the codes a break FAILS,
// and on this break that is A17 alone: A06 and A19 now SKIP, so their lines
// are compared here, on every fixture under both profiles, with no page,
// the first page and every page off the disk. The pages present are the
// tolerance: there neither side prints a #1055 SKIP.
export function checkMissingAtlasPages(say: Say, fixtures: readonly SupplierFixture[]): void {
  const probes: string[] = [];
  const pageCodes = ['A06_ATLAS_PAGE_SIZE_MATCHES_PNG', 'A17_ATLAS_PAGE_FILES_EXIST', 'A19_OVERLAY_PNGS_HAVE_ALPHA'];
  const unreadSkips = (report: ValidateReport | ModelReport): string[] =>
    report.skipped
      .filter((s) => (s.assertion === 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG' || s.assertion === 'A19_OVERLAY_PNGS_HAVE_ALPHA') && s.reason.includes('A17_ATLAS_PAGE_FILES_EXIST'))
      .map((s) => s.assertion.slice(0, 3));
  const counts = { compared: 0, lines: 0, skipsPresent: 0, skipsOff: 0 };
  let plantDiffered = false;
  for (const { opts, result } of fixtures) {
    const modelText = threadedModel(result, result.atlasText) ?? '';
    let first = true;
    const variants: Array<[string, string]> = [
      ['no page off disk', result.atlasText],
      [
        'the first page off disk',
        atlasWithPagesOffDisk(result.atlasText, () => {
          const was = first;
          first = false;
          return was;
        }).atlasText,
      ],
      ['every page off disk', atlasWithPagesOffDisk(result.atlasText, () => true).atlasText],
    ];
    for (const profile of VALIDATE_PROFILES) {
      const reports: Array<{ spine: ValidateReport; model: ModelReport }> = [];
      for (const [label, atlasText] of variants) {
        const input: ValidateInput = { skeletonText: result.skeletonText, atlasText, atlasDir: opts.outDir, declaredDurations: result.declaredDurations, rig: result.rig, profile };
        const doc = JSON.parse(modelText) as Record<string, unknown>;
        doc.pages = pagesOfAtlas(atlasText);
        const spineReport = validateOverSpine(input);
        const modelReport = validateModel(modelInputOf(input, `${JSON.stringify(doc, null, 2)}\n`));
        reports.push({ spine: spineReport, model: modelReport });
        counts.compared++;
        for (const code of pageCodes) {
          const a = linesOfCode(spineReport, code);
          const b = linesOfCode(modelReport, code);
          counts.lines += a.length;
          if (a.join('\n') !== b.join('\n')) probes.push(`${opts.rigPath} [${profile}] ${label} ${code.slice(0, 3)}: validate() ${JSON.stringify(a)}, the model side ${JSON.stringify(b)}`);
        }
        if (atlasText === result.atlasText) counts.skipsPresent += unreadSkips(spineReport).length + unreadSkips(modelReport).length;
        else {
          const said = unreadSkips(spineReport);
          counts.skipsOff += said.length;
          if (!said.includes('A06')) probes.push(`${opts.rigPath} [${profile}] ${label}: A06 printed no SKIP naming the page it did not read`);
        }
      }
      // The plant: the comparison can fail — the present build's model lines against the spine lines with every page off.
      const a06 = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';
      if (linesOfCode(reports[0].model, a06).join('\n') !== linesOfCode(reports[2].spine, a06).join('\n')) plantDiffered = true;
    }
  }
  if (counts.skipsPresent !== 0) probes.push(`${counts.skipsPresent} #1055 SKIP(s) printed on a build whose pages are all on disk`);
  if (!plantDiffered) probes.push("the present build's A06 lines read the same as the build with every page off disk, so the comparison measures nothing");
  probes.push(...floorProbes([[counts.compared, 1, `${counts.compared} report pair(s) compared`], [counts.skipsOff, 1, `${counts.skipsOff} #1055 SKIP(s) read`]], 'and a comparison over nothing is not a comparison'));
  const held = probes.length === 0;
  say(
    'VF17_A_PAGE_FILE_NOT_ON_DISK_PRINTS_THE_SAME_A06_A17_A19_LINES_ON_BOTH_SIDES',
    held,
    probeDetail(
      held,
      probes,
      `${counts.compared} report pair(s) — ${fixtures.length} fixture(s) × ${VALIDATE_PROFILES.length} profile(s) × no page, the first and every page off disk — ` +
        `${counts.lines} line(s) of [A06 A17 A19] identical on both sides; ${counts.skipsOff} SKIP(s) of A06/A19 naming a page not read, 0 on the builds whose pages are present; ` +
        "the present build's A06 lines differ from those of the build with every page off, so the comparison can fail",
    ),
    "issue #1055: A06's size clause and A19 walked past a page file they could not open and printed PASS; they now SKIP naming it, and VF03's twins compare only the lines a break fails",
  );
}

// VF18: a page file on disk and not a PNG prints the same lines on both sides (issue #1064)
//
// VF17's comparison over the other way a page goes unread. The twin
// convention (VF03) compares the lines of the codes a break FAILS, which on
// this break is A06 alone, so A19's SKIP — the line #1064 moved — is
// compared here: every fixture under both profiles, with no page made
// unreadable, the first page carrying a part replaced by text and by a PNG
// cut inside its pixel data, and every page replaced by text. On each
// unreadable build, every such page is named by exactly one failure line on
// each side, A06's. The pages as built are the tolerance: there neither
// side prints a #1064 SKIP.
export function checkUnreadableAtlasPages(say: Say, fixtures: readonly SupplierFixture[]): void {
  const probes: string[] = [];
  const A06 = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';
  const A19 = 'A19_OVERLAY_PNGS_HAVE_ALPHA';
  const pageCodes = [A06, 'A17_ATLAS_PAGE_FILES_EXIST', A19];
  const unreadableSkips = (report: ValidateReport | ModelReport): number =>
    report.skipped.filter((s) => s.assertion === A19 && s.reason.includes(A06)).length;
  const counts = { compared: 0, lines: 0, skipsPresent: 0, skipsUnreadable: 0, namedOnce: 0 };
  let plantDiffered = false;
  for (const { opts, result } of fixtures) {
    const modelText = threadedModel(result, result.atlasText) ?? '';
    const firstPart = (tag: string, bytes: (png: Uint8Array) => Uint8Array): { atlasText: string; moved: string[] } =>
      unreadableFirstPartPage(result, opts.outDir, tag, bytes);
    const variants: Array<[string, { atlasText: string; moved: string[] }]> = [
      ['no page unreadable', { atlasText: result.atlasText, moved: [] }],
      ['the first page carrying a part as text', firstPart('vf18_text', notAPng)],
      ['the first page carrying a part cut inside its pixel data', firstPart('vf18_cut', cutInsideFirstIdat)],
      ['every page as text', atlasWithPagesUnreadable(result.atlasText, opts.outDir, 'vf18_all', notAPng, () => true)],
    ];
    for (const profile of VALIDATE_PROFILES) {
      const reports: Array<{ spine: ValidateReport; model: ModelReport }> = [];
      for (const [label, { atlasText, moved }] of variants) {
        const input: ValidateInput = { skeletonText: result.skeletonText, atlasText, atlasDir: opts.outDir, declaredDurations: result.declaredDurations, rig: result.rig, profile };
        const doc = JSON.parse(modelText) as Record<string, unknown>;
        doc.pages = pagesOfAtlas(atlasText);
        const spineReport = validateOverSpine(input);
        const modelReport = validateModel(modelInputOf(input, `${JSON.stringify(doc, null, 2)}\n`));
        reports.push({ spine: spineReport, model: modelReport });
        counts.compared++;
        for (const code of pageCodes) {
          const a = linesOfCode(spineReport, code);
          const b = linesOfCode(modelReport, code);
          counts.lines += a.length;
          if (a.join('\n') !== b.join('\n')) probes.push(`${opts.rigPath} [${profile}] ${label} ${code.slice(0, 3)}: validate() ${JSON.stringify(a)}, the model side ${JSON.stringify(b)}`);
        }
        if (moved.length === 0) {
          counts.skipsPresent += unreadableSkips(spineReport) + unreadableSkips(modelReport);
          continue;
        }
        if (profile === 'rig-play') counts.skipsUnreadable += unreadableSkips(spineReport);
        for (const [side, report] of [['validate()', spineReport], ['the model side', modelReport]] as const) {
          for (const name of moved) {
            const naming = report.failures.filter((f) => f.detail.includes(`"${name}"`)).map((f) => f.assertion.slice(0, 3));
            if (naming.length === 1 && naming[0] === 'A06') counts.namedOnce++;
            else probes.push(`${opts.rigPath} [${profile}] ${label}: ${side} names "${name}" by [${naming.join('+') || 'nothing'}], where one unreadable file is A06's one line`);
          }
        }
      }
      // The plant: the comparison can fail — the present build's model lines against the spine lines with every page unreadable.
      if (linesOfCode(reports[0].model, A06).join('\n') !== linesOfCode(reports[3].spine, A06).join('\n')) plantDiffered = true;
    }
  }
  if (counts.skipsPresent !== 0) probes.push(`${counts.skipsPresent} #1064 SKIP(s) printed on a build whose pages are all readable`);
  if (!plantDiffered) probes.push("the present build's A06 lines read the same as the build with every page unreadable, so the comparison measures nothing");
  probes.push(
    ...floorProbes(
      [
        [counts.compared, 1, `${counts.compared} report pair(s) compared`],
        [counts.skipsUnreadable, 1, `${counts.skipsUnreadable} #1064 SKIP(s) read`],
        [counts.namedOnce, 1, `${counts.namedOnce} page naming(s) read`],
      ],
      'and a comparison over nothing is not a comparison',
    ),
  );
  const held = probes.length === 0;
  say(
    'VF18_A_PAGE_FILE_THAT_IS_NOT_A_PNG_PRINTS_THE_SAME_A06_A17_A19_LINES_ON_BOTH_SIDES_AND_A06_ALONE_NAMES_IT',
    held,
    probeDetail(
      held,
      probes,
      `${counts.compared} report pair(s) — ${fixtures.length} fixture(s) × ${VALIDATE_PROFILES.length} profile(s) × no page, the first page carrying a part as text and cut, every page as text — ` +
        `${counts.lines} line(s) of [A06 A17 A19] identical on both sides; ${counts.namedOnce} naming(s) of an unreadable page, each by A06's one line; ` +
        `${counts.skipsUnreadable} A19 SKIP(s) pointing at A06 under rig-play, 0 on the builds whose pages are readable; ` +
        "the present build's A06 lines differ from those of the build with every page unreadable, so the comparison can fail",
    ),
    "issue #1064: a page on disk that is not a PNG was named by A06 and again by A19's \"not measured\" FAIL; A19 now SKIPs pointing at A06, and VF03's twins compare only the lines a break fails",
  );
}

// VF21 / VF22: the two states #1064 left, on both sides (issues #1073, #1074)
//
// VF18's comparison over a page whose IHDR states a dimension of 0 (VF21)
// and one whose compressed stream is broken behind an intact header (VF22).
// On each broken build every such page is named by exactly one failure
// line on each side, A06's, carrying the card's own phrase; A19 SKIPs
// pointing at A06 under rig-play. The tolerance is twofold: the pages as
// built print no such line on either side, and the nearest legal file —
// a 1x1 PNG for VF21, the same stream re-cut into three IDATs for VF22 —
// prints A06's pristine lines on both sides. The plant: the pristine model
// lines against the broken spine lines, which must differ.
export function checkDamagedPngs(say: Say, fixtures: readonly SupplierFixture[]): void {
  const twinOfUnreadable = (
    code: string,
    breaks: ReadonlyArray<[string, string, (png: Uint8Array) => Uint8Array]>,
    phrase: string,
    legal: [string, (png: Uint8Array) => Uint8Array],
    origin: string,
  ): void => {
    const probes: string[] = [];
    const A06 = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';
    const A19 = 'A19_OVERLAY_PNGS_HAVE_ALPHA';
    const pageCodes = [A06, 'A17_ATLAS_PAGE_FILES_EXIST', A19];
    const phrased = (report: ValidateReport | ModelReport): number => report.failures.filter((f) => f.assertion === A06 && f.detail.includes(phrase)).length;
    const unreadableSkips = (report: ValidateReport | ModelReport): number =>
      report.skipped.filter((s) => s.assertion === A19 && s.reason.includes(A06)).length;
    const counts = { compared: 0, lines: 0, tolerated: 0, skipsUnreadable: 0, namedOnce: 0 };
    let plantDiffered = false;
    for (const { opts, result } of fixtures) {
      const modelText = threadedModel(result, result.atlasText) ?? '';
      const variants: Array<[string, { atlasText: string; moved: string[] }, boolean]> = [
        ['no page edited', { atlasText: result.atlasText, moved: [] }, false],
        [legal[0], firstPartPageAs(result, opts.outDir, `legal_${code}`, legal[1]), false],
        ...breaks.map(([label, tag, bytes]): [string, { atlasText: string; moved: string[] }, boolean] => [label, unreadableFirstPartPage(result, opts.outDir, tag, bytes), true]),
      ];
      for (const profile of VALIDATE_PROFILES) {
        const reports: Array<{ spine: ValidateReport; model: ModelReport }> = [];
        for (const [label, { atlasText, moved }, broken] of variants) {
          const input: ValidateInput = { skeletonText: result.skeletonText, atlasText, atlasDir: opts.outDir, declaredDurations: result.declaredDurations, rig: result.rig, profile };
          const doc = JSON.parse(modelText) as Record<string, unknown>;
          doc.pages = pagesOfAtlas(atlasText);
          const spineReport = validateOverSpine(input);
          const modelReport = validateModel(modelInputOf(input, `${JSON.stringify(doc, null, 2)}\n`));
          reports.push({ spine: spineReport, model: modelReport });
          counts.compared++;
          for (const pageCode of pageCodes) {
            const a = linesOfCode(spineReport, pageCode);
            const b = linesOfCode(modelReport, pageCode);
            counts.lines += a.length;
            if (a.join('\n') !== b.join('\n')) probes.push(`${opts.rigPath} [${profile}] ${label} ${pageCode.slice(0, 3)}: validate() ${JSON.stringify(a)}, the model side ${JSON.stringify(b)}`);
          }
          if (!broken) {
            // The tolerance: no such line, no #1064 SKIP, and A06 printing what the pristine build prints.
            const said = phrased(spineReport) + phrased(modelReport) + unreadableSkips(spineReport) + unreadableSkips(modelReport);
            const verdictOf = (report: ValidateReport): string => `${report.passed.includes(A06) ? 'PASS' : 'not PASS'} with ${report.failures.filter((f) => f.assertion === A06).length} failure(s)`;
            if (said !== 0) probes.push(`${opts.rigPath} [${profile}] ${label}: ${said} refusal line(s) or SKIP(s) on a page that reads`);
            else if (verdictOf(spineReport) !== verdictOf(reports[0].spine)) probes.push(`${opts.rigPath} [${profile}] ${label}: A06 ${verdictOf(spineReport)} where the pristine build is ${verdictOf(reports[0].spine)}`);
            else counts.tolerated++;
            continue;
          }
          if (profile === 'rig-play') counts.skipsUnreadable += unreadableSkips(spineReport);
          for (const [side, report] of [['validate()', spineReport], ['the model side', modelReport]] as const) {
            for (const name of moved) {
              const naming = report.failures.filter((f) => f.detail.includes(`"${name}"`)).map((f) => f.assertion.slice(0, 3));
              if (naming.length === 1 && naming[0] === 'A06' && phrased(report) === 1) counts.namedOnce++;
              else probes.push(`${opts.rigPath} [${profile}] ${label}: ${side} names "${name}" by [${naming.join('+') || 'nothing'}] with ${phrased(report)} A06 line(s) saying ${JSON.stringify(phrase)}, where one such file is A06's one line`);
            }
          }
        }
        // The plant: the comparison can fail — the pristine build's model lines against the first break's spine lines.
        if (linesOfCode(reports[0].model, A06).join('\n') !== linesOfCode(reports[2].spine, A06).join('\n')) plantDiffered = true;
      }
    }
    if (!plantDiffered) probes.push("the pristine build's A06 lines read the same as the broken build's, so the comparison measures nothing");
    probes.push(
      ...floorProbes(
        [
          [counts.compared, 1, `${counts.compared} report pair(s) compared`],
          [counts.tolerated, 1, `${counts.tolerated} readable build(s) read`],
          [counts.skipsUnreadable, 1, `${counts.skipsUnreadable} A19 SKIP(s) read`],
          [counts.namedOnce, 1, `${counts.namedOnce} page naming(s) read`],
        ],
        'and a comparison over nothing is not a comparison',
      ),
    );
    const held = probes.length === 0;
    say(
      code,
      held,
      probeDetail(
        held,
        probes,
        `${counts.compared} report pair(s) — ${fixtures.length} fixture(s) × ${VALIDATE_PROFILES.length} profile(s) × no page edited, ${legal[0]}, ${breaks.map(([label]) => label).join(', ')} — ` +
          `${counts.lines} line(s) of [A06 A17 A19] identical on both sides; ${counts.namedOnce} naming(s) of a broken page, each by A06's one line saying ${JSON.stringify(phrase)}; ` +
          `${counts.skipsUnreadable} A19 SKIP(s) pointing at A06 under rig-play; ${counts.tolerated} readable build(s) with no such line and no SKIP; ` +
          "the pristine build's A06 lines differ from the broken build's, so the comparison can fail",
      ),
      origin,
    );
  };
  {
    // The boundary the refusal stands on, read off the reader rather than a fixture: 1 is the smallest legal dimension.
    const one = pngProblem(encodePng(1, 1, new Uint8Array(4)), '1x1.png');
    const zero = pngProblem(encodePng(1, 1, new Uint8Array(4)).map((b, i) => (i >= 16 && i < 20 ? 0 : b)), '0x1.png');
    if (one !== null || zero === null) {
      say(
        'VF21_A_PAGE_WHOSE_IHDR_STATES_A_DIMENSION_OF_0_PRINTS_THE_SAME_LINES_ON_BOTH_SIDES_AND_A06_ALONE_NAMES_IT',
        false,
        `the reader's boundary is not at 1: a 1x1 PNG reads ${JSON.stringify(one)}, a 0x1 one ${JSON.stringify(zero)}`,
        'issue #1073',
      );
    } else {
      twinOfUnreadable(
        'VF21_A_PAGE_WHOSE_IHDR_STATES_A_DIMENSION_OF_0_PRINTS_THE_SAME_LINES_ON_BOTH_SIDES_AND_A06_ALONE_NAMES_IT',
        [
          ['the first page carrying a part with width 0', 'vf21_w0', zeroDimension(0)],
          ['the same with height 0', 'vf21_h0', zeroDimension(1)],
        ],
        ', where the format requires each dimension to be at least 1',
        ['the same page re-encoded whole', (png) => { const plate = decodePng(png); return encodePng(plate.width, plate.height, plate.data); }],
        "issue #1073: a page whose IHDR stated a dimension of 0 was read as a PNG of the wrong size, A06's grid sentence at 0.0000 and A19's \"not measured\" per region; the reader now refuses it and A19 SKIPs pointing at A06",
      );
    }
  }
  twinOfUnreadable(
    'VF22_A_PAGE_WHOSE_COMPRESSED_STREAM_IS_BROKEN_PRINTS_THE_SAME_LINES_ON_BOTH_SIDES_AND_A06_ALONE_NAMES_IT',
    [['the first page carrying a part with its stream broken past its first half', 'vf22_zlib', brokenStream]],
    'image data cannot be decoded: the decoder stops with "',
    ['the same stream re-cut into three IDAT chunks', streamInThreeIdats],
    "issue #1074: a page with an intact header over a broken stream passed A06 and was named only by A19's `threw: cannot decode PNG …`; A06 now names it in a sentence carrying the decoder's words, and A19 SKIPs",
  );
}
