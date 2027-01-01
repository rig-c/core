import type { ConstraintFacts } from '../../facts/constraints.ts';
import { PHYSICS_COMPONENTS } from '../../constraint_words.ts';
import { physicsOutsideSays, physicsRuleFor } from '../../../timelines.ts';

export function checkHeldPhysicsStrength(facts: ConstraintFacts, fail: (detail: string) => void): void {
  // --- strength held at 0 for as long as an animation plays (issue #1422) ---
  //
  // A strength KEY of 0 is accepted (issue #727) because it releases the
  // constraint for a span and a later key pulls the offset back. An animation
  // whose strength timelines pose 0 at EVERY time has no later key: [measured on
  // #1422, x drive, the runtime's default world, spine-core and rigc's core
  // identical bit for bit] the offset grows exactly linearly while it plays —
  // 1.33e4 at 60 s, 5.33e4 at 240 s, 1.33e5 at 600 s — and A10's walk of
  // max(duration, 1) s sees a finite number and passes it.
  //
  // 🔑 **"Every time it plays", not "looped".** Whether an animation loops is
  // not in the artifact: skeleton JSON has no loop flag, the motion spec's
  // `loop` is a player hint the compiler never reads (`MotionAnimation.loop`),
  // and an editor export carries neither — and when it plays, and for how long,
  // is the consumer's. The criterion that needs none of that is the one the
  // runtime makes true either way: looped, the animation never leaves its
  // values; played once, a track holds its last frame, which is 0. So the
  // clause reads the timeline alone — every key and every Bézier sample, as
  // the pose field it lands in, and the first key at t = 0, since before a
  // later first key the timeline poses the setup value, which the strength row
  // holds above 0.
  //
  // Per animation and constraint: when two strength timelines reach one
  // constraint in one animation (a named one and the global one), it is held
  // only if both are — a timeline that lifts it is a later key for the other.
  // A constraint driving nothing is named by the first clause, and one resting
  // at strength 0 or below by its row, so neither is read here.
  const strengthRule = physicsRuleFor('strength');
  const heldAtZero = new Map<string, Map<number, { keys: number; held: boolean }>>();
  for (const timeline of facts.timelines) {
    if (timeline.kind !== 'physics' || timeline.word !== 'strength') continue;
    const first = timeline.frames[0];
    const posed = (value: number): number => (timeline.posed === undefined ? value : timeline.posed(value));
    const held = first !== undefined && first.time <= 0 && timeline.channelValues(0).every((value) => posed(value) === 0);
    const byConstraint = heldAtZero.get(timeline.animation) ?? new Map<number, { keys: number; held: boolean }>();
    heldAtZero.set(timeline.animation, byConstraint);
    for (const index of timeline.reach) {
      const was = byConstraint.get(index);
      byConstraint.set(index, { keys: (was?.keys ?? 0) + timeline.frames.length, held: (was?.held ?? true) && held });
    }
  }
  for (const [animation, byConstraint] of heldAtZero) {
    for (const [index, { keys, held }] of byConstraint) {
      const constraint = facts.constraints[index];
      const physics = constraint?.physics;
      if (!held || constraint === undefined || physics === undefined || strengthRule === undefined) continue;
      if (!PHYSICS_COMPONENTS.some((k) => physics.components[k] > 0) || !strengthRule.poseOk(physics.setup.strength)) continue;
      fail(
        `animation "${animation}" poses physics "${constraint.name}" strength 0 at every time it plays — ${keys} key(s) from t=0, ` +
          `every one 0 and no curve between them lifting it, so ${physicsOutsideSays(strengthRule, 0)}: a strength key of 0 is ` +
          'accepted for a span because a later key pulls the offset back, and this animation has none, so for as long as it ' +
          'plays, looped or held on its last frame, a push (wind, gravity, the bone moving) carries the offset away and it ' +
          'grows without limit; key strength above 0 somewhere in the animation, or remove the timeline',
      );
    }
  }
}
