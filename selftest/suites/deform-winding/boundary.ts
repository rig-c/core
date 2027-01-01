import { DeformTimeline } from '@esotericsoftware/spine-core';
import { CoreInputError } from '../../../src/core/index.ts';
import { curveStorage, skeletonDataFromText, surveyDeformKeys } from '../../../src/deformmeasure.ts';
import { runDialBoundaryControls } from './dial-boundary.ts';
import type { Say } from './fold-controls.ts';

const atlas = 'page.png\nsize: 16,16\npaper\nbounds: 0,0,16,16\n';

function triangleText(placeholder: string, deform: unknown[]): string {
  return JSON.stringify({
    skeleton: { spine: '4.3.0' },
    bones: [{ name: 'root' }],
    slots: [{ name: 'slot', bone: 'root', attachment: placeholder }],
    skins: [{ name: 'suit', attachments: { slot: {
      [placeholder]: {
        type: 'mesh', name: 'leaf', path: 'paper', hull: 3,
        uvs: [0, 0, 1, 0, 0, 1], vertices: [0, 0, 8, 0, 0, 8], triangles: [0, 1, 2],
      },
    } } }],
    animations: { turn: { attachments: { suit: { slot: {
      [placeholder]: { deform },
    } } } } },
  });
}

function surveyTriangle(placeholder: string, offset: string) {
  const skeleton = triangleText(placeholder, [{ offset: 5, vertices: ['OFFSET'] }]).replace('"OFFSET"', offset);
  return surveyDeformKeys(skeletonDataFromText(skeleton, atlas));
}

function checkSpanCurves(say: Say): void {
  const run = (curve: number[] | undefined, time = 1, vertices = [0, 0, -24, 0, 0, -12]) => {
    const data = skeletonDataFromText(triangleText('leaf', [{ curve }, { time, vertices }]), atlas);
    const timeline = data.animations[0].timelines[0];
    if (!(timeline instanceof DeformTimeline)) throw new Error('expected a deform timeline for the triangle');
    return { timeline, survey: surveyDeformKeys(data) };
  };
  // The endpoints both have positive winding. Between them the two axes
  // cross zero at different fractions, so the triangle folds for 1/3 < p < 2/3.
  const cases = [
    { label: 'backtracking time', curve: [1.4, 0, -0.2, 0.2] },
    { label: 'repeated sample time', curve: [61 / 57, 0.1, 0, 0.7] },
    { label: 'nonmonotone fraction', curve: [0.2, 2, 0.8, -1] },
  ].map(({ label, curve }) => {
    const { timeline, survey } = run(curve);
    const fold = survey.spans[0]?.fold;
    const stored = Array.from(curveStorage(timeline));
    const times = stored.slice(2).filter((_, i) => i % 2 === 0);
    const values = stored.slice(2).filter((_, i) => i % 2 === 1);
    const repeated = times.slice(1).find((time, i) => time === times[i]);
    const planted = label === 'backtracking time'
      ? times.some((time, i) => i > 0 && time < times[i - 1])
      : label === 'repeated sample time'
        ? repeated !== undefined && Number.isFinite(timeline.getCurvePercent(repeated, 0))
        : values.some((value, i) => i > 0 && value < values[i - 1]);
    const fraction = fold ? timeline.getCurvePercent(fold.time, 0) : NaN;
    const ok = planted && survey.keys.length === 2 && survey.keys.every((key) => key.reversed.length === 0) &&
      fold != null && Math.abs(fold.percent - fraction) <= 1e-12 && fraction > 1 / 3 && fraction < 2 / 3 &&
      fold.measure.reversed.length === 1;
    return { ok, detail: `${label}: plant=${planted}, probe=${fold?.time}, runtime fraction=${fraction}` };
  });
  say(
    'DW87_A_SPAN_PROBES_THE_BEZIER_LEG_THE_RUNTIME_CAN_REACH',
    cases.every((row) => row.ok),
    cases.map((row) => row.detail).join(' | '),
    'storage-order search shadows a backwards leg; an interior repeated time or a reversing value does not invalidate a curve',
  );

  const where = 'animation "turn" skin "suit" slot "slot" attachment "leaf" keys 0–1';
  const overflow = [0.2, 0.25, 0.8, 1e40];
  const data = skeletonDataFromText(triangleText('leaf', [{ curve: overflow }, { time: 1 }]), atlas);
  const timeline = data.animations[0].timelines[0];
  if (!(timeline instanceof DeformTimeline)) throw new Error('expected a deform timeline for the overflow probe');
  const firstProbe = curveStorage(timeline)[2] / 2;
  const refusals = [
    { label: 'key time', curve: undefined, time: 1e40,
      expected: `${where} has non-finite deform span times (0, Infinity); expected finite key times` },
    { label: 'sample time', curve: [0.2, 0.25, 1e40, 0.75], time: 1,
      expected: `${where} has non-finite deform Bézier sample 2 time Infinity; expected a finite sample time` },
    { label: 'posed coordinate', curve: overflow, time: 1,
      expected: `mesh "leaf" at ${firstProbe}s has non-finite deformed coordinate 0: -Infinity` },
  ].map(({ label, curve, time, expected }) => {
    try {
      run(curve, time, [-16, 0, -16, 0, 0, -16]);
      return { ok: false, detail: `${label}: survey returned without a refusal` };
    } catch (error) {
      return { ok: error instanceof CoreInputError && error.message === expected, detail: `${label}: ${String(error)}` };
    }
  });
  say(
    'DW88_NONFINITE_SPAN_TIMES_ARE_NAMED_AND_POSED_COORDINATE_REFUSALS_STILL_REACH_THE_CALLER',
    refusals.every((row) => row.ok),
    refusals.map((row) => row.detail).join(' | '),
    'an infinite key or sample time used to erase the span; a sample fraction that reaches a non-finite pose still names the mesh coordinate',
  );
}

export function runBoundaryControls(say: Say): void {
  const placement = ['constructor', '__proto__'].map((placeholder) => {
    const { keys } = surveyTriangle(placeholder, '-16');
    const key = keys[0];
    const reversal = key?.reversed[0];
    const ok = keys.length === 1 && key !== undefined && key.placeholder === placeholder && key.attachment === 'leaf' &&
      key.skin === 'suit' && key.draw.under === 'suit' && key.draw.showsThisMesh && key.draw.blank === null &&
      key.reversed.length === 1 && reversal?.before === 32 && reversal.after === -32;
    return { placeholder, ok, actual: { placeholder: key?.placeholder, attachment: key?.attachment, skin: key?.skin,
      draw: key?.draw, reversals: key?.reversed, keys: keys.length } };
  });
  say(
    'DW82_SHADOWING_PLACEHOLDERS_NAME_THE_FOLDING_MESH_IN_ITS_OWN_SKIN',
    placement.every((row) => row.ok),
    placement.map((row) => `${row.placeholder}: ${JSON.stringify(row.actual)}`).join(' | '),
    'spine-core stores __proto__ as the slot dictionary prototype, so its enumeration returned the mesh under timelineAttachment',
  );

  const expected = 'mesh "leaf" at 0s has non-finite deformed coordinate 4: -Infinity';
  const refused = ['1e39', '1e400'].map((offset) => {
    try {
      const key = surveyTriangle('leaf', offset).keys[0];
      return { offset, ok: false, detail: `survey returned band ${key?.band} with ${key?.degenerate} degenerate triangle(s)` };
    } catch (error) {
      return { offset, ok: error instanceof CoreInputError && error.message === expected, detail: String(error) };
    }
  });
  say(
    'DW83_NON_FINITE_DEFORMED_COORDINATES_ARE_REFUSED_BEFORE_AREA_MEASUREMENT',
    refused.every((row) => row.ok),
    refused.map((row) => `${row.offset}: ${row.detail}`).join(' | '),
    'a finite double outside Float32 and a JSON exponent yielding Infinity both produced an infinite area band and hid the winding',
  );
  runDialBoundaryControls(say, atlas);
  checkSpanCurves(say);
}
