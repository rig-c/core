import { writeProbeRig } from '../../support/probe-rig.ts';
import { probeDetail } from '../../support/report.ts';
import { PHYSICS_TIMELINE_RIG } from '../../support/rig-fixture-variants.ts';
import { gateProbe } from '../../support/gate-probe.ts';
import { compile } from '../../../src/compile.ts';
import { join } from 'node:path';
import type { ProbeDirs } from '../../support/probe-refusal.ts';
import { writeFileSync } from 'node:fs';
import { posableFromText } from '../../../src/render.ts';
import { physicsRuleFor, physicsKeyRefusal, physicsOutsideSays } from '../../../src/timelines.ts';
import type { Say } from './probes.ts';
import type { runPhysicsKeys } from './physics-keys.ts';
import type { runStrength } from './strength.ts';
import type { runPhysicsMix } from './physics-mix.ts';

export function runSetupBounds(
  say: Say,
  { physicsRefused }: ReturnType<typeof runPhysicsKeys>,
  { spanMotion, spanWalk, plantSpanKey }: ReturnType<typeof runStrength>,
  { mutedRefusal }: ReturnType<typeof runPhysicsMix>,
) {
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

  return { restingDamping, dampingRow, noAnimations, displacedOnce };
}
