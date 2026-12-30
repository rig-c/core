import { reportCase } from '../support/report.ts';
import { buildChainFitFixture } from './chainfit/fixture.ts';
import { runOutward } from './chainfit/outward.ts';
import { runInward } from './chainfit/inward.ts';
import { runRelocation } from './chainfit/relocation.ts';
import { runBoundaries } from './chainfit/boundaries.ts';
import { runHinge } from './chainfit/hinge.ts';

/**
 * The chain-fit suite, one control per behaviour the instrument claims.
 *
 * Where a control could pass for the wrong reason it carries its own deliberate
 * break beside it — the visibility floor is checked with the floor turned off, the
 * one-degree-of-freedom claim is checked by pinning the hinge window shut, and the
 * masking claim is checked against `pose` on the same frame, which is the same
 * objective with the occluders left in.
 */
function runChainFitSuite(): number {
  console.log('\n── reading a pose through the rig: chainfit (issue #284) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const fixture = buildChainFitFixture();
  const posed = runOutward(fixture, say);
  runInward(fixture, posed, say);
  runRelocation(say);
  runHinge(fixture, posed, say);
  runBoundaries(fixture, say);

  return bad;
}

export { runChainFitSuite };
