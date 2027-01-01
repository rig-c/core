import type { ConstraintFacts } from '../../facts/constraints.ts';
import { physicsKeyRefusal, physicsRuleFor } from '../../../timelines.ts';

/** Check keyed values and the samples the runtime interpolates between. Return the count of keys only. */
export function checkPhysicsKeys(facts: ConstraintFacts, fail: (detail: string) => void): number {
  // --- the same criterion, on every physics timeline key (issue #610) ----
  //
  // The arm above reads the setup pose and, until this one existed, nothing
  // else — complete while a motion spec could key `mix` and `reset` only,
  // and incomplete from #593 on, when it became able to key all seven.
  //
  // 📏 Measured on the tree before this landed, one keyed value at a time on
  // a generated physics rig, 24 steps at 60 fps: `mass: 0` reached
  // `massInverse` Infinity and every offset NaN — named by
  // `A10_NO_NAN_AFTER_STEPPING`, from the BONE, with no word about the
  // animation, the constraint, the timeline or the key; `damping: 2` ran the
  // x offset to −26,634 and the velocity to −1.55e6 and still climbing, with
  // **zero** gate failures; `strength: 0` drifted monotonically with zero gate
  // failures; `mix: 1.5` produced zero gate failures and an integration
  // identical to `mix: 1`, because mix multiplies the finished offset onto
  // the bone and never enters the solve.
  //
  // ⭐ The value is judged where the runtime keeps it, not where the file
  // writes it: `posed` is the number the runtime's own accessor writes, so a
  // `mass` key lands as its reciprocal and is then held to exactly the
  // predicate the setup arm holds `massInverse` to.
  let keysRead = 0;
  for (const timeline of facts.timelines) {
    // A `reset` timeline keys no value, and was never one of the seven the pose holds.
    if (timeline.kind !== 'physics' || timeline.word === 'reset') continue;
    const name = timeline.word;
    const rule = physicsRuleFor(name);
    // -1 is the global form: the timeline drives every physics constraint
    // whose matching `…Global` flag is set, so there is no one name to give.
    const target =
      timeline.constraint === -1
        ? 'every physics constraint'
        : `physics "${facts.constraints[timeline.constraint]?.name ?? `#${timeline.constraint}`}"`;
    const where = `animation "${timeline.animation}" ${target} ${name}`;
    for (const frame of timeline.frames) {
      keysRead++;
      if (rule === undefined) continue;
      const value = frame.value;
      const refusal = physicsKeyRefusal(rule, value, timeline.posed?.(value));
      if (refusal === null) continue;
      fail(`${where} key at t=${frame.time.toFixed(6)}s is ${refusal}`);
    }
    if (rule === undefined) continue;

    // The facts interleave keys and Bézier samples. A value also stated by a
    // key already has a verdict above. Name the first new fault on the curve.
    const values = timeline.channelValues(0);
    if (values.length === timeline.frames.length) continue;
    const keyValues = new Set(timeline.frames.map((frame) => frame.value));
    for (const value of values) {
      if (keyValues.has(value)) continue;
      const refusal = physicsKeyRefusal(rule, value, timeline.posed?.(value));
      if (refusal === null) continue;
      fail(`${where} Bézier sample is ${refusal}`);
      break;
    }
  }
  return keysRead;
}
