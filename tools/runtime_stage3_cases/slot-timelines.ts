import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readModel, underNoSkin } from '../../src/core/index.ts';
import { poseRawSetup } from '../../src/core/raw.ts';
import { compileRuntime, RuntimePose } from '../../src/runtime/index.ts';
import { runtimeOfTexts } from '../core_gate.ts';
import { allocationPerFrame, stepAgainstTrack } from '../runtime_poser_cases.ts';
import { poseDiffProblems } from './pose-diff.ts';
import { runtimeCasesRoot, type Say } from './shared.ts';
import { darkColourProbe, drawOrderProbe } from './slot-fixtures.ts';

export function slotTimelineCases(say: Say): void {
  const drawFixtures: Array<[string, string]> = [];
  for (const tFirst of [0, 0.2]) {
    for (const sFirst of [0, 0.25]) {
      for (const sliderMix of [undefined, 0, 0.5, 1, -0.3]) {
        for (const secondSliderMix of [undefined, 0, 0.75]) {
          if (sliderMix === undefined && secondSliderMix !== undefined) continue;
          const label = `tFirst=${tFirst},sFirst=${sFirst},s1=${sliderMix ?? 'none'},s2=${secondSliderMix ?? 'none'}`;
          drawFixtures.push([label, drawOrderProbe({ trackFirstKeyTime: tFirst, sliderFirstKeyTime: sFirst, sliderMix, secondSliderMix })]);
        }
      }
    }
  }

  // --- RP34: draw-order timelines, slider draw-order, and looping wraps match the oracle at tolerance 0 ---
  {
    const problems: string[] = [];
    let totalPoses = 0;
    let totalValues = 0;
    let wrapSteps = 0;
    const loopDeltas = Array.from({ length: 120 }, (_, f) => 0.015 + ((f * 6151) % 73) / 1000);
    for (const [label, text] of drawFixtures) {
      const row = runtimeOfTexts(label, text, '');
      totalPoses += row.poses;
      totalValues += row.values;
      if (row.verdict !== 'IDENTICAL' && problems.length < 5) problems.push(`${label}: ${row.verdict} — ${row.why}`);
      const w = stepAgainstTrack(text, 'shuffle', loopDeltas);
      totalPoses += w.poses;
      totalValues += w.values;
      wrapSteps += loopDeltas.length;
      if (w.first !== null && problems.length < 5) problems.push(`${label} loop: ${w.first}`);
    }
    // Verify in-place mutation of pose.drawOrder and wrap restoration before a non-zero first key (time < 0.2 after wrap).
    const wrapDoc = underNoSkin(readModel(drawOrderProbe({ trackFirstKeyTime: 0.2 })));
    const wrapModel = compileRuntime(wrapDoc);
    const wrapPose = new RuntimePose(wrapModel);
    const refOrder = wrapPose.drawOrder;
    wrapPose.setupPose();
    if (wrapPose.drawOrder !== refOrder) problems.push('setupPose replaced pose.drawOrder typed array');
    problems.push(...poseDiffProblems(wrapPose, poseRawSetup(wrapDoc)));
    wrapPose.setAnimation('shuffle');
    wrapPose.apply(0.3);
    if (wrapPose.drawOrder !== refOrder || [...wrapPose.drawOrder].join(',') !== '1,4,2,0,3') {
      problems.push(`at t=0.3 expected drawOrder 1,4,2,0,3, got ${[...wrapPose.drawOrder].join(',')}`);
    }
    // Step across duration=1.0 into t=0.05 (before first key 0.2): drawOrder must restore setup order 0,1,2,3,4 in place.
    wrapPose.step(0.3);
    wrapPose.step(0.75);
    if (wrapPose.drawOrder !== refOrder || [...wrapPose.drawOrder].join(',') !== '0,1,2,3,4') {
      problems.push(`after wrap to t=${wrapPose.time} (< 0.2) expected setup drawOrder 0,1,2,3,4, got ${[...wrapPose.drawOrder].join(',')}`);
    }
    wrapPose.step(0.25);
    if (wrapPose.drawOrder !== refOrder || [...wrapPose.drawOrder].join(',') !== '1,4,2,0,3') {
      problems.push(`after advancing past first key to t=${wrapPose.time} expected 1,4,2,0,3, got ${[...wrapPose.drawOrder].join(',')}`);
    }
    say(
      'RP34_DRAW_ORDER_TIMELINES_SLIDER_DRAW_ORDER_AND_LOOP_WRAPS_MATCH_ORACLE_AT_ZERO',
      problems,
      `${drawFixtures.length} draw-order fixtures (${totalPoses} poses / ${totalValues} values at tolerance 0, sample grid + ${wrapSteps} looping steps across wraps): before-first-key setup restore, multiple positive/negative offsets, empty restore key, slider draw-order at setup and in animation (mix 0 / nonzero / two sliders), drawn attachments in draw order, and in-place pose.drawOrder buffer identity`,
    );
  }

  const darkFixtures: Array<[string, string]> = [];
  for (const timelineKind of ['rgba2', 'rgb2'] as const) {
    for (const curveKind of ['linear', 'stepped', 'bezier'] as const) {
      for (const firstKeyTime of [0, 0.25]) {
        for (const sliderMix of [undefined, 0, 0.375, 1]) {
          for (const overlap of [false, true]) {
            const label = `${timelineKind}/${curveKind}/t0=${firstKeyTime}/s=${sliderMix ?? 'none'}/ov=${overlap}`;
            darkFixtures.push([label, darkColourProbe({ timelineKind, curveKind, firstKeyTime, sliderMix, overlap })]);
          }
        }
      }
    }
  }

  // --- RP35: dark-colour timelines (rgba2, rgb2) and slider dark-colour match the oracle at tolerance 0 ---
  {
    const problems: string[] = [];
    let totalPoses = 0;
    let totalValues = 0;
    const loopDeltas = Array.from({ length: 80 }, (_, f) => 0.018 + ((f * 4999) % 61) / 1000);
    for (const [label, text] of darkFixtures) {
      const row = runtimeOfTexts(label, text, '');
      totalPoses += row.poses;
      totalValues += row.values;
      if (row.verdict !== 'IDENTICAL' && problems.length < 5) problems.push(`${label}: ${row.verdict} — ${row.why}`);
      const w = stepAgainstTrack(text, 'tint', loopDeltas);
      totalPoses += w.poses;
      totalValues += w.values;
      if (w.first !== null && problems.length < 5) problems.push(`${label} loop: ${w.first}`);
    }
    // Verify in-place pose.dark buffer identity and setup dark restoration across loop wrap before firstKeyTime=0.25.
    const doc = underNoSkin(readModel(darkColourProbe({ timelineKind: 'rgba2', curveKind: 'linear', firstKeyTime: 0.25 })));
    const pose = new RuntimePose(compileRuntime(doc));
    const refDark = pose.dark;
    pose.setupPose();
    const setupDark0 = [pose.dark[0], pose.dark[1], pose.dark[2]];
    pose.setAnimation('tint');
    pose.step(0.5);
    if (pose.dark !== refDark || pose.dark[0] === setupDark0[0]) problems.push('step(0.5) did not update pose.dark in place');
    pose.step(0.6); // wraps to 0.1 (< 0.25), restoring setupDark0
    if (pose.dark !== refDark || !Object.is(pose.dark[0], setupDark0[0]) || !Object.is(pose.dark[1], setupDark0[1]) || !Object.is(pose.dark[2], setupDark0[2])) {
      problems.push(`after wrap to t=${pose.time} (< 0.25), pose.dark did not restore setup dark colour`);
    }
    say(
      'RP35_DARK_COLOUR_RGBA2_AND_RGB2_TIMELINES_AND_SLIDERS_MATCH_ORACLE_AT_ZERO',
      problems,
      `${darkFixtures.length} dark-colour fixtures (${totalPoses} poses / ${totalValues} values at tolerance 0, sample grid + 80 looping steps each): rgba2 and rgb2, linear/stepped/overshooting-Bezier clamp01, before-first-key setup dark restore, overlapping slot timelines, inactive-bone slot gate, slider mix 0 / 0.375 / 1 exact, and in-place pose.dark buffer identity`,
    );
  }

  // --- RP36: red-then-green controls for draw-order and dark-colour timelines (both counts reported) ---
  {
    const problems: string[] = [];
    let drawRed = 0;
    let drawGreen = 0;
    for (const [label, text] of drawFixtures) {
      const planted = runtimeOfTexts(`${label} (omitDrawOrder)`, text, '', { omitDrawOrder: true });
      const clean = runtimeOfTexts(`${label} (clean)`, text, '');
      if (planted.verdict === 'DIFF' && ((planted.why ?? '').includes('draw order') || (planted.why ?? '').includes('drawOrder') || (planted.why ?? '').includes('attachment'))) drawRed++;
      else if (problems.length < 4) problems.push(`omitDrawOrder on ${label}: expected DIFF on drawOrder/attachments, got ${planted.verdict} — ${planted.why}`);
      if (clean.verdict === 'IDENTICAL') drawGreen++;
      else if (problems.length < 4) problems.push(`clean on ${label}: expected IDENTICAL, got ${clean.verdict} — ${clean.why}`);
    }
    let darkRed = 0;
    let darkGreen = 0;
    for (const [label, text] of darkFixtures) {
      const planted = runtimeOfTexts(`${label} (omitDarkColour)`, text, '', { omitDarkColour: true });
      const clean = runtimeOfTexts(`${label} (clean)`, text, '');
      if (planted.verdict === 'DIFF' && (planted.why ?? '').includes('slot')) darkRed++;
      else if (problems.length < 4) problems.push(`omitDarkColour on ${label}: expected DIFF on slot dark colour, got ${planted.verdict} — ${planted.why}`);
      if (clean.verdict === 'IDENTICAL') darkGreen++;
      else if (problems.length < 4) problems.push(`clean on ${label}: expected IDENTICAL, got ${clean.verdict} — ${clean.why}`);
    }
    say(
      'RP36_DRAW_ORDER_AND_DARK_COLOUR_PLANTS_ARE_RED_WHEN_PLANTED_AND_GREEN_WHEN_UNPLANTED',
      problems,
      `omitDrawOrder plant: ${drawRed}/${drawFixtures.length} RED (DIFF on drawOrder/attachments) when planted, ${drawGreen}/${drawFixtures.length} GREEN (IDENTICAL, 0 RED) when unplanted; omitDarkColour plant: ${darkRed}/${darkFixtures.length} RED (DIFF on slot dark colour) when planted, ${darkGreen}/${darkFixtures.length} GREEN (IDENTICAL, 0 RED) when unplanted`,
    );
  }

  // --- RP37: steady-state frame allocation on draw-order + dark-colour rigs is 0 B/frame ---
  {
    const problems: string[] = [];
    const work = mkdtempSync(join(tmpdir(), 'runtime-stage5-'));
    const root = runtimeCasesRoot;
    const details: string[] = [];
    try {
      const drawFile = join(work, 'draw-order-slider.model.json');
      writeFileSync(drawFile, drawOrderProbe({ trackFirstKeyTime: 0.2, sliderFirstKeyTime: 0.25, sliderMix: 0.5, secondSliderMix: 0.75 }));
      const darkFile = join(work, 'dark-colour-slider.model.json');
      writeFileSync(darkFile, darkColourProbe({ timelineKind: 'rgba2', curveKind: 'bezier', firstKeyTime: 0.25, sliderMix: 0.375, overlap: true }));
      const targets: Array<[string, string, string]> = [
        ['draw-order+slider+deform probe', drawFile, 'shuffle'],
        ['dark-colour+slider+draw-order probe', darkFile, 'tint'],
      ];
      for (const [label, file, animation] of targets) {
        const clean = allocationPerFrame(root, file, animation, 'none');
        const planted = allocationPerFrame(root, file, animation, 'object');
        details.push(`${label} "${animation}": ${clean.said}, plant ${planted.said}`);
        if (clean.bytes !== 0) problems.push(`${label} clean: ${clean.said}`);
        if (planted.bytes === null || planted.bytes < 16) problems.push(`${label} plant: ${planted.said}`);
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
    say('RP37_DRAW_ORDER_AND_DARK_COLOUR_STEADY_STATE_ZERO_ALLOCATION', problems, details.join('; '));
  }
}
