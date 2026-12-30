import { docAnimationConstraints } from '../../support/document-timeline-probes.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { TIMELINE_RIG, timelinePosable, poseAtSample, deformKeysOf } from '../../support/timeline-pose-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { timelineMotion } from '../../support/rig-fixture-variants.ts';
import { gateProbe } from '../../support/gate-probe.ts';
import { IkConstraint, TransformConstraint } from '@esotericsoftware/spine-core';
import { worldVertex } from '../../support/mesh-geometry-probes.ts';
import { compile } from '../../../src/compile.ts';
import { join } from 'node:path';
import { refusal, type ProbeDirs } from '../../support/probe-refusal.ts';
import { gateProbeArtifacts } from '../../support/probe-build.ts';
import { type Say, near, gateProbeOrRefusal } from './probes.ts';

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

export function runTimelines(say: Say, dirs: ProbeDirs): void {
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
}
