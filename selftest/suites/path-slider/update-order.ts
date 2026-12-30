import { writeProbeRig } from '../../support/probe-rig.ts';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { compile } from '../../../src/compile.ts';
import { posableFromText } from '../../../src/render.ts';
import {
  Skeleton, Physics, PathConstraint, IkConstraint, type SkeletonData, PhysicsConstraint,
  TransformConstraint,
} from '@esotericsoftware/spine-core';
import { probeDetail } from '../../support/report.ts';
import { docAnimationConstraints } from '../../support/document-timeline-probes.ts';
import { validate, threadedModel } from '../../support/supplier-journal.ts';
import { PROBE_DEFAULT_SKIN } from './slider-pair.ts';
import type { createContext } from './context.ts';
import type { runGrid } from './grid.ts';
import type { runDials, ComposedDial } from './dials.ts';
import type { runWorld } from './world-and-driven-dials.ts';
import type { runVocabulary } from './vocabulary.ts';

export function runUpdateOrder(
  { say }: ReturnType<typeof createContext>,
  { GRID_DURATION, GRID_YAW, dialSamples, GRID_FLOAT_OPS }: ReturnType<typeof runGrid>,
  { gateDials, dialConstraint, poseDialProperty }: ReturnType<typeof runDials>,
  {
    DRIVEN_RULE, authorityCells, authorityDeclared, authoritySwapped, AUTHORITY_DIALS, timeAsDead,
    swapped, AUTHORITY_DRIVER, AUTHORITY_DRIVEN, declared, authorityFloor, timeBefore, timeAfter,
    authorityRows, RESIDUAL_BONES, rampCarrying, AUTHORITY_TOP, carriedSlider, TIME_DRIVEN_ROTATE,
    TIME_DRIVEN_TO,
  }: ReturnType<typeof runWorld>,
  { RIDE, PATH_SPINE, JIGGLE }: ReturnType<typeof runVocabulary>,
): void {
  // =========================================================================
  // 6. the array is the UPDATE order too, and now something says so (#658)
  // =========================================================================
  //
  // 🚨 `PS139` and `PS140` above measured a dead axis under a green gate: with
  // the two `constraints` entries swapped, a dial that drives another slider's
  // `mix` or `time` writes into a pose whose only reader has already run, and
  // the driven axis does not move at any reading of either dial. Nothing
  // refused it, and `A40` could not — a slider whose `mix` is keyed leaves its
  // population by construction, which is why the hole is exactly the shape of
  // that exclusion. `A42` is the refusal and this holds it to those two grids.
  //
  // ⭐ **The plant is the data.** The refused rig and the accepted one are the
  // same two sliders, the same animations, the same keys, in the other array
  // order — so a rule reading anything but the two constraint indices could not
  // turn with them, and neither could one that read the flags, the mapping or
  // the animation names.
  //
  // 🔒 The three states are all asserted, because the failure mode here is a
  // rule that reports green where it has nothing to compare: the downward pair
  // is a measured PASS, the upward pair a FAIL by name, and a pair with no
  // driving key at all a SKIP that names the absence.
  const drivenRefusal = (report: ReturnType<typeof validate>): string | null =>
    report.failures.find((one) => one.assertion === DRIVEN_RULE)?.detail ?? null;
  /** How far the DRIVEN dial moves the shared bone, per reading of the driving dial — the axis the card calls dead. */
  const drivenTravel = (cells: ReturnType<typeof authorityCells>): number[] => {
    const byDriver = new Map<number, number[]>();
    for (const cell of cells) byDriver.set(cell.at[0], [...(byDriver.get(cell.at[0]) ?? []), cell.rotate]);
    return [...byDriver.values()].map((row) => Math.max(...row) - Math.min(...row));
  };
  const declaredTravel = drivenTravel(authorityDeclared);
  const swappedTravel = drivenTravel(authoritySwapped);
  const unkeyedPair = gateDials(AUTHORITY_DIALS);
  const unkeyedSkip = unkeyedPair.skipped.find((one) => one.assertion === DRIVEN_RULE);
  const timeStored = Math.max(...timeAsDead.map((cell) => Math.abs(cell.time)));
  const orderProbes: string[] = [
    ...(drivenRefusal(swapped.report) === null
      ? [`with the \`mix\` pair swapped A42 did not refuse this rig by that name — it said: ${swapped.report.failures.map((one) => one.assertion).join(', ') || 'nothing at all'}`]
      : []),
    ...[AUTHORITY_DRIVER.name, AUTHORITY_DRIVEN.name, '`mix`', 'constraints[0]', 'constraints[1]'].flatMap((term) =>
      (drivenRefusal(swapped.report) ?? '').includes(term) ? [] : [`the \`mix\` refusal does not name ${term}`],
    ),
    ...(declared.report.failures.length === 0 ? [] : [`the declared order does not gate green: ${declared.report.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`]),
    ...(declared.report.passed.includes(DRIVEN_RULE) ? [] : ['A42 did not MEASURE the declared order — a rule that only ever refuses or skips has no positive control here']),
    ...(Math.max(...swappedTravel) > authorityFloor
      ? [`with the array swapped the driven dial still moves the bone by ${Math.max(...swappedTravel).toExponential(3)}, so "dead" is not what this fixture poses`]
      : []),
    ...(Math.max(...declaredTravel) > authorityFloor
      ? []
      : ['the driven dial moves the bone on NEITHER order, so the travel comparison cannot see which one the refusal is about']),
    ...(drivenRefusal(timeBefore.report) === null
      ? ['with the carried slider FIRST in the array A42 did not refuse the `time` rig by that name']
      : []),
    ...[...(drivenRefusal(timeBefore.report) === null ? [] : ['carried', '`time`'])].flatMap((term) =>
      (drivenRefusal(timeBefore.report) ?? '').includes(term) ? [] : [`the \`time\` refusal does not name ${term}`],
    ),
    ...(drivenRefusal(timeAfter.report) === null ? [] : ['A42 refuses the `time` pair in the order that WORKS, which PS140 poses as the sum']),
    ...(timeStored > 0
      ? []
      : ['the carried slider holds time 0 at every cell of the dead order, so this fixture cannot tell a value written and unread from one never written']),
    ...(unkeyedSkip === undefined
      ? [`two dials that key no slider at all left A42 ${unkeyedPair.passed.includes(DRIVEN_RULE) ? 'PASSING over nothing' : 'with no row of its own'}`]
      : []),
    ...(unkeyedSkip !== undefined && !unkeyedSkip.reason.includes('drives a constraint') ? [`the empty-population skip does not say what is absent: ${unkeyedSkip.reason}`] : []),
  ];
  const orderHeld = orderProbes.length === 0;
  say(
    'PS156_A_DIAL_THAT_DRIVES_A_SLIDER_THE_ARRAY_HAS_ALREADY_RUN_IS_REFUSED_BY_NAME_AND_THE_SAME_PAIR_REORDERED_IS_NOT',
    orderHeld,
    probeDetail(
      orderHeld,
      orderProbes,
      `the two dials of PS139, in both array orders and with nothing else changed: declared, A42 MEASURES the pair and ` +
        `passes, and the driven dial moves the shared bone by up to ${Math.max(...declaredTravel).toFixed(6)}° across the ` +
        `${declaredTravel.length} readings of the driver; swapped, A42 refuses by name and that same travel is ` +
        `${Math.max(...swappedTravel).toExponential(3)} against a float64 floor of ${authorityFloor.toExponential(3)} — dead at ` +
        `every one of the ${authorityRows.length} cells. The \`time\` pair of PS140 answers the same way round: refused with the ` +
        `carried slider first, accepted with it last, and in the refused order its pose still holds up to ` +
        `${timeStored.toFixed(6)} of driven time that nothing reads. A pair whose animations key no slider at all is a SKIP ` +
        `naming the absence, never a pass: "${unkeyedSkip?.reason ?? 'no skip'}"`,
      (count) => `${count} clause(s) of the update-order rule did not hold:`,
    ),
    'issue #658. The refusal had to be keyed on the two constraint INDICES and on nothing else, which is why both halves ' +
      'are the same rig: the fixture the rule refuses and the fixture it accepts differ only in the order of two array ' +
      'entries, so a rule reading the flags, the mapping, the animation names or the arithmetic would be green on both or ' +
      'red on both. The travel clause is two-sided for the reason the doctrine gives: "the axis is dead" is only a ' +
      'measurement if the same grid shows it alive in the other order, and the stored-time clause is what separates a ' +
      'value written and never read from one that was never written — the pose holds the number either way, and only the ' +
      'bone says which',
  );

  // =========================================================================
  // 7. the same rule with the two indices equal — a slider driving itself
  // =========================================================================
  //
  // 🚨 `Slider.update` reads `appliedPose.mix` as the alpha it hands
  // `animation.apply`, and `appliedPose.time` as the time it applies at, BEFORE
  // that animation runs. So a slider keying its own `mix` or `time` is the
  // upward case with the indices equal, and the mix shape is the one `A37`
  // cannot see: it asks whether ANY animation keys the slider's `mix` above 0
  // (`sliderSwitchedOn`, which replaced `keyedBy` in #752 and kept this blind
  // spot), and the slider's own animation is one of them — so a slider muted at setup
  // that keys its own `mix` up reports green and never runs at all.
  //
  // ⚠️ What A37 says about the self-keying rig is PRINTED and not asserted. A
  // repaired A37 that saw through that reading would refuse it too, and a clause
  // requiring today's silence would go red on that improvement. What IS
  // asserted is A37's own case — the same rig with no such key anywhere — which
  // this change does not touch.
  const selfRun = (
    order: ComposedDial[],
    motion: Record<string, unknown>,
    patch: Record<string, unknown>,
    patched: ComposedDial,
  ): { data: SkeletonData; report: ReturnType<typeof validate> } => {
    const dirs = writeProbeRig({
      bones: RESIDUAL_BONES,
      constraints: order.map((dial) => dialConstraint(dial, dial === patched ? patch : {})),
    });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
    const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    return {
      data: posableFromText(built.skeletonText, built.atlasText, dirs.outDir).data,
      report: validate({
        skeletonText: built.skeletonText,
        atlasText: built.atlasText,
        atlasDir: dirs.outDir,
        declaredDurations: built.declaredDurations,
        modelText: threadedModel(built, built.atlasText),
        rig: built.rig,
        profile: 'spine',
      }),
    };
  };
  /** The same pair, with the `mix` key moved onto the muted slider's OWN animation. */
  const selfKeyMotion = (extra: Array<Record<string, unknown>>): Record<string, unknown> => ({
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: {},
    animations: {
      [`${AUTHORITY_DRIVER.name}-pose`]: rampCarrying(AUTHORITY_DRIVER.rotate, AUTHORITY_DRIVER.x, []),
      [`${AUTHORITY_DRIVEN.name}-pose`]: rampCarrying(AUTHORITY_DRIVEN.rotate, AUTHORITY_DRIVEN.x, extra),
    },
  });
  const selfKeyed = selfRun(
    AUTHORITY_DIALS,
    selfKeyMotion([{ slider: AUTHORITY_DRIVEN.name, property: 'mix', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [AUTHORITY_TOP] }] }]),
    { mix: 0 },
    AUTHORITY_DRIVEN,
  );
  // A37's own case: the same rig with that key nowhere at all.
  const noKeyAtAll = selfRun(AUTHORITY_DIALS, selfKeyMotion([]), { mix: 0 }, AUTHORITY_DRIVEN);
  const selfTravel = drivenTravel(authorityCells(selfKeyed.data, () => 0));
  const selfMix = Math.max(...authorityCells(selfKeyed.data, () => 0).map((cell) => cell.mix));
  const a37On = (report: ReturnType<typeof validate>): string | null =>
    report.failures.find((one) => one.assertion === 'A37_SLIDER_CONSTRAINT_EFFECTIVE')?.detail ?? null;
  // The bone-less half: a carried slider whose own animation keys its own `time`.
  const selfTime = (() => {
    const dirs = writeProbeRig({ bones: RESIDUAL_BONES, constraints: [carriedSlider] });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(
      motionPath,
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          archetype: 'static_probe',
          cut: 'static_probe',
          easings: {},
          animations: {
            'carried-pose': {
              duration: GRID_DURATION,
              loop: false,
              tracks: [
                { bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [TIME_DRIVEN_ROTATE] }] },
                { slider: 'carried', property: 'time', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [TIME_DRIVEN_TO[0]] }] },
              ],
            },
          },
        },
        null,
        2,
      )}\n`,
    );
    const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    return validate({
      skeletonText: built.skeletonText,
      atlasText: built.atlasText,
      atlasDir: dirs.outDir,
      declaredDurations: built.declaredDurations,
      modelText: threadedModel(built, built.atlasText),
      rig: built.rig,
      profile: 'spine',
    });
  })();
  const selfProbes: string[] = [
    ...(drivenRefusal(selfKeyed.report) === null
      ? [`a slider keying its OWN \`mix\` was not refused by name — A42 reported ${selfKeyed.report.passed.includes(DRIVEN_RULE) ? 'PASS' : 'nothing'}`]
      : []),
    ...['its own', AUTHORITY_DRIVEN.name, '`mix`'].flatMap((term) =>
      (drivenRefusal(selfKeyed.report) ?? '').includes(term) ? [] : [`the self-drive refusal does not name ${term}`],
    ),
    ...(Math.max(...selfTravel) > authorityFloor
      ? [`the self-keyed slider still moves the bone by ${Math.max(...selfTravel).toExponential(3)}, so the rig it refuses is not dead`]
      : []),
    ...(selfMix > authorityFloor
      ? [`the self-keyed slider's own \`mix\` reaches ${selfMix.toExponential(3)}, so the key it writes is being read after all`]
      : []),
    ...(a37On(noKeyAtAll.report) === null
      ? ['A37 no longer refuses a slider muted at setup with nothing keying its mix — its own case has moved, and this change did not touch it']
      : []),
    ...(drivenRefusal(noKeyAtAll.report) === null ? [] : ['A42 fires on a rig where no slider keys a slider at all, so it is not reading the key it says it is']),
    ...(drivenRefusal(selfTime) === null ? ['a bone-less slider keying its OWN `time` was not refused by name'] : []),
    ...(declared.report.passed.includes(DRIVEN_RULE) && declared.report.failures.length === 0
      ? []
      : ['the repair the message names — key it from a slider earlier in the array — is not green on the same two dials, so the refusal names an advice this file cannot show works']),
    ...(Math.max(...declaredTravel) > authorityFloor
      ? []
      : ['and the repaired rig poses no travel either, so nothing here distinguishes the repair from the defect']),
  ];
  const selfHeld = selfProbes.length === 0;
  say(
    'PS157_A_SLIDER_THAT_KEYS_ITS_OWN_MIX_OR_TIME_IS_THE_SAME_REFUSAL_WITH_THE_TWO_INDICES_EQUAL',
    selfHeld,
    probeDetail(
      selfHeld,
      selfProbes,
      `a slider muted at setup whose OWN animation keys its \`mix\` from 0 to ${AUTHORITY_TOP}: A42 refuses it by name, and ` +
        `the rig it refuses poses ${Math.max(...selfTravel).toExponential(3)} of travel on that axis over ` +
        `${authorityRows.length} cells while the slider's own \`mix\` never leaves ${selfMix.toExponential(3)} — \`update\` ` +
        `returns on mix 0 before the animation that would raise it is applied. The bone-less \`time\` spelling is refused the ` +
        `same way. ⚠️ A37 says ${a37On(selfKeyed.report) === null ? 'NOTHING about that rig' : `"${a37On(selfKeyed.report)}"`} — ` +
        `reported and not gated, because it asks whether any animation keys the mix above 0 and the slider's own is one ` +
        `of them; its own case is unmoved, and the same rig with no such key anywhere is still refused: "` +
        `${a37On(noKeyAtAll.report)}". The repair the message names is the pair of PS139 in declared order, which passes here ` +
        `with up to ${Math.max(...declaredTravel).toFixed(6)}° of travel on the axis the refused rig leaves dead`,
      (count) => `${count} clause(s) of the self-drive rule did not hold:`,
    ),
    'issue #658 asks what A37 says about a slider keying its own `mix`, and the answer is the reason this shape is A42\'s ' +
      'and not A37\'s: A37 would have to ask WHICH animation carries the key, and the clause it has asks only whether one ' +
      'exists — so the rig reports green and the slider never runs. Putting it here keeps one rule for one mechanism (a ' +
      'write the update order puts after its only read) rather than splitting it across two assertions by whether the two ' +
      'indices happen to be equal, and it leaves A37 exactly as it was, which the unkeyed half asserts. The travel and the ' +
      "slider's own `mix` are both required, because a dead axis with a live `mix` would mean the key IS read and this " +
      'refusal is wrong',
  );

  // =========================================================================
  // 8. every OTHER constraint a dial can key, in both array orders (#665)
  // =========================================================================
  //
  // 🚨 #658 named the slider→slider shape and its own landing measured that the
  // same dead write reaches ANY earlier constraint. The `constraints` array is
  // the update order for every kind — `Skeleton.updateCache` walks it and each
  // constraint's `sort` pushes itself as it is reached, while `sortBone` pushes
  // bones and never a constraint — and every kind opens its `update` by reading
  // its own applied pose. So a dial keying an ik mix, a path `position`, a
  // physics `wind` or another slider's `mix` is read only when the constraint
  // comes LATER in the array.
  //
  // ⭐ What made that a card rather than a paragraph is that the constraint's
  // own pose holds the composed number EITHER way: the census above sat in the
  // dead order and measured the right arithmetic over a value nothing read.
  // Both halves are required below — the pose identical in both orders, and
  // what the constraint drives dead in one of them.
  //
  // 🔒 The plant is the data, as `PS156`'s is: the refused rig and the accepted
  // one are the same constraint, the same dial, the same animation and the same
  // keys, in the other array order. A rule reading the kind, the flags, the
  // animation names or the arithmetic would be green on both or red on both.
  const DRIVEN_TOP = 1;
  const DRIVEN_WIND = 400;
  const DRIVEN_PATH_TO = 0.9;
  const DRIVEN_DIAL: ComposedDial = { name: 'dial', bone: 'yaw-dial', property: 'rotate', dial: GRID_YAW, rotate: 0, x: 0, steps: 5 };
  const drivenReadings = dialSamples(DRIVEN_DIAL.dial, DRIVEN_DIAL.steps);
  /** One constraint a dial's animation can key, and the two readings that tell the orders apart. */
  interface DrivenKind {
    /** The word `A42`'s message uses for the kind, and the runtime class it names. */
    word: string;
    runtime: string;
    /** The property as the motion spec spells it — which the message has to carry. */
    property: string;
    constraint: Record<string, unknown>;
    /** Rig blocks this constraint needs beside the bones. */
    rig?: Record<string, unknown>;
    /** The animation the dial applies. */
    animation: Record<string, unknown>;
    /** The constraint's own pose value: written in BOTH orders, which is the clause that separates a dead write from an absent one. */
    pose: (skeleton: Skeleton) => number;
    /** What the constraint drives — the only reading the array order changes. */
    drives: (skeleton: Skeleton) => number;
    /** Frames of simulation before a reading. Physics is the one kind with state of its own, and 30 frames is what lets it show. */
    frames: number;
  }
  const worldAngleOf = (skeleton: Skeleton, bone: string): number => {
    const pose = skeleton.bones.find((one) => one.data.name === bone)!.appliedPose;
    return (Math.atan2(pose.c, pose.a) * 180) / Math.PI;
  };
  const worldXOf = (skeleton: Skeleton, bone: string): number => skeleton.bones.find((one) => one.data.name === bone)!.appliedPose.worldX;
  const DRIVEN_KINDS: DrivenKind[] = [
    {
      word: 'ik',
      runtime: 'IkConstraint',
      property: 'ik',
      constraint: { name: 'leg-ik', type: 'ik', bones: ['thigh', 'shin'], target: 'foot-target', mix: 0 },
      animation: {
        duration: GRID_DURATION,
        loop: false,
        tracks: [],
        ik: [{ constraint: 'leg-ik', keys: [{ t: 0, mix: 0 }, { t: GRID_DURATION, mix: DRIVEN_TOP }] }],
      },
      pose: (skeleton) => skeleton.findConstraint('leg-ik', IkConstraint)!.appliedPose.mix,
      drives: (skeleton) => skeleton.bones.find((one) => one.data.name === 'shin')!.appliedPose.worldY,
      frames: 1,
    },
    {
      word: 'transform',
      runtime: 'TransformConstraint',
      property: 'transform',
      constraint: { name: 'aim-shin', type: 'transform', bones: ['shin'], source: 'aim', properties: { rotate: { to: { rotate: {} } } }, mixRotate: 0 },
      animation: {
        duration: GRID_DURATION,
        loop: false,
        tracks: [],
        transform: [{ constraint: 'aim-shin', keys: [{ t: 0, mixRotate: 0 }, { t: GRID_DURATION, mixRotate: DRIVEN_TOP }] }],
      },
      pose: (skeleton) => skeleton.findConstraint('aim-shin', TransformConstraint)!.appliedPose.mixRotate,
      drives: (skeleton) => worldAngleOf(skeleton, 'shin'),
      frames: 1,
    },
    {
      word: 'path',
      runtime: 'PathConstraint',
      property: 'position',
      constraint: RIDE,
      rig: {
        slots: [
          { name: 'block', bone: 'block', attachment: 'block' },
          { name: 'marker', bone: 'block', attachment: 'marker' },
          { name: 'track', bone: 'root', attachment: 'track' },
        ],
        skins: { default: { ...PROBE_DEFAULT_SKIN, track: { track: PATH_SPINE } } },
      },
      animation: {
        duration: GRID_DURATION,
        loop: false,
        tracks: [
          { path: 'ride', property: 'position', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [DRIVEN_PATH_TO] }] },
          { path: 'ride', property: 'mix', keys: [{ t: 0, v: [0, 0, 0] }, { t: GRID_DURATION, v: [DRIVEN_TOP, DRIVEN_TOP, DRIVEN_TOP] }] },
        ],
      },
      pose: (skeleton) => skeleton.findConstraint('ride', PathConstraint)!.appliedPose.position,
      drives: (skeleton) => worldXOf(skeleton, 'rider'),
      frames: 1,
    },
    {
      word: 'physics',
      runtime: 'PhysicsConstraint',
      property: 'wind',
      constraint: JIGGLE,
      animation: {
        duration: GRID_DURATION,
        loop: false,
        tracks: [{ physics: 'jiggle', property: 'wind', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [DRIVEN_WIND] }] }],
      },
      pose: (skeleton) => skeleton.findConstraint('jiggle', PhysicsConstraint)!.appliedPose.wind,
      drives: (skeleton) => worldXOf(skeleton, 'tip'),
      frames: 30,
    },
  ];
  /** The two array orders, by the only thing that differs between them. */
  const drivenRun = (
    kind: DrivenKind,
    constraintFirst: boolean,
    constraintPatch: Record<string, unknown> = {},
  ): { data: SkeletonData; report: ReturnType<typeof validate> } => {
    const constraint = { ...kind.constraint, ...constraintPatch };
    const dirs = writeProbeRig({
      bones: RESIDUAL_BONES,
      ...(kind.rig ?? {}),
      constraints: constraintFirst ? [constraint, dialConstraint(DRIVEN_DIAL)] : [dialConstraint(DRIVEN_DIAL), constraint],
    });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(
      motionPath,
      `${JSON.stringify(
        { spec: 'rigc-motion/1', archetype: 'static_probe', cut: 'static_probe', easings: {}, animations: { [`${DRIVEN_DIAL.name}-pose`]: kind.animation } },
        null,
        2,
      )}\n`,
    );
    const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    return {
      data: posableFromText(built.skeletonText, built.atlasText, dirs.outDir).data,
      report: validate({
        skeletonText: built.skeletonText,
        atlasText: built.atlasText,
        atlasDir: dirs.outDir,
        declaredDurations: built.declaredDurations,
        modelText: threadedModel(built, built.atlasText),
        rig: built.rig,
        profile: 'spine',
      }),
    };
  };
  const drivenSweep = (kind: DrivenKind, data: SkeletonData): Array<{ at: number; pose: number; drives: number }> =>
    drivenReadings.map((at) => {
      const skeleton = new Skeleton(data);
      skeleton.setupPose();
      poseDialProperty(skeleton, DRIVEN_DIAL.bone, DRIVEN_DIAL.property, at);
      for (let frame = 0; frame < kind.frames; frame++) {
        skeleton.update(1 / 60);
        skeleton.updateWorldTransform(Physics.update);
      }
      return { at, pose: kind.pose(skeleton), drives: kind.drives(skeleton) };
    });
  const drivenSpan = (values: number[]): number => Math.max(...values) - Math.min(...values);
  /** `kindFloatFloor`'s own derivation, taken off the readings a sweep produced rather than off a dial's amplitudes. */
  const drivenFloorOf = (values: number[]): number => Math.max(1, ...values.map((one) => Math.abs(one))) * Number.EPSILON * GRID_FLOAT_OPS;
  const drivenRows: string[] = [];
  const drivenSays: string[] = [];
  for (const kind of DRIVEN_KINDS) {
    const name = String(kind.constraint.name);
    const dead = drivenRun(kind, true);
    const live = drivenRun(kind, false);
    const deadCells = drivenSweep(kind, dead.data);
    const liveCells = drivenSweep(kind, live.data);
    const deadDrives = deadCells.map((cell) => cell.drives);
    const liveDrives = liveCells.map((cell) => cell.drives);
    const floor = drivenFloorOf([...deadDrives, ...liveDrives]);
    const poseFloor = drivenFloorOf(deadCells.map((cell) => cell.pose));
    const refusal = drivenRefusal(dead.report);
    const poseApart = Math.max(...deadCells.map((cell, i) => Math.abs(cell.pose - liveCells[i].pose)));
    drivenRows.push(
      ...(refusal === null
        ? [`${kind.word} constraint "${name}" declared BEFORE the dial is not refused by A42 — the gate said: ${dead.report.failures.map((one) => one.assertion).join(', ') || 'nothing at all'}`]
        : [`constraints[0]`, `constraints[1]`, name, DRIVEN_DIAL.name, `\`${kind.property}\``, `${kind.word} constraint`, `\`${kind.runtime}.update\``].flatMap((term) =>
            refusal.includes(term) ? [] : [`the ${kind.word} refusal does not name ${term}`],
          )),
      ...(live.report.failures.length === 0 ? [] : [`${kind.word} constraint "${name}" declared AFTER the dial does not gate green: ${live.report.failures.map((one) => `${one.assertion}: ${one.detail}`).join('; ')}`]),
      ...(live.report.passed.includes(DRIVEN_RULE) ? [] : [`A42 did not MEASURE the ${kind.word} pair in the order that works — a rule that only ever refuses or skips has no positive control on this kind`]),
      ...(drivenSpan(deadDrives) > floor
        ? [`with the ${kind.word} constraint first the dial still moves what it drives by ${drivenSpan(deadDrives).toExponential(3)}, so "dead" is not what this fixture poses`]
        : []),
      ...(drivenSpan(liveDrives) > floor
        ? []
        : [`with the ${kind.word} constraint last the dial moves what it drives by nothing either, so the comparison cannot see which order the refusal is about`]),
      ...(poseApart > poseFloor
        ? [`the ${kind.word} constraint's own pose is not the same in both orders (${poseApart.toExponential(3)} apart), so the refused rig fails to write rather than failing to be read`]
        : []),
      ...(drivenSpan(deadCells.map((cell) => cell.pose)) > poseFloor
        ? []
        : [`the ${kind.word} constraint's own pose never moves in the refused order, so this fixture cannot tell a value written and unread from one never written`]),
    );
    drivenSays.push(
      `${kind.word} "${name}" — \`${kind.property}\` posed ${deadCells[0].pose.toFixed(6)}..${deadCells[deadCells.length - 1].pose.toFixed(6)} in BOTH orders ` +
        `(${poseApart.toExponential(3)} apart), what it drives ${drivenSpan(deadDrives).toExponential(3)} with the constraint first against ` +
        `${drivenSpan(liveDrives).toExponential(3)} with it last`,
    );
  }
  const drivenHeld = drivenRows.length === 0;
  say(
    'PS158_A_DIAL_THAT_DRIVES_AN_IK_TRANSFORM_PATH_OR_PHYSICS_CONSTRAINT_THE_ARRAY_HAS_ALREADY_RUN_IS_REFUSED_TOO',
    drivenHeld,
    probeDetail(
      drivenHeld,
      drivenRows,
      `${DRIVEN_KINDS.length} kinds of constraint a dial's animation can key, each compiled twice — once declared before the ` +
        `dial and once after it, with nothing else changed — and read at ${drivenReadings.length} positions of the dial: ` +
        `${drivenSays.join('; ')}. ⇒ the constraint's own pose holds the same ramp whichever way round the array is written, ` +
        `and what the constraint DRIVES is dead in one of them: A42 refuses every upward pair by name, naming both array ` +
        `indices, the property, the kind and the runtime class whose \`update\` does the reading, and MEASURES every ` +
        `downward one, which gates green. The float64 floor is derived per kind from the readings themselves`,
      (count) => `${count} clause(s) of the update-order rule did not hold on a constraint that is not a slider:`,
    ),
    'issue #665: #658 stated the rule for a slider driving a slider and its own landing measured that the hole is the ' +
      'whole `constraints` array — an ik mix, a path `position`, a physics `wind` keyed from a dial that updates after ' +
      'them is a write nothing reads, and the tree\'s own census fixtures sat in exactly that order. The two-sided pose ' +
      'is what makes the refusal a measurement rather than a reading of the runtime\'s source: the same rig, the same ' +
      'keys, the two array orders, and one of them poses a dead axis. The pose clause is the other half — the value IS ' +
      'written in both orders, so a rule that fired on "the key did nothing" would be describing a different defect',
  );

  // =========================================================================
  // 9. the one spelling the card asked for that a reorder does not repair
  // =========================================================================
  //
  // 🚨 `physics` `reset` is in the card's population and is refuted here.
  // `PhysicsConstraintResetTimeline` writes no pose at all — `constraint.reset()`
  // sets fields on the constraint object, which `resetConstrained` never touches
  // — and it fires only when a frame time is CROSSED. A slider applies its
  // animation with its own `p.time` as both `lastTime` and `time`, so nothing is
  // ever crossed and the key does nothing in EITHER array order. Refusing it
  // with A42's sentence would name a reorder that repairs nothing, so the rule
  // leaves it out and the SKIP says what it found instead.
  //
  // 🔒 The measurement is the pose and not a counter: the fixture lags a physics
  // constraint behind a bone the same animation turns, which is exactly what a
  // reset destroys — and posing the same skeleton under `Physics.reset` shows
  // that reading go to zero, so a reset that HAD fired would be visible here.
  // ⚠️ What A42 says about the rig is printed rather than gated, because a later
  // rule that refuses this spelling for what it really is would be an
  // improvement and a clause requiring today's silence would go red on it.
  const RESET_FRAMES = 3;
  const RESET_TURN = 60;
  const resetAnimation = (keyed: boolean): Record<string, unknown> => ({
    duration: GRID_DURATION,
    loop: false,
    tracks: [
      { bone: 'block', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [RESET_TURN] }] },
      ...(keyed ? [{ physics: 'jiggle', property: 'reset', keys: [{ t: 0, v: null }, { t: GRID_DURATION, v: null }] }] : []),
    ],
  });
  const resetRun = (keyed: boolean, constraintFirst: boolean): { data: SkeletonData; report: ReturnType<typeof validate> } => {
    const dirs = writeProbeRig({
      bones: RESIDUAL_BONES,
      constraints: constraintFirst ? [JIGGLE, dialConstraint(DRIVEN_DIAL)] : [dialConstraint(DRIVEN_DIAL), JIGGLE],
    });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(
      motionPath,
      `${JSON.stringify(
        { spec: 'rigc-motion/1', archetype: 'static_probe', cut: 'static_probe', easings: {}, animations: { [`${DRIVEN_DIAL.name}-pose`]: resetAnimation(keyed) } },
        null,
        2,
      )}\n`,
    );
    const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    return {
      data: posableFromText(built.skeletonText, built.atlasText, dirs.outDir).data,
      report: validate({
        skeletonText: built.skeletonText,
        atlasText: built.atlasText,
        atlasDir: dirs.outDir,
        declaredDurations: built.declaredDurations,
        modelText: threadedModel(built, built.atlasText),
        rig: built.rig,
        profile: 'spine',
      }),
    };
  };
  /**
   * How far the physics constraint has pulled the bone away from where the same
   * frames put it with no physics at all.
   *
   * 🔒 The dial is TURNED across the frames rather than held at a reading:
   * physics reacts to movement, so a held pose settles and lags by nothing —
   * and a fixture that lags by nothing is one a reset could not be seen in.
   */
  const resetLag = (data: SkeletonData, at: number, physics: Physics): number => {
    const tipAt = (mode: Physics): { x: number; y: number } => {
      const skeleton = new Skeleton(data);
      skeleton.setupPose();
      for (let frame = 0; frame < RESET_FRAMES; frame++) {
        poseDialProperty(skeleton, DRIVEN_DIAL.bone, DRIVEN_DIAL.property, (at * (frame + 1)) / RESET_FRAMES);
        skeleton.update(1 / 60);
        skeleton.updateWorldTransform(mode);
      }
      const tip = skeleton.bones.find((one) => one.data.name === 'tip')!.appliedPose;
      return { x: tip.worldX, y: tip.worldY };
    };
    const held = tipAt(physics);
    const free = tipAt(Physics.none);
    return Math.hypot(held.x - free.x, held.y - free.y);
  };
  const resetKeyedFirst = resetRun(true, true);
  const resetKeyedLast = resetRun(true, false);
  const resetPlainFirst = resetRun(false, true);
  const resetPlainLast = resetRun(false, false);
  const resetLags = (data: SkeletonData, physics: Physics = Physics.update): number[] => drivenReadings.map((at) => resetLag(data, at, physics));
  const resetPlain = resetLags(resetPlainLast.data);
  const resetFirstLags = resetLags(resetKeyedFirst.data);
  const resetLastLags = resetLags(resetKeyedLast.data);
  const resetPlainFirstLags = resetLags(resetPlainFirst.data);
  const resetForced = resetLags(resetKeyedLast.data, Physics.reset);
  const resetFloor = drivenFloorOf([...resetPlain, ...resetFirstLags, ...resetLastLags]);
  const resetApart = (a: number[], b: number[]): number => Math.max(...a.map((one, i) => Math.abs(one - b[i])));
  const resetSkip = (report: ReturnType<typeof validate>): string | null =>
    report.skipped.find((one) => one.assertion === DRIVEN_RULE)?.reason ?? null;
  const resetProbes: string[] = [
    ...(Math.max(...resetPlain) > resetFloor
      ? []
      : ['the physics constraint lags the bone by nothing at all on this fixture, so a reset would have nothing to destroy and this control measures nothing']),
    ...(resetApart(resetFirstLags, resetPlainFirstLags) > resetFloor
      ? [`with the constraint FIRST the reset key changes the pose by ${resetApart(resetFirstLags, resetPlainFirstLags).toExponential(3)}, so it is not the dead key this rule leaves out`]
      : []),
    ...(resetApart(resetLastLags, resetPlain) > resetFloor
      ? [`with the constraint LAST the reset key changes the pose by ${resetApart(resetLastLags, resetPlain).toExponential(3)}, so the reorder A42 would advise IS the repair after all and the spelling belongs in the rule`]
      : []),
    ...(Math.max(...resetForced) > resetFloor
      ? [`posing the same skeleton under Physics.reset still lags by ${Math.max(...resetForced).toExponential(3)}, so this reading cannot see a reset that did happen`]
      : []),
    ...(resetSkip(resetKeyedFirst.report) !== null && !resetSkip(resetKeyedFirst.report)!.includes('reset')
      ? [`A42 skips the reset rig without naming the key it found: ${resetSkip(resetKeyedFirst.report)}`]
      : []),
    // ⭐ What is gated about the rule's own behaviour is the REPAIR it names,
    // not its silence. A later assertion that refuses this spelling for what it
    // is would be an improvement and must be able to land; one that refuses it
    // with A42's own sentence would be telling an author to reorder an array
    // this control has just measured a reorder to do nothing to.
    ...((drivenRefusal(resetKeyedFirst.report) ?? '').includes('Move ') || (drivenRefusal(resetKeyedLast.report) ?? '').includes('Move ')
      ? [`A42 tells an author to move the array entries for a reset key, and this control has just measured both orders to pose the same thing: ${drivenRefusal(resetKeyedFirst.report) ?? drivenRefusal(resetKeyedLast.report)}`]
      : []),
    ...(resetKeyedFirst.report.failures.length === 0
      ? []
      : [`the reset rig does not gate green: ${resetKeyedFirst.report.failures.map((one) => `${one.assertion}: ${one.detail}`).join('; ')}`]),
  ];
  const resetHeld = resetProbes.length === 0;
  say(
    'PS159_A_PHYSICS_RESET_KEYED_FROM_A_DIAL_FIRES_IN_NEITHER_ARRAY_ORDER_SO_THE_UPDATE_ORDER_RULE_LEAVES_IT_OUT',
    resetHeld,
    probeDetail(
      resetHeld,
      resetProbes,
      `a physics constraint lagging a bone the dial's own animation turns ${RESET_TURN}°, read at ${drivenReadings.length} positions of ` +
        `the dial turned over ${RESET_FRAMES} frames each: with the constraint declared AFTER the dial the lag reaches ` +
        `${Math.max(...resetPlain).toFixed(6)} without a reset key on the animation, and adding one moves it by ` +
        `${resetApart(resetLastLags, resetPlain).toExponential(3)}; with the constraint declared BEFORE the dial the same key moves it by ` +
        `${resetApart(resetFirstLags, resetPlainFirstLags).toExponential(3)} — against a floor of ${resetFloor.toExponential(3)}. ` +
        `⭐ That earlier order lags by ${Math.max(...resetPlainFirstLags).toExponential(3)} to begin with, reset key or not: the ` +
        `constraint runs before the slider poses the bone it watches, so it never sees the bone move at all. ` +
        `Posing the same skeleton under \`Physics.reset\` puts that lag at ${Math.max(...resetForced).toExponential(3)}, which is what a ` +
        `reset that HAD fired would read as. ⇒ the key is dead in BOTH orders, so the reorder A42 advises would repair nothing and ` +
        `the spelling is out of its population. A42 says: ${
          drivenRefusal(resetKeyedFirst.report) === null
            ? `${resetSkip(resetKeyedFirst.report) === null ? 'nothing at all' : `SKIP — "${resetSkip(resetKeyedFirst.report)}"`}`
            : `FAIL — "${drivenRefusal(resetKeyedFirst.report)}"`
        }`,
      (count) => `${count} clause(s) of the reset exclusion did not hold:`,
    ),
    'issue #665 asks for "every constraint a slider\'s animation keys" and this is the one spelling that refutes: ' +
      '`PhysicsConstraintResetTimeline` fires on a CROSSED frame time and a slider applies its animation at one instant ' +
      '(`p.time` as both ends), so the key never fires at all — reordering the array repairs nothing, and a refusal ' +
      'whose remedy is the reorder would be wrong about what to do. The measurement is a pose rather than a call ' +
      'counter, and the `Physics.reset` reading is what makes it two-sided: it shows the same number this control ' +
      'requires to be unmoved going to zero when a reset really does happen. What A42 says is printed, not gated, so a ' +
      'later rule that names this spelling for what it is can land without reddening this control',
  );

  // =========================================================================
  // 10. the physics timeline that names no constraint (#665)
  // =========================================================================
  //
  // ⚠️ `SkeletonJson` reads a physics timeline whose animation names the empty
  // string as `constraintIndex -1`, and `PhysicsConstraintTimeline.apply` writes
  // that value into EVERY active physics constraint whose own data declares the
  // property global. No rig spec reaches it — the compiler refuses a track that
  // names a physics constraint the rig does not declare, the empty name among
  // them — but `rigc validate` gates files rigc did not write, and this is the
  // one shape where the rule has to look past the timeline's own index.
  //
  // 🔒 The negative control is the flag rather than the order: the same forged
  // file with `windGlobal` absent reaches no constraint at all, and A42 has to
  // stay quiet about it. Without that half the rule could be reading the index
  // alone and would refuse a foreign file whose timeline writes nothing.
  const globalForge = (windGlobal: boolean, constraintFirst: boolean): { report: ReturnType<typeof validate>; forged: string } => {
    const jiggle = { ...JIGGLE, ...(windGlobal ? { windGlobal: true } : {}) };
    const dirs = writeProbeRig({
      bones: RESIDUAL_BONES,
      constraints: constraintFirst ? [jiggle, dialConstraint(DRIVEN_DIAL)] : [dialConstraint(DRIVEN_DIAL), jiggle],
    });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(
      motionPath,
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          archetype: 'static_probe',
          cut: 'static_probe',
          easings: {},
          animations: {
            [`${DRIVEN_DIAL.name}-pose`]: {
              duration: GRID_DURATION,
              loop: false,
              tracks: [{ physics: 'jiggle', property: 'wind', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [DRIVEN_WIND] }] }],
            },
          },
        },
        null,
        2,
      )}\n`,
    );
    const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    // The forge, structural: the animation's physics table is re-keyed from the
    // constraint's name to the empty one, which is the spelling the parser reads
    // as -1. Nothing else in the file moves.
    const parsed = JSON.parse(built.skeletonText) as { animations: Record<string, { physics?: Record<string, unknown> }> };
    const table = parsed.animations[`${DRIVEN_DIAL.name}-pose`].physics!;
    table[''] = table[String(JIGGLE.name)];
    delete table[String(JIGGLE.name)];
    const forged = `${JSON.stringify(parsed, null, 2)}\n`;
    return {
      report: validate({
        skeletonText: forged,
        atlasText: built.atlasText,
        atlasDir: dirs.outDir,
        declaredDurations: built.declaredDurations,
        modelText: threadedModel(built, built.atlasText),
        rig: built.rig,
        profile: 'spine',
      },
      // The same re-keying in the document (issue #1025), whose name for the timeline naming no
      // constraint is `*`; declared only beside the breaks that fire, as a twin beside a call
      // that fails nothing is a fault of its own (`VF03`) — the first one A42 refuses, and since
      // cut 4c-5 the unflagged one, which A34 refuses: its timeline reaches no constraint, and a
      // document can state that.
      (windGlobal && constraintFirst) || !windGlobal
        ? {
            forge: (doc) => {
              for (const entry of docAnimationConstraints(doc, `${DRIVEN_DIAL.name}-pose`).physics as Array<{ name: string }>) if (entry.name === String(JIGGLE.name)) entry.name = '*';
            },
          }
        : undefined),
      forged,
    };
  };
  const globalFirst = globalForge(true, true);
  const globalLast = globalForge(true, false);
  const globalUnflagged = globalForge(false, true);
  const globalRefusal = drivenRefusal(globalFirst.report);
  const globalProbes: string[] = [
    ...(globalRefusal === null
      ? [`a global physics timeline keyed from a dial the array has already run is not refused — the gate said: ${globalFirst.report.failures.map((one) => one.assertion).join(', ') || 'nothing at all'}`]
      : [String(JIGGLE.name), 'constraints[0]', 'constraints[1]', '`wind`', 'names no constraint'].flatMap((term) =>
          globalRefusal.includes(term) ? [] : [`the global refusal does not name ${term}`],
        )),
    ...(drivenRefusal(globalLast.report) === null ? [] : ['A42 refuses the global timeline in the order that works, where every physics constraint it reaches updates after the dial']),
    ...(globalLast.report.passed.includes(DRIVEN_RULE) ? [] : ['A42 did not MEASURE the global timeline in the order that works']),
    ...(drivenRefusal(globalUnflagged.report) === null
      ? []
      : [`A42 refuses the same forged file with \`windGlobal\` absent, where the timeline reaches no constraint at all: ${drivenRefusal(globalUnflagged.report)}`]),
  ];
  const globalHeld = globalProbes.length === 0;
  const globalSpelling = (() => {
    try {
      drivenRun(DRIVEN_KINDS[3], true, { name: 'jiggle' });
      const dirs = writeProbeRig({ bones: RESIDUAL_BONES, constraints: [JIGGLE, dialConstraint(DRIVEN_DIAL)] });
      const motionPath = join(dirs.dir, 'probe.motion.json');
      writeFileSync(
        motionPath,
        `${JSON.stringify(
          {
            spec: 'rigc-motion/1',
            archetype: 'static_probe',
            cut: 'static_probe',
            easings: {},
            animations: {
              [`${DRIVEN_DIAL.name}-pose`]: {
                duration: GRID_DURATION,
                loop: false,
                tracks: [{ physics: '', property: 'wind', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [DRIVEN_WIND] }] }],
              },
            },
          },
          null,
          2,
        )}\n`,
      );
      compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
      return 'compiled, so a rig spec DOES reach the global spelling';
    } catch (error) {
      return `refused at compile: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`;
    }
  })();
  say(
    'PS160_A_PHYSICS_TIMELINE_NAMING_NO_CONSTRAINT_IS_EVERY_GLOBAL_ONE_AND_THE_SAME_RULE_REACHES_THE_ONES_ALREADY_RUN',
    globalHeld,
    probeDetail(
      globalHeld,
      globalProbes,
      `a file rigc did not write: the emitted skeleton's own \`wind\` timeline re-keyed from "${JIGGLE.name}" to the empty name, which ` +
        `\`SkeletonJson\` reads as \`constraintIndex -1\` and \`PhysicsConstraintTimeline.apply\` writes into every active physics ` +
        `constraint declaring that property global. With the constraint declared before the dial A42 refuses it by name and names ` +
        `the constraint the timeline reaches; with it declared after, A42 MEASURES the same forged file and passes; and with ` +
        `\`windGlobal\` absent from the rig spec — so the timeline reaches nothing — A42 is ${
          drivenRefusal(globalUnflagged.report) === null ? 'silent' : 'NOT silent'
        }. ⚠️ No rig spec reaches this spelling: a motion track naming the empty physics constraint is ${globalSpelling}. The forged ` +
        `file is not otherwise green and is not meant to be — the rest of the gate says ${
          globalFirst.report.failures.filter((one) => one.assertion !== DRIVEN_RULE).map((one) => one.assertion).join(', ') || 'nothing'
        } about a constraint timeline naming nothing`,
      (count) => `${count} clause(s) of the global-timeline rule did not hold:`,
    ),
    'issue #665: the rule is keyed on two array indices, and this is the one timeline shape that has no index of its ' +
      'own — the population it drives is a property of the SKELETON rather than of the timeline. Leaving it out would ' +
      'have been a silent hole on exactly the input `rigc validate` exists for, a file somebody else emitted. The ' +
      '`windGlobal` half is the control that keeps the rule honest: it reads the flag the runtime reads, so a foreign ' +
      'file whose global timeline writes into nothing at all is not refused for an order that cannot hurt it',
  );
}
