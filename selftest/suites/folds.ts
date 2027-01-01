import { reportCase } from '../support/report.ts';
import { runBoundaryControls } from './folds/boundaries.ts';
import { runFrameControls } from './folds/frames.ts';
import { runInspectControls } from './folds/inspect.ts';
import { runDegenerateControls } from './folds/degenerate.ts';
import { readFoldProbe } from './folds/readings.ts';

// ---------------------------------------------------------------------------
// folds — which mesh triangles turn over against the setup pose (issue #1383)
// ---------------------------------------------------------------------------

function runFoldsSuite(): number {
  console.log('\n── folds: which mesh triangles turn over against the setup pose (issue #1383) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const reading = readFoldProbe();
  runFrameControls(reading, say);
  runInspectControls(reading, say);
  runDegenerateControls(reading, say);
  runBoundaryControls(say);
  return bad;
}

export { runFoldsSuite };
