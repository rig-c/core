import { writeProbeRig } from '../support/probe-rig.ts';
import { reportCase } from '../support/report.ts';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { compile } from '../../src/compile.ts';
import { validate } from '../support/supplier-journal.ts';
import { modelDocument } from '../../src/model.ts';
import { posableFromText } from '../../src/render.ts';
import { EventTimeline } from '@esotericsoftware/spine-core';
import { refusal } from '../support/probe-refusal.ts';

// ---------------------------------------------------------------------------
// event definitions and event timelines
// ---------------------------------------------------------------------------
//
// ⭐ An event is the one thing a skeleton emits that is not geometry and not a
// pose: the name is structure (the rig spec declares it), the firing is time
// (the motion spec keys it), and a game listens for it. Nothing in the owning
// project's fixtures declares one, so without this suite the emitter would ship
// with no control at all — and the spineboy rung of the ladder needs them.
//
// The round-trip case is the reason this is a suite and not four more refusals.
// A compile refusal proves the compiler said no; it says nothing about whether
// the thing it DOES emit arrives at the runtime intact. So the control below
// loads the emitted skeleton through spine-core and reads the name, the time and
// the int payload back off the `EventTimeline`.

const EVENT_RIG = {
  events: {
    footfall: { int: 1 },
    voiced: { audio: 'voiced.ogg', volume: 0.8 },
  },
};

/** A motion spec whose single animation carries only an event timeline. */
function eventMotion(duration: number, events: Array<Record<string, unknown>>): Record<string, unknown> {
  return {
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: {},
    animations: { step: { duration, loop: false, tracks: [], events } },
  };
}

function runEventSuite(): number {
  const dirs = writeProbeRig(EVENT_RIG);
  let bad = 0;
  console.log('\n── events (self-contained: declarations in the rig, firings in the motion) ──');
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  // --- the control: it survives the runtime ---------------------------------
  const motionPath = join(dirs.dir, 'probe.motion.json');
  const motion = eventMotion(0.75, [
    { t: 0, name: 'footfall' },
    { t: 0.75, name: 'footfall', int: 7 },
  ]);
  writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
  const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
  const gate = validate({
    skeletonText: built.skeletonText,
    atlasText: built.atlasText,
    atlasDir: dirs.outDir,
    declaredDurations: built.declaredDurations,
    modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
    rig: built.rig,
    profile: 'spine',
  });
  say(
    'CONTROL_AN_EVENT_TIMELINE_IS_GREEN',
    gate.failures.length === 0 && gate.passed.includes('A32_EVENT_KEYS_RESOLVE'),
    gate.failures.length === 0
      ? `${gate.passed.length} assertions ran; A32 ${gate.passed.includes('A32_EVENT_KEYS_RESOLVE') ? 'ran' : 'did NOT run'}`
      : `[${gate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'a suite made only of refusals cannot tell a compiler that emits nothing from one that emits the right thing',
  );

  const posable = posableFromText(built.skeletonText, built.atlasText, dirs.outDir);
  const declared = posable.data.events.map((e) => e.name);
  say(
    'V01_the_declaration_survives_the_round_trip',
    declared.includes('footfall') && declared.includes('voiced'),
    `spine-core loaded events [${declared.join(', ')}]`,
    'root.events is an OBJECT keyed by name, the one top-level collection in the format that is not an array',
  );

  const timeline = posable.data
    .findAnimation('step')
    ?.timelines.find((t): t is EventTimeline => t instanceof EventTimeline);
  const fired = timeline ? timeline.events.map((e) => ({ name: e.data.name, time: e.time, int: e.intValue })) : [];
  say(
    'V02_each_firing_loads_back_with_its_name_time_and_int',
    fired.length === 2 &&
      fired[0].name === 'footfall' &&
      fired[0].time === 0 &&
      // No override on the first key, so it inherits the declaration's int of 1.
      fired[0].int === 1 &&
      fired[1].name === 'footfall' &&
      Math.abs(fired[1].time - 0.75) < 1e-6 &&
      fired[1].int === 7,
    `EventTimeline holds ${JSON.stringify(fired)}`,
    'an override the parser dropped and an override that matched the default are the same object once loaded — so the numbers have to differ',
  );

  // --- the refusals ---------------------------------------------------------
  const undeclaredEvent = refusal(dirs, eventMotion(0.5, [{ t: 0.5, name: 'footfalll' }]));
  say(
    'V03_a_firing_of_an_undeclared_event_is_refused',
    undeclaredEvent !== null && undeclaredEvent.includes('is not declared in the rig spec'),
    undeclaredEvent === null ? 'the compile went through' : `refused with: ${undeclaredEvent}`,
    'SkeletonJson.ts:1244 throws `Event not found` — loud, but in the consumer’s process, which is late',
  );

  const backwards = refusal(
    dirs,
    eventMotion(0.5, [
      { t: 0.5, name: 'footfall' },
      { t: 0.25, name: 'footfall' },
    ]),
  );
  say(
    'V04_event_key_times_that_go_backwards_are_refused',
    backwards !== null && backwards.includes('must not go backwards'),
    backwards === null ? 'the compile went through' : `refused with: ${backwards}`,
    'readAnimation fills frame i from key i in array order and never sorts, so the earlier firing becomes unreachable',
  );

  const together = refusal(
    dirs,
    eventMotion(0.5, [
      { t: 0.5, name: 'footfall' },
      { t: 0.5, name: 'voiced' },
    ]),
  );
  say(
    'V05_two_events_on_one_frame_are_accepted',
    together === null,
    together === null
      ? 'equal times are not a contradiction the way two values at one time would be — two things can happen at once'
      : `refused with: ${together}`,
    'the ordering rule has to be non-decreasing, not strictly increasing, or a footfall and its sound could not share a frame',
  );

  const silent = refusal(dirs, eventMotion(0.5, [{ t: 0.5, name: 'footfall', volume: 0.5 }]));
  say(
    'V06_volume_on_an_event_with_no_audio_is_refused',
    silent !== null && silent.includes('declares no "audio"'),
    silent === null ? 'the compile went through' : `refused with: ${silent}`,
    'SkeletonJson.ts:1254-1257 reads volume only inside `if (event.data.audioPath)` — otherwise it is dropped in silence',
  );

  const declaredSilently = writeProbeRig({ events: { footfall: { volume: 0.5 } } });
  const badDeclaration = refusal(declaredSilently, eventMotion(0.5, [{ t: 0.5, name: 'footfall' }]));
  say(
    'V07_a_declaration_with_volume_and_no_audio_is_refused',
    badDeclaration !== null && badDeclaration.includes('declares volume but no "audio"'),
    badDeclaration === null ? 'the compile went through' : `refused with: ${badDeclaration}`,
    'the same silence one level up: SkeletonJson.ts:478-481 reads the setup volume only when an audio path is set',
  );

  return bad;
}

export { runEventSuite };
