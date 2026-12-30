import { refusal } from '../../support/probe-refusal.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { type SkeletonData, type SliderData } from '@esotericsoftware/spine-core';
import {
  readerProperties,
  readerFixture,
  readerFixtureMotion,
  readerSlider,
  readerValue,
  type Say,
} from './fixture.ts';

export function checkLocalReaders(say: Say, data: SkeletonData, sliders: Map<string, SliderData>): void {
  // --- RD09: `local: true` is never the thing that gets refused -------------
  const localRange = (property: string, local: boolean): Record<string, unknown> => ({
    bones: [
      { name: 'root' },
      { name: 'block', parent: 'root', x: 0, y: 0, length: 12 },
      { name: 'dial', parent: 'root', x: 0, y: 40, length: 10 },
      { name: 'flag', parent: 'root', x: 40, y: 0, length: 20 },
    ],
    constraints: [
      { name: 'axis', type: 'slider', animation: 'wave', bone: 'dial', property, from: 0, to: 0.5, scale: 0.033333, local },
    ],
  });
  const localMotion = readerFixtureMotion();
  const refusedLocal: string[] = [];
  for (const property of readerProperties()) {
    const message = refusal(writeProbeRig(localRange(property, true)), localMotion);
    if (message !== null) refusedLocal.push(`${property}: ${message}`);
  }
  const worldRotateRefused = refusal(writeProbeRig(localRange('rotate', false)), localMotion);
  say(
    'RD09_the_same_range_compiles_under_local_true_for_all_six_while_the_rotate_world_twin_is_refused',
    refusedLocal.length === 0 && worldRotateRefused !== null && worldRotateRefused.includes('below 0°'),
    refusedLocal.length === 0
      ? 'six `local: true` sliders over -15°..15° all compiled; the `rotate` `local: false` twin was ' +
        (worldRotateRefused === null ? 'NOT refused — it compiled' : `refused: ${worldRotateRefused.slice(0, 120)}…`)
      : refusedLocal.join(' | '),
    '⛔ the compiler-side half of RD06, and it is not vacuous only because the twin IS refused: -15°..15° is ' +
      'exactly the range #405 refuses under `local: false`. Whatever stage 2 adds for the scale floor, this case ' +
      'has to keep passing for all six properties',
  );

  // --- RD10: `local: true` is a passthrough only on a free bone -------------
  const pinned = readerFixture(true);
  const freeRotate = readerValue(data, readerSlider(sliders, 'rotate-local'), { rotation: -500 });
  const pinnedRotate = readerValue(pinned.data, readerSlider(pinned.sliders, 'rotate-local'), { rotation: -500 }, { rotation: -500 });
  const freeScale = readerValue(data, readerSlider(sliders, 'scaleX-local'), { scaleX: -2 });
  const pinnedScale = readerValue(pinned.data, readerSlider(pinned.sliders, 'scaleX-local'), { scaleX: -2 }, { scaleX: -2 });
  say(
    'RD10_a_constrained_bone_reads_a_DECOMPOSITION_on_the_local_branch_not_the_authored_number',
    freeRotate === -500 && Math.abs(pinnedRotate + 140) < 1e-4 && freeScale === -2 && Math.abs(pinnedScale - 2) < 1e-9,
    `rotation -500 reads ${freeRotate} on a free bone and ${pinnedRotate} on one a transform constraint drives; ` +
      `scaleX -2 reads ${freeScale} free and ${pinnedScale} constrained`,
    '`Slider.update` calls `bone.appliedPose.validateLocalTransform` first, and on a bone a constraint moved that ' +
      'recomputes the local pose from the world matrix — `atan2Deg` for the angles, `Math.sqrt` for `scaleX`. The ' +
      'producible SET is unbounded either way, so the table stands; what does not is "`local: true` reads the ' +
      'number you authored", which is the repair every one of these refusals wants to name',
  );
}
