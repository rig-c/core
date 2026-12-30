import { docAnimationConstraints } from '../../support/document-timeline-probes.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { timelinePosable, poseAtSample } from '../../support/timeline-pose-probes.ts';
import { PHYSICS_TIMELINE_RIG, PHYSICS_TRACK_KEYS } from '../../support/rig-fixture-variants.ts';
import { type SkeletonData, PhysicsConstraint, PhysicsConstraintPose, PhysicsConstraintTimeline } from '@esotericsoftware/spine-core';
import { compile } from '../../../src/compile.ts';
import { join } from 'node:path';
import { refusal } from '../../support/probe-refusal.ts';
import { gateProbeArtifacts } from '../../support/probe-build.ts';
import { PARSER_DEFAULTS, parserReading } from '../../../src/keyorder.ts';
import { writeFileSync } from 'node:fs';
import { posableFromText } from '../../../src/render.ts';
import { validate } from '../../support/supplier-journal.ts';
import { physicsTimelineNames } from '../../../src/validate.ts';
import { PHYSICS_POSE_RULES } from '../../../src/timelines.ts';
import { type Say, near, gateProbeOrRefusal, docPhysicsKeys } from './probes.ts';

/** The motion spec the three physics controls share: all eight timelines, one animation. */
function physicsTimelineMotion(): Record<string, unknown> {
  return {
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: {},
    animations: {
      jig: {
        duration: 1,
        loop: false,
        tracks: [
          ...PHYSICS_TRACK_KEYS.map(([property, from, to]) => ({
            physics: 'jiggle',
            property,
            keys: [{ t: 0, v: [from] }, { t: 1, v: [to] }],
          })),
          { physics: 'jiggle', property: 'reset', keys: [{ t: 0, v: null }] },
        ],
      },
    },
  };
}

/** `animations.jig.physics.jiggle` of an emitted skeleton, or an empty table. */
function emittedPhysicsTimelines(skeleton: Record<string, unknown> | undefined): Record<string, unknown[] | undefined> {
  const animations = (skeleton?.animations ?? {}) as Record<string, Record<string, unknown>>;
  const physics = (animations.jig?.physics ?? {}) as Record<string, Record<string, unknown[]>>;
  return physics.jiggle ?? {};
}

export function runPhysicsKeys(say: Say) {
  // --- the six physics value timelines (issue #593) -------------------------
  //
  // `PHYSICS_TRACKS` carried `mix` and `reset` only, so a motion spec could say
  // how much authority a physics constraint had and nothing about what it was
  // — no wind that rises, no mass that changes, no damping that settles faster
  // in one animation than another. Six timelines the parser reads had no field
  // in the format, and the corpus found it rather than a reading of the parser:
  // one of the twelve public example exports keys five of them, 69 timelines
  // deep, and `ingest` refused the whole file by name.
  //
  // Three controls, because three different things can be right in isolation
  // and wrong together: the compiler can write the numbers it was given into a
  // timeline the parser never reads; the parser can read a timeline into a
  // property nothing plays; and the table's per-key defaults can be the wrong
  // ones and stay invisible for as long as rigc never omits a channel.
  //
  // ⚠️ Every one of them goes through `gateProbeOrRefusal` and poses only once
  // the compile has come back, for the reason that helper exists: these are
  // POSITIVE controls, and the red-first state for any of them is a table with
  // a track missing, which is a `CompileError`. Posing first would take the
  // suite down at the first one and hide the state of the other two.
  const physicsDirs = writeProbeRig(PHYSICS_TIMELINE_RIG);
  const physicsEmitted: Array<Record<string, unknown>> = [];
  const physicsGate = gateProbeOrRefusal(physicsDirs, physicsTimelineMotion(), physicsEmitted);
  const physicsData = physicsGate.refused === null ? timelinePosable(physicsDirs, physicsTimelineMotion()).data : null;
  const physicsTimelines = emittedPhysicsTimelines(physicsEmitted[0]);
  const wrongKeys = PHYSICS_TRACK_KEYS.flatMap(([property, from, to]) => {
    const keys = physicsTimelines[property];
    if (!Array.isArray(keys) || keys.length !== 2) return [`${property}: ${keys === undefined ? 'no timeline' : `${keys?.length} key(s)`}`];
    // Read as the parser reads it: a key at the value the 4.3 parser reads in
    // its absence carries none since issue #716, and `PARSER_DEFAULTS` is the
    // row the emitter left it out by (`S103` holds that row to the parser).
    const row = PARSER_DEFAULTS[`physics ${property} key`];
    const got = keys.map((key) => {
      const site = { object: key as Record<string, unknown>, previous: () => null };
      return row === undefined ? site.object.value : parserReading(row, site, 'value');
    });
    return got[0] === from && got[1] === to ? [] : [`${property}: [${String(got[0])}, ${String(got[1])}] not [${from}, ${to}]`];
  });
  const resetKeys = physicsTimelines.reset as Array<Record<string, unknown>> | undefined;
  const resetIsAnEvent = resetKeys?.length === 1 && resetKeys[0].value === undefined;
  // The mutant for A34's new arm. Renaming the constraint under `physics` and
  // nowhere else leaves a group that names a constraint the skeleton has not
  // got — the silent half of A34, since `findConstraint` misses and the loader
  // throws in the CONSUMER's process. Before #593 this same skeleton reached a
  // SKIP: the rig keys physics timelines and nothing else, and the loop A34
  // walked enumerated `path` and `slider` only, so it saw no timeline at all.
  const ghosted =
    physicsGate.refused === null
      ? gateProbeArtifacts(
          physicsDirs,
          physicsTimelineMotion(),
          (skeleton) => {
            const physics = ((skeleton.animations as Record<string, Record<string, unknown>>).jig.physics ?? {}) as Record<string, unknown>;
            physics.ghost = physics.jiggle;
            delete physics.jiggle;
          },
          'spine',
          // The same entry renamed in the document (issue #1025, cut 4c-5): the reader refuses a physics timeline naming no physics constraint, by the animation's name.
          { forge: (doc) => void ((docAnimationConstraints(doc, 'jig').physics as Array<{ name: string }>).find((t) => t.name === 'jiggle')!.name = 'ghost') },
        )
      : null;
  const ghostFailures = (ghosted?.failures ?? []).filter((f) => f.assertion === 'A34_CONSTRAINT_TIMELINE_TARGETS');
  const ghostSkipped = (ghosted?.skipped ?? []).some((s) => s.assertion === 'A34_CONSTRAINT_TIMELINE_TARGETS');
  say(
    'T62_ALL_EIGHT_PHYSICS_TIMELINES_COMPILE_GREEN_WITH_THE_SPECS_OWN_NUMBERS_AND_A34_REFUSES_A_TARGET_THAT_IS_NOT_THERE',
    physicsGate.refused === null &&
      physicsGate.report?.failures.length === 0 &&
      (physicsGate.report?.passed.includes('A34_CONSTRAINT_TIMELINE_TARGETS') ?? false) &&
      wrongKeys.length === 0 &&
      resetIsAnEvent &&
      ghosted !== null &&
      !ghostSkipped &&
      ghostFailures.length === 1 &&
      ghostFailures[0].detail.includes('"ghost"') &&
      ghostFailures[0].detail.includes('jiggle'),
    physicsGate.refused !== null
      ? `refused with: ${physicsGate.refused}`
      : `${Object.keys(physicsTimelines).length} timeline(s) emitted under physics "jiggle" ` +
        `(${Object.keys(physicsTimelines).join(', ')}); ${PHYSICS_TRACK_KEYS.length} value track(s) ` +
        `${wrongKeys.length === 0 ? 'hold the spec\'s numbers' : `WRONG: ${wrongKeys.join('; ')}`}; reset ` +
        `${resetIsAnEvent ? 'is one valueless key' : JSON.stringify(resetKeys)}; A34 ` +
        `${physicsGate.report?.passed.includes('A34_CONSTRAINT_TIMELINE_TARGETS') ? 'ran and passed' : 'did NOT pass'}, ` +
        `${physicsGate.report?.failures.length ?? 0} gate failure(s). Retargeted at a constraint that is not there: ` +
        (ghostSkipped
          ? 'A34 SKIPPED — it saw no constraint timeline in this skeleton at all'
          : `${ghostFailures.length} A34 failure(s)${ghostFailures.length ? ` — ${ghostFailures.map((f) => f.detail).join('; ')}` : ''}`),
    'the compiler half and the gate\'s, and A34 is named rather than counted because it did not walk the physics ' +
      'group at all until this issue — it enumerated `path` and `slider` under a comment calling that "the physics ' +
      'shape". The mutant is what makes that measurable rather than asserted: the SKIP clause is the state this ' +
      'skeleton was in before, and a green here that came from an assertion which never ran is exactly the false ' +
      'green this file exists to refuse',
  );

  const physicsPoseAt = (data: SkeletonData, sample: number): Record<string, number> => {
    const constraint = poseAtSample(data, 'jig', 4, sample).findConstraint('jiggle', PhysicsConstraint)!;
    return {
      inertia: constraint.pose.inertia,
      strength: constraint.pose.strength,
      damping: constraint.pose.damping,
      mass: 1 / constraint.pose.massInverse,
      wind: constraint.pose.wind,
      gravity: constraint.pose.gravity,
      mix: constraint.pose.mix,
    };
  };
  const posedStart = physicsData === null ? {} : physicsPoseAt(physicsData, 0);
  const posedEnd = physicsData === null ? {} : physicsPoseAt(physicsData, 4);
  const posedWrong = PHYSICS_TRACK_KEYS.filter(([property, from, to]) => !near(posedStart[property], from) || !near(posedEnd[property], to));
  say(
    'T63_POSED_THROUGH_SPINE_CORE_EACH_PHYSICS_PROPERTY_READS_THE_VALUE_ITS_TIMELINE_KEYED',
    physicsData !== null && posedWrong.length === 0,
    physicsData === null
      ? `nothing was posed — the compile was refused with: ${physicsGate.refused}`
      : PHYSICS_TRACK_KEYS.map(([property, from, to]) => `${property} ${posedStart[property]}→${posedEnd[property]} (keyed ${from}→${to})`).join(', '),
    'the runtime half, and it is not the emitted file read twice: a timeline name the parser does not know is ' +
      '`continue`d without a word (`SkeletonJson.js:1094`), so a misspelling emits, gates, diffs clean and plays ' +
      'nothing. ⚠️ `mass` is read back as `1 / massInverse` because the key states a mass and the pose holds its ' +
      'reciprocal (`Animation.js:2132-2145`) — a timeline that wrote the reciprocal would be off by 1/x² here and ' +
      'by nothing at all in the file',
  );

  // The one number in `PHYSICS_TRACKS` that rigc's own output can never show is
  // wrong, because `compileValueTrack` writes every channel: the value the
  // PARSER reads where a key omits one. It is measured rather than read off the
  // source, by deleting the field from an emitted key and posing what comes
  // back — which is the same question `TIMELINE_KEY_RESTATED` answers for
  // `ingest`, asked of the runtime instead of of a table.
  let strippedFields = 0;
  /** Keys the emitter already left the value off — at its parser default, since issue #716. */
  let leftOut = 0;
  let strippedRead: Record<string, number> = {};
  if (physicsGate.refused === null) {
    const strippedMotion = join(physicsDirs.dir, 'stripped.motion.json');
    writeFileSync(strippedMotion, `${JSON.stringify(physicsTimelineMotion(), null, 2)}\n`);
    const strippedBuild = compile({
      rigPath: physicsDirs.rigPath,
      motionPath: strippedMotion,
      outDir: physicsDirs.outDir,
      imagesDir: physicsDirs.dir,
    });
    const strippedSkeleton = JSON.parse(strippedBuild.skeletonText) as Record<string, unknown>;
    const valueTracks = new Set(PHYSICS_TRACK_KEYS.map(([property]) => property));
    for (const [property, keys] of Object.entries(emittedPhysicsTimelines(strippedSkeleton))) {
      for (const key of (keys ?? []) as Array<Record<string, unknown>>) {
        if (key.value === undefined) {
          // `reset` carries no value by nature; only a value track's key counts.
          if (valueTracks.has(property)) leftOut++;
          continue;
        }
        delete key.value;
        strippedFields++;
      }
    }
    const strippedData = posableFromText(
      `${JSON.stringify(strippedSkeleton, null, 2)}\n`,
      strippedBuild.atlasText,
      physicsDirs.outDir,
    ).data;
    strippedRead = physicsPoseAt(strippedData, 4);
  }
  const defaultWrong = PHYSICS_TRACK_KEYS.filter(([property]) => !near(strippedRead[property], property === 'mix' ? 1 : 0));
  say(
    'T64_A_PHYSICS_KEY_THAT_OMITS_ITS_VALUE_READS_ZERO_ON_SIX_TRACKS_AND_ONE_ON_MIX',
    strippedFields > 0 && strippedFields + leftOut === PHYSICS_TRACK_KEYS.length * 2 && defaultWrong.length === 0,
    physicsGate.refused !== null
      ? `nothing was stripped — the compile was refused with: ${physicsGate.refused}`
      : `${strippedFields} emitted "value" field(s) deleted, ${leftOut} already left out by the emitter; posed back as ` +
        `${PHYSICS_TRACK_KEYS.map(([property]) => `${property}=${strippedRead[property]}`).join(', ')}` +
        (defaultWrong.length === 0 ? '' : ` — WRONG on ${defaultWrong.map(([property]) => property).join(', ')}`),
    'the per-key default is NOT the constraint default, and the two tables sit forty lines apart in one parser: ' +
      '`:1062` opens at 0 and only `mix` reassigns it (`:1090`), while `:306-312` gives a constraint that states ' +
      'no inertia 0.5, no strength 100, no damping 0.85 and no mass 1. Reading the second column into ' +
      '`PHYSICS_TRACKS.identity` would be invisible in every rigc build — it writes every channel — and would ' +
      'make `ingest` transcribe an editor export into a spec that plays a different animation. The deletion count ' +
      'is half the control: a strip with nothing to strip reads the setup pose and calls it a default',
  );


  // --- a keyed physics value the runtime cannot use (issue #610) -------------
  //
  // `A23` read the setup pose and nothing else, which was complete while a
  // motion spec could key `mix` and `reset` only and stopped being complete at
  // #593. What the three controls below split is the tool's own division of
  // labour: the COMPILER refuses the number in a spec somebody wrote, because
  // the key is the thing to change and by gate time the spec is gone; the
  // ASSERTION names it in a file rigc did not write; and the third measures
  // that those two are one criterion rather than two readings of one.
  //
  // 📏 The bounds are read off the runtime and the corpus, never guessed. On
  // this tree before the fix, one keyed value at a time over 24 steps at 60 fps:
  // `mass: 0` → massInverse Infinity and every offset NaN, named ONLY by
  // `A10_NO_NAN_AFTER_STEPPING` at the bone; `damping: 2` → x offset −26,634 and
  // velocity −1.55e6 still climbing, **zero** gate failures; `strength: 0` →
  // monotonic drift, zero gate failures; `mix: 1.5` → zero gate failures and an
  // integration byte-identical to `mix: 1`.
  // `later` is the second key's value, the first's where it is not given.
  const physicsKeyed = (property: string, value: number, later = value): Record<string, unknown> => ({
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: {},
    animations: {
      jig: {
        duration: 1,
        loop: false,
        tracks: [{ physics: 'jiggle', property, keys: [{ t: 0, v: [value] }, { t: 1, v: [later] }] }],
      },
    },
  });

  // ⚠️ The ACCEPTED column is not a convenience: all but one value in it is one
  // the editor's own `sack-pro` export keys, so a bound tightened past them would
  // be refusing correct data rather than catching anything. Across that file's 169
  // physics timeline keys, `mix` is exactly 0 on 24 of its 36, `wind` is negative
  // on all 48 of its, and one `inertia` key omits its value, which the parser
  // reads as 0 (`SkeletonJson.js:1062`).
  //
  // 🔸 `strength 0` is the one entry no public file supplies — the twelve exports,
  // the gallery and the films key no `strength` at 0 and omit no `strength` value
  // (scanned, issue #727) — so it is here on a MEASUREMENT instead, and `T89`
  // below is that measurement: released for the span, no NaN, and the restoring
  // key pulls the offset back. It moved out of the refused column with #727 and
  // the negative took its place, because a bound that admits 0 has to be shown
  // still refusing something. ⚠️ It is keyed as a SPAN, with its later key above
  // 0 (issue #1422): until then both keys were 0, which is strength held at 0
  // for as long as the animation plays, and A23 now refuses that (`M105`).
  const physicsRefused: Array<[property: string, value: number, bound: string]> = [
    ['mass', 0, '> 0'],
    ['mass', -1, '> 0'],
    ['damping', 2, 'inside [0, 1)'],
    // 1 stood here until issue #794 moved it inside; a negative took its place,
    // because a bound that admits an end has to be shown still refusing
    // something below as well as above. #1422 moved 1 back out — `T111` and
    // `M104b` refuse it — and the negative stays. −0.5 is #748's value, and exact
    // in float32, which `T84` needs: it reads the planted key back through the
    // runtime's `Float32Array` and matches the number it printed.
    ['damping', -0.5, 'inside [0, 1)'],
    ['strength', -100, '>= 0'],
    ['mix', -0.5, '>= 0'],
  ];
  const physicsAccepted: Array<[property: string, value: number, later?: number]> = [
    ['mass', 1],
    ['mix', 0],
    ['mix', 1.5],
    ['strength', 0, PHYSICS_TIMELINE_RIG.constraints[0].strength],
    ['wind', -27.4],
    ['gravity', -40],
    ['inertia', 0],
    ['damping', 0.15],
  ];
  const notRefused = physicsRefused.filter(([property, value, bound]) => {
    const message = refusal(physicsDirs, physicsKeyed(property, value));
    return message === null || !message.includes(`${property} key at t=0 is ${value}`) || !message.includes(`must be ${bound}`);
  });
  const notAccepted = physicsAccepted.flatMap(([property, value, later]) => {
    const emitted: Array<Record<string, unknown>> = [];
    const gate = gateProbeOrRefusal(physicsDirs, physicsKeyed(property, value, later), emitted);
    const report = gate.report;
    if (gate.refused !== null || report === null) return [`${property} ${value}: refused — ${gate.refused}`];
    if (!report.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE')) return [`${property} ${value}: A23 did not pass`];
    return report.failures.length === 0 ? [] : [`${property} ${value}: ${report.failures.map((f) => f.assertion).join(', ')}`];
  });
  say(
    'T83_A_PHYSICS_VALUE_THE_RUNTIME_CANNOT_USE_IS_REFUSED_AT_COMPILE_AND_EVERY_VALUE_IT_CAN_STILL_BUILDS',
    notRefused.length === 0 && notAccepted.length === 0,
    `${physicsRefused.length} out-of-range key(s) ` +
      `${notRefused.length === 0 ? 'each refused naming the property, the value and the bound' : `NOT refused by name: ${notRefused.map(([p, v]) => `${p} ${v}`).join(', ')}`}` +
      `; ${physicsAccepted.length} in-range key(s) ` +
      `${notAccepted.length === 0 ? 'each compiled and gated green with A23 passing' : `NOT accepted: ${notAccepted.join('; ')}`}`,
    'the accepted column is the load-bearing one and it is the corpus\'s own numbers: `sack-pro` keys `mix` to 0 on ' +
      '24 of its 36 mix keys and `wind` negative on all 48 of its, so the setup pose\'s `mix > 0` applied verbatim to ' +
      'keys would refuse an editor export 24 times. A mix timeline muting a constraint for a stretch is what the ' +
      'runtime\'s own `if (mix === 0) return;` (`PhysicsConstraint.js:109-111`) is written for',
  );

  // The other half of the division: a file rigc never compiled. The values are
  // planted into the EMITTED skeleton, where no `CompileError` can reach them
  // and the only thing left is the assertion.
  // `firstOnly` plants the first key and leaves the later ones as they were — a
  // value keyed for a span rather than for the whole animation (issue #1422).
  const plantPhysicsKey = (property: string, value: number, fires = true, firstOnly = false): ReturnType<typeof validate> =>
    gateProbeArtifacts(
      physicsDirs,
      physicsTimelineMotion(),
      (skeleton) => {
        const physics = (skeleton.animations as Record<string, Record<string, unknown>>).jig.physics as Record<
          string,
          Record<string, Array<Record<string, unknown>>>
        >;
        for (const key of physics.jiggle[property].slice(0, firstOnly ? 1 : undefined)) key.value = value;
      },
      'spine',
      // The same keys planted into the document (issue #1025); only beside a break that fires.
      fires ? { forge: (doc) => void docPhysicsKeys(doc, 'jig', 'jiggle', property).slice(0, firstOnly ? 1 : undefined).forEach((key) => (key.value = value)) } : undefined,
    );
  const plantedNamed = physicsRefused.flatMap(([property, value, bound]) => {
    const hits = plantPhysicsKey(property, value).failures.filter((f) => f.assertion === 'A23_PHYSICS_CONSTRAINT_EFFECTIVE');
    // Named with all four: the animation, the constraint, the key time and the
    // value — plus the bound, because a detail that says a value is wrong and
    // not what would be right sends the author back to the runtime source.
    const named = hits.filter(
      (f) =>
        f.detail.includes('animation "jig"') &&
        f.detail.includes('physics "jiggle"') &&
        f.detail.includes(`${property} key at t=`) &&
        f.detail.includes(`is ${value}`) &&
        f.detail.includes(`must be ${bound}`),
    );
    return named.length === 2 ? [] : [`${property} ${value}: ${hits.length} A23 failure(s), ${named.length} fully named`];
  });
  const plantedMixZero = plantPhysicsKey('mix', 0, false);
  const mixZeroAccepted = plantedMixZero.failures.length === 0 && plantedMixZero.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE');
  say(
    'T84_A_PLANTED_PHYSICS_KEY_IS_NAMED_BY_A23_WITH_ITS_ANIMATION_CONSTRAINT_TIME_AND_VALUE',
    plantedNamed.length === 0 && mixZeroAccepted,
    plantedNamed.length === 0
      ? `${physicsRefused.length} planted value(s), both keys of each named by A23 with animation, constraint, key time, ` +
        `value and bound; a planted mix of 0 ${mixZeroAccepted ? 'is accepted, as the corpus requires' : `is NOT accepted: ${plantedMixZero.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`}`
      : `not named: ${plantedNamed.join('; ')}`,
    'a spec somebody wrote never reaches this arm — the compiler refused it — so the only file that can is one rigc ' +
      'did not write, which is the case the assertion exists for. ⚠️ `mass: 0` is the one value here that something ' +
      'already said SOMETHING about: `A10_NO_NAN_AFTER_STEPPING` fires on the bone it takes to NaN. That is the ' +
      'consequence and not the cause — it names no animation, no constraint, no timeline and no key — which is why ' +
      'this control reads A23\'s failures rather than the report\'s length',
  );

  // The third side, and the one that makes the phrase "the same criterion" a
  // property of the code: the compiler cannot link spine-core (CLAUDE.md), so it
  // converts a keyed `mass` to the pose's `massInverse` with `toPose` while the
  // validator hands over what the RUNTIME's own `set` wrote. Two paths to one
  // number, measured here rather than assumed.
  const rulePose = new PhysicsConstraintPose();
  const sample = (property: string): number => (property === 'mass' ? 4 : property === 'mix' ? 0.75 : 0.35);
  const ruleTimelines = new Map<string, PhysicsConstraintTimeline>();
  for (const timeline of physicsData?.findAnimation('jig')?.timelines ?? []) {
    if (!(timeline instanceof PhysicsConstraintTimeline)) continue;
    // Named through the validator's OWN map rather than off the emitted order,
    // which would pass on a tree where both had been renumbered together.
    const name = physicsTimelineNames()[Number(timeline.getPropertyIds()[0].split('|')[0])];
    if (name !== undefined) ruleTimelines.set(name, timeline);
  }
  const transformDisagrees = PHYSICS_POSE_RULES.flatMap((rule) => {
    const timeline = ruleTimelines.get(rule.timeline);
    if (timeline === undefined) return [`${rule.timeline}: no emitted timeline to measure against`];
    const value = sample(rule.timeline);
    timeline.set(rulePose, value);
    const runtime = rulePose[rule.field];
    const compiler = rule.toPose(value);
    return runtime === compiler ? [] : [`${rule.timeline}: runtime ${runtime} vs compiler ${compiler}`];
  });
  const massMoves = PHYSICS_POSE_RULES.some((rule) => rule.toPose(sample(rule.timeline)) !== sample(rule.timeline));
  say(
    'T85_THE_COMPILERS_READING_OF_A_KEYED_PHYSICS_VALUE_IS_THE_RUNTIMES_OWN',
    transformDisagrees.length === 0 && massMoves && ruleTimelines.size === PHYSICS_TRACK_KEYS.length,
    physicsData === null
      ? `nothing was posed — the compile was refused with: ${physicsGate.refused}`
      : `${PHYSICS_POSE_RULES.length} bounded propert(ies) measured through the runtime's own ` +
        `\`PhysicsConstraint*Timeline.set\` on ${ruleTimelines.size} emitted timeline(s); ` +
        `${transformDisagrees.length === 0 ? 'every one agrees with the compiler\'s `toPose`' : `DISAGREE: ${transformDisagrees.join('; ')}`}` +
        `; at least one sample moves under the transform: ${massMoves}`,
    'without this the extra `posedBy` argument on `physicsKeyRefusal` would be the silent second opinion the shared ' +
      'table exists to remove — the validator judging one number and the compiler another, agreeing on every value ' +
      'either of them happens to be handed except `mass`. The "at least one sample moves" clause is what stops the ' +
      'control passing on samples where the transform is the identity, which is every property but that one',
  );

  return { physicsDirs, plantPhysicsKey, physicsRefused };
}
