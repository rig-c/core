import { refusal } from '../../support/probe-refusal.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { PHYSICS_TIMELINE_RIG } from '../../support/rig-fixture-variants.ts';
import { join } from 'node:path';
import { type MotionProbes } from './probes.ts';

export function checkPhysicsKeys({ base, say }: MotionProbes): void {
  // --- `damping` just past either end of `[0, 1)` (issues #794, #1422) ------
  //
  // 0 and 1 moved inside the bound with #794 and 1 moved back out with #1422;
  // what is outside is refused with a sentence that opens on the bound's own
  // reason, says what 1 does, and says what 0 does rather than calling it a
  // fault. The bound and the reason are typed here rather than read off the
  // row, because they are the claim under test.
  {
    const physicsProbe = writeProbeRig(PHYSICS_TIMELINE_RIG);
    const dampingKey = (value: number): Record<string, unknown> => ({
      ...base,
      animations: {
        move: { duration: 1, loop: false, tracks: [{ physics: 'jiggle', property: 'damping', keys: [{ t: 0, v: [value] }, { t: 1, v: [value] }] }] },
      },
    });
    const ends: Array<[name: string, value: number, fragments: string[], why: string]> = [
      [
        'MP50_A_DAMPING_KEY_JUST_ABOVE_1_IS_REFUSED_WITH_THE_BOUND_AND_THE_DIVERGENCE_AS_ITS_REASON',
        1.0001,
        [
          'physics constraint "jiggle" damping key at t=0 is 1.0001; must be inside [0, 1) — the per-step decay is `damping ** (60 * step)`',
          'so above 1 every velocity grows on every step and the offset diverges',
          'at 1 the per-step decay is 1 at every rate, so no velocity ever decays',
        ],
        'above 1 every velocity is multiplied up on every step, which is the reason the bound exists, so it is the first ' +
          'thing the sentence says; 1 itself is out too since #1422, and the sentence says why',
      ],
      [
        'MP51_A_DAMPING_KEY_JUST_BELOW_0_IS_REFUSED_WITH_THE_BOUND_AND_THE_FRACTIONAL_POWER_AS_ITS_REASON',
        -0.0001,
        [
          'physics constraint "jiggle" damping key at t=0 is -0.0001; must be inside [0, 1) — the per-step decay is `damping ** (60 * step)`',
          'which is NaN (`(-0.5) ** (60 / 45)`)',
          'at 0 every velocity is zeroed on every step',
        ],
        'below 0 is a negative base under a fractional exponent at any rate where `60 / fps` is not whole, and 0 itself ' +
          'is not: `0 ** x` is 0 for every positive `x`, so the sentence says what 0 does beside what below 0 does',
      ],
    ];
    for (const [name, value, fragments, why] of ends) {
      const message = refusal(physicsProbe, dampingKey(value));
      const missing = message === null ? fragments : fragments.filter((fragment) => !message.includes(fragment));
      say(
        name,
        message !== null && message.includes(join(physicsProbe.dir, 'probe.motion.json')) && missing.length === 0,
        message === null ? 'the compile went through' : `refused with: ${message}${missing.length === 0 ? '' : `\n          missing: ${missing.join(' | ')}`}`,
        why,
      );
    }
  }

  // --- a keyed physics value is refused on its basis (issue #798) ----------
  //
  // The two kinds, one key each: a `mass` of 0 is the runtime's arithmetic and
  // the refusal names the expression; a negative `strength` runs, and the
  // refusal says refusing it is rigc's call and what the value does. The
  // sentences are typed here rather than read off the row, because they are
  // the claim under test — as `MP50`/`MP51` type theirs.
  {
    const physicsProbe = writeProbeRig(PHYSICS_TIMELINE_RIG);
    const physicsKey = (property: string, value: number): Record<string, unknown> => ({
      ...base,
      animations: {
        move: { duration: 1, loop: false, tracks: [{ physics: 'jiggle', property, keys: [{ t: 0, v: [value] }, { t: 1, v: [1] }] }] },
      },
    });
    const bases: Array<[name: string, property: string, value: number, fragments: string[], why: string]> = [
      [
        'MP52_A_MASS_KEY_OF_0_IS_REFUSED_WITH_THE_EXPRESSION_THAT_MAKES_IT_NAN',
        'mass',
        0,
        [
          'physics constraint "jiggle" mass key at t=0 is 0 (massInverse Infinity); must be > 0 — at 0 `massInverse = 1 / mass` ' +
            'is Infinity and `m = t * massInverse` multiplies every velocity update, so the first step takes every velocity and offset to NaN',
          'PhysicsConstraint.js:149,156,211',
        ],
        'a mass of 0 is one of the two ways out the runtime cannot compute, so its refusal is the one place "the runtime ' +
          'cannot use this" is true — and it has to name the expression, since that is what makes it true',
      ],
      [
        'MP53_A_NEGATIVE_STRENGTH_KEY_IS_REFUSED_AS_RIGCS_CALL_WITH_WHAT_THE_VALUE_DOES',
        'strength',
        -5,
        [
          "physics constraint \"jiggle\" strength key at t=0 is -5; must be >= 0 — the runtime runs this value finitely, so refusing it is rigc's call rather than the runtime's: " +
            'below 0 the restoring term is ADDED to the offset instead of taken out of it, so the offset is pushed away and grows with every step',
        ],
        'a negative strength runs — every term it enters is a product — so a sentence implying the runtime cannot take it ' +
          'is false, and the author it misleads looks for a NaN that is not there. The refusal stands; its reason is rigc\'s',
      ],
    ];
    for (const [name, property, value, fragments, why] of bases) {
      const message = refusal(physicsProbe, physicsKey(property, value));
      const missing = message === null ? fragments : fragments.filter((fragment) => !message.includes(fragment));
      say(
        name,
        message !== null && message.includes(join(physicsProbe.dir, 'probe.motion.json')) && missing.length === 0,
        message === null ? 'the compile went through' : `refused with: ${message}${missing.length === 0 ? '' : `\n          missing: ${missing.join(' | ')}`}`,
        why,
      );
    }
  }
}
