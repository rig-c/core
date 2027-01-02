import { SUMMARY_START, SUMMARY_END, summaryOnlyConstants, tallyHarnessBindings, type ConstantScan } from '../tally-source.ts';
import type { TallyReporter } from './gutter.ts';

export function checkSummaryConstants(
  bindings: ReturnType<typeof tallyHarnessBindings>,
  from: number,
  to: number,
  say: TallyReporter,
  summaryTree = bindings.runner,
  extraSummaryTrees: NonNullable<Parameters<typeof summaryOnlyConstants>[4]> = [],
): void {
  // --- TY13: no figure lives in a constant only the summary reads -----------
  const constants = from < 0 || to < 0 ? null : summaryOnlyConstants(bindings, from + SUMMARY_START.length, to, summaryTree, extraSummaryTrees);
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
}
