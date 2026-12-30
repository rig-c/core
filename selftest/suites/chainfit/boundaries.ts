import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ChainFitError, estimateChainFit, hingeLadder, type ChainFitOptions } from '../../../src/chainfit.ts';
import { solveFromDescendants } from '../../../src/chainfit/similarity.ts';
import { POSE_SPEC } from '../../../src/pose.ts';
import { probeDetail } from '../../support/report.ts';
import type { ChainFitFixture } from './fixture.ts';
import { partOf } from './measurements.ts';

function expectRefusal(faults: string[], run: () => unknown, expected: string): void {
  try {
    run();
    faults.push(`accepted input requiring "${expected}"`);
  } catch (err) {
    if (!(err instanceof ChainFitError) || !err.message.includes(expected)) {
      faults.push(`expected ChainFitError containing "${expected}", got ${String(err)}`);
    }
  }
}

export function runBoundaries(
  fixture: ChainFitFixture,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
): void {
  const anchorPath = join(fixture.dir, 'anchor-boundaries.json');
  const fit = (options: Partial<ChainFitOptions> = {}) => estimateChainFit({
    candidatePath: fixture.candidate, imagesDir: fixture.parts, framePath: fixture.setupPath,
    anchorPath, passes: 1, ...options,
  });
  const truth = fixture.setupTruth.get('trunk');
  if (!truth) throw new Error('missing setup truth for trunk');
  const placement = { x: truth.x, y: truth.y, rotationDeg: truth.rotationDeg, scale: truth.scale, residual: 0, unexplained: 0 };
  const anchor = (fields: Record<string, unknown>) => JSON.stringify({
    spec: POSE_SPEC,
    parts: [{ part: 'trunk.png', placement: { ...placement, ...fields }, refusal: null, ambiguous: false }],
  });
  writeFileSync(anchorPath, anchor({}));

  {
    const faults: string[] = [];
    const pinned = hingeLadder(12, 12);
    if (pinned.length !== 1 || pinned[0] !== 12) faults.push(`shut window gave [${pinned}]`);
    // The step-count tolerance used to turn this positive interval into a division by zero.
    const tiny = 1e-12;
    const rungs = hingeLadder(0, tiny);
    if (rungs.length !== 2 || rungs[0] !== 0 || rungs[1] !== tiny) faults.push(`tiny window gave [${rungs}]`);
    const report = fit({ hinge: { minDeg: 0, maxDeg: tiny } });
    const arm = partOf(report, 'arm');
    if (report.search.hinge.steps !== 2 || report.search.hinge.stepDeg !== tiny ||
        arm.role !== 'chain' || !Number.isFinite(arm.placement?.hingeDeg)) {
      faults.push(`walked ${JSON.stringify(report.search.hinge)}, arm ${arm.role} hinge ${arm.placement?.hingeDeg}`);
    }
    for (const [minDeg, maxDeg] of [[5, -5], [NaN, 2], [0, Infinity], [0, 361]]) {
      const expected = `hinge window [${minDeg}, ${maxDeg}]`;
      expectRefusal(faults, () => hingeLadder(minDeg, maxDeg), expected);
      expectRefusal(faults, () => fit({ hinge: { minDeg, maxDeg } }), expected);
    }
    const ok = faults.length === 0;
    say(
      'CF23_HINGE_WINDOWS_KEEP_TINY_ENDPOINTS_AND_REFUSE_INVALID_SPANS',
      ok,
      probeDetail(ok, faults, 'one pinned rung, two finite tiny-window rungs, invalid spans refused by both entry points'),
      'the hinge window in the report must describe the angles actually scored',
    );
  }

  {
    const faults: string[] = [];
    const report = fit({ hinge: { minDeg: 0, maxDeg: 0 }, minVisible: 0, minLeverPx: 0, stretch: 1 });
    if (report.search.minVisible !== 0 || report.inward.criterion.minLeverPx !== 0 ||
        report.search.stretch.ratio !== 1 || partOf(report, 'trunk').role !== 'anchor') {
      faults.push('valid boundary values or the eligible anchor were lost');
    }
    for (const [field, value] of [
      ['minVisible', -0.1], ['minVisible', 1.1], ['maxResidual', NaN], ['maxResidual', -1],
      ['minLeverPx', -1], ['anchorMaxResidual', -1], ['anchorMaxUnexplained', -1],
      ['stretch', 0.5], ['stretch', 1e200], ['passes', NaN], ['passes', 1.5],
    ] as const) {
      expectRefusal(faults, () => fit({ [field]: value }), `${field} is ${value}`);
    }
    const ok = faults.length === 0;
    say(
      'CF24_DIRECT_CALLS_REFUSE_INVALID_THRESHOLDS_STRETCH_AND_PASSES',
      ok,
      probeDetail(ok, faults, 'zero floors and unit stretch preserved, invalid search settings refused by field and value'),
      'the API must not let NaN disable a refusal or an inverted ratio silently pin stretch',
    );
  }

  {
    const faults: string[] = [];
    // Send overflow as a JSON number. Serialising Infinity would instead exercise null.
    for (const [field, token] of [
      ['x', '1e999'], ['y', 'null'], ['rotationDeg', '-1e999'], ['scale', '0'],
      ['residual', '-0.01'], ['unexplained', '-1e999'], ['unexplained', '1.01'],
    ] as const) {
      writeFileSync(anchorPath, anchor({ [field]: 'TOKEN' }).replace('"TOKEN"', token));
      expectRefusal(faults, fit, `anchor "trunk.png".placement.${field} is ${String(JSON.parse(token))}`);
    }
    const ok = faults.length === 0;
    say(
      'CF25_ANCHOR_COORDINATES_SCALE_AND_EVIDENCE_MUST_BE_USABLE',
      ok,
      probeDetail(ok, faults, 'the same trusted trunk with invalid geometry or evidence is refused by part and field'),
      'an invalid anchor would propagate to every descendant and non-finite placements would become null in JSON',
    );
  }

  {
    // Three collinear pivots can still fix a similarity. Collapse either side
    // of the correspondence and there is no angle or positive scale to read.
    const points = [-5, 0, 5].map(a => ({ local: { a, b: 0 }, X: 20, Y: 30 + 2 * a }));
    const solved = solveFromDescendants(points);
    const sameLocal = solveFromDescendants(points.map(p => ({ ...p, local: points[0].local })));
    const sameFrame = solveFromDescendants(points.map(p => ({ ...p, Y: 30 })));
    const ok = solved?.x === 20 && solved.y === 30 && solved.unit === 2 && solved.rotDeg === 90 &&
      sameLocal === null && sameFrame === null;
    say(
      'CF26_COLLINEAR_PIVOTS_FIX_A_SIMILARITY_BUT_COINCIDENT_PIVOTS_DO_NOT',
      ok,
      JSON.stringify({ solved, sameLocal, sameFrame }),
      'a line has a direction even when the triangle area is zero, a single point has none',
    );
  }
}
