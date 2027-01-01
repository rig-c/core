import { reportCase } from '../support/report.ts';
import { runStampControls } from './cli/run-stamp.ts';
import { renderRunControls } from './cli/render-run.ts';
import { linkedOutControls } from './cli/linked-out.ts';
import { argumentBoundaryControls } from './cli/argument-boundaries.ts';
import { cliFlagControls } from './cli/flag-reads.ts';
import { buildControls } from './cli/build.ts';
import { helpContractControls } from './cli/help-contracts.ts';
import { explainArtControls } from './cli/explain-art.ts';
import { pageControls } from './cli/pages.ts';
import { skillsControls } from './cli/skills.ts';
import { renderCheckControls } from './cli/render-check.ts';
import { previewControls } from './cli/preview.ts';
import { helpCommandControls } from './cli/help-command.ts';
import { buildReportControls } from './cli/build-report.ts';
import { buildOutputBoundaryControls } from './cli/build-output-boundaries.ts';
import { reviewDelegateControls } from './cli/review-delegate.ts';
import { nonBlockingStdoutControls } from './cli/non-blocking-stdout.ts';

function runCliSuite(): number {
  console.log('\n── cli ergonomics (subprocess: bun cli.ts …) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const reportCorpusHole = (reason: string): void => {
    console.log(`          ⚠️ This is a HOLE in this run, not a pass — ${reason}`);
  };

  runStampControls(say);
  renderRunControls(say);
  linkedOutControls(say);
  cliFlagControls(say);
  argumentBoundaryControls(say);
  buildControls(say);
  helpContractControls(say, reportCorpusHole);
  explainArtControls(say);
  pageControls(say);
  skillsControls(say);
  renderCheckControls(say);
  previewControls(say);
  helpCommandControls(say);

  // The build report document (issue #1213): `build --report` and `repack --report`, through both entries.
  buildReportControls(say);
  buildOutputBoundaryControls(say);
  reviewDelegateControls(say);
  nonBlockingStdoutControls(say);
  return bad;
}

export { runCliSuite };
