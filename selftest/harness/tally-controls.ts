import {
  VERDICT_GUTTER,
  QUIET_GUTTER,
  FAIL_GUTTER,
  gutterWord,
  codeOf,
  codeCollisions,
  prefixOpeningCollisions,
  type SuiteBlock,
  type SuiteReads,
  statedFailures,
  type SuitePart,
  partFaults,
  returnedFaults,
  tallyFaults,
} from './tally-cases.ts';
import { type TallyHarnessSources, readTallyHarnessSources } from '../support/harness-sources.ts';
import { floorProbes } from '../support/floor-probes.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { checkSelftestStateSplit } from '../support/state-split-evidence.ts';
import { ROOT } from '../support/root.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript-api';
import { selftestPopulationFaults } from '../../scripts/selftest_population.ts';
import { type CorpusCaseVerdict } from '../suites/core.ts';
import { RunTally } from './run-tally.ts';
import {
  SUMMARY_START,
  SUMMARY_END,
  scanSummaryFigures,
  derivedFiguresAtOpenings,
  tallyHarnessBindings,
  type ConstantScan,
  summaryOnlyConstants,
} from './tally-source.ts';

/**
 * The tally against the ways it could count wrong, and the floor against the
 * ways a suite goes quiet (issue #439).
 *
 * ⭐ `TY01` is the two-sided half everything else rests on: the scanner is held
 * against the lines `reportCase` — the printer nearly every suite here uses —
 * actually emits, so a change to the shape of a case line faults here instead of
 * quietly taking the count down. The rest plant, on synthetic blocks, each way a
 * run can stop covering what its summary says it covers.
 */
export function checkTallyCases(
  live: RunTally,
  runnerDir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { corpusCaseVerdict, corpusHoleLines, CORE_CORPUS_CASES, coreSuiteSourcePlant, coreCorpusReading, findTallySuiteFunction }: {
    corpusCaseVerdict(probes: readonly string[], floors: ReadonlySet<string>, hole: string | null): CorpusCaseVerdict;
    corpusHoleLines(name: string, probes: readonly string[]): string[];
    CORE_CORPUS_CASES: readonly { name: string; verdict: CorpusCaseVerdict; absent: boolean }[];
    coreSuiteSourcePlant(body: string): TallyHarnessSources;
    coreCorpusReading(cases: ReadonlyArray<{ name: string; verdict: CorpusCaseVerdict }>): string;
    findTallySuiteFunction(sources: TallyHarnessSources, name: string): ts.FunctionDeclaration | undefined;
  },
): void {
  /** Everything a run prints while `emit` runs, captured instead of printed. */
  const captured = (emit: () => void): string[] => {
    const lines: string[] = [];
    const real = console.log;
    console.log = (...args: unknown[]): void => {
      lines.push(args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' '));
    };
    try {
      emit();
    } finally {
      console.log = real;
    }
    return lines;
  };

  const block = (over: Partial<SuiteBlock>): SuiteBlock => ({
    key: 'suite',
    ran: true,
    controls: 3,
    quiet: 0,
    headers: 1,
    fails: 0,
    returned: 0,
    names: [],
    ...over,
  });
  const gutterOf = (...words: string[]): Map<string, number> => {
    const counted = new Map<string, number>();
    for (const word of words) counted.set(word, (counted.get(word) ?? 0) + 1);
    return counted;
  };
  /** A healthy run: two suites that ran, one that said out loud that it did not. */
  const healthy = [block({ key: 'alpha', controls: 2 }), block({ key: 'beta', controls: 3 }), block({ key: 'gamma', ran: false, controls: 0, quiet: 1 })];
  const healthyGutter = gutterOf('PASS', 'PASS', 'PASS', 'PASS', 'FAIL', 'SKIP');
  const healthyTotal = 5;

  // --- TY01: the scanner against the lines this file actually prints ---------
  const passLines = captured(() => {
    reportCase('TY_PROBE', true, 'a detail line', 'an origin line');
  });
  const failLines = captured(() => {
    reportCase('TY_PROBE', false, 'a detail line', 'an origin line');
  });
  const gutterLines = (lines: string[]): string[] => lines.filter((line) => gutterWord(line) !== null);
  say(
    'TY01_THE_SCANNER_READS_THE_CASE_LINES_THIS_FILE_PRINTS_AND_NOTHING_ELSE',
    passLines.length === 3 &&
      failLines.length === 1 &&
      gutterLines(passLines).length === 1 &&
      gutterLines(failLines).length === 1 &&
      gutterWord(gutterLines(passLines)[0]) === 'PASS' &&
      gutterWord(gutterLines(failLines)[0]) === FAIL_GUTTER &&
      VERDICT_GUTTER.includes('PASS') &&
      VERDICT_GUTTER.includes(FAIL_GUTTER),
    // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). Two terms went
    // unread and both are readings of ONE value — the vocabulary constant — so
    // printing it once names either of them outright, where a list would be two
    // rows restating the same array. Planted with `FAIL` taken out of
    // `VERDICT_GUTTER`, the old line printed `{PASS} and {FAIL}` and the
    // sentence around it was true in every clause: the term that fell was the
    // tally's own vocabulary, which was nowhere on it.
    `a green case prints ${passLines.length} line(s) and a red one ${failLines.length}, of which exactly one each ` +
      `is a case line — {${gutterLines(passLines).map((line) => gutterWord(line)).join(', ')}} and ` +
      `{${gutterLines(failLines).map((line) => gutterWord(line)).join(', ')}} — and its detail and origin lines ` +
      `are not counted; the tally's verdict vocabulary is {${VERDICT_GUTTER.join(', ')}}, of which ${FAIL_GUTTER} ` +
      'is the failing word',
    'the count is taken off the printed line, so the shape of that line is the derivation: if a case line moved to ' +
      'a different indent or a different word, every count in the summary would fall and nothing would go red',
  );

  // --- TY02: the vocabulary THIS run has printed, against the known one ------
  const unknown = [...live.gutter.keys()].filter((word) => !VERDICT_GUTTER.includes(word) && !QUIET_GUTTER.includes(word));
  const verdictsSoFar = [...live.gutter].filter(([word]) => VERDICT_GUTTER.includes(word)).reduce((total, [, n]) => total + n, 0);
  say(
    'TY02_EVERY_GUTTER_WORD_THIS_RUN_HAS_PRINTED_IS_ONE_THE_TALLY_KNOWS',
    unknown.length === 0 && verdictsSoFar > 0 && live.blocks.length > 0,
    unknown.length > 0
      ? `this run printed under gutter word(s) the tally does not know: ${unknown.join(', ')}`
      : `${live.blocks.length} suite(s) tallied so far, ${verdictsSoFar} case line(s) recognised, gutter vocabulary ` +
        `{${[...live.gutter.keys()].sort().join(' ')}} — all of it known`,
    'the synthetic plants below prove the floor fires; this one proves the floor is looking at the real run, which ' +
      'is the half a table of synthetic blocks cannot supply',
  );

  // --- TY03: the floor, red-first on a suite that went to zero --------------
  const emptied = [block({ key: 'alpha', controls: 2 }), block({ key: 'beta', controls: 0 }), healthy[2]];
  const emptiedFaults = tallyFaults(emptied, gutterOf('PASS', 'PASS', 'SKIP'), 2);
  // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). One term of three
  // went unread — the negative half, that the healthy set faults in no way —
  // and it was stated as a CONSTANT CLAUSE that IS the term: "the healthy set
  // faults in no way" is the assertion, not a reading of it. Planted with the
  // healthy set's "beta" emptied, the old line printed that clause word for
  // word on the run where the healthy set faulted. `B12`'s shape (#636), in the
  // suite that exists to refuse exactly this.
  const healthyFaults = tallyFaults(healthy, healthyGutter, healthyTotal);
  say(
    'TY03_A_SUITE_THAT_RAN_AND_MEASURED_NOTHING_IS_NAMED',
    healthyFaults.length === 0 &&
      emptiedFaults.length === 1 &&
      emptiedFaults[0].includes('"beta"'),
    `the healthy set faults in ${healthyFaults.length === 0 ? 'no way' : `${healthyFaults.length} way(s) — ${healthyFaults.join('; ')}`}` +
      `; the same set with "beta" emptied faults once — ${emptiedFaults[0] ?? 'nothing'}`,
    'two-sided on purpose: a floor that only ever reports is satisfied by a checker that reports on everything, and ' +
      'the run this gate protects is green almost always',
  );

  // --- TY04: the floor is per suite, never on their sum ---------------------
  //
  // ⚠️ This is the shape issue #439 is about. The `DW` suite grew from 24 cases
  // to 29 while its stated floor stayed at 24; the run stayed green because a
  // sum that is too low still clears. Here the emptied set's TOTAL is HIGHER
  // than the healthy one's and one suite is nevertheless dead.
  const grown = [block({ key: 'alpha', controls: 20 }), block({ key: 'beta', controls: 0 }), healthy[2]];
  const grownFaults = tallyFaults(grown, gutterOf(...Array<string>(20).fill('PASS'), 'SKIP'), 20);
  const controlsIn = (blocks: readonly SuiteBlock[]): number => blocks.reduce((total, one) => total + one.controls, 0);
  const grownControls = controlsIn(grown);
  const healthyControls = controlsIn(healthy);
  // ⚠️ `summedFloorHolds` used to be a term of the verdict that the detail did
  // not read, and the detail spelled the same comparison out as a LITERAL — "is
  // higher than" — over two interpolated totals. Planted at `controls: 1` in
  // place of 20 this line printed *"a set whose total (1) is higher than the
  // healthy set's (5)"*, asserting on its own red run the comparison the
  // verdict had just refused (issue #519). The figures were never the problem:
  // they were interpolated, current and correct, and the words over them were
  // not derived from anything.
  const ty04Probes = [
    ...(grownControls > healthyControls
      ? []
      : [
          `the grown set totals ${grownControls} case line(s) and the healthy set ${healthyControls}: this case ` +
            'says something only while the grown total is the HIGHER of the two, and here it is not',
        ]),
    ...(grownFaults.length === 1
      ? []
      : [`the grown set faulted ${grownFaults.length} time(s) rather than once: ${grownFaults.join('; ') || 'nothing'}`]),
    ...(grownFaults[0]?.includes('"beta"') === true
      ? []
      : [`the fault raised does not name the dead suite: ${grownFaults[0] ?? 'nothing'}`]),
  ];
  const ty04Held = ty04Probes.length === 0;
  say(
    'TY04_THE_FLOOR_IS_PER_SUITE_SO_A_HIGHER_TOTAL_DOES_NOT_HIDE_A_DEAD_ONE',
    ty04Held,
    probeDetail(
      ty04Held,
      ty04Probes,
      `a set whose total (${grownControls}) is higher than the healthy set's (${healthyControls}) still faults, ` +
        `because "beta" is dead: ${grownFaults[0] ?? 'nothing'}`,
    ),
    'the floor this replaced was one number over the whole run, and a growing suite pays for a dead one under a sum',
  );

  // --- TY05: a suite call nobody wrapped ------------------------------------
  const unwrapped = tallyFaults(healthy, healthyGutter, healthyTotal + 4);
  // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). Exactly one term of
  // the verdict below went unread, and its two siblings are already named by
  // `unwrapped[0]`, so a list here would rewrite two branches that are right to
  // repair one that is not. What that term printed was "agree in no faults" —
  // the wanted answer, stated flat, on the run raised by them not agreeing.
  const wrapped = tallyFaults(healthy, healthyGutter, healthyTotal);
  say(
    'TY05_CASE_LINES_PRINTED_OUTSIDE_EVERY_TALLIED_SUITE_ARE_NAMED',
    unwrapped.length === 1 && unwrapped[0].includes('4 case line(s)') && wrapped.length === 0,
    `4 case lines printed by nobody's suite fault — ${unwrapped[0] ?? 'nothing'} — and the same blocks with the ` +
      `run's own count ${wrapped.length === 0 ? 'agree in no faults' : `fault in ${wrapped.length}: ${wrapped.join('; ')}`}`,
    'the counts are derived, so the way this stops covering the run is a suite that is called and never wrapped: ' +
      'its cases would print, pass, and belong to no block',
  );

  // --- TY06: one section per suite ------------------------------------------
  const noHeader = tallyFaults([block({ key: 'alpha', headers: 0 })], gutterOf('PASS', 'PASS', 'PASS'), 3);
  const twoHeaders = tallyFaults([block({ key: 'alpha', headers: 2 })], gutterOf('PASS', 'PASS', 'PASS'), 3);
  const mute = tallyFaults([block({ key: 'alpha', ran: false, controls: 0, quiet: 0, headers: 1 })], gutterOf(), 0);
  say(
    'TY06_A_BLOCK_IS_ONE_SECTION_AND_A_SUITE_THAT_DID_NOT_RUN_SAYS_SO',
    noHeader.length === 1 &&
      twoHeaders.length === 1 &&
      noHeader[0].includes('0 section') &&
      twoHeaders[0].includes('2 section') &&
      mute.some((fault) => fault.includes('printed no line saying so')),
    `a block over no section and a block over two both fault (${noHeader[0] ?? 'nothing'}; ${twoHeaders[0] ?? 'nothing'}), ` +
      `and a suite that opened a section, did not run and said nothing faults too (${mute.find((f) => f.includes('saying so')) ?? 'nothing'})`,
    'a wrapper that brackets two suite calls at once would make one of them uncountable and both of them look ' +
      'covered, and a suite that skips in silence reads exactly like a suite with no cases',
  );

  // --- TY07: the scanner going blind rather than red ------------------------
  const strange = tallyFaults(healthy, gutterOf('PASS', 'PASS', 'PASS', 'PASS', 'FAIL', 'SKIP', 'WARN'), healthyTotal);
  const nothing = tallyFaults([block({ key: 'alpha', controls: 0, ran: false, quiet: 1 })], gutterOf('SKIP'), 0);
  say(
    'TY07_AN_UNKNOWN_GUTTER_WORD_AND_A_SCAN_THAT_MATCHED_NOTHING_BOTH_FAULT',
    strange.length === 1 && strange[0].includes('"WARN"') && nothing.some((fault) => fault.includes('matched nothing')),
    `a line under an unrecognised gutter word faults (${strange[0] ?? 'nothing'}) and a run in which not one case ` +
      `line was recognised faults (${nothing.find((f) => f.includes('matched nothing')) ?? 'nothing'})`,
    "CUR01's argument on this surface: a scanner that stops matching does not go red, it goes quiet, and every " +
      'count in the summary would come down with it while the run still printed green',
  );

  // --- TY08: the summary cannot describe a suite this run does not have -----
  const absent = new RunTally();
  absent.of('never-measured', () => null, { ran: () => false });
  const threw = (read: () => number): string | null => {
    try {
      read();
      return null;
    } catch (err) {
      return (err as Error).message;
    }
  };
  const liveKey = live.blocks[0]?.key ?? '';
  const unknownKeyMessage = threw(() => absent.countOf('a-suite-nobody-ran'));
  const emptyKeyMessage = threw(() => absent.countOf('never-measured'));
  say(
    'TY08_THE_SUMMARY_CANNOT_STATE_A_COUNT_NO_SUITE_PRODUCED',
    unknownKeyMessage !== null &&
      unknownKeyMessage.includes('a-suite-nobody-ran') &&
      emptyKeyMessage !== null &&
      emptyKeyMessage.includes('never-measured') &&
      liveKey !== '' &&
      threw(() => live.countOf(liveKey)) === null &&
      live.countOf(liveKey) === (live.blocks[0]?.controls ?? -1),
    `asking for a suite that never ran refuses (${unknownKeyMessage ?? 'it did not'}), asking for one that measured ` +
      `nothing refuses (${emptyKeyMessage ?? 'it did not'}), and asking for "${liveKey}" returns the ` +
      `${live.countOf(liveKey)} case line(s) it actually printed`,
    'the other direction of #439: a summary that names a suite the run does not have would otherwise print a ' +
      'number for it, and the number would be whatever the last edit left behind',
  );

  // --- TY09: a suite that did not run and printed nothing at all ------------
  //
  // ⚠️ The one hole in the floor that was not about what a section SAID. Every
  // other clause of `tallyFaults` reads a suite's own output, so a suite that
  // returns before printing a header is judged by nothing: `runAtlasReaderSuite`
  // did exactly that whenever `examples/` was absent, and the five suites beside
  // it printed a header and a SKIP into the same blank (issue #451).
  const alive = block({ key: 'alpha', controls: 1 });
  const invisible = tallyFaults([alive, block({ key: 'beta', ran: false, controls: 0, quiet: 0, headers: 0 })], gutterOf('PASS'), 1);
  const announced = tallyFaults([alive, block({ key: 'beta', ran: false, controls: 0, quiet: 1, headers: 1 })], gutterOf('PASS', 'SKIP'), 1);
  const silentBlocks = live.blocks.filter((one) => !one.ran && one.headers === 0);
  // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). One term of the
  // five goes unread — `announced`, the negative control the origin line below
  // calls load-bearing — and the other four already reach the reader, three
  // through `invisible[0]` and one through the `EXCEPT` clause this sentence
  // already carries. So the repair is the same shape that clause is: bind the
  // count, and let the sentence say what it found rather than what it wanted.
  // What it said before was "faults in no way", printed by the FAIL that it
  // faulting raised.
  say(
    'TY09_A_SUITE_THAT_DID_NOT_RUN_AND_OPENED_NO_SECTION_IS_NAMED',
    invisible.length === 1 &&
      invisible[0].includes('"beta"') &&
      invisible[0].includes('opened no section at all') &&
      announced.length === 0 &&
      silentBlocks.length === 0,
    `a suite that did not run and printed nothing faults (${invisible.find((f) => f.includes('no section')) ?? 'it did not'}); ` +
      `the same suite having opened a section and said SKIP ${announced.length === 0 ? 'faults in no way' : `faults anyway: ${announced.join('; ')}`}; and of the ${live.blocks.length} suite(s) ` +
      `tallied so far, the ${live.blocks.filter((one) => !one.ran).length} that did not run all opened one` +
      (silentBlocks.length === 0 ? '' : ` EXCEPT ${silentBlocks.map((one) => one.key).join(', ')}`),
    'the negative control is the load-bearing half — a floor that faulted on every suite that did not run would ' +
      'refuse the five that report their absence correctly, and the point is the DIFFERENCE between a suite that ' +
      'says it was skipped and one that leaves a blank a reader cannot tell from a suite that does not exist',
  );

  // --- TY10: no figure in the summary was typed rather than counted ---------
  const selftestPath = resolve(runnerDir, 'selftest.ts');
  const source = readFileSync(selftestPath, 'utf8');
  const from = source.indexOf(SUMMARY_START);
  const to = from < 0 ? -1 : source.indexOf(SUMMARY_END, from);
  const summarySource = from < 0 || to < 0 ? null : source.slice(from + SUMMARY_START.length, to);
  const read = summarySource === null ? null : scanSummaryFigures(summarySource);
  const placed = read === null ? null : derivedFiguresAtOpenings(read.code, read.chunks);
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
      ? `the summary's own source was not found between ${JSON.stringify(SUMMARY_START)} and ${JSON.stringify(SUMMARY_END)} — ` +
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

  // --- TY12: the halves of a suite have to add up to the suite --------------
  //
  // What lets the summary state a PART of a suite at all (issue #453). The diff
  // suite prints 15 case lines and the summary states two figures over them, 6
  // and 9; before this, the 6 was a constant. Deriving it is only worth
  // anything if the two halves are held to their whole — otherwise they are two
  // hand-written numbers that have learned to look derived, which is strictly
  // worse than the number they replaced.
  const halves: SuitePart[] = [
    { suite: 'alpha', key: 'alpha/first', controls: 2 },
    { suite: 'alpha', key: 'alpha/second', controls: 3 },
  ];
  const alphaFive = [block({ key: 'alpha', controls: 5 })];
  // 🚨 The two negative controls are BOUND rather than called inline (issue
  // #496). They were `partFaults(alphaFive, halves).length === 0` and
  // `partFaults(alphaFive, []).length === 0` in the verdict and nowhere in the
  // detail, under a sentence opening *"two phases that add up to their suite
  // fault in no way, and a suite with no phases at all faults in no way"* — the
  // two this control's own header calls load-bearing twice over, asserted in
  // prose and measured nowhere.
  //
  // ⚠️ This is NOT the shape `GT01` and `DS01` carry, and filing it with them
  // would be wrong: there is no selector here, the sentence is flat and always
  // prints, and the terms were absent from it rather than present without their
  // bound. Which makes it the harsher half of the family — a run failing on
  // either of them printed a detail CLAIMING both had held. `TY12` is one of
  // the sites #493 cites as already repaired; the repair passed over these two
  // because a call bound to no name leaves a detail nothing to read.
  const adding = partFaults(alphaFive, halves);
  const phaseless = partFaults(alphaFive, []);
  const short = partFaults(alphaFive, [halves[0], { suite: 'alpha', key: 'alpha/second', controls: 2 }]);
  const doubled = partFaults(alphaFive, [...halves, halves[1]]);
  const orphaned = partFaults([block({ key: 'beta', controls: 5 })], halves);
  const liveParts = partFaults(live.blocks, live.parts);
  say(
    'TY12_THE_PHASES_OF_A_SUITE_ADD_UP_TO_THE_SUITE_OR_THE_SUMMARY_CANNOT_STATE_ONE',
    adding.length === 0 &&
      phaseless.length === 0 &&
      short.length === 1 &&
      short[0].includes('"alpha"') &&
      short[0].includes('4 case line(s) between them') &&
      doubled.some((fault) => fault.includes('two phases were tallied')) &&
      orphaned.length === 1 &&
      orphaned[0].includes('never wrapped') &&
      liveParts.length === 0,
    `two phases that add up to their suite fault ` +
      (adding.length === 0 ? 'in no way' : `in ${adding.length} way(s): ${adding.join('; ')}`) +
      `, and a suite with no phases at all faults ` +
      (phaseless.length === 0 ? 'in no way' : `in ${phaseless.length} way(s): ${phaseless.join('; ')}`) +
      `; one case line short faults — ${short[0] ?? 'nothing'} — a phase bracketed twice faults ` +
      `(${doubled.find((one) => one.includes('two phases')) ?? 'it did not'}), a phase under a suite nobody wrapped ` +
      `faults (${orphaned[0] ?? 'it did not'}), and the ${live.parts.length} phase(s) THIS run has bracketed so far ` +
      `(${live.parts.map((one) => `${one.key}=${one.controls}`).join(', ') || 'none'}) fault ` +
      (liveParts.length === 0 ? 'in no way' : `in ${liveParts.length} way(s): ${liveParts.join('; ')}`),
    'the negative controls are the load-bearing half twice over: a floor that faulted on a suite with no phases ' +
      'would refuse every suite in this file, and one that faulted on halves that do add up would refuse the only ' +
      'shape it exists to permit. The sum is what makes a half checkable at all — a case line printed inside the ' +
      'suite and inside no phase is named here, which is `TY05` one level down. ⚠️ Both of those negatives are ' +
      'MEASURED into the sentence above rather than asserted by it, for issue #493\'s reason: a detail that says ' +
      '"in no way" without reading the list is the sentence a run failing on that very list would print',
  );

  // --- TY13: no figure lives in a constant only the summary reads -----------
  const harnessSources = readTallyHarnessSources(runnerDir, source);
  const bindings = tallyHarnessBindings(harnessSources);
  const constants = summarySource === null ? null : summaryOnlyConstants(bindings, from + SUMMARY_START.length, to);
  // Both reads get the same runner. Only the moved module loses its real reader.
  const figureRunner = [
    "import { FIGURE as total } from './selftest/suites/figure.ts';",
    'function main() {',
    SUMMARY_START,
    '  console.log(`green — ${total} controls`);',
    '}',
    'main();',
  ].join('\n');
  const movedFigure = (module: string): ConstantScan => summaryOnlyConstants(tallyHarnessBindings(new Map([
    ['selftest.ts', figureRunner],
    ['selftest/suites/figure.ts', module],
  ])), figureRunner.indexOf(SUMMARY_START) + SUMMARY_START.length, figureRunner.indexOf(SUMMARY_END));
  const figureDeclaration = 'export const FIGURE = 6;\n';
  const movedShared = movedFigure(figureDeclaration + 'export function suite() { return FIGURE; }\n');
  const movedLonely = movedFigure(figureDeclaration + 'export function suite(FIGURE: number) { return FIGURE; }\n');
  const ty13MovedHeld = movedShared.referenced.join() === 'FIGURE' && movedShared.written.length === 0 &&
    movedLonely.written.join() === 'FIGURE';
  say(
    'TY13_NO_FIGURE_THE_SUMMARY_STATES_IS_HELD_IN_A_CONSTANT_NOTHING_ELSE_READS',
    constants !== null && constants.written.length === 0 && constants.declared > 0 && constants.named > 0 && ty13MovedHeld,
    constants === null
      ? 'the summary’s own source was not found, so the constant scan has nothing to read and cannot report a clean one'
      : `moved figure with a suite reader: [${movedShared.written.join(', ')}]; with a shadowing local: [${movedLonely.written.join(', ')}]; expected [] and [FIGURE]; ` +
        `${constants.declared} top-level constant(s) in the harness and ${constants.named} identifier(s) in the ` +
        `summary’s own code, of which the summary names ${constants.referenced.join(', ') || 'none'}; ` +
        (constants.written.length > 0
          ? `${constants.written.length} of them is a figure nothing outside the summary reads: ${constants.written.join(', ')}`
          : 'not one of them is a figure nothing outside the summary reads'),
    'the half `TY10` cannot reach. It refuses a digit typed at a clause opening, and a constant fills that opening ' +
      'through an interpolation — the shape a DERIVED figure has — so a hand-written number one hop out reads as ' +
      'counted: `DIFF_IDENTITY_CONTROLS` set to 99 over a suite that printed 15 lines ran green, 0 FAIL, exit 0. ' +
      'The two counts are the scanner held against itself, because a declaration scan or a region scan that stopped ' +
      'matching would report a clean tree over nothing. What is NOT asserted is that the summary still names any ' +
      'constant at all: a summary that named none would be the best possible state, and a clause requiring one ' +
      'would go red exactly when this tree got better',
  );

  // --- TY14: the constant scan planted, and the shapes it must not fault on -
  //
  // On a miniature file rather than the real one, for `TY11`'s reason: the real
  // summary is what the run must keep printing. What the miniatures carry is
  // the four ways a constant is NOT a figure the summary states by hand — read
  // by a suite as well, a table rather than a number, read only outside the
  // summary, and merely spoken about in the summary's prose — beside the two
  // ways it is.
  const miniature = (declaration: string, suiteBody: string, clause: string): string =>
    [
      declaration,
      'function aSuite(): number {',
      `  return ${suiteBody};`,
      '}',
      'function main(): void {',
      `  ${SUMMARY_START}`,
      `  console.log(\`green — ${clause}\`);`,
      '}',
      '',
      'main();',
      '',
    ].join('\n');
  const scanMiniature = (text: string): ConstantScan => {
    const at = text.indexOf(SUMMARY_START);
    return summaryOnlyConstants(tallyHarnessBindings(new Map([['selftest.ts', text]])), at + SUMMARY_START.length, text.indexOf(SUMMARY_END, at));
  };
  const lonely = scanMiniature(miniature('const PLANTED_FIGURE = 6;', '0', '${PLANTED_FIGURE} controls'));
  const shared = scanMiniature(miniature('const PLANTED_FIGURE = 6;', 'PLANTED_FIGURE', '${PLANTED_FIGURE} controls'));
  const table = scanMiniature(miniature('const PLANTED_CASES: number[] = [1, 2, 3];', '0', '${PLANTED_CASES.length} controls'));
  const noted = scanMiniature(miniature('const PLANTED_FIGURE = 6;', '0 /* PLANTED_FIGURE is the figure */', '${PLANTED_FIGURE} controls'));
  const elsewhere = scanMiniature(miniature('const PLANTED_FIGURE = 6;', 'PLANTED_FIGURE', "${n('a-suite')} controls"));
  const spokenOf = scanMiniature(
    miniature('const PLANTED_FIGURE = 6;', '0', "${n('a-suite')} controls (PLANTED_FIGURE was retired)"),
  );
  /** `in no way`, or the constants it did fault on — the clause read off its own term. */
  const faultsIn = (scan: ConstantScan): string =>
    scan.written.length === 0 ? 'in no way' : `on ${scan.written.join(', ')}`;
  say(
    'TY14_A_CONSTANT_ONLY_THE_SUMMARY_READS_FAULTS_WHILE_A_SHARED_ONE_A_TABLE_AND_A_MENTION_DO_NOT',
    lonely.written.join() === 'PLANTED_FIGURE' &&
      noted.written.join() === 'PLANTED_FIGURE' &&
      shared.written.length === 0 &&
      table.written.length === 0 &&
      table.referenced.includes('PLANTED_CASES') &&
      elsewhere.written.length === 0 &&
      elsewhere.referenced.length === 0 &&
      spokenOf.written.length === 0 &&
      spokenOf.referenced.length === 0,
    `a miniature whose only reader of \`PLANTED_FIGURE\` is its summary faults on [${lonely.written.join(', ')}], and ` +
      `so does the same file with the name in a COMMENT beside a suite [${noted.written.join(', ')}]; the same ` +
      // ⚠️ Four `faults in no way` clauses, each printed whatever its own term
      // said (issue #638). The first is the sharpest specimen in this file: the
      // figure refuting the clause sat in the clause's OWN parentheses, and the
      // plant printed `faults in no way (1 figure(s))`. The last two state a
      // `referenced` count while a `written` term decides the clause, so their
      // parentheses were not even the operand.
      `constant read by the suite as well faults ${faultsIn(shared)} (${shared.written.length} figure(s)), a TABLE the ` +
      `summary takes a length off faults ${faultsIn(table)} while still being seen (${table.referenced.join(', ')}), a ` +
      `constant the summary never names faults ${faultsIn(elsewhere)} (${elsewhere.referenced.length} referenced), and a ` +
      `constant merely NAMED IN THE PROSE faults ${faultsIn(spokenOf)} (${spokenOf.referenced.length} referenced)`,
    'the prose case is the sharpest of the negatives and the reason the scan reads identifiers: that miniature ' +
      'has a numeric constant nothing outside the summary reads, and the ONLY thing keeping it green is that the ' +
      'mention is text rather than code. A scan that read the summary as characters would fault on it, need an ' +
      'exception table, and become the defect it gates for. The comment case is the other side of the same rule — ' +
      'a comment emits nothing, so mentioning a constant is not reading it, and a figure must not be able to hide ' +
      'behind a note about itself',
  );

  // --- TY15: what a suite RETURNED, against the FAIL lines it printed -------
  //
  // ⭐ A suite's returned failure count is an assertion about its own output,
  // and until issue #533 it was the one assertion in this file nothing checked.
  // The run's verdict is the sum of those numbers and the log is the other
  // record of the same fact; both were true statements about different things.
  // Planting `runMeshSuite`'s guard on the tree of #532 printed ONE `FAIL` line
  // under `rigc selftest: 4 control(s) failed` — three of the four invisible —
  // and `bad + 8` at the head of `runContourMeshSuite` had been standing for
  // thirty-three controls for as long as anybody had counted.
  //
  // 🚨 Driven through a REAL `RunTally` rather than over a table of synthetic
  // blocks, because a table cannot see the wiring: a `returnedFaults` reading
  // perfectly off a `fails` nothing fills, or off a `returned` nothing records,
  // is green under every plant a hand-built block can carry. The probe suite
  // below prints into the tally and nowhere else, so the run's own output does
  // not move.
  const driven = <T>(lines: readonly string[], back: T, reads: SuiteReads<T> = {}): SuiteBlock => {
    const wired = new RunTally();
    wired.of(
      'probe',
      () => {
        for (const line of lines) wired.observe(line);
        return back;
      },
      reads,
    );
    return wired.blocks[0];
  };
  const oneFail = ['  FAIL  PROBE_A_PLANTED_FAILURE: one line this probe really printed'];
  const twoFails = [...oneFail, '  FAIL  PROBE_A_SECOND_PLANTED_FAILURE: and a second'];
  const counted = driven(oneFail, 1);
  const agreed = returnedFaults([counted]);
  const silent = returnedFaults([driven(['  PASS  PROBE_A_GREEN_CASE'], 0)]);
  const over = returnedFaults([driven(oneFail, 9)]);
  const under = returnedFaults([driven(twoFails, 0)]);
  const liveReturns = returnedFaults(live.blocks);
  const ty15Probes = [
    ...(counted.fails === 1 && counted.returned === 1
      ? []
      : [
          `a probe that printed one FAIL line and handed back 1 was recorded as ${counted.fails} FAIL line(s) and ` +
            `${counted.returned ?? 'no'} failure(s), so nothing below reads what this tally actually wired`,
        ]),
    ...(agreed.length === 0 ? [] : [`a suite whose count matches its lines faulted: ${agreed.join('; ')}`]),
    ...(silent.length === 0 ? [] : [`a green suite that returned 0 and named nothing faulted: ${silent.join('; ')}`]),
    ...(over.length === 1 && over[0].includes('8 failure(s) this run counts and never named')
      ? []
      : [`handing back 9 over one FAIL line is not named by the amount it over-counts: ${over.join('; ') || 'nothing'}`]),
    ...(under.length === 1 && under[0].includes('2 FAIL line(s) this run printed and never counted')
      ? []
      : [`handing back 0 over two FAIL lines is not named by the amount it under-counts: ${under.join('; ') || 'nothing'}`]),
    ...(liveReturns.length === 0 ? [] : [`the suites THIS run has tallied so far do not reconcile: ${liveReturns.join('; ')}`]),
  ];
  const ty15Held = ty15Probes.length === 0;
  say(
    'TY15_WHAT_A_SUITE_RETURNED_IS_HELD_TO_THE_FAIL_LINES_IT_PRINTED',
    ty15Held,
    probeDetail(
      ty15Held,
      ty15Probes,
      `a probe driven through the tally printing ${counted.fails} FAIL line(s) and handing back ` +
        `${counted.returned ?? 'no'} faults in no way; the same probe handing back 9 faults once — ${over[0] ?? 'nothing'} — ` +
        `and one printing two FAIL lines while handing back 0 faults once — ${under[0] ?? 'nothing'} — while a green ` +
        `probe that named nothing faults in no way, and the ${live.blocks.length} suite(s) this run has tallied so ` +
        'far reconcile with their own logs',
    ),
    'both directions are live defects and they are different ones: a count ABOVE the lines is the `bad + N` shape, ' +
      'a number that bypasses the lines the whole tally is derived from (#451), and a count BELOW them is the early ' +
      'return that forgets to count at all — which prints its FAIL and exits 0. The green probe is the ' +
      'load-bearing negative: nearly every suite in this file returns 0 over no FAIL line, and a reconciliation ' +
      'that faulted on that would refuse every run this gate exists to let through',
  );

  // --- TY16: a return value that states no count at all ---------------------
  //
  // The half `TY15` cannot reach, and the only half of #533 that bites on a
  // GREEN run. Four suites here hand back a record rather than a number, and a
  // reader that silently answered 0 for them would reconcile perfectly against
  // a log they were never held to — the same defect as `bad + N`, wearing a
  // derivation. So an unreadable value is named, and the reader lives at the
  // call site beside the suite rather than in a table of suite names.
  const record = { failures: 1, cases: 12 };
  const unread = driven(oneFail, record);
  const readBack = driven(oneFail, record, { failures: (value) => value.failures });
  const unreadFaults = returnedFaults([unread]);
  const readFaults = returnedFaults([readBack]);
  const unstated = live.blocks.filter((one) => one.returned === null);
  const ty16Probes = [
    ...(statedFailures(4) === 4 && statedFailures(null) === 0 && statedFailures(record) === null
      ? []
      : [
          `a number, a null and a record state ${String(statedFailures(4))}, ${String(statedFailures(null))} and ` +
            `${String(statedFailures(record))}: a suite that did not run failed nothing, and a record states nothing`,
        ]),
    ...(unread.returned === null && unreadFaults.length === 1 && unreadFaults[0].includes('states no failure count')
      ? []
      : [`a suite handing back a record with no reader is not named: ${unreadFaults.join('; ') || 'nothing'}`]),
    ...(readBack.returned === 1 && readFaults.length === 0
      ? []
      : [
          `the same suite with a reader at its call site was read as ${readBack.returned ?? 'no'} failure(s) and ` +
            `faulted: ${readFaults.join('; ') || 'nothing'}`,
        ]),
    ...(unstated.length === 0
      ? []
      : [`${unstated.length} suite(s) this run wrapped state no count of their own: ${unstated.map((one) => one.key).join(', ')}`]),
  ];
  const ty16Held = ty16Probes.length === 0;
  say(
    'TY16_A_SUITE_WHOSE_VALUE_STATES_NO_COUNT_IS_NAMED_RATHER_THAN_READ_AS_ZERO',
    ty16Held,
    probeDetail(
      ty16Held,
      ty16Probes,
      `a probe handing back a record and no reader is named — ${unreadFaults[0] ?? 'nothing'} — while the same ` +
        `record read by a reader at the call site is ${readBack.returned ?? 'no'} failure(s) against its one FAIL ` +
        `line and faults in no way; and all ${live.blocks.length} suite(s) this run has tallied so far state a ` +
        'count of their own',
    ),
    'the live clause is the one that is not vacuous on a green run: everything else here reconciles zero against ' +
      'zero, while this asks whether the run can read what every suite it wrapped handed back — and a value it ' +
      'cannot read is a suite whose verdict goes into the total unchecked. The negative control is the reader ' +
      'itself: a floor that faulted on every record would refuse the four suites that legitimately carry one',
  );

  // --- TY17: a code names one control, over the run so far ------------------
  //
  // 🚨 The hole this closes is the oldest kind in this file: a fact nothing
  // joined. Every number on a `SuiteBlock` is a COUNT, and no count can see that
  // `R10` was a rig-spec refusal in one suite and a skin comparison in another —
  // the tally was right about how many lines each suite printed while the names
  // on those lines pointed two ways. Measured on the tree #584 was raised
  // against: 38 codes named two controls each, through a green run, an unmoved
  // summary and a `CONTROL_PRISTINE_IS_GREEN` in every section.
  const codedSoFar = live.blocks.reduce((total, one) => total + one.names.filter((name) => codeOf(name) !== null).length, 0);
  const ty17Probes = codeCollisions(live.blocks);
  const ty17Held = ty17Probes.length === 0;
  say(
    'TY17_EVERY_CODE_THIS_RUN_HAS_PRINTED_NAMES_ONE_CONTROL',
    ty17Held,
    probeDetail(
      ty17Held,
      ty17Probes,
      `${codedSoFar} coded case line(s) across the ${live.blocks.length} suite(s) tallied so far, and each code is ` +
        'the name of exactly one control',
      (count) => `${count} code(s) name more than one control:`,
    ),
    'a code is what a red line hands a reader and what every document citing one of these writes down, so a code ' +
      'that answers to two controls sends that reader to the wrong file with nothing to tell them so. The live ' +
      'clause is the whole of it and it is not vacuous: this is the only assertion in this file that reads what a ' +
      'case line is CALLED rather than how many there were',
  );

  // --- TY18: a prefix is opened by one suite -------------------------------
  const ty18Probes = prefixOpeningCollisions(live.blocks);
  const ty18Held = ty18Probes.length === 0;
  say(
    'TY18_EVERY_PREFIX_THIS_RUN_HAS_PRINTED_IS_OPENED_BY_ONE_SUITE',
    ty18Held,
    probeDetail(
      ty18Held,
      ty18Probes,
      `every prefix across the ${live.blocks.length} suite(s) tallied so far has its lowest number minted by a ` +
        'single suite, so each namespace has one numbering authority',
      (count) => `${count} prefix(es) are opened by more than one suite:`,
    ),
    "the card #584 came from asked for *one prefix per suite*, and this tree refuses that for a correct reason: `M` " +
      'runs across three fixture profiles and `MR` across three mesh suites as ONE authority, numbering straight ' +
      'through the brackets. Excepting them needs a table of suite names, which is the thing this file exists not ' +
      'to have. Where the numbering STARTS separates the two shapes instead — one authority opens a prefix once, ' +
      'two authorities each open at 01 — and that is the precondition rather than the symptom, so it fires before ' +
      'the two namespaces have grown far enough for TY17 to see a clash',
  );

  // --- TY19: both halves, planted, and the four things they must NOT fault --
  //
  // 🔒 Driven through a real `RunTally` for `TY15`'s reason: a table of blocks
  // cannot see the wiring, and the wiring is new here — `names` is filled by
  // `observe` off the printed line, so a block built by hand would prove the two
  // helpers work over data nothing produces.
  const minted = (key: string, ...names: readonly string[]): SuiteBlock => {
    const wired = new RunTally();
    wired.of(key, () => {
      for (const name of names) wired.observe(`  PASS  ${name}`);
      return 0;
    });
    return wired.blocks[0];
  };
  const twoAuthorities = [minted('alpha', 'ZZ01_A_PLANTED_CONTROL', 'ZZ02_A_SECOND'), minted('beta', 'ZZ01_A_DIFFERENT_CONTROL', 'ZZ02_ANOTHER')];
  const oneAuthority = [minted('alpha', 'ZZ01_A_PLANTED_CONTROL', 'ZZ02_A_SECOND'), minted('beta', 'ZZ20_A_LATER_ONE', 'ZZ21_AND_ANOTHER')];
  const clashLater = [minted('alpha', 'ZZ01_A_PLANTED_CONTROL', 'ZZ20_ONE_NAME'), minted('beta', 'ZZ20_A_DIFFERENT_NAME')];
  const openedTwice = [minted('alpha', 'ZZ01_THE_VERY_SAME_CONTROL'), minted('beta', 'ZZ01_THE_VERY_SAME_CONTROL')];
  const oneControlManyData = [minted('alpha', 'ZZ01_ONE_CONTROL[first]', 'ZZ01_ONE_CONTROL[second]')];
  const roles = [minted('alpha', 'CONTROL_A_PLANTED_ROLE'), minted('beta', 'CONTROL_A_PLANTED_ROLE')];
  const plantedCodes = codeCollisions(twoAuthorities);
  const ty19Probes = [
    ...(twoAuthorities[0].names.length === 2 && twoAuthorities[0].names[0] === 'ZZ01_A_PLANTED_CONTROL'
      ? []
      : [`the plant did not reach the tally: the first probe recorded [${twoAuthorities[0].names.join(', ')}] rather than the two names it printed`]),
    ...(plantedCodes.length === 2 &&
    plantedCodes[0].includes('"ZZ01_A_PLANTED_CONTROL" in alpha') &&
    plantedCodes[0].includes('"ZZ01_A_DIFFERENT_CONTROL" in beta')
      ? []
      : [`two suites minting ZZ01 and ZZ02 under different names are not named with BOTH sides: ${plantedCodes.join('; ') || 'nothing'}`]),
    ...(prefixOpeningCollisions(twoAuthorities).length === 1 && prefixOpeningCollisions(twoAuthorities)[0].includes('(alpha, beta)')
      ? []
      : [`the same pair is not reported as one prefix opened twice: ${prefixOpeningCollisions(twoAuthorities).join('; ') || 'nothing'}`]),
    ...(codeCollisions(oneAuthority).length === 0 && prefixOpeningCollisions(oneAuthority).length === 0
      ? []
      : ['a prefix one suite opens and a second continues at 20 faulted, which is the shape `M` and `MR` legitimately have']),
    ...(codeCollisions(clashLater).length === 1 && prefixOpeningCollisions(clashLater).length === 0
      ? []
      : ['a clash away from the opening number is not TY17-only, so the two halves are not independent in that direction']),
    ...(codeCollisions(openedTwice).length === 0 && prefixOpeningCollisions(openedTwice).length === 1
      ? []
      : ['one control printed by two suites is not TY18-only, so the two halves are not independent in the other direction']),
    ...(codeCollisions(oneControlManyData).length === 0
      ? []
      : ['one control measured on two subjects was read as two controls sharing a code, which would make every parameterised suite a collision with itself']),
    ...(codeCollisions(roles).length === 0 && prefixOpeningCollisions(roles).length === 0
      ? []
      : ['a role name carrying no code faulted, and roles are printed by a dozen suites on purpose']),
  ];
  const ty19Held = ty19Probes.length === 0;
  say(
    'TY19_A_PLANTED_DUPLICATE_AND_A_PLANTED_SECOND_AUTHORITY_EACH_FAULT_WHILE_FOUR_LEGITIMATE_SHAPES_DO_NOT',
    ty19Held,
    probeDetail(
      ty19Held,
      ty19Probes,
      `the planted pair faults in both ways — ${plantedCodes.length} duplicate code(s) and ` +
        `${prefixOpeningCollisions(twoAuthorities).length} prefix(es) opened twice — while a continued namespace, a ` +
        'clash away from the opening, one control printed twice, a subject-parameterised control and a role name ' +
        'fault only where they should',
    ),
    'the negatives are the load-bearing half and each is a real shape in this tree rather than an invented one: `M` ' +
      'and `MR` continue a namespace across brackets, `IG00` prints one control over twelve data with the subject ' +
      'in brackets, and `CONTROL_…` is a role a dozen suites answer to. A rule that faulted on any of them would ' +
      'need a list of suites to excuse, and the list is the defect being gated for. The two independence clauses ' +
      'are why both halves are landed together: either one alone reports a tree the other would refuse',
  );

  // --- TY20: every suite that reads the example corpus reports its absence --
  //
  // This file's header used to state how many suites measure against the
  // fetched Spine example corpus. It said `two more`; the tree had seven, and
  // the sentence had been wrong across two landings before anybody counted
  // (issue #617). The number is gone rather than retyped, for the reason this
  // file already holds against every figure in its summary: a count nothing
  // derives drifts, and replacing a stale one with a fresh one buys a year.
  //
  // ⭐ The count was the symptom. What it could not see is the negative half —
  // a suite that READS the corpus and says nothing when it is missing prints a
  // green case over a measurement that quietly shrank. `PS127` was exactly
  // that: 195 lookups over 14 candidates with `examples/` on disk, 6 over 2
  // without it, PASS both times and not a word about the difference. A header
  // that had stated `eight` would have been just as green.
  //
  // So the two readings of the tree are derived here and compared. A suite is a
  // corpus reader when it BUILDS a path under `examples/` — a matching literal
  // handed to `resolve` or `join` — directly or through a top-level declaration
  // it reads, which is the hop that matters: most of them hold the path in a
  // top-level constant declared nowhere near the body that reads it, so a walk
  // stopping at the function body would see almost none. It is NOT a reader when
  // it merely names the directory: `everySpec` skips `examples` by name while
  // walking this repository's own specs, and a scan reading that as a corpus
  // read would enrol two suites that never open the corpus at all.
  //
  // 🔒 Reachability is transitive and reporting is not, and that asymmetry is
  // the rule rather than an artefact of the walk: the HOLE is a line the suite
  // prints, under its own header, in the run an absent corpus produced. A HOLE
  // sentence sitting in a helper the suite does not call on that branch is text
  // in the tree, not a line in the run, and reading it as one would let the
  // defect back in wearing a helper's name.
  /** One top-level declaration of a file, as the corpus scan reads it. */
  interface CorpusDecl {
    /** Every identifier its body mentions — the edges the reachability walk follows. */
    refs: Set<ts.Declaration>;
    /** It BUILDS a path under the corpus: a matching literal handed to a path builder. */
    builds: boolean;
    /** Its own code carries the word a suite reports an absent corpus with. */
    reports: boolean;
  }
  interface CorpusScan {
    /** Registered callbacks missing from the harness source inventory. */
    unresolved: string[];
    /** How many top-level declarations the walk read — 0 is a scan that saw nothing. */
    declarations: number;
    /** Every suite `main()` registers with the tally, in registration order. */
    registered: string[];
    /** Suite → the declarations through which it reaches a path built under the corpus. */
    readers: Map<string, string[]>;
    /** Corpus readers carrying no HOLE sentence of their own. */
    silent: string[];
  }
  /** A path segment naming the fetched corpus, wherever it sits in the literal. */
  const CORPUS_SEGMENT = /(^|\/)examples(\/|$)/;
  /**
   * The word a suite reports an absent corpus with.
   *
   * Not in `VERDICT_GUTTER` or `QUIET_GUTTER` and deliberately so: it is never a
   * gutter word, only a detail line ten spaces in, so the tally must not count it
   * and this scan must still be able to find it.
   */
  const HOLE_WORD = 'HOLE';
  /** The functions that turn such a literal into a path — naming it is not reading it. */
  const PATH_BUILDERS = new Set(['resolve', 'join']);
  const scanCorpusSuites = (harness: ReturnType<typeof tallyHarnessBindings>): CorpusScan => {
    const decls = new Map<ts.Declaration, CorpusDecl & { name: string }>();
    const declaredBy = new Map<ts.SourceFile, ts.Declaration[]>();
    for (const tree of harness.trees) {
      const own: ts.Declaration[] = [];
      const record = (one: ts.Declaration, name: string): void => {
        own.push(one);
        decls.set(one, { name, refs: new Set(), builds: false, reports: false });
      };
      for (const statement of tree.statements) {
        if (ts.isFunctionDeclaration(statement) && statement.name !== undefined && statement.body !== undefined) {
          record(statement, statement.name.text);
        } else if (ts.isVariableStatement(statement)) {
          for (const one of statement.declarationList.declarations) {
            if (ts.isIdentifier(one.name)) record(one, one.name.text);
          }
        }
      }
      declaredBy.set(tree, own);
    }
    // Read off the AST rather than the characters, because a comment emits
    // nothing: this file talks about HOLEs and about `examples/` in prose far
    // more often than it prints either, and the two suites nearest this one say
    // so in comments alone.
    const emitted = (node: ts.Node): string | null => {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
      const kind = node.kind;
      if (kind === ts.SyntaxKind.TemplateHead || kind === ts.SyntaxKind.TemplateMiddle || kind === ts.SyntaxKind.TemplateTail) {
        return (node as ts.TemplateLiteralLikeNode).text;
      }
      return null;
    };
    const read = (root: ts.Node, into: CorpusDecl, candidateNames: ReadonlySet<string>): void => {
      const visit = (node: ts.Node): void => {
        const literal = emitted(node);
        if (literal !== null) {
          if (literal.includes(HOLE_WORD)) into.reports = true;
          const call = node.parent;
          if (
            CORPUS_SEGMENT.test(literal) &&
            call !== undefined &&
            ts.isCallExpression(call) &&
            ts.isIdentifier(call.expression) &&
            PATH_BUILDERS.has(call.expression.text) &&
            call.arguments.indexOf(node as ts.Expression) >= 0
          ) {
            into.builds = true;
          }
        }
        if (ts.isIdentifier(node) && candidateNames.has(node.text)) {
          const target = harness.declarationOf(node);
          if (target !== undefined && decls.has(target)) into.refs.add(target);
        }
        ts.forEachChild(node, visit);
      };
      ts.forEachChild(root, visit);
    };
    // An import alias may spell a dependency differently from its declaration.
    // Keep the name filter local to each file so unrelated identifiers stay cheap.
    for (const [tree, own] of declaredBy) {
      const names = new Set(own.flatMap((one) => decls.get(one)?.name ?? []));
      for (const statement of tree.statements) {
        if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) ||
          !statement.moduleSpecifier.text.startsWith('.')) continue;
        const clause = statement.importClause;
        if (clause?.name !== undefined) names.add(clause.name.text);
        if (clause?.namedBindings === undefined) continue;
        if (ts.isNamedImports(clause.namedBindings)) {
          for (const item of clause.namedBindings.elements) names.add(item.name.text);
        } else {
          // Namespace property reads use the export's spelling.
          for (const decl of decls.values()) names.add(decl.name);
        }
      }
      for (const one of own) {
        const decl = decls.get(one);
        if (decl !== undefined) read(one, decl, names);
      }
    }
    // The registry `main()` actually walks, in both spellings it uses:
    // `tally.of('key', runThing)` and `tally.of('key', () => runThing(tally))`.
    const registered = new Map<ts.Declaration, string>();
    const unresolved: string[] = [];
    const registry = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === 'of' &&
        ts.isIdentifier(node.expression.expression) &&
        node.expression.expression.text === 'tally'
      ) {
        const [label, argument] = node.arguments;
        const walk = (inner: ts.Node): ts.Declaration | undefined => {
          if (ts.isIdentifier(inner)) {
            const target = harness.declarationOf(inner);
            if (target !== undefined && decls.has(target)) return target;
          }
          return ts.forEachChild(inner, walk);
        };
        const first = argument === undefined ? undefined : walk(argument);
        const decl = first === undefined ? undefined : decls.get(first);
        if (first !== undefined && decl !== undefined) registered.set(first, decl.name);
        else unresolved.push(label !== undefined && ts.isStringLiteral(label) ? label.text : node.getText());
      }
      ts.forEachChild(node, registry);
    };
    // Scan only the actual main. Other suites call tally.of on miniature
    // tallies. The real main also registers SUITES with a dynamic label.
    const main = harness.runner?.statements.find((statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === 'main');
    if (main?.body !== undefined) registry(main.body);
    const readers = new Map<string, string[]>();
    const silent: string[] = [];
    for (const [entry, suite] of registered) {
      const seen = new Set<ts.Declaration>();
      const stack = [entry];
      const through: string[] = [];
      while (stack.length > 0) {
        const one = stack.pop();
        if (one === undefined || seen.has(one)) continue;
        seen.add(one);
        const decl = decls.get(one);
        if (decl === undefined) continue;
        if (decl.builds) through.push(decl.name);
        for (const next of decl.refs) if (!seen.has(next)) stack.push(next);
      }
      if (through.length > 0) {
        readers.set(suite, through.sort());
        if (decls.get(entry)?.reports !== true) silent.push(suite);
      }
    }
    return { declarations: decls.size, registered: [...registered.values()], readers, silent, unresolved };
  };

  const corpus = scanCorpusSuites(bindings);
  const ty20Probes = [
    ...corpus.unresolved.map((suite) => `the registered suite ${suite} has no declaration in the harness sources`),
    ...corpus.silent.map(
      (suite) =>
        `${suite} reaches a path built under \`examples/\` through ${(corpus.readers.get(suite) ?? []).join(', ')} and ` +
        'prints no HOLE, so an absent corpus takes its measurement down without a word',
    ),
    ...floorProbes(
      [
        [corpus.declarations, 1, `${corpus.declarations} top-level declaration(s) were read from the harness`],
        [corpus.registered.length, 1, `${corpus.registered.length} suite(s) were found registered with the tally`],
        [corpus.readers.size, 1, `${corpus.readers.size} registered suite(s) reach a path built under \`examples/\``],
      ],
      'a walk that stopped matching would report a clean tree over nothing at all',
    ),
  ];
  const ty20Held = ty20Probes.length === 0;
  say(
    'TY20_EVERY_SUITE_THAT_READS_THE_EXAMPLE_CORPUS_REPORTS_ITS_ABSENCE_AS_A_HOLE',
    ty20Held,
    probeDetail(
      ty20Held,
      ty20Probes,
      `${corpus.registered.length} suite(s) registered with the tally, ${corpus.readers.size} of which reach a path ` +
        `built under \`examples/\` — ${[...corpus.readers.keys()].sort().join(', ')} — and every one of them carries ` +
        'the HOLE sentence it prints when the corpus is not on disk',
    ),
    'this is what the header stopped counting: the list is printed by the run that derived it, so nothing states a ' +
      'number anybody has to trust. The floors are the two-sided half — the population comes off the registry and ' +
      'the corpus comes off path literals, and either scan going quiet would report every suite clean',
  );

  // --- TY21: the corpus scan planted, and the shapes it must not fault on ---
  //
  // On miniatures rather than the real file, for `TY11`'s reason. What they
  // carry is the one defect and the four ways a declaration is NOT it: the HOLE
  // printed, the corpus reached through a constant rather than in the body, the
  // directory named in order to be SKIPPED, and a registry the walk cannot find.
  const corpusMiniature = (declarations: string, body: string, registration: string): string =>
    [
      declarations,
      'function aSuite(): number {',
      body,
      '  return 0;',
      '}',
      'function main(): void {',
      `  ${registration}`,
      '}',
      '',
      'main();',
      '',
    ].join('\n');
  const REACHES = "  const dir = resolve(here, 'examples/6-arcs/export');\n  if (!existsSync(dir)) return 0;";
  const SAYS_SO = `\n  console.log('          ⚠️ This is a ${HOLE_WORD} in this run, not a pass.');`;
  const REGISTERED = "tally.of('a-suite', aSuite);";
  const scanOneCorpus = (text: string): CorpusScan => scanCorpusSuites(tallyHarnessBindings(new Map([['selftest.ts', text]])));
  const silentPlant = scanOneCorpus(corpusMiniature('', REACHES, REGISTERED));
  const reportingPlant = scanOneCorpus(corpusMiniature('', REACHES + SAYS_SO, REGISTERED));
  const wrappedPlant = scanOneCorpus(corpusMiniature('', REACHES, "tally.of('a-suite', () => aSuite());"));
  const constantPlant = scanOneCorpus(
    corpusMiniature(
      "const PLANTED_CORPUS = resolve(here, 'examples/6-arcs/export');",
      '  if (!existsSync(PLANTED_CORPUS)) return 0;',
      REGISTERED,
    ),
  );
  const skippingPlant = scanOneCorpus(
    corpusMiniature('', "  for (const name of readdirSync(here)) if (name === 'examples') continue;", REGISTERED),
  );
  const unregisteredPlant = scanOneCorpus(corpusMiniature('', REACHES, "console.log('nothing was registered');"));
  const corpusRunner = "import { aSuite as moved } from './selftest/suites/a.ts';\nfunction main() { tally.of('a-suite', () => moved()); }\nfunction simulation() { tally.of('simulation-only', unbound); }\n";
  const movedSuite = (body: string): CorpusScan => scanCorpusSuites(tallyHarnessBindings(new Map([
    ['selftest.ts', corpusRunner],
    ['selftest/suites/a.ts', "import { pathForCorpus as pathFor } from '../helpers/corpus.ts';\nexport function aSuite() {\n  pathFor();\n" + body + '\n}\n'],
    ['selftest/helpers/corpus.ts', "export function pathForCorpus() { console.log('HOLE'); return resolve(here, 'examples'); }\n"],
    ['selftest_unrelated.ts', "export function pathFor() { return join(here, 'examples/unrelated'); }\n"],
  ])));
  const movedSilent = movedSuite('');
  const movedReporting = movedSuite(SAYS_SO);
  const movedThrough = movedSilent.readers.get('aSuite')?.join();
  const ty21Probes = [
    ...(movedSilent.registered.join() === 'aSuite' && movedThrough === 'pathForCorpus' &&
      movedSilent.silent.join() === 'aSuite' && movedReporting.readers.get('aSuite')?.join() === movedThrough &&
      movedReporting.silent.length === 0 && movedSilent.unresolved.length === 0 && movedReporting.unresolved.length === 0
      ? []
      : [`the moved suite reached [${movedThrough ?? ''}] and reported these silent suites before and after adding its own HOLE: [${movedSilent.silent}], [${movedReporting.silent}]`]),
    ...(silentPlant.silent.join() === 'aSuite' ? [] : [`a suite building a corpus path with no HOLE was named [${silentPlant.silent.join(', ')}]`]),
    ...(reportingPlant.readers.size === 1 && reportingPlant.silent.length === 0
      ? []
      : [
          `the same suite with the HOLE sentence was read as ${reportingPlant.readers.size} reader(s) and ` +
            `${reportingPlant.silent.length} silent one(s)`,
        ]),
    ...(wrappedPlant.silent.join() === 'aSuite' ? [] : [`the arrow spelling of the registration was read as [${wrappedPlant.silent.join(', ')}]`]),
    ...(constantPlant.silent.join() === 'aSuite' && constantPlant.readers.get('aSuite')?.join() === 'PLANTED_CORPUS'
      ? []
      : [`the corpus reached through a constant was attributed to [${constantPlant.readers.get('aSuite')?.join(', ') ?? 'nothing'}]`]),
    ...(skippingPlant.readers.size === 0 && skippingPlant.registered.join() === 'aSuite'
      ? []
      : [`a suite naming \`examples\` only to skip it was read as ${skippingPlant.readers.size} corpus reader(s)`]),
    ...(unregisteredPlant.registered.length === 0 && unregisteredPlant.readers.size === 0
      ? []
      : [`a file registering no suite was read as ${unregisteredPlant.registered.length} registration(s)`]),
  ];
  const ty21Held = ty21Probes.length === 0;
  say(
    'TY21_A_SUITE_READING_THE_CORPUS_WITHOUT_A_HOLE_FAULTS_WHILE_ONE_THAT_SKIPS_IT_BY_NAME_DOES_NOT',
    ty21Held,
    probeDetail(
      ty21Held,
      ty21Probes,
      `a miniature suite resolving \`examples/6-arcs/export\` faults as [${silentPlant.silent.join(', ')}] and so does ` +
        `the same body registered through an arrow [${wrappedPlant.silent.join(', ')}] and the same path held in a ` +
        `constant [${constantPlant.silent.join(', ')}] via ${constantPlant.readers.get('aSuite')?.join(', ') ?? 'nothing'}; ` +
        `the same suite printing the HOLE sentence faults in no way (${reportingPlant.readers.size} reader(s), ` +
        `${reportingPlant.silent.length} silent), a suite naming \`examples\` only to SKIP it is no reader ` +
        `(${skippingPlant.readers.size}) while still being registered (${skippingPlant.registered.join(', ')}), and a ` +
        `file registering nothing reports ${unregisteredPlant.registered.length} registration(s) rather than a clean tree; ` +
        `the unchanged runner imports a suite reaching the corpus through ${movedThrough}; the suite is silent ` +
        `before and after adding its own HOLE: [${movedSilent.silent}], [${movedReporting.silent}]`,
    ),
    'the skipping case is the sharpest negative and the reason the scan wants a path BUILDER rather than the ' +
      "directory's name: `everySpec` walks this repository for its committed specs and steps over `examples` by " +
      'name, and a scan reading characters would enrol every suite that calls it. The constant case is the hop the ' +
      'real tree needs: most of the corpus suites hold the path in a constant declared nowhere near the body ' +
      'that reads it, so a walk stopping at the body would see almost none of them',
  );

  // --- TY50–TY51: the extracted selftest population's registration and checkout paths -------------------------
  const checkPopulation = (
    name: string,
    check: (write: (path: string, source: string) => void, expectFaults: (registered: readonly string[], expected: readonly string[]) => void) => void,
    detail: string,
    why: string,
  ): void => {
    const root = mkdtempSync(join(harnessTemp(), 'rigc-selftest-population-'));
    const probes: string[] = [];
    try {
      check((path, source) => {
        const target = join(root, path);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, source);
      }, (registered, expected) => {
        const actual = selftestPopulationFaults(root, registered);
        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
          probes.push(`registrations ${JSON.stringify(registered)}: expected ${JSON.stringify(expected)}, read ${JSON.stringify(actual)}`);
        }
      });
    } catch (error) {
      probes.push(error instanceof Error ? error.message : String(error));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
    const held = probes.length === 0;
    say(name, held, probeDetail(held, probes, detail), why);
  };

  checkPopulation(
    'TY50_EXTRACTED_SUITES_REQUIRE_EXACTLY_ONE_REGISTRATION_BY_FILENAME',
    (write, expectFaults) => {
      write('selftest.ts', 'import "./selftest/suites/extracted.ts";');
      write('selftest/suites/extracted.ts', 'export function runExtracted() {}');
      expectFaults(['inline'], [
        'SELFTEST_SUITE_REGISTRATION: selftest/suites/extracted.ts requires exactly one --only extracted registration, found 0',
      ]);
      expectFaults(['inline', 'extracted'], []);
      expectFaults(['extracted', 'extracted'], [
        'SELFTEST_SUITE_REGISTRATION: selftest/suites/extracted.ts requires exactly one --only extracted registration, found 2',
      ]);
    },
    'the extracted suite faults at zero and two registrations and passes with one registration beside an inline suite',
    'an import brings the file into the source population, and the registration is what makes its cases run',
  );

  checkPopulation(
    'TY51_EXTRACTED_SELFTESTS_REFUSE_ALL_SEVEN_MODULE_RELATIVE_PATH_FORMS',
    (write, expectFaults) => {
      if (ROOT !== runnerDir) throw new Error(`ROOT resolves to ${ROOT}, expected ${runnerDir}`);
      const suite = 'selftest/suites/relocated.ts';
      const otherRoot = 'selftest/support/nested/root.ts';
      const safeLines = [
        '// import.meta.dir import.meta.dirname import.meta.path import.meta.url import.meta.filename __dirname __filename',
        'void "import.meta.dir import.meta.dirname import.meta.path import.meta.url import.meta.filename __dirname __filename";',
        '/* import.meta.dir import.meta.dirname import.meta.path import.meta.url import.meta.filename __dirname __filename */',
        'void `import.meta.dir import.meta.dirname import.meta.path import.meta.url import.meta.filename __dirname __filename`;',
        'void import.meta.main;',
        'void { __dirname: true }.__dirname;',
      ];
      write('selftest.ts', [
        `import "./${suite}";`,
        `import "./${otherRoot}";`,
        'import "./selftest/helpers/allowed.ts";',
        'import "./selftest_legacy.ts";',
        'export { ROOT } from "./selftest/support/root.ts";',
        'void import.meta.dir;',
      ].join('\n'));
      write('selftest_legacy.ts', 'void import.meta.dir;');
      write('selftest/helpers/allowed.ts', 'void import.meta.dir;');
      write('selftest/support/root.ts', 'export const ROOT = import.meta.dir;');
      write(otherRoot, 'export {};');
      write(suite, safeLines.join('\n'));
      expectFaults(['relocated'], []);

      const plants = [
        ['void import /* trivia */ . meta . dir;', 'import.meta.dir'],
        ['void (import.meta).dirname;', 'import.meta.dirname'],
        ['void import.meta.path;', 'import.meta.path'],
        ['void import.meta.url;', 'import.meta.url'],
        ['void import.meta.filename;', 'import.meta.filename'],
        ['void { __dirname };', '__dirname'],
        ['void `path: ${__filename}`;', '__filename'],
      ];
      write(otherRoot, 'void import.meta.dir;');
      write(suite, [...safeLines, ...plants.map(([source]) => source)].join('\n'));
      const useRoot = 'use ROOT from selftest/support/root.ts';
      expectFaults(['relocated'], [
        ...plants.map(([, spelling], i) => `SELFTEST_MODULE_PATH: ${suite}:${safeLines.length + i + 1} uses ${spelling}; ${useRoot}`),
        `SELFTEST_MODULE_PATH: ${otherRoot}:1 uses import.meta.dir; ${useRoot}`,
      ]);
    },
    'ROOT resolves to the checkout, the safe fixture passes, and seven suite plants and one nested support plant fault at their exact source lines',
    'extracted suites and support modules resolve checkout paths through the shared ROOT',
  );

  checkPopulation(
    'TY52_EXTRACTED_SELFTESTS_CANNOT_IMPORT_THE_RUNNER',
    (write, expectFaults) => {
      const suite = 'selftest/suites/runner-import.ts';
      const suiteNested = 'selftest/suites/nested';
      const support = 'selftest/support/nested';
      const suiteRunner = '../../selftest.ts';
      const nestedRunner = '../../../selftest.ts';
      const quotedRunner = JSON.stringify(nestedRunner);
      const suiteClean = [
        'import "../support/nested/typed.ts";',
        '// import "../../selftest.ts";',
        '/* export type * from "../../selftest.ts"; */',
        'void "require(\'../../selftest.ts\')";',
        'void \x60import("../../selftest.ts")\x60;',
        'void /import\\("\\.\\.\\/\\.\\.\\/selftest.ts"\\)/;',
      ].join('\n');
      const fixtures = [
        { path: suite, clean: suiteClean, plant: 'import { runner } from "../../selftest.ts";', specifier: suiteRunner },
        { path: suiteNested + '/dynamic.js', clean: 'export {};', plant: 'void import(' + quotedRunner + ');', specifier: nestedRunner },
        { path: suiteNested + '/reexport.mjs', clean: 'export {};', plant: 'export { runner } from ' + quotedRunner + ';', specifier: nestedRunner },
        { path: suiteNested + '/view.jsx', clean: 'void <p>import("../../../selftest.ts")</p>;', plant: 'void import(' + quotedRunner + ');', specifier: nestedRunner },
        { path: support + '/bridge.cjs', clean: 'void 0;', plant: 'require(' + quotedRunner + ');', specifier: nestedRunner },
        { path: support + '/equals.cts', clean: 'export {};', plant: 'import type R = require(' + quotedRunner + ');', specifier: nestedRunner },
        { path: support + '/reexport.mts', clean: 'export {};', plant: 'export type { T } from ' + quotedRunner + ';', specifier: nestedRunner },
        { path: support + '/typed.ts', clean: 'export {};', plant: 'import { type T } from "../../../selftest";', specifier: '../../../selftest' },
        { path: support + '/view.tsx', clean: 'const count: number = 1; void <p>{count}</p>;', plant: 'import type { T } from ' + quotedRunner + ';', specifier: nestedRunner },
      ];
      write('selftest.ts', 'import "./' + suite + '";\nexport const runner = 1;\nexport type T = number;');
      for (const fixture of fixtures) write(fixture.path, fixture.clean);
      expectFaults(['runner-import'], []);

      for (const fixture of fixtures) write(fixture.path, fixture.clean + '\n' + fixture.plant);
      expectFaults(['runner-import'], fixtures.map(({ path, clean, specifier }) =>
        'SELFTEST_RUNNER_IMPORT: ' + path + ':' + (clean.split('\n').length + 1) + ' imports ' + JSON.stringify(specifier),
      ).sort());
    },
    'ordinary imports and decoys are clean, and nine suite and support plants across eight extensions are named by file and line',
    'extracted modules may depend on support code without creating an import cycle through the runner',
  );

  {
    const probes: string[] = [];
    let detail = '';
    try {
      const result = checkSelftestStateSplit(harnessTemp());
      detail = 'one attributed supplier call, three draws in one record, and ' +
        result.builds + ' cached builds shared; a distinct writer path for each owner reports SELFTEST_STATE_SPLIT';
    } catch (error) {
      probes.push(error instanceof Error ? error.message : String(error));
    }
    const held = probes.length === 0;
    say(
      'TY53_EXTRACTED_SELFTEST_STATE_IS_SHARED_BY_PRODUCERS_AND_READERS',
      held,
      probeDetail(held, probes, detail),
      'the extracted owner APIs share state across import sites in one process',
    );
  }

  // --- TY22: the core suite names an absent corpus as a HOLE, and a present corpus that reaches nothing stays a FAIL --
  //
  // Issue #1004. `TY20` held that every corpus suite CARRIES the HOLE sentence,
  // and the core suite did — while four of its controls printed FAIL with the
  // corpus absent, one of them with "HOLE" inside its own FAIL line, and the run
  // exited 1 where every other corpus suite leaves it green with its holes
  // listed. A sentence in the suite is not a verdict of the case.
  //
  // ⚠️ Not a child run with the corpus hidden. The core suite alone is about a
  // minute on CI and longer here, and a child run would pay it again on every
  // run while hiding the corpus through a hook this file does not have. So the
  // rule is held in three pieces that a run can afford, each planted:
  //   1. the verdict, on miniatures of the six states — the two a corpus decides
  //      apart (a floor unmet with it present is FAIL, absent is HOLE) and the
  //      one it must not rescue (a real fault beside a floor, absent, is FAIL);
  //   2. what a HOLE prints, observed by a tally: a SKIP and the HOLE sentence,
  //      no PASS or FAIL line — so a HOLE is never counted as a pass anywhere;
  //   3. the suite's source: every floor goes through `corpusFloor` and every
  //      control holding one reports through `sayCorpus`, so a floor written
  //      the old way — which is how the four arrived — is named here on every
  //      machine, corpus or not, rather than on the next run without one.
  // And the live half reads this run: with `examples/` on disk no core control
  // may print a HOLE, and without it the ones that did are named below.
  {
    const FLOOR = 'no compared row draws under a clip, so the gate held nothing';
    const DIFF = 'gallery/planted: setup.clipped DIFF — a vertex moved';
    const NOTE = 'HOLE: no /planted/examples — run `bun run fetch-examples`; the editor exports are not in these recipes';
    const floors: ReadonlySet<string> = new Set([FLOOR]);
    const states: Array<[string, string[], string | null, CorpusCaseVerdict]> = [
      ['green, corpus present', [], null, 'PASS'],
      ['green, corpus absent', [], NOTE, 'PASS'],
      ['a floor unmet, corpus present', [FLOOR], null, 'FAIL'],
      ['a floor unmet, corpus absent', [FLOOR], NOTE, 'HOLE'],
      ['a floor and a DIFF, corpus absent', [FLOOR, DIFF], NOTE, 'FAIL'],
      ['a DIFF alone, corpus absent', [DIFF], NOTE, 'FAIL'],
    ];
    const verdictProbes = states.flatMap(([label, probes, hole, want]) => {
      const got = corpusCaseVerdict(probes, floors, hole);
      return got === want ? [] : [`${label}: ${got}, where ${want} belongs`];
    });

    const holeTally = new RunTally();
    const holeLines = corpusHoleLines('ZZ01_A_PLANTED_CONTROL', [FLOOR]);
    for (const line of holeLines) holeTally.observe(line);
    const lineProbes = [
      ...(holeTally.total === 0 ? [] : [`a HOLE printed ${holeTally.total} PASS or FAIL line(s), so it would be counted as a case`]),
      ...((holeTally.gutter.get('SKIP') ?? 0) === 1 ? [] : [`a HOLE printed ${holeTally.gutter.get('SKIP') ?? 0} SKIP line(s), not one`]),
      ...(holeLines.some((line) => line.includes(`This is a ${HOLE_WORD} in this run, not a pass`)) ? [] : ['a HOLE does not print the sentence every corpus suite prints']),
      ...(holeLines.some((line) => line.includes(FLOOR)) ? [] : ['a HOLE does not name the floor it left unmet']),
    ];

    /** Every floor in `suite` written other than through `corpusFloor`, and every control holding one that does not report through `sayCorpus`. */
    const floorScan = (sources: TallyHarnessSources, suite: string): { floors: number; problems: string[] } => {
      const fn = findTallySuiteFunction(sources, suite);
      const problems: string[] = [];
      let count = 0;
      if (fn?.body === undefined) return { floors: 0, problems: [`no unique function ${suite} was found in the harness sources`] };
      const tree = fn.getSourceFile();
      const callsTo = (node: ts.Node, name: string): ts.CallExpression[] => {
        const out: ts.CallExpression[] = [];
        const visit = (n: ts.Node): void => {
          if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name) out.push(n);
          ts.forEachChild(n, visit);
        };
        visit(node);
        return out;
      };
      const mentions = (node: ts.Node, name: string): boolean => (ts.isIdentifier(node) && node.text === name) || (ts.forEachChild(node, (n) => mentions(n, name) || undefined) ?? false);
      /**
       * The suite's controls: each top-level block, the block of an `if` (issue
       * #1133's `if (parent)`), the callback of a `unit(…)` naming one control,
       * and the controls inside one naming a group (`CO25+CO26`).
       */
      const controlsOf = (statements: readonly ts.Statement[]): ts.Block[] =>
        statements.flatMap((s): ts.Block[] => {
          if (ts.isBlock(s)) return [s];
          if (ts.isIfStatement(s) && ts.isBlock(s.thenStatement)) return [s.thenStatement];
          if (!ts.isExpressionStatement(s) || !ts.isCallExpression(s.expression) || !ts.isIdentifier(s.expression.expression) || s.expression.expression.text !== 'unit') return [];
          const [named, body] = s.expression.arguments;
          if (named === undefined || !ts.isStringLiteral(named) || body === undefined || !ts.isArrowFunction(body) || !ts.isBlock(body.body)) return [];
          return named.text.includes('+') ? controlsOf(body.body.statements) : [body.body];
        });
      for (const statement of controlsOf(fn.body.statements)) {
        const floorsHere = callsTo(statement, 'corpusFloor');
        count += floorsHere.length;
        const line = `${tree.fileName}:${tree.getLineAndCharacterOfPosition(statement.getStart()).line + 1}`;
        if (floorsHere.length > 0 && callsTo(statement, 'sayCorpus').length === 0) problems.push(`the control at line ${line} writes a corpus floor and reports through something other than sayCorpus`);
        const pushes: ts.CallExpression[] = [];
        const visit = (n: ts.Node): void => {
          if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'push') pushes.push(n);
          ts.forEachChild(n, visit);
        };
        visit(statement);
        for (const push of pushes) {
          for (const arg of push.arguments) {
            if (mentions(arg, 'examplesHole') && callsTo(arg, 'corpusFloor').length === 0) problems.push(`the control at line ${line} pushes a probe naming the corpus hole without corpusFloor`);
          }
        }
      }
      return { floors: count, problems };
    };
    const miniature = (body: string): string => `function aSuite(): number {\n  {\n    const probes: string[] = [];\n${body}\n  }\n  return 0;\n}\n`;
    const floorMiniature = (text: string, suite: string) => floorScan(new Map([['selftest.ts', text]]), suite);
    const routed = floorMiniature(miniature("    probes.push(corpusFloor('x'));\n    sayCorpus('ZZ01_A', probes, 'c', 'w');"), 'aSuite');
    const oldPush = floorMiniature(miniature("    probes.push(`x${examplesHole === null ? '' : examplesHole}`);\n    say('ZZ01_A', probes.length === 0, 'd', 'w');"), 'aSuite');
    const plainSay = floorMiniature(miniature("    probes.push(corpusFloor('x'));\n    say('ZZ01_A', probes.length === 0, 'd', 'w');"), 'aSuite');
    // Issue #1133: a control kept in the parent sits under `if (parent)`, and a unit's inside `unit(…)`; a floor reported through plain say is named in each.
    const wrapped = (open: string, close: string): string =>
      `function aSuite(): number {\n  ${open}\n    const probes: string[] = [];\n    probes.push(corpusFloor('x'));\n    say('ZZ01_A', probes.length === 0, 'd', 'w');\n  ${close}\n  return 0;\n}\n`;
    const shapes: Array<[string, string, string]> = [
      ['under if (parent)', 'if (parent) {', '}'],
      ['inside a unit of one control', "unit('ZZ01', () => {", '});'],
      ['inside a group of units', "unit('ZZ01+ZZ02', () => {\n  {", '}\n  });'],
    ];
    const shapeProbes = shapes.flatMap(([label, open, close]) => {
      const read = floorMiniature(wrapped(open, close), 'aSuite');
      return read.problems.length === 1 && read.floors === 1 ? [] : [`a floor reported through plain say ${label} read as ${read.floors} floor(s) and [${read.problems.join('; ')}]`];
    });
    const goodFloor = "    probes.push(corpusFloor('x'));\n    sayCorpus('ZZ01_A', probes, 'c', 'w');";
    const movedRouted = floorScan(coreSuiteSourcePlant(goodFloor), 'runCoreSuite');
    const movedPlain = floorScan(coreSuiteSourcePlant(goodFloor.replace('sayCorpus(', 'say(')), 'runCoreSuite');
    const real = floorScan(harnessSources, 'runCoreSuite');
    const scanProbes = [
      ...(movedRouted.floors === 1 && movedRouted.problems.length === 0 && movedPlain.floors === 1 &&
        movedPlain.problems.length === 1 && movedPlain.problems[0].includes('selftest/suites/core.ts:')
        ? []
        : [`a moved core control reported ${movedRouted.floors} floor(s) and [${movedRouted.problems}] before changing its reporter, ${movedPlain.floors} and [${movedPlain.problems}] after`]),
      ...(routed.problems.length === 0 && routed.floors === 1 ? [] : [`a floor routed through both helpers read as ${routed.floors} floor(s) and [${routed.problems.join('; ')}]`]),
      ...(oldPush.problems.length === 1 ? [] : [`a floor pushed with the hole note by hand read as [${oldPush.problems.join('; ')}]`]),
      ...(plainSay.problems.length === 1 ? [] : [`a floor reported through plain say read as [${plainSay.problems.join('; ')}]`]),
      ...shapeProbes,
      ...real.problems.map((p) => `runCoreSuite: ${p}`),
      ...floorProbes([[real.floors, 1, `${real.floors} corpus floor(s) were found in runCoreSuite`]], 'a scan that stopped matching would report the suite clean over nothing'),
    ];

    const coreRan = live.blocks.some((b) => b.key === 'core' && b.ran);
    const corpusAbsent = CORE_CORPUS_CASES.some((c) => c.absent);
    const onDiskHoles = CORE_CORPUS_CASES.filter((c) => !c.absent && c.verdict === 'HOLE').map((c) => c.name.split('_')[0]);
    const liveProbes = [
      ...(coreRan && CORE_CORPUS_CASES.length === 0 ? ['the core suite ran and no control reported through sayCorpus'] : []),
      ...(onDiskHoles.length > 0 ? [`with examples/ on disk, [${onDiskHoles.join(', ')}] printed a HOLE, where an unmet floor is a FAIL`] : []),
      ...(CORE_CORPUS_CASES.some((c) => c.absent !== corpusAbsent) ? ['the core controls disagree on whether the corpus is absent'] : []),
      ...(corpus.readers.has('runCoreSuite') && !corpus.silent.includes('runCoreSuite') ? [] : ['TY20 does not list runCoreSuite as a corpus suite that reports its absence']),
    ];
    const liveWords = !coreRan
      ? 'the core suite did not run in this run, so the live half read nothing'
      : `this run, with examples/ ${corpusAbsent ? 'absent' : 'on disk'}: ${coreCorpusReading(CORE_CORPUS_CASES)}`;

    const ty22Probes = [...verdictProbes, ...lineProbes, ...scanProbes, ...liveProbes];
    const ty22Held = ty22Probes.length === 0;
    say(
      'TY22_THE_CORE_SUITE_NAMES_AN_ABSENT_CORPUS_AS_A_HOLE_AND_KEEPS_A_PRESENT_CORPUS_THAT_REACHES_NOTHING_A_FAIL',
      ty22Held,
      probeDetail(
        ty22Held,
        ty22Probes,
        `the verdict on ${states.length} miniature states — a floor unmet is FAIL with the corpus present and HOLE ` +
          'without it, and a DIFF beside it is FAIL either way; a HOLE prints one SKIP line and the HOLE sentence and no ' +
          `case line; runCoreSuite writes ${real.floors} corpus floor(s), every one through corpusFloor inside a control ` +
          'reporting through sayCorpus, while a floor pushed with the hole note by hand and one reported through plain ' +
          `say are each named, the second at the top level, ${shapes.map(([label]) => label).join(', ').replace(/, ([^,]*)$/, ' and $1')}; a reporter changed in the moved suite is named at ${movedPlain.problems[0]}; TY20 lists runCoreSuite; ${liveWords}`,
      ),
      'issue #1004: two states printed the same FAIL — a corpus on the machine that reaches nothing, which is the ' +
        "tree's fault, and a corpus not on the machine, which is the run's state and a HOLE in every other corpus " +
        "suite. The plants are two-sided on purpose: a helper that turned every absent-corpus FAIL into a HOLE would " +
        'hide a gallery row reading DIFF on a fresh clone, and one that ignored the corpus would put the fresh ' +
        "clone's run back at exit 1",
    );
  }
}
