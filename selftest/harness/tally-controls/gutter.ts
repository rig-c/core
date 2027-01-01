import { FAIL_GUTTER, QUIET_GUTTER, VERDICT_GUTTER, gutterWord } from '../tally-cases.ts';
import { reportCase } from '../../support/report.ts';
import type { RunTally } from '../run-tally.ts';

export type TallyReporter = (name: string, ok: boolean, detail: string, why: string) => void;

export function checkGutter(live: RunTally, say: TallyReporter): void {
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
}
