import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ChainFitError, estimateChainFit, hingeLadder, type ChainFitOptions } from '../../../src/chainfit.ts';
import { solveFromDescendants } from '../../../src/chainfit/similarity.ts';
import { POSE_SPEC } from '../../../src/pose.ts';
import type { SpineSkeletonJson } from '../../../src/types.ts';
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
  const anchorRow = { part: 'trunk.png', placement, refusal: null, ambiguous: false };
  const anchor = (fields: Record<string, unknown>) => JSON.stringify({
    spec: POSE_SPEC,
    parts: [{ ...anchorRow, placement: { ...placement, ...fields } }],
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

  const writeAnchorParts = (parts: unknown[]) => writeFileSync(anchorPath, JSON.stringify({ spec: POSE_SPEC, parts }));
  const pinned = () => fit({ hinge: { minDeg: 0, maxDeg: 0 } });
  {
    const faults: string[] = [];
    for (const [ambiguous, actual] of [[undefined, 'undefined'], [0, '0'], ['false', '"false"'], [null, 'null']] as const) {
      writeAnchorParts([{ ...anchorRow, ambiguous }]);
      expectRefusal(faults, pinned, `${anchorPath} parts[0].ambiguous is ${actual}; expected a boolean for placed part "trunk.png"`);
    }
    writeAnchorParts([{ ...anchorRow, ambiguous: undefined }, { ...anchorRow, placement: { ...placement, x: null } }]);
    expectRefusal(faults, pinned, 'anchor "trunk.png".placement.x is null; expected a finite number');
    writeAnchorParts([{ ...anchorRow, ambiguous: true }]);
    if (partOf(pinned(), 'trunk').anchorVerdict?.eligible !== false) faults.push('ambiguous true became eligible');
    const ok = faults.length === 0;
    say(
      'CF27_PLACED_ANCHORS_REQUIRE_A_BOOLEAN_AMBIGUITY_VERDICT',
      ok,
      probeDetail(ok, faults, 'four invalid verdicts refused, existing geometry refusal takes precedence, ambiguous true stays ineligible'),
      'absent and falsy values must not be interpreted as evidence that a placement is unique',
    );
  }
  {
    const faults: string[] = [];
    for (const name of ['trunk.png', 'alternate/trunk.png']) {
      writeAnchorParts([anchorRow, { ...anchorRow, part: name, placement: { ...placement, x: placement.x + 5 } }]);
      expectRefusal(faults, pinned,
        `${anchorPath} parts[1].part is "${name}" with basename "trunk.png", already used by placed parts[0]; ` +
          'expected a unique basename among placed parts');
    }
    writeAnchorParts([anchorRow, { part: 'alternate/trunk.png', placement: null }]);
    if (partOf(pinned(), 'trunk').role !== 'anchor') faults.push('a row without a placement displaced the anchor');
    const ok = faults.length === 0;
    say(
      'CF28_PLACED_ANCHOR_BASENAMES_MUST_BE_UNIQUE',
      ok,
      probeDetail(ok, faults, 'repeated name and different path refused, an unplaced row with the same basename allowed'),
      'two placements for one lookup key would let file order move the bone',
    );
  }

  const skeletonPath = join(fixture.dir, 'candidate-boundaries.json');
  const skel = JSON.parse(readFileSync(join(fixture.candidate, 'skeleton.json'), 'utf8')) as SpineSkeletonJson;
  const trunk = skel.skins[0].attachments.trunk.trunk;
  const fitCandidate = () => fit({ candidatePath: skeletonPath, hinge: { minDeg: 0, maxDeg: 0 } });
  writeAnchorParts([anchorRow]);
  {
    const faults: string[] = [];
    for (const [slot, attachment] of [
      ['trunk', 'constructor'], ['trunk', '__proto__'], ['constructor', 'prototype'], ['__proto__', 'constructor'],
    ] as const) {
      writeFileSync(skeletonPath, JSON.stringify({
        ...skel,
        slots: [{ name: slot, bone: 'trunk', attachment }],
        skins: [
          { name: 'first', attachments: slot === 'trunk' ? { trunk: {} } : {} },
          { name: 'second', attachments: { [slot]: { [attachment]: { ...trunk, path: 'trunk' } } } },
        ],
      }));
      try {
        const report = fitCandidate();
        const part = report.parts[0];
        if (report.candidate.drawn !== 1 || part?.slot !== slot || part.attachment !== attachment || part.role !== 'anchor') {
          faults.push(`${slot}/${attachment} resolved to ${JSON.stringify(part)}`);
        }
      } catch (err) {
        faults.push(`${slot}/${attachment}: ${String(err)}`);
      }
    }
    const ok = faults.length === 0;
    say(
      'CF29_SETUP_SLOT_AND_ATTACHMENT_LOOKUPS_USE_OWN_KEYS',
      ok,
      probeDetail(ok, faults, 'four later-skin placements found despite inherited names in the first skin'),
      'an inherited slot or attachment must not hide a later skin that declares the actual region',
    );
  }
  {
    const faults: string[] = [];
    writeFileSync(skeletonPath, JSON.stringify({ ...skel, bones: [null, ...skel.bones.slice(1)] }));
    expectRefusal(faults, fitCandidate, `${skeletonPath} bones[0] is null; expected a bone object`);
    const ok = faults.length === 0;
    say(
      'CF30_NULL_CANDIDATE_BONE_IS_REFUSED_BY_INDEX',
      ok,
      probeDetail(ok, faults, 'null bone refused with the candidate path and array index'),
      'a missing bone record must be diagnosed before the hierarchy reads its name',
    );
  }
  {
    const faults: string[] = [];
    writeFileSync(skeletonPath, JSON.stringify({ ...skel, slots: [{ name: 'trunk', bone: 'trunk', attachment: 'trunk' }] }));
    writeFileSync(anchorPath, anchor({ scale: 1e39 }));
    const wide = partOf(fitCandidate(), 'trunk');
    if (wide.role !== 'anchor' || wide.placement?.scale !== 1e39) faults.push('finite scale outside the Float32 range was lost');
    writeFileSync(anchorPath, anchor({ scale: 1e308 }));
    expectRefusal(faults, fitCandidate, 'slot "trunk" placement.scale is Infinity; expected a finite number');
    const ok = faults.length === 0;
    say(
      'CF31_NONFINITE_REPORT_PLACEMENT_IS_REFUSED_BY_SLOT_AND_FIELD',
      ok,
      probeDetail(ok, faults, 'finite double scale retained and measured placement overflow refused'),
      'finite inputs can overflow report arithmetic, and JSON would silently replace the result with null',
    );
  }
  {
    const faults: string[] = [];
    for (const refusal of [undefined, 'bad', {}, { reason: '', detail: 'x' }, { reason: 'no-match', detail: 1 }]) {
      writeAnchorParts([{ ...anchorRow, refusal }]);
      expectRefusal(faults, pinned, `${anchorPath} parts[0].refusal is`);
    }
    const ok = faults.length === 0;
    say(
      'CF32_PLACED_ANCHORS_REQUIRE_A_VALID_REFUSAL_SHAPE',
      ok,
      probeDetail(ok, faults, 'missing and malformed refusal values refused on placed anchor rows'),
      'a corrupted anchor file must not silently demote a placed part to ineligible via a failed null check',
    );
  }
  {
    const faults: string[] = [];
    writeFileSync(skeletonPath, JSON.stringify({
      ...skel,
      bones: [skel.bones[0], { ...skel.bones[0] }],
    }));
    expectRefusal(faults, fitCandidate, `duplicates bones[0]`);
    writeFileSync(skeletonPath, JSON.stringify({ ...skel, bones: ['root', ...skel.bones.slice(1)] }));
    expectRefusal(faults, fitCandidate, `${skeletonPath} bones[0] is string; expected a bone object`);
    writeFileSync(skeletonPath, JSON.stringify({
      ...skel,
      slots: [{ name: 'trunk', bone: 'trunk', attachment: 'trunk' }],
      skins: [{ name: 'default', attachments: { trunk: { trunk: null } } }],
    }));
    expectRefusal(faults, fitCandidate, 'slot "trunk" attachment "trunk" is null; expected an attachment object');
    const ok = faults.length === 0;
    say(
      'CF33_DUPLICATE_BONES_AND_MALFORMED_CONTAINERS_ARE_REFUSED',
      ok,
      probeDetail(ok, faults, 'duplicate bone name, non-object bone, and null attachment entry refused by ChainFitError'),
      'skeleton shape faults must fail by name instead of overwriting map entries or throwing raw TypeError',
    );
  }
  {
    const faults: string[] = [];
    writeFileSync(skeletonPath, JSON.stringify({ ...skel, slots: [{ name: 'trunk', bone: 'trunk', attachment: 'trunk' }] }));
    expectRefusal(
      faults,
      () => estimateChainFit({
        candidatePath: skeletonPath,
        imagesDir: fixture.dir,
        framePath: fixture.setupPath,
        hinge: { minDeg: 0, maxDeg: 0 },
      }),
      'no drawn slot produced a usable part image',
    );
    const ok = faults.length === 0;
    say(
      'CF34_ALL_UNUSABLE_PARTS_REFUSE_WITH_CHAINFIT_ERROR',
      ok,
      probeDetail(ok, faults, 'internal anchor pass refuses with ChainFitError when no drawn slot yields a plate'),
      'falling through to estimatePose surfaced PoseError with the wrong command prefix',
    );
  }
}
