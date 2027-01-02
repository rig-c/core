import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  SUMMARY_EXTRA_FILES,
  SUMMARY_FILE,
  SUMMARY_FILE_END,
  SUMMARY_START,
  derivedFiguresAtOpenings,
  scanSummaryFigures,
} from '../tally-source.ts';
import type { TallyReporter } from './gutter.ts';

export function checkSummaryFigures(runnerDir: string, say: TallyReporter): { from: number; to: number } {
  // --- TY10: no figure in the summary was typed rather than counted ---------
  const summaryPath = resolve(runnerDir, SUMMARY_FILE);
  const source = readFileSync(summaryPath, 'utf8');
  const from = source.indexOf(SUMMARY_START);
  const to = from < 0 ? -1 : source.indexOf(SUMMARY_FILE_END, from);
  const summarySource = from < 0 || to < 0 ? null : source.slice(from + SUMMARY_START.length, to);
  const regions = summarySource === null
    ? null
    : [summarySource, ...SUMMARY_EXTRA_FILES.map((rel) => readFileSync(resolve(runnerDir, rel), 'utf8'))];
  const reads = regions === null ? null : regions.map((region) => scanSummaryFigures(region));
  const placedList = reads === null ? null : reads.map((one) => derivedFiguresAtOpenings(one.code, one.chunks));
  const read = reads === null ? null : {
    chunks: reads.flatMap((one) => one.chunks),
    scan: {
      openings: reads.reduce((sum, one) => sum + one.scan.openings, 0),
      derived: reads.reduce((sum, one) => sum + one.scan.derived, 0),
      written: reads.flatMap((one) => one.scan.written),
    },
  };
  const placed = placedList === null ? null : {
    calls: placedList.flatMap((one) => one.calls),
    misplaced: placedList.flatMap((one) => one.misplaced),
  };
  say(
    'TY10_EVERY_FIGURE_IN_THE_SUMMARY_COMES_OFF_THE_RUN_AND_NONE_IS_WRITTEN_INTO_IT',
    summarySource !== null &&
      read !== null &&
      placed !== null &&
      read.scan.written.length === 0 &&
      read.scan.openings > 0 &&
      read.scan.derived > 0 &&
      placed.calls.length > 0 &&
      placed.misplaced.length === 0,
    summarySource === null
      ? `the summary's own source was not found between ${JSON.stringify(SUMMARY_START)} and ${JSON.stringify(SUMMARY_FILE_END)} — ` +
        'the scan has nothing to read and cannot report a clean one'
      : `${read?.chunks.length ?? 0} literal run(s) of text, ${read?.scan.openings ?? 0} clause opening(s) of which ` +
        `${read?.scan.derived ?? 0} are filled by a value this run produced, and ${placed?.calls.length ?? 0} ` +
        `\`n('…')\` call(s) all sitting at one` +
        (placed !== null && placed.misplaced.length > 0 ? ` EXCEPT ${placed.misplaced.join(', ')}` : '') +
        (read !== null && read.scan.written.length > 0
          ? `; ${read.scan.written.length} figure(s) are written into the text rather than counted: ${read.scan.written.map((one) => `…${one}…`).join(' | ')}`
          : '; none is written into the text'),
    'the half `countOf` cannot reach: it refuses a number nobody produced, but only when the summary ASKS for ' +
      'one, and a digit typed into the prose asks for nothing. The three clauses left standing by #439 were each ' +
      'that — and each disagreed with its own suite. The last three conditions are the scanner held against the ' +
      'real region, because a summary rewritten into a shape with no clause openings in it would report a clean ' +
      'tree over nothing at all',
  );

  // --- TY11: the scanner planted, and the prose it must not fault on --------
  //
  // The mutant is on a miniature summary rather than on the real one, because
  // the real one is what the run must keep printing. What it carries is the
  // exact ambiguity the rule has to survive: a figure the run supplies, a figure
  // somebody typed, and two prose numbers — one mid-sentence and one inside the
  // arithmetic this summary really does quote (`v + 360 === 360`).
  const prose = "'…the wrap shown to REACH 360 from a threshold bisected on `v + 360 === 360`, 2 of them a round trip…'";
  const planted = `\`rigc selftest: green — \${breaks} breaks, + 4 static-rig controls, \` + '+ ' + n('event') + ' event controls (' + ${prose} + ')'`;
  const repaired = planted.replace('+ 4 static-rig controls', () => "+ ${n('static-rig')} static-rig controls");
  const plantedScan = scanSummaryFigures(planted);
  const repairedScan = scanSummaryFigures(repaired);
  const commented = scanSummaryFigures(`// states 6, run prints 11: , + 4 static-rig controls\n${repaired}`);
  // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). One term of six
  // went unread — the comment case — and it was stated as a CONSTANT CLAUSE
  // that IS the term: "a COMMENT quoting the stale figure faults in no way
  // either" asserts the verdict instead of reading it. Planted with the summary
  // scanner keeping a `//` comment as text instead of blanking it away, the old
  // line printed that clause word for word on the run where the comment faulted
  // — `B12`'s shape (#636), and `TY14`'s own origin sentence says this is the
  // sharpest of these negatives. The reading is spelled INLINE so the sweep can
  // see the repair.
  //
  // ⚠️ The other two clauses of the same sentence were the same defect and were
  // left standing then (issue #638). "faults in no way" and "all N of them
  // filled by a value" are `repairedScan.scan.written.length === 0` and
  // `repairedScan.scan.derived === repairedScan.scan.openings` written flat, and
  // one plant printed both false beside their own operands — `faults in no way
  // over 5 opening(s), all 3 of them filled by a value` — while the comment
  // clause three words later, the one already conditioned, told the truth.
  // 🔑 The two cannot be separated in one direction and can in the other:
  // `scanSummaryFigures` increments `derived` OR pushes to `written` for the
  // same opening, so a typed figure moves both, while an opening followed by
  // neither a digit nor the end of the chunk moves `derived` alone.
  say(
    'TY11_A_PLANTED_FIGURE_FAULTS_WHILE_THE_PROSE_BESIDE_IT_DOES_NOT',
    plantedScan.scan.written.length === 1 &&
      plantedScan.scan.written[0].includes('+ 4 static-rig controls') &&
      repairedScan.scan.written.length === 0 &&
      repairedScan.scan.openings >= plantedScan.scan.openings &&
      repairedScan.scan.derived === repairedScan.scan.openings &&
      commented.scan.written.length === 0,
    `the planted miniature faults exactly once, on …${plantedScan.scan.written[0] ?? 'nothing'}…, and its ` +
      `${plantedScan.scan.openings} clause opening(s) leave the quoted \`v + 360 === 360\` and the "2 of them" ` +
      `alone; the same text with that one figure interpolated ${
        repairedScan.scan.written.length === 0
          ? 'faults in no way'
          : `faults ${repairedScan.scan.written.length} time(s): ${repairedScan.scan.written.map((one) => `…${one}…`).join(' | ')}`
      } over ${repairedScan.scan.openings} ` +
      `opening(s), ${
        repairedScan.scan.derived === repairedScan.scan.openings
          ? `all ${repairedScan.scan.derived}`
          : `only ${repairedScan.scan.derived}`
      } of them filled by a value; and a COMMENT quoting the stale ` +
      `figure faults ${
        commented.scan.written.length === 0
          ? 'in no way either'
          : `${commented.scan.written.length} time(s): ${commented.scan.written.map((one) => `…${one}…`).join(' | ')}`
      }`,
    'the negative control is the whole design: a scanner that refused every literal number in this summary would ' +
      'be red on "26.25 degrees" and "[0, 360)" and would then need an exception table beside it, which is the ' +
      'defect this file gates for everywhere else. The comment case is the third side — a comment emits nothing, ' +
      'so a note ABOUT a stale figure must not read as one',
  );

  return { from, to };
}
