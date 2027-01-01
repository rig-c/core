import { clipShapeOf, clipThrough, convexWhy, poseClipped } from '../../../src/core/clipping.ts';
import { readConstraintRecord, readConstraintTimelines } from '../../../src/core/constraints.ts';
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

  const constraintFaults: string[] = [];
  const inheritedIndex = (values: unknown[], index: number, entry: unknown): unknown[] =>
    Object.setPrototypeOf(values, Object.assign(Object.create(Array.prototype), { [index]: entry }));
  const boneNames = new Set(['root', 'constructor', '__proto__']);
  const parents = new Map([['constructor', 'root']]);
  const readIk = (bones: unknown[], problems: string[]) =>
    readConstraintRecord({ bones, target: '__proto__' }, 'ik', '__proto__', 'constraint "__proto__"', boneNames, parents, problems);
  for (const bones of [new Array(2), inheritedIndex(new Array(2), 1, '__proto__')]) {
    bones[0] = 'constructor';
    const problems: string[] = [];
    if (readIk(bones, problems) !== undefined || problems.length !== 1 || !problems[0].includes('bones[1] undefined is not a bone of this document')) {
      constraintFaults.push(`expected a refusal for non-own bones[1], got [${problems}]`);
    }
  }
  const cleanIk = readIk(['constructor'], constraintFaults);
  if (cleanIk?.kind !== 'ik' || cleanIk.bones[0] !== 'constructor') constraintFaults.push('lost the declared bone named "constructor"');

  const constraintNames = [{ name: '__proto__', kind: 'ik' }, { name: 'constructor', kind: 'transform' }] as const;
  const ik = (keys: unknown[]) => ({ name: '__proto__', keys });
  const transform = (keys: unknown[]) => ({ name: 'constructor', keys });
  const ikTarget = ik([{ time: 0, mix: 0.5 }]);
  const transformTarget = transform([{ time: 0, mixX: 0.25 }]);
  const collidingTimes = [{ time: 1 }, { time: 1 + 2 ** -25 }];
  const malformedConstraints: Array<[unknown, string]> = [
    [{ ik: Array(1) }, 'ik[0] names no constraint'],
    [{ ik: inheritedIndex(Array(1), 0, ikTarget) }, 'ik[0] names no constraint'],
    [{ ik: [ik(Array(1))] }, 'keys[0] is not an object'],
    [{ ik: [ik([{ time: 0, curve: Array(8) }, { time: 1 }])] }, 'curve is'],
    [{ ik: [ik(collidingTimes)] }, 'same Float32 time'],
    [{ transform: [transform(collidingTimes)] }, 'same Float32 time'],
    [{ ik: [ikTarget, ik([{ time: 0, mix: 0 }])] }, 'ik constraint "__proto__" is keyed by more than one target entry'],
    [{ transform: [transformTarget, transform([{ time: 0 }])] }, 'transform constraint "constructor" is keyed by more than one target entry'],
    [{ ['constructor']: [] }, 'field "constructor"'],
    [{ ik: [{ ...ikTarget, ['__proto__']: {} }] }, 'field "__proto__"'],
  ];
  for (const [value, expected] of malformedConstraints) {
    const problems: string[] = [];
    readConstraintTimelines(value, 'motion', constraintNames, problems);
    if (problems.length !== 1 || !problems[0].includes(expected)) constraintFaults.push(`expected "${expected}", got [${problems}]`);
  }
  const keyed = readConstraintTimelines({ ik: [ikTarget], transform: [transformTarget] }, 'motion', constraintNames, constraintFaults);
  if (keyed.ik[0]?.keys[0]?.values[0] !== 0.5 || keyed.transform[0]?.keys[0]?.values[1] !== 0.25) {
    constraintFaults.push('lost the declared constraint names or their dense key values');
  }
  const constraintsOK = constraintFaults.length === 0;
  say('CQ14_IK_AND_TRANSFORM_CONSTRAINTS_REFUSE_MALFORMED_BONE_AND_TIMELINE_ENTRIES', constraintsOK,
    probeDetail(constraintsOK, constraintFaults, `2 non-own bone entries and ${malformedConstraints.length} malformed timeline lists refused, 2 declared constraint names and dense keys read back`),
    'a missing bone, a skipped key or an ambiguous target changes which bone or value a constraint poses');
}
