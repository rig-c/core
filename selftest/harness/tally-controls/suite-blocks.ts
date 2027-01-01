import { partFaults, tallyFaults, type SuiteBlock, type SuitePart } from '../tally-cases.ts';
import { probeDetail } from '../../support/report.ts';
import { RunTally } from '../run-tally.ts';
import type { TallyReporter } from './gutter.ts';

function block(over: Partial<SuiteBlock>): SuiteBlock {
  return {
    key: 'suite',
    ran: true,
    controls: 3,
    quiet: 0,
    headers: 1,
    fails: 0,
    returned: 0,
    names: [],
    ...over,
  };
}

function gutterOf(...words: string[]): Map<string, number> {
  const counted = new Map<string, number>();
  for (const word of words) counted.set(word, (counted.get(word) ?? 0) + 1);
  return counted;
}

export function checkSuiteFloors(say: TallyReporter): void {
  /** A healthy run: two suites that ran, one that said out loud that it did not. */
  const healthy = [block({ key: 'alpha', controls: 2 }), block({ key: 'beta', controls: 3 }), block({ key: 'gamma', ran: false, controls: 0, quiet: 1 })];
  const healthyGutter = gutterOf('PASS', 'PASS', 'PASS', 'PASS', 'FAIL', 'SKIP');
  const healthyTotal = 5;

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
}

export function checkSuiteCounts(live: RunTally, say: TallyReporter): void {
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
}

export function checkSuiteParts(live: RunTally, say: TallyReporter): void {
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
}
