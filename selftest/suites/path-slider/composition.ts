import { refusal } from '../../support/probe-refusal.ts';
import { probeDetail } from '../../support/report.ts';
import { gateProbe } from '../../support/gate-probe.ts';
import { timelinePosable, poseAtSample } from '../../support/timeline-pose-probes.ts';
import { validate } from '../../support/supplier-journal.ts';
import { sliderPairDirs, sliderPairMotion, pairSlider, PROBE_DEFAULT_SKIN } from './slider-pair.ts';
import type { createContext } from './context.ts';
import type { runBasics } from './path-and-refusals.ts';

export function runComposition(
  { say, near }: ReturnType<typeof createContext>,
  { boneOf }: ReturnType<typeof runBasics>,
) {
  // --- two sliders meeting on one target (issue #402) -----------------------
  const composedFlag = (constraints: Array<Record<string, unknown>>): number =>
    boneOf(poseAtSample(timelinePosable(sliderPairDirs(constraints), sliderPairMotion()).data, 'turn', 4, 2), 'flag').rotation;
  const yawSlider = (patch: Record<string, unknown> = {}) => pairSlider('yaw', 'yaw-pose', 'yaw-dial', patch);
  const pitchSlider = (patch: Record<string, unknown> = {}) => pairSlider('pitch', 'pitch-pose', 'pitch-dial', patch);
  const pairGate = (
    constraints: Array<Record<string, unknown>>,
    motionExtra: Record<string, unknown> = {},
    skins?: Record<string, unknown>,
  ): ReturnType<typeof validate> => gateProbe(sliderPairDirs(constraints, skins), sliderPairMotion(motionExtra));
  const a40Of = (report: ReturnType<typeof validate>): string[] =>
    report.failures.filter((f) => f.assertion === 'A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET').map((f) => f.detail);

  const defaultPair = composedFlag([yawSlider(), pitchSlider()]);
  const swappedPair = composedFlag([pitchSlider(), yawSlider()]);
  const additivePair = composedFlag([yawSlider({ additive: true }), pitchSlider({ additive: true })]);
  const mixedPair = composedFlag([yawSlider({ additive: false }), pitchSlider({ additive: true })]);
  say(
    'PS25_two_sliders_on_one_bone_compose_only_when_the_LATER_one_is_additive',
    near(defaultPair, 18.75, 0.01) &&
      near(swappedPair, 7.5, 0.01) &&
      near(additivePair, 26.25, 0.01) &&
      near(mixedPair, 26.25, 0.01),
    `yaw contributes 7.50° and pitch 18.75°: both at the default pose flag at ${defaultPair.toFixed(4)}°, the same two ` +
      `with the constraints array swapped pose ${swappedPair.toFixed(4)}°, both additive pose ${additivePair.toFixed(4)}° ` +
      `and a non-additive yaw under an additive pitch poses ${mixedPair.toFixed(4)}°`,
    'the whole assertion below rests on this being an ERASURE rather than a blend, and on the erasing one being the later ' +
      'entry in the constraints array — both are read off a posed skeleton here rather than asserted',
  );

  const bothDefault = pairGate([yawSlider(), pitchSlider()]);
  const bothDefaultDetail = a40Of(bothDefault)[0] ?? '';
  say(
    'PS26_A40_fires_on_two_non_additive_sliders_that_key_one_bone',
    a40Of(bothDefault).length === 1 &&
      bothDefaultDetail.includes('bone "flag" rotate') &&
      bothDefaultDetail.includes('"yaw"') &&
      bothDefaultDetail.includes('"pitch"') &&
      bothDefaultDetail.includes('Today "pitch"'),
    a40Of(bothDefault).join(' | ') || 'A40 accepted two sliders whose animations key one bone with neither of them additive',
    'the rig PS25 measured at 18.75° — one axis of two alive — with every other assertion green',
  );

  const bothAdditive = pairGate([yawSlider({ additive: true }), pitchSlider({ additive: true })]);
  say(
    'PS27_two_ADDITIVE_sliders_on_one_bone_are_green',
    bothAdditive.failures.length === 0 && bothAdditive.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET'),
    bothAdditive.failures.length === 0
      ? `${bothAdditive.passed.length} assertions ran and A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET ${
          bothAdditive.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET') ? 'is one of them' : 'is NOT one of them'
        }`
      : `[${bothAdditive.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'the positive control, and the point of the whole rule: this is the CORRECT two-axis rig — PS25 poses it at 26.25°, ' +
      'the sum — so an assertion that refused it would have taken the feature away rather than gated it',
  );

  const mixedGate = pairGate([yawSlider({ additive: true }), pitchSlider({ additive: false })]);
  const mixedDetail = a40Of(mixedGate)[0] ?? '';
  say(
    'PS28_A40_fires_on_a_mixed_pair_whose_LATER_slider_is_not_additive',
    a40Of(mixedGate).length === 1 && mixedDetail.includes('Today "pitch"') && mixedDetail.includes('"yaw"'),
    a40Of(mixedGate).join(' | ') || 'A40 accepted an additive slider under a non-additive one',
    'the flag that decides is the LATER slider\'s: PS25 measures the same pair the other way round at 26.25° because a ' +
      'non-additive apply that runs FIRST is overwritten by nothing, and the assertion has to draw the line where the arithmetic does',
  );

  const disjoint = pairGate([yawSlider(), pairSlider('tilt', 'tilt-pose', 'pitch-dial')]);
  say(
    'PS29_two_sliders_on_DISJOINT_targets_are_green',
    disjoint.failures.length === 0 && disjoint.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET'),
    disjoint.failures.length === 0
      ? 'two non-additive sliders, one keying bone "flag" and one keying bone "tilt": A40 ' +
        `${disjoint.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET') ? 'ran and passed' : 'did NOT run'}`
      : `[${disjoint.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'the unit is spine-core\'s own propertyIds, so "two sliders" is never the finding — "two sliders on one property" is. ' +
      'A PASS rather than a SKIP because the comparison was made and answered',
  );

  const alone = pairGate([yawSlider()]);
  const aloneSkip = alone.skipped.find((s) => s.assertion === 'A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET');
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). Two of the four
  // terms went unread — the failure list and the pass list — and the sentence
  // that printed instead was the SKIP itself, which is the control's own
  // success claim. Planted with `check()` recording a skipped assertion as
  // passed as well, this printed `SKIP: the skeleton declares 1 slider
  // constraint…` on the run where A40 was in the skips AND in `passed`.
  const aloneProbes = [
    ...(alone.failures.length === 0
      ? []
      : [`the single-slider rig failed ${alone.failures.length}: ${alone.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`]),
    ...(aloneSkip === undefined ? ['A40 reported no skip at all on a single-slider rig'] : []),
    ...(aloneSkip !== undefined && !aloneSkip.reason.includes('1 slider constraint')
      ? [`the skip does not name the count it turned on: "${aloneSkip.reason}"`]
      : []),
    ...(alone.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET')
      ? ['A40 is in `passed` as well as in the skips — the vacuous pass beside the skip, which is the whole subject']
      : []),
  ];
  const aloneHeld = aloneProbes.length === 0;
  say(
    'PS30_one_non_additive_slider_leaves_A40_with_nothing_to_compare',
    aloneHeld,
    probeDetail(
      aloneHeld,
      aloneProbes,
      aloneSkip ? `SKIP: ${aloneSkip.reason}` : 'A40 did not report a skip on a single-slider rig',
      (count) => `${count} way(s) the single-slider rig is not the clean skip:`,
    ),
    'a lone non-additive slider is the ordinary case and must stay legal — and an assertion with nothing to look at reports ' +
      'SKIP, never a pass, or the count says a rig was checked for something nobody could check',
  );

  const skinned = pairGate(
    [yawSlider({ skin: true }), pitchSlider({ skin: true })],
    {},
    { default: PROBE_DEFAULT_SKIN, left: { slider: ['yaw'] }, right: { slider: ['pitch'] } },
  );
  say(
    'PS31_two_sliders_a_SKIN_SWITCH_keeps_apart_are_green',
    skinned.failures.length === 0 && skinned.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET'),
    skinned.failures.length === 0
      ? 'the same two non-additive sliders on bone "flag", each skinRequired and listed by a different skin: A40 ' +
        `${skinned.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET') ? 'ran and passed' : 'did NOT run'}`
      : `[${skinned.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'updateCache activates a skinRequired constraint only while the CURRENT skin lists it, and a skeleton wears one skin, ' +
      'so these two are never in the same frame — the exemption is structural, and this is the control that it exists',
  );

  const fade = {
    duration: 1,
    loop: false,
    tracks: [{ slot: 'marker', property: 'rgba', keys: [{ t: 0, v: [1, 1, 1, 1] }, { t: 1, v: [1, 1, 1, 0] }] }],
  };
  const dim = {
    duration: 1,
    loop: false,
    tracks: [{ slot: 'marker', property: 'rgba', keys: [{ t: 0, v: [1, 1, 1, 1] }, { t: 1, v: [0.2, 0.2, 0.2, 1] }] }],
  };
  const colours = pairGate(
    [
      pairSlider('fade', 'marker-fade', 'yaw-dial', { additive: true }),
      pairSlider('dim', 'marker-dim', 'pitch-dial', { additive: true }),
    ],
    { 'marker-fade': fade, 'marker-dim': dim },
  );
  const colourDetails = a40Of(colours);
  say(
    'PS32_A40_fires_when_the_shared_timeline_cannot_be_additive_AT_ALL',
    colourDetails.length === 2 &&
      colourDetails.some((d) => d.includes('slot "marker" rgb')) &&
      colourDetails.some((d) => d.includes('slot "marker" alpha')) &&
      colourDetails.every((d) => d.includes('writes its value outright whatever the flags say')) &&
      colourDetails.every((d) => d.includes('`RGBATimeline.apply` posed twice with `add` set')),
    colourDetails.join(' | ') || 'A40 accepted two additive sliders sharing one slot colour',
    'both sliders say `additive: true` and it buys them nothing: `RGBATimeline.apply1` never reads the flag, so the later ' +
      'one still overwrites — a message that told this author to set the flag they already set would be a gate teaching a ' +
      'fix that does not work. ⭐ Since #655 the message names what was MEASURED rather than what the class declares: ' +
      '`Timeline.additive` said the same thing here and said the wrong thing about two other classes, so this control ' +
      'pins the posed sentence and not the flag\'s',
  );

  const weighted = pairGate([yawSlider({ mix: 0.5 }), pitchSlider({ mix: 0.5 })]);
  const weightedSkip = weighted.skipped.find((s) => s.assertion === 'A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET');
  // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498), and `S01`'s shape
  // one suite over: exactly one term of three went unread — that the gate came
  // back with nothing failing — and the other two have a branch that names
  // them. Planted with A37's mix floor raised so a half-mixed pair faults on
  // A37, the old detail printed `SKIP: 0 of the 2 slider constraints apply at
  // full authority …`, which is TRUE, COMPLETE and this control's own success
  // sentence: the skip is reported and the two failures standing beside it are
  // not, which is the whole subject.
  say(
    'PS33_two_sliders_BELOW_full_authority_are_left_alone',
    weighted.failures.length === 0 && weightedSkip !== undefined && weightedSkip.reason.includes('full authority'),
    `${weightedSkip ? `SKIP: ${weightedSkip.reason}` : 'A40 had an opinion about a pair of half-mixed sliders'}` +
      ` — ${
        weighted.failures.length === 0
          ? 'and nothing else on this rig failed'
          : `while ${weighted.failures.length} assertion(s) DID fail on the same rig: ` +
            `${weighted.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`
      }`,
    'at mix < 1 the apply is `current + (value + setup - current) * alpha` — a lerp FROM the pose it found, so the earlier ' +
      'slider still contributes. The erasure this rule refuses is only total at full authority, and a rule that fired here ' +
      'would be refusing a legitimate weighting',
  );

  const sweep = {
    duration: 1,
    loop: false,
    tracks: [{ bone: 'yaw-dial', property: 'rotate', keys: [{ t: 0, v: [-15] }, { t: 1, v: [15] }] }],
  };
  // -15°..+15° onto 0..1s: to = 0.5 at the neutral, 1/30 of a second per degree.
  const crossesZero = (patch: Record<string, unknown> = {}): Array<Record<string, unknown>> => [
    pairSlider('yaw', 'yaw-pose', 'yaw-dial', { from: 0, to: 0.5, scale: 1 / 30, ...patch }),
  ];
  const wrapped = refusal(sliderPairDirs(crossesZero()), sliderPairMotion({ sweep }));
  say(
    'PS34_a_rotate_slider_whose_range_crosses_zero_with_local_false_is_refused',
    wrapped !== null &&
      wrapped.includes('run from -15.000° to 15.000°') &&
      wrapped.includes('read as 345.000°') &&
      wrapped.includes('maps to time 12.000s') &&
      // …and the computed consequence, which this end shares with the other one
      // (issue #423): the window is -15°..15°, the reader returns [0, 360), so
      // 0°..15° is all of the circle that lands in the animation — 0.500s..1.000s
      // of it — and the 345° above 15° is held on the last frame.
      wrapped.includes("reaches only 0.500s..1.000s of the animation's 1s") &&
      wrapped.includes('95.8% of the circle — every reading above 15.000° — is held on the frame at 1.000s') &&
      wrapped.includes('"local": true'),
    wrapped === null ? 'the compile went through' : `refused with: ${wrapped}`,
    'FromRotate.value ends `if (value < 0) value += 360`, so the negative half of the axis is not merely wrong, it is ' +
      'unreachable — and the refusal has to carry the arithmetic, because the author cannot see the frame it pins to',
  );

  const unwrapped = pairGate(crossesZero({ local: true }), { sweep });
  const sweptData = timelinePosable(sliderPairDirs(crossesZero({ local: true })), sliderPairMotion({ sweep })).data;
  const swept = [0, 2, 4].map((sample) => boneOf(poseAtSample(sweptData, 'sweep', 4, sample), 'flag').rotation);
  say(
    'PS35_the_same_range_with_local_true_compiles_and_drives_its_whole_negative_half',
    unwrapped.failures.length === 0 && near(swept[0], 0, 0.01) && near(swept[1], 15, 0.01) && near(swept[2], 30, 0.01),
    `the dial sweeping -15° -> 0° -> +15° poses flag at ${swept.map((v) => `${v.toFixed(3)}°`).join(' -> ')}` +
      (unwrapped.failures.length ? ` — but the gate said [${unwrapped.failures.map((f) => f.assertion).join(', ')}]` : ''),
    'the refusal above is only worth having if the form it points at works: `local: true` reads `source.rotation` signed ' +
      'and unwrapped, so the negative half maps to the first half of the animation instead of past its end',
  );

  return { wrapped, pairGate };
}
