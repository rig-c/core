import { docAnimationConstraints, type DocTimeline } from '../support/document-timeline-probes.ts';
import { ROOT } from '../support/root.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { TIMELINE_RIG, timelinePosable, poseAtSample, deformKeysOf } from '../support/timeline-pose-probes.ts';
import { reportCase, probeDetail } from '../support/report.ts';
import {
  timelineMotion,
  PHYSICS_TIMELINE_RIG,
  PHYSICS_TRACK_KEYS,
  threeTipsRig,
  threeTipsMotion,
  THREE_TIPS,
  PATH_RIG,
  pathMotion,
  PATH_MOVE,
} from '../support/rig-fixture-variants.ts';
import { gateProbe } from '../support/gate-probe.ts';
import {
  IkConstraint,
  TransformConstraint,
  type SkeletonData,
  PhysicsConstraint,
  PhysicsConstraintPose,
  PhysicsConstraintTimeline,
  Skeleton,
  AnimationState,
  AnimationStateData,
  Physics,
} from '@esotericsoftware/spine-core';
import { worldVertex } from '../support/mesh-geometry-probes.ts';
import { compile, CompileError } from '../../src/compile.ts';
import { join, dirname, resolve } from 'node:path';
import { refusal, type ProbeDirs } from '../support/probe-refusal.ts';
import { gateProbeArtifacts } from '../support/probe-build.ts';
import { PARSER_DEFAULTS, parserReading } from '../../src/keyorder.ts';
import { writeFileSync, readFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { posableFromText } from '../../src/render.ts';
import { validate, type ModelTwin, threadedModel } from '../support/supplier-journal.ts';
import { physicsTimelineNames } from '../../src/validate.ts';
import {
  PHYSICS_POSE_RULES,
  physicsRuleFor,
  physicsKeyRefusal,
  physicsOutsideSays,
  physicsBasisFor,
  physicsBasisSays,
  physicsStepStability,
} from '../../src/timelines.ts';
import type { DocRecord } from '../support/document-skin-probes.ts';
import { raisedBy } from '../support/plant-faults.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import type { Options } from '../support/legacy-fixtures.ts';
import { buildWindProbe } from '../support/physics-render-probes.ts';
import { physicsValue, strengthOnTheStabilityBound, oneStabilityLine } from '../support/physics-stability-probes.ts';
import { editJson, type Artifacts } from '../support/artifact-edits.ts';

/** One physics timeline's keys in one animation, as the document lists them (`constraints.physics[] = { name, timelines: [{ name, keys }] }`). */
function docPhysicsKeys(doc: Record<string, unknown>, animation: string, constraint: string, timeline: string): Array<Record<string, unknown>> {
  const entry = (docAnimationConstraints(doc, animation).physics as Array<{ name: string; timelines: DocTimeline[] }>).find((e) => e.name === constraint);
  const found = entry?.timelines.find((t) => t.name === timeline);
  if (found === undefined) throw new Error(`the document's animation "${animation}" keys no "${timeline}" on physics "${constraint}"`);
  return found.keys;
}

// ---------------------------------------------------------------------------
// constraint timelines (ik, transform) and deform timelines
// ---------------------------------------------------------------------------
//
// ⭐ The three timeline families a first-time author reaches for the moment an
// idle works: a walk needs IK, an aim rig needs a transform constraint mixed in
// by the animation that wants it, and squash-and-stretch needs a deform. rigc
// could emit all three CONSTRAINTS since rung 6 and could not key any of them
// (issues #87, #88, #89).
//
// 🚨 Every case below that matters loads the emitted skeleton through spine-core
// and reads a NUMBER back off the posed skeleton, because the failure mode this
// suite is designed against is the one a parse-only test cannot see: a timeline
// written under a field name the parser does not read loads perfectly and does
// nothing. `mixRotation` instead of `mixRotate`, `bendDirection` instead of
// `bendPositive`, `vertices` at an offset one pair past the end of a
// `Float32Array` — all three produce a green parse and a dead animation. So the
// controls assert the mix the runtime applied, the rotation the constrained bone
// actually took, and the world position the deformed vertex actually moved to.






function runConstraintAndDeformSuite(): number {
  const dirs = writeProbeRig(TIMELINE_RIG);
  let bad = 0;
  console.log('\n── constraint and deform timelines (self-contained: an IK chain, an aim rig and two meshes) ──');
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const near = (a: number, b: number, tol = 1e-4): boolean => Math.abs(a - b) <= tol;

  // --- the control ----------------------------------------------------------
  const everything = timelineMotion({
    duration: 1,
    loop: false,
    tracks: [],
    ik: [
      {
        constraint: 'leg-ik',
        keys: [
          { t: 0, mix: 0, softness: 0, bendPositive: true, stretch: false },
          { t: 1, mix: 1, softness: 8, bendPositive: false, stretch: true },
        ],
      },
    ],
    transform: [
      {
        constraint: 'aim-shin',
        keys: [
          { t: 0, mixRotate: 0 },
          { t: 1, mixRotate: 1 },
        ],
      },
    ],
    deform: [
      { slot: 'flat', attachment: 'flat', keys: [{ t: 0 }, { t: 0.5, fromVertex: 1, vertices: [0, 6] }, { t: 1 }] },
      { slot: 'bound', attachment: 'bound', keys: [{ t: 0 }, { t: 1, fromVertex: 1, vertices: [3, -3] }] },
    ],
  });
  const gate = gateProbe(dirs, everything);
  // The two constraint tracks of the control, for the deform-only cases below
  // that gate a whole file: `TIMELINE_RIG` rests both constraints muted, and
  // since issue #765 a rig resting one muted with nothing switching it on is
  // refused (A47, A48). Taken from `everything` rather than restated, so the
  // two cannot become two different rescues.
  const everythingMove = (everything.animations as Record<string, Record<string, unknown>>).move;
  const switchedOn = { ik: everythingMove.ik, transform: everythingMove.transform };
  say(
    'CONTROL_ALL_THREE_TIMELINE_FAMILIES_ARE_GREEN',
    gate.failures.length === 0 &&
      gate.passed.includes('A34_CONSTRAINT_TIMELINE_TARGETS') &&
      gate.passed.includes('A35_DEFORM_KEYS_FIT_THE_ATTACHMENT'),
    gate.failures.length === 0
      ? `${gate.passed.length} assertions ran; A34 and A35 both ${
          gate.passed.includes('A34_CONSTRAINT_TIMELINE_TARGETS') && gate.passed.includes('A35_DEFORM_KEYS_FIT_THE_ATTACHMENT')
            ? 'ran'
            : 'did NOT run'
        }`
      : `[${gate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'a suite of refusals cannot tell a compiler that emits nothing from one that emits the right thing',
  );

  const data = timelinePosable(dirs, everything).data;

  // --- the round trip: IK ---------------------------------------------------
  const ikAt = (t: number): { mix: number; softness: number; bend: number; stretch: boolean } => {
    const constraint = poseAtSample(data, 'move', 4, t * 4).findConstraint('leg-ik', IkConstraint)!;
    return {
      mix: constraint.pose.mix,
      softness: constraint.pose.softness,
      bend: constraint.pose.bendDirection,
      stretch: constraint.pose.stretch,
    };
  };
  const ik0 = ikAt(0);
  const ikHalf = ikAt(0.5);
  const ik1 = ikAt(1);
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). The verdict makes
  // six readings and the sentence carried four: the pair at t=0 reached it as a
  // TYPED `0` — the number the verdict requires, written out as the answer it
  // wanted. Planted with the t=0 key restated at its sibling's own spec values,
  // it printed `mix 0 -> 1.0000 -> 1.0000, softness 0 -> 8.0000 -> 8.0000`. Six
  // pairs of figures is the scale a list is for: binding one of them would
  // leave the other five to be compared by eye.
  const ikWanted: ReadonlyArray<readonly [string, number, number]> = [
    ['mix at 0s', ik0.mix, 0],
    ['mix at 0.5s', ikHalf.mix, 0.5],
    ['mix at 1s', ik1.mix, 1],
    ['softness at 0s', ik0.softness, 0],
    ['softness at 0.5s', ikHalf.softness, 4],
    ['softness at 1s', ik1.softness, 8],
  ];
  const ikProbes = ikWanted.flatMap(([said, got, want]) =>
    near(got, want) ? [] : [`${said} poses ${got.toFixed(4)} where the timeline keys ${want}`],
  );
  const ikHeld = ikProbes.length === 0;
  say(
    'T01_an_ik_timeline_mixes_the_constraint_in_at_the_runtime',
    ikHeld,
    probeDetail(
      ikHeld,
      ikProbes,
      `mix ${ik0.mix.toFixed(4)} -> ${ikHalf.mix.toFixed(4)} -> ${ik1.mix.toFixed(4)}, ` +
        `softness ${ik0.softness.toFixed(4)} -> ${ikHalf.softness.toFixed(4)} -> ${ik1.softness.toFixed(4)}`,
    ),
    'the setup constraint is mix 0, so every number here came from the timeline — a wrong field name would leave it at 0',
  );
  say(
    'T02_the_ik_booleans_arrive_as_bend_direction_and_stretch',
    ik0.bend === 1 && !ik0.stretch && ik1.bend === -1 && ik1.stretch,
    `bendDirection ${ik0.bend} -> ${ik1.bend}, stretch ${String(ik0.stretch)} -> ${String(ik1.stretch)}`,
    '`bendPositive` in the file becomes `bendDirection` ±1 in the pose, and the three booleans are stepped by nature',
  );

  // --- issue #273: the rig's bend direction survives an ik timeline ----------
  //
  // 🚨 This one cannot be checked by reading the emitted file, and that is the
  // whole shape of the defect. `SkeletonJson` reads `bendPositive` in TWO places
  // with the same default — the constraint (`:155`) and every timeline key
  // (`:912`) — so a key that omits it does not inherit the constraint's value,
  // it asserts `true`. The field stayed in the file, `diff` showed it, `A34`
  // passed, and the runtime threw it away: four builds differing only in the
  // rig's two `bendPositive` values posed ONE pose.
  //
  // So the control poses the skeleton and reads the KNEE. `shin` is the second
  // bone of the chain, which is the joint the bend direction mirrors, and the
  // timeline below keys `mix` and `softness` and states no flag at all — the
  // ordinary walk-cycle idiom and the shape AUTHORING §4.9's own example prints.
  const silentFlagMotion = timelineMotion({
    duration: 1,
    loop: false,
    tracks: [],
    ik: [
      {
        constraint: 'leg-ik',
        keys: [
          { t: 0, mix: 1, softness: 0 },
          { t: 1, mix: 1, softness: 0 },
        ],
      },
    ],
  });
  const kneeUnderRigBend = (bendPositive: boolean): { bend: number; x: number; y: number } => {
    const bendDirs = writeProbeRig({
      ...TIMELINE_RIG,
      constraints: [
        // mix 1 at setup, because what is being measured is the direction the
        // chain solves in and a muted constraint solves in neither.
        { name: 'leg-ik', type: 'ik', bones: ['thigh', 'shin'], target: 'foot-target', mix: 1, bendPositive },
      ],
    });
    const posed = poseAtSample(timelinePosable(bendDirs, silentFlagMotion).data, 'move', 4, 4);
    const constraint = posed.findConstraint('leg-ik', IkConstraint)!;
    const shin = posed.bones.find((b) => b.data.name === 'shin')!;
    return { bend: constraint.pose.bendDirection, x: shin.appliedPose.worldX, y: shin.appliedPose.worldY };
  };
  const rigBendTrue = kneeUnderRigBend(true);
  const rigBendFalse = kneeUnderRigBend(false);
  const kneesApart = Math.hypot(rigBendTrue.x - rigBendFalse.x, rigBendTrue.y - rigBendFalse.y);
  say(
    'T02b_a_rig_bendPositive_reaches_a_timeline_that_does_not_state_it',
    rigBendTrue.bend === 1 && rigBendFalse.bend === -1 && kneesApart > 1,
    `two rigs differing only in \`bendPositive\`, keyed by one ik timeline that states no flag: bendDirection ` +
      `${rigBendTrue.bend} vs ${rigBendFalse.bend}, knee at (${rigBendTrue.x.toFixed(2)}, ${rigBendTrue.y.toFixed(2)}) ` +
      `vs (${rigBendFalse.x.toFixed(2)}, ${rigBendFalse.y.toFixed(2)}) — ${kneesApart.toFixed(2)} units apart`,
    'issue #273: the rig-declared value was overwritten by the per-key default for the whole animation, so every ' +
      'knee bent the wrong way with the field still in the file and the gate green',
  );
  // All three figures the sentence used to state are read off the run instead.
  // The two flags are bound once and used both in the data and in the clause
  // that describes it, and the posed direction is the value the verdict
  // compares — it stood there as a typed `+1`, which is the number the verdict
  // requires, printed whatever the runtime posed. `T02b` above already prints
  // its two bendDirections; this is the same line.
  const timelineStatesBend = true;
  const rigDeclaresBend = false;
  const statedFlagBend = (() => {
    const overrides = timelineMotion({
      duration: 1,
      loop: false,
      tracks: [],
      ik: [
        {
          constraint: 'leg-ik',
          keys: [
            { t: 0, mix: 1, softness: 0, bendPositive: timelineStatesBend },
            { t: 1, mix: 1, softness: 0, bendPositive: timelineStatesBend },
          ],
        },
      ],
    });
    const rigSaysFalse = writeProbeRig({
      ...TIMELINE_RIG,
      constraints: [
        {
          name: 'leg-ik',
          type: 'ik',
          bones: ['thigh', 'shin'],
          target: 'foot-target',
          mix: 1,
          bendPositive: rigDeclaresBend,
        },
      ],
    });
    const posed = poseAtSample(timelinePosable(rigSaysFalse, overrides).data, 'move', 4, 4);
    return posed.findConstraint('leg-ik', IkConstraint)!.pose.bendDirection;
  })();
  say(
    'T02c_a_timeline_that_states_the_flag_still_overrides_the_rig',
    statedFlagBend === 1,
    `a rig declaring \`bendPositive: ${rigDeclaresBend}\` under a timeline that states \`${timelineStatesBend}\` on ` +
      `every key poses bendDirection ${statedFlagBend >= 0 ? '+' : ''}${statedFlagBend}`,
    'the format keys these per key on purpose and they are stepped by nature, so a bend that flips partway through ' +
      "an animation is a real thing to write — the fix carries the rig's value into SILENCE, it does not overrule a " +
      'stated one. The editor\'s own export restates the flag on every key: spineboy-pro does it six times',
  );

  // --- the round trip: transform constraint ---------------------------------
  //
  // The mix alone is not the claim: a mix the runtime holds and never applies
  // would pass that. So this also reads the constrained bone's world rotation,
  // which is what a transform constraint exists to change.
  const tcAt = (t: number): { mix: number; rotation: number } => {
    const skeleton = poseAtSample(data, 'move', 4, t * 4);
    const constraint = skeleton.findConstraint('aim-shin', TransformConstraint)!;
    const shin = skeleton.bones.find((b) => b.data.name === 'shin')!;
    return { mix: constraint.pose.mixRotate, rotation: shin.appliedPose.getWorldRotationX() };
  };
  const tc0 = tcAt(0);
  const tc1 = tcAt(1);
  say(
    'T03_a_transform_timeline_turns_a_muted_constraint_on_and_the_bone_moves',
    near(tc0.mix, 0) && near(tc1.mix, 1) && Math.abs(tc1.rotation - tc0.rotation) > 1,
    `mixRotate ${tc0.mix.toFixed(4)} -> ${tc1.mix.toFixed(4)}, shin world rotation ${tc0.rotation.toFixed(2)}° -> ${tc1.rotation.toFixed(2)}°`,
    'issue #88: the whole idiom is a constraint muted at setup that the animation mixes in — so the bone has to actually move',
  );

  // --- the round trip: deform, both encodings -------------------------------
  const flatSetup = worldVertex(poseAtSample(data, 'move', 4, 0), 'flat', 1);
  const flatDeformed = worldVertex(poseAtSample(data, 'move', 4, 2), 'flat', 1);
  say(
    'T04_an_unweighted_deform_key_moves_the_vertex_it_names',
    near(flatDeformed[0] - flatSetup[0], 0, 1e-3) && near(flatDeformed[1] - flatSetup[1], 6, 1e-3),
    `vertex 1 world (${flatSetup[0].toFixed(3)}, ${flatSetup[1].toFixed(3)}) -> (${flatDeformed[0].toFixed(3)}, ${flatDeformed[1].toFixed(3)})`,
    'on an unweighted mesh the parser ADDS the setup position back, so the file holds offsets and the world must move by exactly the offset',
  );
  const boundDeform = poseAtSample(data, 'move', 4, 4).slots.find((s) => s.data.name === 'bound')!.pose.deform;
  say(
    'T05_a_weighted_deform_array_is_one_pair_per_influence_and_the_run_lands_on_the_named_vertex',
    boundDeform.length === 10 && near(boundDeform[2], 3) && near(boundDeform[3], -3) && near(boundDeform[0], 0) && near(boundDeform[4], 0),
    `deform[${boundDeform.length}] = [${Array.from(boundDeform).map((n) => n.toFixed(1)).join(', ')}]`,
    'vertex 2 carries two bones, so the array is 5 influences x 2 = 10 — a per-vertex assumption would size it 8 and land the run one pair early',
  );

  // --- the round trip: the deform curve is the BLEND, not a coordinate ------
  const eased = timelineMotion({
    duration: 1,
    loop: false,
    tracks: [],
    deform: [
      { slot: 'flat', attachment: 'flat', keys: [{ t: 0, fromVertex: 1, vertices: [0, 0], ease: 'lateBloom' }, { t: 1, fromVertex: 1, vertices: [0, 10] }] },
    ],
  });
  const easedData = timelinePosable(dirs, eased).data;
  const easedMid = poseAtSample(easedData, 'move', 4, 2).slots.find((s) => s.data.name === 'flat')!.pose.deform[3];
  say(
    'T06_a_named_easing_on_a_deform_key_curves_the_blend',
    easedMid < 4,
    `the y offset is ${easedMid.toFixed(4)} at the midpoint of a 0 -> 10 ease, where linear would be 5`,
    "readCurve builds a deform's one channel between 0 and 1 — the fraction — so the easing has to be written against 0..1, not against the vertex numbers",
  );

  // --- the curve arrays A05 counts ------------------------------------------
  //
  // Each family has its own channel count — 2 for an IK constraint, 6 for a
  // transform constraint, 1 for a deform — and a curve array is four numbers per
  // channel. A short one multiplies `undefined` into the cubic and yields a NaN
  // curve with no error at all (the reason A05 exists), so the lengths the
  // emitter writes have to be checked by the gate and not merely by this file.
  const curved = timelineMotion({
    duration: 1,
    loop: false,
    tracks: [],
    ik: [{ constraint: 'leg-ik', keys: [{ t: 0, mix: 0, softness: 0, ease: 'lateBloom' }, { t: 1, mix: 1, softness: 4 }] }],
    transform: [{ constraint: 'aim-shin', keys: [{ t: 0, mixRotate: 0, ease: 'lateBloom' }, { t: 1, mixRotate: 1 }] }],
    deform: [{ slot: 'flat', attachment: 'flat', keys: [{ t: 0, fromVertex: 0, vertices: [0, 0], ease: 'lateBloom' }, { t: 1, fromVertex: 0, vertices: [0, 3] }] }],
  });
  const curvedGate = gateProbe(dirs, curved);
  const curvedJson = JSON.parse(
    compile({
      rigPath: dirs.rigPath,
      motionPath: join(dirs.dir, 'probe.motion.json'),
      outDir: dirs.outDir,
      imagesDir: dirs.dir,
    }).skeletonText,
  ) as { animations: Record<string, Record<string, unknown>> };
  const lengthsOf = (): number[] => {
    const move = curvedJson.animations.move;
    const ik = (move.ik as Record<string, Array<Record<string, unknown>>>)['leg-ik'][0].curve as number[];
    const tc = (move.transform as Record<string, Array<Record<string, unknown>>>)['aim-shin'][0].curve as number[];
    return [ik.length, tc.length, (deformKeysOf(move, 'flat')[0].curve as number[]).length];
  };
  const lengths = lengthsOf();
  say(
    'T06B_each_family_writes_four_curve_numbers_per_channel',
    curvedGate.failures.length === 0 &&
      curvedGate.passed.includes('A05_CURVE_ARRAY_LENGTH') &&
      lengths[0] === 8 && lengths[1] === 24 && lengths[2] === 4,
    `ik ${lengths[0]}, transform ${lengths[1]}, deform ${lengths[2]} numbers; A05 ${
      curvedGate.passed.includes('A05_CURVE_ARRAY_LENGTH') ? 'ran and held' : 'did NOT run'
    }${curvedGate.failures.length ? ` — ${curvedGate.failures.map((f) => f.assertion).join(', ')}` : ''}`,
    'a short curve array multiplies undefined into the cubic and yields NaN with no error — 2, 6 and 1 channels, so 8, 24 and 4',
  );

  // --- the ULP trap, AUTHORING §10.3 ---------------------------------------
  //
  // A player reaches sample i by adding 1/fps i times. At 12 fps over 0.5 s that
  // accumulates to 0.49999999999999994 — below the 0.5 a stepped key would be
  // written at — so the last sample never sees such a key, and on a stepped
  // timeline that is the whole event rather than a few ULPs of value.
  const steppedAt = (keyTime: number): number => {
    const motion = timelineMotion({
      duration: 0.5,
      loop: false,
      tracks: [],
      ik: [
        {
          constraint: 'leg-ik',
          keys: [
            { t: 0, mix: 0, ease: 'stepped' },
            { t: keyTime, mix: 1 },
          ],
        },
      ],
    });
    return poseAtSample(timelinePosable(dirs, motion).data, 'move', 12, 6).findConstraint('leg-ik', IkConstraint)!.pose.mix;
  };
  const onTheGrid = steppedAt(0.5);
  const oneStepEarly = steppedAt(0.5 - 1e-6);
  say(
    'T07_a_stepped_key_on_the_last_sample_needs_the_grid_step_AUTHORING_10_3',
    near(onTheGrid, 0) && near(oneStepEarly, 1),
    `a stepped key at 0.5 reads mix=${onTheGrid.toFixed(4)} on the last sample; the same key at 0.5-1e-6 reads mix=${oneStepEarly.toFixed(4)}`,
    'accumulating 1/12 six times lands at 0.49999999999999994, so a key written exactly on the declared duration is one ULP out of reach',
  );

  // --- the refusals ---------------------------------------------------------
  const unknownIk = refusal(dirs, timelineMotion({
    duration: 1, loop: false, tracks: [],
    ik: [{ constraint: 'leg-ikk', keys: [{ t: 0, mix: 0 }, { t: 1, mix: 1 }] }],
  }));
  say(
    'T08_an_unknown_ik_constraint_is_refused_and_names_the_motion_file',
    unknownIk !== null && unknownIk.includes('keys unknown ik constraint "leg-ikk"') && unknownIk.includes('probe.motion.json'),
    unknownIk === null ? 'the compile went through' : `refused with: ${unknownIk}`,
    'the parser throws `IK Constraint not found` in the consumer’s process, and a reader with two input files needs to be told which one is at fault (#227)',
  );

  const wrongType = refusal(dirs, timelineMotion({
    duration: 1, loop: false, tracks: [],
    ik: [{ constraint: 'aim-shin', keys: [{ t: 0, mix: 0 }, { t: 1, mix: 1 }] }],
  }));
  say(
    'T09_keying_a_transform_constraint_as_ik_is_refused_by_type',
    wrongType !== null && wrongType.includes('"transform" constraint'),
    wrongType === null ? 'the compile went through' : `refused with: ${wrongType}`,
    'findConstraint(name, IkConstraintData) resolves by name AND type, so a right name of the wrong type is a miss, not a match',
  );

  const uneven = refusal(dirs, timelineMotion({
    duration: 1, loop: false, tracks: [],
    ik: [{ constraint: 'leg-ik', keys: [{ t: 0, mix: 1, softness: 20 }, { t: 1, mix: 0 }] }],
  }));
  say(
    'T10_a_field_on_one_key_and_not_the_next_is_refused',
    uneven !== null && uneven.includes('softness') && uneven.includes('snap'),
    uneven === null ? 'the compile went through' : `refused with: ${uneven}`,
    'every key is read with its own default, so an omitted softness is 0 rather than "unchanged" — it loads, it plays, and it is not what was written',
  );

  const overMix = refusal(dirs, timelineMotion({
    duration: 1, loop: false, tracks: [],
    ik: [{ constraint: 'leg-ik', keys: [{ t: 0, mix: 0 }, { t: 1, mix: 1.5 }] }],
  }));
  say(
    'T11_an_ik_mix_outside_0_to_1_is_refused',
    overMix !== null && overMix.includes('outside 0..1'),
    overMix === null ? 'the compile went through' : `refused with: ${overMix}`,
    'IkConstraintPose.mix is documented as a percentage 0-1; a transform mix is documented UNBOUNDED, so only this one carries a range',
  );

  const overrun = refusal(dirs, timelineMotion({
    duration: 1, loop: false, tracks: [],
    deform: [{ slot: 'flat', attachment: 'flat', keys: [{ t: 0 }, { t: 1, offset: 4, vertices: [1, 1, 1, 1, 1, 1] }] }],
  }));
  say(
    'T12_a_deform_run_past_the_end_of_the_attachment_is_refused',
    overrun !== null && overrun.includes('deform array is 8 long'),
    overrun === null ? 'the compile went through' : `refused with: ${overrun}`,
    'the parser copies into a Float32Array, and writing past the end of a typed array is a no-op — the tail is dropped without a word',
  );

  const multiBone = refusal(dirs, timelineMotion({
    duration: 1, loop: false, tracks: [],
    deform: [{ slot: 'bound', attachment: 'bound', keys: [{ t: 0 }, { t: 1, fromVertex: 2, vertices: [1, 1] }] }],
  }));
  say(
    'T13_fromVertex_on_a_multi_bone_vertex_is_refused_by_name',
    multiBone !== null && multiBone.includes('vertex 2 has 2 of them') && multiBone.includes('deform index 4'),
    multiBone === null ? 'the compile went through' : `refused with: ${multiBone}`,
    "a weighted vertex's world offset is a weighted sum of per-bone offsets in each bone's bind space, so one x, y for the vertex is not a thing the array can hold",
  );

  const unknownAttachment = refusal(dirs, timelineMotion({
    duration: 1, loop: false, tracks: [],
    deform: [{ slot: 'flat', attachment: 'flatt', keys: [{ t: 0 }, { t: 1, fromVertex: 0, vertices: [1, 1] }] }],
  }));
  say(
    'T14_an_unknown_attachment_is_refused_and_lists_the_ones_there_are',
    unknownAttachment !== null && unknownAttachment.includes('no attachment "flatt"') && unknownAttachment.includes('it has: flat'),
    unknownAttachment === null ? 'the compile went through' : `refused with: ${unknownAttachment}`,
    'the parser throws `Timeline attachment not found`, which names the attachment and not the ones that were there instead',
  );

  // ⭐ This probe used to assert the opposite — that an odd `offset` is refused —
  // and issue #576 flipped it on the same input. The refusal read an odd start as
  // a `fromVertex` typed into the wrong field, which it caught for exactly the
  // half of that mistake whose index happens to be odd: `offset: 4` meant as
  // vertex 4 was always accepted and always lands on vertex 2. What it did refuse
  // was every faithful transcription of a trimmed editor run, one of which is in
  // this repository's own example corpus (`spineboy-pro`'s `hoverboard-board`
  // starts at 1). So the probe is kept and its expectation is reversed: an odd
  // start compiles, and the emitted key carries the index that was written.
  // Captured, not mutated: the gate runs on the file the compiler wrote. An array
  // rather than a `let` because a `let` assigned inside a callback narrows to
  // `never` on every read after it (the defect `bun run typecheck` was turned on
  // for).
  const oddOffsetEmitted: Array<Record<string, unknown>> = [];
  const oddOffset = gateProbeOrRefusal(
    dirs,
    timelineMotion({
      duration: 1, loop: false, tracks: [], ...switchedOn,
      deform: [{ slot: 'flat', attachment: 'flat', keys: [{ t: 0 }, { t: 1, offset: 3, vertices: [1, 1] }] }],
    }),
    oddOffsetEmitted,
  );
  const oddOffsetKey = emittedDeformKey(oddOffsetEmitted[0], 'flat', 1);
  say(
    'T15_AN_ODD_DEFORM_OFFSET_IS_EMITTED_VERBATIM_RATHER_THAN_REFUSED',
    oddOffset.report?.failures.length === 0 && oddOffsetKey?.offset === 3 && JSON.stringify(oddOffsetKey?.vertices) === '[1,1]',
    oddOffset.refused !== null
      ? `refused with: ${oddOffset.refused}`
      : oddOffsetKey === undefined
        ? `no deform key was emitted; failures [${(oddOffset.report?.failures ?? []).map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`
        : `emitted offset ${JSON.stringify(oddOffsetKey.offset)}, vertices ${JSON.stringify(oddOffsetKey.vertices)}, ` +
          `${oddOffset.report?.failures.length ?? 0} gate failures`,
    'the runtime copies at a RAW index — `arrayCopy(run, 0, deform, offset, run.length)` — so an odd start is data the ' +
      'format holds and an editor writes, and a compiler that refuses it cannot state a file every Spine runtime plays',
  );

  // --- the gate's own mutants: A34 and A35 have to be reachable -------------
  const emptied = gateProbeArtifacts(
    dirs,
    everything,
    (skeleton) => {
      const animations = skeleton.animations as Record<string, Record<string, unknown>>;
      (animations.move.ik as Record<string, unknown[]>)['leg-ik'] = [];
    },
    'spine',
    // Two moved assertions fire on this break and no one document carries both
    // wrongnesses (issue #1025, cut 4c-5). A47's half: the runtime builds no
    // timeline for an empty key array, so nothing keys the constraint's mix —
    // the document with the timeline gone. A34's half is the empty array
    // itself, which the reader refuses by the animation's name.
    {
      byCode: {
        A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT: { forge: (doc) => void (docAnimationConstraints(doc, 'move').ik = docAnimationConstraints(doc, 'move').ik.filter((t) => (t as { name: string }).name !== 'leg-ik')) },
        A34_CONSTRAINT_TIMELINE_TARGETS: { forge: (doc) => void ((docAnimationConstraints(doc, 'move').ik as Array<{ name: string; keys: unknown[] }>).find((t) => t.name === 'leg-ik')!.keys = []) },
      },
    },
  );
  say(
    'T16_A34_fires_on_an_ik_timeline_with_no_keys',
    emptied.failures.some((f) => f.assertion === 'A34_CONSTRAINT_TIMELINE_TARGETS'),
    emptied.failures.find((f) => f.assertion === 'A34_CONSTRAINT_TIMELINE_TARGETS')?.detail ?? 'A34 accepted an empty key array',
    '`let keyMap = constraintMap[0]; if (!keyMap) continue;` — the timeline is skipped and nothing is said',
  );

  const renamed = gateProbeArtifacts(
    dirs,
    everything,
    (skeleton) => {
      const animations = skeleton.animations as Record<string, Record<string, unknown>>;
      const ik = animations.move.ik as Record<string, unknown>;
      ik['aim-shin'] = ik['leg-ik'];
      delete ik['leg-ik'];
    },
    'spine',
    // The same entry renamed in the document (issue #1025, cut 4c-5): the reader refuses an ik timeline naming a transform constraint, by the animation's name.
    { forge: (doc) => void ((docAnimationConstraints(doc, 'move').ik as Array<{ name: string }>).find((t) => t.name === 'leg-ik')!.name = 'aim-shin') },
  );
  say(
    'T17_A34_fires_when_a_timeline_names_a_constraint_of_the_wrong_type',
    renamed.failures.some((f) => f.assertion === 'A34_CONSTRAINT_TIMELINE_TARGETS'),
    renamed.failures.find((f) => f.assertion === 'A34_CONSTRAINT_TIMELINE_TARGETS')?.detail ?? 'A34 accepted an ik timeline aimed at a transform constraint',
    'the name resolves and the type does not, so the loader throws — A00 would say so, without saying which constraints there were',
  );

  const overflowed = gateProbeArtifacts(dirs, everything, (skeleton) => {
    const animations = skeleton.animations as Record<string, Record<string, unknown>>;
    const keys = deformKeysOf(animations.move, 'flat');
    keys[1].vertices = [1, 2, 3, 4, 5, 6, 7, 8];
  });
  say(
    'T18_A35_fires_on_a_run_that_overflows_the_deform_array',
    overflowed.failures.some((f) => f.assertion === 'A35_DEFORM_KEYS_FIT_THE_ATTACHMENT'),
    overflowed.failures.find((f) => f.assertion === 'A35_DEFORM_KEYS_FIT_THE_ATTACHMENT')?.detail ?? 'A35 accepted a run past the end',
    'Utils.arrayCopy into a Float32Array drops everything past the end, so the deform is applied to part of the mesh and looks nearly right',
  );

  // ⭐ The other direction, and it is the direction that cost a release: A35 used
  // to refuse an odd `offset` and an odd-length run as "misaligned pairs", which
  // is what a TRIMMED editor export looks like. `flat` is unweighted with 8
  // deform floats, so this is `spineboy-pro`'s `hoverboard-board` key in
  // miniature — `offset: 1` and 7 values, covering `1..8`, the whole array minus
  // a leading zero the editor trimmed off the delta run (issue #262).
  //
  // The mutant is checked for what it IS before it is checked for what A35 says,
  // because "no failure" is also what a rule that never ran looks like: the run
  // has to fit, and A35 has to be in `passed`.
  const trimmed = gateProbeArtifacts(dirs, everything, (skeleton) => {
    const animations = skeleton.animations as Record<string, Record<string, unknown>>;
    const key = deformKeysOf(animations.move, 'flat')[1];
    const run = key.vertices as number[];
    key.offset = 1;
    key.vertices = [...run, 0, 0, 0, 0, 0].slice(0, 7);
  });
  say(
    'T19_A35_ACCEPTS_A_TRIMMED_RUN_THAT_STARTS_AND_ENDS_MID_PAIR',
    trimmed.failures.every((f) => f.assertion !== 'A35_DEFORM_KEYS_FIT_THE_ATTACHMENT') &&
      trimmed.passed.includes('A35_DEFORM_KEYS_FIT_THE_ATTACHMENT'),
    trimmed.passed.includes('A35_DEFORM_KEYS_FIT_THE_ATTACHMENT')
      ? 'offset 1 with 7 of 8 floats: A35 ran and passed'
      : `A35 did not pass: [${trimmed.failures
          .filter((f) => f.assertion === 'A35_DEFORM_KEYS_FIT_THE_ATTACHMENT')
          .map((f) => f.detail)
          .join('; ')}]`,
    '`arrayCopy(run, 0, deform, offset, run.length)` copies at a RAW index and the `deform[i] += vertices[i]` after ' +
      'it walks the whole array — there is no pair arithmetic to be misaligned against, so a validity rule that ' +
      'demanded one told an agent to edit a file every Spine runtime plays',
  );

  // The overlap the removal above could have opened: a run from an ODD offset
  // that also runs past the end. The parity clause used to catch this one for the
  // wrong reason, so with it gone the fit clause has to be what stops it — one
  // float longer than T19's, which is the whole difference between the two.
  const trimmedTooLong = gateProbeArtifacts(dirs, everything, (skeleton) => {
    const animations = skeleton.animations as Record<string, Record<string, unknown>>;
    const key = deformKeysOf(animations.move, 'flat')[1];
    key.offset = 1;
    key.vertices = [1, 2, 3, 4, 5, 6, 7, 8];
  });
  // `exactly one` rather than `some`, and that is the tripwire half: a parity
  // clause put back would refuse this mutant a SECOND time, on a reason the
  // runtime does not have, and T19 alone would not see it happen here.
  const tooLong = trimmedTooLong.failures.filter((f) => f.assertion === 'A35_DEFORM_KEYS_FIT_THE_ATTACHMENT');
  say(
    'T19B_A35_STILL_FIRES_WHEN_A_TRIMMED_RUN_OVERRUNS_THE_ARRAY',
    tooLong.length === 1 && tooLong[0].detail.includes('1..9') && tooLong[0].detail.includes('8-long'),
    tooLong.length === 0
      ? 'A35 accepted a run from offset 1 that covers 1..9 of an 8-long array'
      : tooLong.map((f) => f.detail).join(' | '),
    'dropping the parity clauses must not drop the bound the runtime really has — the last float of this run is ' +
      'copied past the end of the Float32Array and vanishes, which is the silence A35 was built for',
  );

  // --- the compiler's side of the same clause (issue #576) -------------------
  //
  // T19 and T19B measure a trimmed run the gate is handed. These three measure
  // the one an AUTHOR writes, which is where the parity clause actually lived:
  // `A35` dropped it in #262 and `compileDeformTrack` kept it, so between those
  // two fixes rigc validated a construct it could not compile. The runtime reads
  // a run as a raw copy at a raw index — `SkeletonJson`'s deform branch does
  // `Utils.arrayCopy(verticesValue, 0, deform, start, verticesValue.length)` and
  // `SkeletonBinary` fills `for (let v = start; v < end; v++)` — so an ODD run
  // writes the x and y of one vertex and the x of the next, leaving that next y
  // at its setup value.
  const oddRunEmitted: Array<Record<string, unknown>> = [];
  const oddRun = gateProbeOrRefusal(
    dirs,
    timelineMotion({
      duration: 1, loop: false, tracks: [], ...switchedOn,
      // Three numbers at an even start: the card's own shape. The values are
      // exact in binary so that "byte for byte the spec's" is a comparison of
      // the emitted text and not of a rounding tolerance.
      deform: [{ slot: 'flat', attachment: 'flat', keys: [{ t: 0 }, { t: 1, offset: 2, vertices: [1.5, -2.25, 0.125] }] }],
    }),
    oddRunEmitted,
  );
  const oddRunKey = emittedDeformKey(oddRunEmitted[0], 'flat', 1);
  const oddRunA35 = oddRun.report?.passed.includes('A35_DEFORM_KEYS_FIT_THE_ATTACHMENT') ?? false;
  // The same run through rigc's own spelling of the start. `fromVertex` counts
  // VERTICES, and an odd run reaches one it does not cover — so the bound it
  // checks is `ceil(length / 2)`, and the half-reached vertex counts. Two
  // spellings of one start have to emit one file, which is also the only place
  // that rounding is visible.
  const byVertexEmitted: Array<Record<string, unknown>> = [];
  const byVertex = gateProbeOrRefusal(
    dirs,
    timelineMotion({
      duration: 1, loop: false, tracks: [], ...switchedOn,
      deform: [{ slot: 'flat', attachment: 'flat', keys: [{ t: 0 }, { t: 1, fromVertex: 1, vertices: [1.5, -2.25, 0.125] }] }],
    }),
    byVertexEmitted,
  );
  const byVertexKey = emittedDeformKey(byVertexEmitted[0], 'flat', 1);
  say(
    'T41_AN_ODD_LENGTH_DEFORM_RUN_THAT_FITS_COMPILES_AND_BOTH_SPELLINGS_OF_ITS_START_EMIT_ONE_FILE',
    oddRun.report?.failures.length === 0 &&
      oddRunA35 &&
      oddRunKey?.offset === 2 &&
      JSON.stringify(oddRunKey?.vertices) === '[1.5,-2.25,0.125]' &&
      byVertex.report?.failures.length === 0 &&
      JSON.stringify(byVertexKey) === JSON.stringify(oddRunKey),
    oddRun.refused !== null || byVertex.refused !== null
      ? `refused with: ${oddRun.refused ?? byVertex.refused}`
      : oddRunKey === undefined
        ? `no deform key was emitted; failures [${(oddRun.report?.failures ?? []).map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`
        : `emitted offset ${JSON.stringify(oddRunKey.offset)}, vertices ${JSON.stringify(oddRunKey.vertices)}; A35 ` +
          `${oddRunA35 ? 'ran and passed' : 'did NOT pass'}, ${oddRun.report?.failures.length ?? 0} gate failures; ` +
          `"fromVertex": 1 emitted ${JSON.stringify(byVertexKey)}`,
    'padding the run to an even length would be a different animation wherever the setup y it covers is non-zero, so ' +
      'there is no transcription of such a key that both compiles and plays what the file played',
  );

  // The bound that has to survive the removal, on the compiler's side of it: one
  // number more than T41's run ends at 9 in an 8-long array. The assertion names
  // the extent rather than the parity on purpose — before #576 this same input
  // was refused, and refused for the wrong reason, which is a red this control
  // can tell apart from a green.
  const oddRunTooLong = refusal(dirs, timelineMotion({
    duration: 1, loop: false, tracks: [],
    deform: [{ slot: 'flat', attachment: 'flat', keys: [{ t: 0 }, { t: 1, offset: 6, vertices: [1.5, -2.25, 0.125] }] }],
  }));
  say(
    'T42_AN_ODD_RUN_ONE_NUMBER_PAST_THE_END_IS_STILL_REFUSED_BY_EXTENT',
    oddRunTooLong !== null && oddRunTooLong.includes('ends at 9') && oddRunTooLong.includes('deform array is 8 long'),
    oddRunTooLong === null ? 'the compile went through' : `refused with: ${oddRunTooLong}`,
    'the refusal that is gone caught this one too, on a reason the runtime does not have; the reason it does have is ' +
      'that `arrayCopy` into a `Float32Array` drops the ninth number without a word',
  );

  // The corpus shape, posed: `spineboy-pro`'s `hoverboard-board` keys `offset: 1`
  // with 147 of 148 floats — odd at BOTH ends, covering the whole array minus the
  // leading zero the editor trimmed. `flat` is 8 floats, so 7 from index 1 is
  // that key's shape on this array — every number but the leading one — and it is
  // measured through spine-core rather than read off the JSON: the claim is about
  // what plays.
  const trimmedRun = [1, 2, 3, 4, 5, 6, 7];
  const trimmedMotion = timelineMotion({
    duration: 1, loop: false, tracks: [],
    deform: [{ slot: 'flat', attachment: 'flat', keys: [{ t: 0 }, { t: 1, offset: 1, vertices: trimmedRun }] }],
  });
  const trimmedPoses: number[][] = [];
  const trimmedRefused = refusal(dirs, trimmedMotion);
  if (trimmedRefused === null) {
    const trimmedData = timelinePosable(dirs, trimmedMotion).data;
    for (const sample of [0, 4]) {
      trimmedPoses.push(Array.from(poseAtSample(trimmedData, 'move', 4, sample).slots.find((s) => s.data.name === 'flat')!.pose.deform));
    }
  }
  const [trimmedSetup, trimmedPosed] = trimmedPoses;
  say(
    'T43_A_RUN_ODD_AT_BOTH_ENDS_LANDS_WHERE_THE_RAW_COPY_PUTS_IT_AND_LEAVES_THE_REST_AT_SETUP',
    trimmedPosed?.length === 8 &&
      trimmedSetup?.length === 8 &&
      near(trimmedPosed[0] - trimmedSetup[0], 0, 1e-3) &&
      trimmedRun.every((n, i) => near(trimmedPosed[i + 1] - trimmedSetup[i + 1], n, 1e-3)),
    trimmedRefused !== null
      ? `refused with: ${trimmedRefused}`
      : `posed deform − setup = [${trimmedPosed.map((n, i) => (n - trimmedSetup[i]).toFixed(3)).join(', ')}], written run ` +
        `[${trimmedRun.join(', ')}] from index 1`,
    'index 0 is the leading number an editor trims off a delta run and index 7 is a lone x — if either moved, the ' +
      'compiler had aligned the run to something, and nothing in the parser is aligned to anything',
  );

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

  // --- a physics `strength` key of 0 (issue #727) ---------------------------
  //
  // `strength` carried the setup rule on its keys, so a motion spec releasing a
  // constraint for a stretch — key 0, key the tuning value back — was refused
  // with a sentence about the SETUP case: *"at 0 nothing pulls the offset back
  // and it drifts"*. That sentence is true of a constraint tuned to 0, which is
  // `A23`'s business and still is; it is not true of a key, and the four cases
  // below are the measurement that says so rather than the assertion.
  //
  // 📏 The decision was made on a second fixture and is held on this one. On
  // `overlay_probe`, 60 fps from `Physics.reset`: with no wind or gravity the
  // released offset coasts to a LIMIT — a 0.5 s release and a 2.0 s release end
  // 0.95 % apart — and the restoring key takes it from 5.5063 back under 0.01 in
  // 54 steps; with `gravity -40` acting it travels at terminal velocity for as
  // long as the key holds (178 units over 0.5 s, 843 over 2.0 s) and the
  // restoring key still returns it to the never-released run's own equilibrium,
  // 39.999969 against 40.000000, in 13 steps. No NaN in any of it. `T89` asks
  // the same two questions of the rig below and prints ITS figures, which are
  // different numbers and the same shape — a fixture's displacement is not a
  // law, so nothing here is compared against a number typed from that run.
  //
  // The contrast is `mass`, and it is why the widening is one row and not a
  // family: a keyed `mass` of 0 is NaN from the first sub-step and still NaN
  // after the restoring key, which is a state no later key can undo. A keyed
  // `damping` of 2 was still at 6.9e4 two seconds after being restored, so it
  // stays refused as well — `T89` holds the `mass` half, and `T83`/`T84` hold
  // both of them as refusals.
  const SPAN_START = 0.5;
  /** One animation: displace the bone once, then key `property` for a span and key it back. */
  const spanMotion = (
    property: string,
    spanValue: number,
    restored: number,
    spanEnd: number,
    duration: number,
  ): Record<string, unknown> => ({
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: {},
    animations: {
      jig: {
        duration,
        loop: false,
        tracks: [
          // The offset the restoring force has to act on: the constraint hangs
          // off `tip`, so moving `block` is what feeds `xOffset` at all. Still
          // from 0.3 s, which puts the whole span below in the constraint's own
          // arithmetic rather than in the bone's.
          {
            bone: 'block',
            property: 'translate',
            keys: [{ t: 0, v: [0, 0] }, { t: 0.2, v: [40, 30] }, { t: 0.3, v: [0, 0] }, { t: duration, v: [0, 0] }],
          },
          { physics: 'jiggle', property: 'reset', keys: [{ t: 0, v: null }] },
          {
            physics: 'jiggle',
            property,
            keys: [
              { t: 0, v: [restored], ease: 'stepped' },
              { t: SPAN_START, v: [spanValue], ease: 'stepped' },
              { t: spanEnd, v: [restored], ease: 'stepped' },
              { t: duration, v: [restored] },
            ],
          },
        ],
      },
    },
  });

  /**
   * Compile one of those, optionally planting a value the compiler refuses, and
   * load it.
   *
   * ⚠️ A refusal comes back as a string rather than being thrown, for
   * `gateProbeOrRefusal`'s reason one step further on: the specs below are what
   * a re-narrowed bound would refuse, and a throw here would take the suite down
   * at the first of them instead of printing four red lines. Measured on the
   * branch point, where the compile IS refused: the exception aborted the run
   * mid-suite and `T89` never printed at all.
   */
  const spanPosable = (
    motion: Record<string, unknown>,
    plant: ((skeleton: Record<string, unknown>) => void) | null,
  ): { data: SkeletonData | null; refused: string | null } => {
    const motionPath = join(physicsDirs.dir, 'span.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
    try {
      const built = compile({
        rigPath: physicsDirs.rigPath,
        motionPath,
        outDir: physicsDirs.outDir,
        imagesDir: physicsDirs.dir,
      });
      if (plant === null) return { data: posableFromText(built.skeletonText, built.atlasText, physicsDirs.outDir).data, refused: null };
      const skeleton = JSON.parse(built.skeletonText) as Record<string, unknown>;
      plant(skeleton);
      return { data: posableFromText(`${JSON.stringify(skeleton, null, 2)}\n`, built.atlasText, physicsDirs.outDir).data, refused: null };
    } catch (err) {
      return { data: null, refused: err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}` };
    }
  };

  /**
   * Set the SPAN key of one physics timeline in an emitted skeleton, and report
   * how many keys it hit — a plant that matched nothing would otherwise pose the
   * legal value and read as a pass.
   */
  const plantSpanKey = (skeleton: Record<string, unknown>, property: string, value: number): number => {
    const animations = skeleton.animations as Record<string, Record<string, unknown>>;
    const timelines = (animations.jig.physics as Record<string, Record<string, Array<Record<string, unknown>>>>).jiggle;
    let planted = 0;
    for (const key of timelines[property] ?? []) {
      if (key.time !== SPAN_START) continue;
      key.value = value;
      planted += 1;
    }
    return planted;
  };

  /** The constraint's own state per step, walked the way a player walks it. */
  const spanWalk = (posed: { data: SkeletonData | null }, steps: number): Array<{ strength: number; x: number; y: number }> => {
    const data = posed.data;
    if (data === null) return [];
    const skeleton = new Skeleton(data);
    const state = new AnimationState(new AnimationStateData(data));
    state.setAnimation(0, 'jig', false);
    skeleton.setupPose();
    const step = 1 / 60;
    const out: Array<{ strength: number; x: number; y: number }> = [];
    for (let i = 0; i <= steps; i++) {
      if (i === 0) {
        state.apply(skeleton);
        skeleton.update(0);
        skeleton.updateWorldTransform(Physics.reset);
      } else {
        state.update(step);
        state.apply(skeleton);
        skeleton.update(step);
        skeleton.updateWorldTransform(Physics.update);
      }
      const constraint = skeleton.findConstraint('jiggle', PhysicsConstraint)!;
      out.push({ strength: constraint.pose.strength, x: constraint.xOffset, y: constraint.yOffset });
    }
    return out;
  };

  const released = spanMotion('strength', 0, 100, 1, 3);
  const releasedGate = gateProbeOrRefusal(physicsDirs, released, []);
  const releasedPosed = spanPosable(released, null);
  const posedAt = (sample: number): number =>
    releasedPosed.data === null ? NaN : poseAtSample(releasedPosed.data, 'jig', 60, sample).findConstraint('jiggle', PhysicsConstraint)!.pose.strength;
  // Non-vacuity, and it needs no mutation of the tree: the row with its
  // pre-#727 `keyOk` put back is an object, and the same value through
  // `physicsKeyRefusal` is what the compiler used to say about this very key.
  const strengthRule = physicsRuleFor('strength');
  const underTheOldRule =
    strengthRule === undefined ? 'no strength rule at all' : physicsKeyRefusal({ ...strengthRule, keyOk: null, statesKeyed: strengthRule.states }, 0);
  say(
    'T86_A_PHYSICS_STRENGTH_KEY_OF_ZERO_BUILDS_AND_THE_RUNTIME_POSES_ZERO_FOR_THE_SPAN',
    releasedGate.refused === null &&
      releasedGate.report?.failures.length === 0 &&
      (releasedGate.report?.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE') ?? false) &&
      posedAt(0) === 100 &&
      posedAt(42) === 0 &&
      posedAt(90) === 100 &&
      typeof underTheOldRule === 'string' &&
      underTheOldRule.includes('must be > 0'),
    releasedGate.refused !== null
      ? `refused with: ${releasedGate.refused}`
      : `compiled with ${releasedGate.report?.failures.length ?? 0} gate failure(s), A23 ` +
        `${releasedGate.report?.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE') ? 'passed' : 'did NOT pass'}; posed strength ` +
        `${posedAt(0)} at 0.0s, ${posedAt(42)} inside the span, ${posedAt(90)} after the ` +
        `restoring key; the same key under the pre-#727 rule: ${String(underTheOldRule)}`,
    'the release is what the runtime plays, so the tool refusing it was refusing an animation rather than a defect. ' +
      'The last clause is what keeps this case from being vacuous: with `keyOk` back at `null` the very same value is ' +
      'refused, so a green here is the widening and not a spec the compiler was always going to take',
  );

  // The two arms on ONE number. The compiler never sees the setup case — a rig
  // states it and no `bounds` row applies — and `A23` never sees a spec, so a
  // reader who knows only one of them cannot tell which owns `strength: 0`.
  // The FIRST key only (issue #1422): until then this planted 0 on both of the
  // animation's keys, which is strength held at 0 for as long as the animation
  // plays — what A23 now refuses (`M105`). The claim here is #727's, a key of 0
  // for a span with a later key to pull the offset back, so the later key keeps
  // its value above 0.
  const plantedZero = plantPhysicsKey('strength', 0, false, true);
  const setupZeroDirs = writeProbeRig({
    ...PHYSICS_TIMELINE_RIG,
    constraints: [{ ...PHYSICS_TIMELINE_RIG.constraints[0], strength: 0 }],
  });
  const setupZeroMotion = { spec: 'rigc-motion/1', archetype: 'static_probe', cut: 'static_probe', easings: {}, animations: {} };
  const setupZeroGate = gateProbeOrRefusal(setupZeroDirs, setupZeroMotion, []);
  const setupZeroSays = (setupZeroGate.report?.failures ?? [])
    .filter((f) => f.assertion === 'A23_PHYSICS_CONSTRAINT_EFFECTIVE')
    .map((f) => f.detail);
  say(
    'T87_A_STRENGTH_OF_ZERO_IS_ACCEPTED_AS_A_KEY_AND_STILL_REFUSED_AS_A_SETUP_POSE',
    plantedZero.failures.length === 0 &&
      plantedZero.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE') &&
      setupZeroGate.refused === null &&
      setupZeroSays.length === 1 &&
      setupZeroSays[0].includes('physics "jiggle" has strength 0') &&
      setupZeroSays[0].includes('nothing pulls it back'),
    `planted into a file rigc did not write, a strength key of 0 draws ${plantedZero.failures.length} gate failure(s) and A23 ` +
      `${plantedZero.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE') ? 'passes' : 'does NOT pass'}; the same number as the ` +
      `constraint's own tuning ${setupZeroGate.refused === null ? 'compiles' : `is refused at compile: ${setupZeroGate.refused}`} and ` +
      `draws ${setupZeroSays.length} A23 failure(s)${setupZeroSays.length === 0 ? '' : ` — ${setupZeroSays.join('; ')}`}`,
    'the asymmetry has to be visible from both sides or it reads as an inconsistency. A setup pose says what the ' +
      'constraint IS and a key says what it is doing for a stretch, which is the same division `mix` has carried since ' +
      '#610 — and the setup arm keeps its own sentence, because "nothing pulls it back" is what happens to a rig tuned ' +
      'that way and says nothing useful about a span an author keyed on purpose',
  );

  // What the new sentence claims about a NEGATIVE, measured rather than asserted.
  const amplified = spanMotion('strength', -100, 100, 1, 3);
  // The spec above is the one the COMPILER refuses, so the walk cannot be built
  // from it: the negative is planted into the emitted file of the legal spec
  // beside it, which is the only way a value the tool refuses reaches a runtime.
  let amplifiedPlanted = 0;
  const holding = spanMotion('strength', 100, 100, 1, 3);
  const amplifiedWalk = spanWalk(
    spanPosable(holding, (skeleton) => {
      amplifiedPlanted = plantSpanKey(skeleton, 'strength', -100);
    }),
    180,
  );
  const holdingWalk = spanWalk(spanPosable(holding, null), 180);
  const releasedWalk = spanWalk(releasedPosed, 180);
  const biggest = (walk: Array<{ x: number; y: number }>, from: number, to: number): number =>
    walk.slice(from, to).reduce((m, s) => Math.max(m, Math.abs(s.x)), 0);
  const spanFrom = Math.round(SPAN_START * 60);
  const heldPeak = biggest(holdingWalk, spanFrom, 60);
  const releasedPeak = biggest(releasedWalk, spanFrom, 60);
  const amplifiedPeak = biggest(amplifiedWalk, spanFrom, 60);
  const negativeRefusal = refusal(physicsDirs, amplified);
  // One threshold, used in both directions, so the case cannot be satisfied by
  // a fixture that simply swings wider: the negative has to clear it and the
  // release has to stay inside it.
  const RUNAWAY = 5;
  say(
    'T88_A_NEGATIVE_STRENGTH_KEY_IS_REFUSED_BY_NAME_AND_THE_SENTENCE_IS_WHAT_THE_RUNTIME_DOES_WITH_IT',
    negativeRefusal !== null &&
      negativeRefusal.includes('strength key at t=0.5 is -100') &&
      negativeRefusal.includes('must be >= 0') &&
      amplifiedPlanted === 1 &&
      Number.isFinite(amplifiedPeak) &&
      amplifiedPeak > RUNAWAY * releasedPeak &&
      releasedPeak < RUNAWAY * heldPeak,
    negativeRefusal === null
      ? 'a keyed strength of -100 COMPILED'
      : `refused with: ${negativeRefusal}. With ${amplifiedPlanted} planted key walked through the runtime, the offset over ` +
        `the span peaks at ${amplifiedPeak.toFixed(4)} against ${releasedPeak.toFixed(4)} for the same span released at 0 and ` +
        `${heldPeak.toFixed(4)} for the same span holding 100 — ${(amplifiedPeak / releasedPeak).toFixed(2)}x and ` +
        `${(releasedPeak / heldPeak).toFixed(2)}x, against a ${RUNAWAY}x line`,
    'the message says a negative strength is added to the offset instead of taken out of it, and a message stating a ' +
      'mechanism nobody measured is the shape this repository has already paid for. The two peers are what make the ' +
      'figure mean anything: the same rig, the same span, one holding and one released, so what the ratio reports is ' +
      'the sign of the number and not the fixture',
  );

  // The transient the widening rests on, and the neighbour that has no such
  // property — held here so a runtime bump that changes either goes red.
  const longRelease = spanPosable(spanMotion('strength', 0, 100, 2.5, 4), null);
  const longWalk = spanWalk(longRelease, 240);
  const shortHold = releasedWalk[Math.round(1 * 60)]?.x ?? NaN;
  const longHold = longWalk[Math.round(2.5 * 60)]?.x ?? NaN;
  const moved = Math.abs(shortHold - (releasedWalk[spanFrom]?.x ?? NaN));
  const coasts = Math.abs(longHold - shortHold) < moved / 10;
  const backUnder = releasedWalk.slice(60).findIndex((s) => Math.abs(s.x) < Math.abs(shortHold) / 100 && Math.abs(s.y) < Math.abs(shortHold) / 100);
  const finite = (walk: Array<{ x: number; y: number }>): boolean => walk.length > 0 && walk.every((s) => Number.isFinite(s.x) && Number.isFinite(s.y));
  let massPlanted = 0;
  const massWalk = spanWalk(
    spanPosable(spanMotion('mass', 1, 1, 1, 3), (skeleton) => {
      massPlanted = plantSpanKey(skeleton, 'mass', 0);
    }),
    180,
  );
  // A walk that never happened is not a walk whose last step is non-finite, so
  // the length is asked first: an empty array would otherwise read as the NaN
  // this clause is looking for.
  const massNaNAtEnd = massWalk.length > 0 && !Number.isFinite(massWalk[massWalk.length - 1].x);
  say(
    'T89_A_RELEASED_SPAN_COASTS_TO_A_LIMIT_AND_THE_RESTORING_KEY_UNDOES_IT_WHERE_A_KEYED_MASS_OF_ZERO_IS_NOT_UNDONE',
    finite(releasedWalk) && finite(longWalk) && coasts && backUnder >= 0 && massPlanted === 1 && massNaNAtEnd,
    releasedWalk.length === 0 || longWalk.length === 0
      ? `nothing was walked — the compile was refused with: ${releasedPosed.refused ?? longRelease.refused}`
      : `released for 0.5 s the offset ends the span at ${shortHold.toFixed(4)} and released for 2.0 s at ` +
        `${longHold.toFixed(4)} — ${((Math.abs(longHold - shortHold) / moved) * 100).toFixed(2)}% of the ${moved.toFixed(4)} it ` +
        `moved inside the short span, so it coasts to a limit rather than running away; the restoring key brings it back ` +
        `under 1% of that in ${backUnder < 0 ? 'NEVER' : `${backUnder} step(s)`}; no non-finite value in either walk. The ` +
        `neighbour: ${massPlanted} planted mass key of 0 leaves the offset ${massNaNAtEnd ? 'non-finite at the last step, after the restoring key' : `FINITE at the last step (${massWalk[massWalk.length - 1].x})`}`,
    'this is the whole argument for the widening, so it is the thing to hold: a released span is bounded and the next ' +
      'key undoes it. ⚠️ The clauses are relative — a longer hold against the short one, the return against the offset ' +
      'it started from — because a threshold in units would be this fixture\'s displacement written down as a law. The ' +
      '`mass` half is the falsifier: if a keyed 0 were judged by "the runtime accepts the number" rather than by what ' +
      'the next key can undo, `mass` would be widened too, and its NaN outlives every key after it',
  );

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

  // --- muted at rest and keyed to 0 only, on a path and a slider (issue #752)
  //
  // `A36` and `A37` asked whether a `mix` key array was non-empty, so a
  // timeline keying 0 only rescued a constraint it leaves exactly as muted as
  // no timeline does. They now read what `A23` reads — the values a key poses,
  // through the loaded timeline — and the rigs below differ in one track each.
  // Every clause compares one run of this suite against another, so no
  // measured number is typed: `LIFT` is the handle this fixture chose, and the
  // verdicts read equality or inequality of two poses, never a figure.
  const mutedPathDirs = writeProbeRig({
    ...PATH_RIG,
    constraints: PATH_RIG.constraints.map((constraint) =>
      constraint.type === 'path'
        ? { ...constraint, mixRotate: 0, mixX: 0, mixY: 0 }
        : constraint.type === 'slider'
          ? { ...constraint, mix: 0 }
          : constraint,
    ),
  });
  const pathMixTrack = (values: number[]): Record<string, unknown> => ({
    path: 'ride',
    property: 'mix',
    keys: [{ t: 0, v: values }, { t: 1, v: values }],
  });
  const sliderMixTrack = (value: number): Record<string, unknown> => ({
    slider: 'dial',
    property: 'mix',
    keys: [{ t: 0, v: [value] }, { t: 1, v: [value] }],
  });
  /** `PATH_MOVE` with whatever mix tracks the caller adds. */
  const keyedMove = (extra: Array<Record<string, unknown>>): Record<string, unknown> =>
    pathMotion({ ...PATH_MOVE, tracks: [...PATH_MOVE.tracks, ...extra] });
  /** Compile, let `edit` change the emitted skeleton, and load what it left. */
  const editedPosable = (
    probe: ProbeDirs,
    motion: Record<string, unknown>,
    edit: (skeleton: Record<string, unknown>) => void,
  ): SkeletonData => {
    const motionPath = join(probe.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
    const built = compile({ rigPath: probe.rigPath, motionPath, outDir: probe.outDir, imagesDir: probe.dir });
    const skeleton = JSON.parse(built.skeletonText) as Record<string, unknown>;
    edit(skeleton);
    return posableFromText(`${JSON.stringify(skeleton, null, 2)}\n`, built.atlasText, probe.outDir).data;
  };
  /** Every bone's applied world transform at every sample of `move`, as one flat series. */
  const moveSeries = (posed: SkeletonData): number[] =>
    [1, 2, 3, 4].flatMap((sample) =>
      poseAtSample(posed, 'move', 4, sample).bones.flatMap((bone) => {
        const p = bone.appliedPose;
        return [p.a, p.b, p.c, p.d, p.worldX, p.worldY];
      }),
    );
  const sameSeries = (a: number[], b: number[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
  const detailsOf = (report: ReturnType<typeof validate>, assertion: string): string[] =>
    report.failures.filter((f) => f.assertion === assertion).map((f) => f.detail);
  const saysBothHalves = (detail: string, subject: string): boolean =>
    detail.includes(subject) && detail.includes('keys its mix above 0') && detail.includes('key its mix above 0 in an animation');

  const noMixTimeline = keyedMove([]);
  const keyedToZero = keyedMove([pathMixTrack([0, 0, 0]), sliderMixTrack(0)]);
  const zeroGate = gateProbe(mutedPathDirs, keyedToZero);
  const bareGate = gateProbe(mutedPathDirs, noMixTimeline);
  const liveGate = gateProbe(writeProbeRig(PATH_RIG), pathMotion(PATH_MOVE));
  const zeroSeries = moveSeries(timelinePosable(mutedPathDirs, keyedToZero).data);
  const bareSeries = moveSeries(timelinePosable(mutedPathDirs, noMixTimeline).data);
  const zeroProbes = [
    ...(['A36_PATH_CONSTRAINT_EFFECTIVE', 'A37_SLIDER_CONSTRAINT_EFFECTIVE'] as const).flatMap((assertion) => {
      const zero = detailsOf(zeroGate, assertion);
      const bare = detailsOf(bareGate, assertion);
      const subject = assertion.startsWith('A36') ? 'path constraint "ride"' : 'slider "dial"';
      return [
        ...(zero.length === 1 ? [] : [`${assertion}: the rig keyed to 0 only drew ${zero.length} failure(s), not one`]),
        ...(bare.length === 1 ? [] : [`${assertion}: the rig with no mix timeline drew ${bare.length} failure(s), not one`]),
        ...[...zero, ...bare].flatMap((detail) => (saysBothHalves(detail, subject) ? [] : [`${assertion} names only one half: ${detail}`])),
        ...(liveGate.passed.includes(assertion) ? [] : [`${assertion} did not pass on the rig that rests live`]),
      ];
    }),
    ...(sameSeries(zeroSeries, bareSeries) ? [] : ['the rig keyed to 0 only does not pose exactly where the rig with no mix timeline does']),
  ];
  const zeroHeld = zeroProbes.length === 0 && zeroSeries.length > 0;
  say(
    'T98_A_PATH_OR_SLIDER_MUTED_AT_REST_AND_KEYED_TO_ZERO_ONLY_IS_REFUSED_BY_NAME_AND_POSES_EXACTLY_WHERE_NO_TIMELINE_DOES',
    zeroHeld,
    probeDetail(
      zeroHeld,
      zeroProbes,
      `muted at rest, a path constraint and a slider keyed to 0 only pose every bone at every sample exactly where the ` +
        `same rig with no mix timeline does (${zeroSeries.length} readings, all equal), and both rigs are refused once ` +
        `per assertion with both halves — "${detailsOf(zeroGate, 'A36_PATH_CONSTRAINT_EFFECTIVE')[0] ?? '(none)'}"; ` +
        `"${detailsOf(zeroGate, 'A37_SLIDER_CONSTRAINT_EFFECTIVE')[0] ?? '(none)'}" — while the rig that rests live passes both`,
      (count) => `${count} clause(s) of the keyed-to-0 pair did not hold:`,
    ),
    'a timeline that keys 0 only leaves the constraint exactly as muted as no timeline does, and the pose equality ' +
      'is what makes that a fact about the runtime rather than about this rule: the two rigs are one rig to spine-core, ' +
      'to the last bit, so they have to be one verdict. Taking any key array as the rescue passed the first and ' +
      'refused the second',
  );

  // The rescue, read the way the runtime reads it: any channel, and every value
  // a key POSES — a Bezier between two keys of 0 whose handles lie above 0 is a
  // curve the runtime interpolates through, and the flat twin is not.
  const oneChannel = keyedMove([pathMixTrack([0, 1, 0]), sliderMixTrack(1)]);
  const oneChannelGate = gateProbe(mutedPathDirs, oneChannel);
  const oneChannelSeries = moveSeries(timelinePosable(mutedPathDirs, oneChannel).data);
  const LIFT = 0.8;
  const lift = (skeleton: Record<string, unknown>): void => {
    const move = (skeleton.animations as Record<string, Record<string, Record<string, Record<string, Array<Record<string, unknown>>>>>>).move;
    move.path.ride.mix[0].curve = [0.25, LIFT, 0.75, LIFT, 0.25, LIFT, 0.75, LIFT, 0.25, LIFT, 0.75, LIFT];
    move.slider.dial.mix[0].curve = [0.25, LIFT, 0.75, LIFT];
  };
  const liftedGate = gateProbeArtifacts(mutedPathDirs, keyedToZero, lift);
  const liftedSeries = moveSeries(editedPosable(mutedPathDirs, keyedToZero, lift));
  const liftPhysics = (skeleton: Record<string, unknown>): void => {
    mixKeysOf(skeleton)[0].curve = [0.25, LIFT, 0.75, LIFT];
  };
  const physicsFlat = swung([physicsTrack('mix', [0, 0])]);
  const physicsFlatGate = gateProbeArtifacts(mutedDirs, physicsFlat, () => {});
  const physicsLiftedGate = gateProbeArtifacts(mutedDirs, physicsFlat, liftPhysics);
  const physicsLiftedTip = swungTip(editedPosable(mutedDirs, physicsFlat, liftPhysics));
  const physicsFlatTip = swungTip(timelinePosable(mutedDirs, physicsFlat).data);
  const refusedWith = (report: ReturnType<typeof validate>): string => report.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ');
  const rescueProbes = [
    ...(oneChannelGate.failures.length === 0 ? [] : [`one channel keyed above 0 is refused: ${refusedWith(oneChannelGate)}`]),
    ...(sameSeries(oneChannelSeries, bareSeries) ? ['one channel keyed above 0 poses exactly where no timeline does, so this rig proves nothing'] : []),
    ...(liftedGate.failures.length === 0 ? [] : [`the lifted curve between two keys of 0 is refused: ${refusedWith(liftedGate)}`]),
    ...(sameSeries(liftedSeries, zeroSeries) ? ['the lifted curve poses exactly where the flat pair does, so the plant reached nothing'] : []),
    ...(mutedRefusal(physicsFlatGate).length === 1 ? [] : [`A23 drew ${mutedRefusal(physicsFlatGate).length} failure(s) on the flat physics pair, not one`]),
    ...(physicsLiftedGate.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE') ? [] : [`A23 refuses the lifted physics pair: ${mutedRefusal(physicsLiftedGate).join('; ')}`]),
    ...(physicsLiftedTip.every((row, i) => row.at === physicsFlatTip[i]?.at) ? ['the lifted physics pair poses its bone exactly where the flat pair does'] : []),
  ];
  const rescueHeld = rescueProbes.length === 0;
  say(
    'T99_A_KEY_POSING_ANY_MIX_CHANNEL_ABOVE_ZERO_IS_THE_RESCUE_ON_ONE_CHANNEL_AND_BETWEEN_TWO_KEYS_OF_ZERO_ON_EVERY_KIND',
    rescueHeld,
    probeDetail(
      rescueHeld,
      rescueProbes,
      'a path keyed above 0 on mixX alone and a slider keyed above 0 gate green and pose away from the rig with no ' +
        'timeline; the same two keys of 0 with a Bezier whose handles lie above 0 gate green on the path, the slider ' +
        'and a physics constraint and pose away from the flat pair, while the flat physics pair is refused once by A23',
      (count) => `${count} clause(s) of the rescue did not hold:`,
    ),
    'the rescue is a value the RUNTIME poses, so it is read where the runtime keeps it: one channel of three is ' +
      "enough because `PathConstraint.update` returns only when all three are 0, and a curve's samples count because " +
      '`getBezierValue` interpolates through them rather than between the keys. The physics row is `A23` on the same ' +
      'helper — until #752 it read the keys alone and refused the lifted pair, a rig whose constraint moves its bone',
  );

  // --- A23's setup sentence for `strength`, two arms off one row (issue #748)
  //
  // "nothing pulls it back" was said of every setup strength outside the
  // bound, and it is true of 0 only. The two arms live on the row, the key's
  // sentence quotes the negative one from the same object, and the runtime is
  // asked what a negative setup value does rather than told.
  const strengthRow = physicsRuleFor('strength');
  const negativeStrength = physicsRefused.find(([property]) => property === 'strength')?.[1] ?? NaN;
  const restingAt = (strength: number): ProbeDirs =>
    writeProbeRig({
      ...PHYSICS_TIMELINE_RIG,
      constraints: PHYSICS_TIMELINE_RIG.constraints.map((constraint) => ({ ...constraint, strength })),
    });
  const noAnimations = { spec: 'rigc-motion/1', archetype: 'static_probe', cut: 'static_probe', easings: {}, animations: {} };
  const setupSays = (strength: number): string[] => mutedRefusal(gateProbe(restingAt(strength), noAnimations));
  const negativeSays = setupSays(negativeStrength);
  const zeroSays = setupSays(0);
  /** The clauses the two setup sentences have to meet — applied to the gate, and to a row with its arms collapsed. */
  const armProbes = (negative: string, zero: string): string[] => [
    ...(negative.includes('pushed away') ? [] : [`the negative setup sentence does not say "pushed away": ${negative}`]),
    ...(negative.includes('nothing pulls it back') ? [`the negative setup sentence says what 0 does: ${negative}`] : []),
    ...(zero.includes('nothing pulls it back') ? [] : [`the zero setup sentence does not say "nothing pulls it back": ${zero}`]),
    ...(zero.includes('pushed away') ? [`the zero setup sentence says what a negative does: ${zero}`] : []),
  ];
  const arms = strengthRow?.outside ?? [];
  const negativeArm = arms.find((arm) => arm.when(negativeStrength));
  const zeroArm = arms.find((arm) => arm.when(0));
  const keySays = strengthRow === undefined ? null : physicsKeyRefusal(strengthRow, negativeStrength);
  // The walk: the probe displaced once, as `spanMotion` does, with nothing else
  // moving — its span keys `inertia` at the value it already rests at — so from
  // 0.3 s on the offset is the setup value's own arithmetic.
  const displacedOnce = spanMotion('inertia', PHYSICS_TIMELINE_RIG.constraints[0].inertia, PHYSICS_TIMELINE_RIG.constraints[0].inertia, 1, 2);
  const offsetsAt = (strength: number): Array<{ x: number }> => {
    const probe = restingAt(strength);
    const motionPath = join(probe.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(displacedOnce, null, 2)}\n`);
    const built = compile({ rigPath: probe.rigPath, motionPath, outDir: probe.outDir, imagesDir: probe.dir });
    return spanWalk({ data: posableFromText(built.skeletonText, built.atlasText, probe.outDir).data }, 60);
  };
  const settleFrom = Math.round(0.3 * 60);
  const pushedWalk = offsetsAt(negativeStrength).slice(settleFrom);
  const pulledWalk = offsetsAt(PHYSICS_TIMELINE_RIG.constraints[0].strength).slice(settleFrom);
  const signChanges = (walk: Array<{ x: number }>): number =>
    walk.filter((s, i) => i > 0 && Math.sign(s.x) !== Math.sign(walk[i - 1].x)).length;
  // Never smaller than the step before, and larger at the end than at the
  // start: a player step can land short of a whole physics step and integrate
  // nothing, so "strictly larger on every step" would be a claim about the
  // sampler rather than about the sign.
  const grows = (walk: Array<{ x: number }>): boolean =>
    walk.length > 1 &&
    walk.every((s, i) => i === 0 || Math.abs(s.x) >= Math.abs(walk[i - 1].x)) &&
    Math.abs(walk[walk.length - 1].x) > Math.abs(walk[0].x);
  const collapsed =
    strengthRow === undefined || zeroArm === undefined
      ? null
      : { ...strengthRow, outside: [{ when: (v: number) => v <= 0, says: zeroArm.says }] };
  const collapsedProbes =
    collapsed === null ? ['no zero arm to collapse onto'] : armProbes(physicsOutsideSays(collapsed, negativeStrength), physicsOutsideSays(collapsed, 0));
  const sentenceProbes = [
    ...(negativeSays.length === 1 && zeroSays.length === 1 ? [] : [`A23 drew ${negativeSays.length} and ${zeroSays.length} failure(s), not one each`]),
    ...armProbes(negativeSays[0] ?? '', zeroSays[0] ?? ''),
    ...(negativeArm !== undefined && negativeSays[0]?.endsWith(negativeArm.says) ? [] : ['the negative setup sentence is not the arm the row carries for it']),
    ...(zeroArm !== undefined && zeroSays[0]?.endsWith(zeroArm.says) ? [] : ['the zero setup sentence is not the arm the row carries for it']),
    ...(negativeArm !== undefined && keySays?.includes(negativeArm.says) ? [] : [`the key's refusal of ${negativeStrength} does not quote the same arm: ${keySays}`]),
    ...(grows(pushedWalk) && signChanges(pushedWalk) === 0 ? [] : [`resting at ${negativeStrength} the offset does not grow away (sign changes ${signChanges(pushedWalk)})`]),
    ...(signChanges(pulledWalk) > 0 ? [] : ['the rig resting at its own strength never swings back through 0, so the walk shows nothing']),
    ...(collapsedProbes.length > 0 ? [] : ['a row whose two arms are collapsed into one sentence meets every clause above, so they check nothing']),
  ];
  const sentencesHeld = sentenceProbes.length === 0 && pushedWalk.length > 1;
  say(
    'T100_A23_SAYS_PUSHED_AWAY_OF_A_NEGATIVE_SETUP_STRENGTH_AND_NOTHING_PULLS_IT_BACK_OF_ZERO_BOTH_OFF_THE_ROW_THE_KEY_QUOTES',
    sentencesHeld,
    probeDetail(
      sentencesHeld,
      sentenceProbes,
      `"${negativeSays[0]}"; "${zeroSays[0]}" — each the row's own arm, and the key's refusal of ${negativeStrength} ` +
        `quotes the first. Resting at ${negativeStrength} the offset never shrinks over ${pushedWalk.length - 1} steps and grows from ` +
        `${Math.abs(pushedWalk[0]?.x ?? NaN).toFixed(4)} to ${Math.abs(pushedWalk[pushedWalk.length - 1]?.x ?? NaN).toFixed(4)} ` +
        `with no sign change, where the rig resting at its own strength crosses 0 ${signChanges(pulledWalk)} time(s). ` +
        `The same clauses on a row with its arms collapsed into one: ${collapsedProbes.join('; ')}`,
      (count) => `${count} clause(s) of the two arms did not hold:`,
    ),
    'an author reading "nothing pulls it back" of a negative looks for the missing force and finds one — the fix for ' +
      'a negative is its sign. The sentences are read off the row rather than typed beside A23 so the setup pose and ' +
      'a key cannot say two things about one number, and the collapsed row is the plant: it breaks the DATA the ' +
      'sentence is built from, and the clauses have to go red on it',
  );

  // --- `damping`'s bound at two rates (issue #748) --------------------------
  //
  // The decay is `damping ** (60 * step)` with `step` = 1 / the constraint's
  // `fps`, so the same keyed value is a different number at another rate. The
  // second rate is chosen for the one property the sentence names — `60 / fps`
  // not a whole number — and the clause checks that choice rather than trusting
  // it. −0.5 is the card's value, not a measurement.
  const NEGATIVE_DAMPING = -0.5;
  const RATES = [60, 45] as const;
  const dampingRow = physicsRuleFor('damping');
  const restingDamping = PHYSICS_TIMELINE_RIG.constraints[0].damping;
  const dampingWalk = (fps: number): { walk: Array<{ x: number; y: number }>; planted: number } => {
    const probe = writeProbeRig({
      ...PHYSICS_TIMELINE_RIG,
      constraints: PHYSICS_TIMELINE_RIG.constraints.map((constraint) => ({ ...constraint, fps })),
    });
    const motionPath = join(probe.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(spanMotion('damping', restingDamping, restingDamping, 1, 3), null, 2)}\n`);
    const built = compile({ rigPath: probe.rigPath, motionPath, outDir: probe.outDir, imagesDir: probe.dir });
    const skeleton = JSON.parse(built.skeletonText) as Record<string, unknown>;
    const planted = plantSpanKey(skeleton, 'damping', NEGATIVE_DAMPING);
    const posed = posableFromText(`${JSON.stringify(skeleton, null, 2)}\n`, built.atlasText, probe.outDir).data;
    return { walk: spanWalk({ data: posed }, 60), planted };
  };
  const [atSixty, atOther] = RATES.map((fps) => dampingWalk(fps));
  const nonFinite = (walk: Array<{ x: number; y: number }>): number => walk.findIndex((s) => !Number.isFinite(s.x) || !Number.isFinite(s.y));
  const dampingSays = dampingRow === undefined ? null : physicsKeyRefusal(dampingRow, NEGATIVE_DAMPING);
  const rateProbes = [
    ...(Number.isInteger(60 / RATES[0]) && !Number.isInteger(60 / RATES[1]) ? [] : [`the rates ${RATES.join(', ')} are not one whole and one fractional exponent`]),
    ...(atSixty.planted === 1 && atOther.planted === 1 ? [] : [`${atSixty.planted} and ${atOther.planted} key(s) planted, not one each`]),
    ...(atSixty.walk.length > 0 && nonFinite(atSixty.walk) < 0 ? [] : [`at ${RATES[0]} fps the walk is non-finite from step ${nonFinite(atSixty.walk)}`]),
    ...(nonFinite(atOther.walk) > 0 ? [] : [`at ${RATES[1]} fps the walk stays finite`]),
    ...(dampingSays !== null && dampingSays.includes('60 * step') && dampingSays.includes('fps') && dampingSays.includes('NaN')
      ? []
      : [`the refusal of ${NEGATIVE_DAMPING} does not name the exponent, the rate and the NaN: ${dampingSays}`]),
  ];
  const ratesHeld = rateProbes.length === 0;
  say(
    'T101_A_NEGATIVE_DAMPING_KEY_IS_FINITE_AT_60_FPS_AND_NAN_AT_A_RATE_WHOSE_EXPONENT_IS_FRACTIONAL_AND_THE_REFUSAL_SAYS_SO',
    ratesHeld,
    probeDetail(
      ratesHeld,
      rateProbes,
      `the same planted damping key of ${NEGATIVE_DAMPING} walks ${atSixty.walk.length} steps finite at ${RATES[0]} fps and is ` +
        `non-finite from step ${nonFinite(atOther.walk)} at ${RATES[1]} fps (exponent ${(60 / RATES[1]).toFixed(4)}); the refusal: ${dampingSays}`,
      (count) => `${count} clause(s) of the two rates did not hold:`,
    ),
    'a rig tried at 60 fps sees an exponent of exactly 1, where a negative damping only flips the velocity and comes ' +
      'back — which is how a keyed −0.5 looked like the case #727 widened. The bound is right at every rate and the ' +
      'sentence has to say why, or an author who plays the rig at 60 will read the refusal as over-cautious',
  );

  // --- an ik or a transform constraint muted for good (issue #765) ----------
  //
  // The question `A23`, `A36` and `A37` ask of their own kinds, asked of the
  // two kinds that had no rule. One rig per kind, a third with no constraint at
  // all, and one animation that moves the ik target and the transform source so
  // that a constraint which runs has something to follow. Every clause compares
  // two poses of this run for equality or inequality, so no measured number is
  // typed: `LIFT` is the handle #752's controls chose, and −1 is the value the
  // editor's own example exports rest their inverted transforms at.
  const MUTED_BONES = [
    { name: 'root' },
    { name: 'block', parent: 'root', x: 0, y: 0, length: 12 },
    { name: 'upper', parent: 'root', x: 0, y: 0, length: 20 },
    { name: 'goal', parent: 'root', x: 10, y: 30 },
    { name: 'follower', parent: 'root', x: 40, y: 0, length: 20 },
    { name: 'source', parent: 'root', x: 60, y: 0, rotation: 45, length: 20 },
  ];
  const REACH = { name: 'reach', type: 'ik', bones: ['upper'], target: 'goal', mix: 0 };
  const FOLLOW = { name: 'follow', type: 'transform', bones: ['follower'], source: 'source', properties: { rotate: { to: { rotate: {} } } }, mixRotate: 0 };
  const mutedRig = (constraints: Array<Record<string, unknown>>): ProbeDirs =>
    writeProbeRig({ bones: MUTED_BONES, constraints });
  const reachDirs = mutedRig([REACH]);
  const followDirs = mutedRig([FOLLOW]);
  const unconstrainedDirs = mutedRig([]);
  const followMotion = (extra: Record<string, unknown>): Record<string, unknown> =>
    timelineMotion({
      duration: 1,
      loop: false,
      tracks: [
        { bone: 'goal', property: 'translate', keys: [{ t: 0, v: [10, 30] }, { t: 1, v: [30, 10] }] },
        { bone: 'source', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [60] }] },
      ],
      ...extra,
    });
  const ikTrack = (from: number, to: number): Record<string, unknown> => ({
    ik: [{ constraint: 'reach', keys: [{ t: 0, mix: from }, { t: 1, mix: to }] }],
  });
  const transformTrack = (from: Record<string, number>, to: Record<string, number> = from): Record<string, unknown> => ({
    transform: [{ constraint: 'follow', keys: [{ t: 0, ...from }, { t: 1, ...to }] }],
  });
  const SIX_ZERO = { mixRotate: 0, mixX: 0, mixY: 0, mixScaleX: 0, mixScaleY: 0, mixShearY: 0 };
  const IK_NAME = 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT';
  const TRANSFORM_NAME = 'A48_TRANSFORM_CONSTRAINT_NOT_MUTED_THROUGHOUT';
  const unconstrainedSeries = moveSeries(timelinePosable(unconstrainedDirs, followMotion({})).data);
  const skipOf = (report: ReturnType<typeof validate>, assertion: string): string | undefined =>
    report.skipped.find((entry) => entry.assertion === assertion)?.reason;
  const unconstrainedGate = gateProbe(unconstrainedDirs, followMotion({}));
  /**
   * The clauses a muted case has to meet: refused once by `assertion` with both
   * halves, and posing every bone at every sample exactly where the rig with no
   * constraint does — which is what makes "muted" a fact about the runtime.
   */
  const mutedProbes = (label: string, dirs: ProbeDirs, motion: Record<string, unknown>, assertion: string, subject: string): string[] => {
    const report = gateProbe(dirs, motion);
    const details = detailsOf(report, assertion);
    return [
      ...(details.length === 1 ? [] : [`${label}: ${assertion} drew ${details.length} failure(s), not one`]),
      ...details.flatMap((detail) => (saysBothHalves(detail, subject) ? [] : [`${label}: names only one half: ${detail}`])),
      ...(sameSeries(moveSeries(timelinePosable(dirs, motion).data), unconstrainedSeries)
        ? []
        : [`${label}: does not pose exactly where the rig with no constraint does, so it is not muted`]),
    ];
  };

  const reachProbes = [
    ...mutedProbes('nothing keys it', reachDirs, followMotion({}), IK_NAME, 'ik constraint "reach"'),
    ...mutedProbes('keyed to mix 0 only', reachDirs, followMotion(ikTrack(0, 0)), IK_NAME, 'ik constraint "reach"'),
    ...(gateProbe(mutedRig([{ ...REACH, mix: 1 }]), followMotion({})).passed.includes(IK_NAME) ? [] : [`${IK_NAME} did not pass on the rig that rests at mix 1`]),
    ...(skipOf(unconstrainedGate, IK_NAME) === 'the skeleton declares no ik constraint'
      ? []
      : [`the rig with no constraint did not SKIP ${IK_NAME} by name: ${skipOf(unconstrainedGate, IK_NAME) ?? 'no skip'}`]),
  ];
  const reachHeld = reachProbes.length === 0 && unconstrainedSeries.length > 0;
  say(
    'T102_AN_IK_CONSTRAINT_MUTED_AT_REST_THAT_NOTHING_OR_ONLY_A_ZERO_KEY_SWITCHES_ON_IS_REFUSED_BY_NAME_AND_POSES_AS_NONE',
    reachHeld,
    probeDetail(
      reachHeld,
      reachProbes,
      `an ik resting at mix 0, with nothing keying it and keyed to 0 only, poses every bone at every sample exactly where ` +
        `the same rig with no constraint does (${unconstrainedSeries.length} readings each) and is refused once, with both ` +
        `halves — "${detailsOf(gateProbe(reachDirs, followMotion({})), IK_NAME)[0] ?? '(none)'}" — while the rig resting at ` +
        `1 passes and the rig with none SKIPs by name`,
      (count) => `${count} clause(s) of the muted ik did not hold:`,
    ),
    '`IkConstraint.update` opens with `if (p.mix === 0) return`, so a constraint resting there that nothing keys away ' +
      'from 0 is in the update cache and moves nothing — the silence `A23`, `A36` and `A37` name for their kinds, and ' +
      'before issue #765 a rig carrying it gated green with 0 failures',
  );

  // The transform half. `mixRotate: 0` alone on a key is the case the six-mix
  // early return gets wrong: the parser reads each omitted mix as 1, so five
  // mixes are live on a constraint that reads only `mixRotate`.
  const noPropertyGate = gateProbe(mutedRig([{ ...FOLLOW, properties: {} }]), followMotion({}));
  const noPropertySays = detailsOf(noPropertyGate, TRANSFORM_NAME);
  const followProbes = [
    ...mutedProbes('nothing keys it', followDirs, followMotion({}), TRANSFORM_NAME, 'transform constraint "follow"'),
    ...mutedProbes('keyed to all six mixes 0', followDirs, followMotion(transformTrack(SIX_ZERO)), TRANSFORM_NAME, 'transform constraint "follow"'),
    ...mutedProbes('keyed to mixRotate 0 alone', followDirs, followMotion(transformTrack({ mixRotate: 0 })), TRANSFORM_NAME, 'transform constraint "follow"'),
    ...mutedProbes(
      'keyed to mixRotate 0 and mixX 1, on a constraint that drives no x',
      followDirs,
      followMotion(transformTrack({ ...SIX_ZERO, mixX: 1 })),
      TRANSFORM_NAME,
      'transform constraint "follow"',
    ),
    ...(noPropertySays.length === 1 && noPropertySays[0].includes('drives no property') && !noPropertySays[0].includes('above 0')
      ? []
      : [`a transform that drives no property is not refused once with its own sentence: ${noPropertySays.join('; ') || '(none)'}`]),
    ...(gateProbe(mutedRig([{ ...FOLLOW, mixRotate: 1 }]), followMotion({})).passed.includes(TRANSFORM_NAME)
      ? []
      : [`${TRANSFORM_NAME} did not pass on the rig that rests at mixRotate 1`]),
    ...(skipOf(unconstrainedGate, TRANSFORM_NAME) === 'the skeleton declares no transform constraint'
      ? []
      : [`the rig with no constraint did not SKIP ${TRANSFORM_NAME} by name: ${skipOf(unconstrainedGate, TRANSFORM_NAME) ?? 'no skip'}`]),
  ];
  const followHeld = followProbes.length === 0 && unconstrainedSeries.length > 0;
  say(
    'T103_A_TRANSFORM_MUTED_ON_EVERY_MIX_IT_READS_IS_REFUSED_BY_NAME_THOUGH_A_KEY_LIFTS_A_MIX_IT_NEVER_READS',
    followHeld,
    probeDetail(
      followHeld,
      followProbes,
      `a rotate-only transform resting at mixRotate 0 poses exactly where no constraint does with nothing keying it, keyed ` +
        `to six zeros, keyed to mixRotate 0 alone (the parser's 1 on the other five) and keyed to mixX 1 — and each is ` +
        `refused once, with both halves: "${detailsOf(gateProbe(followDirs, followMotion({})), TRANSFORM_NAME)[0] ?? '(none)'}". ` +
        `One that drives no property: "${noPropertySays[0] ?? '(none)'}"`,
      (count) => `${count} clause(s) of the muted transform did not hold:`,
    ),
    '`TransformConstraint.update` returns early only when all six mixes are 0, but what applies a property is its own ' +
      'mix (`to.mix(pose) !== 0`), and a key that omits a mix is read as 1 — so the early return would take a key of ' +
      '`mixRotate: 0` alone as a rescue for a constraint it leaves exactly as muted as no key does',
  );

  // The rescue, read the way the runtime reads it: a key above 0 on the mix the
  // constraint reads, and every value a key POSES — a Bezier between two keys
  // of 0 whose handles lie above 0 is a curve the runtime interpolates through.
  const reachFlat = followMotion(ikTrack(0, 0));
  const followFlat = followMotion(transformTrack(SIX_ZERO));
  const liftIk = (skeleton: Record<string, unknown>): void => {
    const move = (skeleton.animations as Record<string, Record<string, Record<string, Array<Record<string, unknown>>>>>).move;
    move.ik.reach[0].curve = [0.25, LIFT, 0.75, LIFT, 0.25, 0, 0.75, 0];
  };
  const liftTransform = (skeleton: Record<string, unknown>): void => {
    const move = (skeleton.animations as Record<string, Record<string, Record<string, Array<Record<string, unknown>>>>>).move;
    const flat = [0.25, 0, 0.75, 0];
    move.transform.follow[0].curve = [0.25, LIFT, 0.75, LIFT, ...flat, ...flat, ...flat, ...flat, ...flat];
  };
  const rescues: Array<[label: string, report: ReturnType<typeof validate>, series: number[], against: number[]]> = [
    ['an ik keyed up to mix 1', gateProbe(reachDirs, followMotion(ikTrack(0, 1))), moveSeries(timelinePosable(reachDirs, followMotion(ikTrack(0, 1))).data), unconstrainedSeries],
    [
      'a transform keyed up on mixRotate alone, the other five 0',
      gateProbe(followDirs, followMotion(transformTrack(SIX_ZERO, { ...SIX_ZERO, mixRotate: 1 }))),
      moveSeries(timelinePosable(followDirs, followMotion(transformTrack(SIX_ZERO, { ...SIX_ZERO, mixRotate: 1 }))).data),
      unconstrainedSeries,
    ],
    ['an ik 0 → 0 lifted by its curve', gateProbeArtifacts(reachDirs, reachFlat, liftIk), moveSeries(editedPosable(reachDirs, reachFlat, liftIk)), moveSeries(timelinePosable(reachDirs, reachFlat).data)],
    [
      'a transform 0 → 0 lifted by its mixRotate curve',
      gateProbeArtifacts(followDirs, followFlat, liftTransform),
      moveSeries(editedPosable(followDirs, followFlat, liftTransform)),
      moveSeries(timelinePosable(followDirs, followFlat).data),
    ],
  ];
  const rescueProbesOf = rescues.flatMap(([label, report, series, against]) => [
    ...(report.failures.length === 0 ? [] : [`${label} is refused: ${refusedWith(report)}`]),
    ...(sameSeries(series, against) ? [`${label} poses exactly where its muted twin does, so it proves nothing`] : []),
  ]);
  const rescuedHeld = rescueProbesOf.length === 0;
  say(
    'T104_ONE_KEY_ABOVE_ZERO_ON_A_MIX_THE_CONSTRAINT_READS_OR_A_CURVE_LIFTING_TWO_ZERO_KEYS_IS_THE_RESCUE_FOR_IK_AND_TRANSFORM',
    rescuedHeld,
    probeDetail(
      rescuedHeld,
      rescueProbesOf,
      `${rescues.map(([label]) => label).join('; ')} — each gates green and poses away from its muted twin`,
      (count) => `${count} clause(s) of the rescue did not hold:`,
    ),
    'a constraint resting at 0 and keyed up by the animation that needs it is the idiom rather than a defect — ' +
      "spineboy's aim rig is exactly that — and a curve's samples count because `getBezierValue` interpolates through " +
      'them rather than between the keys, which is the reading `A23`, `A36` and `A37` share (#752)',
  );

  // Live is `!== 0`, the runtime's own test, and not `> 0`: a transform resting
  // negative runs. The editor's example exports rest five inverted transforms
  // at mixX = mixY = −1 that nothing keys, so a `> 0` reading refuses them.
  const INVERTED = { ...FOLLOW, properties: { x: { to: { x: {} } }, y: { to: { y: {} } } }, mixRotate: 0 };
  const invertedDirs = mutedRig([{ ...INVERTED, mixX: -1, mixY: -1 }]);
  const invertedGate = gateProbe(invertedDirs, followMotion({}));
  const invertedSeries = moveSeries(timelinePosable(invertedDirs, followMotion({})).data);
  const zeroedDirs = mutedRig([{ ...INVERTED, mixX: 0, mixY: 0 }]);
  const zeroedGate = gateProbe(zeroedDirs, followMotion({}));
  const zeroedSeries = moveSeries(timelinePosable(zeroedDirs, followMotion({})).data);
  const invertedProbes = [
    ...(invertedGate.failures.length === 0 && invertedGate.passed.includes(TRANSFORM_NAME)
      ? []
      : [`the transform resting at mixX = mixY = -1 is not green on ${TRANSFORM_NAME}: ${refusedWith(invertedGate) || 'it did not run'}`]),
    ...(sameSeries(invertedSeries, zeroedSeries) ? ['resting at -1 poses exactly where resting at 0 does, so the negative mix proves nothing'] : []),
    ...(detailsOf(zeroedGate, TRANSFORM_NAME).length === 1 ? [] : [`its twin resting at 0 drew ${detailsOf(zeroedGate, TRANSFORM_NAME).length} failure(s), not one`]),
  ];
  const invertedHeld = invertedProbes.length === 0;
  say(
    'T105_A_TRANSFORM_RESTING_AT_A_NEGATIVE_MIX_RUNS_AND_IS_NOT_REFUSED_WHERE_ITS_TWIN_AT_ZERO_IS',
    invertedHeld,
    probeDetail(
      invertedHeld,
      invertedProbes,
      `an x/y transform resting at mixX = mixY = -1 with nothing keying it gates green and poses away from the same rig ` +
        `resting at 0, which is refused once: "${detailsOf(zeroedGate, TRANSFORM_NAME)[0] ?? '(none)'}"`,
      (count) => `${count} clause(s) of the negative rest did not hold:`,
    ),
    "the runtime's test is `!== 0` (`IkConstraint.update`'s early return, and `to.mix(pose) !== 0` in the transform's " +
      'loop), so a negative mix runs the constraint inverted — the shape the editor\'s own example exports rest five ' +
      'transforms in. A `> 0` reading, the one `A36` and `A37` use, refuses every one of them',
  );

  // --- a muted constraint the consumer drives (issue #784) ------------------
  //
  // The same two muted fixtures, and the statement the file cannot make about
  // itself: `invariants.consumerDrivenMix`. Undeclared, each is still refused,
  // and the refusal names the third door with the entry to write. Declared, the
  // constraint is not measured, and what the gate prints is a SKIP naming the
  // constraint, the declaration and its `why` — never a pass, since the file
  // still shows nothing moving it. Declared beside a live constraint of the same
  // kind, the live one is measured and the rule passes with the declared one on
  // the stats line: a SKIP there would say "nothing measured" over a rule that
  // measured. The declaration is a statement to the gate, so it changes no
  // emitted byte, and that is a clause rather than an assumption.
  const WHY = 'a game turns it on from code';
  const declaring = (entries: Array<[string, 'ik' | 'transform']>): Record<string, unknown> => ({
    invariants: { consumerDrivenMix: entries.map(([constraint, type]) => ({ constraint, type, why: WHY })) },
  });
  const declaredRig = (constraints: Array<Record<string, unknown>>, entries: Array<[string, 'ik' | 'transform']>): ProbeDirs =>
    writeProbeRig({ bones: MUTED_BONES, constraints, ...declaring(entries) });
  /** A compile refusal as a report with one red row, so a rig the compiler refuses reaches `say` rather than ending the suite. */
  const refusedAs = (err: unknown): ReturnType<typeof validate> => ({
    failures: [{ assertion: 'COMPILE', detail: err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}` }],
    passed: [],
    skipped: [],
    profileSkipped: [],
    profile: 'spine',
    stats: {},
  });
  const gateDeclared = (dirs: ProbeDirs, motion: Record<string, unknown>): ReturnType<typeof validate> => {
    try {
      return gateProbe(dirs, motion);
    } catch (err) {
      return refusedAs(err);
    }
  };
  const emittedOf = (dirs: ProbeDirs, motion: Record<string, unknown>): string => {
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
    try {
      return compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir }).skeletonText;
    } catch (err) {
      return `refused: ${(err as Error).message}`;
    }
  };
  const DOOR = 'invariants.consumerDrivenMix';
  const REACH_LIVE = { ...REACH, name: 'reach_live', bones: ['follower'], mix: 1 };
  const FOLLOW_LIVE = { ...FOLLOW, name: 'follow_live', bones: ['block'], mixRotate: 1 };
  const consumerCases: Array<{ kind: string; assertion: string; muted: Record<string, unknown>; live: Record<string, unknown>; type: 'ik' | 'transform'; stat: string }> = [
    { kind: 'ik', assertion: IK_NAME, muted: REACH, live: REACH_LIVE, type: 'ik', stat: 'ikConsumerDriven' },
    { kind: 'transform', assertion: TRANSFORM_NAME, muted: FOLLOW, live: FOLLOW_LIVE, type: 'transform', stat: 'transformConsumerDriven' },
  ];
  /** What a declared case's report must say: not a PASS, and a SKIP naming the constraint. T108 plants it. */
  const consumerVerdictFaults = (report: ReturnType<typeof validate>, assertion: string, name: string): string[] => [
    ...(report.passed.includes(assertion) ? [`${assertion} PASSed "${name}", a constraint it did not measure`] : []),
    ...((skipOf(report, assertion) ?? '').includes(`"${name}"`) ? [] : [`${assertion}'s SKIP does not name "${name}"`]),
  ];
  const declaredProbes: string[] = [];
  const declaredSeen: string[] = [];
  for (const { kind, assertion, muted, live, type, stat } of consumerCases) {
    const name = String(muted.name);
    const subject = `${kind} constraint "${name}"`;
    const entry = `[{ "constraint": "${name}", "type": "${type}", "why": … }]`;
    const bare = gateProbe(mutedRig([muted]), followMotion({}));
    const bareSays = detailsOf(bare, assertion);
    if (bareSays.length !== 1 || !saysBothHalves(bareSays[0], subject) || !bareSays[0].includes(DOOR) || !bareSays[0].includes(entry)) {
      declaredProbes.push(`undeclared ${kind}: not refused once with the three doors and the entry: ${bareSays.join('; ') || '(none)'}`);
    }
    const declaredDirs = declaredRig([muted], [[name, type]]);
    const declared = gateDeclared(declaredDirs, followMotion({}));
    const reason = skipOf(declared, assertion) ?? '';
    if (declared.failures.length !== 0) declaredProbes.push(`declared ${kind}: refused: ${refusedWith(declared).slice(0, 400)}`);
    declaredProbes.push(...consumerVerdictFaults(declared, assertion, name).map((fault) => `declared ${kind}: ${fault}`));
    if (!reason.includes(DOOR) || !reason.includes(WHY)) {
      declaredProbes.push(`declared ${kind}: the SKIP does not name the declaration and its why: ${reason || 'no skip'}`);
    }
    if (declared.stats[stat] !== name) declaredProbes.push(`declared ${kind}: stats ${stat} is ${String(declared.stats[stat])}, not "${name}"`);
    if (emittedOf(declaredDirs, followMotion({})) !== emittedOf(mutedRig([muted]), followMotion({}))) {
      declaredProbes.push(`declared ${kind}: the declaration moved an emitted byte`);
    }
    const mixed = gateDeclared(declaredRig([muted, live], [[name, type]]), followMotion({}));
    if (mixed.failures.length !== 0 || !mixed.passed.includes(assertion) || mixed.stats[stat] !== name) {
      declaredProbes.push(
        `declared ${kind} beside a live one: not a PASS with "${name}" on the stats line — ${refusedWith(mixed) || `skip: ${skipOf(mixed, assertion) ?? 'none'}`}, stats ${String(mixed.stats[stat])}`,
      );
    }
    declaredSeen.push(`${kind}: "${bareSays[0] ?? '(none)'}" → declared: "${reason}"`);
  }
  const declaredHeld = declaredProbes.length === 0;
  say(
    'T106_A_MUTED_IK_OR_TRANSFORM_THE_RIG_DECLARES_CONSUMER_DRIVEN_SKIPS_BY_NAME_AND_AN_UNDECLARED_ONE_NAMES_THE_THIRD_DOOR',
    declaredHeld,
    probeDetail(
      declaredHeld,
      declaredProbes,
      `${declaredSeen.join('\n          ')}\n          beside a live constraint of its kind each declared one is on the ` +
        'stats line of a PASS, and the declaration changes no emitted byte',
      (count) => `${count} clause(s) of the consumer-driven declaration did not hold:`,
    ),
    'issue #784: a muted constraint nothing in the file switches on is a leftover or a dial a game turns from code, ' +
      'and the two export as the same bytes — so the refusal offers the statement, and the statement buys a SKIP that ' +
      'names it rather than a pass that would claim the constraint moves',
  );

  // Declared, and switched on by the file as well. [measured] on this run: code
  // writing the mix before `state.apply` is overwritten by the key and code
  // writing it after replaces the key, so which author holds a frame is the
  // order of the consumer's own loop — and the declaration exempts nothing,
  // because the gate would pass the constraint without it. Refused, as
  // `deformMayFold` on a slot with no mesh is refused for exempting nothing.
  const KEYED = 0.5;
  const CODE = 1;
  const keyedDirs = declaredRig([REACH], [['reach', 'ik']]);
  const keyedMotion = followMotion(ikTrack(KEYED, KEYED));
  const codeWrites = (when: 'before' | 'after'): number => {
    let data: SkeletonData;
    try {
      data = timelinePosable(keyedDirs, keyedMotion).data;
    } catch {
      return Number.NaN;
    }
    const skeleton = new Skeleton(data);
    const state = new AnimationState(new AnimationStateData(data));
    state.setAnimation(0, 'move', false);
    skeleton.setupPose();
    const ik = skeleton.findConstraint('reach', IkConstraint)!;
    if (when === 'before') ik.pose.mix = CODE;
    state.apply(skeleton);
    if (when === 'after') ik.pose.mix = CODE;
    skeleton.update(0);
    skeleton.updateWorldTransform(Physics.reset);
    return ik.appliedPose.mix;
  };
  const [before, after] = [codeWrites('before'), codeWrites('after')];
  const bothRefusals = [
    ['an ik declared and keyed up', gateDeclared(keyedDirs, keyedMotion), IK_NAME, 'ik constraint "reach"', 'an animation keys its mix above 0'],
    ['an ik declared and resting at mix 1', gateDeclared(declaredRig([{ ...REACH, mix: 1 }], [['reach', 'ik']]), followMotion({})), IK_NAME, 'ik constraint "reach"', 'it rests at mix 1'],
    [
      'a transform declared and keyed up on mixRotate',
      gateDeclared(declaredRig([FOLLOW], [['follow', 'transform']]), followMotion(transformTrack(SIX_ZERO, { ...SIX_ZERO, mixRotate: 1 }))),
      TRANSFORM_NAME,
      'transform constraint "follow"',
      'an animation keys its mix above 0',
    ],
  ] as const;
  const bothProbes = [
    ...(before === KEYED && after === CODE
      ? []
      : [`code writing ${CODE} over a key of ${KEYED}: applied mix ${before} when written before the apply and ${after} after, not the key and then the code`]),
    ...bothRefusals.flatMap(([label, report, assertion, subject, how]) => {
      const says = detailsOf(report, assertion);
      return says.length === 1 && says[0].includes(subject) && says[0].includes(how) && says[0].includes('exempts nothing') && says[0].includes(DOOR)
        ? []
        : [`${label}: not refused once as a declaration that exempts nothing: ${says.join('; ') || refusedWith(report) || '(none)'}`];
    }),
  ];
  const bothHeld = bothProbes.length === 0;
  say(
    'T107_A_CONSTRAINT_DECLARED_CONSUMER_DRIVEN_THAT_THE_FILE_ALSO_SWITCHES_ON_IS_REFUSED_AS_AN_EXEMPTION_OF_NOTHING',
    bothHeld,
    probeDetail(
      bothHeld,
      bothProbes,
      `code writing mix ${CODE} over a key of ${KEYED}: applied ${before} when written before \`state.apply\`, ${after} after it; ` +
        `refused: "${detailsOf(bothRefusals[0][1], IK_NAME)[0] ?? '(none)'}"`,
      (count) => `${count} clause(s) of the declared-and-switched-on case did not hold:`,
    ),
    'two authors of one value, and which of them holds a frame is decided by the order of the consumer\'s own loop ' +
      'rather than by anything in the file — so the file cannot be judged on it, and the declaration exempts a ' +
      'constraint the gate already passes. An exemption of nothing reads exactly like an exemption that worked',
  );

  // T108 is this judge's own red-first: planted onto the real report, a gate
  // that read the declaration as "live" and one whose SKIP no longer names the
  // constraint are each faulted by name.
  const plantProbes: string[] = [];
  const plantSeen: string[] = [];
  for (const { assertion, muted, type } of consumerCases) {
    const name = String(muted.name);
    const real = gateDeclared(declaredRig([muted], [[name, type]]), followMotion({}));
    const standing = consumerVerdictFaults(real, assertion, name);
    plantProbes.push(...standing);
    const readAsLive = { ...real, passed: [...real.passed, assertion], skipped: real.skipped.filter((s) => s.assertion !== assertion) };
    const unnamed = { ...real, skipped: real.skipped.map((s) => (s.assertion === assertion ? { ...s, reason: s.reason.split(`"${name}"`).join('it') } : s)) };
    for (const [what, planted] of [['the declaration read as live', readAsLive], ['the SKIP stripped of the name', unnamed]] as const) {
      const raised = raisedBy(consumerVerdictFaults(planted, assertion, name), { was: standing });
      if (raised.length === 0) plantProbes.push(`${assertion}: ${what} was not faulted`);
      else plantSeen.push(`${assertion} ${what}: "${raised[0]}"`);
    }
  }
  const plantHeld = plantProbes.length === 0;
  say(
    'T108_A_GATE_THAT_READ_A_CONSUMER_DRIVEN_DECLARATION_AS_LIVE_OR_SKIPPED_WITHOUT_THE_NAME_IS_FAULTED',
    plantHeld,
    probeDetail(plantHeld, plantProbes, plantSeen.join(' · '), (count) => `${count} plant(s) of the declared verdict went unfaulted:`),
    'a declared constraint is a constraint the gate did not measure, so the verdict it earns is SKIP — a PASS in the ' +
      'same row is the silence #580 closed, and a SKIP that does not say which constraint is a SKIP nobody can act on',
  );

  // --- `damping` at the two ends of its bound (issues #794, #1422) ----------
  //
  // The decay is `damping ** (60 * step)`, and at the two ends that is 1 and 0
  // for every positive exponent, which is every rate `fps` can name. So 1 is a
  // velocity that never decays and 0 one zeroed on every step, both finite.
  // #794 took both inside as rigs an author can mean; #1422 took 1 back out,
  // because a step whose decay is 1 has its eigenvalues on the unit circle and
  // a chain of such links was measured resonating without limit. 0 follows the
  // bone with no overshoot and stays in. 4.2's own parser reads an omitted
  // `damping` as 1, so a rig migrated from 4.2 that keys "the default" states
  // exactly the number now refused. The rates are #748's pair plus 30, whose
  // exponent is whole and not 1. Every clause compares two walks of this run or
  // a verdict with a verdict, so no measured figure is typed; `JUST_OUTSIDE` is
  // the distance the probes stand past each end, a choice and not a reading.
  const END_RATES = [60, 45, 30] as const;
  const JUST_OUTSIDE = 1e-4;
  const END_STEPS = 120;
  /** The span motion's displacement and reset, with `damping` keyed flat at `keyed` — or not keyed at all. */
  const endMotion = (keyed: number | null): Record<string, unknown> => {
    const motion = spanMotion('damping', restingDamping, restingDamping, 1, 3) as {
      animations: { jig: { duration: number; tracks: Array<Record<string, unknown>> } };
    };
    const jig = motion.animations.jig;
    const tracks = jig.tracks.filter((track) => track.property !== 'damping');
    if (keyed !== null) tracks.push({ physics: 'jiggle', property: 'damping', keys: [{ t: 0, v: [keyed] }, { t: jig.duration, v: [keyed] }] });
    return { ...motion, animations: { jig: { ...jig, tracks } } };
  };
  const endProbe = (setup: number, fps: number): ProbeDirs =>
    writeProbeRig({
      ...PHYSICS_TIMELINE_RIG,
      constraints: PHYSICS_TIMELINE_RIG.constraints.map((constraint) => ({ ...constraint, damping: setup, fps })),
    });
  type EndStep = { x: number; y: number; vx: number; vy: number; damping: number };
  /** The constraint's offset, velocity and posed damping per step, from `Physics.reset`, the way a player walks it. */
  const endWalk = (data: SkeletonData | null): EndStep[] => {
    if (data === null) return [];
    const skeleton = new Skeleton(data);
    const state = new AnimationState(new AnimationStateData(data));
    state.setAnimation(0, 'jig', false);
    skeleton.setupPose();
    const out: EndStep[] = [];
    for (let i = 0; i <= END_STEPS; i++) {
      const dt = i === 0 ? 0 : 1 / 60;
      state.update(dt);
      state.apply(skeleton);
      skeleton.update(dt);
      skeleton.updateWorldTransform(i === 0 ? Physics.reset : Physics.update);
      const constraint = skeleton.findConstraint('jiggle', PhysicsConstraint)!;
      out.push({ x: constraint.xOffset, y: constraint.yOffset, vx: constraint.xVelocity, vy: constraint.yVelocity, damping: constraint.pose.damping });
    }
    return out;
  };
  /** Build one rig through the whole gate, and walk what it emitted; `faults` is every way it was not green. */
  // `refusedBy`, where given, is the opening of the one A23 line the gate must
  // print instead of passing (issue #1422) — the walk is still taken, because
  // what the value DOES is measured whether or not the gate accepts it.
  const endRun = (setup: number, keyed: number | null, fps: number, refusedBy?: string): { faults: string[]; walk: EndStep[] } => {
    const probe = endProbe(setup, fps);
    const gate = gateProbeOrRefusal(probe, endMotion(keyed), []);
    if (gate.refused !== null || gate.report === null) return { faults: [`refused — ${gate.refused}`], walk: [] };
    const failures = gate.report.failures;
    const faults =
      refusedBy === undefined
        ? failures.map((f) => `${f.assertion}: ${f.detail}`)
        : failures.length === 1 && failures[0].assertion === 'A23_PHYSICS_CONSTRAINT_EFFECTIVE' && failures[0].detail.startsWith(refusedBy)
          ? []
          : [`not refused by exactly one A23 line opening "${refusedBy}": ${failures.map((f) => `${f.assertion}: ${f.detail}`).join(' | ') || 'nothing failed'}`];
    if (refusedBy === undefined && !gate.report.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE')) faults.push('A23 did not pass');
    const built = compile({ rigPath: probe.rigPath, motionPath: join(probe.dir, 'probe.motion.json'), outDir: probe.outDir, imagesDir: probe.dir });
    const walk = endWalk(posableFromText(built.skeletonText, built.atlasText, probe.outDir).data);
    if (walk.length !== END_STEPS + 1) faults.push(`walked ${walk.length} step(s), not ${END_STEPS + 1}`);
    const lost = walk.findIndex((s) => ![s.x, s.y, s.vx, s.vy].every(Number.isFinite));
    if (lost >= 0) faults.push(`non-finite from step ${lost}`);
    return { faults, walk };
  };
  const latePeak = (walk: EndStep[]): number => Math.max(...walk.slice(-30).map((s) => Math.max(Math.abs(s.x), Math.abs(s.y))));
  const movingSteps = (walk: EndStep[]): number => walk.slice(1).filter((s) => s.vx !== 0 || s.vy !== 0).length;
  const twins = END_RATES.map((fps) => endRun(restingDamping, null, fps));

  // T109 — a setup `damping` of 1: refused at every rate, and still finite, and it never decays.
  //
  // ⚠️ Green at every rate from #794 to #1422, and the gate half is what moved:
  // the walk half is the arm's own `behavioural` claim, unchanged — the runtime
  // plays 1 finitely and the jiggle never decays. What #1422 measured is what
  // that costs: on a chain of such links nothing dies out and they resonate.
  const heldProbes: string[] = [];
  const heldSeen: string[] = [];
  END_RATES.forEach((fps, i) => {
    const run = endRun(1, null, fps, `physics "jiggle" has damping 1; must be ${dampingRow?.states}`);
    heldProbes.push(...run.faults.map((f) => `${fps} fps: ${f}`), ...twins[i].faults.map((f) => `${fps} fps, the ${restingDamping} twin: ${f}`));
    if (run.walk.some((s) => s.damping !== 1)) heldProbes.push(`${fps} fps: the runtime posed a damping other than 1`);
    if (!(latePeak(run.walk) > latePeak(twins[i].walk))) {
      heldProbes.push(`${fps} fps: the last 30 steps peak at ${latePeak(run.walk)}, not above the ${restingDamping} twin's ${latePeak(twins[i].walk)}`);
    }
    heldSeen.push(`${fps} fps late peak ${latePeak(run.walk).toFixed(4)} against ${latePeak(twins[i].walk).toFixed(4)}`);
  });
  const heldOk = heldProbes.length === 0;
  say(
    'T109_A_SETUP_DAMPING_OF_1_IS_REFUSED_BY_A23_AT_EVERY_RATE_AND_STILL_WALKS_FINITE_AND_NEVER_DECAYS',
    heldOk,
    probeDetail(
      heldOk,
      heldProbes,
      `damping 1 at ${END_RATES.join(', ')} fps: refused by exactly one A23 line naming the row's bound, ${END_STEPS} steps ` +
        `from Physics.reset finite, and the last 30 steps still swing wider than the rig at its own ${restingDamping}: ${heldSeen.join('; ')}`,
      (count) => `${count} clause(s) of a refused, held jiggle did not hold:`,
    ),
    '`1 ** (60 * step)` is 1 at every rate, so the velocity is multiplied by 1 and the jiggle never decays — finite, so ' +
      'the refusal is rigc\'s call and the walk is what keeps its arm `behavioural`. It was accepted as a choice until ' +
      '#1422 measured two such links on one chain resonating without limit: a step on the unit circle is not a rig that ' +
      'holds its jiggle, it is one that keeps every push',
  );

  // T110 — a setup `damping` of 0: green, finite, and the velocity is zero after every step.
  const killedProbes: string[] = [];
  END_RATES.forEach((fps, i) => {
    const run = endRun(0, null, fps);
    killedProbes.push(...run.faults.map((f) => `${fps} fps: ${f}`));
    if (movingSteps(run.walk) !== 0) killedProbes.push(`${fps} fps: ${movingSteps(run.walk)} step(s) end with a velocity other than 0`);
    // The probe's own positive control: the same reading sees a velocity on the twin, so a 0 above is a reading.
    if (movingSteps(twins[i].walk) === 0) killedProbes.push(`${fps} fps: the ${restingDamping} twin reads no velocity either, so the walk reads nothing`);
  });
  const killedOk = killedProbes.length === 0;
  say(
    'T110_A_SETUP_DAMPING_OF_0_BUILDS_GREEN_AND_ZEROES_THE_VELOCITY_ON_EVERY_STEP_AT_EVERY_RATE',
    killedOk,
    probeDetail(
      killedOk,
      killedProbes,
      `damping 0 at ${END_RATES.join(', ')} fps: gated green with A23 passing, ${END_STEPS} steps finite, and 0 of ` +
        `${END_STEPS} steps end with a velocity, where the ${restingDamping} twin's walk ends ${twins.map((t) => movingSteps(t.walk)).join(', ')} with one`,
      (count) => `${count} clause(s) of a zeroed velocity did not hold:`,
    ),
    '`0 ** (60 * step)` is 0 for every positive exponent, so every velocity is zeroed after it moves the offset once: ' +
      'the offset follows the bone with no overshoot, which is a rig and not a fault',
  );

  // T111 — a key of 0 over a setup of 0.85 compiles and poses; a key of 1 is refused (issue #1422);
  // A23 reads the key, naming 0 moved just below its end and 1 planted as it is.
  const keyedProbes: string[] = [];
  const keyedSeen: string[] = [];
  END_RATES.forEach((fps) => {
    const run = endRun(restingDamping, 0, fps);
    keyedProbes.push(...run.faults.map((f) => `key 0 at ${fps} fps: ${f}`));
    if (run.walk.length > 0 && run.walk.some((s) => s.damping !== 0)) keyedProbes.push(`key 0 at ${fps} fps: the runtime did not pose the key`);
  });
  // The compiler refuses a key of 1 by the same row, with the arm's reason.
  const keyedOne = gateProbeOrRefusal(endProbe(restingDamping, END_RATES[0]), endMotion(1), []);
  const oneSays = keyedOne.refused ?? '';
  if (!oneSays.includes(`damping key at t=0 is 1; must be ${dampingRow?.statesKeyed}`) || !oneSays.includes('lie ON the unit circle')) {
    keyedProbes.push(`a key of 1 was not refused by the compiler with the row's bound and its reason at 1: ${keyedOne.refused ?? 'it compiled'}`);
  } else keyedSeen.push(`the compiler refuses a key of 1: "${oneSays.slice(0, 90)}…"`);
  // A23 reads the key: the emitted key of 0, planted at 1 and just below 0. A
  // refusal is a string rather than a throw, for `spanPosable`'s reason: a
  // re-narrowed bound refuses the spec this plant starts from, and a throw
  // would take the suite down instead of printing this line red.
  for (const planted of [1, 0 - JUST_OUTSIDE]) {
    let report: ReturnType<typeof validate> | null = null;
    let plantRefused: string | null = null;
    try {
      report = gateProbeArtifacts(
        endProbe(restingDamping, END_RATES[0]),
        endMotion(0),
        (skeleton) => {
          const physics = (skeleton.animations as Record<string, Record<string, unknown>>).jig.physics as Record<string, Record<string, Array<Record<string, unknown>>>>;
          for (const key of physics.jiggle.damping) key.value = planted;
        },
        'spine',
        { forge: (doc) => void docPhysicsKeys(doc, 'jig', 'jiggle', 'damping').forEach((key) => (key.value = planted)) },
      );
    } catch (err) {
      plantRefused = err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
    }
    if (report === null) {
      keyedProbes.push(`the key of 0 could not be compiled to plant ${planted} on: ${plantRefused}`);
      continue;
    }
    const named = report.failures.filter(
      (f) =>
        f.assertion === 'A23_PHYSICS_CONSTRAINT_EFFECTIVE' &&
        f.detail.includes('animation "jig" physics "jiggle" damping key at t=') &&
        f.detail.includes(`; must be ${dampingRow?.statesKeyed}`),
    );
    if (named.length === 0) keyedProbes.push(`the key planted at ${planted} in the emitted file was not named by A23`);
    else keyedSeen.push(`${planted}: "${named[0].detail.slice(0, 120)}…"`);
  }
  const keyedOk = keyedProbes.length === 0;
  say(
    'T111_A_DAMPING_KEY_OF_0_COMPILES_AND_POSES_A_KEY_OF_1_IS_REFUSED_AND_A23_NAMES_EITHER_PLANTED_IN_A_FILE',
    keyedOk,
    probeDetail(
      keyedOk,
      keyedProbes,
      `a key of 0 over a setup of ${restingDamping}, at ${END_RATES.join(', ')} fps: compiled, gated green, posed by the ` +
        `runtime at 0 on every step and finite; ${keyedSeen.join('; ')}`,
      (count) => `${count} clause(s) of the keyed ends did not hold:`,
    ),
    'a key is where a rig migrated from 4.2 states 1, so it is refused where it is written — by the compiler, with the ' +
      'row\'s reason — and named where it is not, by A23 in a file rigc did not write. The half that proves A23 reads ' +
      'the key at all is the plant: an arm that stopped reading timelines would pass both for the wrong reason',
  );

  // T112 — A23's setup sentence at either end reads its bound off the row.
  const setupProbes: string[] = [];
  const setupSeen: string[] = [];
  const plantSetup = (value: number, fires = false): ReturnType<typeof validate> =>
    gateProbeArtifacts(
      endProbe(restingDamping, END_RATES[0]),
      endMotion(null),
      (skeleton) => {
        const constraints = skeleton.constraints as Array<Record<string, unknown>>;
        for (const constraint of constraints) if (constraint.type === 'physics') constraint.damping = value;
      },
      'spine',
      // The same setup value planted into the document (issue #1025); only beside a break that fires.
      fires ? { forge: (doc) => void (doc.constraints as DocRecord[]).forEach((c) => c.kind === 'physics' && (c.damping = value)) } : undefined,
    );
  for (const value of [1 + JUST_OUTSIDE, 1, 0 - JUST_OUTSIDE]) {
    const hits = plantSetup(value, true).failures.filter((f) => f.assertion === 'A23_PHYSICS_CONSTRAINT_EFFECTIVE');
    const named = hits.filter((f) => f.detail.includes('physics "jiggle" has damping ') && f.detail.includes(`; must be ${dampingRow?.states}`));
    if (named.length === 0) setupProbes.push(`a setup damping of ${value}: ${hits.length} A23 failure(s), none naming the row's bound — ${hits.map((f) => f.detail).join(' | ')}`);
    else setupSeen.push(`"${named[0].detail}"`);
  }
  for (const value of [0]) {
    const report = plantSetup(value);
    if (report.failures.length !== 0 || !report.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE')) {
      setupProbes.push(`a setup damping of ${value} planted in the emitted file: ${report.failures.map((f) => `${f.assertion}: ${f.detail}`).join(' | ') || 'A23 did not pass'}`);
    }
  }
  const setupOk = setupProbes.length === 0;
  say(
    'T112_A23_PASSES_A_SETUP_DAMPING_OF_0_IN_A_FILE_RIGC_DID_NOT_WRITE_AND_NAMES_THE_ROWS_BOUND_AT_1_AND_JUST_PAST_EITHER_END',
    setupOk,
    probeDetail(
      setupOk,
      setupProbes,
      `planted as the setup pose of an emitted file, 0 gates green, and 1 and ${JUST_OUTSIDE} past either end read ${setupSeen.join('; ')}`,
      (count) => `${count} clause(s) of the setup arm did not hold:`,
    ),
    'an import is judged by A23 alone, so the setup arm has to take the same two ends the compiler does, and say the ' +
      'bound the row states rather than a sentence of its own that can drift from it — which is how "outside (0,1) it ' +
      'never settles" once refused 0 with a reason that is false of it. 1 is refused again since #1422, by the row and ' +
      'with the row\'s own reason, which is what this reads',
  );

  // --- each way out of a physics bound states its basis (issue #798) -------
  //
  // A row's `basis` says, per way out, whether the runtime's arithmetic fails
  // there or the value runs and rigc refuses what it does. That is a claim
  // about the runtime, so the runtime is asked: each arm's witness is planted
  // as the constraint's SETUP value in an emitted file, at the arm's own rate,
  // and walked 120 steps from `Physics.reset` under the animation `T100` uses
  // to displace the bone once. Nothing here types a measured number: the
  // witnesses are the rows', and every clause compares a walk with itself.
  const BASIS_STEPS = 120;
  type BasisStep = { x: number; y: number; vx: number; vy: number; boneX: number; boneY: number };
  const basisPosed = (field: string, value: number, fps: number | undefined, strip = false): SkeletonData | null => {
    const probe = writeProbeRig({
      ...PHYSICS_TIMELINE_RIG,
      constraints: PHYSICS_TIMELINE_RIG.constraints.map((constraint) => (fps === undefined ? constraint : { ...constraint, fps })),
    });
    const motionPath = join(probe.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(displacedOnce, null, 2)}\n`);
    const built = compile({ rigPath: probe.rigPath, motionPath, outDir: probe.outDir, imagesDir: probe.dir });
    const skeleton = JSON.parse(built.skeletonText) as Record<string, unknown>;
    const constraints = skeleton.constraints as Array<Record<string, unknown>>;
    for (const constraint of constraints) if (constraint.type === 'physics') constraint[field] = value;
    if (strip) {
      // The twin with no constraint at all: the pose the animation alone gives.
      skeleton.constraints = constraints.filter((constraint) => constraint.type !== 'physics');
      for (const animation of Object.values(skeleton.animations as Record<string, Record<string, unknown>>)) delete animation.physics;
    }
    return posableFromText(`${JSON.stringify(skeleton, null, 2)}\n`, built.atlasText, probe.outDir).data;
  };
  const basisWalk = (data: SkeletonData | null): BasisStep[] => {
    if (data === null) return [];
    const skeleton = new Skeleton(data);
    const state = new AnimationState(new AnimationStateData(data));
    state.setAnimation(0, 'jig', false);
    skeleton.setupPose();
    const out: BasisStep[] = [];
    for (let i = 0; i <= BASIS_STEPS; i++) {
      const dt = i === 0 ? 0 : 1 / 60;
      state.update(dt);
      state.apply(skeleton);
      skeleton.update(dt);
      skeleton.updateWorldTransform(i === 0 ? Physics.reset : Physics.update);
      const constraint = skeleton.findConstraint('jiggle', PhysicsConstraint);
      const tip = skeleton.findBone('tip')!.appliedPose;
      out.push({
        x: constraint?.xOffset ?? 0,
        y: constraint?.yOffset ?? 0,
        vx: constraint?.xVelocity ?? 0,
        vy: constraint?.yVelocity ?? 0,
        boneX: tip.worldX,
        boneY: tip.worldY,
      });
    }
    return out;
  };
  const firstNonFinite = (walk: BasisStep[]): { step: number; field: string } | null => {
    for (let i = 0; i < walk.length; i++) {
      const hit = (Object.entries(walk[i]) as Array<[string, number]>).find(([, v]) => !Number.isFinite(v));
      if (hit) return { step: i, field: hit[0] };
    }
    return null;
  };
  type BasisArm = (typeof PHYSICS_POSE_RULES)[number]['basis'][number];
  const armText = (arm: BasisArm): string => (arm.kind === 'arithmetic' ? arm.expression : arm.does);
  const armWalks = PHYSICS_POSE_RULES.flatMap((rule) =>
    rule.basis.map((arm) => ({ rule, arm, walk: basisWalk(basisPosed(rule.timeline, arm.witness.value, arm.witness.fps)) })),
  );
  /** Every way one arm's stated basis disagrees with the rows and with the walk the runtime did. */
  const basisFaults = (rule: (typeof PHYSICS_POSE_RULES)[number], arm: BasisArm, walk: BasisStep[]): string[] => {
    const label = `${rule.timeline} ${arm.witness.value}${arm.witness.fps === undefined ? '' : ` at ${arm.witness.fps} fps`}`;
    const posed = rule.toPose(arm.witness.value);
    const lost = firstNonFinite(walk);
    const keyRefuses = !(rule.keyOk ?? rule.poseOk)(posed);
    return [
      ...(rule.poseOk(posed) ? [`${label}: the witness is inside the bound, so it witnesses nothing`] : []),
      ...(physicsBasisFor(rule, posed) === arm ? [] : [`${label}: the witness is not the arm's own — another arm, or none, holds for it`]),
      ...(walk.length === BASIS_STEPS + 1 ? [] : [`${label}: walked ${walk.length} step(s), not ${BASIS_STEPS + 1}`]),
      ...(arm.kind === 'arithmetic' && lost === null ? [`${label}: stated arithmetic, and the runtime walked it finite for ${walk.length} step(s)`] : []),
      ...(arm.kind === 'behavioural' && lost !== null ? [`${label}: stated behavioural, and the runtime's ${lost.field} is non-finite at step ${lost.step}`] : []),
      ...(keyRefuses && !rule.why.includes(armText(arm)) ? [`${label}: a key is refused at it and the row's why does not quote the arm`] : []),
      ...(keyRefuses && arm.kind === 'behavioural' && !rule.why.includes("rigc's call") ? [`${label}: a key is refused at it and the why never says it is rigc's call`] : []),
    ];
  };
  const basisProbes = armWalks.flatMap(({ rule, arm, walk }) => basisFaults(rule, arm, walk));
  // The plant: every arm with its kind flipped, texts kept, judged on the same
  // walks. Each arm has to raise exactly one fault of its own, or the clause
  // that reads `kind` is reading nothing.
  const flipped = armWalks.map(({ rule, arm, walk }) => {
    const other: BasisArm =
      arm.kind === 'arithmetic'
        ? { kind: 'behavioural', when: arm.when, witness: arm.witness, does: arm.expression }
        : { kind: 'arithmetic', when: arm.when, witness: arm.witness, expression: arm.does, lines: '' };
    const row = { ...rule, basis: rule.basis.map((one) => (one === arm ? other : one)) };
    return raisedBy(basisFaults(row, other, walk), { was: basisFaults(rule, arm, walk) }).length;
  });
  const flipProbes = flipped.every((n) => n === 1) ? [] : [`flipping each arm's kind raised ${flipped.join(', ')} fault(s), and one each is required`];
  const armLines = armWalks.map(({ rule, arm, walk }) => {
    const lost = firstNonFinite(walk);
    return `${rule.timeline} ${arm.witness.value}${arm.witness.fps === undefined ? '' : `@${arm.witness.fps}fps`} ${arm.kind}: ${lost === null ? `finite over ${walk.length - 1} steps` : `${lost.field} non-finite at step ${lost.step}`}`;
  });
  const basisHeld = basisProbes.length === 0 && flipProbes.length === 0 && armWalks.length > 0;
  say(
    'T113_EVERY_WAY_OUT_OF_A_PHYSICS_BOUND_IS_NON_FINITE_WHERE_ITS_ROW_SAYS_ARITHMETIC_AND_FINITE_WHERE_IT_SAYS_BEHAVIOURAL',
    basisHeld,
    probeDetail(
      basisHeld,
      [...basisProbes, ...flipProbes],
      `${armWalks.length} way(s) out across ${PHYSICS_POSE_RULES.length} row(s), each witness walked through spine-core as a setup value — ` +
        `${armLines.join('; ')}; and each arm with its kind flipped raises one fault of its own`,
      (count) => `${count} clause(s) of the stated bases did not hold:`,
    ),
    'a refusal that says "the runtime cannot use this" of a rig the runtime plays is a sentence an author learns to ' +
      'distrust, and `src/types.ts` said exactly that of all four rows. The kind is a claim about the runtime, so the ' +
      'runtime answers it; the flipped rows are the plant, breaking the data the clause reads rather than the clause',
  );

  // --- a negative mix, on physics and on transform (issue #798) -------------
  //
  // `T105` accepts a transform constraint resting at a negative mix; the
  // physics row refuses one. The row's answer is that neither side is the
  // runtime's arithmetic — both are a signed scale, finite and mirrored — and
  // that each follows the range the runtime DOCUMENTS for its own field. All
  // three halves of that are facts about the runtime, asked of it here.
  const mixRow = physicsRuleFor('mix');
  const mixNegative = mixRow?.basis.find((arm) => arm.when(-1));
  const mirrorAt = mixNegative?.witness.value ?? NaN;
  const [mirrored, straight, unconstrained] = [
    basisWalk(basisPosed('mix', mirrorAt, undefined)),
    basisWalk(basisPosed('mix', -mirrorAt, undefined)),
    basisWalk(basisPosed('mix', 1, undefined, true)),
  ];
  const offsetOf = (walk: BasisStep[], i: number): number => walk[i].boneX - unconstrained[i].boneX;
  const mirrorMoved = straight.filter((_, i) => offsetOf(straight, i) !== 0).length;
  const followMirror = (mixRotate: number): number[] => {
    const dirs = writeProbeRig({
      bones: [
        { name: 'root' },
        { name: 'block', parent: 'root', x: 0, y: 0, length: 12 },
        { name: 'follower', parent: 'root', x: 40, y: 0, length: 20 },
        { name: 'source', parent: 'root', x: 60, y: 0, rotation: 45, length: 20 },
      ],
      constraints: [{ name: 'follow', type: 'transform', bones: ['follower'], source: 'source', properties: { rotate: { to: { rotate: {} } } }, mixRotate }],
    });
    const data = timelinePosable(
      dirs,
      timelineMotion({ duration: 1, loop: false, tracks: [{ bone: 'source', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [60] }] }] }),
    ).data;
    const skeleton = new Skeleton(data);
    const state = new AnimationState(new AnimationStateData(data));
    state.setAnimation(0, data.animations[0].name, false);
    skeleton.setupPose();
    const out: number[] = [];
    for (let i = 0; i <= BASIS_STEPS / 2; i++) {
      state.update(i === 0 ? 0 : 1 / 60);
      state.apply(skeleton);
      skeleton.update(i === 0 ? 0 : 1 / 60);
      skeleton.updateWorldTransform(Physics.update);
      out.push(skeleton.findBone('follower')!.appliedPose.getWorldRotationX());
    }
    return out;
  };
  const [turnedBack, turned] = [followMirror(mirrorAt), followMirror(-mirrorAt)];
  const spineDist = dirname(Bun.resolveSync('@esotericsoftware/spine-core', ROOT));
  const docOf = (file: string, field: string): string =>
    new RegExp(`/\\*\\*\\s*(.*?)\\s*\\*/\\s*${field}: number;`).exec(readFileSync(join(spineDist, file), 'utf8'))?.[1] ?? '(no doc comment)';
  const physicsMixDoc = docOf('PhysicsConstraintPose.d.ts', 'mix');
  const transformMixDoc = docOf('TransformConstraintPose.d.ts', 'mixRotate');
  const PHYSICS_RANGE = '(0+)';
  const TRANSFORM_RANGE = '(unbounded)';
  const negativeProbes = [
    ...(mixNegative === undefined ? ['the mix row has no arm for a negative value'] : []),
    ...(mixNegative?.kind === 'behavioural' ? [] : [`the mix row calls a negative mix ${mixNegative?.kind}, and it poses finite`]),
    ...(mixRow !== undefined && !mixRow.poseOk(mirrorAt) && !(mixRow.keyOk ?? mixRow.poseOk)(mirrorAt) ? [] : [`a mix of ${mirrorAt} is not refused at rest and on a key`]),
    ...([mirrored, straight, unconstrained].every((walk) => walk.length === BASIS_STEPS + 1 && firstNonFinite(walk) === null) ? [] : ['a walk is short or non-finite']),
    ...(mirrored.every((s, i) => s.x === straight[i].x && s.y === straight[i].y) ? [] : [`mix ${mirrorAt} and ${-mirrorAt} integrate different offsets, so mix entered the x/y solve`]),
    ...(mirrored.every((_, i) => Math.sign(offsetOf(mirrored, i)) === -Math.sign(offsetOf(straight, i))) ? [] : [`the bone at mix ${mirrorAt} is not moved against the bone at ${-mirrorAt} on every step`]),
    ...(mirrorMoved > 0 ? [] : [`the bone at mix ${-mirrorAt} never leaves the unconstrained pose, so the mirror compares nothing`]),
    ...(turned.every(Number.isFinite) && turnedBack.every(Number.isFinite) ? [] : ['a transform walk is non-finite']),
    ...(turned.some((r) => r !== 0) && turnedBack.every((r, i) => Math.abs(r + turned[i]) <= 1e-9 * Math.max(1, Math.abs(turned[i])))
      ? []
      : [`the transform at mixRotate ${mirrorAt} does not rotate its bone by the negative of ${-mirrorAt}'s`]),
    ...(physicsMixDoc.includes(PHYSICS_RANGE) ? [] : [`PhysicsConstraintPose.mix is documented "${physicsMixDoc}", not ${PHYSICS_RANGE}`]),
    ...(transformMixDoc.includes(TRANSFORM_RANGE) ? [] : [`TransformConstraintPose.mixRotate is documented "${transformMixDoc}", not ${TRANSFORM_RANGE}`]),
    ...(mixNegative?.kind === 'behavioural' && mixNegative.does.includes(`"a percentage ${PHYSICS_RANGE}"`) && mixNegative.does.includes(`"${TRANSFORM_RANGE.slice(1, -1)}"`)
      ? []
      : ["the negative arm does not quote both documented ranges it rests on"]),
  ];
  const negativeHeld = negativeProbes.length === 0;
  say(
    'T114_A_NEGATIVE_MIX_IS_A_FINITE_MIRROR_ON_PHYSICS_AND_ON_TRANSFORM_AND_EACH_RULE_FOLLOWS_ITS_OWN_DOCUMENTED_RANGE',
    negativeHeld,
    probeDetail(
      negativeHeld,
      negativeProbes,
      `a physics constraint resting at mix ${mirrorAt} integrates the same offsets as one at ${-mirrorAt} and moves its bone against it on ` +
        `all ${mirrored.length} steps (${mirrorMoved} of them off the unconstrained pose), finite throughout; a transform at mixRotate ${mirrorAt} ` +
        `rotates its bone by the negative of ${-mirrorAt}'s, ${turnedBack[turnedBack.length - 1].toFixed(4)}° against ${turned[turned.length - 1].toFixed(4)}°; ` +
        `the runtime documents the physics mix "${physicsMixDoc}" and the transform's "${transformMixDoc}", and the row calls its refusal ` +
        `${mixNegative?.kind}, quoting both`,
      (count) => `${count} clause(s) of the negative mix did not hold:`,
    ),
    'the two constraints disagree about a negative mix and #798 asked which is wrong. Neither is: the arithmetic is the ' +
      'same signed scale on both, so a refusal on arithmetic grounds would be false on both, and each follows the range ' +
      'the runtime documents for its own field. The row has to call that rigc\'s call, and this holds it to it',
  );

  // --- A23's setup sentence is the arm the value took (issue #798) ----------
  //
  // Each witness planted as an emitted file's setup value, gated: the A23
  // sentence has to carry its own arm's basis sentence and no sibling's. The
  // sharpest clause is the one the branch point fails — a setup mix below 0
  // was told "it is muted", which `T114` measures it is not.
  const setupBasisProbes: string[] = [];
  const setupBasisSeen: string[] = [];
  for (const rule of PHYSICS_POSE_RULES) {
    for (const arm of rule.basis) {
      const probe = writeProbeRig({
        ...PHYSICS_TIMELINE_RIG,
        constraints: PHYSICS_TIMELINE_RIG.constraints.map((constraint) => (arm.witness.fps === undefined ? constraint : { ...constraint, fps: arm.witness.fps })),
      });
      const report = gateProbeArtifacts(
        probe,
        noAnimations,
        (skeleton) => {
          for (const constraint of skeleton.constraints as Array<Record<string, unknown>>) if (constraint.type === 'physics') constraint[rule.timeline] = arm.witness.value;
        },
        'spine',
        { forge: (doc) => void (doc.constraints as DocRecord[]).forEach((c) => c.kind === 'physics' && (c[rule.timeline] = arm.witness.value)) },
      );
      const label = `${rule.timeline} ${arm.witness.value}`;
      const named = mutedRefusal(report).filter((detail) => detail.includes(`physics "jiggle" has ${rule.field} `));
      if (named.length !== 1) {
        setupBasisProbes.push(`${label}: ${named.length} A23 sentence(s) naming ${rule.field}, not one — ${mutedRefusal(report).join(' | ')}`);
        continue;
      }
      const siblings = rule.basis.filter((other) => other !== arm && named[0].includes(armText(other)));
      if (!named[0].includes(physicsBasisSays(arm))) setupBasisProbes.push(`${label}: the sentence is not its arm's basis — ${named[0]}`);
      if (siblings.length > 0) setupBasisProbes.push(`${label}: the sentence also says what a sibling way out does — ${named[0]}`);
      if (rule.timeline === 'mix' && arm.witness.value < 0 && named[0].includes('is muted')) setupBasisProbes.push(`${label}: a mirrored constraint is told it is muted — ${named[0]}`);
      setupBasisSeen.push(`${label}: "${named[0]}"`);
    }
  }
  const siblingsDiffer = PHYSICS_POSE_RULES.every((rule) => new Set(rule.basis.map((arm) => physicsBasisSays(arm))).size === rule.basis.length);
  const setupBasisHeld = setupBasisProbes.length === 0 && siblingsDiffer;
  say(
    'T115_A23_SAYS_THE_BASIS_OF_THE_WAY_OUT_A_SETUP_VALUE_TOOK_AND_A_NEGATIVE_MIX_IS_NOT_TOLD_IT_IS_MUTED',
    setupBasisHeld,
    probeDetail(
      setupBasisHeld,
      [...setupBasisProbes, ...(siblingsDiffer ? [] : ['two arms of one row print the same basis sentence, so "no sibling\'s" checks nothing'])],
      `${setupBasisSeen.length} setup value(s), one per way out, each refused once with its own arm's basis and no sibling's — ${setupBasisSeen.join('; ')}`,
      (count) => `${count} clause(s) of the setup sentences did not hold:`,
    ),
    'the setup sentence is the one an import is refused with, so it is the one an author reads without a spec to look ' +
      'at; "it is muted" of a constraint moving its bone against the jiggle sends the author to switch on something ' +
      'that is already on',
  );

  // --- A23's stability clause on the rigs the wind is walked over (issue #1416, part B)
  //
  // The positive control the clause's mutants need beside them, on real
  // physics rather than the overlay probe's one constraint: gallery/look as it
  // ships (`whip`) and CO56's wind probe (six constraints, every branch of the
  // step). Each must gate green with A23 PASSING — the clause read every
  // constraint and found `k` under the bound, which the case prints per
  // constraint — and the same build with its first constraint's strength
  // moved one part in 10⁹ past that constraint's own bound must be refused by
  // A23 exactly once, naming it. The second half is what makes the first a
  // reading rather than a silence: a clause that skipped these rigs would pass
  // them too.
  {
    const work = mkdtempSync(join(harnessTemp(), 'rigc-step-stability-'));
    const probes: string[] = [];
    const seen: string[] = [];
    try {
      // Each compiled here rather than read off a `build`'s directory, so the gate is handed the
      // rig info and declared durations a build hands it; the wind probe is written by its own builder.
      const subjects: Array<{ label: string; opts: Options }> = [];
      mkdirSync(join(work, 'probe'));
      const probe = buildWindProbe(join(work, 'probe'));
      if ('why' in probe) probes.push(probe.why);
      else subjects.push({ label: 'the wind probe', opts: { rigPath: join(work, 'probe', 'rig.json'), motionPath: join(work, 'probe', 'motion.json'), outDir: join(work, 'probe', 'gate') } });
      const look = resolve(ROOT, 'gallery', 'look');
      subjects.push({ label: 'gallery/look', opts: { rigPath: join(look, 'rig.json'), motionPath: join(look, 'motion.json'), outDir: join(work, 'look') } });
      for (const { label, opts } of subjects) {
        const result = compile(opts);
        const { skeletonText, atlasText } = result;
        const out = opts.outDir;
        const modelText = threadedModel(result, atlasText);
        const records = (JSON.parse(skeletonText) as { constraints: Array<Record<string, unknown>> }).constraints.filter((c) => c.type === 'physics');
        if (records.length === 0) {
          probes.push(`${label} declares no physics constraint, so nothing here reads the clause`);
          continue;
        }
        const gateInput = { atlasDir: out, modelText, rig: result.rig, declaredDurations: result.declaredDurations, profile: 'spine' as const };
        const report = validate({ skeletonText, atlasText, ...gateInput });
        if (!report.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE') || report.failures.length > 0) {
          probes.push(`${label}: A23 ${report.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE') ? 'passed' : 'did NOT pass'}, ${report.failures.length} failure(s): ${report.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`);
        }
        const rows = records.map((c) => {
          const at = physicsStepStability(physicsValue(c, 'strength'), 1 / physicsValue(c, 'mass'), physicsValue(c, 'damping'), 1 / physicsValue(c, 'fps'));
          if (!at.stable) probes.push(`${label}: physics "${String(c.name)}" is past its own bound (k ${at.k} against ${at.bound}) and A23 did not say so`);
          return `${String(c.name)} k ${at.k.toFixed(4)} < ${at.bound.toFixed(4)} (k/bound ${(at.k / at.bound).toFixed(4)})`;
        });
        // The same build, its first constraint moved just past its own bound.
        const name = String(records[0].name);
        const past = strengthOnTheStabilityBound(records[0]) * (1 + 1e-9);
        const brokenText = editJson(skeletonText, (j) => {
          const c = (j as { constraints: Array<Record<string, unknown>> }).constraints.find((x) => x.type === 'physics' && x.name === name);
          if (c !== undefined) c.strength = past;
        });
        const broken: Artifacts = { skeletonText: brokenText, atlasText };
        const refused = validate(
          { ...broken, ...gateInput },
          {
            forge: (doc) => {
              const c = (doc.constraints as DocRecord[]).find((x) => x.kind === 'physics' && x.name === name);
              if (c !== undefined) c.strength = past;
            },
          },
        );
        const said = oneStabilityLine(refused, broken, (n) => `physics "${n}" has strength `);
        if (!said.held) probes.push(`${label}: "${name}" moved one part in 10⁹ past its bound was not refused once by name — ${said.read}`);
        seen.push(`${label}: A23 PASS over ${records.length} constraint(s) — ${rows.join(', ')}; "${name}" one part in 10⁹ past its bound refused once by name`);
      }
      if (seen.length < 2 && probes.length === 0) probes.push(`${seen.length} of the 2 subjects were read`);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
    say(
      'T116_A23_PASSES_GALLERY_LOOK_AND_THE_WIND_PROBE_UNDER_THE_STEP_STABILITY_BOUND_AND_REFUSES_EACH_MOVED_JUST_PAST_IT',
      probes.length === 0,
      probeDetail(probes.length === 0, probes, seen.join('; '), (count) => `${count} clause(s) of the stability control did not hold:`),
      'issue #1416: the clause has mutants on the overlay probe; this is its positive control on the physics rigs CO56 ' +
        'walks under wind, read per constraint, with the planted twin that shows the PASS was a reading and not a skip',
    );
  }

  return bad;
}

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

/**
 * `gateProbeArtifacts`, but a refusal comes back as a string instead of taking
 * the run down.
 *
 * The four controls that use it are positive ones — they assert that a legal
 * construct compiles — and a positive control whose compile throws would abort
 * the suite at the first one, hiding the state of the other three. The message is
 * what a reader needs either way, so it is returned rather than raised.
 */
function gateProbeOrRefusal(
  dirs: ProbeDirs,
  motion: Record<string, unknown>,
  capture: Array<Record<string, unknown>>,
): { report: ReturnType<typeof validate> | null; refused: string | null } {
  try {
    const report = gateProbeArtifacts(dirs, motion, (skeleton) => {
      capture.push(skeleton);
    });
    return { report, refused: null };
  } catch (err) {
    return { report: null, refused: err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}` };
  }
}

/**
 * One emitted deform key of the `move` animation, or undefined if the skeleton
 * carries none.
 *
 * Undefined rather than a throw because the callers are controls: a compile that
 * emitted no key at all has to reach `say` as a red line that prints why, not as
 * an exception that takes the suite with it.
 */
function emittedDeformKey(
  skeleton: Record<string, unknown> | undefined,
  slot: string,
  index: number,
): Record<string, unknown> | undefined {
  if (skeleton === undefined) return undefined;
  const animations = skeleton.animations as Record<string, Record<string, unknown>> | undefined;
  if (animations?.move === undefined) return undefined;
  return deformKeysOf(animations.move, slot)[index];
}

export { runConstraintAndDeformSuite };
