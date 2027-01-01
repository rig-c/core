import { clipShapeOf, clipThrough, convexWhy, poseClipped } from '../../../src/core/clipping.ts';
import { readSliderTimelines } from '../../../src/core/constraints_slider.ts';
import { probeDetail } from '../../support/report.ts';
import type { CoreContext } from './context.ts';

export function checkReaderBoundaries(say: CoreContext['say']): void {
  const shape = (polygon: number[]) => ({ polygon, convex: false, inverse: false });
  const clipFaults: string[] = [];
  const malformed = [
    [0, 0, 3, 0, 0, 3, 1],
    ...[NaN, Infinity, 1e39].map((value) => [0, 0, 3, value, 0, 3]),
  ];
  for (const polygon of malformed) {
    const plan = clipShapeOf(shape(polygon));
    if (plan.kind !== 'refused' || !plan.why.includes(String(polygon.length === 7 ? 7 : polygon[3]))) {
      clipFaults.push(`expected a named refusal for [${polygon}], got ${JSON.stringify(plan)}`);
    }
    if (clipThrough(shape(polygon), [0, 0, 1, 0, 0, 1], [0, 1, 2], [0, 0, 1, 0, 0, 1]) !== null) {
      clipFaults.push(`drew through [${polygon}]`);
    }
    const rows = poseClipped([{ kind: 'clip', slot: 's', attachment: 'mask', active: true, end: null, ...shape(polygon) }], Math.fround);
    if (plan.kind === 'refused' && (convexWhy(polygon) !== plan.why || rows.rows !== null || rows.drawn !== null ||
        !rows.why?.includes(plan.why) || rows.drawnWhy !== rows.why)) clipFaults.push(`lost refusal for [${polygon}] in the draw walk`);
  }
  if (clipShapeOf(shape([0, 0, 3, 0, 3, 0, 0, 3])).kind !== 'convex') clipFaults.push('lost the consecutive repeat rule');
  const clipsOK = clipFaults.length === 0;
  say('CL07_MALFORMED_CLIP_COORDINATES_ARE_REFUSED_BEFORE_DECOMPOSITION', clipsOK,
    probeDetail(clipsOK, clipFaults, 'odd, nonfinite and overflowing polygons refused, consecutive repeat retained'),
    'dropping an unmatched coordinate or triangulating around a nonfinite one draws a different mask');

  const sliderFaults: string[] = [];
  const dial = (timelines: unknown[]) => ({ name: 'dial', timelines });
  const time = (keys: unknown[]) => dial([{ name: 'time', keys }]);
  const valid = time([{ time: 0, value: 0.5 }]);
  const cases: Array<[unknown[], string]> = [
    [Array(1), 'slider[0] names no slider'],
    [[dial(Array(1))], 'timelines[0]'],
    [[time(Array(1))], 'keys[0] is not an object'],
    [[time([{ time: 0, curve: Array(4) }, { time: 1 }])], 'curve is'],
    [[time([{ time: 1e39 }])], 'time 1e+39'],
    [[time([{ time: 0, value: -1e39 }])], 'value -1e+39'],
    [[time([{ time: 1 }, { time: 1 + 2 ** -25 }])], 'same Float32 time'],
    [[valid, valid], 'slider[1]'],
  ];
  const declared = [{ name: 'dial', kind: 'slider' }];
  for (const [value, expected] of cases) {
    const problems: string[] = [];
    readSliderTimelines(value, 'motion', declared, problems);
    if (problems.length !== 1 || !problems[0].includes(expected)) sliderFaults.push(`expected "${expected}", got [${problems}]`);
  }
  const clean = readSliderTimelines([valid], 'motion', declared, sliderFaults);
  if (clean.length !== 1 || clean[0].time?.[0]?.values[0] !== 0.5) sliderFaults.push('lost the valid time key');
  const slidersOK = sliderFaults.length === 0;
  say('CQ13_SLIDER_CONSTRAINT_TARGETS_AND_KEYS_MUST_SURVIVE_SAMPLING', slidersOK,
    probeDetail(slidersOK, sliderFaults, `${cases.length} malformed lists refused, one dense time key read back`),
    'a slider samples one target by name and stores its key times and values at Float32 precision');
}
