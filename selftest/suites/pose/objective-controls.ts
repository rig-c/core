import { errBilinear, levelOf, poseCoarseMinima, PoseError } from '../../../src/pose.ts';
import { Plate } from '../../../tools/plate.ts';
import type { Say } from './prepare-pose.ts';

export function objectiveControls(say: Say): void {
  const field = { cols: 3, rows: 1, stride: 1, scale: 1, residual: new Float64Array([0.2, 0.1, 0.3]), rotDeg: new Float64Array([0, 5, 0]) };
  const expected = [{ cx: 1.5, cy: 0.5, rotDeg: 5, scale: 1, residual: 0.1 }];
  const faults: string[] = [];
  const refusals: ReadonlyArray<[string, () => unknown]> = [
    ...[Infinity, NaN, -1, 0.5].map((radius): [string, () => unknown] => [
      `pose coarse minima suppressionCells ${radius}: expected a non-negative safe integer`,
      () => poseCoarseMinima(field, radius, 2),
    ]),
    ['pose coarse minima minimaPerScale NaN: expected a non-negative safe integer or Infinity', () => poseCoarseMinima(field, 0, NaN)],
    ['pose coarse minima support -1: expected a non-negative radius in level pixels or Infinity', () => poseCoarseMinima(field, 1, 2, -1)],
    ...[Infinity, NaN, 0, -1].map((stride): [string, () => unknown] => [
      `pose coarse minima field stride ${stride}: expected finite positive level pixels`,
      () => poseCoarseMinima({ ...field, stride }, 1, 2),
    ]),
    ['pose coarse minima field scale Infinity: expected finite positive frame pixels per part pixel', () => poseCoarseMinima({ ...field, scale: Infinity }, 1, 2)],
    ['pose coarse minima field 1.5x2: expected non-negative safe integer dimensions', () => poseCoarseMinima({ ...field, cols: 1.5, rows: 2 }, 1, 2)],
    ['pose coarse minima field 3x1: expected 3 residuals and rotations, got 3 residuals and 1 rotations', () => poseCoarseMinima({ ...field, rotDeg: new Float64Array(1) }, 1, 1)],
    ['pose coarse minima field cell (1, 0) rotation NaN: expected finite degrees for residual 0.1', () => poseCoarseMinima({ ...field, rotDeg: new Float64Array([0, NaN, 0]) }, 1, 1)],
  ];
  for (const [message, run] of refusals) {
    try {
      run();
      faults.push(`returned a result instead of refusing "${message}"`);
    } catch (error) {
      if (!(error instanceof PoseError) || error.message !== message) faults.push(`expected "${message}"; got ${String(error)}`);
    }
  }
  for (const [radius, keep, support] of [[1, 1, undefined], [1, Infinity, Infinity], [Number.MAX_SAFE_INTEGER, 1, Infinity]] as const) {
    if (JSON.stringify(poseCoarseMinima(field, radius, keep, support)) !== JSON.stringify(expected)) faults.push(`radius ${radius}, keep ${keep}, support ${support} changed the clean minimum`);
  }
  if (poseCoarseMinima(field, 0, 0, 0).length !== 0) faults.push('zero budget returned a minimum');
  const empty = { ...field, residual: new Float64Array(3).fill(Infinity) };
  if (poseCoarseMinima(empty, 1, 2).length !== 0) faults.push('unscanned cells returned a minimum');
  if (poseCoarseMinima({ ...field, cols: 0, residual: new Float64Array(), rotDeg: new Float64Array() }, 1, 2).length !== 0) {
    faults.push('empty field returned a minimum');
  }
  say('PO45_COARSE_MINIMA_REFUSES_MALFORMED_NEIGHBOURHOODS_AND_FIELDS', faults.length === 0, faults.join('; ') || `${refusals.length} named refusals; valid, zero and unbounded budgets and unscanned cells held`, 'Each accepted cell must have a real neighbourhood and a rotation the scan measured.');

  const plate = new Plate(1, 1);
  plate.data.set([12, 34, 56, 255]);
  const level = levelOf(plate, 1);
  let refused = false;
  try {
    errBilinear(level, plate, NaN, 0.5, 12, 34, 56);
  } catch (error) {
    refused = error instanceof PoseError && error.message === 'pose bilinear sample at (NaN, 0.5) with part RGB (12, 34, 56): expected a finite residual, got NaN';
  }
  const match = errBilinear(level, plate, 0.5, 0.5, 12, 34, 56);
  const outside = errBilinear(level, plate, -1, 0.5, 12, 34, 56);
  say('PO46_A_NONFINITE_BILINEAR_RESIDUAL_IS_REFUSED_BY_SAMPLE', refused && match === 0 && outside === 1, `NaN sample refused=${refused}; exact match=${match}; outside=${outside}`, 'NaN must not silently leave the sample with an unrecorded residual.');
}
