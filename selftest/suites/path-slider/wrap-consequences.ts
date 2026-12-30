import { refusal } from '../../support/probe-refusal.ts';
import { Skeleton, Physics } from '@esotericsoftware/spine-core';
import { timelinePosable, poseAtSample } from '../../support/timeline-pose-probes.ts';
import { pairSlider, sliderPairDirs, sliderPairMotion } from './slider-pair.ts';
import type { createContext } from './context.ts';
import type { runBasics } from './path-and-refusals.ts';
import type { runComposition } from './composition.ts';

export function runWrap(
  { say, near }: ReturnType<typeof createContext>,
  { boneOf }: ReturnType<typeof runBasics>,
  { wrapped, pairGate }: ReturnType<typeof runComposition>,
): void {
  // --- the other end of the same circle (issue #417) ------------------------
  //
  // `[0, 360)` is the whole of what `FromRotate.value` produces under
  // `local: false`, so a range running PAST 360° is dead in exactly the way one
  // dipping below 0° is — and #405's refusal computed `highest` and never tested
  // it. These five cases are the pair: the two refusals, the proof that they are
  // two, the two shapes that must still build, and the boundary between them.
  //
  // ⭐ The numbers are chosen so no two of these cases can print the same figure.
  // The low end runs -15°..15°, reads 345° and lands at 12.000s; the high end
  // runs 300°..500°, reads 140° and lands at -0.800s; the boundary case runs
  // 160.001°..360.001°, reads 0.001° and lands at -0.400s. A sign flipped in
  // either branch, or the two branches collapsed into one, moves a number that no
  // other case here carries.
  //
  // 300° + 1s / 0.005 s-per-degree = 500°, which is issue #417's own example.
  const pastTheCircle = (patch: Record<string, unknown> = {}): Array<Record<string, unknown>> => [
    pairSlider('yaw', 'yaw-pose', 'yaw-dial', { from: 300, to: 0, scale: 0.005, ...patch }),
  ];
  /** A dial sweep over whatever range the case is about, for the two builds below. */
  const sweepFrom = (a: number, b: number): Record<string, unknown> => ({
    duration: 1,
    loop: false,
    tracks: [{ bone: 'yaw-dial', property: 'rotate', keys: [{ t: 0, v: [a] }, { t: 1, v: [b] }] }],
  });
  const overflowed = refusal(sliderPairDirs(pastTheCircle()), sliderPairMotion({ sweep: sweepFrom(300, 500) }));
  say(
    'PS36_a_rotate_slider_whose_range_runs_PAST_360_with_local_false_is_refused',
    overflowed !== null &&
      overflowed.includes('run from 300.000° to 500.000°') &&
      overflowed.includes('read as 140.000°') &&
      overflowed.includes('maps to time -0.800s') &&
      // The computed consequence, and the exact numbers issue #423's comment
      // derives in closed form: [0, 360) ∩ [300, 500] is 300°..360°, which maps
      // to 0.000s..0.300s, and the 300° below it is held on frame 0.
      overflowed.includes("reaches only 0.000s..0.300s of the animation's 1s") &&
      overflowed.includes('83.3% of the circle — every reading below 300.000° — is held on the frame at 0.000s') &&
      overflowed.includes('past 360°') &&
      overflowed.includes('move the range so it does not run past 360°') &&
      overflowed.includes('"local": true'),
    overflowed === null ? 'the compile went through' : `refused with: ${overflowed}`,
    'issue #417: `Math.atan2` returns (-180, 180] and the slider hands that reader an all-zero offsets array, so [0, 360) ' +
      'is its whole output — there is nothing above 360 to wrap FROM, and a bone turned to 500° reads 140° and selects a ' +
      'time the author never meant. Measured, this rig reaches only 0.000s..0.2995s of its own 1s animation. #405 ' +
      'computed this end of the range and tested only the other one',
  );

  say(
    'PS37_the_two_ends_are_two_refusals_and_neither_says_the_other_thing',
    wrapped !== null &&
      overflowed !== null &&
      wrapped.includes('below 0°') &&
      !wrapped.includes('past 360°') &&
      overflowed.includes('past 360°') &&
      !overflowed.includes('below 0°') &&
      wrapped.includes('does not cross 0°') &&
      !wrapped.includes('does not run past 360°') &&
      overflowed.includes('does not run past 360°') &&
      !overflowed.includes('does not cross 0°') &&
      // …and the arithmetic each carries is its own, not the other's.
      !wrapped.includes('140.000°') &&
      !overflowed.includes('345.000°'),
    // ⚠️ Read out of the two messages rather than restated, so a FAIL says what
    // they actually carry. A detail that recites the wanted answer is how a
    // control comes to look like it passed while the run says otherwise.
    ((): string => {
      if (wrapped === null || overflowed === null) {
        return `one of the two compiled: low=${wrapped === null ? 'compiled' : 'refused'} high=${overflowed === null ? 'compiled' : 'refused'}`;
      }
      const carries = (message: string): string =>
        [
          [
            'below 0°',
            'past 360°',
            'does not cross 0°',
            'does not run past 360°',
            '345.000°',
            '140.000°',
          ].filter((clause) => message.includes(clause)),
        ]
          .map((found) => (found.length ? found.join(' + ') : 'none of the six clauses'))
          .join('');
      return `the low end carries [${carries(wrapped)}]; the high end carries [${carries(overflowed)}]`;
    })(),
    'the two branches share their arithmetic on purpose, and the failure that buys is a message that stops naming which ' +
      'end went dead. An author who is told only "out of range" has to work out which way to move the dial',
  );

  // 🚨 The canonical FULL-CIRCLE dial — a wheel, a turntable, a head that goes
  // all the way round — written the natural way: `from: 0`, and a `scale` that
  // puts 360° on the animation's last frame. `highest` is exactly 360.000, and
  // this must build.
  //
  // ⭐ Why nothing is dead there, which is the claim the threshold rests on: the
  // one value the reader cannot return is the range's own supremum, and 360° is
  // not a dial position that 0° is not — the same bone, the same pose, the same
  // frame. The clause below measures exactly that rather than asserting it.
  //
  // 0.9s at 0.0025 s-per-degree is 360° exactly, and 0.0025 is exact at the six
  // decimals rigc emits, so no rounding sits between the spec and the runtime.
  const CIRCLE_POSE = {
    duration: 0.9,
    loop: false,
    tracks: [{ bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.9, v: [30] }] }],
  };
  const wholeCircle = (patch: Record<string, unknown> = {}): Array<Record<string, unknown>> => [
    pairSlider('yaw', 'circle-pose', 'yaw-dial', { from: 0, to: 0, scale: 0.0025, ...patch }),
  ];
  const circleExtra = { 'circle-pose': CIRCLE_POSE, sweep: sweepFrom(0, 359.9) };
  // ⚠️ Asked for the refusal FIRST, and everything after it guarded on there not
  // being one. A control that reaches `compile` unguarded turns "the rig this
  // case exists to defend was refused" into a thrown error that takes every
  // suite after it down — DW21 makes the same note about its own report read.
  const wholeRefused = refusal(sliderPairDirs(wholeCircle()), sliderPairMotion(circleExtra));
  const whole = wholeRefused === null ? pairGate(wholeCircle(), circleExtra) : null;
  const wholeData =
    wholeRefused === null ? timelinePosable(sliderPairDirs(wholeCircle()), sliderPairMotion(circleExtra)).data : null;
  const wholeSwept =
    wholeData === null
      ? []
      : [0, 2, 4].map((sample) => boneOf(poseAtSample(wholeData, 'sweep', 4, sample), 'flag').rotation);
  /** The flag with the dial parked at one reading, posed by this file off spine-core. */
  const flagAtDial = (value: number): number => {
    if (wholeData === null) return Number.NaN;
    const skeleton = new Skeleton(wholeData);
    skeleton.setupPose();
    skeleton.update(0);
    const knob = skeleton.bones.find((b) => b.data.name === 'yaw-dial');
    if (knob !== undefined) knob.pose.rotation = value;
    skeleton.updateWorldTransform(Physics.reset);
    return boneOf(skeleton, 'flag').rotation;
  };
  const atSupremum = flagAtDial(360);
  const atOrigin = flagAtDial(0);
  const seam = Math.abs(atSupremum - atOrigin);
  say(
    'PS38_THE_FULL_CIRCLE_DIAL_IS_GREEN_AND_ITS_SUPREMUM_IS_NOT_A_SEPARATE_POSE',
    wholeRefused === null &&
      whole !== null &&
      whole.failures.length === 0 &&
      near(wholeSwept[0], 0, 0.02) &&
      near(wholeSwept[1], 15, 0.02) &&
      near(wholeSwept[2], 29.99, 0.02) &&
      // The measurement the threshold rests on: 360° and 0° are one pose.
      //
      // ⚠️ Not `===`. `Math.cos(2π)`/`Math.sin(2π)` leave the bone matrix a few
      // parts in 1e11 off the identity, so the reader returns 5.3e-6° rather than
      // 0 and the flag follows it. The bound is 1e-4° against a 30° swing — five
      // orders under the smallest real disagreement there is, which would be the
      // whole animation (0° against 30°) if the supremum were a frame of its own.
      seam < 1e-4,
    wholeRefused !== null
      ? `the full turn was REFUSED at compile: ${wholeRefused}`
      : `0°..360.000° over a 0.9s animation: the dial sweeping 0° -> 179.95° -> 359.9° poses flag at ` +
        `${wholeSwept.map((v) => `${v.toFixed(3)}°`).join(' -> ')}, and parked at exactly 360° it poses ` +
        `${atSupremum.toExponential(3)}° against ${atOrigin.toExponential(3)}° at 0° — a seam of ` +
        `${seam.toExponential(3)}° in a 30° swing` +
        (whole !== null && whole.failures.length
          ? ` — but the gate said [${whole.failures.map((f) => f.assertion).join(', ')}]`
          : ''),
    '🚨 the load-bearing one, twice over. A compiler that refused every rotate slider would pass both refusals above; ' +
      'and a threshold set AT 360 rather than past it would refuse this rig, whose only unreachable value is a ' +
      'supremum no dial can be parked at separately — measured here, not argued. Swept at 0.1° through spine-core, ' +
      'every reading in [0°, 360°) lands within 1.7e-8s of the time the mapping asks for',
  );

  const unwound = pairGate(pastTheCircle({ local: true }), { sweep: sweepFrom(300, 500) });
  const unwoundData = timelinePosable(
    sliderPairDirs(pastTheCircle({ local: true })),
    sliderPairMotion({ sweep: sweepFrom(300, 500) }),
  ).data;
  const unwoundSwept = [0, 2, 4].map((sample) => boneOf(poseAtSample(unwoundData, 'sweep', 4, sample), 'flag').rotation);
  say(
    'PS39_the_same_300_to_500_range_with_local_true_compiles_and_drives_all_of_it',
    unwound.failures.length === 0 &&
      near(unwoundSwept[0], 0, 0.01) &&
      near(unwoundSwept[1], 15, 0.01) &&
      near(unwoundSwept[2], 30, 0.01),
    `the dial sweeping 300° -> 400° -> 500° poses flag at ${unwoundSwept.map((v) => `${v.toFixed(3)}°`).join(' -> ')}` +
      (unwound.failures.length ? ` — but the gate said [${unwound.failures.map((f) => f.assertion).join(', ')}]` : ''),
    'the same numbers PS36 refuses, under the flag PS36 tells the author to add: `FromRotate` is not what reads a ' +
      '`local: true` slider, so 400° and 500° are ordinary readings and the refusal must not fire on them',
  );

  // --- and where exactly the line is ---------------------------------------
  //
  // ⭐ PS38 shows a full circle building and PS36 shows 500° refused; between
  // them lies the question the threshold actually answers, and 140° of slop is
  // not an answer. These two rigs are **one thousandth of a degree apart** and on
  // opposite sides of it: 160°..360.000° builds, 160.001°..360.001° does not.
  //
  // ⚠️ Note the low end is 160°, not 0°: exactly-360 is legal because the missing
  // value is a supremum, not because the circle happens to close on the range's
  // own start. A rule that only spared `from: 0` would pass PS38 and fail here.
  //
  // The span is 200°, deliberately under a full turn, so the wrapped reading
  // (0.001°) lands BELOW the animation: -0.400s against a 0.5s one. (That used
  // to matter because the message ASSERTED "outside the animation" and this was
  // the fixture where the assertion happened to be true; since issue #423 the
  // clause is computed, so what this rig gives is a third, distinct pair of
  // figures — 44.4% of the circle held, and 160.001° as the bound.)
  const ARC_POSE = {
    duration: 0.5,
    loop: false,
    tracks: [{ bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [30] }] }],
  };
  const arc = (from: number): Array<Record<string, unknown>> => [
    pairSlider('yaw', 'arc-pose', 'yaw-dial', { from, to: 0, scale: 0.0025 }),
  ];
  // Same guard as PS38: ask whether it was refused before trying to gate it.
  const onTheLineRefused = refusal(sliderPairDirs(arc(160)), sliderPairMotion({ 'arc-pose': ARC_POSE }));
  const onTheLine = onTheLineRefused === null ? pairGate(arc(160), { 'arc-pose': ARC_POSE }) : null;
  const overTheLine = refusal(sliderPairDirs(arc(160.001)), sliderPairMotion({ 'arc-pose': ARC_POSE }));
  say(
    'PS40_the_line_is_PAST_360_and_a_thousandth_of_a_degree_decides_it',
    onTheLineRefused === null &&
      onTheLine !== null &&
      onTheLine.failures.length === 0 &&
      overTheLine !== null &&
      overTheLine.includes('run from 160.001° to 360.001°') &&
      overTheLine.includes('read as 0.001°') &&
      overTheLine.includes('maps to time -0.400s') &&
      // A thousandth of a degree past the line, the computed clause is a
      // thousandth of a degree's worth of dead arc short of the whole 200° span:
      // 160.001°..360° reaches 0.000s..0.500s and 160.001° of circle is held.
      overTheLine.includes("reaches only 0.000s..0.500s of the animation's 0.5s") &&
      overTheLine.includes('44.4% of the circle — every reading below 160.001° — is held on the frame at 0.000s') &&
      overTheLine.includes('past 360°'),
    onTheLineRefused !== null
      ? `160°..360.000° was REFUSED at compile — the line sits AT 360 rather than past it: ${onTheLineRefused}`
      : onTheLine === null || onTheLine.failures.length > 0
        ? `160°..360.000° did not gate green: [${(onTheLine?.failures ?? []).map((f) => f.assertion).join(', ')}]`
        : overTheLine === null
          ? '160.001°..360.001° compiled: the line is somewhere above 360.001, not just past 360'
          : `160°..360.000° built green (${onTheLine.passed.length} assertions ran) and 160.001°..360.001° was refused: ` +
            `"…${(overTheLine.match(/run from -?\d+\.\d+° to -?\d+\.\d+°/) ?? ['(no range clause)'])[0]}…` +
            `read as ${(overTheLine.match(/read as (-?\d+\.\d+)°/) ?? [, '?'])[1]}°…"`,
    'a threshold is a claim about a boundary, and a control that only tests points far from it checks the sign and ' +
      'not the number. 360.000 and 360.001 are the two nearest cases this fixture can state, and they must land on ' +
      'opposite sides',
  );

  // --- the two corners the COMPUTED consequence has to tell apart (issue #423)
  //
  // ⭐ The clause both refusals end on used to ASSERT one — *"— outside the
  // animation's Ds. With `loop`: false that is `Math.max(0, time)` holding the
  // last frame; with `loop`: true it wraps to some other frame"* — and an
  // asserted consequence is wrong somewhere. It is wrong for a range spanning a
  // full turn, where the wrapped reading lands INSIDE the animation: `0°..500°`
  // over 1 s reads 140° and maps to 0.280s, comfortably in range. It is also two
  // answers with the reader left to pick one. Both halves of the replacement are
  // read off `[0, 360)` met with the driving window the range clause already
  // prints — the reachable interval of the animation, and the arc of the circle
  // that is held on one frame.
  //
  // Two shapes on opposite corners of what that clause can say, and **no figure
  // in either appears in the other**, which is PS37's rule applied to the
  // arithmetic instead of to the side clauses:
  //
  //   PS36  a full turn and more    300°..500° / 1s      0.000s..0.300s  83.3% at 0.000s
  //   PS41  over the edge by 8°      -8°..350° / 0.895s  0.020s..0.895s   2.8% at 0.895s
  //
  // ⚠️ PS41 is a LOW-end refusal on purpose. The leftover arc is then at the TOP
  // of the circle and the frame it holds is the animation's LAST one, so the two
  // corners also cover both signs of the arithmetic that picks the bound and the
  // frame — a mirrored sign in either would print the other corner's shape.
  //
  // 📐 Both were checked against a sweep through spine-core before they were
  // written, on DW21's artifact idiom (compile the range under `local: true`,
  // flip the emitted flag off): 3600 dials at 0.1° over the whole circle, the
  // runtime's own applied time against the closed form to **3.2e-8s** on PS36's
  // rig and **1.7e-8s** on PS41's — the reader's `atan2` noise, the same order
  // PS38 measures — with 3000 of 3600 readings outside PS36's window against a
  // predicted 83.3333%, and the pose of a reading in the held arc within
  // **9.5e-7°** of the pose at the frame the clause names.
  const TIP_POSE = {
    duration: 0.895,
    loop: false,
    tracks: [{ bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.895, v: [30] }] }],
  };
  const overTheEdge = (patch: Record<string, unknown> = {}): Array<Record<string, unknown>> => [
    pairSlider('yaw', 'tip-pose', 'yaw-dial', { from: 0, to: 0.02, scale: 0.0025, ...patch }),
  ];
  const overshot = refusal(sliderPairDirs(overTheEdge()), sliderPairMotion({ 'tip-pose': TIP_POSE }));
  /** Which of the two corners' figures a message carries, read out of it rather than restated. */
  const corner = (message: string): string[] =>
    [
      '300.000°',
      '500.000°',
      '140.000°',
      '0.000s..0.300s',
      '83.3%',
      'at 0.000s',
      '-8.000°',
      '350.000°',
      '352.000°',
      '0.020s..0.895s',
      '2.8%',
      'at 0.895s',
    ].filter((clause) => message.includes(clause));
  say(
    'PS41_AN_OVERSHOOT_BY_A_LITTLE_PRINTS_ITS_OWN_FIGURES_AND_NONE_OF_THE_FULL_TURNS',
    overshot !== null &&
      overflowed !== null &&
      overshot.includes('run from -8.000° to 350.000°') &&
      overshot.includes('read as 352.000°') &&
      overshot.includes('maps to time 0.900s') &&
      overshot.includes("reaches only 0.020s..0.895s of the animation's 0.895s") &&
      overshot.includes('2.8% of the circle — every reading above 350.000° — is held on the frame at 0.895s') &&
      overshot.includes('below 0°') &&
      // …and neither corner carries a single one of the other's numbers.
      !overshot.includes('300.000°') &&
      !overshot.includes('500.000°') &&
      !overshot.includes('140.000°') &&
      !overshot.includes('0.000s..0.300s') &&
      !overshot.includes('83.3%') &&
      !overshot.includes('at 0.000s') &&
      !overflowed.includes('-8.000°') &&
      !overflowed.includes('350.000°') &&
      !overflowed.includes('352.000°') &&
      !overflowed.includes('0.020s..0.895s') &&
      !overflowed.includes('2.8%') &&
      !overflowed.includes('at 0.895s'),
    overshot === null || overflowed === null
      ? `one of the two corners compiled: overshoot=${overshot === null ? 'compiled' : 'refused'} ` +
        `full-turn=${overflowed === null ? 'compiled' : 'refused'}`
      : `the 8°-over corner carries [${corner(overshot).join(' + ') || 'none of the twelve figures'}]; the ` +
        `full-turn corner carries [${corner(overflowed).join(' + ') || 'none of the twelve figures'}]`,
    'a consequence that is computed can be computed WRONG, and the way that shows is one refusal printing the ' +
      "other's arithmetic. These two are the extremes of the clause — nearly the whole animation reachable with a " +
      'sliver of circle held, against a sliver of animation with five sixths of the circle held — so a sign ' +
      'flipped in the intersection, or the reachable interval read off the wrong bound, moves a figure that only ' +
      'one of them carries',
  );

  // --- and the flag that decides which consequence there IS -----------------
  //
  // 🚨 `Slider.js:63-66` is the whole of it: `p.time = duration + (p.time %
  // duration)` when the slider loops, `Math.max(0, p.time)` when it does not. So
  // "held on one frame" is not a property of the range at all — it is a property
  // of that flag, and a message asserting the clamp on a looping slider would be
  // issue #423's own defect one field over.
  //
  // 📐 Measured, not argued: the same 300°..500° rig PS36 refuses was swept at
  // 0.1° through spine-core with `loop: true`, and NOTHING is held — the applied
  // time runs 0.000s..1.2995s and all 3600 readings land inside the animation,
  // against 3000 of 3600 outside it under the default. (The one sample that
  // disagreed with the closed form is the dial at 100°, where the mapping lands
  // on exactly −1×duration and `duration + (time % duration)` is discontinuous;
  // the reader's own noise decides the side. That is the wrap's knife edge, not
  // a model error.)
  const looped = refusal(sliderPairDirs(pastTheCircle({ loop: true })), sliderPairMotion({ sweep: sweepFrom(300, 500) }));
  say(
    'PS42_A_LOOPING_SLIDER_IS_TOLD_ABOUT_THE_WRAP_AND_NOT_ABOUT_A_CLAMP',
    looped !== null &&
      overflowed !== null &&
      // the same range, so the range clause and the reading are word for word
      // PS36's — only the consequence moves.
      looped.includes('run from 300.000° to 500.000°') &&
      looped.includes('read as 140.000°') &&
      looped.includes('past 360°') &&
      looped.includes('Nothing is held: "loop": true wraps the time as `duration + (time % duration)`') &&
      looped.includes('the 140.000° of the range past 360° selects nothing a reading inside the circle') &&
      // …and not one word of the clamp clause, which is false here.
      !looped.includes('is held on the frame at') &&
      !looped.includes('reaches only') &&
      !looped.includes('83.3%') &&
      // …while the default spelling of the same rig still carries all of it.
      overflowed.includes('is held on the frame at 0.000s') &&
      !overflowed.includes('Nothing is held'),
    looped === null
      ? 'the looping slider compiled: the guard reads `loop` as a reason not to refuse, which it is not'
      : `loop: true is refused with "…${(looped.match(/Nothing is held.*?(?= The whole part of the range)/) ?? ['(no wrap clause)'])[0]}…" and ` +
        `carries ${looped.includes('is held on the frame at') ? 'the clamp clause anyway' : 'no clamp clause'}; ` +
        `the same range at the default carries ` +
        `"${(overflowed?.match(/This dial reaches.*?(?= The whole part of the range)/) ?? ['(no clamp clause)'])[0]}"`,
    'the clause this issue replaced was false because it asserted a consequence. Reading the animation window and ' +
      'the circle and then asserting the CLAMP would be the same mistake at one remove — `loop: true` clamps ' +
      'nothing, so five sixths of a circle that pins to frame 0 under the default pins to nothing here',
  );

  // --- the two shapes where the general sentence would be a lie -------------
  //
  // ⭐ Computing a consequence puts two edges in the arithmetic that asserting
  // one did not have, and both are reachable rigs rather than curiosities:
  //
  //   0°..500° over 1s     the circle is INSIDE the window, so nothing is held —
  //                        0.0% and "every reading below 0.000°" would be a
  //                        vacuous clause dressed as a measurement. What is
  //                        wrong with this rig is the other half: 0.720s..1s of
  //                        the animation is not reachable at all. 🚨 This is
  //                        issue #423's OWN headline example, the one whose
  //                        wrapped reading lands INSIDE the animation (0.280s)
  //                        and which the retired clause called "outside".
  //   -200°..-50° over 0.6s  the window misses the circle entirely, so there is
  //                        no reachable interval to print and every reading is
  //                        held.
  //
  // ⚠️ The first deliberately shares PS36's 500.000° and 140.000°: the same bone
  // position, read the same way, with a completely different consequence — which
  // is the whole claim that the clause is computed off the range rather than
  // attached to the reading. So this case asserts its own text and makes no
  // disjointness claim; PS41 is where that rule lives.
  //
  // ⭐ The second stays within ONE turn of the circle (-200°, not -500°), and it
  // is worth saying why it was chosen that way, because the reason has changed
  // shape rather than gone away. It was chosen to avoid freezing a defect: the
  // reading was `end ± 360` rather than a modulo, inherited from #405, so a range
  // further out than one turn printed a reading no bone can have — `from: -500,
  // scale: 0.005` over 1s said *"the bone at -500.000° is read as -140.000°"*
  // where the reader returns 220.000°. Issue #431 fixed that, and the wrap is now
  // `((end % 360) + 360) % 360`, so a -500° fixture would be honest today.
  //
  // What keeps -200° here is what the case is FOR. Within one turn the modulo and
  // the subtraction agree to the bit, so this fixture cannot tell them apart —
  // it is aimed at the two edges of the COMPUTED CONSEQUENCE, not at the reading,
  // and 160.000° is true under either arithmetic. The turns-out ranges have their
  // own case below (`PS44`), where they are the whole subject rather than a
  // second variable in somebody else's control.
  const INSIDE_POSE = {
    duration: 1,
    loop: false,
    tracks: [{ bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [30] }] }],
  };
  const MISSES_POSE = {
    duration: 0.6,
    loop: false,
    tracks: [{ bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.6, v: [30] }] }],
  };
  const nothingHeld = refusal(
    sliderPairDirs([pairSlider('yaw', 'inside-pose', 'yaw-dial', { from: 0, to: 0, scale: 0.002 })]),
    sliderPairMotion({ 'inside-pose': INSIDE_POSE }),
  );
  const nothingReached = refusal(
    sliderPairDirs([pairSlider('yaw', 'misses-pose', 'yaw-dial', { from: 0, to: 0.8, scale: 0.004 })]),
    sliderPairMotion({ 'misses-pose': MISSES_POSE }),
  );
  say(
    'PS43_THE_TWO_EDGES_OF_THE_COMPUTED_CLAUSE_SAY_WHAT_IS_TRUE_INSTEAD_OF_A_VACUOUS_ZERO',
    nothingHeld !== null &&
      nothingReached !== null &&
      nothingHeld.includes('run from 0.000° to 500.000°') &&
      // the reading #423 says lands INSIDE the animation, where the retired
      // clause asserted it was outside
      nothingHeld.includes('read as 140.000° and maps to time 0.280s') &&
      nothingHeld.includes("reaches only 0.000s..0.720s of the animation's 1s") &&
      nothingHeld.includes('no reading of the circle reaches the rest of it') &&
      !nothingHeld.includes('0.0% of the circle') &&
      !nothingHeld.includes('is held on the frame at') &&
      nothingReached.includes('run from -200.000° to -50.000°') &&
      nothingReached.includes('read as 160.000° and maps to time 1.440s') &&
      nothingReached.includes("reaches none of the animation's 0.6s — the whole circle is held on the frame at 0.600s") &&
      !nothingReached.includes('reaches only') &&
      !nothingReached.includes('% of the circle'),
    nothingHeld === null || nothingReached === null
      ? `one of the two edges compiled: circle-inside=${nothingHeld === null ? 'compiled' : 'refused'} ` +
        `window-misses=${nothingReached === null ? 'compiled' : 'refused'}`
      : `the circle inside the window is told "…${(nothingHeld.match(/This dial reaches.*?(?= The whole part of the range)/) ?? ['(no reach clause)'])[0]}…", ` +
        `and the window that misses the circle "…${(nothingReached.match(/This dial reaches.*?(?= The whole part of the range)/) ?? ['(no reach clause)'])[0]}…"`,
    'an assertion has one shape and a measurement has as many as the arithmetic does. These are the two the ' +
      'general sentence cannot cover — a held arc of zero width, and no reachable interval at all — and a branch ' +
      'that prints "0.0% of the circle — every reading below 0.000°" is a vacuous clause wearing a number, which ' +
      'is exactly the dressing this issue took off',
  );

  // --- the wrap is a MODULO, not one subtraction (issue #431) ---------------
  //
  // 🚨 The reading was computed as `end ± 360` — one turn — inside a refusal
  // whose entire subject is which readings `FromRotate.value` can produce. A
  // range further out than one turn therefore named a reading the runtime
  // cannot give, and named the wrong frame with it. The two cases below are the
  // two directions, both past the point where a single subtraction stops
  // agreeing with `((end % 360) + 360) % 360`.
  //
  // 📐 Both figures were measured through spine-core before they were written,
  // on DW21's artifact idiom (compile the range under `local: true`, flip the
  // emitted flag off, park the dial and read `Slider.appliedPose.time`):
  //
  //   -500°   applied time 3.600000s — the same six decimals as a dial at 220°
  //    900°   applied time 0.200000s — the same six decimals as a dial at 180°
  //
  // So the reading is the modulo in both directions, and the old text was wrong
  // twice over each time: 220° against -140° and 3.600s against 1.800s on the
  // low end, 180° against 540° — not even a value in `[0, 360)` — and 0.200s
  // against 1.100s on the high one.
  //
  // ⭐ **The consequence clause does NOT move**, and that is measured rather
  // than assumed (issue #423's own sweep, re-run on both of these ranges at
  // 0.1° over the whole circle, 3600 dials):
  //
  //   -500°..-300° / 1s   3600/3600 readings held, all of them at 1.000s;
  //                       the clause says 100.0% at 1.000s
  //    100°..900° / 2s    1000/3600 readings held, all of them at 0.000s;
  //                       the clause says 27.8% at 0.000s, reachable
  //                       0.000s..0.650s against a measured 0.000s..0.649750s
  //
  // and `Slider.appliedPose.time` tracks the closed form to 3.3e-8s — the
  // reader's own `atan2` noise, the order PS38 and PS41 already measure. The
  // reason it does not move is structural: `reachLo`/`reachHi` intersect the
  // driving window with `[0, 360)` directly, which is the same set however many
  // turns out the window sits, and `heldAt` names an END of that intersection
  // rather than the wrapped reading.
  //
  // ⚠️ No figure below appears in the other case, PS41's rule: the low end
  // carries -500.000°, -300.000°, 220.000°, 3.600s and a hold at 1.000s over a
  // 1 s animation; the high end carries 100.000°, 900.000°, 180.000°, 0.200s,
  // 0.000s..0.650s, 27.8% and a hold at 0.000s over a 2 s one. A modulo applied
  // to the wrong end, or a sign edited into it, moves a number that only one of
  // them has.
  const TWO_SECOND_POSE = {
    duration: 2,
    loop: false,
    tracks: [{ bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 2, v: [30] }] }],
  };
  const beyondBelow = refusal(
    sliderPairDirs([pairSlider('yaw', 'yaw-pose', 'yaw-dial', { from: -500, to: 0, scale: 0.005 })]),
    sliderPairMotion(),
  );
  const beyondPast = refusal(
    sliderPairDirs([pairSlider('yaw', 'wide-pose', 'yaw-dial', { from: 100, to: 0, scale: 0.0025 })]),
    sliderPairMotion({ 'wide-pose': TWO_SECOND_POSE }),
  );
  /** Which of the two cases' figures a message carries, read out of it rather than restated. */
  const turnsOut = (message: string): string[] =>
    [
      '-500.000°',
      '-300.000°',
      '220.000°',
      '3.600s',
      "animation's 1s",
      'at 1.000s',
      '100.000°',
      '900.000°',
      '180.000°',
      '0.200s',
      '0.000s..0.650s',
      '27.8%',
      "animation's 2s",
      'at 0.000s',
    ].filter((clause) => message.includes(clause));
  say(
    'PS44_A_RANGE_FURTHER_OUT_THAN_ONE_TURN_IS_READ_BY_MODULO_AT_BOTH_ENDS',
    beyondBelow !== null &&
      beyondPast !== null &&
      beyondBelow.includes('run from -500.000° to -300.000°') &&
      beyondBelow.includes('read as 220.000° and maps to time 3.600s') &&
      beyondBelow.includes("reaches none of the animation's 1s — the whole circle is held on the frame at 1.000s") &&
      beyondBelow.includes('below 0°') &&
      beyondPast.includes('run from 100.000° to 900.000°') &&
      beyondPast.includes('read as 180.000° and maps to time 0.200s') &&
      beyondPast.includes("reaches only 0.000s..0.650s of the animation's 2s") &&
      beyondPast.includes('27.8% of the circle — every reading below 100.000° — is held on the frame at 0.000s') &&
      beyondPast.includes('past 360°') &&
      // 🚫 and neither of them says what one subtraction used to say — both of
      // which are readings, or frames, the runtime does not produce here.
      !beyondBelow.includes('-140.000°') &&
      !beyondBelow.includes('1.800s') &&
      !beyondPast.includes('540.000°') &&
      !beyondPast.includes('1.100s') &&
      // …and no figure of either case appears in the other.
      !beyondBelow.includes('100.000°') &&
      !beyondBelow.includes('900.000°') &&
      !beyondBelow.includes('180.000°') &&
      !beyondBelow.includes('0.200s') &&
      !beyondBelow.includes('27.8%') &&
      !beyondBelow.includes('at 0.000s') &&
      !beyondPast.includes('-500.000°') &&
      !beyondPast.includes('-300.000°') &&
      !beyondPast.includes('220.000°') &&
      !beyondPast.includes('3.600s') &&
      !beyondPast.includes('at 1.000s'),
    beyondBelow === null || beyondPast === null
      ? `one of the two turns-out ranges compiled: below=${beyondBelow === null ? 'compiled' : 'refused'} ` +
        `past=${beyondPast === null ? 'compiled' : 'refused'}`
      : `the range below carries [${turnsOut(beyondBelow).join(' + ') || 'none of the fourteen figures'}]; ` +
        `the range past carries [${turnsOut(beyondPast).join(' + ') || 'none of the fourteen figures'}]`,
    'issue #431: `FromRotate.value` wraps by modulo, so a range more than a turn outside [0, 360) was told a reading ' +
      'no bone can have — -140.000° on the low end, and 540.000° on the high one, which is not even inside the ' +
      'circle the same sentence says is the whole of the output. Measured, a dial at -500° drives the slider to ' +
      '3.600000s and a dial at 900° to 0.200000s, which are the times 220° and 180° drive it to',
  );

  // --- the dead width is a WIDTH, not the distance to the far end (issue #434)
  //
  // 🚨 The `loop: true` consequence names how much of the range is a bone
  // position no reader ever returns, and it computed that as `-lowest` /
  // `highest - 360` — the distance from the boundary to the FAR end. That is
  // the dead width only while the range STRADDLES the boundary. Lying wholly
  // outside, the gap between the boundary and the NEAR end was counted too:
  //
  //     400°..500°     printed 140.000°   true width 100.000°
  //    -340°..-305°    printed 340.000°   true width  35.000°
  //
  // The first is inside one turn and reachable today — a 100°-wide range told
  // that 140° of it is dead, wider than the range itself.
  //
  // ⭐ **This is the third instance of one shape in this one clause.** #417 was
  // a range clause that tested one end because its fixture only ever left the
  // circle at that end; #431 was a reading computed as one subtraction because
  // every fixture sat within one turn; this is a width computed to the far end
  // because `PS42` — the ONLY control that reads this string — straddles 360°,
  // where the two arithmetics agree to the bit. Each time the computation was
  // right about the case its fixture happened to be and silent about the case
  // beside it, and each time nothing caught it because no second fixture stood
  // anywhere else. That is the pattern worth more than the fix.
  //
  // ⭐ And it read as a measurement rather than as a bug because the wrong
  // figure is always a number ALREADY IN THE SENTENCE: past 360°,
  // `highest - 360` reproduces `readAs` (`400°..500°` printed `140.000°`
  // twice, once as the reading and once as a width); below 0°, `-lowest`
  // reproduces `dead.end` with the sign dropped.
  //
  // ⚠️ No figure below appears in the other case, PS41's rule, and the two
  // ranges are chosen so it holds as a SUBSTRING and not just as a number: the
  // past-360° case carries 400.000°, 500.000°, 140.000°, -2.600s, 100.000° and
  // a 1s animation; the below-0° case carries -340.000°, -305.000°, 20.000°,
  // 7.200s, 35.000° and a 0.7s one. The old arithmetic reprints an end of the
  // range as the width, so a control whose ends and width share digits cannot
  // tell the two apart.
  const BELOW_POSE = {
    duration: 0.7,
    loop: false,
    tracks: [{ bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.7, v: [30] }] }],
  };
  const whollyPast = refusal(
    sliderPairDirs([pairSlider('yaw', 'yaw-pose', 'yaw-dial', { from: 400, to: 0, scale: 0.01, loop: true })]),
    sliderPairMotion(),
  );
  const whollyBelow = refusal(
    sliderPairDirs([pairSlider('yaw', 'below-pose', 'yaw-dial', { from: -340, to: 0, scale: 0.02, loop: true })]),
    sliderPairMotion({ 'below-pose': BELOW_POSE }),
  );
  /** Which of the two cases' figures a message carries, read out of it rather than restated. */
  const whollyOut = (message: string): string[] =>
    [
      '400.000°',
      '500.000°',
      '140.000°',
      '-2.600s',
      '100.000°',
      '(0s..1s)',
      '-340.000°',
      '-305.000°',
      '20.000°',
      '7.200s',
      '35.000°',
      '(0s..0.7s)',
    ].filter((clause) => message.includes(clause));
  say(
    'PS45_A_RANGE_WHOLLY_OUTSIDE_THE_CIRCLE_IS_TOLD_ITS_OWN_WIDTH_AND_NOT_THE_REACH_TO_THE_FAR_END',
    whollyPast !== null &&
      whollyBelow !== null &&
      whollyPast.includes('run from 400.000° to 500.000°') &&
      whollyPast.includes('the 100.000° of the range past 360° selects nothing a reading inside the circle') &&
      // 🚫 the far-end reach, which is this range's READING and not its width
      !whollyPast.includes('the 140.000° of the range past 360°') &&
      whollyBelow.includes('run from -340.000° to -305.000°') &&
      whollyBelow.includes('the 35.000° of the range below 0° selects nothing a reading inside the circle') &&
      // 🚫 the far-end reach, which is this range's own printed end unsigned
      !whollyBelow.includes('the 340.000° of the range below 0°') &&
      // …and no figure of either case appears in the other.
      !whollyPast.includes('-340.000°') &&
      !whollyPast.includes('-305.000°') &&
      !whollyPast.includes('20.000°') &&
      !whollyPast.includes('7.200s') &&
      !whollyPast.includes('35.000°') &&
      !whollyPast.includes('(0s..0.7s)') &&
      !whollyBelow.includes('400.000°') &&
      !whollyBelow.includes('500.000°') &&
      !whollyBelow.includes('140.000°') &&
      !whollyBelow.includes('-2.600s') &&
      !whollyBelow.includes('100.000°') &&
      !whollyBelow.includes('(0s..1s)'),
    whollyPast === null || whollyBelow === null
      ? `one of the two wholly-outside ranges compiled: past=${whollyPast === null ? 'compiled' : 'refused'} ` +
        `below=${whollyBelow === null ? 'compiled' : 'refused'}`
      : `400°..500° is told "…${(whollyPast.match(/so the -?\d+\.\d+° of the range[^.]*\./) ?? ['(no width clause)'])[0]}…" ` +
        `and -340°..-305° "…${(whollyBelow.match(/so the -?\d+\.\d+° of the range[^.]*\./) ?? ['(no width clause)'])[0]}…"; ` +
        `the past case carries [${whollyOut(whollyPast).join(' + ') || 'none of the twelve figures'}] and the below ` +
        `case [${whollyOut(whollyBelow).join(' + ') || 'none of the twelve figures'}]`,
    'issue #434: `-lowest` and `highest - 360` measure from the boundary to the FAR end, which is the dead width ' +
      'only when the range straddles the boundary. A range lying wholly outside had the gap between the boundary ' +
      'and its NEAR end counted as dead too, so a 100°-wide dial was told 140° of it selects nothing — wider than ' +
      'the range. The near end has to be clamped to the boundary',
  );

  // --- and the four ranges the clamp must NOT move --------------------------
  //
  // ⭐ A guard tested only on the cases it changes would pass a formula that
  // changed everything, so these four are the load-bearing half — every one of
  // them prints, under the clamp, exactly what it printed before it:
  //
  //   100°..900°     wider than a full turn. The range still STARTS inside the
  //                  circle, so `Math.max(360, lowest)` is 360 and the high
  //                  clamp is inert. This is the row issue #434 names.
  //   -200°..0°      the far end sits EXACTLY on the boundary, so
  //                  `Math.min(0, highest)` is the boundary itself and the low
  //                  clamp is an identity.
  //   -40°..360°     the far end sits exactly on the OTHER boundary — a low-end
  //                  refusal whose `highest` is 360.000° to the bit, so the
  //                  high term's `highest > 360` test is false by a hair and
  //                  the whole of the answer comes from the low term.
  //   -100°..525°    BOTH ends are outside, so both terms fire and both clamps
  //                  are inert: 100° below plus 165° past is 265.000°.
  //
  // 📐 Which of them earns its place is measured rather than asserted. Five
  // ways of writing this arithmetic against the seven rows PS42/PS45/PS46 read,
  // `<-` marking a row that moves:
  //
  //                past    below    turn     zero     360      both     straddle
  //   shipped      100.000  35.000  540.000  200.000   40.000  265.000  140.000
  //   #434's old   140<-    340<-   540      200       40      265      140
  //   no `lo<0`   -300<-     35     440<-    200       40      265     -160<-
  //   no `hi>360`  100     -630<-   540     -160<-     40      265      140
  //   width only   100       35     800<-    200      400<-    625<-    200<-
  //   if/else      100       35     540      200       40      100<-    140
  //
  // ⭐ Two rows are the only witness to their column. `-200°..0°` is the only
  // one of the seven that moves when the `highest > 360` guard comes off — the
  // guard whose absence PS45 catches on the other side. And `-100°..525°` is
  // the only one that moves when the two terms are made an if/else instead of a
  // sum, which is the tidier-looking shape somebody will reach for. `-40°..360°`
  // is the weakest of the four on this table, caught only where three other
  // rows are: it is kept because it is a boundary, and the sibling of the
  // boundary #417 already had to measure rather than reason about.
  //
  // 🔒 `PS42` is the fifth row and it is deliberately somewhere else: it
  // straddles 360°, it is the control that was ALREADY reading this string, and
  // the whole claim of this fix is that it does not move. Restating its figure
  // here would let a later edit satisfy the copy and change the original.
  const STRADDLE_BOTH_POSE = {
    duration: 1,
    loop: false,
    tracks: [{ bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [30] }] }],
  };
  const unmoved: Array<[string, string, string | null]> = [
    [
      'wider than a turn 100°..900°',
      'the 540.000° of the range past 360°',
      refusal(
        sliderPairDirs([pairSlider('yaw', 'wide-pose', 'yaw-dial', { from: 100, to: 0, scale: 0.0025, loop: true })]),
        sliderPairMotion({ 'wide-pose': TWO_SECOND_POSE }),
      ),
    ],
    [
      'far end exactly on 0° -200°..0°',
      'the 200.000° of the range below 0°',
      refusal(
        sliderPairDirs([pairSlider('yaw', 'yaw-pose', 'yaw-dial', { from: -200, to: 0, scale: 0.005, loop: true })]),
        sliderPairMotion(),
      ),
    ],
    [
      'far end exactly on 360° -40°..360°',
      'the 40.000° of the range below 0°',
      refusal(
        sliderPairDirs([pairSlider('yaw', 'yaw-pose', 'yaw-dial', { from: -40, to: 0, scale: 0.0025, loop: true })]),
        sliderPairMotion(),
      ),
    ],
    [
      'both ends outside -100°..525°',
      'the 265.000° of the range below 0°',
      refusal(
        sliderPairDirs([pairSlider('yaw', 'straddle-pose', 'yaw-dial', { from: -100, to: 0, scale: 0.0016, loop: true })]),
        sliderPairMotion({ 'straddle-pose': STRADDLE_BOTH_POSE }),
      ),
    ],
  ];
  const moved = unmoved.filter(([, wanted, message]) => message === null || !message.includes(wanted));
  say(
    'PS46_THE_CLAMP_LEAVES_EVERY_RANGE_THAT_ALREADY_TOUCHES_THE_CIRCLE_WHERE_IT_WAS',
    moved.length === 0,
    moved.length === 0
      ? `all four print what they printed before the clamp: ${unmoved.map(([label, wanted]) => `${label} → "${wanted}"`).join('; ')}`
      : moved
          .map(
            ([label, wanted, message]) =>
              `${label} wanted "${wanted}" but ` +
              (message === null
                ? 'compiled instead of being refused'
                : `got "${(message.match(/so the -?\d+\.\d+° of the range[^.]*\./) ?? ['(no width clause)'])[0]}"`),
          )
          .join(' | '),
    'a fix measured only on the rows it is supposed to change is a fix nobody has bounded. These four are the rows ' +
      'the clamp has to be inert on — a range that starts inside the circle, a range ending exactly on either ' +
      'boundary, and a range hanging off both ends at once. Two of them are the only witness to a mutant on the ' +
      'table above: the far end on 0° is the one row that moves when the `highest > 360` guard comes off, and both ' +
      'ends outside is the one row that moves when the two terms are made an if/else instead of a sum',
  );
}
