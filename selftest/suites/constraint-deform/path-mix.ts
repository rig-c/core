import { writeProbeRig } from '../../support/probe-rig.ts';
import { timelinePosable, poseAtSample } from '../../support/timeline-pose-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { PATH_RIG, pathMotion, PATH_MOVE } from '../../support/rig-fixture-variants.ts';
import { gateProbe } from '../../support/gate-probe.ts';
import type { SkeletonData } from '@esotericsoftware/spine-core';
import { compile } from '../../../src/compile.ts';
import { join } from 'node:path';
import type { ProbeDirs } from '../../support/probe-refusal.ts';
import { gateProbeArtifacts } from '../../support/probe-build.ts';
import { writeFileSync } from 'node:fs';
import { posableFromText } from '../../../src/render.ts';
import { validate } from '../../support/supplier-journal.ts';
import type { Say } from './probes.ts';
import type { runPhysicsMix } from './physics-mix.ts';

export function runPathMix(
  say: Say,
  { physicsTrack, mutedDirs, swung, swungTip, mixKeysOf, mutedRefusal }: ReturnType<typeof runPhysicsMix>,
) {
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

  return { moveSeries, detailsOf, saysBothHalves, sameSeries, LIFT, editedPosable, refusedWith };
}
