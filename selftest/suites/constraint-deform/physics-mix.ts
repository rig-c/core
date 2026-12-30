import { docAnimationConstraints, type DocTimeline } from '../../support/document-timeline-probes.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { timelinePosable, poseAtSample } from '../../support/timeline-pose-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { PHYSICS_TIMELINE_RIG, PHYSICS_TRACK_KEYS, threeTipsRig, threeTipsMotion, THREE_TIPS } from '../../support/rig-fixture-variants.ts';
import { type SkeletonData, PhysicsConstraint, Skeleton, Physics } from '@esotericsoftware/spine-core';
import { compile } from '../../../src/compile.ts';
import { join } from 'node:path';
import { refusal, type ProbeDirs } from '../../support/probe-refusal.ts';
import { gateProbeArtifacts } from '../../support/probe-build.ts';
import { posableFromText } from '../../../src/render.ts';
import { validate, type ModelTwin } from '../../support/supplier-journal.ts';
import { PHYSICS_POSE_RULES } from '../../../src/timelines.ts';
import type { DocRecord } from '../../support/document-skin-probes.ts';
import { type Say, near, gateProbeOrRefusal, docPhysicsKeys } from './probes.ts';
import type { runPhysicsKeys } from './physics-keys.ts';

export function runPhysicsMix(say: Say, { physicsRefused }: ReturnType<typeof runPhysicsKeys>) {
  // --- muted at rest, switched on by a key (issue #743) ---------------------
  //
  // A23 read the setup pose alone, so a constraint that rests at `mix` 0 and is
  // keyed above 0 by an animation printed the same verdict as one nothing will
  // ever switch on. Those are two different rigs and the runtime plays them
  // differently, which is what the four controls below measure rather than
  // assert — every clause in them compares one run of this suite against
  // another, so no MEASURED number is typed into this file: the samples and the
  // swing below are the fixture's own choices, and no verdict reads one.
  //
  // 🔑 The escape is `PHYSICS_POSE_RULES`' own `inertAtSetup` rather than the
  // word "mix", and `T93` is why: a setup value outside the other three bounds
  // has already broken the rig it is resting in, and no key reaches back into
  // the state the rig is in when nothing is playing.
  const mutedDirs = writeProbeRig({
    ...PHYSICS_TIMELINE_RIG,
    // Derived from the live rig rather than restated beside it, so the two
    // differ in the one field this issue is about and in nothing else.
    constraints: PHYSICS_TIMELINE_RIG.constraints.map((constraint) => ({ ...constraint, mix: 0 })),
  });
  const liveDirs = writeProbeRig(PHYSICS_TIMELINE_RIG);
  const SWING_SAMPLES = [6, 12, 18, 24, 30, 36];
  /** A physics track on the probe's constraint, one key per value, one second apart. */
  const physicsTrack = (property: string, values: number[]): Record<string, unknown> => ({
    physics: 'jiggle',
    property,
    keys: values.map((value, at) => ({ t: at, v: [value] })),
  });
  /**
   * The probe swung by its PARENT, with whatever physics tracks the caller adds.
   *
   * `jiggle` sits on `tip`, whose parent is `block`, and the swing is what gives
   * the spring something to integrate: this fixture states `wind` and `gravity`
   * at 0, so a constraint on a bone nobody moves is indistinguishable from a
   * muted one whatever its `mix` says.
   */
  const swung = (extra: Array<Record<string, unknown>> = []): Record<string, unknown> => ({
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: {},
    animations: {
      swing: {
        duration: 1,
        loop: false,
        tracks: [
          { bone: 'block', property: 'translate', keys: [{ t: 0, v: [0, 0] }, { t: 0.5, v: [60, 0] }, { t: 1, v: [0, 0] }] },
          ...extra,
        ],
      },
    },
  });
  /**
   * Where `tip` is at each sample, and where it would be with the constraint
   * contributing nothing.
   *
   * The second reading is the one that makes "the bone moved" checkable without
   * a threshold: `block` only translates in this motion, so a `tip` the
   * constraint did not touch sits exactly at its parent's world x plus its own
   * setup x.
   *
   * ⚠️ `appliedPose` on BOTH, and the parent is why. It is "the pose to use for
   * rendering" — the constrained one where a constraint touched the bone, the
   * unconstrained one where none did (`Posed.js:60-72`) — and a bone nobody
   * constrains never has its constrained pose brought up to date: [measured]
   * `block.constrainedPose.worldX` reads 0 on every frame of this swing while
   * its applied pose reads the 12 and 24 its own timeline put there. Reading the
   * constrained pose on both would have compared a moving bone against a
   * stationary phantom parent.
   */
  const swungTip = (data: SkeletonData): Array<{ at: number; follow: number }> =>
    SWING_SAMPLES.map((sample) => {
      const skeleton = poseAtSample(data, 'swing', 60, sample);
      const tip = skeleton.bones.find((one) => one.data.name === 'tip')!;
      return { at: tip.appliedPose.worldX, follow: tip.parent!.appliedPose.worldX + tip.data.setupPose.x };
    });
  const mixedUp = physicsTrack('mix', [1, 1]);
  const mutedKeyedUp = gateProbeOrRefusal(mutedDirs, swung([mixedUp]), []);
  const keyedUpTip = mutedKeyedUp.refused === null ? swungTip(timelinePosable(mutedDirs, swung([mixedUp])).data) : [];
  const neverKeyedTip = swungTip(timelinePosable(mutedDirs, swung()).data);
  const liveTip = swungTip(timelinePosable(liveDirs, swung()).data);
  const posedMix =
    mutedKeyedUp.refused === null
      ? poseAtSample(timelinePosable(mutedDirs, swung([mixedUp])).data, 'swing', 60, SWING_SAMPLES[0]).findConstraint(
          'jiggle',
          PhysicsConstraint,
        )!.appliedPose.mix
      : NaN;
  const keyedValue = ((mixedUp.keys as Array<{ v: number[] }>)[0]).v[0];
  const swingProbes = [
    ...(mutedKeyedUp.refused === null ? [] : [`the muted rig keyed above 0 was refused at compile: ${mutedKeyedUp.refused}`]),
    ...(mutedKeyedUp.report?.failures.length ? [`the gate refused it: ${mutedKeyedUp.report.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`] : []),
    ...(mutedKeyedUp.report?.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE') ? [] : ['A23 did not pass on the muted rig its animation switches on']),
    ...(posedMix === keyedValue ? [] : [`the posed mix at the key is ${posedMix}, not the ${keyedValue} the timeline states`]),
    ...keyedUpTip.flatMap((row, i) => (row.at === row.follow ? [`sample ${SWING_SAMPLES[i]}: the keyed run's bone sits exactly where an untouched bone would, at ${row.at}`] : [])),
    ...neverKeyedTip.flatMap((row, i) => (row.at === row.follow ? [] : [`sample ${SWING_SAMPLES[i]}: the never-keyed run's bone is at ${row.at}, off its parent's ${row.follow}`])),
    ...keyedUpTip.flatMap((row, i) => (row.at === liveTip[i].at ? [] : [`sample ${SWING_SAMPLES[i]}: keyed up reads ${row.at} where the rig that RESTS live reads ${liveTip[i].at}`])),
  ];
  const swingHeld = swingProbes.length === 0 && keyedUpTip.length === SWING_SAMPLES.length;
  say(
    'T90_A_CONSTRAINT_MUTED_AT_REST_AND_KEYED_ABOVE_ZERO_BUILDS_GREEN_AND_MOVES_ITS_BONE_WHERE_THE_TWIN_THAT_KEYS_NOTHING_SITS_STILL',
    swingHeld,
    probeDetail(
      swingHeld,
      swingProbes,
      `the muted rig whose animation keys mix to ${keyedValue} gates green with A23 passing and poses that mix back; ` +
        `over ${SWING_SAMPLES.length} samples its bone is never where an untouched bone would be ` +
        `(${keyedUpTip.map((row, i) => `${row.at.toFixed(4)} vs ${row.follow.toFixed(4)} at ${SWING_SAMPLES[i]}`).join(', ')}) ` +
        `and is exactly where the rig that RESTS live puts it, while the twin that keys nothing is at its parent's ` +
        `position on every one of them`,
      (count) => `${count} clause(s) of the muted-and-keyed pair did not hold:`,
    ),
    'the gate cannot see an animation, so a constraint that rests muted and is switched on by a key looked exactly ' +
      'like one nothing will ever switch on — and this is the control that tells them apart by what the RUNTIME ' +
      'does with each. The "never where an untouched bone would be" clause is why there is no tolerance anywhere ' +
      'here: a muted constraint adds exactly nothing, so its bone is at its parent\'s position to the last bit, and ' +
      'the two readings are equal or they are not',
  );

  /** The emitted `mix` key array of the muted rig's one physics constraint. */
  const mixKeysOf = (skeleton: Record<string, unknown>): Array<Record<string, unknown>> => {
    const physics = (skeleton.animations as Record<string, Record<string, unknown>>).swing.physics as Record<
      string,
      Record<string, Array<Record<string, unknown>>>
    >;
    return physics.jiggle.mix;
  };
  const mutedWith = (edit: (skeleton: Record<string, unknown>) => void, twin?: ModelTwin): ReturnType<typeof validate> =>
    gateProbeArtifacts(mutedDirs, swung([mixedUp]), edit, 'spine', twin);
  const keyRemoved = mutedWith(
    (skeleton) => {
      const physics = (skeleton.animations as Record<string, Record<string, unknown>>).swing.physics as Record<string, Record<string, unknown>>;
      delete physics.jiggle.mix;
    },
    {
      forge: (doc) => {
        const physics = docAnimationConstraints(doc, 'swing').physics as Array<{ name: string; timelines: DocTimeline[] }>;
        for (const entry of physics) if (entry.name === 'jiggle') entry.timelines = entry.timelines.filter((t) => t.name !== 'mix');
      },
    },
  );
  const keyZeroed = mutedWith(
    (skeleton) => {
      for (const key of mixKeysOf(skeleton)) key.value = 0;
    },
    { forge: (doc) => void docPhysicsKeys(doc, 'swing', 'jiggle', 'mix').forEach((key) => (key.value = 0)) },
  );
  const keyKept = mutedWith(() => {});
  /** A23's failures on one report, and whether they name this rig's muted constraint. */
  const mutedRefusal = (report: ReturnType<typeof validate>): string[] =>
    report.failures.filter((f) => f.assertion === 'A23_PHYSICS_CONSTRAINT_EFFECTIVE').map((f) => f.detail);
  const bothHalves = (detail: string): boolean =>
    detail.includes('physics "jiggle"') && detail.includes('has mix 0') && detail.includes('keys its mix above 0');
  const fanProbes = [
    ...(keyKept.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE') ? [] : [`the untouched artifact is refused: ${mutedRefusal(keyKept).join('; ')}`]),
    ...(mutedRefusal(keyRemoved).length === 1 ? [] : [`the artifact with its mix timeline deleted drew ${mutedRefusal(keyRemoved).length} A23 failure(s), not one`]),
    ...(mutedRefusal(keyZeroed).length === 1 ? [] : [`the artifact whose mix keys were zeroed drew ${mutedRefusal(keyZeroed).length} A23 failure(s), not one`]),
    ...[...mutedRefusal(keyRemoved), ...mutedRefusal(keyZeroed)].flatMap((detail) =>
      bothHalves(detail) ? [] : [`a refusal names only one half of the rule: ${detail}`],
    ),
  ];
  const fanHeld = fanProbes.length === 0;
  say(
    'T91_THE_SAME_ARTIFACT_WITH_ITS_MIX_TIMELINE_DELETED_OR_ZEROED_IS_REFUSED_BY_NAME_AND_THE_REFUSAL_SAYS_BOTH_HALVES',
    fanHeld,
    probeDetail(
      fanHeld,
      fanProbes,
      `one build, three artifacts: untouched it passes A23; with the mix timeline deleted and with its keys zeroed ` +
        `it is refused once each, and both refusals name the constraint, the value it rests at and the animations ` +
        `that were searched — "${mutedRefusal(keyRemoved)[0] ?? '(none)'}"`,
      (count) => `${count} clause(s) of the verdict fan did not hold:`,
    ),
    'the three differ in one key array and in nothing else, which is what makes them a fan rather than three ' +
      'fixtures: a rule that ignored timelines would refuse all three, and one that took any mix key as a rescue ' +
      'would accept the zeroed one — [measured] on this fixture the zeroed artifact poses its bone exactly where ' +
      'the deleted one does, max |dx| 0.000000 over 36 steps at 60 fps. ⚠️ The "both halves" clause is the message\'s, not the predicate\'s: a refusal that said only "it is ' +
      'muted" would send an author to the setup value when keying an animation is now equally a repair',
  );

  const globalRig = (declareGlobal: boolean): ProbeDirs =>
    writeProbeRig({
      ...PHYSICS_TIMELINE_RIG,
      constraints: PHYSICS_TIMELINE_RIG.constraints.map((constraint) => ({ ...constraint, mix: 0, mixGlobal: declareGlobal })),
    });
  /** Move the emitted physics table onto the empty name — the form a foreign file carries. */
  const toGlobalForm = (skeleton: Record<string, unknown>): void => {
    const physics = (skeleton.animations as Record<string, Record<string, unknown>>).swing.physics as Record<string, unknown>;
    physics[''] = physics.jiggle;
    delete physics.jiggle;
  };
  const globalDeclared = gateProbeArtifacts(globalRig(true), swung([mixedUp]), toGlobalForm);
  const globalNotDeclared = gateProbeArtifacts(globalRig(false), swung([mixedUp]), toGlobalForm, 'spine', {
    // The document spells the timeline naming no constraint `*` (`EVERY_GLOBAL_PHYSICS`), which the emitter writes as the empty name.
    forge: (doc) => {
      for (const entry of docAnimationConstraints(doc, 'swing').physics as Array<{ name: string }>) if (entry.name === 'jiggle') entry.name = '*';
    },
  });
  const globalProbes = [
    ...(globalDeclared.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE')
      ? []
      : [`the constraint declaring mixGlobal is still refused: ${mutedRefusal(globalDeclared).join('; ')}`]),
    ...(mutedRefusal(globalNotDeclared).length === 1
      ? []
      : [`the constraint that does NOT declare mixGlobal drew ${mutedRefusal(globalNotDeclared).length} A23 failure(s), not one`]),
  ];
  const globalHeld = globalProbes.length === 0;
  say(
    'T92_AN_UNNAMED_PHYSICS_TIMELINE_UNMUTES_ONLY_THE_CONSTRAINTS_WHOSE_OWN_DATA_DECLARES_THAT_PROPERTY_GLOBAL',
    globalHeld,
    probeDetail(
      globalHeld,
      globalProbes,
      'the same planted timeline, moved onto the empty name, unmutes the constraint that declares `mixGlobal` and ' +
        `leaves the one that does not refused once — "${mutedRefusal(globalNotDeclared)[0] ?? '(none)'}"`,
      (count) => `${count} clause(s) of the global form did not hold:`,
    ),
    'written when no motion spec could reach this shape — `"physics": "*"` does since #726 — and it stays planted ' +
      'into the artifact, which is how a file rigc did not write gets measured here. Which constraints it reaches is asked of `PhysicsConstraintTimeline.global`, the ' +
      'runtime\'s own answer (`Animation.js:2067-2075`), rather than of a reading of `mixGlobal` this file would ' +
      'keep in step by hand. ⚠️ `A34` refused the empty name on both of these until #726, and since then refuses it ' +
      'on the second only, where no constraint declares `mixGlobal` — which is `T95`\'s subject and not this ' +
      'control\'s: the clauses read A23 alone',
  );

  /** Step the setup pose with nothing playing: the state the rig is in when no animation is. */
  const atRestFinite = (data: SkeletonData): { finite: boolean; moved: boolean; last: number } => {
    const skeleton = new Skeleton(data);
    skeleton.setupPose();
    skeleton.update(0);
    skeleton.updateWorldTransform(Physics.reset);
    const tip = skeleton.bones.find((one) => one.data.name === 'tip')!;
    const seen: number[] = [];
    for (let i = 0; i < SWING_SAMPLES[SWING_SAMPLES.length - 1]; i++) {
      skeleton.update(1 / 60);
      skeleton.updateWorldTransform(Physics.update);
      seen.push(tip.appliedPose.worldX);
    }
    return { finite: seen.every((x) => Number.isFinite(x)), moved: seen.some((x) => x !== seen[0]), last: seen[seen.length - 1] };
  };
  const inertRules = PHYSICS_POSE_RULES.filter((rule) => rule.inertAtSetup);
  /** For one bounded property: a setup value the rule refuses, and a keyed value it accepts. */
  const restedOutside = PHYSICS_POSE_RULES.filter((rule) => !rule.inertAtSetup).map((rule) => {
    const refusedValue = physicsRefused.find(([property]) => property === rule.timeline)?.[1];
    const acceptedKey = PHYSICS_TRACK_KEYS.find(([property]) => property === rule.timeline)?.[1];
    if (refusedValue === undefined || acceptedKey === undefined) {
      return { rule, probes: [`${rule.timeline}: no refused setup value or no accepted key value is tabulated in this suite`] };
    }
    const dirs = writeProbeRig({
      ...PHYSICS_TIMELINE_RIG,
      constraints: PHYSICS_TIMELINE_RIG.constraints.map((constraint) => ({ ...constraint, [rule.timeline]: refusedValue })),
    });
    const gate = gateProbeOrRefusal(dirs, swung([physicsTrack(rule.timeline, [acceptedKey, acceptedKey])]), []);
    const hits = gate.report === null ? [] : mutedRefusal(gate.report);
    return {
      rule,
      probes:
        gate.refused !== null
          ? [`${rule.timeline}: resting at ${refusedValue} was refused at compile, so the gate never judged it — ${gate.refused}`]
          : hits.some((detail) => detail.includes(rule.field))
            ? []
            : [`${rule.timeline}: resting at ${refusedValue} with a key at ${acceptedKey} drew ${hits.length} A23 failure(s), none naming \`${rule.field}\``],
    };
  });
  const restMuted = atRestFinite(timelinePosable(mutedDirs, swung([mixedUp])).data);
  const restBroken = atRestFinite(
    timelinePosable(
      writeProbeRig({
        ...PHYSICS_TIMELINE_RIG,
        constraints: PHYSICS_TIMELINE_RIG.constraints.map((constraint) => ({
          ...constraint,
          mass: physicsRefused.find(([property]) => property === 'mass')?.[1] ?? NaN,
        })),
      }),
      swung([physicsTrack('mass', [PHYSICS_TRACK_KEYS.find(([property]) => property === 'mass')?.[1] ?? NaN])]),
    ).data,
  );
  const asymmetryProbes = [
    ...(inertRules.length === 1 ? [] : [`${inertRules.length} rule(s) are marked inertAtSetup and this control is written for one`]),
    ...restedOutside.flatMap((one) => one.probes),
    ...(restMuted.finite && !restMuted.moved ? [] : [`at rest the muted rig's bone is finite=${restMuted.finite}, moved=${restMuted.moved}`]),
    ...(restBroken.finite ? [`at rest the rig resting outside \`mass\`'s bound stayed finite, last reading ${restBroken.last}`] : []),
  ];
  const asymmetryHeld = asymmetryProbes.length === 0;
  say(
    'T93_ONLY_THE_ONE_BOUND_WHOSE_SETUP_VALUE_LEAVES_THE_RIG_INERT_IS_RESCUED_BY_A_KEY_AND_THE_OTHERS_ARE_ALREADY_BROKEN_AT_REST',
    asymmetryHeld,
    probeDetail(
      asymmetryHeld,
      asymmetryProbes,
      `${inertRules.length} of ${PHYSICS_POSE_RULES.length} bounded properties is marked inertAtSetup (\`${inertRules.map((rule) => rule.timeline).join(', ')}\`); ` +
        `the other ${restedOutside.length} are still refused by name when a rig rests outside them and an animation ` +
        `keys a value they accept. At rest with nothing playing the muted rig's bone holds ${restMuted.last} on every ` +
        `frame while the one resting outside \`mass\`'s bound reads ${restBroken.last}`,
      (count) => `${count} clause(s) of the asymmetry did not hold:`,
    ),
    '⭐ this is the clause that stops the new escape from being read as "a key can fix a setup value". It cannot: ' +
      'the setup pose is the state the rig is in when NOTHING is playing, and only `mix` has a runtime branch for ' +
      'being outside its bound there (`if (mix === 0) return;`). A `massInverse` of Infinity is already NaN on the ' +
      'first step, before any animation has been applied — so the escape is the rule row\'s own field and the count ' +
      'of rows that carry it is read off the table rather than written here',
  );

  // --- T94–T97: the timeline that names no constraint, spelled (issue #726) --
  //
  // 🚨 **Measured on the branch point.** A skeleton keying `physics: { "": {
  // strength } }` over three physics constraints, two of them declaring
  // `strengthGlobal`, poses the two at the keyed value and leaves the third at
  // its setup — and `A34` refused it with a sentence that is false about it
  // ("the skeleton's constraints array has no """). No motion spec could state
  // it: `"physics": ""` and `"physics": "*"` were both "keys unknown physics
  // constraint". The motion spec now spells it `"*"`, `compile` writes it under
  // the empty name, and `A34` asks `unnamedPhysicsReach` who it reaches.
  const [, strengthSetup, strengthKeyed] = PHYSICS_TRACK_KEYS.find(([property]) => property === 'strength')!;
  const twoGlobal = ['jiggle', 'jiggle_b'];
  const everyGlobalDirs = writeProbeRig(threeTipsRig(twoGlobal));
  const everyGlobalEmitted: Array<Record<string, unknown>> = [];
  const everyGlobalGate = gateProbeOrRefusal(everyGlobalDirs, threeTipsMotion('*'), everyGlobalEmitted);
  /**
   * Posed through spine-core at the animation's end: every constraint in
   * `globalOn` holds the keyed strength and every other one its setup value.
   * The problems as text, so a mutant's red names the constraint that missed.
   */
  const reachProblems = (skeletonText: string, atlasText: string, globalOn: readonly string[]): string[] => {
    const skeleton = poseAtSample(posableFromText(skeletonText, atlasText, everyGlobalDirs.outDir).data, 'jig', 4, 4);
    return THREE_TIPS.flatMap((name) => {
      const found = skeleton.findConstraint(name, PhysicsConstraint)?.pose.strength;
      const want = globalOn.includes(name) ? strengthKeyed : strengthSetup;
      return found !== undefined && near(found, want) ? [] : [`${name} strength ${String(found)}, wanted ${want}${globalOn.includes(name) ? ' (global)' : ''}`];
    });
  };
  const everyGlobalText = everyGlobalEmitted[0] === undefined ? null : `${JSON.stringify(everyGlobalEmitted[0], null, 2)}\n`;
  // The atlas is the rig's and not the motion's, so the probe's last compile has it.
  const everyGlobalAtlas =
    everyGlobalGate.refused === null
      ? compile({
          rigPath: everyGlobalDirs.rigPath,
          motionPath: join(everyGlobalDirs.dir, 'probe.motion.json'),
          outDir: everyGlobalDirs.outDir,
          imagesDir: everyGlobalDirs.dir,
        }).atlasText
      : '';
  const emittedGroups = Object.keys(
    ((everyGlobalEmitted[0]?.animations as Record<string, Record<string, unknown>> | undefined)?.jig?.physics ?? {}) as Record<string, unknown>,
  );
  const everyGlobalProbes = [
    ...(everyGlobalGate.refused === null ? [] : [`the compile was refused: ${everyGlobalGate.refused}`]),
    ...(everyGlobalGate.report === null || everyGlobalGate.report.failures.length === 0
      ? []
      : everyGlobalGate.report.failures.map((f) => `gate: ${f.assertion}: ${f.detail}`)),
    ...(everyGlobalGate.report === null || everyGlobalGate.report.passed.includes('A34_CONSTRAINT_TIMELINE_TARGETS')
      ? []
      : ['A34 did not pass']),
    ...(everyGlobalText === null || JSON.stringify(emittedGroups) === JSON.stringify([''])
      ? []
      : [`the physics group is keyed ${JSON.stringify(emittedGroups)}, not the empty name`]),
    ...(everyGlobalText === null ? [] : reachProblems(everyGlobalText, everyGlobalAtlas, twoGlobal)),
  ];
  const everyGlobalHeld = everyGlobalProbes.length === 0;
  say(
    'T94_THE_UNNAMED_PHYSICS_TRACK_COMPILES_UNDER_THE_EMPTY_NAME_AND_DRIVES_THE_GLOBAL_CONSTRAINTS_AND_NOT_THE_REST',
    everyGlobalHeld,
    probeDetail(
      everyGlobalHeld,
      everyGlobalProbes,
      `\`"physics": "*"\` compiled to the group ${JSON.stringify(emittedGroups)} and gated green with A34 passing; posed ` +
        `through spine-core at t=1, ${twoGlobal.join(' and ')} (strengthGlobal) hold ${strengthKeyed} and ` +
        `${THREE_TIPS.filter((name) => !twoGlobal.includes(name)).join(', ')} holds its setup ${strengthSetup}`,
      (count) => `${count} clause(s) of the unnamed track did not hold:`,
    ),
    'the runtime half is the one that matters: the empty name is `constraintIndex -1`, and ' +
      '`PhysicsConstraintTimeline.apply` then writes every active constraint whose data declares the property ' +
      'global (`Animation.js:2067-2075`) — so a constraint left at its setup value is half of the claim, not a ' +
      'side note. A track that drove all three would pass the other clauses',
  );

  // T95: the gate's half, on the same artifact with the flags taken off it —
  // the shape a file rigc did not write can carry and `compile` cannot write.
  const flagsStripped =
    everyGlobalGate.refused === null
      ? gateProbeArtifacts(
          everyGlobalDirs,
          threeTipsMotion('*'),
          (skeleton) => {
            for (const constraint of skeleton.constraints as Array<Record<string, unknown>>) delete constraint.strengthGlobal;
          },
          'spine',
          // The same flags taken off the document's constraints (issue #1025, cut 4c-5): a document with a physics timeline naming no constraint that reaches none reads.
          { forge: (doc) => void (doc.constraints as DocRecord[]).forEach((constraint) => delete constraint.strengthGlobal) },
        )
      : null;
  const strippedA34 = (flagsStripped?.failures ?? []).filter((f) => f.assertion === 'A34_CONSTRAINT_TIMELINE_TARGETS');
  const a34Probes = [
    ...(flagsStripped === null ? [`nothing to strip — the compile was refused: ${everyGlobalGate.refused}`] : []),
    ...(flagsStripped === null || strippedA34.length === 1 ? [] : [`${strippedA34.length} A34 failure(s) on the stripped artifact, not one`]),
    ...(strippedA34.length !== 1 ||
    (strippedA34[0].detail.includes('timeline "strength"') &&
      strippedA34[0].detail.includes('"strengthGlobal": true') &&
      THREE_TIPS.every((name) => strippedA34[0].detail.includes(`"${name}"`)) &&
      !strippedA34[0].detail.includes('has no ""'))
      ? []
      : [`the refusal does not name the timeline, the flag and the three constraints: ${strippedA34[0].detail}`]),
  ];
  const a34Held = a34Probes.length === 0;
  say(
    'T95_A34_REFUSES_THE_EMPTY_NAME_ONLY_WHERE_NO_CONSTRAINT_DECLARES_THE_KEYED_PROPERTY_GLOBAL',
    a34Held,
    probeDetail(
      a34Held,
      a34Probes,
      `with every strengthGlobal deleted from the artifact T94 gated green: ${strippedA34[0]?.detail ?? '(none)'}`,
      (count) => `${count} clause(s) of A34's reading did not hold:`,
    ),
    'the accepting half is T94\'s "A34 passed"; this is the refusing half, and the sentence is the product: the ' +
      'branch point printed "the skeleton\'s constraints array has no """ over this artifact AND over the one it ' +
      'accepts now, which is true of neither — the parser does not look the empty name up at all ' +
      '(`SkeletonJson.js:1048-1054`). Who it reaches is `unnamedPhysicsReach`, the one reading `A23` and `A42` ask too',
  );

  // T96: the two things `"*"` cannot be — a track that reaches nobody, and a
  // constraint's name.
  const noneGlobal = refusal(writeProbeRig(threeTipsRig([])), threeTipsMotion('*'));
  const reservedName = refusal(
    writeProbeRig({ ...threeTipsRig(twoGlobal), constraints: [{ ...PHYSICS_TIMELINE_RIG.constraints[0], name: '*' }] }),
    threeTipsMotion('jiggle'),
  );
  const refusalProbes = [
    ...(noneGlobal !== null &&
    noneGlobal.includes('keys physics "*" strength') &&
    noneGlobal.includes('"strengthGlobal": true') &&
    THREE_TIPS.every((name) => noneGlobal.includes(`"${name}"`))
      ? []
      : [`the track on a rig declaring no strengthGlobal is not refused by name: ${noneGlobal ?? 'it compiled'}`]),
    ...(reservedName !== null && reservedName.includes('physics constraint "*": the name is reserved')
      ? []
      : [`a rig declaring a physics constraint named "*" is not refused as reserved: ${reservedName ?? 'it compiled'}`]),
  ];
  const refusalHeld = refusalProbes.length === 0;
  say(
    'T96_A_TRACK_ON_EVERY_GLOBAL_CONSTRAINT_THAT_REACHES_NONE_AND_A_CONSTRAINT_CALLED_STAR_ARE_BOTH_REFUSED_BY_NAME',
    refusalHeld,
    probeDetail(
      refusalHeld,
      refusalProbes,
      `no strengthGlobal anywhere: ${noneGlobal}\n          a physics constraint called "*": ${reservedName}`,
      (count) => `${count} refusal(s) did not happen:`,
    ),
    'a refusal and not a SKIP, because the track is not unmeasured — it is measured to do nothing: the runtime ' +
      'walks every constraint and skips each, which is the "parses and does nothing" shape `A23` exists for. And ' +
      '`"*"` has to be unavailable as a name, or a track naming it could mean either',
  );

  // T97: the mutant. The emitted group moved onto the first constraint's own
  // name — a file that is correct for a different intent, so the gate has
  // nothing to object to — and the posed readback T94 holds is what goes red.
  const onFirst =
    everyGlobalGate.refused === null
      ? gateProbeArtifacts(everyGlobalDirs, threeTipsMotion('*'), (skeleton) => {
          const physics = (skeleton.animations as Record<string, Record<string, Record<string, unknown>>>).jig.physics;
          physics[THREE_TIPS[0]] = physics[''];
          delete physics[''];
          everyGlobalEmitted.push(skeleton);
        })
      : null;
  const mutantText = everyGlobalEmitted[1] === undefined ? null : `${JSON.stringify(everyGlobalEmitted[1], null, 2)}\n`;
  const mutantProblems = mutantText === null ? [] : reachProblems(mutantText, everyGlobalAtlas, twoGlobal);
  const mutantHeld = onFirst !== null && mutantProblems.length > 0 && mutantProblems.every((problem) => problem.startsWith('jiggle_b '));
  say(
    'T97_THE_TRACK_EMITTED_UNDER_THE_FIRST_CONSTRAINTS_NAME_GOES_RED_ON_THE_POSED_READBACK',
    mutantHeld,
    onFirst === null
      ? `nothing to mutate — the compile was refused: ${everyGlobalGate.refused}`
      : `moved onto "${THREE_TIPS[0]}": ${onFirst.failures.length} gate failure(s); T94's readback names ` +
        `${mutantProblems.length ? mutantProblems.join('; ') : 'nothing — it cannot tell the mutant from the real thing'}`,
    'a gate nobody has seen fail is not a gate, and T94\'s posed clause is the one that separates "every global ' +
      'constraint" from "the first one": the group names on disk and a green gate are equally true of both files. ' +
      '⚠️ The gate is green on the mutant and that is measured, not overlooked — `validate` never sees the motion ' +
      'spec, so a correct file for another intent is a correct file',
  );

  return { physicsTrack, mutedDirs, swung, swungTip, mixKeysOf, mutedRefusal };
}
