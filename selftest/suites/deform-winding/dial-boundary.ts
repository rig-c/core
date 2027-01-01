import { CoreInputError, readModel } from '../../../src/core/index.ts';
import { skeletonDataFromText, surveyDeformKeys, surveyOfModel } from '../../../src/deformmeasure.ts';
import type { Say } from './fold-controls.ts';

/** One folding key on an unweighted mesh, independent of the slider's driving bone. */
function triangleDial(atlas: string, time: number, scaleX?: number) {
  const bones = [{ name: 'root' }, { name: 'knob', parent: 'root', scaleX }];
  const dial = { name: 'dial', animation: 'turn', ...(scaleX === undefined ? {} : { bone: 'knob', property: 'scaleX' }) };
  const xy = [0, 0, 8, 0, 0, 8];
  const mesh = { name: 'leaf', path: 'paper', hull: 3, uvs: [0, 0, 1, 0, 0, 1], triangles: [0, 1, 2] };
  const lastY = xy.length - 1;
  const deform = [{ time, offset: lastY, vertices: [-2 * xy[lastY]] }];
  const skeletonText = JSON.stringify({
    skeleton: { spine: '4.3.0' },
    bones,
    slots: [{ name: 'slot', bone: 'root', attachment: 'leaf' }],
    constraints: [{ type: 'slider', ...dial }],
    skins: [{ name: 'default', attachments: { slot: { leaf: { ...mesh, type: 'mesh', vertices: xy } } } }],
    animations: { turn: { attachments: { default: { slot: { leaf: { deform } } } } } },
  });
  const modelText = JSON.stringify({
    spec: 'rigc-compiled/1', referenceScale: 100, bones,
    slots: [{ name: 'slot', bone: 'root', setup: 'leaf' }],
    skins: [{
      name: 'default', bones: [], constraints: {},
      attachments: { slot: { leaf: { ...mesh, kind: 'mesh', vertices: { weighted: false, xy } } } },
    }],
    constraints: [{ kind: 'slider', declaredIn: 'rig', ...dial }],
    animations: [{
      name: 'turn', duration: time, bones: [], slots: [],
      constraints: { ik: [], transform: [], path: [], physics: [], slider: [] },
      attachments: [{ name: 'default', slots: [{ name: 'slot', attachments: [{ name: 'leaf', deform }] }] }],
      drawOrder: [], events: [],
    }],
    events: [], images: {}, pageGrids: [], droppedStates: [], absentParts: [], meshBones: [], meshes: [],
    physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: '0'.repeat(64) },
  });
  return {
    'spine-core': () => surveyDeformKeys(skeletonDataFromText(skeletonText, atlas)),
    model: () => surveyOfModel(readModel(modelText), new Set()),
  };
}

function expectRefusal(read: () => unknown, expected: string) {
  try {
    read();
    return { ok: false, detail: 'survey returned with no refusal' };
  } catch (error) {
    return { ok: error instanceof CoreInputError && error.message === expected, detail: String(error) };
  }
}

export function runDialBoundaryControls(say: Say, atlas: string): void {
  const setupOverflow = Object.entries(triangleDial(atlas, 0.5, 1e155)).map(([side, read]) => {
    const { ok, detail } = expectRefusal(read, 'slider "dial" reads non-finite setup value Infinity from knob.scaleX (world)');
    return { ok, detail: `${side}: ${detail}` };
  });
  say(
    'DW84_A_NON_FINITE_SETUP_READING_CANNOT_SILENTLY_USE_THE_TRACK_FRAME',
    setupOverflow.every((row) => row.ok),
    setupOverflow.map((row) => row.detail).join(' | '),
    'the world-scale reader overflows while the mesh on the root bone remains finite, so both suppliers formerly measured a track pose',
  );

  const time = 2 ** 25;
  const longDials = Object.entries(triangleDial(atlas, time)).map(([side, read]) => {
    const { keys, trianglesMeasured } = read();
    const key = keys[0];
    const dial = key?.dial ?? null;
    const ok = keys.length === 1 && key.time === time && key.reach.kind === 'slider' && key.reach.bone === null &&
      dial !== null && dial.driven === time && dial.applied === time && dial.beyondLimit === null && !dial.unreachable &&
      key.draw.blank === null && trianglesMeasured === 1 && key.reversed.length === 1;
    return { ok, detail: `${side}: ${JSON.stringify(dial)}, reversals=${key?.reversed.length}` };
  });
  say(
    'DW85_DIRECT_SLIDER_TIME_CAN_PASS_THE_BONE_DRIVE_BOUND_AND_STILL_MEASURE_A_FOLD',
    longDials.every((row) => row.ok),
    longDials.map((row) => row.detail).join(' | '),
    'the key time is exactly representable in float32 and the old bone drive guard replaced it with the setup pose',
  );

  const timeOverflow = triangleDial(atlas, 1e39);
  const roundTrip = expectRefusal(timeOverflow['spine-core'], 'slider "dial" cannot pose animation "turn" at non-finite time Infinity');
  const model = expectRefusal(timeOverflow.model,
    'the model document: 1 problem(s): animations[0] "turn".attachments[0].slots[0].attachments[0] "default/slot/leaf".deform[0]: time 1e+39 stores as Infinity, expected a finite float32 time');
  say(
    'DW86_A_SLIDER_KEY_TIME_OVERFLOWING_FLOAT32_IS_REFUSED_BY_BOTH_SUPPLIERS',
    roundTrip.ok && model.ok,
    `spine-core: ${roundTrip.detail} | model: ${model.detail}`,
    'the round trip stores Infinity and used to report an unreachable setup pose while the model already refused the key at read time',
  );
}
