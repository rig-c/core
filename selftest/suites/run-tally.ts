import { tempCensus, tempGrowth } from '../support/temp-observation.ts';
import { readTallyHarnessSources } from '../support/harness-sources.ts';
import { floorProbes } from '../support/floor-probes.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { checkSelftestStateSplit } from '../support/state-split-evidence.ts';
import { ROOT } from '../support/root.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { STALE_ROOT_AGE_HOURS, STALE_ROOT_NAME, sweepStaleRoots } from '../support/stale-roots.ts';
import { buildRootIn } from '../support/omission-builds.ts';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  lutimesSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { delimiter, dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import {
  PREPUBLISH_TALLY_VARIABLE,
  tallyDecision,
  selftestSourceDigest,
  treeOf,
} from '../../scripts/prepublish_gate.ts';
import { selftestPopulationFaults } from '../../scripts/selftest_population.ts';

type CorpusCaseVerdict = import('./selftest/suites/core.ts').CorpusCaseVerdict;
type MergedTally = import('./scripts/prepublish_gate.ts').MergedTally;
type TallyDecision = import('./scripts/prepublish_gate.ts').TallyDecision;
type TallyHarnessSources = import('./selftest/support/harness-sources.ts').TallyHarnessSources;
type TallyTree = import('./scripts/prepublish_gate.ts').TallyTree;

// The runner supplies the original constructors, functions and state for these controls.
export interface RunTallyReferences {}
export interface RunTallyTypes {}

type RunTally = InstanceType<RunTallyReferences['RunTally']>;
type AllocateUnitSpec = RunTallyTypes['AllocateUnitSpec'];
type AllocateUnitValue = RunTallyTypes['AllocateUnitValue'];
type ChildrenBaseWrite = RunTallyTypes['ChildrenBaseWrite'];
type ChildrenFigures = RunTallyTypes['ChildrenFigures'];
type ChildrenWrite = RunTallyTypes['ChildrenWrite'];
type ConstantScan = RunTallyTypes['ConstantScan'];
type GivenDocument = RunTallyTypes['GivenDocument'];
type HarnessFlag = RunTallyTypes['HarnessFlag'];
type MemoryBase = RunTallyTypes['MemoryBase'];
type MemoryBaseEntry = RunTallyTypes['MemoryBaseEntry'];
type MemoryBaseRow = RunTallyTypes['MemoryBaseRow'];
type ParallelUnit = RunTallyTypes['ParallelUnit'];
type ShardDocument = RunTallyTypes['ShardDocument'];
type ShardsBase = RunTallyTypes['ShardsBase'];
type ShardSpec = RunTallyTypes['ShardSpec'];
type SuiteBlock = RunTallyTypes['SuiteBlock'];
type SuiteChildren = RunTallyTypes['SuiteChildren'];
type SuiteChildrenHeld = RunTallyTypes['SuiteChildrenHeld'];
type SuitePart = RunTallyTypes['SuitePart'];
type SuiteRss = RunTallyTypes['SuiteRss'];
type UnitCalibration = RunTallyTypes['UnitCalibration'];
type UnitFootprint = RunTallyTypes['UnitFootprint'];
type UnitPeak = RunTallyTypes['UnitPeak'];
type UnitResult = RunTallyTypes['UnitResult'];
// Keep the miniature’s generic reads tied to the runner’s of<T> method.
declare const _suiteOf: RunTally['of'];
type SuiteReads<T> = NonNullable<Parameters<typeof _suiteOf<T>>[2]>;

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
export function runRunTallySuite(
  live: RunTally,
  runnerRoot: string,
  {
    bunLineOf, CALIBRATION_BYTES, CHILDREN_MARGIN, childrenBound, childrenCeiling,
    childrenFiguresText, childrenHeldText, codeCollisions, codeOf, CORE_CORPUS_CASES,
    coreCorpusReading, coreSuiteSourcePlant, corpusCaseVerdict, corpusHoleLines,
    derivedFiguresAtOpenings, DURATION_LINE, durationFaults, durationLine, FAIL_GUTTER,
    findTallySuiteFunction, flagTableText, footprintOf, gutterWord, HARNESS_FLAGS,
    HELP_HEADER, highWaterOf, inParallel, JOBS, maxRssScale, megabytes, MEMORY_BASE_PATH,
    MEMORY_BASE_SPEC, MEMORY_BASE_SPEC_V1, MEMORY_BASE_SPEC_V2, MEMORY_MARGIN,
    memoryBaseText, memoryCeiling, memoryHoleLines, memoryRowHole, memoryRowName,
    memoryRowOf, memoryRuntimeName, mergedChildrenBase, mergedTallyDocument, MergeRefusal,
    mergeRefusals, MergeReplay, originDurationFaults, parseJobs, parseKeepTemp,
    parseMemoryBase, parseShardSpec, partFaults, prefixOpeningCollisions, printedMemory,
    PROCESS_RESOURCE_USAGE, QUIET_GUTTER, readMemoryBase, replayFaults, returnedFaults,
    RunTally, scanSummaryFigures, shardDocument, shardOwner, shardPlan, SHARDS_BASE_SPEC,
    shardVerdict, sortedFigures, spawnMaxRssScale, statedFailures, suiteChildren,
    SUMMARY_END, SUMMARY_START, summaryOnlyConstants, tallyFaults, tallyHarnessBindings,
    ty26Verdict, TY40_PLANT_LIMIT_MB, TY40_PLANT_OVER_MB, unclaimedArguments, unclaimedLine,
    UNIT_DRIVER, UNIT_PEAKS_TAKEN, unitValues, VERDICT_GUTTER, wallSoFar, writtenChildren,
  }: RunTallyReferences,
): number {
  console.log("\n── the run's own tally of itself (issue #439) ──");
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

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
  const selftestPath = resolve(runnerRoot, 'selftest.ts');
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
  const harnessSources = readTallyHarnessSources(runnerRoot, source);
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
      if (ROOT !== runnerRoot) throw new Error(`ROOT resolves to ${ROOT}, expected ${runnerRoot}`);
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

  // --- TY23: every suite this run called printed what it took ---------------
  //
  // Issue #1116. A duration is read back off the line the suite's section ends
  // with, for the reason every count here is: what a reader of the log sees is
  // the record, and a clock reading nobody printed is not one. Driven through a
  // real timed tally with `console.log` routed into it, because the line is a
  // thing the tally PRINTS and then reads, and a table of synthetic durations
  // would assert the reading without the printing.
  {
    const timedMiniature = (
      drop: string | null,
      unmeasured: string | null = null,
      rewrite: { key: string; edit: (line: string) => string } | null = null,
    ): { tally: RunTally; lines: string[] } => {
      const tally = new RunTally();
      tally.timed = true;
      const lines: string[] = [];
      const real = console.log;
      console.log = (...args: unknown[]): void => {
        const line = args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' ');
        if (drop !== null && line.startsWith(`  suite ${drop}:`)) return;
        // The RSS plant: the duration line printed with its RSS clause cut off.
        const cut = unmeasured !== null && line.startsWith(`  suite ${unmeasured}:`) ? line.replace(/, rss .*$/, '') : line;
        // TY24's plants: one suite's line edited after it was measured (issue #1121).
        const printed = rewrite !== null && cut.startsWith(`  suite ${rewrite.key}:`) ? rewrite.edit(cut) : cut;
        lines.push(printed);
        tally.observe(printed);
      };
      try {
        for (const key of ['alpha', 'beta']) {
          tally.of(key, () => {
            console.log(`\n── ${key} ──`);
            return reportCase(`PROBE_${key}`, true, 'a detail line', 'an origin line');
          });
        }
      } finally {
        console.log = real;
      }
      return { tally, lines };
    };
    const whole = timedMiniature(null);
    const dropped = timedMiniature('beta');
    const faultsOf = (t: RunTally): string[] => durationFaults(t.blocks, t.seconds, t.printedSeconds, performance.now() / 1000, t.rss, t.printedRss);
    const wholeFaults = faultsOf(whole.tally);
    const droppedFaults = faultsOf(dropped.tally);
    const rssless = timedMiniature(null, 'alpha');
    const rsslessFaults = faultsOf(rssless.tally);
    // Forged rather than timed: the miniature's suites take microseconds, and a sum past the wall needs figures a
    // reader can check by eye — two suites of 2 s and 3 s inside a run that says it lasted 4 s.
    const forged = new Map([['alpha', 2], ['beta', 3]]);
    const forgedRss = new Map([['alpha', { after: 100, delta: 0 }], ['beta', { after: 100, delta: 0 }]]);
    const doubled = durationFaults(whole.tally.blocks, forged, forged, 4, forgedRss, forgedRss);
    const sample = durationLine('a suite (with a spaced key)', 3, 1.25, { after: 512, delta: -3 });
    const sampleRead = DURATION_LINE.exec(sample);
    // On a merge (issue #1116) the suites so far ran in several processes, each held to its own wall, and the
    // wall they could have spent is every shard's and the merge's own so far.
    const wallNow = wallSoFar(live, performance.now() / 1000);
    const liveFaults = originDurationFaults(live, performance.now() / 1000);
    const liveRss = [...live.rss.values()];
    const liveSum = [...live.seconds.values()].reduce((sum, s) => sum + s, 0);
    const probes = [
      ...(gutterWord(sample) === null && sampleRead?.[1] === 'a suite (with a spaced key)' && sampleRead[4] === '512' && sampleRead[5] === '-3'
        ? []
        : [`the duration line "${sample}" is read as a case line, or not read back to its key and RSS`]),
      ...(rsslessFaults.length === 1 && rsslessFaults[0].includes('"alpha"') && rsslessFaults[0].includes('no RSS')
        ? []
        : [`the miniature with alpha's RSS cut off its duration line is not named by it: ${rsslessFaults.join('; ') || 'nothing'}`]),
      ...(whole.lines.filter((line) => DURATION_LINE.test(line)).length === 2 && wholeFaults.length === 0
        ? []
        : [`a timed miniature of two suites printed ${whole.lines.filter((line) => DURATION_LINE.test(line)).length} duration line(s) and faulted: ${wholeFaults.join('; ') || 'nothing'}`]),
      ...(droppedFaults.length === 1 && droppedFaults[0].includes('"beta"') && droppedFaults[0].includes('no duration line')
        ? []
        : [`the same miniature with beta's duration line taken out of the log is not named by it: ${droppedFaults.join('; ') || 'nothing'}`]),
      ...(doubled.length === 1 && doubled[0].includes('timed twice') ? [] : [`durations above the wall are not named: ${doubled.join('; ') || 'nothing'}`]),
      ...(live.timed ? [] : ['the live run is not timed, so no suite of it printed a duration']),
      ...liveFaults.map((fault) => `this run: ${fault}`),
    ];
    const held = probes.length === 0;
    say(
      'TY23_EVERY_SUITE_THIS_RUN_CALLED_PRINTED_ITS_DURATION_AND_RSS_AND_THE_SUM_FITS_THE_WALL',
      held,
      probeDetail(
        held,
        probes,
        `the ${live.blocks.length} suite(s) this run has called so far each printed a duration the clock agrees with ` +
          `and the RSS the process read after it (${liveRss.length === 0 ? 'none' : `${Math.min(...liveRss.map((r) => r.after))}–${Math.max(...liveRss.map((r) => r.after))} MB`}), ` +
          `summing to ${liveSum.toFixed(1)} s of the ${wallNow.toFixed(1)} s ${live.replay === null ? 'the process has' : "the shards' processes and the merge's have"} run, so ` +
          `${(wallNow - liveSum).toFixed(1)} s so far lies outside every finished suite — this one's own time included; a miniature with one ` +
          `suite's duration line taken out of its log is named — ${droppedFaults[0] ?? 'nothing'} — one with a line cut ` +
          `before its RSS is named — ${rsslessFaults[0] ?? 'nothing'} — and durations ` +
          `summing past the wall are named — ${doubled[0] ?? 'nothing'}`,
      ),
      'issue #1116: nothing in the run said where its time or its memory went, so the heavy suites were a guess and a ' +
        'change meant to lighten the run could not be measured. The sum is held to the wall because suites run one after ' +
        'another in one process, so their seconds are disjoint slices of it; the remainder is the overhead, printed ' +
        'rather than bounded, because a bound on it would be a figure nobody derived',
    );

    // --- TY24: every suite this run called printed its heap and external ----
    //
    // Issue #1121. The RSS alone cannot say whether a suite kept what it grew or
    // left the pages with the allocator, so each line carries the live heap and
    // the external buffers too, read back off the line and held to the reading
    // exactly as the RSS is. Plants through the same timed miniature: one line
    // cut after its RSS clause, one line whose heap figure is edited after it
    // was measured.
    const heapless = timedMiniature(null, null, { key: 'beta', edit: (line) => line.replace(/, heap .*$/, '') });
    const heaplessFaults = faultsOf(heapless.tally);
    const forgedHeap = timedMiniature(null, null, {
      key: 'alpha',
      edit: (line) => line.replace(/, heap (\d+) MB/, (_whole, mb: string) => `, heap ${Number(mb) + 1} MB`),
    });
    const forgedHeapFaults = faultsOf(forgedHeap.tally);
    const heapSample = durationLine('a suite (with a spaced key)', 3, 1.25, { after: 512, delta: -3, heap: 140, heapDelta: -7, ext: 9 });
    const heapRead = DURATION_LINE.exec(heapSample);
    const heapReadBack = heapRead === null ? null : printedMemory(heapRead);
    const liveHeaps = [...live.printedRss.values()].filter((r) => r.heap !== undefined);
    const ty24Probes = [
      ...(gutterWord(heapSample) === null &&
      heapRead?.[1] === 'a suite (with a spaced key)' &&
      heapReadBack?.heap === 140 &&
      heapReadBack.heapDelta === -7 &&
      heapReadBack.ext === 9 &&
      heapReadBack.after === 512
        ? []
        : [`the duration line "${heapSample}" is read as a case line, or not read back to its heap and external figures`]),
      ...(wholeFaults.length === 0 && whole.lines.filter((line) => DURATION_LINE.exec(line)?.[6] !== undefined).length === 2
        ? []
        : ['a timed miniature of two suites did not print a heap clause on both duration lines']),
      ...(heaplessFaults.length === 1 && heaplessFaults[0].includes('"beta"') && heaplessFaults[0].includes('no heap')
        ? []
        : [`the miniature with beta's heap cut off its duration line is not named by it: ${heaplessFaults.join('; ') || 'nothing'}`]),
      ...(forgedHeapFaults.length === 1 && forgedHeapFaults[0].includes('"alpha"') && forgedHeapFaults[0].includes('printed heap')
        ? []
        : [`the miniature with alpha's heap edited after it was measured is not named by it: ${forgedHeapFaults.join('; ') || 'nothing'}`]),
      ...(!live.timed || liveHeaps.length === live.blocks.length
        ? []
        : [`this run: ${live.blocks.length - liveHeaps.length} of the ${live.blocks.length} suite(s) called printed no heap`]),
      ...(live.collects || !live.timed ? [] : ['the live run does not collect before it reads the heap, so the heap it prints counts garbage']),
    ];
    const ty24Held = ty24Probes.length === 0;
    say(
      'TY24_EVERY_SUITE_THIS_RUN_CALLED_PRINTED_ITS_HEAP_AND_EXTERNAL_BESIDE_ITS_RSS',
      ty24Held,
      probeDetail(
        ty24Held,
        ty24Probes,
        `the ${liveHeaps.length} suite(s) this run has called so far each printed the heap after a forced collection ` +
          `(${liveHeaps.length === 0 ? 'none' : `${Math.min(...liveHeaps.map((r) => r.heap ?? 0))}–${Math.max(...liveHeaps.map((r) => r.heap ?? 0))} MB`}) ` +
          `and the external buffers beside the RSS, each agreeing with the reading; a miniature with one line cut after ` +
          `its RSS is named — ${heaplessFaults[0] ?? 'nothing'} — and one whose heap was edited after it was measured is ` +
          `named — ${forgedHeapFaults[0] ?? 'nothing'}`,
      ),
      'issue #1121: the run ended near 6 GB resident and the RSS column could not say which suites kept that memory and ' +
        'which left pages with the allocator; the heap after a forced collection bounds what is still reachable, so a ' +
        'suite whose heap falls back while its RSS stays is not retaining, and one whose heap stays high is the suspect',
    );

    // --- TY25: the memory ceiling names a run that retains, by suite ---------
    //
    // Issue #1121. The plant has to RETAIN, in a process whose high-water is
    // its own, so it runs in two children rather than in this run — retaining
    // pages here would raise the live run's own mark for every suite after it.
    // Each child runs three "suites": two decode the same page again and again,
    // and in the second of them a module-level array the plant fills keeps every
    // decoded page; the third allocates nothing. The child that keeps nothing is
    // the base, the planted one is held to it through `memoryCeiling`, and the
    // fault has to name the planted suite. ⚠️ The third is idle on purpose, and
    // the reason is measured: with a third suite decoding as the first did, the
    // fault named THAT suite (+111 MB) — churn after a retention cannot reuse the
    // retained pages, so it raises the mark again. The fault names the largest
    // growth, which is the retainer when nothing after it churns past it; the
    // RSS table above the fault is where the run says the rest.
    //
    // 🐧 The plant is SIZED off the base child, not fixed, because a fixed count
    // was measured to clear the bound on one allocator and not on another: 24
    // retained 1024² pages (96 MB) ended macOS's planted child at 238 MB against
    // a base of 130 (bound 182), and Linux CI's at 181 MB against a base of 136
    // (bound 191) — red. So the base child runs first and the planted one keeps
    // pages until what it holds exceeds twice the base child's high-water; with
    // a margin of 1.4 that leaves the planted final above the bound by at least
    // 0.6 × base on any allocator that keeps live pages resident at all.
    const PAGE_SIDE = 1024;
    const pageMegabytes = (PAGE_SIDE * PAGE_SIDE * 4) / (1024 * 1024);
    const plantChild = (retainPages: number): { rows: Array<{ key: string; rss: number }> } | string => {
      const retain = retainPages > 0;
      const code = [
        `import { Plate, encodePng, decodePng } from ${JSON.stringify(join(runnerRoot, 'tools', 'plate.ts'))};`,
        'const PLANTED_RETAINED_PAGES: Plate[] = [];',
        `const side = ${PAGE_SIDE};`,
        'const png = encodePng(side, side, new Plate(side, side).data);',
        'const rows: Array<{ key: string; rss: number }> = [];',
        "for (const key of ['decode-before', 'decode-planted', 'idle-after']) {",
        `  for (let i = 0; i < (key === 'idle-after' ? 0 : key === 'decode-planted' ? ${Math.max(24, retainPages)} : 24); i++) {`,
        '    const page = decodePng(png);',
        `    if (${retain ? 'true' : 'false'} && key === 'decode-planted') PLANTED_RETAINED_PAGES.push(page);`,
        '  }',
        '  Bun.gc(true);',
        '  rows.push({ key, rss: Math.round(process.memoryUsage().rss / (1024 * 1024)) });',
        '}',
        'console.log(JSON.stringify({ rows, held: PLANTED_RETAINED_PAGES.length }));',
      ].join('\n');
      const ran = spawnSync(process.execPath, ['-e', code], { cwd: runnerRoot, encoding: 'utf8' });
      if (ran.status !== 0) return `the ${retain ? 'planted' : 'base'} child exited ${String(ran.status)}: ${(ran.stderr ?? '').trim().slice(0, 300)}`;
      return JSON.parse(ran.stdout.trim().split('\n').pop() ?? '{}') as { rows: Array<{ key: string; rss: number }> };
    };
    const rssOf = (rows: Array<{ key: string; rss: number }>): Map<string, SuiteRss> =>
      new Map(rows.map((row, i) => [row.key, { after: row.rss, delta: row.rss - (i === 0 ? row.rss : rows[i - 1].rss) }]));
    const baseChild = plantChild(0);
    const plantPages = typeof baseChild === 'string' ? 0 : Math.ceil((2 * highWaterOf(rssOf(baseChild.rows))) / pageMegabytes) + 1;
    const plantedChild = typeof baseChild === 'string' ? 'the planted child was not run: the base child it is sized from failed' : plantChild(plantPages);
    const ty25Probes: string[] = [];
    let ty25Words = '';
    if (typeof baseChild === 'string') ty25Probes.push(baseChild);
    if (typeof plantedChild === 'string') ty25Probes.push(plantedChild);
    if (typeof baseChild !== 'string' && typeof plantedChild !== 'string') {
      // Each child prints one row per suite, so its high-water is the largest
      // row — read the way the live run's is, through `highWaterOf`; with
      // nothing freed after the planted suite it is also the child's final.
      const baseFinal = highWaterOf(rssOf(baseChild.rows));
      const plantedFinal = highWaterOf(rssOf(plantedChild.rows));
      const entry: MemoryBaseEntry = { highWater: baseFinal, suites: baseChild.rows.length, bun: Bun.version };
      const clean = memoryCeiling(rssOf(baseChild.rows), entry, 'plant');
      const planted = memoryCeiling(rssOf(plantedChild.rows), entry, 'plant');
      const none = memoryCeiling(rssOf(plantedChild.rows), undefined, 'plant');
      const kept = memoryBaseText({ spec: MEMORY_BASE_SPEC, rows: [{ platform: 'zeta', bunLine: bunLineOf(entry.bun) ?? entry.bun, entry }] }, 'alpha', entry);
      const keptRead = parseMemoryBase(kept);
      ty25Probes.push(
        ...(clean.verdict === 'held' ? [] : [`the base child held to its own figure reads ${clean.verdict}: ${clean.faults.join('; ')}`]),
        ...(planted.verdict === 'over' && planted.faults.length === 1 && planted.faults[0].includes('"decode-planted"')
          ? []
          : [`the child that kept every decoded page of one suite (high-water ${plantedFinal} MB against the bound ${planted.bound ?? 'none'} MB) is not named by suite: ${planted.verdict} ${planted.faults.join('; ')}`]),
        ...(none.verdict === 'no base' && none.faults.length === 0 ? [] : [`no base reads ${none.verdict}, where it is no verdict at all`]),
        ...(keptRead.rows.map((row) => row.platform).join() === 'alpha,zeta' && keptRead.spec === MEMORY_BASE_SPEC
          ? []
          : [`writing one platform's base did not keep the other's, in key order: ${keptRead.rows.map((row) => row.platform).join(', ')}`]),
      );
      ty25Words =
        `a child decoding the same ${PAGE_SIDE}² page 24 times in each of two suites and idle in a third reaches ${baseFinal} MB and is held under its own ` +
        `bound (${clean.bound ?? '?'} MB, × ${MEMORY_MARGIN}); the same child keeping ${plantPages} page(s) (${plantPages * pageMegabytes} MB, over twice the base) ` +
        'of one suite in a module-level array ' +
        `reaches ${plantedFinal} MB and is named — ${planted.faults[0] ?? 'nothing'} — while no base gives no verdict and writing one ` +
        "platform's base keeps every other platform's";
    }
    const ty25Held = ty25Probes.length === 0;
    say(
      'TY25_THE_MEMORY_CEILING_NAMES_A_RUN_THAT_RETAINS_ONE_SUITES_DECODED_PAGES_BY_THE_SUITE',
      ty25Held,
      probeDetail(ty25Held, ty25Probes, ty25Words),
      'issue #1121: the run reached 4.5 GB resident and nothing turned it red, so a suite added later that retains its ' +
        'pages would have made the machine slow rather than the run red; a ceiling nobody has seen fire is not a ceiling',
    );

    // --- TY26: this run is under its platform's ceiling so far ---------------
    //
    // The live half. The whole run's high-water is held at its end, after the tables
    // (`memoryCeiling` in `main`); here the high-water every suite so far has
    // printed is held to the same bound, so a run that is already over says so
    // inside the suite that measures the run. No row for this platform and
    // this Bun's line (issue #1490) is a SKIP and a HOLE naming the command
    // that writes one, never a pass and never a FAIL.
    {
      const base = readMemoryBase(runnerRoot);
      const sofar = Math.max(0, ...[...live.printedRss.values()].map((r) => r.after));
      const verdict = ty26Verdict(base, process.platform, Bun.version, sofar);
      if (verdict.hole !== null) {
        for (const line of memoryHoleLines('TY26_THIS_RUN_IS_UNDER_ITS_PLATFORMS_MEMORY_CEILING', verdict.hole, `this run's high-water is ${sofar} MB so far`)) console.log(line);
      } else {
        const { entry, bound } = verdict;
        const ty26Probes = verdict.probes;
        const ty26Held = ty26Probes.length === 0;
        say(
          'TY26_THIS_RUN_IS_UNDER_ITS_PLATFORMS_MEMORY_CEILING',
          ty26Held,
          probeDetail(
            ty26Held,
            ty26Probes,
            `the ${memoryRuntimeName(process.platform, Bun.version)} row (this run's Bun is ${Bun.version}) holds a base high-water of ${entry.highWater} MB over ${entry.suites} suite(s) on bun ${entry.bun}, so the bound is ${bound} MB ` +
              `(× ${MEMORY_MARGIN}); the high-water every suite so far printed is ${sofar} MB, and the whole run's is held to the same bound after the tables`,
          ),
          'issue #1121: a per-suite bound would bound the order suites run in, since a suite grows the resident set only past ' +
            'the mark an earlier one left; the final figure is that mark whichever suite set it',
        );
      }
    }

    // --- TY47–TY49: the memory base is a runtime's, row by row (issue #1490) --
    //
    // On linux the same tree peaked at 1,870 MB on Bun 1.2.0 (then the declared
    // minimum) against a 1,853 MB bound written on 1.4.2, whose own nine runs
    // of one day read 1,451–1,699 MB: red on the runtime alone. So a row is one
    // platform's AND one Bun release line's, and `TY26`, `TY40` and the ceiling
    // after the tables hold a run to the row of its own runtime. The three
    // controls drive that selection under planted runtimes through the same
    // functions the live run calls (`ty26Verdict`, `memoryRowOf`,
    // `memoryRowHole`, `memoryCeiling`, `childrenCeiling`, `memoryBaseText`,
    // `parseMemoryBase`), over a planted base of rows no real runtime has.
    {
      const PLANT = 'ty47-platform';
      const rowAt = (platform: string, bun: string, highWater: number, core?: number): MemoryBaseRow => ({
        platform,
        bunLine: bunLineOf(bun) ?? bun,
        entry: { highWater, suites: 9, bun, ...(core === undefined ? {} : { children: { jobs: 4, suites: { core } } }) },
      });
      const planted: MemoryBase = { spec: MEMORY_BASE_SPEC, rows: [rowAt(PLANT, '1.2.0', 1500, 900), rowAt(PLANT, '1.4.2', 1000, 600), rowAt('ty47-other', '1.4.2', 100, 50)] };
      const parentRun = (mb: number): Map<string, SuiteRss> => new Map([['ty47-suite', { after: mb, delta: mb }]]);
      const childRun = (mb: number): Map<string, SuiteRss> => new Map([['core', { after: 0, delta: 0, children: { highWater: mb, unit: 'ty47 child' } }]]);

      // TY47 (a): a peak one MB over the selected row's bound fires on that runtime, at the bound it does not, and the other line's bound is not the one read.
      {
        const probes: string[] = [];
        const read: string[] = [];
        for (const [bun, other] of [
          ['1.4.2', '1.2.0'],
          ['1.2.0', '1.4.2'],
        ] as const) {
          const runtime = memoryRuntimeName(PLANT, bun);
          const row = memoryRowOf(planted, PLANT, bun);
          const otherRow = memoryRowOf(planted, PLANT, other);
          if (row === undefined || otherRow === undefined) {
            probes.push(`the planted ${runtime} row was not selected`);
            continue;
          }
          const bound = Math.floor(row.highWater * MEMORY_MARGIN);
          const over = ty26Verdict(planted, PLANT, bun, bound + 1);
          const at = ty26Verdict(planted, PLANT, bun, bound);
          if (over.hole !== null || over.probes.length !== 1 || !over.probes[0].includes(`${bound + 1} MB`) || !over.probes[0].includes(`${runtime} bound of ${bound} MB`)) {
            probes.push(`a high-water of ${bound + 1} MB under bun ${bun}, one over the ${runtime} bound of ${bound} MB, reads ${JSON.stringify(over)}`);
          }
          if (at.hole !== null || at.probes.length !== 0) probes.push(`a high-water at the ${runtime} bound of ${bound} MB reads ${JSON.stringify(at)}`);
          // The other line's bound, crossed: on this runtime it is no verdict of its own unless it crosses this row's too.
          const otherBound = Math.floor(otherRow.highWater * MEMORY_MARGIN);
          const crossed = ty26Verdict(planted, PLANT, bun, otherBound + 1);
          const wantOver = otherBound + 1 > bound;
          if (crossed.hole !== null || (crossed.probes.length > 0) !== wantOver) {
            probes.push(`${otherBound + 1} MB, one over the ${memoryRuntimeName(PLANT, other)} bound, under bun ${bun} reads ${JSON.stringify(crossed)} where the ${runtime} bound of ${bound} MB makes it ${wantOver ? 'over' : 'held'}`);
          }
          // The ceiling after the tables and the children's, through the row the same selection hands them.
          const final = memoryCeiling(parentRun(bound + 1), row, runtime);
          if (final.verdict !== 'over' || !final.faults[0]?.includes(`${runtime} bound of ${bound} MB`)) probes.push(`the whole run's ceiling over ${bound + 1} MB under bun ${bun} reads ${final.verdict}: ${final.faults.join('; ')}`);
          const figure = row.children?.suites.core ?? 0;
          const childBound = childrenBound(figure);
          const child = childrenCeiling(childRun(childBound + 1), row, runtime);
          const childAt = childrenCeiling(childRun(childBound), row, runtime);
          if (child.verdict !== 'over' || !child.faults[0]?.includes(`${runtime} bound of ${childBound} MB`)) probes.push(`a core child of ${childBound + 1} MB under bun ${bun} reads ${child.verdict}: ${child.faults.join('; ')}`);
          if (childAt.verdict !== 'held') probes.push(`a core child at the ${runtime} bound of ${childBound} MB reads ${childAt.verdict}`);
          read.push(`${runtime}: ${bound + 1} MB is named over ${bound} (${row.highWater} × ${MEMORY_MARGIN}) and ${bound} is not, a core child of ${childBound + 1} MB over ${childBound} (${figure} × ${CHILDREN_MARGIN}), ${otherBound + 1} MB ${wantOver ? 'over' : 'held'}`);
        }
        const held = probes.length === 0;
        say(
          'TY47_A_PLANTED_PEAK_OVER_ITS_RUNTIMES_ROW_IS_NAMED_UNDER_THAT_RUNTIME_AND_ANOTHER_LINES_BOUND_IS_NOT_READ',
          held,
          probeDetail(held, probes, `over a planted base of two Bun lines of one platform: ${read.join('; ')}`),
          'issue #1490: with the base keyed by runtime, the bound a run is held to is chosen before it is read, so a selection that fell to the wrong row or to none ' +
            'would turn a gate into a SKIP everywhere; the plant is the growth the rule claims to see, on each line',
        );
      }

      // TY48 (b): a runtime with no row is the HOLE — a SKIP gutter and the sentence naming the runtime and the command — never a pass and never a FAIL, whatever the figure.
      {
        const probes: string[] = [];
        const name = 'TY48_A_RUNTIME_WITH_NO_ROW_IS_A_SKIP_AND_A_HOLE_NAMING_IT_AND_THE_WRITER_NEVER_A_PASS_OR_A_FAIL';
        const huge = 1_000_000;
        const holes: Array<[string, MemoryBase | null, string, string, readonly string[]]> = [
          ['a Bun line with no row', planted, PLANT, '9.9.0', [`none for ${memoryRowName(PLANT, '9.9')}`, "this run's Bun is 9.9.0", `holds rows for ${memoryRowName(PLANT, '1.2')}, ${memoryRowName(PLANT, '1.4')}`]],
          ['a platform with no row', planted, 'ty48-nowhere', '1.4.2', [`none for ${memoryRowName('ty48-nowhere', '1.4')}`]],
          ['no base file', null, PLANT, '1.4.2', [`there is no ${MEMORY_BASE_PATH}`]],
          ['a version with no major.minor', planted, PLANT, 'canary', ['bun canary, a version with no major.minor']],
        ];
        const read: string[] = [];
        for (const [what, base, platform, bun, wants] of holes) {
          const verdict = ty26Verdict(base, platform, bun, huge);
          if (verdict.hole === null) {
            probes.push(`${what} (${memoryRuntimeName(platform, bun)}) is held to a row: ${JSON.stringify(verdict)}`);
            continue;
          }
          const missing = [...wants, '`bun selftest.ts --memory-base`'].filter((w) => !verdict.hole?.includes(w));
          if (missing.length > 0) probes.push(`${what}: the HOLE ${JSON.stringify(verdict.hole)} does not say ${missing.map((w) => JSON.stringify(w)).join(', ')}`);
          if (memoryRowHole(base, platform, bun) !== verdict.hole) probes.push(`${what}: TY26's HOLE and TY40's differ`);
          const lines = memoryHoleLines(name, verdict.hole);
          const gutters = lines.map((line) => /^ {2}(PASS|FAIL|SKIP) {2}/.exec(line)?.[1] ?? null);
          if (gutters[0] !== 'SKIP' || gutters[1] !== null || !lines[1].startsWith('          ⚠️ HOLE: ')) probes.push(`${what}: the lines print gutters ${JSON.stringify(gutters)}: ${JSON.stringify(lines)}`);
          const row = memoryRowOf(base, platform, bun);
          const final = memoryCeiling(parentRun(huge), row, memoryRuntimeName(platform, bun));
          const child = childrenCeiling(childRun(huge), row, memoryRuntimeName(platform, bun));
          if (final.verdict !== 'no base' || final.faults.length > 0 || child.verdict !== 'no base' || child.faults.length > 0) {
            probes.push(`${what}: the ceilings after the tables read ${final.verdict} and ${child.verdict} over ${huge} MB, where they are no verdict`);
          }
          read.push(`${what} -> ${verdict.hole.slice(0, verdict.hole.indexOf(' — '))}`);
        }
        // The other side: a runtime that has its row is no HOLE.
        if (memoryRowHole(planted, PLANT, '1.4.2') !== null) probes.push(`${memoryRuntimeName(PLANT, '1.4.2')} has its row and still reads a HOLE`);
        const held = probes.length === 0;
        say(
          name,
          held,
          probeDetail(held, probes, `under ${huge} MB, each of these is a SKIP line and a HOLE line, and the ceilings after the tables no verdict: ${read.join('; ')}; a runtime with its row is no HOLE`),
          'issue #1490: on Bun 1.2.0 (then the declared minimum), TY26 and TY40 were red against a base written on 1.4.2 — a gate nobody can keep there; ' +
            'with no row for the runtime the honest verdict is that nothing was measured, which a PASS would hide and a FAIL would blame on the tree',
        );
      }

      // TY49 (c): the row is the Bun's major.minor, not its full version — 1.4.9 is held to the 1.4 row, 1.40.1 to 1.40's, 1.5.0 to none — and only the writer makes it.
      {
        const probes: string[] = [];
        const lines: MemoryBase = { spec: MEMORY_BASE_SPEC, rows: [rowAt(PLANT, '1.3.11', 300), rowAt(PLANT, '1.4.2', 1000), rowAt(PLANT, '1.40.0', 5000)] };
        for (const [bun, want] of [
          ['1.4.9', 1000],
          ['1.4.2', 1000],
          ['1.4.0-canary.3+abc', 1000],
          ['1.40.1', 5000],
          ['1.3.11', 300],
          ['1.5.0', null],
          ['1', null],
        ] as const) {
          const got = memoryRowOf(lines, PLANT, bun)?.highWater ?? null;
          if (got !== want) probes.push(`bun ${bun} selects the row holding ${String(got)} MB where the ${want === null ? 'rule is none' : `row of its line holds ${want} MB`}`);
        }
        // The writer replaces the row of the written Bun's line — a 1.4.9 run's row is the 1.4 row, not a new one — and keeps the rest, in line order.
        const rewritten = parseMemoryBase(memoryBaseText(lines, PLANT, { highWater: 1111, suites: 9, bun: '1.4.9' }));
        const shape = rewritten.rows.map((row) => `${row.bunLine}:${row.entry.highWater}:${row.entry.bun}`).join(', ');
        if (shape !== '1.3:300:1.3.11, 1.4:1111:1.4.9, 1.40:5000:1.40.0') probes.push(`a 1.4.9 run's row, written over the planted rows, reads ${shape}`);
        // The reader refuses a row whose line is not its own Bun's (typed, not written) and two rows of one line.
        const refusals: Array<[string, string, string]> = [
          ['a typed bunLine', JSON.stringify({ spec: MEMORY_BASE_SPEC, rows: [{ platform: PLANT, bunLine: '1.5', highWater: 9, suites: 1, bun: '1.4.2' }] }), 'so this row was typed'],
          ['two rows of one line', JSON.stringify({ spec: MEMORY_BASE_SPEC, rows: [1, 2].map((n) => ({ platform: PLANT, bunLine: '1.4', highWater: 9, suites: 1, bun: `1.4.${n}` })) }), `holds two rows for ${memoryRowName(PLANT, '1.4')}`],
          ['a row with no major.minor', JSON.stringify({ spec: MEMORY_BASE_SPEC, rows: [{ platform: PLANT, bunLine: '1.4', highWater: 9, suites: 1, bun: 'x' }] }), 'states no Bun version with a major.minor'],
        ];
        const refused: string[] = [];
        for (const [what, text, words] of refusals) {
          try {
            parseMemoryBase(text);
            probes.push(`${what} was read`);
          } catch (err) {
            if ((err as Error).message.includes(words)) refused.push(what);
            else probes.push(`${what} was refused as ${JSON.stringify((err as Error).message)}, not by "${words}"`);
          }
        }
        // A `/2` document, keyed by platform alone, reads as one row per entry of its own Bun's line, and the writer writes it back as `/3`.
        const v2 = JSON.stringify({ spec: MEMORY_BASE_SPEC_V2, platforms: { [PLANT]: { highWater: 1000, suites: 9, bun: '1.4.2' }, 'ty49-other': { highWater: 50, suites: 9, bun: '1.3.11' } } });
        const migrated = parseMemoryBase(v2);
        const back = parseMemoryBase(memoryBaseText(migrated, PLANT, { highWater: 1000, suites: 9, bun: '1.4.2' }));
        const migratedShape = back.rows.map((row) => `${memoryRowName(row.platform, row.bunLine)}:${row.entry.highWater}`).join(', ');
        if (back.spec !== MEMORY_BASE_SPEC || migratedShape !== `${memoryRowName(PLANT, '1.4')}:1000, ${memoryRowName('ty49-other', '1.3')}:50`) {
          probes.push(`a ${MEMORY_BASE_SPEC_V2} document reads and writes back as ${back.spec} ${migratedShape}`);
        }
        const held = probes.length === 0;
        say(
          'TY49_A_RUNS_ROW_IS_ITS_BUNS_MAJOR_MINOR_NOT_ITS_FULL_VERSION_AND_ONLY_THE_WRITER_KEYS_ONE',
          held,
          probeDetail(
            held,
            probes,
            `over rows of bun 1.3, 1.4 and 1.40: 1.4.9, 1.4.2 and a 1.4 canary select 1.4's, 1.40.1 selects 1.40's, 1.3.11 1.3's, and 1.5.0 and "1" none; ` +
              `a 1.4.9 run's write replaces the 1.4 row and keeps the rest in line order (${shape}); the reader refuses ${refused.join(', ')}; ` +
              `a ${MEMORY_BASE_SPEC_V2} document reads as rows of its entries' own lines and writes back as ${MEMORY_BASE_SPEC} (${migratedShape})`,
          ),
          'issue #1490: keyed by the full version, every patch release would be a row nobody has written and the control a SKIP on it; ' +
            'keyed by the platform alone, the declared minimum was red on the runtime; and a key typed by hand would go stale like any hand-kept table',
        );
      }
    }

    // --- TY40: each suite's children are held under that suite's own figure, and a planted child is named (#1143, #1166) --
    //
    // `TY26` reads this process; since #1129 and #1136 the heaviest work runs in
    // `--unit` children it cannot see. The live half holds each suite so far
    // that measured a child to that suite's tracked figure × `CHILDREN_MARGIN`
    // (issue #1166: one figure per suite, written only by a writer, moved only by
    // `--reset-children-base`). The plant runs the run's own path —
    // `unitValues` → `inParallel` → the driver — over `TY40`'s scratch unit
    // kind: one unit holding a stated amount beside one holding nothing, read as
    // children of the suite with the largest figure. The ceiling has to name the
    // planted unit, with its figure and its suite, by the label the suite line
    // would print.
    //
    // 🎯 The plant is sized AT the growth the rule claims to see: the heaviest
    // suite's bound plus `TY40_PLANT_OVER_MB`, the smallest whole MB over it —
    // not a margin past it. Then each tracked suite's figure is replayed through
    // `childrenCeiling` itself: a child one MB over its bound is named by suite,
    // one at its bound is not, and a suite the base holds no figure for is
    // listed as held to nothing rather than dropped.
    //
    // 🔒 The plant is sized from the BASE ENTRY alone, and bounded by
    // `TY40_PLANT_LIMIT_MB`. With no figures it does not run and the control is
    // a SKIP that says so. PR #1145 sized it off the run's own children's
    // reading, and on Linux that reading was 1,024x the truth: the plant asked
    // for hundreds of GB, `Buffer.alloc` threw, and the merge job on main died
    // of the control (issue #1143). A refused allocation and a unit that did not
    // complete are both read as the plant's fault.
    //
    // ⚠️ Their peaks are taken back out of `UNIT_PEAKS_TAKEN` once read: the
    // plant's child is deliberate, and left in it would become `run-tally`'s
    // own children's high-water — the reading the plant exists to test.
    //
    // 🔍 A reading of the plant below what the plant held is not a verdict on
    // the tree (issue #1185). The driver's figure is a resident-set high-water,
    // and under memory pressure macOS compresses the plant's pages out of the
    // resident set as it writes them: holding 1,397 MB the plant read 610–1,217
    // MB beside a sibling holding 8–16 GB, while `/usr/bin/footprint` counted
    // 1,410. Such a run did not register the plant, so whether the rule names
    // it cannot be concluded: a SKIP that states the figure held, the figure
    // read, the platform and what the unit read of its own footprint — never a
    // FAIL of the tree, never a PASS. Everything else here keeps running and
    // keeps failing. The verdict is held both ways on every run by forged
    // readings through the same judgement: one byte under what was held is that
    // SKIP, what was held is named.
    {
      const probes: string[] = [];
      let plantWords = '';
      let plantUnread: string | null = null;
      let unitWord = 'not read here: no plant child ran';
      const name = 'TY40_THE_RUNS_CHILDREN_ARE_UNDER_ITS_PLATFORMS_CHILDREN_CEILING_AND_A_PLANTED_UNIT_IS_NAMED_BY_ITS_FIGURE';
      const skipLine = (reason: string): string => `  SKIP  ${name}: ${reason}`;
      const jobs = Math.max(2, JOBS);
      const base = readMemoryBase(runnerRoot);
      // Issue #1490: this runtime's row — its platform's and its Bun line's — or the HOLE, never another runtime's figures.
      const entry = memoryRowOf(base, process.platform, Bun.version);
      const rowHole = memoryRowHole(base, process.platform, Bun.version);
      const children = entry?.children;
      const unreadV1 = base?.unreadV1?.includes(memoryRuntimeName(process.platform, Bun.version)) === true;
      const taken = UNIT_PEAKS_TAKEN.length;
      const peakOf = (label: string): UnitPeak | undefined => UNIT_PEAKS_TAKEN.slice(taken).find((p) => p.label === label);
      const suiteOf = (peaks: UnitPeak[]): SuiteRss => {
        const r: SuiteRss = { after: 0, delta: 0 };
        const c = suiteChildren(peaks);
        if (c !== undefined) r.children = c;
        return r;
      };
      // The suite with the largest figure (the first by name on a tie): the plant is read as its child.
      const heaviest =
        children === undefined
          ? undefined
          : Object.keys(children.suites)
              .sort()
              .reduce<string | undefined>((top, suite) => (top === undefined || children.suites[suite] > children.suites[top] ? suite : top), undefined);
      const boundsWords =
        children === undefined
          ? ''
          : Object.keys(children.suites)
              .sort()
              .map((suite) => `${suite} ${children.suites[suite]} → ${childrenBound(children.suites[suite])} MB`)
              .join(', ');
      if (entry === undefined || children === undefined || heaviest === undefined) {
        plantWords =
          `the plant did not run: it is sized from the ${memoryRuntimeName(process.platform, Bun.version)} row's children's figures alone, and ${MEMORY_BASE_PATH} holds none` +
          (unreadV1 ? ` it reads — its ${process.platform} entry carries a ${MEMORY_BASE_SPEC_V1} figure, one per platform, where ${MEMORY_BASE_SPEC} holds one per suite` : '');
      } else {
        const plantFigure = children.suites[heaviest];
        const ceiling = childrenBound(plantFigure);
        const plantMegabytes = ceiling + TY40_PLANT_OVER_MB;
        const plantLabel = `TY40 plant holding ${plantMegabytes} MB`;
        const besideLabel = 'TY40 beside the plant holding 0 MB';
        // The rule over every tracked figure, through `childrenCeiling` itself: one MB over a suite's bound is named by suite, its bound is not.
        const forged = (suite: string, highWater: number): Map<string, SuiteRss> => new Map([[suite, { after: 0, delta: 0, children: { highWater, unit: `forged ${suite} child` } }]]);
        for (const suite of Object.keys(children.suites).sort()) {
          const bound = childrenBound(children.suites[suite]);
          const over = childrenCeiling(forged(suite, bound + 1), entry, 'plant');
          const at = childrenCeiling(forged(suite, bound), entry, 'plant');
          if (over.verdict !== 'over' || over.faults.length !== 1 || !over.faults[0].includes(`"${suite}"`) || !over.faults[0].includes(`${bound + 1} MB`) || !over.faults[0].includes(`bound of ${bound} MB`)) {
            probes.push(`a "${suite}" child of ${bound + 1} MB, one over its bound of ${bound} MB, is not named by suite and figure: ${over.verdict} ${over.faults.join('; ')}`);
          }
          if (at.verdict !== 'held') probes.push(`a "${suite}" child at its bound of ${bound} MB reads ${at.verdict}: ${at.faults.join('; ')}`);
        }
        const unheldSuite = 'ty40-no-figure';
        const unheld = childrenCeiling(forged(unheldSuite, ceiling + 1), entry, 'plant');
        if (unheld.verdict !== 'held' || unheld.faults.length > 0 || unheld.suites.length !== 1 || unheld.suites[0].bound !== null || unheld.suites[0].suite !== unheldSuite) {
          probes.push(`a suite the base holds no figure for reads ${unheld.verdict} with ${JSON.stringify(unheld.suites)}, where it is listed with no bound and no fault`);
        }
        if (plantMegabytes > TY40_PLANT_LIMIT_MB) {
          probes.push(
            `the plant would hold ${plantMegabytes} MB (the ${process.platform} "${heaviest}" bound of ${ceiling} MB + ${TY40_PLANT_OVER_MB}), over its limit of ${TY40_PLANT_LIMIT_MB} MB, ` +
              "so it was not run — that suite's children's figure has outgrown what a plant may ask a runner for; raise the limit with its reason or lower the children",
          );
        } else {
          try {
            const values = unitValues(
              [
                { kind: 'ty40-allocate', megabytes: plantMegabytes, label: plantLabel },
                { kind: 'ty40-allocate', megabytes: 0, label: besideLabel },
              ],
              jobs,
            ) as AllocateUnitValue[];
            const refused = values.flatMap((v, k) => (v.refused === undefined ? [] : [`${k === 0 ? plantLabel : besideLabel}: ${v.refused}`]));
            const plant = peakOf(plantLabel);
            const beside = peakOf(besideLabel);
            if (refused.length > 0) {
              probes.push(`the plant could not allocate what it states — ${refused.join('; ')}`);
            } else if (plant === undefined || beside === undefined) {
              probes.push(`the driver handed back no peak for ${plant === undefined ? 'the planted unit' : 'the unit beside it'}`);
            } else {
              unitWord = plant.scale === 1 ? 'bytes' : 'KiB';
              const cleanRun = new Map([[heaviest, suiteOf([beside])], ['ty40-idle', suiteOf([])]]);
              const plantedRun = new Map([[heaviest, suiteOf([beside, plant])]]);
              const clean = childrenCeiling(cleanRun, entry, 'plant');
              const noBase = childrenCeiling(plantedRun, { highWater: entry.highWater, suites: entry.suites, bun: entry.bun }, 'plant');
              const noChildren = childrenCeiling(new Map([['ty40-idle', suiteOf([])]]), entry, 'plant');
              if (clean.verdict !== 'held') probes.push(`the unit holding nothing, held to the ${process.platform} "${heaviest}" figure, read ${clean.verdict}: ${clean.faults.join('; ')}`);
              // Issue #1185: what the plant held is what its unit reports writing (one byte per 4 KiB), never the figure it was asked for.
              const heldBytes = values[0].touched * 4096;
              const mb = (bytes: number): string => `${megabytes(bytes)} MB (${bytes} bytes)`;
              const unresidentWords = (u: UnitFootprint | undefined): string =>
                u === undefined
                  ? "the unit's own resident set after its writes was not below them, so it took no reading that counts compressed pages"
                  : u.footprintBytes !== null
                    ? `the unit's own resident set after its writes was ${mb(u.rssBytes)}, and its phys_footprint, which counts compressed and swapped pages, ${mb(u.footprintBytes)}` +
                      (u.peakBytes === null ? '' : `, peak ${mb(u.peakBytes)}`) +
                      ' (/usr/bin/footprint, read by the unit)'
                    : `the unit's own resident set after its writes was ${mb(u.rssBytes)}, and ${u.why}`;
              // The judgement on one reading of the plant: unread when its peak is below what it held, else named — or the faults saying why not.
              const judgePlant = (p: UnitPeak, value: AllocateUnitValue): { unread: string | null; named: string; faults: string[] } => {
                if (p.peakBytes < value.touched * 4096) {
                  return {
                    unread:
                      `the plant held ${mb(value.touched * 4096)} and the driver read its peak as ${mb(p.peakBytes)} through Bun.spawn's maxRSS on ${process.platform} — ` +
                      `below what it held, so the reading did not register the plant and whether a "${heaviest}" child one MB over its bound of ${ceiling} MB is named ` +
                      'cannot be concluded on this run (issue #1185, measured on macOS: under memory pressure the compressor takes written pages out of the resident set, which is all maxRSS counts); ' +
                      unresidentWords(value.unresident),
                    named: '',
                    faults: [],
                  };
                }
                const run = childrenCeiling(new Map([[heaviest, suiteOf([beside, p])]]), entry, 'plant');
                const named = run.verdict === 'over' && run.faults.length === 1 && run.faults[0].includes(`"${plantLabel}"`) && run.faults[0].includes(`"${heaviest}"`) && run.faults[0].includes(`${megabytes(p.peakBytes)} MB`);
                return {
                  unread: null,
                  named: run.faults[0] ?? 'nothing',
                  faults: named ? [] : [`the unit holding ${plantMegabytes} MB (peak ${megabytes(p.peakBytes)} MB, "${heaviest}" bound ${ceiling} MB) is not named by unit, suite and figure: ${run.verdict} ${run.faults.join('; ')}`],
                };
              };
              const real = judgePlant(plant, values[0]);
              if (heldBytes !== plantMegabytes * 1024 * 1024) probes.push(`the plant's unit reports writing ${mb(heldBytes)} where it was asked for ${plantMegabytes} MB`);
              if (real.unread === null) probes.push(...real.faults);
              else plantUnread = real.unread;
              // The verdict held both ways, through the same judgement, on every run: a peak one byte under what was held is the SKIP; a peak at it is named.
              const forgedSkip = (peakBytes: number, value: AllocateUnitValue, wants: readonly string[], what: string): string => {
                const forged = judgePlant({ ...plant, peakBytes }, value);
                const line = forged.unread === null ? null : skipLine(forged.unread);
                if (line === null || !line.startsWith(`  SKIP  ${name}: `) || !wants.every((w) => line.includes(w))) {
                  probes.push(`${what} is not the SKIP naming ${wants.map((w) => JSON.stringify(w)).join(', ')}: ${line ?? `read as ${forged.faults.length === 0 ? 'named' : forged.faults.join('; ')}`}`);
                  return '';
                }
                return line;
              };
              const plainValue: AllocateUnitValue = { megabytes: values[0].megabytes, touched: values[0].touched };
              const oneUnder = forgedSkip(heldBytes - 1, plainValue, [`held ${mb(heldBytes)}`, `as ${mb(heldBytes - 1)}`, `on ${process.platform}`], 'a peak one byte under what the plant held');
              const compressedLike: AllocateUnitValue = { ...plainValue, unresident: { rssBytes: beside.peakBytes, footprintBytes: heldBytes + beside.peakBytes, peakBytes: heldBytes + beside.peakBytes, why: '' } };
              forgedSkip(beside.peakBytes, compressedLike, [`held ${mb(heldBytes)}`, `as ${mb(beside.peakBytes)}`, `phys_footprint, which counts compressed and swapped pages, ${mb(heldBytes + beside.peakBytes)}`], 'a peak at the unit beside it with a footprint at what was held');
              const atHeld = judgePlant({ ...plant, peakBytes: heldBytes }, plainValue);
              if (atHeld.unread !== null || atHeld.faults.length > 0) probes.push(`a peak at what the plant held, ${mb(heldBytes)}, is not named: ${atHeld.unread ?? atHeld.faults.join('; ')}`);
              const footprintTable: ReadonlyArray<readonly [string, number | null, number | null]> = [
                ['    phys_footprint: 1410 MB\n    phys_footprint_peak: 1410 MB\n', 1410 * 1024 * 1024, 1410 * 1024 * 1024],
                ['    phys_footprint: 1328 KB\n    phys_footprint_peak: 1.5 GB\n', 1328 * 1024, Math.round(1.5 * 1024 * 1024 * 1024)],
                ['    phys_footprint_peak: 1410 MB\n', null, 1410 * 1024 * 1024],
                ['nothing it reads\n', null, null],
              ];
              for (const [text, footprintBytes, peakBytes] of footprintTable) {
                const got = footprintOf(text);
                if (got.footprintBytes !== footprintBytes || got.peakBytes !== peakBytes) probes.push(`footprintOf(${JSON.stringify(text)}) reads ${JSON.stringify(got)} where it is ${JSON.stringify({ footprintBytes, peakBytes })}`);
              }
              if (noBase.verdict !== 'no base' || noBase.faults.length > 0) probes.push(`an entry with no children's figures reads ${noBase.verdict}, where it is no verdict at all`);
              if (noChildren.verdict !== 'no children' || noChildren.faults.length > 0) probes.push(`a run that measured no child reads ${noChildren.verdict}, where it is no verdict at all`);
              // The line states the figure and the unit, and reads back as what was measured; one that drops them is named.
              const plantedRss = plantedRun.get(heaviest) ?? { after: 0, delta: 0 };
              const line = durationLine('ty40-planted', 2, 0.1, plantedRss);
              const read = DURATION_LINE.exec(line);
              const readBack = read === null ? null : printedMemory(read);
              if (readBack?.children?.highWater !== megabytes(plant.peakBytes) || readBack.children.unit !== plantLabel) {
                probes.push(`the suite line ${JSON.stringify(line)} reads back as ${JSON.stringify(readBack?.children ?? null)}`);
              }
              const block: SuiteBlock = { key: 'ty40-planted', ran: true, controls: 2, quiet: 0, headers: 1, fails: 0, returned: 0, names: [] };
              const dropped = durationFaults([block], new Map([['ty40-planted', 0.1]]), new Map([['ty40-planted', 0.1]]), 1, new Map([['ty40-planted', plantedRss]]), new Map([['ty40-planted', { after: 0, delta: 0 }]]));
              if (!dropped.some((fault) => fault.includes('printed no children') && fault.includes(plantLabel))) {
                probes.push(`a line that dropped the children's figure was not named: ${dropped.join('; ') || 'no fault'}`);
              }
              const kept = parseMemoryBase(memoryBaseText({ spec: MEMORY_BASE_SPEC, rows: [{ platform: 'zeta', bunLine: '1.0', entry: { highWater: 9, suites: 1, bun: '1.0.0' } }] }, 'alpha', entry));
              const keptRow = (platform: string): MemoryBaseEntry | undefined => kept.rows.find((row) => row.platform === platform)?.entry;
              if (JSON.stringify(keptRow('alpha')?.children) !== JSON.stringify(children) || keptRow('zeta')?.children !== undefined || kept.spec !== MEMORY_BASE_SPEC) {
                probes.push(`writing the children's figures for one platform did not keep them, or touched another's: ${JSON.stringify(kept)}`);
              }
              const restWords =
                "each tracked suite's child one MB over its bound is named and one at it is not, " +
                "a suite with no figure is listed as held to nothing, an entry with no children's figures and a run with no child give no verdict, " +
                "the suite line carries the unit and its figure and one that drops them is named, and writing one platform's figures keeps every other platform's";
              const sizedWords =
                `sized from the base alone at the growth the rule names (the "${heaviest}" figure ${plantFigure} MB × ${CHILDREN_MARGIN} = ${ceiling} MB, ` +
                `+ ${TY40_PLANT_OVER_MB}, under its limit of ${TY40_PLANT_LIMIT_MB} MB)`;
              plantWords =
                real.unread !== null
                  ? `${real.unread}; the plant was ${sizedWords}, and the rest of this control ran: ${restWords}`
                  : `the plant held — ${sizedWords}, the unit holding ${plantMegabytes} MB ` +
                    `beside one holding nothing (${megabytes(beside.peakBytes)} MB) peaks at ${megabytes(plant.peakBytes)} MB through the driver at --jobs ${jobs} and is named over the bound ` +
                    `of ${ceiling} MB — ${real.named} — while ${restWords}; a peak at what the plant held is named and one a byte under it is not a verdict (issue #1185) — ` +
                    `forged, it reads ${JSON.stringify(oneUnder.trim())}`;
            }
          } catch (err) {
            probes.push(`the plant's units did not complete, so the plant is at fault rather than the run: ${(err as Error).message.slice(0, 400)}`);
          } finally {
            UNIT_PEAKS_TAKEN.length = taken;
          }
        }
      }
      const scaleProbes = [
        [294748160, 294404096, 1],
        [287840, 294404096, 1024],
        [21725184, 21741568, 1],
        [1, 1e9, null],
        [0, 1e8, null],
      ] as const;
      for (const [raw, rss, want] of scaleProbes) {
        if (maxRssScale(raw, rss) !== want) probes.push(`maxRssScale(${raw}, ${rss}) reads ${String(maxRssScale(raw, rss))} where it is ${String(want)}`);
      }
      // Issue #1482: on a Bun with no `process.resourceUsage` this process's own maxRSS cannot be read, and this
      // control is a SKIP naming that rather than a pass over the rest.
      const ownUnread = PROCESS_RESOURCE_USAGE === null ? `process.resourceUsage is absent on Bun ${Bun.version}, so this process's own maxRSS unit was not read` : null;
      if (PROCESS_RESOURCE_USAGE !== null) {
        const ownRaw = PROCESS_RESOURCE_USAGE().maxRSS;
        const ownScale = maxRssScale(ownRaw, process.memoryUsage().rss);
        if (ownScale === null) probes.push(`this process's maxRSS ${ownRaw} beside its rss ${process.memoryUsage().rss} bytes reads as neither bytes nor KiB`);
      }
      // The live half: every suite so far that measured a child, under its own figure.
      const sofar = childrenCeiling(live.printedRss, entry, memoryRuntimeName(process.platform, Bun.version));
      probes.push(...sofar.faults);
      const unheldSoFar = sofar.verdict === 'held' ? sofar.suites.filter((s) => s.bound === null) : [];
      const soFarWords = (suites: readonly SuiteChildrenHeld[]): string => suites.map((s) => `"${s.suite}" ${s.highWater} MB ("${s.unit}")`).join(', ');
      const sofarSkips = sofar.verdict === 'no base' || sofar.verdict === 'no children' || unheldSoFar.length > 0;
      if (probes.length === 0 && rowHole !== null) {
        // Issue #1490: no row for this runtime — the HOLE, before any other reason this control could not conclude.
        for (const line of memoryHoleLines(name, rowHole, `${ownUnread === null ? '' : `${ownUnread}; `}${plantWords || 'no plant was read'}`)) console.log(line);
      } else if (probes.length === 0 && ownUnread !== null) {
        console.log(`  SKIP  ${name}: ${ownUnread} — a HOLE in this run, not a pass; the rest of this control ran and found nothing: ${plantWords || 'no plant was read'}`);
      } else if (probes.length === 0 && !sofarSkips && plantUnread !== null) {
        console.log(
          skipLine(
            `${plantWords}; each suite so far that measured a child is under its own bound: ${childrenHeldText(sofar.suites, process.platform) || 'none'}, ` +
              `and the whole run's are held the same way after the tables; Bun.spawn's maxRSS reads in ${unitWord} on ${process.platform}`,
          ),
        );
      } else if (probes.length === 0 && sofarSkips) {
        console.log(
          `  SKIP  ${name}: ` +
            (sofar.verdict === 'no base'
              ? `${MEMORY_BASE_PATH} holds no children's figures for ${process.platform}` +
                (unreadV1 ? ` that this selftest reads — its entry carries a ${MEMORY_BASE_SPEC_V1} figure, one per platform, where ${MEMORY_BASE_SPEC} holds one per suite (issue #1166)` : '') +
                `, so this run's children${sofar.suites.length === 0 ? '' : ` (so far ${soFarWords(sofar.suites)})`} are held to nothing — ` +
                'write them with `bun selftest.ts --memory-base` on a green one-process full run at --jobs 2 or more, or `bun selftest.ts --merge <file>… --memory-base-children [<file>]` over a green run\'s shard documents'
              : sofar.verdict === 'no children'
                ? `no suite before this one measured a child's peak (--jobs ${JOBS}${JOBS === 1 ? ': the sequential path reads none' : ''}), so the ${process.platform} children's bounds (${boundsWords}) are held over nothing`
                : `${soFarWords(unheldSoFar)} measured a child and the ${process.platform} base holds no figure for ${unheldSoFar.length === 1 ? 'that suite' : 'those suites'}, so ${unheldSoFar.length === 1 ? 'it is' : 'they are'} held to nothing ` +
                  `(held: ${childrenHeldText(sofar.suites.filter((s) => s.bound !== null), process.platform) || 'none'}) — a writer adds a suite's figure when the base holds none: ` +
                  "commit the linux one from the merge's selftest-memory-base artifact, or write darwin's with `bun selftest.ts --memory-base`") +
            `; ${plantWords}; Bun.spawn's maxRSS reads in ${unitWord} on ${process.platform}`,
        );
      } else {
        const held = probes.length === 0;
        say(
          name,
          held,
          probeDetail(
            held,
            probes,
            `the ${process.platform} base's children's figures at --jobs ${children?.jobs ?? '?'} × ${CHILDREN_MARGIN} are the bounds ${boundsWords || '?'}; ` +
              `each suite so far that measured a child is under its own: ${childrenHeldText(sofar.suites, process.platform) || 'none'}, ` +
              `and the whole run's are held the same way after the tables; ${plantWords}; Bun.spawn's maxRSS reads in ${unitWord} on ${process.platform}`,
          ),
          "issue #1143: the ceiling read one process while the heaviest work ran in --unit children it could not see (core's workers near 1 GB each), " +
            "so a unit that doubled its memory passed every control and a CI shard would die of the runner's limit with no line naming the unit; " +
            "issue #1166: one figure per platform, ratcheted to the noise's top, let a packer child grow 167 % before anything named it",
        );
      }
    }

    // --- TY42: a known child reads its known size through the driver, and a driver reporting a wrong scale is named (#1143) --
    //
    // The control that was missing when PR #1145 merged: nothing held a child
    // whose size is KNOWN, so a figure 1,024x the truth printed on Linux and
    // the only control that could have judged it was a SKIP there. A `bun -e`
    // child that allocates and touches 256 MiB runs through the real path —
    // `inParallel`, the driver, its calibration child, the normalisation — and
    // its peak has to read inside [256 MiB, 1 GiB) on every platform: never
    // below what it touched, and under four times it, which no `bun -e` load
    // reaches (darwin, measured: 294,535,168 bytes). The plants are drivers
    // that report the unit's figure ×1,024 and ÷1,024 — the two ways a scale
    // read through the wrong API goes wrong — each read by name with the
    // figure, and a calibration that reads neither unit leaves the peak
    // unread rather than guessed. No base is read, so it runs everywhere.
    {
      const probes: string[] = [];
      const mib = 1024 * 1024;
      const low = 256 * mib;
      const high = 1024 * mib;
      const known = 'TY42 child holding 256 MiB';
      const idle = 'TY42 child holding nothing';
      const hold = (n: number): string =>
        `const b = Buffer.alloc(${n} * 1024 * 1024); let t = 0; for (let i = 0; i < b.length; i += 4096) { b[i] = 1; t += b[i]; } if (t !== Math.ceil(b.length / 4096)) process.exit(3);`;
      const units: ParallelUnit[] = [
        { argv: [process.execPath, '-e', hold(256)], cwd: runnerRoot, label: known },
        { argv: [process.execPath, '-e', hold(0)], cwd: runnerRoot, label: idle },
      ];
      const figure = (bytes: number): string => `${bytes} bytes (${(bytes / mib).toFixed(1)} MiB)`;
      // What the known child read, or `null` when it read inside the window.
      const knownFault = (results: readonly UnitResult[], driver: string): string | null => {
        const r = results[0];
        if (r === undefined) return `${driver}: no result for "${known}"`;
        if (r.status !== 0) return `${driver}: "${known}" exited ${String(r.status)}: ${r.stderr.trim().slice(0, 200)}`;
        if (r.peakBytes === null) return `${driver}: "${known}" read no peak (scale ${String(r.scale)})`;
        if (r.peakBytes < low || r.peakBytes >= high) return `${driver}: "${known}" read ${figure(r.peakBytes)} at scale ${String(r.scale)}, outside [256 MiB, 1 GiB)`;
        return null;
      };
      const planted = (from: string, to: string): string => {
        const source = UNIT_DRIVER.split(from).join(to);
        if (source === UNIT_DRIVER) probes.push(`the plant replacing ${JSON.stringify(from)} changed nothing in the driver, so it plants nothing`);
        return source;
      };
      const unitRead = 'maxRss: usage === undefined ? null : Number(usage.maxRSS)';
      const calibrationRead = 'maxRss: child.exitCode === 0 && usage !== undefined ? Number(usage.maxRSS) : null';
      const taken = UNIT_PEAKS_TAKEN.length;
      let realWords = '';
      const plantWords: string[] = [];
      try {
        const real = inParallel(units, Math.max(2, JOBS));
        const realFault = knownFault(real, 'the driver');
        if (realFault !== null) probes.push(realFault);
        const r = real[0];
        const c = r?.calibration ?? null;
        if (c === null) probes.push('the driver handed back no calibration');
        if (real[1]?.status !== 0) probes.push(`"${idle}" exited ${String(real[1]?.status)}`);
        realWords =
          `"${known}" read ${r?.peakBytes === null || r?.peakBytes === undefined ? 'nothing' : figure(r.peakBytes)} at scale ${String(r?.scale)} through the driver, ` +
          `its calibration child holding ${c?.bytes ?? '?'} bytes reported maxRSS ${String(c?.maxRss ?? '?')} in ${c === null ? '?' : c.ms.toFixed(1)} ms`;
        for (const [name, to] of [
          ['×1,024', `${unitRead} * 1024`],
          ['÷1,024', `${unitRead} / 1024`],
        ] as const) {
          const fault = knownFault(inParallel(units, 2, planted(unitRead, to)), `the driver reporting ${name}`);
          if (fault === null || !fault.includes(`"${known}"`) || !fault.includes(' bytes (')) {
            probes.push(`the driver reporting the unit's figure ${name} was not read by name and figure: ${fault ?? 'it read inside the window'}`);
          } else {
            plantWords.push(fault);
          }
        }
        const unread = inParallel(units, 2, planted(calibrationRead, `${calibrationRead.replace(' : null', ' * 64 : null')}`));
        const unreadFault = knownFault(unread, 'the driver whose calibration reads 64x');
        if (unread.some((u) => u.peakBytes !== null || u.scale !== null) || unreadFault === null || !unreadFault.includes('read no peak')) {
          probes.push(`a calibration reading neither unit was not left unread: ${unread.map((u) => `peak ${String(u.peakBytes)} scale ${String(u.scale)}`).join(', ')}`);
        } else {
          plantWords.push(unreadFault);
        }
      } catch (err) {
        probes.push(`the known child's batch did not complete: ${(err as Error).message.slice(0, 400)}`);
      } finally {
        UNIT_PEAKS_TAKEN.length = taken;
      }
      const table: ReadonlyArray<readonly [UnitCalibration | undefined, 1 | 1024 | null]> = [
        [{ bytes: CALIBRATION_BYTES, maxRss: 93175808, exit: 0, ms: 0 }, 1],
        [{ bytes: CALIBRATION_BYTES, maxRss: 90992, exit: 0, ms: 0 }, 1024],
        [{ bytes: CALIBRATION_BYTES, maxRss: CALIBRATION_BYTES / 2, exit: 0, ms: 0 }, null],
        [{ bytes: CALIBRATION_BYTES, maxRss: CALIBRATION_BYTES * 64, exit: 0, ms: 0 }, null],
        [{ bytes: CALIBRATION_BYTES, maxRss: 1, exit: 0, ms: 0 }, null],
        [{ bytes: CALIBRATION_BYTES, maxRss: null, exit: 3, ms: 0 }, null],
        [undefined, null],
      ];
      for (const [calibration, want] of table) {
        const got = spawnMaxRssScale(calibration).scale;
        if (got !== want) probes.push(`spawnMaxRssScale(${JSON.stringify(calibration ?? null)}) reads ${String(got)} where it is ${String(want)}`);
      }
      const held = probes.length === 0;
      say(
        'TY42_A_KNOWN_256_MIB_CHILD_READS_INSIDE_256_MIB_TO_1_GIB_AND_A_DRIVER_REPORTING_A_WRONG_SCALE_IS_NAMED_BY_ITS_FIGURE',
        held,
        probeDetail(held, probes, `${realWords}; planted — ${plantWords.join('; ')}; the calibration's windows read bytes, KiB and the five readings that are neither`),
        "issue #1143: PR #1145 read a child's maxRSS scale off the driver's own Node reading (KiB on Linux) and applied it to Bun.spawn's (bytes there), " +
          'so CI printed core children high-water 736924 MB, and the one control that could judge it was a SKIP — this one needs no base and runs everywhere',
      );
    }
  }

  // --- TY27–TY31: the run as n shards whose merge is the verdict (#1116) ----
  //
  // Driven through real tallies with `console.log` routed into them, the way
  // `main` routes it, over a miniature of six suites: five that each leave one
  // entry in a run state and print one case, and `omega`, which reads the whole
  // run — the state every suite before it left — and so is the merge's. Each
  // shard's document is the one `shardDocument` writes, and the merge replays
  // them through the same `RunTally.of` the live merge does.
  {
    const KEYS = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'omega'];
    const SOURCE = 'miniature-source';
    const miniature = (opts: { shard?: ShardSpec; given?: GivenDocument[]; failing?: string; plan?: ReadonlyMap<string, number> }): { tally: RunTally; lines: string[]; called: string[]; refusal: string | null } => {
      const tally = new RunTally(null);
      tally.timed = true;
      if (opts.plan !== undefined) tally.plan = opts.plan;
      const left: string[] = [];
      tally.states = [
        {
          name: 'left',
          mark: () => left.length,
          since: (mark) => left.slice(mark as number),
          apply: (share) => void left.push(...(share as string[])),
        },
      ];
      if (opts.shard !== undefined) tally.shard = opts.shard;
      if (opts.given !== undefined) {
        tally.replay = new MergeReplay(opts.given);
        for (const doc of tally.replay.docs) tally.absorbOutside(doc.outside);
      }
      const lines: string[] = [];
      const called: string[] = [];
      let refusal: string | null = null;
      const real = console.log;
      console.log = (...args: unknown[]): void => {
        const line = args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' ');
        lines.push(line);
        tally.observe(line);
      };
      try {
        for (const key of KEYS) {
          tally.of(
            key,
            () => {
              called.push(key);
              console.log(`\n── ${key} ──`);
              if (key === 'omega') {
                return reportCase('PROBE_omega', left.join() === KEYS.slice(0, 5).join(), `the run left [${left.join(', ')}]`, 'an origin line');
              }
              left.push(key);
              return reportCase(`PROBE_${key}`, key !== opts.failing, `a detail line for ${key}`, 'an origin line');
            },
            { whole: key === 'omega' },
          );
        }
      } catch (err) {
        if (!(err instanceof MergeRefusal)) throw err;
        refusal = err.message;
      } finally {
        console.log = real;
      }
      return { tally, lines, called, refusal };
    };
    /** What a run ends on, with every figure off a clock or the allocator masked: the floor, the counts, the verdict. */
    const end = (t: RunTally): string[] => {
      const wall = performance.now() / 1000;
      const verdict = shardVerdict(t);
      return [
        ...tallyFaults(t.everyBlock, t.gutter, t.total, t.parts).map((f) => `floor: ${f}`),
        ...originDurationFaults(t, wall).map((f) => `floor: ${f}`),
        ...(t.replay === null ? [] : replayFaults(t.replay).map((f) => `floor: ${f}`)),
        `blocks: ${JSON.stringify(t.blocks)}`,
        `counts: ${t.blocks.map((block) => `${block.key}=${t.countOf(block.key)}`).join(' ')}`,
        `gutter: ${JSON.stringify([...t.gutter].sort())} over ${t.total} case line(s)`,
        `timed: ${[...t.seconds.keys()].join(' ')}; printed: ${[...t.printedSeconds.keys()].join(' ')}`,
        `verdict: ${verdict === null ? (t.failures > 0 ? 1 : 0) : verdict.code}`,
      ];
    };
    const document = (run: { tally: RunTally }, spec: ShardSpec, file = `shard-${spec.i}.json`, source = SOURCE): GivenDocument => {
      const verdict = shardVerdict(run.tally);
      const doc = shardDocument(run.tally, spec, source, performance.now() / 1000, 0, [], verdict?.code ?? 0);
      return { file, doc: JSON.parse(JSON.stringify(doc)) as ShardDocument };
    };
    const shardsOf = (n: number, failing?: string, plan?: ReadonlyMap<string, number>): GivenDocument[] =>
      Array.from({ length: n }, (_, k) => document(miniature({ shard: { i: k + 1, n }, failing, plan }), { i: k + 1, n }));
    const one = miniature({});
    const oneEnd = end(one.tally);
    const omegaLine = (lines: readonly string[]): string => lines.find((line) => line.includes('PROBE_omega')) ?? 'no omega line';

    // --- TY27: a shard runs exactly its own indices and exits 2 when green ----
    {
      const probes: string[] = [];
      const n = 3;
      for (let i = 1; i <= n; i++) {
        const run = miniature({ shard: { i, n } });
        const own = KEYS.filter((key, index) => key !== 'omega' && index % n === i - 1);
        if (run.called.join() !== own.join()) probes.push(`shard ${i}/${n} called [${run.called.join(', ')}] where its indices are [${own.join(', ')}]`);
        for (const key of KEYS.filter((k) => !own.includes(k))) {
          if (!run.lines.some((line) => line.startsWith(`  SKIP  ${key}: not run — --shard`))) probes.push(`shard ${i}/${n} printed no "SKIP  ${key}: not run — --shard" line`);
        }
        const floor = end(run.tally).filter((line) => line.startsWith('floor: '));
        if (floor.length > 0) probes.push(`shard ${i}/${n}'s floor faulted: ${floor.join('; ')}`);
        const verdict = shardVerdict(run.tally);
        if (verdict?.code !== 2 || !verdict.lines[verdict.lines.length - 1].includes(`SHARD ${i}/${n} — not a verdict`)) {
          probes.push(`shard ${i}/${n} would end with exit ${verdict?.code ?? 'none'} on ${verdict?.lines.join(' | ') ?? 'nothing'}`);
        }
        if (!run.tally.leftToMerge.includes('omega') || run.called.includes('omega')) probes.push(`shard ${i}/${n} did not leave omega, the whole-run reader, to the merge`);
      }
      const refused = ['0/3', '4/3', '1/0', '1.5/3', '+1/3', '1/3/2', ' 1/3', '', '3'];
      for (const value of refused) if (typeof parseShardSpec(value) !== 'string') probes.push(`--shard ${JSON.stringify(value)} was accepted`);
      const accepted = parseShardSpec('3/3');
      if (typeof accepted === 'string' || accepted.i !== 3 || accepted.n !== 3) probes.push(`--shard 3/3 was refused: ${String(accepted)}`);
      const held = probes.length === 0;
      say(
        'TY27_A_SHARD_RUNS_EXACTLY_ITS_OWN_REGISTRATION_INDICES_LEAVES_THE_WHOLE_RUN_READERS_TO_THE_MERGE_AND_EXITS_2_WHEN_GREEN',
        held,
        probeDetail(
          held,
          probes,
          `over [${KEYS.join(', ')}] each of 3 shards called exactly the suites whose index is i − 1 modulo 3, printed one SKIP for every other ` +
            `suite and for omega, which reads the whole run, kept a clean floor and ends with exit 2 on a line saying it is one shard; ` +
            `--shard refuses ${refused.map((v) => JSON.stringify(v)).join(', ')} by name and accepts "3/3"`,
        ),
        'issue #1116: a shard is a true statement about its suites and none about the tree, so it ends like --only; and a suite ' +
          "that reads every earlier suite's state would read a shard's share of it and print a verdict about part of the run",
      );
    }

    // --- TY28: the merge of 1 shard and of 3 is the one-process run ----------
    {
      const probes: string[] = [];
      for (const n of [1, 3]) {
        const given = shardsOf(n);
        const refusals = mergeRefusals(given, SOURCE);
        if (refusals.length > 0) {
          probes.push(`n = ${n}: the merge refused its own shards: ${refusals.join('; ')}`);
          continue;
        }
        const merged = miniature({ given });
        if (merged.refusal !== null) probes.push(`n = ${n}: the replay refused: ${merged.refusal}`);
        const mergedEnd = end(merged.tally);
        oneEnd.forEach((line, k) => {
          if (mergedEnd[k] !== line) probes.push(`n = ${n}: line ${k + 1} of the end reads ${JSON.stringify(mergedEnd[k] ?? null)} where the one-process run's reads ${JSON.stringify(line)}`);
        });
        if (mergedEnd.length !== oneEnd.length) probes.push(`n = ${n}: the end is ${mergedEnd.length} line(s) and the one-process run's ${oneEnd.length}`);
        if (merged.called.join() !== 'omega') probes.push(`n = ${n}: the merge called [${merged.called.join(', ')}] where it calls only omega`);
        if (omegaLine(merged.lines) !== omegaLine(one.lines)) probes.push(`n = ${n}: omega read ${omegaLine(merged.lines)} where one process reads ${omegaLine(one.lines)}`);
      }
      const held = probes.length === 0;
      say(
        'TY28_THE_MERGE_OF_ONE_SHARD_AND_OF_THREE_ENDS_LINE_FOR_LINE_AS_THE_ONE_PROCESS_RUN',
        held,
        probeDetail(
          held,
          probes,
          `the merges of n = 1 and n = 3 documents end on the ${oneEnd.length} line(s) the one-process run ends on — the floor, every block, ` +
            "every count, the gutter, which suites were timed and printed, and the verdict — with the clock's figures the only " +
            `difference, and omega, run by the merge after every shard's share of the run state, reads ${omegaLine(one.lines).trim()}`,
        ),
        'issue #1116: the merge is the verdict only if it is the one-process run read off n processes, so the floor and the summary ' +
          'are that run\'s own code over the replayed numbers rather than a second summary kept in step with it',
      );
    }

    // --- TY29: a merge missing a shard, or given one twice, is refused -------
    {
      const three = shardsOf(3);
      const otherList = (): GivenDocument[] => {
        const forged = shardsOf(3);
        forged[1] = { ...forged[1], doc: { ...forged[1].doc, registered: forged[1].doc.registered.map((key) => (key === 'gamma' ? 'gamma2' : key)) } };
        return forged;
      };
      const cases: Array<[string, GivenDocument[], string]> = [
        ['shard 2 of 3 missing', [three[0], three[2]], 'shard 2/3 is missing'],
        ['shard 1 given twice', [three[0], { ...three[0], file: 'copy.json' }, three[1], three[2]], 'shard 1/3 was given 2 times'],
        ['a shard of another count', [three[0], three[1], shardsOf(4)[2]], 'different counts'],
        ['another registration list', otherList(), 'first differ at registration index 2'],
        ['another selftest.ts', [three[0], { ...three[1], doc: { ...three[1].doc, source: 'another-source' } }, three[2]], 'sha256'],
      ];
      const probes: string[] = [];
      const read: string[] = [];
      for (const [what, given, words] of cases) {
        const refusals = mergeRefusals(given, SOURCE);
        if (!refusals.some((r) => r.includes(words))) probes.push(`${what}: refused as [${refusals.join('; ') || 'nothing'}], not by "${words}"`);
        else read.push(`${what} -> ${refusals.find((r) => r.includes(words))}`);
      }
      if (mergeRefusals(three, SOURCE).length > 0) probes.push(`the three shards themselves were refused: ${mergeRefusals(three, SOURCE).join('; ')}`);
      const held = probes.length === 0;
      say(
        'TY29_A_MERGE_MISSING_A_SHARD_GIVEN_ONE_TWICE_OR_MIXING_RUNS_IS_REFUSED_BY_NAME',
        held,
        probeDetail(held, probes, `${read.join('; ')}; the three shards of one run are accepted`),
        "issue #1116: a merge is the verdict only over one run's shards each once — a missing shard is suites measured by nothing, a " +
          'duplicate counts its suites twice, and shards of two runs or two trees are two verdicts added together',
      );
    }

    // --- TY30: a merge of a red shard is red ---------------------------------
    {
      const given = shardsOf(3, 'beta');
      const merged = miniature({ given });
      const mergedEnd = end(merged.tally);
      const red = given[1].doc;
      const probes = [
        ...(red.exit === 1 ? [] : [`the shard that ran beta wrote exit ${red.exit}, not 1`]),
        ...(red.run.some((r) => r.failLines.some((line) => line.startsWith('  FAIL  PROBE_beta'))) ? [] : ["the shard's document does not carry beta's FAIL line"]),
        ...(mergeRefusals(given, SOURCE).length === 0 ? [] : [`a red shard was refused rather than merged: ${mergeRefusals(given, SOURCE).join('; ')}`]),
        ...(merged.tally.failures === 1 ? [] : [`the merge counts ${merged.tally.failures} failure(s), not 1`]),
        ...(mergedEnd.includes('verdict: 1') ? [] : [`the merge ends on ${mergedEnd[mergedEnd.length - 1]}, not a red verdict`]),
        ...(mergedEnd.some((line) => line.startsWith('floor: ')) ? [`the merge's floor faulted on a red shard: ${mergedEnd.filter((l) => l.startsWith('floor: ')).join('; ')}`] : []),
      ];
      // The exit a shard wrote is held to its own record: a document claiming green over a failure is named.
      const forged = shardsOf(3, 'beta');
      forged[1] = { ...forged[1], doc: { ...forged[1].doc, exit: 2 } };
      const forgedFaults = replayFaults(new MergeReplay(forged));
      if (!forgedFaults.some((f) => f.includes('shard 2/3 exited 2') && f.includes('says 1'))) probes.push(`a red shard whose document says exit 2 is not named: ${forgedFaults.join('; ') || 'nothing'}`);
      const held = probes.length === 0;
      say(
        'TY30_A_MERGE_OF_A_RED_SHARD_IS_RED_AND_NAMES_ITS_FAIL_LINE',
        held,
        probeDetail(
          held,
          probes,
          `with PROBE_beta failing in shard 2/3 the shard wrote exit 1 and beta's FAIL line, the merge counts 1 failure and ends red with a ` +
            `clean floor, and the same document forged to exit 2 is named: ${forgedFaults[0] ?? 'nothing'}`,
        ),
        'issue #1116: a red found in one shard is a red in the whole, and the merge is where CI reads it, so it has to reach the merge ' +
          'by name rather than as a shard job somebody has to open',
      );
    }

    // --- TY31: a merge with a suite unrun is refused, and the plant is read ---
    {
      const unrun = (): GivenDocument[] => {
        const forged = shardsOf(3);
        const owner = forged[1].doc;
        // The plant: shard 2 writes beta as another shard's rather than running it — what a shard that skipped in silence writes.
        forged[1] = { ...forged[1], doc: { ...owner, run: owner.run.filter((r) => r.block.key !== 'beta'), others: [...owner.others, 'beta'] } };
        return forged;
      };
      const leftToMerge = (): GivenDocument[] =>
        shardsOf(3).map((g) => ({
          ...g,
          doc: { ...g.doc, run: g.doc.run.filter((r) => r.block.key !== 'beta'), others: g.doc.others.filter((key) => key !== 'beta'), merge: [...g.doc.merge, 'beta'] },
        }));
      const plantRefusals = mergeRefusals(unrun(), SOURCE);
      // Past the documents' check — the plant a merge with that clause taken out would let through — the replay itself refuses.
      const replayed = miniature({ given: unrun() });
      const mergedPlant = mergeRefusals(leftToMerge(), SOURCE);
      const claimed = miniature({ given: leftToMerge() });
      const probes = [
        ...(plantRefusals.some((r) => r.includes('"beta" (registration index 1) was run by no shard')) ? [] : [`a shard that left beta unrun was refused as [${plantRefusals.join('; ') || 'nothing'}]`]),
        ...(replayed.refusal?.includes('"beta"') === true ? [] : [`replayed past that check, beta's absence was not refused: ${replayed.refusal ?? 'the replay ran to its end'}`]),
        ...(mergedPlant.length === 0 ? [] : [`documents agreeing that the merge runs beta were refused before the replay: ${mergedPlant.join('; ')}`]),
        ...(claimed.refusal?.includes('"beta" was left to the merge by the shards') === true ? [] : [`documents leaving beta to a merge that registers it as a shard's were not refused: ${claimed.refusal ?? 'the replay ran to its end'}`]),
      ];
      const held = probes.length === 0;
      say(
        'TY31_A_MERGE_WITH_A_SUITE_NO_SHARD_RAN_IS_REFUSED_BY_NAME_AND_THE_PLANT_IS_READ_PAST_THE_DOCUMENT_CHECK',
        held,
        probeDetail(
          held,
          probes,
          `a shard that writes beta as another shard's is refused — ${plantRefusals[0] ?? 'nothing'} — and replayed past that check the ` +
            `replay refuses it too — ${replayed.refusal ?? 'nothing'} — while documents that all leave beta to the merge pass the document ` +
            `check and are refused by the merge that registers beta as a shard's — ${claimed.refusal ?? 'nothing'}`,
        ),
        "issue #1116: nothing in the one-process floor counts the registration list, because one process has a block for every suite " +
          'by construction; a merge does not, so a suite no shard ran would leave the summary short with every figure still derived',
      );
    }

    // --- TY41: the merge writes each suite's children's figure off the documents it read, and a red merge writes nothing (#1144, #1166) --
    //
    // `--memory-base-children` writes what `mergedChildrenBase` hands back, after
    // `main`'s every exit. The miniature's shards carry forged children's peaks
    // in their records — the field a live shard's `rss` carries — and the run's
    // figures have to be each suite's largest over the documents; the written
    // ones every tracked figure kept and the other suites' added (issue #1166;
    // `TY43` holds the writer's every case), at the `--jobs` they state, with
    // the entry's parent half and every other platform as the base held them.
    // The plant is a red shard: the same documents with `beta` failing, and the
    // same forged to claim exit 2 over the failure (`TY30`'s forgery).
    {
      const PLATFORM = 'zeta';
      const PEAKS: Record<string, SuiteChildren> = {
        alpha: { highWater: 300, unit: 'unit a' },
        beta: { highWater: 700, unit: 'unit b' },
        gamma: { highWater: 500, unit: 'unit c' },
        delta: { highWater: 650, unit: 'unit d' },
      };
      const forge = (given: GivenDocument[], peaks: Record<string, SuiteChildren>, jobsOf: (i: number) => number = () => 2, platform = PLATFORM): GivenDocument[] =>
        given.map((g) => ({
          ...g,
          doc: {
            ...g.doc,
            platform,
            jobs: jobsOf(g.doc.shard.i),
            run: g.doc.run.map((r) => (peaks[r.block.key] === undefined ? r : { ...r, rss: { ...r.rss, children: peaks[r.block.key] } })),
          },
        }));
      // Issue #1490: the row is this Bun's line's, as the shards' documents state it; `other` is another platform's.
      const entry: MemoryBaseEntry = { highWater: 2000, suites: 6, bun: Bun.version, children: { jobs: 2, suites: { beta: 100 } } };
      const other: MemoryBaseEntry = { highWater: 9, suites: 1, bun: '1.0.0' };
      const rowOf = (platform: string, e: MemoryBaseEntry): MemoryBaseRow => ({ platform, bunLine: bunLineOf(e.bun) ?? e.bun, entry: e });
      const base: MemoryBase = { spec: MEMORY_BASE_SPEC, rows: [rowOf(PLATFORM, entry), rowOf('eta', other)] };
      const otherLine: MemoryBaseEntry = { ...entry, bun: '0.9.0' };
      const write = (given: GivenDocument[], over: MemoryBase | null = base, platform = PLATFORM): ChildrenBaseWrite | string => {
        const merged = miniature({ given });
        if (merged.tally.replay === null) return 'the miniature replayed nothing';
        return mergedChildrenBase(merged.tally, merged.tally.replay, over, platform, 2);
      };
      const probes: string[] = [];
      // The positive control: the write is each suite's max over the documents, read off them here independently.
      const given = forge(shardsOf(3), PEAKS);
      const docFigures: Record<string, number> = {};
      for (const g of given) {
        for (const r of g.doc.run) {
          if (r.rss.children !== undefined) docFigures[r.block.key] = Math.max(docFigures[r.block.key] ?? 0, r.rss.children.highWater);
        }
      }
      const docMax = Math.max(...Object.values(docFigures));
      const tracked = entry.children?.suites ?? {};
      const green = write(given);
      let greenWords = 'nothing';
      if (typeof green === 'string') probes.push(`a green merge of three shards was refused: ${green}`);
      else {
        const parsed = parseMemoryBase(green.text);
        const got = memoryRowOf(parsed, PLATFORM, Bun.version);
        // Issue #1166: the run's figures are each suite's largest over the documents; the written ones every tracked figure kept and the rest added.
        const want = JSON.stringify({ jobs: 2, suites: sortedFigures({ ...docFigures, ...tracked }) });
        if (JSON.stringify(sortedFigures(green.run)) !== JSON.stringify(sortedFigures(docFigures))) {
          probes.push(`the merge read this run's children's figures as ${JSON.stringify(green.run)} where each suite's largest over the documents is ${JSON.stringify(docFigures)}`);
        }
        if (JSON.stringify(got?.children ?? null) !== want) {
          probes.push(`the merge wrote children ${JSON.stringify(got?.children ?? null)} where the tracked ${JSON.stringify(tracked)} kept over the documents' ${JSON.stringify(docFigures)} is ${want}`);
        }
        if (got?.highWater !== entry.highWater || got.suites !== entry.suites || got.bun !== entry.bun) {
          probes.push(`the merge moved the parent's half: ${JSON.stringify(got)} where the base held ${JSON.stringify(entry)}`);
        }
        const eta = memoryRowOf(parsed, 'eta', other.bun);
        if (JSON.stringify(eta) !== JSON.stringify(other) || parsed.rows.length !== 2) probes.push(`the merge moved another platform's row: ${JSON.stringify(parsed.rows)}`);
        if (!green.from.includes('"unit b"') || !green.from.includes('shard 2/3')) probes.push(`the write names its child as ${green.from}, not "unit b" in shard 2/3`);
        greenWords = `children ${childrenFiguresText(got?.children?.suites ?? {})} at --jobs ${got?.children?.jobs} (${green.said}), the run's largest child ${green.from}, the parent's ${got?.highWater} MB kept`;
      }
      // A shard that measured no child may have run at another --jobs: only the processes whose children entered the figure must agree.
      const quiet = write(forge(shardsOf(3), { alpha: PEAKS.alpha, beta: PEAKS.beta }, (i) => (i === 3 ? 4 : 2)));
      if (typeof quiet === 'string') probes.push(`a shard that measured no child, at another --jobs, refused the write: ${quiet}`);
      // The plant and every refusal: each must write nothing, by name.
      const forgedExit = forge(shardsOf(3, 'beta'), PEAKS);
      forgedExit[1] = { ...forgedExit[1], doc: { ...forgedExit[1].doc, exit: 2 } };
      const refusals: Array<[string, ChildrenBaseWrite | string, string]> = [
        ['a red shard (beta failing in shard 2/3)', write(forge(shardsOf(3, 'beta'), PEAKS)), 'the merged run is red — 1 failure(s)'],
        ['the red shard forged to exit 2', write(forgedExit), 'shard 2/3 exited 2'],
        ['shards at two --jobs', write(forge(shardsOf(3), PEAKS, (i) => (i === 3 ? 4 : 2))), 'shard 3/3 at 4'],
        ['a platform with no row', write(given, { spec: MEMORY_BASE_SPEC, rows: [rowOf('eta', other)] }), `holds no ${memoryRuntimeName(PLATFORM, Bun.version)} row`],
        ['a row of another Bun line only (issue #1490)', write(given, { spec: MEMORY_BASE_SPEC, rows: [rowOf(PLATFORM, otherLine), rowOf('eta', other)] }), `holds no ${memoryRuntimeName(PLATFORM, Bun.version)} row`],
        ['shards of another platform', write(given, base, 'eta'), `shard 1/3 ran on ${memoryRuntimeName(PLATFORM, Bun.version)}`],
        [
          'shards of another Bun line (issue #1490)',
          write(given.map((g, i) => (i === 0 ? { ...g, doc: { ...g.doc, bun: '0.9.0' } } : g))),
          `shard 1/3 ran on ${memoryRuntimeName(PLATFORM, '0.9.0')}`,
        ],
        ['no child measured', write(forge(shardsOf(3), {})), "measured a child's peak"],
      ];
      const read: string[] = [];
      for (const [what, got, words] of refusals) {
        if (typeof got !== 'string') probes.push(`${what}: the merge wrote children ${JSON.stringify(got.entry.children)} rather than nothing`);
        else if (!got.includes(words) || !got.includes('so nothing is written')) probes.push(`${what}: refused as ${JSON.stringify(got)}, not by "${words}"`);
        else read.push(`${what} -> ${got}`);
      }
      // The doors, before any suite: the flag without --merge, given twice, and --memory-base under --merge pointing at it.
      const NO_SUITE = 'ty41-no-such-suite';
      const doors: string[] = [];
      for (const [how, args, words] of [
        ['no --merge', ['--only', NO_SUITE, '--memory-base-children', 'x.json'], 'selftest: --memory-base-children writes the children\'s half of the memory base off a merged run\'s shard documents; it needs --merge'],
        ['given twice', ['--merge', 'ty41-absent.json', '--memory-base-children', 'a.json', '--memory-base-children', 'b.json'], 'selftest: --memory-base-children was given twice'],
        ['--memory-base under --merge', ['--merge', 'ty41-absent.json', '--memory-base'], "selftest: --merge reads the shards' documents and cannot be given with --memory-base — a merge writes only the children's half of the memory base, with --memory-base-children"],
      ] as const) {
        const run = spawnSync(process.execPath, ['selftest.ts', ...args], { cwd: runnerRoot, encoding: 'utf8', env: { ...process.env, RIGC_JOBS: '', RIGC_SHARD: '', RIGC_TALLY_OUT: '' } });
        const said = run.stderr.trim().split('\n')[0] ?? '';
        if (run.status !== 2 || !said.startsWith(words) || run.stdout.includes('──')) {
          probes.push(`${how}: exit ${String(run.status)} saying ${JSON.stringify(said.slice(0, 200))}${run.stdout.includes('──') ? ', after walking the registry' : ''}`);
        } else doors.push(`${how} -> exit 2`);
      }
      const held = probes.length === 0;
      say(
        'TY41_THE_MERGE_WRITES_EACH_SUITES_CHILDREN_FIGURE_AS_ITS_MAX_OVER_THE_DOCUMENTS_KEEPING_EVERY_TRACKED_ONE_AND_A_RED_MERGE_WRITES_NOTHING',
        held,
        probeDetail(
          held,
          probes,
          `over three shards carrying forged children's peaks the merge wrote ${greenWords}, the documents' figures being ${childrenFiguresText(docFigures)} (largest ${docMax} MB) and the tracked ${childrenFiguresText(tracked)}; ` +
            `a shard with no child at another --jobs does not refuse it; and each of these writes nothing: ${read.join('; ')}; at the door: ${doors.join(', ')}`,
        ),
        "issue #1144: CI runs the full selftest only as shards and a merge, and the merge refused --memory-base, so Linux's children's figure " +
          "had no writer and TY40 read SKIP on every CI run; a child's peak is its own process's, so the max over the shards is the run's",
      );
    }

    // --- TY43: a writer keeps every tracked children's figure, and moving one is a spelling of its own (#1151, #1166) --
    //
    // Both writers hand their figures to `writtenChildren`; the clauses below are
    // one reading of it, run over the real function and over two plants — the
    // ratchet of #1151 (it raises a tracked figure on a higher reading, which is
    // how noise moved the linux figure three times in a day) and the writer
    // before #1151 (it writes the run's figures, lower or not) — so every clause
    // has been seen to fire. The figures are forged: `core` 587 and `packer`
    // 389 MB at --jobs 4 are the linux figures as tracked, 650/380 and 506/300
    // readings above and below them, `run-tally` 23 MB a suite the base lacks.
    // Then the merge's own write over the miniature's documents, and the doors.
    {
      type Writer = (tracked: ChildrenFigures | undefined, run: Readonly<Record<string, number>>, jobs: number, reset: boolean) => ChildrenWrite | string;
      const TRACKED: ChildrenFigures = { jobs: 4, suites: { core: 587, packer: 389 } };
      const HIGHER = { core: 650, packer: 380 };
      const LOWER = { core: 506, packer: 300 };
      const clauses = (writer: Writer): string[] => {
        const out: string[] = [];
        const expect = (what: string, got: ChildrenWrite | string, children: ChildrenFigures | undefined, words: string): void => {
          if (typeof got === 'string') out.push(`${what}: refused as ${JSON.stringify(got)} rather than written`);
          else if (JSON.stringify(got.children) !== JSON.stringify(children) || !got.said.startsWith(words)) {
            out.push(`${what}: wrote ${JSON.stringify(got.children ?? null)} saying ${JSON.stringify(got.said)}, where ${JSON.stringify(children ?? null)} saying "${words}…" is the rule`);
          }
        };
        expect('a higher reading without --reset-children-base', writer(TRACKED, HIGHER, 4, false), TRACKED, 'kept core 587 MB (this run 650 MB), packer 389 MB (this run 380 MB) at --jobs 4');
        expect('a lower reading without --reset-children-base', writer(TRACKED, LOWER, 4, false), TRACKED, 'kept core 587 MB (this run 506 MB), packer 389 MB (this run 300 MB) at --jobs 4');
        expect('a suite the base holds no figure for', writer(TRACKED, { ...HIGHER, 'run-tally': 23 }, 4, false), { jobs: 4, suites: { core: 587, packer: 389, 'run-tally': 23 } }, 'kept core 587 MB (this run 650 MB), packer 389 MB (this run 380 MB) at --jobs 4; added run-tally 23 MB');
        expect('a tracked suite this run did not measure', writer(TRACKED, { core: 600 }, 4, false), TRACKED, 'kept core 587 MB (this run 600 MB), packer 389 MB (this run none)');
        expect('a lower reading with --reset-children-base', writer(TRACKED, LOWER, 4, true), { jobs: 4, suites: LOWER }, 'reset core 587 → 506 MB, packer 389 → 300 MB at --jobs 4 (--reset-children-base)');
        expect('a higher reading with --reset-children-base', writer(TRACKED, { ...HIGHER, 'run-tally': 23 }, 4, true), { jobs: 4, suites: { ...HIGHER, 'run-tally': 23 } }, 'reset core 587 → 650 MB, packer 389 → 380 MB, run-tally none → 23 MB');
        expect('no tracked figures', writer(undefined, LOWER, 4, false), { jobs: 4, suites: LOWER }, 'wrote core 506 MB, packer 300 MB at --jobs 4');
        expect('no child measured (--jobs 1)', writer(TRACKED, {}, 1, false), TRACKED, 'kept core 587 MB, packer 389 MB at --jobs 4');
        expect('no child measured with --reset-children-base', writer(TRACKED, {}, 1, true), undefined, 'dropped core 587 MB, packer 389 MB');
        expect('another --jobs with --reset-children-base', writer(TRACKED, { core: 870 }, 2, true), { jobs: 2, suites: { core: 870 } }, 'replaced core 587 MB, packer 389 MB at --jobs 4 → core 870 MB at --jobs 2');
        const elsewhere = writer(TRACKED, { core: 870 }, 2, false);
        if (typeof elsewhere !== 'string' || !elsewhere.includes('read at --jobs 4') || !elsewhere.includes('give --reset-children-base')) {
          out.push(`a figure read at another --jobs without --reset-children-base: ${typeof elsewhere === 'string' ? `refused as ${JSON.stringify(elsewhere)}` : `wrote ${JSON.stringify(elsewhere.children ?? null)}`}, not refused naming both --jobs and the spelling`);
        }
        return out;
      };
      const probes = clauses(writtenChildren).map((p) => `the writer: ${p}`);
      // The plants: each must be read, by the clause it breaks.
      const plants: Array<[string, Writer, string]> = [
        [
          "the ratchet of #1151, which raises a tracked figure on a higher reading",
          (t, run, jobs) => {
            const suites: Record<string, number> = { ...(t?.suites ?? {}) };
            for (const [suite, figure] of Object.entries(run)) suites[suite] = Math.max(suites[suite] ?? 0, figure);
            return { children: { jobs, suites: sortedFigures(suites) }, said: `raised to ${childrenFiguresText(suites)}` };
          },
          'a higher reading without --reset-children-base',
        ],
        [
          "the writer before #1151, which writes the run's figures lower or not",
          (_t, run, jobs) => ({ children: Object.keys(run).length === 0 ? undefined : { jobs, suites: sortedFigures(run) }, said: `wrote ${childrenFiguresText(run)}` }),
          'a lower reading without --reset-children-base',
        ],
      ];
      const plantsRead: string[] = [];
      for (const [what, writer, clause] of plants) {
        const caught = clauses(writer).find((p) => p.startsWith(`${clause}:`));
        if (caught === undefined) probes.push(`the plant "${what}" was not read by the clause "${clause}"`);
        else plantsRead.push(`${what} -> ${caught}`);
      }
      // The merge's own write: a tracked figure above the documents' reading and one below are both kept, and the spelling moves it.
      const merged = miniature({
        given: shardsOf(3).map((g) => ({
          ...g,
          doc: { ...g.doc, platform: 'zeta', jobs: 2, run: g.doc.run.map((r) => (r.block.key === 'beta' ? { ...r, rss: { ...r.rss, children: { highWater: 700, unit: 'unit b' } } } : r)) },
        })),
      });
      const mergeWords: string[] = [];
      if (merged.tally.replay === null) probes.push('the miniature replayed nothing');
      else {
        const replay = merged.tally.replay;
        const baseAt = (figure: number): MemoryBase => ({
          spec: MEMORY_BASE_SPEC,
          rows: [{ platform: 'zeta', bunLine: bunLineOf(Bun.version) ?? Bun.version, entry: { highWater: 2000, suites: 6, bun: Bun.version, children: { jobs: 2, suites: { beta: figure } } } }],
        });
        for (const [what, tracked, reset, want, words] of [
          ['tracked 900 MB over a run of 700 MB', 900, false, 900, 'kept beta 900 MB (this run 700 MB)'],
          ['tracked 500 MB under a run of 700 MB', 500, false, 500, 'kept beta 500 MB (this run 700 MB)'],
          ['tracked 900 MB with --reset-children-base', 900, true, 700, 'reset beta 900 → 700 MB'],
          ['tracked 500 MB with --reset-children-base', 500, true, 700, 'reset beta 500 → 700 MB'],
        ] as const) {
          const got = mergedChildrenBase(merged.tally, replay, baseAt(tracked), 'zeta', 2, reset);
          if (typeof got === 'string') probes.push(`the merge, ${what}: refused as ${JSON.stringify(got)}`);
          else {
            const written = memoryRowOf(parseMemoryBase(got.text), 'zeta', Bun.version)?.children;
            if (written?.suites.beta !== want || got.run.beta !== 700 || !got.said.startsWith(words)) {
              probes.push(`the merge, ${what}: wrote ${JSON.stringify(written ?? null)} over a run of ${JSON.stringify(got.run)} saying ${JSON.stringify(got.said)}, where beta ${want} MB saying "${words}…" is the rule`);
            } else mergeWords.push(`${what} -> ${written.suites.beta} MB (${got.said})`);
          }
        }
      }
      // The doors, before any suite: the spelling without a writer, beside --merge alone, and given twice.
      const NO_SUITE = 'ty43-no-such-suite';
      const needs = "selftest: --reset-children-base lets a writer of the children's memory base move a tracked figure";
      const doors: string[] = [];
      for (const [how, args, words] of [
        ['without a writer', ['--only', NO_SUITE, '--reset-children-base'], needs],
        ['under --merge without --memory-base-children', ['--merge', 'ty43-absent.json', '--reset-children-base'], needs],
        ['given twice', ['--merge', 'ty43-absent.json', '--memory-base-children', 'a.json', '--reset-children-base', '--reset-children-base'], 'selftest: --reset-children-base was given twice'],
      ] as const) {
        const run = spawnSync(process.execPath, ['selftest.ts', ...args], { cwd: runnerRoot, encoding: 'utf8', env: { ...process.env, RIGC_JOBS: '', RIGC_SHARD: '', RIGC_TALLY_OUT: '' } });
        const said = run.stderr.trim().split('\n')[0] ?? '';
        if (run.status !== 2 || !said.startsWith(words) || run.stdout.includes('──')) {
          probes.push(`${how}: exit ${String(run.status)} saying ${JSON.stringify(said.slice(0, 200))}${run.stdout.includes('──') ? ', after walking the registry' : ''}`);
        } else doors.push(`${how} -> exit 2`);
      }
      const held = probes.length === 0;
      say(
        'TY43_A_WRITER_OF_THE_CHILDRENS_BASE_KEEPS_EVERY_TRACKED_FIGURE_AND_MOVES_ONE_ONLY_WITH_RESET_CHILDREN_BASE',
        held,
        probeDetail(
          held,
          probes,
          `over a tracked core 587 MB, packer 389 MB at --jobs 4 the writer kept both against higher and lower readings and a tracked suite left unmeasured, ` +
            'added a suite the base lacked, moved them up and down only with --reset-children-base, refused a figure read at --jobs 2 without the spelling ' +
            `and replaced the tracked figures with it given the spelling; the plants were read — ${plantsRead.join('; ')}; ` +
            `the merge: ${mergeWords.join('; ')}; at the door: ${doors.join(', ')}`,
        ),
        "issue #1151: one run's largest child is not the figure — CI read 506 to 720 MB on the same code — and a writer that took the run's figure as measured " +
          "let one low run tighten TY40's bound into a red main from noise; issue #1166: the ratchet that replaced it moved the linux figure on noise three times in a day, " +
          'each a hand commit, and walked the bound to the top of the noise',
      );
    }

    // --- TY32–TY35: concurrent units and the time-balanced deal (#1128) ------

    // --- TY32: --jobs is a whole number from 1; anything else is refused by name --
    {
      const probes: string[] = [];
      const refused = ['0', '-1', 'x', '1.5', '+2', ' 2', '2 ', ''];
      for (const value of refused) {
        const read = parseJobs(value);
        if (typeof read !== 'string' || !read.startsWith(`--jobs ${JSON.stringify(value)} is not a whole number`)) probes.push(`--jobs ${JSON.stringify(value)} read as ${JSON.stringify(read)}`);
      }
      for (const [value, want] of [['1', 1], ['4', 4], ['16', 16]] as const) if (parseJobs(value) !== want) probes.push(`--jobs ${value} read as ${JSON.stringify(parseJobs(value))}`);
      // The door itself: a process given a bad --jobs, or RIGC_JOBS, refuses before it runs a suite.
      // 🔒 Each door also names a suite no registration has, under --only: a --jobs that is wrongly
      // ACCEPTED then walks the registry as SKIPs and is refused for the unknown name, rather than
      // starting a whole selftest inside this one — measured, the day this control was planted.
      const NO_SUITE = 'ty32-no-such-suite';
      const doors: string[] = [];
      for (const [how, args, env] of [
        ['--jobs 0', ['--jobs', '0'], {}],
        ['--jobs -1', ['--jobs', '-1'], {}],
        ['--jobs x', ['--jobs', 'x'], {}],
        ['RIGC_JOBS=0', [], { RIGC_JOBS: '0' }],
      ] as const) {
        const run = spawnSync(process.execPath, ['selftest.ts', '--only', NO_SUITE, ...args], { cwd: runnerRoot, encoding: 'utf8', env: { ...process.env, RIGC_JOBS: '', ...env } });
        const said = run.stderr.trim().split('\n')[0] ?? '';
        if (run.status !== 2 || !said.startsWith('selftest: --jobs "') || !said.includes('is not a whole number of concurrent units from 1') || run.stdout.includes('──')) {
          probes.push(`${how}: exit ${String(run.status)} saying ${JSON.stringify(said.slice(0, 160))}${run.stdout.includes('──') ? ', after walking the registry' : ''}`);
        } else doors.push(`${how} -> ${said}`);
      }
      const held = probes.length === 0;
      say(
        'TY32_JOBS_IS_A_WHOLE_NUMBER_FROM_1_AND_EVERY_OTHER_SPELLING_IS_REFUSED_BY_NAME_BEFORE_ANY_SUITE_RUNS',
        held,
        probeDetail(held, probes, `--jobs refuses ${refused.map((v) => JSON.stringify(v)).join(', ')} by name and reads "1", "4", "16"; at the door, exit 2 before any suite: ${doors.join('; ')}`),
        'issue #1128: a --jobs read generously would decide how many units run at once by guessing, and 0 would either hang ' +
          'the helper or quietly mean something else',
      );
    }

    // --- TY33: units come back in their own order; a driver that interleaves their lines is read --
    // Three units that each print two lines with a pause between them, the
    // first pausing longest. Sequentially and three at a time, `inParallel`
    // hands back what each printed, in the units' order, so the log a suite
    // makes from them is one text. The plant is the hazard the helper exists to
    // remove: a driver that streams every unit's stdout into one shared log as
    // it arrives — what printing straight to the terminal does — so the lines
    // of three running units interleave, and the log differs.
    {
      const probes: string[] = [];
      const units: ParallelUnit[] = [0, 1, 2].map((k) => ({
        argv: [process.execPath, '-e', `console.log("unit ${k} line 1"); await Bun.sleep(${(3 - k) * 250}); console.log("unit ${k} line 2"); console.error("unit ${k} stderr"); process.exit(${k});`],
        cwd: runnerRoot,
      }));
      const logOf = (results: readonly UnitResult[]): string => results.map((r, k) => `  unit ${k} exit ${String(r.status)}\n${r.stdout}${r.stderr}`).join('');
      const one = logOf(inParallel(units, 1));
      const three = logOf(inParallel(units, 3));
      if (three !== one) probes.push(`three at a time the units' log reads ${JSON.stringify(three)} where one at a time it reads ${JSON.stringify(one)}`);
      const interleaving = [
        'const spec = JSON.parse(await Bun.file(process.argv[process.argv.length - 1]).text());',
        'const shared = [];',
        'let next = 0;',
        'const lane = async () => {',
        '  while (next < spec.units.length) {',
        '    const unit = spec.units[next++];',
        "    const child = Bun.spawn(unit.argv, { cwd: unit.cwd, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });",
        '    const decoder = new TextDecoder();',
        '    for await (const chunk of child.stdout) shared.push(decoder.decode(chunk));',
        '    await child.exited;',
        '  }',
        '};',
        'await Promise.all(Array.from({ length: spec.jobs }, lane));',
        "await Bun.write(spec.out, JSON.stringify(spec.units.map((_, k) => ({ status: 0, stdout: k === 0 ? shared.join('') : '', stderr: '', maxRss: null }))));",
      ].join('\n');
      const lines = (results: readonly UnitResult[]): string => results.map((r) => r.stdout).join('');
      const planted = lines(inParallel(units, 3, interleaving));
      const ordered = lines(inParallel(units, 1));
      if (planted === ordered) probes.push(`the interleaving driver's log read ${JSON.stringify(planted)}, the units' own order — the plant interleaved nothing`);
      const held = probes.length === 0;
      say(
        'TY33_UNITS_COME_BACK_IN_THEIR_OWN_ORDER_AT_ANY_JOBS_AND_A_DRIVER_THAT_INTERLEAVES_THEIR_LINES_IS_READ',
        held,
        probeDetail(
          held,
          probes,
          `three units, the first pausing longest between its two lines: one at a time and three at a time the log is the same ${one.split('\n').length - 1} line(s); ` +
            `the planted driver streaming every unit into one log hands back the same ${planted.split('\n').filter(Boolean).length} line(s) in another order, and the difference is read`,
        ),
        'issue #1128: --jobs decides when a unit runs and never what a suite prints, which holds only because no unit prints to the ' +
          'run and the suite prints after every unit has finished; a unit printing as it ran is exactly the interleaving planted here',
      );
    }

    // --- TY34: the deal over a stated base is longest-first; without one, round-robin --
    {
      const probes: string[] = [];
      // In registration order and NOT heaviest first, so a deal in the base's order is a different deal.
      const base: ShardsBase = { spec: SHARDS_BASE_SPEC, suites: [{ suite: 'alpha', seconds: 4 }, { suite: 'beta', seconds: 9 }, { suite: 'gamma', seconds: 5 }, { suite: 'delta', seconds: 10 }] };
      // Stated, not derived: delta 10 to shard 1; beta 9 to shard 2 (0 < 10); gamma 5 to shard 2 (9 < 10); alpha 4 to shard 1 (10 < 14).
      // Dealt in the base's order instead it would be alpha 1, beta 2, gamma 1, delta 1 — loads 19 and 9.
      const want: Array<[string, number]> = [['alpha', 1], ['beta', 2], ['gamma', 2], ['delta', 1]];
      const plan = shardPlan(base, 2);
      const got = want.map(([key]) => [key, plan.get(key) ?? 0]);
      if (JSON.stringify(got) !== JSON.stringify(want) || plan.size !== want.length) probes.push(`the plan of 4/9/5/10 s over 2 shards is ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
      const ties = shardPlan({ spec: SHARDS_BASE_SPEC, suites: [{ suite: 'x', seconds: 5 }, { suite: 'y', seconds: 5 }, { suite: 'z', seconds: 5 }] }, 2);
      if (JSON.stringify([...ties]) !== JSON.stringify([['x', 1], ['y', 2], ['z', 1]])) probes.push(`three equal suites over 2 shards were dealt ${JSON.stringify([...ties])}, not in registration order to the lowest shard`);
      // A suite the base does not name — epsilon, index 4 — is dealt round-robin: shard (4 mod 2) + 1 = 1.
      if (shardOwner(plan, 4, 'epsilon', 2) !== 1 || shardOwner(new Map(), 1, 'beta', 2) !== 2) probes.push('a suite with no entry was not dealt round-robin by its registration index');
      // Through real shards: each calls exactly its dealt suites, and the merge of the two ends as one process does.
      const dealt = (i: number): string[] => KEYS.filter((key, index) => key !== 'omega' && shardOwner(plan, index, key, 2) === i);
      for (const i of [1, 2]) {
        const run = miniature({ shard: { i, n: 2 }, plan });
        if (run.called.join() !== dealt(i).join()) probes.push(`shard ${i}/2 over the plan called [${run.called.join(', ')}], dealt [${dealt(i).join(', ')}]`);
      }
      const given = shardsOf(2, undefined, plan);
      const refusals = mergeRefusals(given, SOURCE);
      if (refusals.length > 0) probes.push(`the merge refused shards dealt by one plan: ${refusals.join('; ')}`);
      else {
        const merged = miniature({ given });
        const mergedEnd = end(merged.tally);
        if (merged.refusal !== null || mergedEnd.join('\n') !== oneEnd.join('\n')) probes.push(`the merge of the planned shards ends ${JSON.stringify(mergedEnd.find((l, k) => l !== oneEnd[k]) ?? merged.refusal)}, not as the one-process run`);
      }
      const without = shardsOf(2);
      if (JSON.stringify(without[0].doc.owners) !== JSON.stringify(KEYS.map((key, index) => (key === 'omega' ? 0 : (index % 2) + 1)))) probes.push(`with no base the shards dealt ${JSON.stringify(without[0].doc.owners)}, not round-robin`);
      const held = probes.length === 0;
      say(
        'TY34_THE_DEAL_OVER_A_STATED_BASE_IS_LONGEST_FIRST_AND_A_SUITE_WITH_NO_ENTRY_IS_DEALT_ROUND_ROBIN',
        held,
        probeDetail(
          held,
          probes,
          `alpha/beta/gamma/delta at 4/9/5/10 s over 2 shards dealt ${got.map(([k, v]) => `${k}→${v}`).join(', ')} (loads 14 and 14, where their own order would give 19 and 9); three equal suites x, y, z dealt 1, 2, 1; ` +
            `epsilon, absent from the base, round-robin to shard 1; each planned shard called exactly its suites and their merge ends as the one-process run; with no base, owners ${JSON.stringify(without[0].doc.owners)}`,
        ),
        "issue #1128: CI's wall is the heaviest shard, and dealing by registration index put two heavy suites on one shard beside a " +
          '45 s one; the deal is read off measured seconds and falls back to the old rule only where there is no measurement',
      );
    }

    // --- TY35: shards dealt two ways, or a suite run by two shards, is refused by the merge --
    {
      const probes: string[] = [];
      const one = new Map([['alpha', 1], ['beta', 1], ['gamma', 2], ['delta', 2], ['epsilon', 1]]);
      const other = new Map([['alpha', 1], ['beta', 2], ['gamma', 2], ['delta', 2], ['epsilon', 1]]);
      // The plant: shard 1 dealt by one base, shard 2 by another — both claim beta.
      const mixed = [document(miniature({ shard: { i: 1, n: 2 }, plan: one }), { i: 1, n: 2 }), document(miniature({ shard: { i: 2, n: 2 }, plan: other }), { i: 2, n: 2 })];
      const ranBeta = mixed.filter((g) => g.doc.run.some((r) => r.block.key === 'beta')).length;
      const mixedRefusals = mergeRefusals(mixed, SOURCE);
      if (ranBeta !== 2) probes.push(`the plant ran beta in ${ranBeta} shard(s), not 2, so it assigns nothing twice`);
      if (!mixedRefusals.some((r) => r.includes('deals "beta" (registration index 1) to shard 1') && r.includes('to shard 2'))) probes.push(`shards dealt two ways were refused as [${mixedRefusals.join('; ') || 'nothing'}]`);
      // The same twice-run suite under one deal, forged: shard 2's document also carries beta's record.
      const fair = shardsOf(2, undefined, one);
      const betaRecord = fair[0].doc.run.find((r) => r.block.key === 'beta');
      const forged = [fair[0], { ...fair[1], doc: { ...fair[1].doc, run: [...fair[1].doc.run, ...(betaRecord === undefined ? [] : [betaRecord])].sort((x, y) => x.index - y.index), others: fair[1].doc.others.filter((k) => k !== 'beta') } }];
      const forgedRefusals = mergeRefusals(forged, SOURCE);
      if (!forgedRefusals.some((r) => r.includes('"beta" (registration index 1) was run by 2 shards'))) probes.push(`a suite run by two shards under one deal was refused as [${forgedRefusals.join('; ') || 'nothing'}]`);
      if (mergeRefusals(fair, SOURCE).length > 0) probes.push(`the fair shards were refused: ${mergeRefusals(fair, SOURCE).join('; ')}`);
      const held = probes.length === 0;
      say(
        'TY35_SHARDS_DEALT_TWO_WAYS_OR_A_SUITE_RUN_BY_TWO_SHARDS_IS_REFUSED_BY_THE_MERGE',
        held,
        probeDetail(
          held,
          probes,
          `two shards dealt from two bases both ran beta and the merge refuses them — ${mixedRefusals.find((r) => r.includes('deals "beta"')) ?? 'nothing'}; ` +
            `under one deal, beta's record forged into the other shard too — ${forgedRefusals.find((r) => r.includes('was run by 2 shards')) ?? 'nothing'}; the fair pair is accepted`,
        ),
        'issue #1128: the deal now depends on a file, and two shards that read two versions of it would each run what it believes ' +
          'is its own; the merge reads who owns a suite off the documents and refuses them when they disagree',
      );
    }

    // --- TY46: the publish's tally reader accepts the merge's own document and refuses each plant by name (issue #1249) --
    //
    // `prepublishOnly` accepts a merged tally in place of the one-process
    // selftest only when `tallyDecision` holds it to the tree being published.
    // The genuine document is the WRITER's — `mergedTallyDocument` over a
    // miniature merge of three shards — so the reader and the writer are held to
    // one shape here rather than each to a description of it. Every plant is one
    // edit of that document and has to come back refused under its own name.
    // A bounded subprocess below also calls the async coverage checker and
    // reader entry with generated source/API/Git contexts and a command trace.
    {
      const probes: string[] = [];
      const read: string[] = [];
      const merged = miniature({ given: shardsOf(3) });
      const replay = merged.tally.replay;
      if (merged.refusal !== null || replay === null) {
        probes.push(`the miniature merge of 3 shards did not replay: ${merged.refusal ?? 'no replay'}`);
      } else {
        const written = mergedTallyDocument(merged.tally, replay, SOURCE, 0);
        // The writer states this checkout's commit; where there is none (no git), a stated one stands in, and the detail says so.
        const STATED = '0123456789abcdef0123456789abcdef01234567';
        const head = written.commit ?? STATED;
        if (written.commit === null) read.push(`no commit could be read here, so ${STATED.slice(0, 12)}… stands in for it on the document and its shards`);
        const genuine: MergedTally = JSON.parse(JSON.stringify({ ...written, commit: head, shards: written.shards.map((shard) => ({ ...shard, commit: shard.commit ?? STATED })) })) as MergedTally;
        const tree: TallyTree = { head, dirty: [], source: SOURCE };
        const path = 'ty46/selftest_merged.json';
        const accepted = tallyDecision(genuine, path, tree);
        if (!accepted.accepted) probes.push(`the merge's own document was refused: ${accepted.reasons.join('; ')}`);
        else if (accepted.line !== `accepted tally ${path} for ${head}: ${genuine.registered.length} suites, ${genuine.cases} case lines, 0 FAIL`) probes.push(`the accepted line reads ${JSON.stringify(accepted.line)}`);
        else read.push(`the merge's own document of ${genuine.shards.length} shards is accepted: "${accepted.line}"`);
        const copy = (): MergedTally => JSON.parse(JSON.stringify(genuine)) as MergedTally;
        const lastShard = genuine.shards.length;
        const firstShardSuite = genuine.suites.findIndex((suite) => suite.shard === 1);
        const plants: Array<[string, string, () => { doc: unknown; tree?: TallyTree }]> = [
          ['another commit', 'TALLY_COMMIT', () => ({ doc: genuine, tree: { ...tree, head: 'f'.repeat(40) } })],
          ['no HEAD to hold it to', 'TALLY_COMMIT', () => ({ doc: genuine, tree: { ...tree, head: null } })],
          ['a shard at another commit', 'TALLY_COMMIT', () => {
            const doc = copy();
            doc.shards[0].commit = 'e'.repeat(40);
            return { doc };
          }],
          ['a tree changed against its commit', 'TALLY_DIRTY', () => ({ doc: genuine, tree: { ...tree, dirty: [' M src/compile.ts'] } })],
          ['another selftest.ts', 'TALLY_SOURCE', () => ({ doc: genuine, tree: { ...tree, source: 'another-source' } })],
          ['a red shard', 'TALLY_SHARD_RED', () => {
            const doc = copy();
            doc.shards[0].exit = 1;
            return { doc };
          }],
          ['a shard missing', 'TALLY_SHARD_MISSING', () => {
            const doc = copy();
            doc.shards = doc.shards.filter((shard) => shard.i !== lastShard);
            return { doc };
          }],
          ['the merge exit forged to 1', 'TALLY_MERGE_EXIT', () => {
            const doc = copy();
            doc.exit = 1;
            return { doc };
          }],
          ['a FAIL under a shard exit forged to 2', 'TALLY_FORGED', () => {
            const doc = copy();
            if (firstShardSuite !== -1) doc.suites[firstShardSuite].fails = 1;
            return { doc };
          }],
          ['a suite missing', 'TALLY_SUITE_MISSING', () => {
            const doc = copy();
            doc.suites = doc.suites.slice(1);
            return { doc };
          }],
          ['another format word', 'TALLY_SPEC', () => ({ doc: { ...copy(), spec: 'selftest-shard/5' } })],
        ];
        for (const [what, code, plant] of plants) {
          const made = plant();
          const decision = tallyDecision(made.doc, path, made.tree ?? tree);
          if (decision.accepted) probes.push(`"${what}" was accepted: ${decision.line}`);
          else if (!decision.reasons.some((reason) => reason.startsWith(`${code}: `))) probes.push(`"${what}" was refused as [${decision.reasons.join('; ')}], not ${code}`);
          else read.push(`${what} -> ${code}`);
        }
        // The merge's own refusal (issue #1249): two shards' documents at two commits are two runs.
        const pair = shardsOf(2);
        const split = [pair[0], { ...pair[1], doc: { ...pair[1].doc, commit: pair[1].doc.commit === 'd'.repeat(40) ? 'c'.repeat(40) : 'd'.repeat(40) } }];
        const splitRefusals = mergeRefusals(split, SOURCE);
        if (mergeRefusals(pair, SOURCE).length > 0) probes.push(`a fair pair of shards was refused: ${mergeRefusals(pair, SOURCE).join('; ')}`);
        else if (!splitRefusals.some((r) => r.includes('were written at 2 commits'))) probes.push(`two shards at two commits were refused as [${splitRefusals.join('; ') || 'nothing'}]`);
        else read.push('two shards at two commits are refused by the merge');
        // The legacy tally variable is named here so a rename is read.
        if (PREPUBLISH_TALLY_VARIABLE !== 'RIGC_PREPUBLISH_TALLY') probes.push(`the reader reads ${PREPUBLISH_TALLY_VARIABLE}, which no workflow sets`);

        // Generated regression inputs, separate from the authentic-run measurements.
        const coverageRoot = mkdtempSync(join(harnessTemp(), 'rigc-ty46-coverage-'));
        try {
          const workflowDir = join(coverageRoot, '.github', 'workflows');
          const bin = join(coverageRoot, 'bin');
          mkdirSync(workflowDir, { recursive: true });
          mkdirSync(bin);
          const generatedSource = '// generated TY46 validation input\n';
          writeFileSync(join(coverageRoot, 'selftest.ts'), generatedSource);
          const sibling = join(coverageRoot, 'selftest_sibling.ts');
          writeFileSync(sibling, '// generated TY46 sibling input\n');
          const sourceHash = selftestSourceDigest(coverageRoot);
          const documents = Array.from({ length: genuine.n }, (_, index) => {
            const spec = { i: index + 1, n: genuine.n };
            return document(miniature({ shard: spec }), spec, `shard-${spec.i}.json`, sourceHash);
          });
          const siblingBefore = readFileSync(sibling);
          try {
            writeFileSync(sibling, '// changed TY46 sibling input\n');
            const changedTree = treeOf(coverageRoot);
            const changed = tallyDecision({ ...genuine, source: sourceHash, shards: genuine.shards.map((shard) => ({ ...shard, source: sourceHash })) }, path, {
              ...tree, source: changedTree.source,
            });
            const mixedSource = mergeRefusals(documents, changedTree.source);
            if (changedTree.source !== selftestSourceDigest(coverageRoot) || changedTree.source === sourceHash ||
              changed.accepted || !changed.reasons.some((reason) => reason.startsWith('TALLY_SOURCE:')) ||
              !mixedSource.some((reason) => reason.includes('shards of two trees')) ||
              readFileSync(join(coverageRoot, 'selftest.ts'), 'utf8') !== generatedSource) {
              probes.push('editing only a sibling failed to invalidate both the merge and publish source binding');
            } else read.push('editing only a sibling invalidates both the merge and publish source binding');
          } finally {
            writeFileSync(sibling, siblingBefore);
          }
          const generatedMerge = miniature({ given: documents });
          if (generatedMerge.refusal !== null || generatedMerge.tally.replay === null) {
            throw new Error(`generated coverage merge failed: ${generatedMerge.refusal ?? 'no replay'}`);
          }
          const generated = mergedTallyDocument(generatedMerge.tally, generatedMerge.tally.replay, sourceHash, 0);
          generated.commit = head;
          for (const shard of generated.shards) shard.commit = head;
          writeFileSync(join(coverageRoot, 'tally.json'), JSON.stringify(generated));
          writeFileSync(join(workflowDir, 'ci.yml'), JSON.stringify({ jobs: { selftest: { uses: './.github/workflows/selftest-shards.yml' } } }));
          writeFileSync(join(workflowDir, 'selftest-shards.yml'), JSON.stringify({ jobs: {
            shard: { name: 'shard ${{ matrix.shard }}', strategy: { matrix: { shard: generated.shards.map(shard => shard.i) } } },
            test: { steps: [{ run: 'bun run typecheck' }, { run: 'bun run lint' }, { name: 'Merge', run: 'bun selftest.ts --merge shards/*.json' }] },
          } }));
          const git = join(bin, 'git');
          writeFileSync(git, `#!/bin/sh\ncase "$*" in\n'rev-parse HEAD') printf '%s\\n' '${head}';;\n'status --porcelain') :;;\n*) exit 91;;\nesac\n`);
          chmodSync(git, 0o755);
          const program = `
            import { readFileSync } from 'node:fs';
            import { join } from 'node:path';
            import { coveredTallyDecision, runPrepublish } from ${JSON.stringify(join(runnerRoot, 'scripts', 'prepublish_gate.ts'))};
            const root = process.env.TY46_ROOT;
            const path = join(root, 'tally.json');
            const tally = JSON.parse(readFileSync(path, 'utf8'));
            const context = { repository: 'sample/core', runId: 1, attempt: 1, workflow: '.github/workflows/ci.yml' };
            const originalRun = { id: 1, run_attempt: 1, path: context.workflow, head_sha: tally.commit,
              repository: { full_name: context.repository }, head_repository: { full_name: context.repository },
              status: 'completed', conclusion: 'success' };
            const names = tally.shards.map(shard => 'selftest / shard ' + shard.i).concat('selftest / test');
            const originalJobs = { total_count: names.length, jobs: names.map(name => ({ name, run_id: 1,
              run_attempt: 1, head_sha: tally.commit, status: 'completed', conclusion: 'success',
              steps: name === 'selftest / test' ? ['Run bun run typecheck', 'Run bun run lint', 'Merge'].map(name =>
                ({ name, status: 'completed', conclusion: 'success' })) : [] })) };
            const apiFor = scenario => {
              const run = structuredClone(originalRun), jobs = structuredClone(originalJobs);
              if (scenario === 'attempt') run.run_attempt = 2;
              if (scenario === 'job') { jobs.jobs.shift(); jobs.total_count = jobs.jobs.length; }
              const steps = jobs.jobs.find(job => job.name === 'selftest / test').steps;
              if (scenario === 'coverage-short') steps.splice(1, 1);
              if (scenario === 'step') steps[0].conclusion = 'skipped';
              let reads = 0;
              return async route => {
                if (route.includes('/attempts/')) return jobs;
                reads++;
                return scenario === 'requery' && reads > 1 ? { ...run, run_attempt: 2 } : run;
              };
            };
            const rows = [];
            console.log = () => {};
            console.error = () => {};
            for (const scenario of ['valid', 'attempt', 'job', 'coverage-short', 'step', 'requery', 'absent', 'unset', 'exit19']) {
              const hasTally = !['absent', 'unset', 'exit19'].includes(scenario);
              const decision = hasTally ? await coveredTallyDecision(root, tally, path, context, apiFor(scenario)) : null;
              const commands = [];
              const env = { GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: context.repository, GITHUB_EVENT_NAME: 'push',
                GITHUB_WORKFLOW_REF: 'sample/core/.github/workflows/release.yml@refs/heads/main',
                RIGC_PREPUBLISH_TALLY: hasTally ? path : scenario === 'absent' ? join(root, 'absent.json') : undefined };
              const code = await runPrepublish(root, env, {
                coverage: (root, doc, path) => coveredTallyDecision(root, doc, path, context, apiFor(scenario)),
                run: (_root, script) => { commands.push(script); return scenario === 'exit19' && script === 'selftest' ? 19 : 0; },
              });
              rows.push({ scenario, decision, commands, code });
            }
            process.stdout.write(JSON.stringify(rows));
          `;
          const result = spawnSync(process.execPath, ['-e', program], { encoding: 'utf8', timeout: 10000,
            env: { ...process.env, TY46_ROOT: coverageRoot, PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`, GITHUB_TOKEN: '', GH_TOKEN: '' } });
          if (result.status !== 0) throw new Error(`coverage subprocess exit ${result.status}: ${result.stderr}`);
          const rows = JSON.parse(result.stdout) as Array<{ scenario: string; decision: TallyDecision | null; commands: string[]; code: number }>;
          const expected = ['valid', 'attempt', 'job', 'coverage-short', 'step', 'requery', 'absent', 'unset', 'exit19'];
          if (rows.map(row => row.scenario).join() !== expected.join()) probes.push('coverage subprocess did not execute the declared scenarios');
          for (const row of rows) {
            const calls = row.scenario === 'valid' ? [] : ['typecheck', 'lint', 'selftest'];
            const exit = row.scenario === 'exit19' ? 19 : 0;
            if (row.commands.join() !== calls.join() || row.code !== exit) probes.push(`${row.scenario}: entry ran [${row.commands}] and exited ${row.code}`);
            if (row.scenario === 'valid' && row.decision?.accepted !== true) probes.push('generated covering tally was not accepted');
            if (['attempt', 'job', 'coverage-short', 'step', 'requery'].includes(row.scenario) &&
              (row.decision?.accepted !== false || !row.decision.reasons.some(reason => reason.startsWith('TALLY_COVERAGE:')))) {
              probes.push(`${row.scenario}: coverage refusal was not named TALLY_COVERAGE`);
            }
          }
          read.push(`generated coverage checker and entry: ${rows.map(row => `${row.scenario} -> ${row.commands.length} commands, exit ${row.code}`).join('; ')}`);
        } catch (error) {
          probes.push(`generated whole-chain coverage regression: ${error instanceof Error ? error.message : String(error)}`);
        } finally {
          rmSync(coverageRoot, { recursive: true, force: true });
        }
      }
      const held = probes.length === 0;
      say(
        'TY46_THE_PUBLISH_ACCEPTS_THE_MERGES_OWN_TALLY_AT_ITS_COMMIT_AND_REFUSES_EVERY_OTHER_BY_NAME',
        held,
        probeDetail(held, probes, read.join('; ')),
        'issue #1249: the publish runs the whole selftest in one process unless a merged tally proves the same gate already ran over ' +
          'exactly this commit; a reader that accepted a red, partial or foreign tally would be a switch that skips the gate',
      );
    }

    // --- TY37: the build-root helper refuses a prefix that could leave the art's directory, by name (issue #1127) --
    {
      const probes: string[] = [];
      const art = mkdtempSync(join(harnessTemp(), 'rigc-ty37-art-'));
      const refusalOf = (prefix: string): string | null => {
        try {
          buildRootIn(art, prefix);
          return null;
        } catch (err) {
          return (err as Error).message;
        }
      };
      const refused: string[] = [];
      for (const prefix of ['../rigc-ty37-escape-', 'nested/rigc-ty37-', '..\\rigc-ty37-escape-', '']) {
        const said = refusalOf(prefix);
        if (said === null) probes.push(`the prefix ${JSON.stringify(prefix)} was accepted`);
        else if (!said.includes(`the prefix ${JSON.stringify(prefix)} is not a plain directory name`) || !said.includes(art)) probes.push(`the prefix ${JSON.stringify(prefix)} was refused without naming itself and the art directory: ${JSON.stringify(said)}`);
        else refused.push(JSON.stringify(prefix));
      }
      const strays = [...readdirSync(art), ...readdirSync(dirname(art)).filter((name) => name.startsWith('rigc-ty37-escape-'))];
      if (strays.length > 0) probes.push(`a refused prefix still made [${strays.join(', ')}]`);
      // The tolerance: a plain name is a fresh directory one level inside the art's.
      const made = buildRootIn(art, 'rigc-ty37-');
      const from = relative(art, made);
      if (dirname(made) !== art || !from.startsWith('rigc-ty37-')) probes.push(`the plain prefix made ${made}, not a directory directly inside ${art}`);
      const held = probes.length === 0;
      say(
        'TY37_THE_BUILD_ROOT_HELPER_REFUSES_A_PREFIX_THAT_COULD_LEAVE_THE_ART_DIRECTORY_BY_NAME',
        held,
        probeDetail(
          held,
          probes,
          `buildRootIn refuses ${refused.join(', ')} before making anything, each naming the prefix and the art directory; a plain prefix makes ${JSON.stringify(from.replace(/[A-Za-z0-9]{6}$/, 'XXXXXX'))} directly inside it`,
        ),
        "issue #1127: every fixture build now lands inside its art's directory so its page names spell no temp directory, and that holds only while the helper cannot be handed a path that leaves it — a prefix is a name, and anything else is refused where it is given",
      );
    }
  }

  // --- TY39: a run leaves tmpdir() as it found it; a process that leaks one directory is read (issue #1137) --
  // Each child below is a whole selftest process given a fresh, empty TMPDIR of
  // its own (inside this run's root), so what it leaves there is its alone and
  // no other process on the machine can add to the count. Read on the exit
  // paths a run has that a child can reach without editing a site: a name
  // `--only` does not register (exit 2 after every suite was skipped), a
  // partial run that ran real sites (exit 2), and a `--merge` the run refuses
  // (exit 2) — each after its fixtures exist, so after its root was made.
  // `--keep-temp` must leave exactly its root and name it; a refused spelling
  // must stop before a suite runs. The plant is a process that makes one
  // directory under `tmpdir()` and does not remove it, read by the same count.
  {
    const probes: string[] = [];
    const read: string[] = [];
    const NO_SUITE = 'ty39-no-such-suite';
    const childEnv = (temp: string, extra: Record<string, string> = {}): Record<string, string> => {
      const env: Record<string, string> = {};
      for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'RIGC_KEEP_TEMP') env[key] = value;
      return { ...env, TMPDIR: temp, RIGC_JOBS: '', ...extra };
    };
    const fresh = (): string => mkdtempSync(join(harnessTemp(), 'rigc-ty39-'));
    // The spellings, held without a process.
    for (const [argv, env] of [
      [['--keep-temp=1'], undefined],
      [['--keep-temps'], undefined],
      [['--keeptemp'], undefined],
      [['--keep-temp', '--keep-temp'], undefined],
      [[], 'yes'],
      [[], '0'],
      [[], 'true'],
    ] as const) {
      const said = parseKeepTemp(argv, env);
      if (typeof said !== 'string') probes.push(`${JSON.stringify(argv)} with RIGC_KEEP_TEMP=${JSON.stringify(env ?? null)} was read as ${JSON.stringify(said)}, not refused`);
    }
    for (const [argv, env, want] of [
      [[], undefined, false],
      [[], '', false],
      [['--keep-temp'], undefined, true],
      [[], '1', true],
    ] as const) {
      const said = parseKeepTemp(argv, env);
      if (said !== want) probes.push(`${JSON.stringify(argv)} with RIGC_KEEP_TEMP=${JSON.stringify(env ?? null)} was read as ${JSON.stringify(said)}, not ${String(want)}`);
    }
    // The runs: each must leave its TMPDIR empty.
    const merged = join(fresh(), 'forged-shard.json');
    writeFileSync(merged, '{}\n');
    for (const [how, args] of [
      [`--only ${NO_SUITE}`, ['--only', NO_SUITE]],
      ['--only draw-order --jobs 1', ['--only', 'draw-order', '--jobs', '1']],
      ['--merge <a forged document>', ['--merge', merged]],
    ] as const) {
      const temp = fresh();
      const run = spawnSync(process.execPath, ['selftest.ts', ...args], { cwd: runnerRoot, encoding: 'utf8', env: childEnv(temp), maxBuffer: 64 * 1024 * 1024 });
      const grew = tempGrowth(new Map(), tempCensus(temp));
      if (run.status !== 2) probes.push(`${how}: exit ${String(run.status)}, not the 2 this path ends with: ${JSON.stringify(run.stderr.trim().slice(0, 200))}`);
      if (grew.length > 0) probes.push(`${how} left ${grew.join(', ')} in its tmpdir()`);
      else read.push(`${how} (exit ${String(run.status)}) left 0`);
    }
    // --keep-temp: exactly the root, named on stderr.
    {
      const temp = fresh();
      const run = spawnSync(process.execPath, ['selftest.ts', '--only', NO_SUITE, '--keep-temp'], { cwd: runnerRoot, encoding: 'utf8', env: childEnv(temp) });
      const left = readdirSync(temp).filter((name) => name.startsWith('rigc-'));
      const named = run.stderr.split('\n').find((line) => line.startsWith("selftest: --keep-temp kept this process's temp root: ")) ?? null;
      if (left.length !== 1 || !/^rigc-selftest-[A-Za-z0-9]{6}$/.test(left[0]) || named === null || !named.endsWith(join(temp, left[0]))) {
        probes.push(`--keep-temp left [${left.join(', ')}] and said ${JSON.stringify(named)}, not exactly its rigc-selftest-XXXXXX root, named`);
      } else read.push('--keep-temp left its root alone and named it');
    }
    // The door: a refused spelling stops before any suite and makes nothing.
    {
      const temp = fresh();
      const run = spawnSync(process.execPath, ['selftest.ts', '--only', NO_SUITE], { cwd: runnerRoot, encoding: 'utf8', env: childEnv(temp, { RIGC_KEEP_TEMP: 'yes' }) });
      const said = run.stderr.trim().split('\n')[0] ?? '';
      const left = readdirSync(temp);
      if (run.status !== 2 || !said.startsWith('selftest: RIGC_KEEP_TEMP="yes" is not 1') || run.stdout.includes('──') || left.length > 0) {
        probes.push(`RIGC_KEEP_TEMP=yes: exit ${String(run.status)} saying ${JSON.stringify(said.slice(0, 160))}${run.stdout.includes('──') ? ', after walking the registry' : ''}, leaving [${left.join(', ')}]`);
      } else read.push(`RIGC_KEEP_TEMP=yes -> ${said}`);
    }
    // The plant: a process that leaks one directory under tmpdir(), read by the same count.
    {
      const temp = fresh();
      const before = tempCensus(temp);
      spawnSync(process.execPath, ['-e', "const { mkdtempSync } = require('node:fs'); const { join } = require('node:path'); const { tmpdir } = require('node:os'); mkdtempSync(join(tmpdir(), 'rigc-ty39-plant-'));"], { encoding: 'utf8', env: childEnv(temp) });
      const grew = tempGrowth(before, tempCensus(temp));
      if (grew.length !== 1 || grew[0] !== 'rigc-ty39-plant- +1') probes.push(`the plant that leaks one rigc-ty39-plant- directory was counted as [${grew.join(', ')}]`);
      else read.push(`the plant read as ${grew[0]}`);
    }
    const held = probes.length === 0;
    say(
      'TY39_A_RUN_LEAVES_TMPDIR_AS_IT_FOUND_IT_ON_EVERY_EXIT_PATH_AND_A_LEAKED_DIRECTORY_IS_NAMED_BY_PREFIX',
      held,
      probeDetail(held, probes, `each child in an empty tmpdir() of its own: ${read.join('; ')}; --keep-temp refuses every other spelling by name`),
      'issue #1137: every temp directory the harness made used to stay behind — 500,703 entries on one machine, and Bun pays ' +
        "for each at every start under that directory — so the run's directories now live in one root the exit removes, and " +
        'what a run leaves is counted rather than promised',
    );
  }

  // --- TY44: a run removes the stale roots killed runs left, and nothing else (issue #1156) --
  // Each reading plants the same five entries in a fresh directory of its own
  // (inside this run's root, so nothing else on the machine can be swept or
  // add one): a root untouched for longer than the age, a root touched just
  // inside it, a directory of another prefix as old as the stale root, a
  // symlink of a root's name as old, pointing at an old directory, and a file
  // of a root's name as old. The ages are forged with `utimesSync` /
  // `lutimesSync` rather than injected, so the control adds no input to the
  // product and reads the age the run itself uses. A sweep is right when the
  // stale root is the only entry gone. The real sweep is read through whole
  // child processes: a run (the parent of its own run, so it sweeps) and a
  // `--unit` child (a share of its parent's run, so it must not). The plants
  // are this file's own sweep called with the age ignored and with the name
  // widened to every `rigc-` entry, read by the same judge. `--keep-temp` is
  // read beside it: the run that keeps its root still sweeps, a later run
  // leaves the kept root while it is younger than the age, and removes it after.
  {
    const probes: string[] = [];
    const read: string[] = [];
    const ageMs = STALE_ROOT_AGE_HOURS * 3600 * 1000;
    const HOUR = 3600 * 1000;
    const childEnv = (temp: string): Record<string, string> => {
      const env: Record<string, string> = {};
      for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'RIGC_KEEP_TEMP') env[key] = value;
      return { ...env, TMPDIR: temp, RIGC_JOBS: '' };
    };
    const STALE = 'rigc-selftest-ty44st';
    const FRESH = 'rigc-selftest-ty44fr';
    const OTHER = 'rigc-ty44other-ty44ot';
    const LINK = 'rigc-selftest-ty44ln';
    const FILE = 'rigc-selftest-ty44fl';
    const TARGET = 'ty44-link-target';
    const plant = (): string => {
      const temp = mkdtempSync(join(harnessTemp(), 'rigc-ty44-'));
      const stamp = (path: string, ago: number): void => {
        const at = new Date(Date.now() - ago);
        utimesSync(path, at, at);
      };
      for (const dir of [STALE, FRESH, OTHER, TARGET]) {
        mkdirSync(join(temp, dir));
        writeFileSync(join(temp, dir, 'inside.txt'), 'planted by TY44\n');
      }
      writeFileSync(join(temp, FILE), 'planted by TY44\n');
      symlinkSync(join(temp, TARGET), join(temp, LINK));
      for (const old of [STALE, OTHER, TARGET, FILE]) stamp(join(temp, old), ageMs + HOUR);
      const linkAt = new Date(Date.now() - ageMs - HOUR);
      lutimesSync(join(temp, LINK), linkAt, linkAt);
      stamp(join(temp, FRESH), ageMs - HOUR);
      return temp;
    };
    // What is wrong with the directory after a sweep, as one phrase per fault; empty when only the stale root is gone.
    const judge = (temp: string, allowed: readonly string[] = []): string[] => {
      const faults: string[] = [];
      if (existsSync(join(temp, STALE))) faults.push(`the root untouched for ${STALE_ROOT_AGE_HOURS + 1} h is still there`);
      if (!existsSync(join(temp, FRESH, 'inside.txt'))) faults.push(`the root touched ${STALE_ROOT_AGE_HOURS - 1} h ago was removed`);
      if (!existsSync(join(temp, OTHER, 'inside.txt'))) faults.push(`${OTHER}, another prefix, was removed`);
      let link = false;
      try {
        link = lstatSync(join(temp, LINK)).isSymbolicLink();
      } catch {
        link = false;
      }
      if (!link) faults.push(`the symlink ${LINK} was removed`);
      if (!existsSync(join(temp, TARGET, 'inside.txt'))) faults.push(`the directory the symlink points at lost its file`);
      if (!existsSync(join(temp, FILE))) faults.push(`the file ${FILE} was removed`);
      // Only `rigc-` entries: Bun may keep a cache of its own in a TMPDIR it is given, which is not the run's.
      const unexpected = readdirSync(temp).filter((entry) => entry.startsWith('rigc-') && ![STALE, FRESH, OTHER, LINK, FILE, ...allowed].includes(entry));
      if (unexpected.length > 0) faults.push(`the run left [${unexpected.sort().join(', ')}]`);
      return faults;
    };
    // The run: a whole selftest process, the sweeper of its own run, in the planted tmpdir() — under
    // --keep-temp, which keeps its own root and does not stop the sweep (issue #1156, clause 2).
    const NO_SUITE = 'ty44-no-such-suite';
    const ROOT_SHAPE = /^rigc-selftest-[A-Za-z0-9]{6}$/;
    const planted = [STALE, FRESH, OTHER, LINK, FILE];
    {
      const temp = plant();
      const run = spawnSync(process.execPath, ['selftest.ts', '--only', NO_SUITE, '--keep-temp'], { cwd: runnerRoot, encoding: 'utf8', env: childEnv(temp), maxBuffer: 64 * 1024 * 1024 });
      const kept = readdirSync(temp).filter((entry) => ROOT_SHAPE.test(entry) && !planted.includes(entry));
      const faults = judge(temp, kept);
      const said = run.stderr.split('\n').find((line) => line.startsWith('selftest: removed ')) ?? null;
      // The planted root holds one file of 16 bytes, so its size reads 0.0 MB.
      const want = `selftest: removed 1 rigc-selftest- root(s) untouched for more than ${STALE_ROOT_AGE_HOURS} h from ${temp}, 0.0 MB of files, left by runs killed by a signal`;
      const named = run.stderr.split('\n').find((line) => line.startsWith("selftest: --keep-temp kept this process's temp root: ")) ?? null;
      if (run.status !== 2) probes.push(`the run exited ${String(run.status)}, not the 2 an unregistered --only ends with: ${JSON.stringify(run.stderr.trim().slice(0, 200))}`);
      if (faults.length > 0) probes.push(`after a run: ${faults.join('; ')}`);
      if (said !== want) probes.push(`the run said ${JSON.stringify(said)} on stderr, not ${JSON.stringify(want)}`);
      if (kept.length !== 1 || named === null || !named.endsWith(join(temp, kept[0]))) probes.push(`--keep-temp kept [${kept.join(', ')}] and said ${JSON.stringify(named)}, not its one root, named`);
      if (run.stdout.includes('rigc-selftest-ty44')) probes.push('the run named a swept root on stdout, which is the same text whatever tmpdir() holds');
      if (run.status === 2 && faults.length === 0 && said === want && kept.length === 1) {
        read.push(
          `a run under --keep-temp removed the stale root alone — the root touched ${STALE_ROOT_AGE_HOURS - 1} h ago, ${OTHER}, the symlink of a root's name, ` +
            `the directory it points at and the file of a root's name all stayed — kept its own and said so on stderr ("${said.replace(temp, '<tmpdir>')}")`,
        );
      }
      // A later run over the same directory: the kept root is younger than the age, nothing is stale, and it says nothing.
      const later = spawnSync(process.execPath, ['selftest.ts', '--only', NO_SUITE], { cwd: runnerRoot, encoding: 'utf8', env: childEnv(temp), maxBuffer: 64 * 1024 * 1024 });
      const spoke = later.stderr.split('\n').filter((line) => line.includes('rigc-selftest- root'));
      const after = judge(temp, kept).filter((fault) => !fault.startsWith('the root untouched'));
      const keptStays = kept.length === 1 && existsSync(join(temp, kept[0]));
      if (spoke.length > 0 || after.length > 0 || !keptStays) probes.push(`a later run with nothing stale said ${JSON.stringify(spoke)}, leaving [${after.join('; ')}]${keptStays ? '' : ' and the kept root gone'}`);
      else read.push('a later run left the kept root, younger than the age, and said nothing');
      // Once the kept root is older than the age, the sweep a later run calls removes it.
      if (kept.length === 1) {
        const at = new Date(Date.now() - ageMs - HOUR);
        utimesSync(join(temp, kept[0]), at, at);
        const swept = sweepStaleRoots(temp, Date.now(), ageMs);
        if (swept.removed.join(',') !== kept[0] || existsSync(join(temp, kept[0]))) probes.push(`the kept root, ${STALE_ROOT_AGE_HOURS + 1} h old, was not the one root the sweep removed: [${swept.removed.join(', ')}]`);
        else read.push(`then, ${STALE_ROOT_AGE_HOURS + 1} h old, it is removed`);
      }
    }
    // A `--unit` child given the same directory sweeps nothing.
    {
      const temp = plant();
      const io = mkdtempSync(join(harnessTemp(), 'rigc-ty44-unit-'));
      const spec: AllocateUnitSpec = { kind: 'ty40-allocate', megabytes: 0, label: 'ty44-unit' };
      writeFileSync(join(io, 'spec.json'), JSON.stringify(spec));
      const run = spawnSync(process.execPath, ['selftest.ts', '--unit', join(io, 'spec.json'), join(io, 'out.json')], { cwd: runnerRoot, encoding: 'utf8', env: childEnv(temp) });
      const faults = judge(temp).filter((fault) => !fault.startsWith('the root untouched'));
      const stale = existsSync(join(temp, STALE, 'inside.txt'));
      if (run.status !== 0 || !existsSync(join(io, 'out.json'))) probes.push(`the --unit child exited ${String(run.status)} without its value: ${JSON.stringify(run.stderr.trim().slice(0, 200))}`);
      if (!stale || faults.length > 0) probes.push(`a --unit child swept: ${[...(stale ? [] : ['the stale root was removed']), ...faults].join('; ')}`);
      else if (run.status === 0) read.push('a --unit child left the stale root where it was');
    }
    // The sweep itself, in this process: what it reports removing is the stale root alone and the bytes of its one file.
    {
      const temp = plant();
      const swept = sweepStaleRoots(temp, Date.now(), ageMs);
      const faults = judge(temp);
      const bytes = Buffer.byteLength('planted by TY44\n');
      if (swept.removed.join(',') !== STALE || swept.bytes !== bytes || swept.failed.length > 0 || faults.length > 0) {
        probes.push(`the sweep reported removing [${swept.removed.join(', ')}] holding ${swept.bytes} byte(s) with [${swept.failed.join('; ')}] failed, leaving [${faults.join('; ')}], not ${STALE} holding ${bytes}`);
      } else read.push(`the sweep reports ${STALE} removed holding ${swept.bytes} bytes`);
    }
    // The plants, read by the same judge.
    for (const [how, ignoredAge, name, want] of [
      ['a sweep that ignores the age', 0, STALE_ROOT_NAME, `the root touched ${STALE_ROOT_AGE_HOURS - 1} h ago was removed`],
      ['a sweep that widens the name to every rigc- entry', ageMs, /^rigc-/, `${OTHER}, another prefix, was removed`],
    ] as const) {
      const temp = plant();
      sweepStaleRoots(temp, Date.now(), ignoredAge, name);
      const faults = judge(temp);
      const hit = faults.find((fault) => fault === want) ?? null;
      if (hit === null) probes.push(`${how} was read as [${faults.join('; ') || 'nothing'}]`);
      else read.push(`${how} is read: ${hit}`);
    }
    const held = probes.length === 0;
    say(
      'TY44_A_RUN_REMOVES_THE_ROOTS_KILLED_RUNS_LEFT_AND_NOTHING_YOUNGER_OR_OF_ANOTHER_NAME_AND_A_UNIT_REMOVES_NONE',
      held,
      probeDetail(held, probes, `in a tmpdir() of planted entries, ${STALE_ROOT_AGE_HOURS} h the line: ${read.join('; ')}`),
      'issue #1156: a run killed by a signal leaves its root and nothing ran to remove it, so every run now removes the ' +
        'roots no run has touched for longer than any run lasts — and only those, since a younger one may be a run in progress',
    );
  }

  // --- TY45: an argument no reader claims is refused by name before anything is made or swept (issue #1174) --
  // Each child is a whole selftest process in an empty TMPDIR of its own holding
  // one planted root older than the sweep's age: a refusal, or --help, must leave
  // it there (no sweep ran), make no root of its own and print no suite line.
  // 🔒 Every child carries `--only draw-order`, the cheapest suite, so a claim
  // pass that lets an argument through costs that child a second instead of
  // starting a whole run — on 2026-10-04 a plant started one on a shared
  // machine. Each plant runs one edited copy of this file beside a copy of
  // selftest/ and links to the rest of the tree. The arities and the near-miss
  // rule are held without a process; CONTRIBUTING.md's table is held to the
  // text `--help` prints.
  {
    const probes: string[] = [];
    const read: string[] = [];
    const ONLY_CHEAPEST = ['--only', 'draw-order'];
    const SUITE_LINE = 'CONTROL_A_DRAW_ORDER_TIMELINE_IS_GREEN';
    const STALE = 'rigc-selftest-ty45st';
    const ageMs = STALE_ROOT_AGE_HOURS * 3600 * 1000;
    const childEnv = (temp: string): Record<string, string> => {
      const env: Record<string, string> = {};
      for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'RIGC_KEEP_TEMP') env[key] = value;
      return { ...env, TMPDIR: temp, RIGC_JOBS: '' };
    };
    interface Ty45Run {
      status: number | null;
      stdout: string;
      stderr: string;
      /** `rigc-selftest-*` roots in the child's TMPDIR other than the planted stale one. */
      roots: string[];
      /** Whether the planted stale root is still there — false once a sweep ran. */
      staleKept: boolean;
    }
    const runChild = (cwd: string, args: readonly string[]): Ty45Run => {
      const temp = mkdtempSync(join(harnessTemp(), 'rigc-ty45-'));
      mkdirSync(join(temp, STALE));
      const at = new Date(Date.now() - ageMs - 3600 * 1000);
      utimesSync(join(temp, STALE), at, at);
      const run = spawnSync(process.execPath, ['selftest.ts', ...args], { cwd, encoding: 'utf8', env: childEnv(temp), maxBuffer: 64 * 1024 * 1024 });
      const roots = readdirSync(temp).filter((name) => name.startsWith('rigc-selftest-') && name !== STALE);
      return { status: run.status, stdout: run.stdout, stderr: run.stderr, roots, staleKept: existsSync(join(temp, STALE)) };
    };
    const table = flagTableText();
    const helpText = `${HELP_HEADER}\n${table}\n`;
    // What is wrong with a child that should have been refused for `named` saying `words`; empty when nothing is.
    const refusalFaults = (run: Ty45Run, named: string, words: string): string[] => {
      const faults: string[] = [];
      if (run.status !== 2) faults.push(`exit ${String(run.status)}, not 2`);
      if (run.stdout.includes(SUITE_LINE)) faults.push('it printed the draw-order suite line');
      else if (run.stdout !== '') faults.push(`it printed ${JSON.stringify(run.stdout.slice(0, 120))} on stdout`);
      const line = run.stderr.split('\n').find((text) => text.includes(named)) ?? null;
      if (line === null || !line.includes(words)) faults.push(`its stderr named ${named} as ${JSON.stringify(line)}, not with "${words}"`);
      if (!run.stderr.includes(table)) faults.push('its stderr does not carry the table');
      if (run.roots.length > 0) faults.push(`it made [${run.roots.join(', ')}]`);
      if (!run.staleKept) faults.push('the stale root was swept, so the sweep ran before the refusal');
      return faults;
    };
    const helpFaults = (run: Ty45Run): string[] => {
      const faults: string[] = [];
      if (run.status !== 0) faults.push(`exit ${String(run.status)}, not 0`);
      if (run.stdout.includes(SUITE_LINE)) faults.push('it printed the draw-order suite line');
      else if (run.stdout !== helpText) faults.push(`its stdout is ${JSON.stringify(run.stdout.slice(0, 120))}, not the table`);
      if (run.stderr !== '') faults.push(`it wrote ${JSON.stringify(run.stderr.slice(0, 120))} on stderr`);
      if (run.roots.length > 0) faults.push(`it made [${run.roots.join(', ')}]`);
      if (!run.staleKept) faults.push('the stale root was swept');
      return faults;
    };
    const POSITIVE = [...ONLY_CHEAPEST, '--jobs', '1'];
    const positiveFaults = (run: Ty45Run): string[] =>
      run.status === 2 && run.stdout.includes(SUITE_LINE) ? [] : [`exit ${String(run.status)} without the draw-order suite line: ${JSON.stringify(run.stderr.trim().split('\n')[0]?.slice(0, 200) ?? '')}`];
    const REFUSALS: ReadonlyArray<readonly [string, readonly string[], string, string]> = [
      ['an unknown flag', [...ONLY_CHEAPEST, '--ty45-bogus'], 'argument 3, "--ty45-bogus",', 'is not an argument this harness takes'],
      ['a near miss of a real flag', [...ONLY_CHEAPEST, '--job', '1'], 'argument 3, "--job",', 'one edit from --jobs'],
      ['a stray positional', ['ty45-stray', ...ONLY_CHEAPEST], 'argument 1, "ty45-stray",', 'is not an argument this harness takes'],
    ];
    // The live tree.
    for (const [how, args, named, words] of REFUSALS) {
      const faults = refusalFaults(runChild(runnerRoot, args), named, words);
      if (faults.length > 0) probes.push(`${how} (${args.join(' ')}): ${faults.join('; ')}`);
      else read.push(`${how} -> exit 2 naming ${named.replace(/,$/, '')}`);
    }
    for (const spelling of ['--help', '-h']) {
      const faults = helpFaults(runChild(runnerRoot, [...ONLY_CHEAPEST, spelling]));
      if (faults.length > 0) probes.push(`${spelling}: ${faults.join('; ')}`);
      else read.push(`${spelling} -> the table on stdout, exit 0`);
    }
    {
      const faults = positiveFaults(runChild(runnerRoot, POSITIVE));
      if (faults.length > 0) probes.push(`the positive control (${POSITIVE.join(' ')}): ${faults.join('; ')}`);
      else read.push(`${POSITIVE.join(' ')} ran its suite`);
    }
    // Without a process: the arities, a repeat, and the near-miss rule's refusal to choose.
    for (const [argv, want] of [
      [['--merge', 'a.json', 'b.json', '--shards-base', '--memory-base-children', 'c.json'], ''],
      [['--merge', 'a.json', '--shards-base', 'x.json', 'y.json'], '5:y.json'],
      [['--unit', 'a.json', 'b.json', 'c.json'], '4:c.json'],
      [['--cuts', '--looks-like-a-flag'], ''],
      [['--memory-base', 'extra'], '2:extra'],
      [['--memory-base', '--memory-base'], '2:--memory-base(repeated)'],
    ] as const) {
      const got = unclaimedArguments(argv).map((entry) => `${entry.at}:${entry.argument}${entry.repeated ? '(repeated)' : ''}`).join(',');
      if (got !== want) probes.push(`${JSON.stringify(argv)} left ${JSON.stringify(got)} unclaimed, not ${JSON.stringify(want)}`);
    }
    {
      const twin: HarnessFlag[] = ['--abc', '--abd'].map((spelling) => ({ spelling, values: '', arity: 'none', environment: '', passedBy: 'caller', meaning: '' }));
      const both = unclaimedLine({ at: 1, argument: '--ab', repeated: false }, twin);
      // `--abcx` is one insertion from --abc and two edits from --abd; `--ab` is one deletion from each.
      const one = unclaimedLine({ at: 1, argument: '--abcx', repeated: false }, twin);
      if (both.includes('one edit')) probes.push(`an argument one edit from two rows was given one: ${JSON.stringify(both)}`);
      if (!one.endsWith('one edit from --abc')) probes.push(`an argument one edit from exactly one row was not given it: ${JSON.stringify(one)}`);
    }
    // CONTRIBUTING.md's copy, held to the text; the plant is the same file with one row's meaning edited.
    const MARKER = '<!-- selftest.ts flagTableText(): TY45 holds this block to `bun selftest.ts --help` -->';
    const contributingDrift = (text: string): string | null => {
      const at = text.indexOf(MARKER);
      if (at === -1) return `it has no line ${JSON.stringify(MARKER)}`;
      const block = /^```text\n([\s\S]*?)\n```$/m.exec(text.slice(at + MARKER.length));
      if (block === null) return 'no ```text block follows its marker';
      if (block[1] === table) return null;
      const theirs = block[1].split('\n');
      const ours = table.split('\n');
      const k = ours.findIndex((line, j) => theirs[j] !== line);
      const where = k === -1 ? ours.length : k;
      return `its line ${where + 1} reads ${JSON.stringify(theirs[where] ?? null)} where the table prints ${JSON.stringify(ours[where] ?? null)}`;
    };
    {
      const contributing = readFileSync(join(runnerRoot, 'CONTRIBUTING.md'), 'utf8');
      const drift = contributingDrift(contributing);
      if (drift !== null) probes.push(`CONTRIBUTING.md's flag table drifted from flagTableText(): ${drift}`);
      else read.push(`CONTRIBUTING.md lists the ${HARNESS_FLAGS.length} rows as --help prints them`);
      const jobsRow = table.split('\n').find((line) => line.trimStart().startsWith('--jobs ')) ?? '';
      const planted = contributingDrift(contributing.replace(jobsRow, `${jobsRow} (planted)`));
      if (jobsRow === '' || planted === null || !planted.includes('(planted)')) probes.push(`a CONTRIBUTING.md whose --jobs row was edited read as ${JSON.stringify(planted)}`);
      else read.push(`its plant is read: ${planted.replace(/"[^"]*\(planted\)"/, '"…(planted)"').slice(0, 80)}…`);
    }
    // Copy the moved suite sources beside the edited runner so their relative imports start here.
    const source = readFileSync(join(runnerRoot, 'selftest.ts'), 'utf8');
    const plantRun = (name: string, edit: (text: string) => string | null, args: readonly string[]): Ty45Run | string => {
      const edited = edit(source);
      if (edited === null || edited === source) return `the plant "${name}" found nothing to edit`;
      const dir = mkdtempSync(join(harnessTemp(), `rigc-ty45-${name}-`));
      const links: string[] = [];
      try {
        for (const entry of readdirSync(runnerRoot).sort()) {
          if (entry === 'selftest.ts' || entry === 'selftest' || entry === '.git') continue;
          symlinkSync(join(runnerRoot, entry), join(dir, entry));
          links.push(join(dir, entry));
        }
        cpSync(join(runnerRoot, 'selftest'), join(dir, 'selftest'), { recursive: true });
        writeFileSync(join(dir, 'selftest.ts'), edited);
        return runChild(dir, args);
      } finally {
        // The links go before the root does, so nothing removing it ever walks into the tree.
        for (const link of links) rmSync(link, { force: true });
      }
    };
    // The needles are assembled, so this control's own text is not a second match.
    const once = (text: string, needle: string, replacement: string): string | null => (text.split(needle).length === 2 ? text.replace(needle, replacement) : null);
    {
      const claim = ['const unclaimed', 'unclaimedArguments(argv);'].join(' = ');
      const run = plantRun('lets-through', (text) => once(text, claim, 'const unclaimed: UnclaimedArgument[] = [];'), REFUSALS[0][1]);
      const faults = typeof run === 'string' ? [run] : refusalFaults(run, REFUSALS[0][2], REFUSALS[0][3]);
      if (!faults.includes('it printed the draw-order suite line')) probes.push(`a claim pass that claims everything was read as [${faults.join('; ') || 'nothing'}]`);
      else read.push('a claim pass that claims everything is read: the child printed the draw-order suite line');
    }
    for (const [name, edit, words] of [
      ['row-dropped', (text: string): string | null => {
        const row = /^ {2}\{ spelling: '--jobs', .*\n/m.exec(text);
        return row === null ? null : once(text, row[0], '');
      }, 'a reader reads --jobs, which HARNESS_FLAGS has no row for'],
      ['row-unread', (text: string): string | null =>
        once(text, ['const HARNESS_FLAGS: readonly HarnessFlag[]', '[\n'].join(' = '), `${['const HARNESS_FLAGS: readonly HarnessFlag[]', '[\n'].join(' = ')}  { spelling: '--ty45-unread', values: '', arity: 'none', environment: '', passedBy: 'caller', meaning: '' },\n`),
        'HARNESS_FLAGS has a row no reader reads: --ty45-unread'],
    ] as const) {
      const run = plantRun(name, edit, POSITIVE);
      const faults = typeof run === 'string' ? [run] : positiveFaults(run);
      const said = typeof run === 'string' ? '' : run.stderr;
      if (faults.length === 0 || !said.includes(words)) probes.push(`the plant "${name}" was read as [${faults.join('; ') || 'a green positive control'}] saying ${JSON.stringify(said.trim().split('\n')[0] ?? '')}`);
      else read.push(`the plant "${name}" fails the positive control: ${words}`);
    }
    const held = probes.length === 0;
    say(
      'TY45_AN_ARGUMENT_NO_READER_CLAIMS_IS_REFUSED_BY_NAME_BEFORE_ANYTHING_IS_MADE_OR_SWEPT_AND_HELP_PRINTS_THE_TABLE',
      held,
      probeDetail(held, probes, `each child under --only draw-order in a tmpdir() holding one stale root: ${read.join('; ')}`),
      'issue #1174: `bun selftest.ts --help` started a whole one-process run on a shared machine, because an argument no reader ' +
        'claimed was ignored and ignoring it meant "run everything"; every argument is now claimed by one table or refused by name',
    );
  }

  return bad;
}
