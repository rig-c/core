import {
  buildTurnRig,
  turnRow,
  gateTurn,
  turnDeformBlock,
  turnRefusal,
} from '../../support/weighted-turn-probes.ts';
import { surveyDeformKeys, skeletonDataFromText, unreachableWhy } from '../../../src/deformmeasure.ts';
import { Skeleton, AnimationState, AnimationStateData, Physics } from '@esotericsoftware/spine-core';
import { firstFew, probeDetail } from '../../support/report.ts';
import { A39 } from '../../support/mesh-geometry-probes.ts';
import { type Say, type foldControls } from './fold-controls.ts';

export function sliderFrames(say: Say, foldCases: ReturnType<typeof foldControls>) {
  const { fadeOverTheFold } = foldCases;

  // --- the frame, when a slider applies the animation (issue #407) ----------
  //
  // 🚨 Everything above poses the animation on a track. An animation a SLIDER
  // applies is never played that way, and posing it as though it were is the
  // frame that never occurs: the dial picks the time, so the key's time and the
  // applied time are one number, and a slider sitting at its neutral while A39
  // walks the keys overwrites the very alpha the key set (issue #405's second
  // clause). It refused `gallery/look` on a rig that is correct.
  //
  // The mapping the fixture states is deliberately non-degenerate in all three
  // of its terms — `from: -20`, `to: 0.25`, `scale: 0.03` — because a mapping
  // with `to: 0` or `scale: 1` in it is one a dropped or mis-signed term would
  // still get right, and the whole of DW20 is that the inversion is the real one.
  const DIAL_FROM = -20;
  const DIAL_TO = 0.25;
  const DIAL_SCALE = 0.03;
  const dialSlider = {
    name: 'dial',
    animation: 'turn',
    bone: 'knob',
    property: 'rotate',
    from: DIAL_FROM,
    to: DIAL_TO,
    scale: DIAL_SCALE,
    local: true,
    additive: true,
  };
  /** `Slider.update`'s line solved for the value, derived HERE and not imported. */
  const dialValueFor = (time: number): number => DIAL_FROM + (time - DIAL_TO) / DIAL_SCALE;

  const drivenBuild = buildTurnRig(turnRow(40), { tracks: fadeOverTheFold, sliders: [dialSlider] });
  const driven = gateTurn(drivenBuild);
  const drivenSurvey = surveyDeformKeys(
    skeletonDataFromText(drivenBuild.result.skeletonText, drivenBuild.result.atlasText),
  );
  const drivenBlock = turnDeformBlock(drivenBuild);
  // ⭐ The independent oracle, and the reason this case is not a self-comparison:
  // the two frames are built HERE, out of spine-core, and the slot's alpha is
  // read off each of them without the survey being involved at all. The old
  // frame plays `turn` on track 0 while the dial sits at its neutral; the new one
  // plays nothing and moves the dial to the value the arithmetic above names.
  const alphaOnTrack = (time: number): number => {
    const skeleton = new Skeleton(
      skeletonDataFromText(drivenBuild.result.skeletonText, drivenBuild.result.atlasText),
    );
    const state = new AnimationState(new AnimationStateData(skeleton.data));
    state.setAnimation(0, 'turn', false);
    skeleton.setupPose();
    skeleton.update(0);
    skeleton.updateWorldTransform(Physics.reset);
    state.update(time);
    state.apply(skeleton);
    skeleton.update(time);
    skeleton.updateWorldTransform(Physics.update);
    return skeleton.slots[0].appliedPose.color.a;
  };
  const alphaOnDial = (value: number): number => {
    const skeleton = new Skeleton(
      skeletonDataFromText(drivenBuild.result.skeletonText, drivenBuild.result.atlasText),
    );
    skeleton.setupPose();
    skeleton.update(0);
    const knob = skeleton.bones.find((b) => b.data.name === 'knob');
    if (knob !== undefined) knob.pose.rotation = value;
    skeleton.updateWorldTransform(Physics.reset);
    return skeleton.slots[0].appliedPose.color.a;
  };
  const foldTime = drivenSurvey.keys[1]?.time ?? 0.5;
  const trackAlpha = alphaOnTrack(foldTime);
  const dialAlpha = alphaOnDial(dialValueFor(foldTime));
  const drivenDials = drivenSurvey.keys.map((k) => k.dial);
  const inversionExact = drivenSurvey.keys.every(
    (k) => k.dial !== null && Math.abs(k.dial.value - dialValueFor(k.time)) <= 1e-9,
  );
  const landsOnTheKey = drivenSurvey.keys.every(
    (k) => k.dial !== null && !k.dial.unreachable && Math.abs(k.dial.applied - k.time) <= 1e-6,
  );
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). The selector that
  // used to pick the detail read `driven.failures.length === 0` and nothing
  // else, so four of the eleven terms below could not reach it — and the two
  // sharpest, `inversionExact` and `landsOnTheKey`, are asserted outright by the
  // clean sentence over the very figures that refute them. Measured: building
  // this rig's slider at `scale: 0.06` while `dialValueFor` keeps the fixture's
  // 0.03 makes `inversionExact` false ALONE, and the run printed `the inversion
  // of \`time = 0.25 + (value − -20) × 0.03\` names -24.1667, -15.8333, -7.5000°
  // for the three keys` — three values that formula does not name, under the
  // FAIL raised by exactly that. There are four independent readings here and
  // one bound would name none of them.
  const DRIVEN_FRAMES = 'turn:slider/dial';
  const drivenProbes: string[] = [
    ...firstFew(
      driven.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 200)}`),
      'failure(s)',
    ),
    ...(driven.passed.includes(A39) ? [] : [`${A39} is not in this build's passed list, so it did NOT run`]),
    ...firstFew(
      drivenSurvey.keys.flatMap((k, i) =>
        k.reach.kind === 'slider' && k.reach.slider === 'dial'
          ? []
          : [`key ${i} was surveyed through reach ${k.reach.kind}/${k.reach.slider ?? '(none)'} and not slider/dial`],
      ),
      'key(s)',
    ),
    ...(inversionExact
      ? []
      : [
          `the inversion does not reproduce the slider: the survey reads ` +
            `[${drivenSurvey.keys.map((k) => k.dial?.value.toFixed(4) ?? '?').join(', ')}]° where ` +
            `\`time = ${DIAL_TO} + (value − ${DIAL_FROM}) × ${DIAL_SCALE}\` inverted at the key times wants ` +
            `[${drivenSurvey.keys.map((k) => dialValueFor(k.time).toFixed(4)).join(', ')}]°`,
        ]),
    ...(landsOnTheKey
      ? []
      : [
          `driven at its own value the animation is applied at ` +
            `[${drivenSurvey.keys.map((k) => k.dial?.applied.toFixed(6) ?? '?').join(', ')}]s and the keys are at ` +
            `[${drivenSurvey.keys.map((k) => k.time.toFixed(6)).join(', ')}]s`,
        ]),
    // The oracle: drawn in the old frame, not drawn in the new one, both read
    // off spine-core by this file.
    ...(trackAlpha > 0
      ? []
      : [`posed on a track at t=${foldTime} the slot's alpha is ${trackAlpha.toFixed(4)}, so the old frame drew nothing either and the two frames cannot be told apart`]),
    ...(dialAlpha === 0
      ? []
      : [`posed at the dial's own value the slot's alpha is ${dialAlpha.toFixed(4)} and not 0, so the new frame is drawn after all`]),
    ...(Number(driven.stats.deformKeysNotDrawn) === 1
      ? []
      : [`deformKeysNotDrawn reads ${driven.stats.deformKeysNotDrawn} where this rig hides exactly 1 key`]),
    ...(String(driven.stats.deformFrames) === DRIVEN_FRAMES
      ? []
      : [`deformFrames reads "${driven.stats.deformFrames}" where the one reach wants "${DRIVEN_FRAMES}"`]),
    ...(drivenBlock.some((l) => /frame\s+applied by slider "dial" off knob\.rotate \(local\)/.test(l))
      ? []
      : ['no line of the rollup names `frame applied by slider "dial" off knob.rotate (local)`']),
    ...(drivenBlock.some((l) => l.includes(`dial ${dialValueFor(foldTime).toFixed(6)}`))
      ? []
      : [`no line of the rollup carries \`dial ${dialValueFor(foldTime).toFixed(6)}\`, the value the mapping puts the fold at`]),
  ];
  const drivenHeld = drivenProbes.length === 0;
  say(
    'DW20_A_SLIDER_APPLIED_ANIMATION_IS_POSED_AT_THE_SLIDERS_OWN_MAPPING',
    drivenHeld,
    probeDetail(
      drivenHeld,
      drivenProbes,
      `the same 40° fold, faded out across it, applied by a slider at mix 1: the inversion of ` +
        `\`time = ${DIAL_TO} + (value − ${DIAL_FROM}) × ${DIAL_SCALE}\` names ` +
        `${drivenDials.map((d) => d?.value.toFixed(4) ?? '?').join(', ')}° for the three keys, and driven there ` +
        `spine-core applies the animation at ${drivenDials.map((d) => d?.applied.toFixed(6) ?? '?').join(', ')}s ` +
        `— the key times themselves. Posed by this file both ways at t=${foldTime}: the slot's alpha is ` +
        `${trackAlpha.toFixed(4)} on a track with the dial at its neutral, and ${dialAlpha.toFixed(4)} with the ` +
        `dial where the mapping puts it. ${A39} ${driven.passed.includes(A39) ? 'PASSES' : 'did NOT run'}`,
    ),
    'issue #407: A39 posed the animation on a track while its own slider applied it at the neutral, which is a ' +
      'frame no playthrough contains — and the slot-colour half of that apply is an overwrite, so the alpha-0 key ' +
      'the animation itself set was undone and a correct rig went red',
  );

  // --- the mutant: a time no dial can select -------------------------------
  //
  // 🚨 `FromRotate.value` under `local: false` is an `atan2` ending
  // `if (value < 0) value += 360`, so its whole range is `[0, 360)` — and a
  // slider range running PAST 360° is dead in exactly the way one dipping below
  // 0° is: `from: 300, scale: 0.005` over a 1 s animation needs 300° … 500°, and
  // everything above 360° comes back 360 lower and maps outside the animation.
  //
  // ⚠️ **This case was first built as a rig spec, because the compiler accepted
  // one.** Issue #405 refused only the low end, so `"local": false` over
  // 300°..500° compiled clean; issue #417 closed the other end, and the rig spec
  // here is now `"local": true` — legal, and `PS39` poses the whole of that same
  // range through it — with the ARTIFACT carrying the `"local": false` this case
  // is about. That is `gateTurn`'s second argument and `DW23`'s idiom two cases
  // below, and it is the honest frame for what is left: an artifact reaches this
  // gate from an editor, from a hand edit or from an older rigc, and the surface
  // that names an unreachable key is the one that has to answer for it. The
  // emitted file differs from the one the old fixture compiled in that one flag
  // and nothing else, so every number this case quotes is the number it quoted
  // before.
  //
  // ⇒ The compile-side refusal is asserted here too, on these same three
  // numbers, so the two cannot drift apart: #417 rolled back shows up as this
  // case's first clause and not only as `PS36`'s.
  //
  // ⛔ What that costs, stated rather than quietly dropped: `explain` compiles a
  // rig spec, so the `DEFORM` block cannot be read for an artifact no rig spec
  // produces. Its `unreachable` line — asserted here until #417 — is no longer
  // covered by anything. What is still covered is that the block does NOT invent
  // one (below), and that the stats line and `unreachableWhy` carry the sentence
  // the block would have printed, since all three read the same survey.
  const WRAP_FROM = 300;
  const WRAP_SCALE = 0.005;
  const wrapValueFor = (time: number): number => WRAP_FROM + time / WRAP_SCALE;
  const wrapSlider = {
    name: 'dial',
    animation: 'turn',
    bone: 'knob',
    property: 'rotate',
    from: WRAP_FROM,
    to: 0,
    scale: WRAP_SCALE,
    additive: true,
  };
  // Clause one: the rig-spec spelling of exactly these numbers is refused, by
  // name, with the end of the range that cannot be read (issue #417).
  const wrapRefused = turnRefusal({ sliders: [{ ...wrapSlider, local: false }] });
  const wrappedBuild = buildTurnRig(turnRow(12), { sliders: [{ ...wrapSlider, local: true }] });
  const wrappedJson = JSON.parse(wrappedBuild.result.skeletonText) as {
    constraints: Array<Record<string, unknown>>;
  };
  for (const constraint of wrappedJson.constraints) if (constraint.name === 'dial') constraint.local = false;
  const wrappedText = JSON.stringify(wrappedJson);
  const wrappedGate = gateTurn(wrappedBuild, wrappedText);
  const wrappedSurvey = surveyDeformKeys(skeletonDataFromText(wrappedText, wrappedBuild.result.atlasText));
  const wrappedOut = wrappedSurvey.keys.filter((k) => k.dial?.unreachable === true);
  // Which keys cannot be reached is arithmetic, not a literal: a world rotation
  // comes back inside [0, 360), so exactly the keys whose inverted value is
  // outside it are the unreachable ones.
  const outsideTheCircle = wrappedSurvey.keys.filter((k) => wrapValueFor(k.time) >= 360);
  // ⚠️ Read through a guard rather than as `wrappedOut[0]`. The case a mutant
  // reaches here is "the report was never written", and a control that throws
  // instead of failing takes every suite after it down with it.
  const wrappedWhy = wrappedOut.length ? unreachableWhy(wrappedOut[0]) : '(no key was reported unreachable)';
  // The block for the rig as it is ACTUALLY spelled — every key reachable, so
  // not one `unreachable` line. A report that printed them from the mapping
  // rather than from the runtime's answer would fail here.
  const wrappedBlock = turnDeformBlock(wrappedBuild);
  say(
    'DW21_A_KEY_AT_A_TIME_NO_DIAL_SELECTS_IS_NAMED_AND_NOT_COUNTED_AS_MEASURED',
    wrapRefused !== null &&
      wrapRefused.includes('run from 300.000° to 500.000°') &&
      wrapRefused.includes('past 360°') &&
      wrappedGate.failures.length === 0 &&
      wrappedOut.length === outsideTheCircle.length &&
      wrappedOut.length > 0 &&
      wrappedOut.length < wrappedSurvey.keys.length &&
      Number(wrappedGate.stats.deformKeysUnreachable) === wrappedOut.length &&
      Number(wrappedGate.stats.deformKeysMeasured) === wrappedSurvey.keys.length - wrappedOut.length &&
      wrappedOut.every((k) => String(wrappedGate.stats.deformUnreachable).includes(`#${k.key}@`)) &&
      // And the spans those keys bound are NOT scanned, and say so rather than
      // reporting a clean scan over two poses of some other time.
      wrappedSurvey.spansNotScanned === 2 &&
      Number(wrappedGate.stats.deformSpansNotScanned) === wrappedSurvey.spansNotScanned &&
      /whole range is \[0, 360\)/.test(wrappedWhy) &&
      /no value of knob\.rotate \(world\) selects/.test(wrappedWhy) &&
      // 🔒 and the `local: true` spelling of the same numbers has none of it.
      wrappedBlock.filter((l) => /^\s+unreachable /.test(l)).length === 0,
    wrapRefused !== null && wrappedGate.failures.length === 0
      ? // The refusal is quoted from what was thrown, not restated, so a clause
        // that stopped holding shows here rather than being recited back.
        `the rig spec is refused — "…${(wrapRefused.match(/run from -?\d+\.\d+° to -?\d+\.\d+°/) ?? ['(no range clause)'])[0]}…` +
          `${wrapRefused.includes('past 360°') ? 'past 360°' : 'NOT naming the high end'}…" — ` +
          `and the artifact that says ` +
          `"local": false anyway is measured rather than believed: ${wrappedOut.length} of ` +
          `${wrappedSurvey.keys.length} keys need a dial past 360° and a world rotation never is one, so the gate ` +
          `measures ${wrappedGate.stats.deformKeysMeasured} and names the rest — ` +
          `deformUnreachable=${wrappedGate.stats.deformUnreachable}, ` +
          `deformSpansNotScanned=${wrappedGate.stats.deformSpansNotScanned}, why="${wrappedWhy.slice(0, 130)}…". The ` +
          `same rig as actually spelled ("local": true) carries ` +
          `${wrappedBlock.filter((l) => /^\s+unreachable /.test(l)).length} unreachable line(s) in its DEFORM block`
      : wrapRefused === null
        ? 'the rig spec compiled: #417 is not in this tree'
        : `[${wrappedGate.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 200)}`).join('; ')}]`,
    'a dial that cannot select a key is an artifact defect this rule does not refuse — and folding it into the pass ' +
      'count would be the silence the whole exemption machinery exists not to be. It is also the shape a wrong ' +
      'inversion would produce, which is what makes the sign and the offset of that arithmetic checkable at all',
  );

  // --- and the red the frame does NOT relieve ------------------------------
  //
  // ⛔ The half that says #407 changed the frame and not the alpha rule. Here the
  // slider applies a DIFFERENT animation, one holding the slot opaque, while
  // `turn` really is played on a track — so `turn`'s alpha-0 key is overwritten
  // by a frame that DOES occur, and A39 goes on refusing it exactly as before.
  const trackedBuild = buildTurnRig(turnRow(40), {
    tracks: fadeOverTheFold,
    also: {
      name: 'turn_seen',
      tracks: [
        {
          slot: 'head',
          property: 'rgba',
          keys: [
            { t: 0, v: [1, 1, 1, 1] },
            { t: 1, v: [1, 1, 1, 1] },
          ],
        },
      ],
    },
    sliders: [{ ...dialSlider, animation: 'turn_seen' }],
  });
  const tracked = gateTurn(trackedBuild);
  const trackedHits = tracked.failures.filter((f) => f.assertion === A39);
  const onTrack = trackedHits.find((f) => /animation "turn" deform/.test(f.detail));
  const viaSlider = trackedHits.find((f) => /animation "turn_seen" \(applied by slider "dial"/.test(f.detail));
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). Five of the seven
  // terms below go unnamed by the selector that used to pick the detail — it
  // turned on `trackedHits.length === 2` and on nothing else — and four of the
  // five are stated as fact in the clean sentence. Measured: renaming this
  // rig's slider to "dial2" leaves two refusals standing and neither of them
  // the slider's own, and the run printed `…while "turn_seen" is refused in its
  // own slider frame and the message says which (deformFrames=turn:track,
  // turn_seen:slider/dial2)` under the FAIL that had just found otherwise.
  // `RD02`'s line cannot repair that: there are five independent things to name
  // here, which is the scale a list buys over one bound.
  const TRACK_FRAMES = 'turn:track,turn_seen:slider/dial';
  const trackProbes: string[] = [
    ...(trackedHits.length === 2
      ? []
      : [
          `${A39} fired ${trackedHits.length} time(s) where this rig has two frames to refuse: ` +
            `[${trackedHits.map((f) => f.detail.slice(0, 120)).join(' | ')}]`,
        ]),
    ...(onTrack === undefined
      ? ['no refusal names `animation "turn" deform`, so the track frame was not refused at all']
      : [
          ...(/applied by slider/.test(onTrack.detail)
            ? [`the track refusal reads "applied by slider", so it is not the track frame: "${onTrack.detail.slice(0, 160)}"`]
            : []),
          ...(/8 of 32 triangle\(s\) reverse winding/.test(onTrack.detail)
            ? []
            : [
                `the track refusal does not read "8 of 32 triangle(s) reverse winding": ` +
                  `"${onTrack.detail.slice(0, 160)}"`,
              ]),
          // No alpha clause on the track refusal: the slider's apply put the slot
          // back to 1, which is the whole reason that frame refuses.
          ...(/at alpha /.test(onTrack.detail)
            ? [
                `the track refusal carries an \`at alpha \` clause, so the slider's apply did NOT put the slot back ` +
                  `to 1 and this is no longer the frame that occurs: "${onTrack.detail.slice(0, 160)}"`,
              ]
            : []),
        ]),
    ...(viaSlider === undefined
      ? [
          'no refusal names `animation "turn_seen" (applied by slider "dial"`, so the slider frame was not refused ' +
            'in its own right',
        ]
      : []),
    ...(String(tracked.stats.deformFrames) === TRACK_FRAMES
      ? []
      : [`deformFrames reads "${tracked.stats.deformFrames}" where both reaches want "${TRACK_FRAMES}"`]),
  ];
  const trackedHeld = trackProbes.length === 0;
  say(
    'DW22_AN_ANIMATION_NO_SLIDER_APPLIES_KEEPS_THE_TRACK_FRAME_AND_ITS_RED',
    trackedHeld,
    probeDetail(
      trackedHeld,
      trackProbes,
      `one rig, two animations, two frames: "turn" is played on a track and refused — the slider applying ` +
        `"turn_seen" holds the slot opaque at its neutral, so the fade the animation wrote is overwritten by a ` +
        `frame that DOES occur — while "turn_seen" is refused in its own slider frame and the message says which ` +
        `(deformFrames=${tracked.stats.deformFrames})`,
    ),
    '#407 moved the FRAME and nothing else. If the fix had been a looser alpha rule, or "exclude the slider while ' +
      'posing", this rig would be green — and it is a rig where the fold is genuinely on screen',
  );

  // --- two ways in, and neither hides the other ----------------------------
  const twoDials = buildTurnRig(turnRow(40), {
    sliders: [dialSlider, { ...dialSlider, name: 'dial2', bone: 'knob2' }],
  });
  const twoWrapped = JSON.parse(twoDials.result.skeletonText) as { constraints: Array<Record<string, unknown>> };
  for (const constraint of twoWrapped.constraints) if (constraint.name === 'dial2') constraint.local = false;
  const twoText = JSON.stringify(twoWrapped);
  const twoGate = gateTurn(twoDials, twoText, {
    // The same slider read in world space, in the document (issue #1025, cut 4c-3).
    forge: (doc) => {
      const dial2 = (doc.constraints as Array<Record<string, unknown>>).find((c) => c.name === 'dial2');
      if (dial2 === undefined) throw new Error('the document declares no constraint "dial2"');
      dial2.local = false;
    },
  });
  const twoSurvey = surveyDeformKeys(skeletonDataFromText(twoText, twoDials.result.atlasText));
  const perSlider = (slider: string): typeof twoSurvey.keys =>
    twoSurvey.keys.filter((k) => k.reach.slider === slider);
  const twoHits = twoGate.failures.filter((f) => f.assertion === A39);
  say(
    'DW23_TWO_SLIDERS_ON_ONE_ANIMATION_ARE_TWO_FRAMES_AND_NEITHER_HIDES_THE_OTHER',
    perSlider('dial').length === 3 &&
      perSlider('dial2').length === 3 &&
      // Through the reachable dial every key is measured and the fold refused…
      perSlider('dial').every((k) => k.dial?.unreachable === false) &&
      twoHits.length === 1 &&
      /animation "turn" \(applied by slider "dial", not played on a track\)/.test(twoHits[0].detail) &&
      // …while through the other one the two keys needing a negative dial are
      // not gated at all. A silence in one frame is not a verdict in the other.
      perSlider('dial2').filter((k) => k.dial?.unreachable === true).length === 2 &&
      String(twoGate.stats.deformFrames) === 'turn:slider/dial,turn:slider/dial2',
    // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). Exactly one term
    // of five went unread — the stats line naming both frames — and the four
    // siblings each have a branch that reads them, so a list would rewrite four
    // right branches to repair one wrong one (#502's `DW35` argument). The
    // reading is spelled INLINE so the sweep can see it. Planted with the frame
    // list joined on `"; "` instead of `","`, the old sentence was true in
    // every clause it printed and said nothing at all about `deformFrames`,
    // while `DW22` one case up printed `deformFrames reads … where both reaches
    // want …` on the same run.
    (twoHits.length >= 1
      ? `two sliders applying one animation: every key is measured twice, once per dial. Through "dial" all ` +
          `${perSlider('dial').length} are reachable and the fold at key 1 is refused BY FRAME — ` +
          `"${twoHits[0].detail.slice(0, 110)}…" — while through "dial2", which cannot cross 0°, ` +
          `${perSlider('dial2').filter((k) => k.dial?.unreachable === true).length} of them are unreachable and ` +
          'gated by nothing'
      : `${A39} fired ${twoHits.length} time(s) over ${twoSurvey.keys.length} key measurement(s)`) +
      `; deformFrames reads "${String(twoGate.stats.deformFrames)}" where the two reaches want ` +
      '"turn:slider/dial,turn:slider/dial2"',
    'an animation reached two ways has two frames, and a fold only one dial can reach is still a fold — a survey ' +
      'that measured the first frame and stopped would report a pass earned somewhere else',
  );

  return { drivenSurvey, wrappedSurvey, DIAL_FROM, DIAL_TO, DIAL_SCALE };
}
