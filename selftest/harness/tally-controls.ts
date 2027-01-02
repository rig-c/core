import { readTallyHarnessSources } from '../support/harness-sources.ts';
import type { RunTally } from './run-tally.ts';
import { SUMMARY_EXTRA_FILES, SUMMARY_FILE, tallyHarnessBindings } from './tally-source.ts';
import { checkControlNames } from './tally-controls/control-names.ts';
import { checkCoreCorpus, type CoreCorpusControls } from './tally-controls/core-corpus.ts';
import { checkCorpusCoverage } from './tally-controls/corpus-coverage.ts';
import { checkFailureReturns } from './tally-controls/failure-returns.ts';
import { checkGutter } from './tally-controls/gutter.ts';
import { checkSourcePopulation } from './tally-controls/source-population.ts';
import { checkSuiteCounts, checkSuiteFloors, checkSuiteParts } from './tally-controls/suite-blocks.ts';
import { checkSummaryConstants } from './tally-controls/summary-constants.ts';
import { checkSummaryFigures } from './tally-controls/summary-figures.ts';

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
  { corpusCaseVerdict, corpusHoleLines, CORE_CORPUS_CASES, coreSuiteSourcePlant, coreCorpusReading, findTallySuiteFunction }: CoreCorpusControls,
): void {
  checkGutter(live, say);
  checkSuiteFloors(say);
  checkSuiteCounts(live, say);

  const { from, to } = checkSummaryFigures(runnerDir, say);
  checkSuiteParts(live, say);
  const harnessSources = readTallyHarnessSources(runnerDir);
  const bindings = tallyHarnessBindings(harnessSources);
  const summaryTree = bindings.trees.find((tree) => tree.fileName.replaceAll('\\', '/').endsWith(`/${SUMMARY_FILE}`));
  const extraSummaryTrees = SUMMARY_EXTRA_FILES.flatMap((rel) =>
    bindings.trees.filter((tree) => tree.fileName.replaceAll('\\', '/').endsWith(`/${rel}`)),
  );
  checkSummaryConstants(bindings, from, to, say, summaryTree, extraSummaryTrees);
  checkFailureReturns(live, say);
  checkControlNames(live, say);

  /**
   * The word a suite reports an absent corpus with.
   *
   * Not in `VERDICT_GUTTER` or `QUIET_GUTTER` and deliberately so: it is never a
   * gutter word, only a detail line ten spaces in, so the tally must not count it
   * and this scan must still be able to find it.
   */
  const HOLE_WORD = 'HOLE';
  const corpus = checkCorpusCoverage(bindings, HOLE_WORD, say);
  checkSourcePopulation(runnerDir, say);
  checkCoreCorpus(live, harnessSources, corpus, HOLE_WORD, say, {
    corpusCaseVerdict, corpusHoleLines, CORE_CORPUS_CASES, coreSuiteSourcePlant, coreCorpusReading, findTallySuiteFunction,
  });
}
