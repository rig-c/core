import { writeProbeRig } from '../../support/probe-rig.ts';
import { timelinePosable } from '../../support/timeline-pose-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { timelineMotion } from '../../support/rig-fixture-variants.ts';
import { gateProbe } from '../../support/gate-probe.ts';
import { IkConstraint, type SkeletonData, Skeleton, AnimationState, AnimationStateData, Physics } from '@esotericsoftware/spine-core';
import { compile, CompileError } from '../../../src/compile.ts';
import { join } from 'node:path';
import type { ProbeDirs } from '../../support/probe-refusal.ts';
import { gateProbeArtifacts } from '../../support/probe-build.ts';
import { writeFileSync } from 'node:fs';
import { validate } from '../../support/supplier-journal.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import type { Say } from './probes.ts';
import type { runPathMix } from './path-mix.ts';

export function runMutedConstraints(
  say: Say,
  { moveSeries, detailsOf, saysBothHalves, sameSeries, LIFT, editedPosable, refusedWith }: ReturnType<typeof runPathMix>,
): void {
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
}
