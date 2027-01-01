import { type Frame, PROTOCOL_FPS, sampleAnimation, posableFromText } from '../../src/render.ts';
import { ROOT } from '../support/root.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { reportCase, probeDetail } from '../support/report.ts';
import { gateProbe } from '../support/gate-probe.ts';
import { refusal } from '../support/probe-refusal.ts';
import { gateProbeArtifacts } from '../support/probe-build.ts';
import { docSlotKeysTwin } from '../support/document-timeline-probes.ts';
import { stepProbe } from '../support/stepped-probe.ts';
import type { CompileResult, MotionSpec, MotionValueKey } from '../../src/types.ts';
import { join } from 'node:path';
import { writeFileSync, readFileSync } from 'node:fs';
import { compile, CompileError } from '../../src/compile.ts';
import { BONE_TRACKS, PHYSICS_TRACKS, colourKey, headerBoxNumber, keyTime, rgbaHex } from '../../src/compile/keys-colour.ts';
import { compileDeformTrack, compileEvents, compileSequenceTrack, compileValueTrack, rawCurve } from '../../src/compile/motion-tracks.ts';
import { raisedBy } from '../support/plant-faults.ts';
import { float32Step } from '../../src/timelines.ts';
import { trackedFiles } from '../support/tracked-paths.ts';

// ---------------------------------------------------------------------------
// key times against the declared duration
// ---------------------------------------------------------------------------
//
// Rule 4 and `A09` each compare ONE number per animation — the largest key time
// across every track — against the declared duration, within 1/60 s. Neither
// ever looked at an individual timeline's own last key, and rung 6 fell straight
// through the gap: its authoring tooling rounded key times to 4 dp, so a
// one-frame attachment reveal landed at 5.6667 while the animation declared
// 68/12 s (5.666666…). Being 0.000034 s past the end is nowhere near 1/60 s,
// another track already sat on the declared duration, so the animation's max key
// time was right and both checks read as agreeing. The reveal never fired, and
// only re-rendering the animation and diffing the last two frames showed it
// (issue #54).
//
// The probe declares 68/12 s on purpose: a duration no number of microseconds,
// and no float, lands on. Rounding a key placed exactly there to NEAREST put it
// 3.3e-7 s past the end on the 1e-6 grid rigc emitted until #716 — legal only
// because the tolerance was a step of that grid and not zero. Since #99 the
// compiler has rounded key times DOWN (`keyTime`), and since #716 onto the float
// below, so that case rides on the grid rather than on the tolerance, and K04 is
// where the tolerance — one float32 step at the duration, `float32Step` — is
// still load-bearing: a key whose own time names a float can be stored past it.
//
// K05/K06 are the other half of the same rule, from the player's side rather than
// the duration's: 2/12 s and 5/30 s are both 0.16666666…, nearest emits 0.166667,
// and 0.166667 is LARGER than either — so a stepped key written for sample 2 was
// applied at sample 3, inside the animation, where there is no duration to compare
// against and nothing errors (issue #99, the spineboy run's muzzle flare).

/** The rung 6 duration: 68 frames at 12 fps, and not representable in decimal. */
const SIXTY_EIGHT_TWELFTHS = 68 / 12;

/** Rung 6's key time, as its authoring tooling rounded it. */
const ROUNDED_TO_4DP = 5.6667;

/**
 * Two tracks, each with its own last key time.
 *
 * `anchor` is what made rung 6 invisible: a second track sitting on the declared
 * duration keeps the animation's max key time — the only number Rule 4 and A09
 * ever compared — correct no matter where `lastKey` lands.
 */
function keyTimeMotion(duration: number, anchor: number, lastKey: number): Record<string, unknown> {
  return {
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: {},
    animations: {
      reveal: {
        duration,
        loop: false,
        tracks: [
          {
            slot: 'block',
            property: 'rgba',
            keys: [
              { t: 0, v: [1, 1, 1, 1] },
              { t: anchor, v: [1, 1, 1, 1] },
            ],
          },
          {
            slot: 'marker',
            property: 'attachment',
            keys: [
              { t: 0, v: null },
              { t: lastKey, v: 'marker' },
            ],
          },
        ],
      },
    },
  };
}

/** The 12 fps sample the spineboy run's flare was written for: 2/12 s, and 5/30 s too. */
const TWO_TWELFTHS = 2 / 12;

/**
 * A stepped attachment reveal at `revealAt`, inside an animation `duration` long.
 *
 * The `block` track only pins the declared duration; the reveal is the subject.
 * An attachment timeline is inherently stepped, which is why it is the one that
 * shows this: an interpolated track fired a frame late is a frame of slightly
 * wrong values, and a stepped one is the wrong picture outright.
 */
function steppedRevealMotion(revealAt: number, duration: number): Record<string, unknown> {
  return {
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: {},
    animations: {
      reveal: {
        duration,
        loop: false,
        tracks: [
          {
            slot: 'block',
            property: 'rgba',
            keys: [
              { t: 0, v: [1, 1, 1, 1] },
              { t: duration, v: [1, 1, 1, 1] },
            ],
          },
          {
            slot: 'marker',
            property: 'attachment',
            keys: [
              { t: 0, v: null },
              { t: revealAt, v: 'marker' },
            ],
          },
        ],
      },
    },
  };
}

/** Is the reveal's attachment drawn in this sampled frame? */
function markerShows(frames: Frame[], index: number): boolean {
  return frames[index].pieces.some((piece) => piece.slot === 'marker');
}

function runKeyTimeSuite(): number {
  const dirs = writeProbeRig();
  let bad = 0;
  console.log('\n── key times against the declared duration (self-contained) ──');
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const onGrid = keyTimeMotion(SIXTY_EIGHT_TWELFTHS, SIXTY_EIGHT_TWELFTHS, SIXTY_EIGHT_TWELFTHS);
  const green = gateProbe(dirs, onGrid);
  say(
    'CONTROL_A_KEY_ON_THE_DECLARED_DURATION_IS_GREEN',
    green.failures.length === 0 && green.passed.includes('A09_ANIMATION_DURATION_MATCHES_SPEC'),
    green.failures.length === 0
      ? `both tracks key ${SIXTY_EIGHT_TWELFTHS}s, a duration no float lands on — keyTime stores it on the float below, and ` +
        `A09_ANIMATION_DURATION_MATCHES_SPEC ${
          green.passed.includes('A09_ANIMATION_DURATION_MATCHES_SPEC') ? 'ran and held' : 'did NOT run'
        }`
      : `[${green.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'a key the author put ON a duration that is not a float must compile; before #99 it was the epsilon that allowed it, and now it is the grid',
  );

  const rounded = refusal(dirs, keyTimeMotion(SIXTY_EIGHT_TWELFTHS, SIXTY_EIGHT_TWELFTHS, ROUNDED_TO_4DP));
  say(
    'K01_a_key_rounded_past_the_declared_duration_is_refused',
    rounded !== null && rounded.includes('past the declared duration'),
    rounded === null
      ? 'the compile went through — the key that nothing will ever sample was emitted'
      : `refused with: ${rounded}`,
    'rung 6: 4 dp rounding put an attachment reveal 0.000034s past the end, 1/1000 of the tolerance Rule 4 compares with',
  );

  const artifact = gateProbeArtifacts(
    dirs,
    onGrid,
    (skeleton) => {
      const animations = skeleton.animations as Record<
        string,
        { slots?: Record<string, Record<string, Array<Record<string, unknown>>>> }
      >;
      const attachment = animations.reveal.slots?.marker.attachment;
      if (!attachment) throw new Error('the probe emitted no attachment timeline');
      attachment[attachment.length - 1].time = ROUNDED_TO_4DP;
    },
    'spine',
    // The same last key's time, in the document (issue #1025, cut 4c-3).
    docSlotKeysTwin('reveal', 'marker', 'attachment', (keys) => void (keys[keys.length - 1].time = ROUNDED_TO_4DP)),
  );
  say(
    'K02_A09_catches_the_same_overshoot_in_an_artifact_the_compiler_never_saw',
    artifact.failures.some((f) => f.assertion === 'A09_ANIMATION_DURATION_MATCHES_SPEC'),
    artifact.failures.find((f) => f.assertion === 'A09_ANIMATION_DURATION_MATCHES_SPEC')?.detail ??
      'A09 accepted a loaded duration 0.000034s past the one the spec declares',
    'the loaded duration IS the largest key time, so A09 sees this overshoot — it just used to tolerate 1/60 s of it',
  );

  const short = gateProbe(dirs, keyTimeMotion(1, 0.99, 0.99));
  say(
    'K03_a_last_key_inside_one_frame_of_the_end_is_still_accepted',
    short.failures.length === 0 && short.passed.includes('A09_ANIMATION_DURATION_MATCHES_SPEC'),
    short.failures.length === 0
      ? 'declared 1s, last key 0.99s — an animation may hold its final pose, and 1/60 s of slack is R7; ' +
        `A09_ANIMATION_DURATION_MATCHES_SPEC ${
          short.passed.includes('A09_ANIMATION_DURATION_MATCHES_SPEC') ? 'ran and held' : 'did NOT run'
        }`
      : `[${short.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'only the OVERSHOOT arm is about the sample grid; tightening both would make R7 a frame-accurate duration rule',
  );

  // The runtime reads times back out of a Float32Array, whose steps grow with the
  // value. 972 frames at 30 fps is 32.4 s — a time that names a float, so
  // `keyTime` writes it unchanged — and float32 stores it as 32.400001525878906:
  // a legal key on the declared duration, arriving 1.5e-6 s late, half again the
  // flat 1e-6 epsilon that stood here until #716. A flat epsilon would fail
  // correct data for being long, which is why the tolerance, in the compiler's
  // Rule 4 and in A09 alike, is one float32 step at the duration.
  //
  // ⚠️ It used to be 971/30, and #99 made that vacuous: 32.366666… now emits as
  // 32.366666 and lands 1.8e-6 s BEFORE the declared duration, so the case passed
  // without the float32 slack being needed at all. A control that cannot fail is
  // not a control — this one is chosen so that dropping `float32Step` still
  // reddens it.
  const long = 972 / 30;
  const far = gateProbe(dirs, keyTimeMotion(long, long, long));
  say(
    'K04_a_long_animation_does_not_fail_for_float32_quantisation',
    far.failures.length === 0 && far.passed.includes('A09_ANIMATION_DURATION_MATCHES_SPEC'),
    far.failures.length === 0
      ? `${long}s declared and keyed; the emitted ${long} loads back as ${Math.fround(long)}, and ` +
        `A09_ANIMATION_DURATION_MATCHES_SPEC ${
          far.passed.includes('A09_ANIMATION_DURATION_MATCHES_SPEC') ? 'ran and held' : 'did NOT run'
        }`
      : `[${far.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'the two layers read different grids: 1e-6 s is fixed, a float32 step at 32 s is 3.8e-6 s and at 5 s is 4.8e-7 s',
  );

  // K05/K06 are about the DIRECTION the grid rounds, not about the duration, and
  // they are the pair: K05 asserts the key lands on its own sample and K06 asserts
  // the probe can still say "not yet". Without K06, an instrument that reported
  // every frame as showing the marker would pass K05 and measure nothing.
  const onSample = stepProbe(dirs, steppedRevealMotion(TWO_TWELFTHS, 4 / 12), 'reveal', PROTOCOL_FPS);
  say(
    'K05_a_stepped_key_on_the_sample_grid_fires_on_that_sample',
    markerShows(onSample, 2) && !markerShows(onSample, 1),
    markerShows(onSample, 2)
      ? `a reveal keyed at 2/12 s is drawn at sample 2 of ${PROTOCOL_FPS} fps and not before it`
      : 'the reveal keyed at 2/12 s is NOT drawn at sample 2 — it fires a frame late, silently',
    'spineboy: 2/12 s is 0.16666666…, r6 to nearest emits 0.166667, and 0.166667 > 2/12 — the muzzle flare fired one 12 fps frame late (issue #99)',
  );

  const offSample = stepProbe(dirs, steppedRevealMotion(2.5 / 12, 4 / 12), 'reveal', PROTOCOL_FPS);
  say(
    'K06_a_key_between_two_samples_still_waits_for_the_later_one',
    !markerShows(offSample, 2) && markerShows(offSample, 3),
    !markerShows(offSample, 2) && markerShows(offSample, 3)
      ? 'a reveal keyed at 2.5/12 s is drawn at sample 3 and not at sample 2 — rounding down is not "always one sample earlier"'
      : `sample 2 shows ${String(markerShows(offSample, 2))}, sample 3 shows ${String(markerShows(offSample, 3))}`,
    "K05's negative control: a probe that answered \"drawn\" for every frame would pass K05 while measuring nothing",
  );

  // --- K07-K09: #99's doctrine on the float32 grid (issue #716) -------------
  //
  // Key times are emitted as float names like every other number, and they keep
  // the one rule that is theirs: never stored LATER than the time the author
  // meant. A time that already names a float is written back unchanged — that
  // is every time an editor export carries — and a time off that grid steps to
  // the largest float not above it. The retired grid is restated here only to
  // prove each case discriminates against it.
  const oldKeyGrid = (t: number): number => {
    let units = Math.round(t * 1e6);
    if (units / 1e6 > t) units -= 1;
    return units / 1e6;
  };
  const floatAbove = (f: number): number => {
    const bits = new Uint32Array(new Float32Array([f]).buffer);
    bits[0] += f >= 0 ? 1 : -1;
    return new Float32Array(bits.buffer)[0];
  };
  const revealBuild = (revealAt: number, duration: number): CompileResult => {
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(steppedRevealMotion(revealAt, duration), null, 2)}\n`);
    return compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
  };
  const revealTimeOf = (result: CompileResult): number => {
    const slots = (result.skeleton.animations.reveal as { slots?: Record<string, Record<string, Array<{ time?: number }>>> }).slots;
    return Number(slots?.marker?.attachment?.[1]?.time);
  };

  const named = [1.4333333, 0.2, 0.5];
  const namedEmitted = named.map((t) => revealTimeOf(revealBuild(t, 2)));
  const namedProbes = [
    ...(named.some((t) => oldKeyGrid(t) !== t) ? [] : ['every time is already on the 1e-6 grid, so the case cannot tell the two grids apart']),
    ...named.flatMap((t, i) => (namedEmitted[i] === t ? [] : [`a reveal at ${t} was emitted at ${namedEmitted[i]}`])),
  ];
  const namedHeld = namedProbes.length === 0;
  say(
    'K07_a_key_time_that_names_a_float_is_emitted_unchanged',
    namedHeld,
    probeDetail(
      namedHeld,
      namedProbes,
      `reveals at ${named.join(', ')} were emitted at ${namedEmitted.join(', ')} — the 1e-6 grid moved ` +
        `${named.filter((t) => oldKeyGrid(t) !== t).map((t) => `${t} to ${oldKeyGrid(t)}`).join(', ')}`,
    ),
    'an editor export writes every key time as its float\'s shortest name, and `keyTime` rounded every one with more ' +
      'than six decimals down onto the 1e-6 grid on a rebuild — a correct stored time, and not the file it was read from',
  );

  const offGrid = TWO_TWELFTHS;
  const offBuild = revealBuild(offGrid, 4 / 12);
  const offEmitted = revealTimeOf(offBuild);
  const offStored = Math.fround(offEmitted);
  const offFrames = sampleAnimation(posableFromText(offBuild.skeletonText, offBuild.atlasText, dirs.outDir).data, 'reveal', PROTOCOL_FPS);
  const offProbes = [
    ...(Math.fround(offGrid) > offGrid ? [] : [`the float nearest ${offGrid} is not above it, so rounding to nearest would be right and this measures nothing`]),
    ...(offStored <= offGrid ? [] : [`${offGrid} was stored at ${offStored}, later than the time it was written for`]),
    ...(floatAbove(offStored) > offGrid ? [] : [`${offGrid} was stored at ${offStored}, and ${floatAbove(offStored)} is a later float still not above it`]),
    ...(markerShows(offFrames, 2) && !markerShows(offFrames, 1) ? [] : ['the reveal is not drawn at sample 2 and only from there']),
  ];
  const offHeld = offProbes.length === 0;
  say(
    'K08_a_key_time_off_the_float_grid_is_stored_at_the_largest_float_not_above_it_and_fires_on_its_sample',
    offHeld,
    probeDetail(
      offHeld,
      offProbes,
      `2/12 s (${offGrid}) is emitted ${offEmitted} and stored at ${offStored}, the float below the nearest one ` +
        `(${Math.fround(offGrid)}, which is later); the reveal is drawn at sample 2 of ${PROTOCOL_FPS} fps and not before`,
    ),
    'issue #99 on the new grid: 2/12 s is the spineboy flare\'s own time, and its nearest float is LATER than it, so ' +
      'a formatter that rounded key times like any other number would put the flare a frame late in exactly the ' +
      'way six decimals did',
  );

  // The plant for K08: the same file with the key stored ONE float later, at
  // the nearest float instead of the one below. What it proves is that the
  // direction still decides a frame at float granularity, so K08 is not green
  // because no single step could matter.
  const lateSkeleton = JSON.parse(offBuild.skeletonText) as { animations: Record<string, { slots: Record<string, Record<string, Array<{ time?: number }>>> }> };
  lateSkeleton.animations.reveal.slots.marker.attachment[1].time = Math.fround(offGrid);
  const lateFrames = sampleAnimation(
    posableFromText(`${JSON.stringify(lateSkeleton, null, 2)}\n`, offBuild.atlasText, dirs.outDir).data,
    'reveal',
    PROTOCOL_FPS,
  );
  const lateHeld = floatAbove(offStored) === Math.fround(offGrid) && !markerShows(lateFrames, 2) && markerShows(lateFrames, 3);
  say(
    'K09_the_same_key_stored_one_float_later_fires_a_frame_late',
    lateHeld,
    `stored at ${Math.fround(offGrid)} — ${floatAbove(offStored) === Math.fround(offGrid) ? 'one float' : 'NOT one float'} ` +
      `above K08's ${offStored} — the reveal is drawn at sample 2: ${String(markerShows(lateFrames, 2))}, at sample 3: ` +
      `${String(markerShows(lateFrames, 3))}`,
    'K08\'s negative control: one float step is all that separates the right frame from the next one here, so a ' +
      'key-time rule that rounded to nearest float would be the #99 defect again, one decimal place further in',
  );

  // --- K10-K13: a key that does not come after the one before it (issue #1506)
  //
  // The refusal used to print only the later key's time, `(at t=1)`, and a
  // phrase generated as four one-second cycles each written t = 0…1 collides at
  // every cycle boundary — which read exactly like an ordinary slip. The message
  // now names both keys, and adds the cycle sentence only when the keys after the
  // pair repeat the spacing of the keys before it. Each case is held with a plant
  // that moves the sentence the other way, so a predicate that accepted any text
  // would be seen to.
  const orderMotion = (duration: number, track: Record<string, unknown>): Record<string, unknown> => ({
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: {},
    animations: { order: { duration, tracks: [track] } },
  });
  const orderRefusal = (motion: Record<string, unknown>): { code: string | null; message: string } => {
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
    try {
      compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
      return { code: null, message: 'the compile went through' };
    } catch (err) {
      return err instanceof CompileError ? { code: err.code ?? null, message: err.message } : { code: null, message: `NOT a CompileError: ${(err as Error).message}` };
    }
  };
  const ORDER_CODE = 'CE_COMPILE_KEY_TIMES_NOT_INCREASING';
  const CYCLE_SENTENCE = 'ends one key before its period';
  const pair = (i: number, at: number, before: number): string => `key ${i} at t=${at} does not come after key ${i - 1} at t=${before}`;
  /** The probes one refusal fails: the code, the leading phrase, the pair, and the cycle sentence present or absent. */
  const orderProbes = (got: { code: string | null; message: string }, named: string, cycle: boolean): string[] => [
    ...(got.code === ORDER_CODE ? [] : [`refused under ${String(got.code)}, not ${ORDER_CODE}: ${got.message}`]),
    ...(got.message.includes('key times must strictly increase') ? [] : ['the leading phrase the guide row and existing readers match is gone']),
    ...(got.message.includes(named) ? [] : [`the message does not name the pair "${named}": ${got.message}`]),
    ...(got.message.includes(CYCLE_SENTENCE) === cycle ? [] : [`the cycle sentence is ${cycle ? 'missing' : 'present'}: ${got.message}`]),
  ];
  const orderCase = (
    name: string,
    got: { code: string | null; message: string },
    named: string,
    cycle: boolean,
    planted: string,
    why: string,
  ): void => {
    const probes = orderProbes(got, named, cycle);
    // The plant: the same refusal with the sentence moved the other way must fail.
    const raised = raisedBy(orderProbes({ code: got.code, message: planted }, named, cycle), { at: `the cycle sentence is ${cycle ? 'missing' : 'present'}` });
    if (raised.length !== 1) probes.push(`the plant (${cycle ? 'sentence removed' : 'sentence appended'}) was not caught: it raised [${raised.join('; ')}]`);
    const held = probes.length === 0;
    say(name, held, probeDetail(held, probes, `refused with: ${got.message} — plant (${cycle ? 'sentence removed' : 'sentence appended'}) caught`), why);
  };

  // The exam shape: a 4 s phrase of four 1 s cycles, each generated t = c … c + 1,
  // so key 5 repeats key 4's t=1. Driven through a bone track and a slot track,
  // two of the six call sites.
  const cycles = (v: (k: number) => unknown): Array<{ t: number; v: unknown }> =>
    [0, 1, 2, 3].flatMap((c) => [0, 0.25, 0.5, 0.75, 1].map((s, k) => ({ t: c + s, v: v(k) })));
  const examBone = orderRefusal(orderMotion(4, { bone: 'block', property: 'rotate', keys: cycles((k) => [k % 2 === 0 ? 0 : 20]) }));
  const examSlot = orderRefusal(orderMotion(4, { slot: 'block', property: 'rgba', keys: cycles((k) => [1, 1, 1, k % 2 === 0 ? 1 : 0.5]) }));
  const examCycleCut = (message: string): string => message.slice(0, message.indexOf('. The keys from'));
  orderCase(
    'K10_a_phrase_whose_cycles_each_end_on_the_next_ones_first_key_is_refused_with_the_pair_and_the_cycle_sentence',
    examBone,
    pair(5, 1, 1),
    true,
    examCycleCut(examBone.message),
    'issue #1506: four cycles generated t = 0…1 each collided at every boundary, and `(at t=1)` read like a slip — the fix took a journal entry to find',
  );
  orderCase(
    'K11_the_same_phrase_on_a_slot_track_goes_through_the_same_text',
    examSlot,
    pair(5, 1, 1),
    true,
    examCycleCut(examSlot.message),
    'the refusal is thrown at six sites, one helper — a second timeline kind on the same input shows the text is shared rather than copied',
  );
  const offPeriod = orderRefusal(orderMotion(2, { slot: 'block', property: 'rgba', keys: [0, 0.5, 0.5, 0.75].map((t) => ({ t, v: [1, 1, 1, 1] })) }));
  orderCase(
    'K12_a_duplicate_whose_following_keys_do_not_repeat_the_phrase_carries_the_pair_alone',
    offPeriod,
    pair(2, 0.5, 0.5),
    false,
    `${offPeriod.message}. ${CYCLE_SENTENCE}`,
    'the sentence is read off the keys, not guessed: keys 0, 0.5 then 0.5, 0.75 do not repeat a 0.5 s spacing, so naming a cycle there would invent one',
  );
  const backwards = orderRefusal(orderMotion(2, { slot: 'block', property: 'rgba', keys: [0, 0.6, 0.4].map((t) => ({ t, v: [1, 1, 1, 1] })) }));
  orderCase(
    'K13_a_key_earlier_than_the_one_before_it_carries_the_pair_alone',
    backwards,
    pair(2, 0.4, 0.6),
    false,
    `${backwards.message}. ${CYCLE_SENTENCE}`,
    'a plain out-of-order key is not a cycle boundary, and the pair is what tells the author which two keys to swap',
  );

  // K15–K17 (issue #1525): the cycle sentence reads AUTHORED times, and every
  // key after the pair. The collapsing pairs are found on the float32 grid
  // rather than written down: the later time is placed off the earlier one by a
  // fraction of `float32Step` there, so what is tested is the relation, not a
  // number somebody measured once.
  const QUANTISED_CLAUSE = "a key's time is stored as a float32 — the float a written value already names when it is that float's shortest decimal";
  const quantisedProbes = (got: { code: string | null; message: string }, named: string, stored: string, step: number): string[] => [
    ...orderProbes(got, named, false),
    ...(got.message.includes(QUANTISED_CLAUSE) ? [] : [`the quantisation clause is missing: ${got.message}`]),
    ...(got.message.includes(stored) ? [] : [`the clause does not say where the keys are stored ("${stored}"): ${got.message}`]),
    ...(got.message.includes(`is ${step}s`) ? [] : [`the clause does not name the float32 step ${step}s: ${got.message}`]),
  ];
  const quantisedCase = (
    name: string,
    got: { code: string | null; message: string },
    named: string,
    stored: string,
    step: number,
    why: string,
  ): void => {
    const probes = quantisedProbes(got, named, stored, step);
    // Two plants, each judged by the fault it must raise: the clause taken out,
    // and the cycle sentence put back in.
    const cut = got.message.indexOf(`. The two were written`);
    const removed = raisedBy(quantisedProbes({ code: got.code, message: cut < 0 ? got.message : got.message.slice(0, cut) }, named, stored, step), {
      at: 'the quantisation clause is missing',
    });
    if (removed.length === 0) probes.push('the plant (quantisation clause removed) was not caught');
    const appended = raisedBy(quantisedProbes({ code: got.code, message: `${got.message}. ${CYCLE_SENTENCE}` }, named, stored, step), {
      at: 'the cycle sentence is present',
    });
    if (appended.length === 0) probes.push('the plant (cycle sentence appended) was not caught');
    const held = probes.length === 0;
    say(name, held, probeDetail(held, probes, `refused with: ${got.message} — plants (clause removed, cycle sentence appended) caught`), why);
  };
  const rgbaKeys = (times: number[]): Array<{ t: number; v: number[] }> => times.map((t) => ({ t, v: [1, 1, 1, 1] }));
  // K15: a time half a float32 step past 1 is stored on 1 itself, and the keys
  // around it are spaced so that reading the stored pair as a shared time would
  // see a 1 s cycle repeat — the sentence the pre-#1525 helper printed here.
  const oneStep = float32Step(1);
  const halfPast = 1 + oneStep / 2;
  const collapsed = orderRefusal(orderMotion(2, { slot: 'block', property: 'rgba', keys: rgbaKeys([0, 0.5, 1, halfPast, 1.5, 2]) }));
  quantisedCase(
    'K15_two_authored_times_stored_on_one_float_carry_the_quantisation_clause_and_no_cycle_sentence',
    collapsed,
    pair(3, halfPast, 1),
    'both are stored at t=1',
    oneStep,
    'Codex review on PR #1513: equality was read after quantisation, so two times the author wrote apart were called a cycle boundary and the advice was to drop a closing key that does not exist',
  );
  // K16: the window the pre-#1525 helper read stopped one key short, so the
  // shape `0, a, a, 2a, 2a + b` — one key on the spacing, the last off it — was
  // called a cycle. Every key after the pair is held to its place now.
  const offAtTheEnd = orderRefusal(orderMotion(2, { slot: 'block', property: 'rgba', keys: rgbaKeys([0, 0.5, 0.5, 1, 1.1]) }));
  orderCase(
    'K16_a_duplicate_whose_last_key_leaves_the_spacing_carries_the_pair_alone',
    offAtTheEnd,
    pair(2, 0.5, 0.5),
    false,
    `${offAtTheEnd.message}. ${CYCLE_SENTENCE}`,
    'Codex review on PR #1513: `min(i − 1, keys.length − 1 − i)` keys were compared, so 1.1 was never read and the message claimed a 0.5 s cycle the keys do not have',
  );

  // K17: the clause says "within two steps", and this is why it cannot say one.
  // A time that names its own float is stored at that float, which sits above
  // it; a later time more than one step after it is still stored there.
  const namedAbove = [0.1, 0.2, 0.3, 0.4, 0.6, 0.7, 0.8, 0.9].find((t) => Math.fround(t) > t);
  if (namedAbove === undefined) say('K17_a_pair_more_than_one_float32_step_apart_can_still_collapse', false, 'no one-decimal time below 1 has its float above it — the search came back empty, so nothing was planted', 'the search is the fixture');
  else {
    const aStep = float32Step(namedAbove);
    const overOne = (namedAbove + aStep + (Math.fround(namedAbove) + aStep)) / 2;
    const wide = orderRefusal(orderMotion(1, { slot: 'block', property: 'rgba', keys: rgbaKeys([0, namedAbove, overOne]) }));
    const apart = overOne - namedAbove;
    quantisedCase(
      'K17_a_pair_more_than_one_float32_step_apart_can_still_collapse',
      apart > aStep ? wide : { code: wide.code, message: `the fixture pair is ${apart}s apart, not more than one step (${aStep}s): ${wide.message}` },
      pair(2, overOne, namedAbove),
      `both are stored at t=${namedAbove}`,
      aStep,
      `issue #1525: the card asked for "closer than one step"; ${namedAbove} names a float above it, and a time ${apart}s later — more than the ${aStep}s step — is stored on the same float, so the clause says two`,
    );
  }
  // K14: one text, one place. The six sites throw through `refuseKeyOrder`, so
  // the phrase and the code each appear once in the compiler; a seventh copy
  // spelled at a call site is the drift the helper exists to stop.
  const compileSources = ['src/compile.ts', ...trackedFiles(ROOT).filter((path) => path.startsWith('src/compile/') && path.endsWith('.ts'))];
  const compileText = compileSources.map((path) => readFileSync(join(ROOT, path), 'utf8')).join('\n');
  const orderSiteFaults = (text: string): string[] => {
    const phrase = text.split('key times must strictly increase').length - 1;
    const code = text.split(`'${ORDER_CODE}'`).length - 1;
    const calls = text.split('refuseKeyOrder(where,').length - 1;
    return [
      ...(phrase === 1 ? [] : [`"key times must strictly increase" appears ${phrase} time(s) in the compiler, not once`]),
      ...(code === 1 ? [] : [`'${ORDER_CODE}' appears ${code} time(s) in the compiler, not once`]),
      ...(calls >= 1 ? [] : ['no call site goes through refuseKeyOrder']),
    ];
  };
  const siteFaults = orderSiteFaults(compileText);
  const sitePlant = `${compileText}\nthrow new CompileError(\`x: key times must strictly increase (at t=1)\`, '${ORDER_CODE}');\n`;
  const siteRaised = raisedBy(orderSiteFaults(sitePlant), { at: '"key times must strictly increase" appears 2 time(s)', was: siteFaults });
  if (siteRaised.length !== 1) siteFaults.push(`the plant (a seventh copy of the old throw) was not caught: it raised [${siteRaised.join('; ')}]`);
  const siteHeld = siteFaults.length === 0;
  say(
    'K14_every_key_order_refusal_is_thrown_through_one_helper',
    siteHeld,
    probeDetail(
      siteHeld,
      siteFaults,
      `the phrase and the code appear once each in the compiler, in refuseKeyOrder, which ${compileText.split('refuseKeyOrder(where,').length - 1} call site(s) throw through — plant (a copied throw) raised: ${siteRaised.join('; ')}`,
    ),
    'issue #1506: six sites spelled the text six times, so a change to one would have left five readers on the old wording',
  );

  // The input walk sees finite operands. The stored time, value and
  // interpolation handles must still be finite after the track arithmetic.
  const motion: MotionSpec = {
    spec: 'rigc-motion/1', archetype: 'static_probe', cut: 'static_probe', animations: {},
    easings: { wide: [0, 2, 1, 1] },
  };
  const ordered = (): never => { throw new Error('unexpected key-order failure'); };
  const rotate = (keys: MotionValueKey[], shift = 0) => compileValueTrack(
    ordered, { bone: 'block', property: 'rotate', keys }, motion, 'move', 3.4028235e38, 'block', shift, BONE_TRACKS, 'bone',
  );
  const reset = (key: MotionValueKey) => compileValueTrack(
    ordered, { physics: 'spring', property: 'reset', keys: [key] }, motion, 'move', 0, 'spring', 0, PHYSICS_TRACKS, 'physics constraint',
  );
  const sequence = (delay: number) => compileSequenceTrack(
    ordered, { slot: 'block', attachment: 'tile', keys: [{ t: 0, delay }, { t: 1, mode: 'loop' }] }, 1,
    { kind: 'region', width: 1, height: 1, sequence: { count: 2, atlas: [] } }, 'move sequence block/tile',
  );
  const negative = (id: string, run: () => unknown, code: string, ...parts: string[]): void => {
    let caught: unknown;
    try { run(); } catch (error) { caught = error; }
    const ok = caught instanceof CompileError && caught.code === code && parts.every((part) => caught.message.includes(part));
    say(id, ok, caught === undefined ? 'accepted' : String(caught), `expected ${code} naming ${parts.join(', ')}`);
  };
  const finite = 'CE_KEYS_NUMBER_FLOAT32_FINITE';
  negative('K18_lag_cannot_saturate_the_key_time', () => rotate([{ t: 2e38, v: [0] }], 2e38),
    finite, 'block', 'key time', '4e+38', 'float32');
  negative('K19_scaled_easing_must_fit_float32', () => rotate([{ t: 0, v: [0], ease: 'wide' }, { t: 1, v: [2e38] }]),
    finite, 'block', 'curve[1]', 'Infinity', 'float32');
  negative('K20_raw_curve_must_fit_float32', () => rawCurve([0, 1e40, 1, 1], 1, 'block rotate', '0'),
    finite, 'block', 'curve', '1e+40', 'float32');
  negative('K21_reset_cannot_drop_a_curve', () => reset({ t: 0, v: null, curve: 'stepped' }),
    'CE_COMPILE_EVENT_TIMELINE_EASING', 'spring', 'reset', 'stepped', 'cannot carry');
  negative('K22_an_empty_easing_reference_is_not_linear', () => rotate([{ t: 0, v: [1], ease: '' }, { t: 1, v: [2] }]),
    'CE_COMPILE_KEY_EASING_UNKNOWN', 'block', 'unknown easing ""');
  negative('K23_an_inherited_name_is_not_an_easing_even_on_a_hold', () => rotate([{ t: 0, v: [1], ease: 'constructor' }, { t: 1, v: [1] }]),
    'CE_COMPILE_KEY_EASING_UNKNOWN', 'block', 'unknown easing "constructor"');
  negative('K24_an_inherited_name_is_not_a_declared_event', () => compileEvents([{ t: 0, name: 'constructor' }], 'move', 0, {}),
    'CE_COMPILE_EVENT_KEY_EVENT_UNKNOWN', 'move', 'constructor', 'not declared');
  negative('K25_an_advancing_sequence_cannot_inherit_a_float32_zero', () => sequence(1e-50),
    'CE_MOTION_SEQUENCE_ADVANCE_ZERO_DELAY', 'block/tile', '1e-50', 'loop', 'delay of 0');
  negative('K26_a_sparse_curve_has_a_missing_coordinate', () => rawCurve(new Array<number>(4), 1, 'block rotate', '0'),
    'CE_COMPILE_CURVE_VALUE_NONFINITE', 'block', 'non-finite', 'undefined');
  negative('K27_inverse_bind_displacement_must_fit_float32', () => compileDeformTrack(
    ordered, { slot: 'block', attachment: 'tile', keys: [{ t: 0, transform: { kind: 'affine', scale: [2, 1] } }] },
    motion, 'move', 0, {
      weighted: true, vertexCount: 1, deformLength: 4, boneCounts: [2], setup: [2e38, 0], setupWhy: null,
      influenceBones: [
        { a: 0.5, b: 0, c: 0, d: 1, worldX: 2e38, worldY: 0, worldRotation: 0 },
        { a: 1, b: 0, c: 0, d: 1, worldX: 2e38, worldY: 0, worldRotation: 0 },
      ], depth: null, soft: null,
    }, [],
  ), finite, 'block/tile', 'vertices[0]', 'Infinity', 'float32');

  const hold = rotate([{ t: 0, v: [4], ease: 'wide' }, { t: 1, v: [4] }]);
  const taps = compileEvents([{ t: 0, name: 'constructor' }, { t: 0, name: 'constructor' }], 'move', 0, { constructor: {} });
  const frames = sequence(0.25);
  const pulse = reset({ t: 0, v: null });
  say('K28_holds_zero_duration_event_ties_and_carried_delay_survive',
    hold[0].curve === 'stepped' && taps.length === 2 && frames[0].delay === 0.25 && frames[1].delay === undefined &&
      frames[1].mode === 'loop' && JSON.stringify(pulse) === '[{"time":0}]',
    JSON.stringify({ hold, taps, frames, pulse }),
    'A declared event may share a prototype spelling and a firing time. Holds, inherited delay and plain resets retain their encoding.',
  );

  const prototypeTimelines = ['constructor', '__proto__'].flatMap((property) => {
    const keys = [{ t: 0, v: [1, 1, 1, 1] }];
    return [
      { property, target: 'slot "block"', code: 'CE_COMPILE_SLOT_TRACK_PROPERTY_UNKNOWN', motion: orderMotion(0, { property, slot: 'block', keys }) },
      {
        property, target: 'group "tiles"', code: 'CE_COMPILE_GROUP_TRACK_PROPERTY_UNKNOWN',
        motion: { ...orderMotion(0, { property, group: 'tiles', keys }), groups: { tiles: ['block'] } },
      },
    ];
  }).map(({ property, target, code, motion: input }) => {
    const got = orderRefusal(input);
    const ok = got.code === code && got.message.includes(target) && got.message.includes(`no timeline "${property}"`);
    return { ...got, ok };
  });
  say('K29_prototype_names_do_not_select_slot_or_constraint_timelines',
    prototypeTimelines.every(({ ok }) => ok), JSON.stringify(prototypeTimelines),
    'An inherited property used to claim a constraint family before the compiler reached the slot or group refusal.',
  );

  const lagOverflow = orderRefusal(orderMotion(3.4028235e38, {
    slot: 'block', property: 'rgba', lag: 2e38, keys: [{ t: 2e38, v: [1, 1, 1, 1] }],
  }));
  say('K30_slot_lag_overflow_cannot_be_floored_to_the_maximum_float32',
    lagOverflow.code === finite && lagOverflow.message.includes('key time') && lagOverflow.message.includes('4e+38'),
    lagOverflow.message, 'Two finite float32 operands used to emit a key at the declared maximum instead of refusing their sum.',
  );
  negative('K31_key_time_cannot_return_negative_infinity', () => keyTime(-Infinity),
    finite, 'key time', '-Infinity', 'float32');
  const headerSentinels = [NaN, Infinity, -Infinity, 4e38].map(headerBoxNumber);
  say('K32_header_grid_preserves_nonfinite_results_for_its_callers',
    Number.isNaN(headerSentinels[0]) && headerSentinels[1] === Infinity &&
      headerSentinels[2] === -Infinity && headerSentinels[3] === Infinity,
    headerSentinels.map(String).join(', '), 'A50 uses the header grid while inspecting poses that can be malformed.');

  const invalidColour = 'CE_COMPILE_COLOUR_CHANNEL_VALUE_INVALID';
  const sparseRgba = [1, 0, 0, 1];
  delete sparseRgba[1];
  negative('K33_a_sparse_setup_colour_cannot_emit_a_three_byte_rgba', () => rgbaHex(sparseRgba),
    invalidColour, 'rgba value channel [1]', 'undefined', 'finite number');
  negative('K34_a_two_colour_key_cannot_clamp_a_nonfinite_dark_channel',
    () => colourKey('rgba2', [1, 1, 1, 1, 0, Infinity, 0]), invalidColour, 'rgba2 value channel [5]', 'Infinity', 'finite number');
  negative('K35_a_hex_colour_key_cannot_spell_nan_as_a_byte', () => colourKey('rgb', [NaN, 0, 1]),
    invalidColour, 'rgb value channel [0]', 'NaN', 'finite number');
  negative('K36_an_alpha_writer_cannot_emit_float32_overflow', () => colourKey('alpha', [4e38]),
    invalidColour, 'alpha value channel [0]', '4e+38', 'finite number from 0 to 1');
  const clamped = rgbaHex([-1, 0.5, 2, 1]);
  const alpha = [colourKey('alpha', [0]), colourKey('alpha', [1])];
  say('K37_finite_hex_channels_keep_byte_clamping_and_alpha_keeps_its_endpoints',
    clamped === '0080ffff' && alpha[0].value === 0 && alpha[1].value === 1,
    JSON.stringify({ clamped, alpha }), 'Hex channels keep their byte encoding and numeric alpha still writes both legal endpoints.',
  );
  return bad;
}

export { runKeyTimeSuite };
