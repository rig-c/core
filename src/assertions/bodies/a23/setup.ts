import type { ConstraintFacts, PhysicsSetup } from '../../facts/constraints.ts';
import type { MeshFacts } from '../../facts/mesh_attachments.ts';
import { noneKeysItsMixAbove0, PHYSICS_COMPONENTS, REST_OR_KEY_ITS_MIX, switchedOn } from '../../constraint_words.ts';
import { PHYSICS_POSE_RULES, physicsBasisFor, physicsBasisSays, physicsOutsideSays, physicsStepStability, type PhysicsPoseRule } from '../../../timelines.ts';
import { runawaySays, stableInputs, type StabilityCombo } from './stability.ts';

/**
 * What A23 says about a SETUP pose outside its bound, per property.
 *
 * The predicate lives in `PHYSICS_POSE_RULES` and the sentence lives here, and
 * the split is deliberate: the predicate is the thing the compiler and this file
 * must not disagree about, while the sentence names what happens to THIS rig —
 * "it is muted", "nothing pulls it back" — which is what the author acts on and
 * is worth nothing to a compiler refusing a key. `PHYSICS_POSE_RULES` is the
 * index, so a rule added there with no sentence here fails to type-check rather
 * than printing `undefined`.
 *
 * ⚠️ These are the SETUP pose's sentences and nothing else, which matters on the
 * two rows whose keyed bound is wider than their resting one — `mix` since issue
 * #610 and `strength` since #727. A key of 0 on either is accepted, so "it is
 * muted" and "nothing pulls it back" are read here by a rig that states the
 * number at rest, and what a key is refused with is the row's own `why`.
 *
 * `animations` is how many animations the skeleton declares, and only the `mix`
 * sentence reads it: that bound is the one a key can satisfy instead of the
 * setup pose (`inertAtSetup`, issue #743), so the refusal has to say that the
 * other half was looked for and how wide the search was. A rig with no animation
 * at all then says "none of the 0 animations" rather than implying somebody
 * keyed something.
 *
 * `rule` is the row the value was judged by, and every sentence reads it: the
 * reason each prints is the row's `basis` arm for the value (issue #798), the
 * same object the key's sentence quotes, so what the setup pose and a key say
 * about one number is one text — and whether that reason is the runtime's
 * arithmetic or rigc's call is stated rather than implied.
 */
const SETUP_POSE_SAYS: Record<string, (pose: PhysicsSetup, animations: number, rule: PhysicsPoseRule) => string> = {
  // Every reason below is the row's `basis` arm for the value (issue #798): an
  // arithmetic arm names its expression, a behavioural one says refusing it is
  // rigc's call and what the value does. ⚠️ Until then a setup mix BELOW 0 was
  // told "it is muted", which it is not — [measured] it moves the bone by
  // exactly −1× what +0.5 does — so the two ways out print two sentences.
  mix: (pose, animations, rule) =>
    `has mix ${pose.mix} and ${noneKeysItsMixAbove0(animations)}; ${setupBasisSays(rule, pose.mix)} — ${REST_OR_KEY_ITS_MIX}`,
  mass: (pose, _animations, rule) => `has massInverse ${pose.massInverse}; mass must be ${rule.states} — ${setupBasisSays(rule, pose.massInverse)}`,
  // Two arms, read off the row (issue #748): 0 is a constraint nothing pulls
  // back and below 0 one that is pushed away, and the row's `why` — the key's
  // sentence — quotes the second from the same object. The basis sentence ends
  // on the arm's own words, which `T100` holds.
  strength: (pose, _animations, rule) => `has strength ${pose.strength}; ${setupBasisSays(rule, pose.strength)}`,
  // The bound is read off the row, so the setup pose and a key cannot state two
  // intervals; the reason is the arm the value took — above 1, at 1 (issue
  // #1422, inside from #794 until then) or below 0.
  damping: (pose, _animations, rule) =>
    `has damping ${pose.damping}; must be ${rule.states} — the per-step decay is \`damping ** (60 * step)\`, and ` +
    setupBasisSays(rule, pose.damping),
};

/**
 * The basis sentence for a setup value, or the bound itself where no arm holds
 * — a pose value the parser handed over that none of the row's arms is about
 * (a NaN, say), which has no reason to give and must not borrow another's.
 */
function setupBasisSays(rule: PhysicsPoseRule, poseValue: number): string {
  const arm = physicsBasisFor(rule, poseValue);
  return arm === undefined ? physicsOutsideSays(rule, poseValue) : physicsBasisSays(arm);
}

export function checkPhysicsSetup(facts: ConstraintFacts, meshFacts: MeshFacts, fail: (detail: string) => void): {
  setupCombos: ReadonlyMap<number, StabilityCombo>;
  mutedUntilKeyed: number;
} {
  const meshBoneNames = new Set<string>();
  for (const mesh of meshFacts.meshes) meshBoneNames.add(mesh.slotBone);
  for (const mesh of meshFacts.meshes) {
    if (!mesh.weights) continue;
    for (const vertex of mesh.weights) {
      for (const { bone: index } of vertex) {
        const bone = meshFacts.bones[index];
        if (bone !== undefined) meshBoneNames.add(bone);
      }
    }
  }
  // --- which constraints an animation switches ON (issue #743) ----------
  //
  // 🔑 The setup pose is the rig AT REST, and one of the four bounds is a
  // state rather than a break there: `PHYSICS_POSE_RULES` marks `mix`
  // `inertAtSetup`, because `update` opens with `if (mix === 0) return;`
  // (`PhysicsConstraint.js:109-111`) and nothing else in the pose has such a
  // branch. So a constraint that rests muted and is keyed above 0 by an
  // animation is a rig the runtime plays as authored, and refusing it would
  // refuse a design: physics off at rest, switched on by the animation that
  // needs it.
  //
  // 📏 Measured on a generated physics fixture, 36 steps at 60 fps with the
  // constraint's own bone swung by its parent: resting at `mix` 0 with an
  // animation keying `mix` to 1 poses the bone IDENTICALLY to the same rig
  // resting at 1 (max |dx| 0.000000) and up to 7.771177 away from the twin
  // that keys nothing — which poses identically to one keyed to 0 only
  // (max |dx| 0.000000). Two states, and the file says which.
  //
  // ⚠️ The escape is the rule's own field rather than the word "mix": a
  // setup `mass` of 0 is `massInverse` Infinity BEFORE anything plays, and
  // [measured] at rest it reads NaN on every frame although an animation
  // keys `mass` to 1. A key cannot rescue a value that has already broken
  // the rig it is resting in.
  //
  // The keys are read by `switchedOn`, the one reading A36 and A37 share
  // (issue #752), through the runtime's own accessor: the pose field is
  // where the integrator reads the number, and for `mass` that is not the
  // number the key states. It counts the unnamed global form through the
  // timeline's reach and a Bezier segment's samples as well as its keys.
  const unmuted = new Map<number, Set<string>>();
  for (const rule of PHYSICS_POSE_RULES) {
    if (!rule.inertAtSetup) continue;
    const reached = switchedOn(
      facts,
      (timeline) => timeline.kind === 'physics' && timeline.word === rule.timeline,
      1,
      (timeline, value) => rule.poseOk(timeline.posed === undefined ? value : timeline.posed(value)),
    );
    facts.constraints.forEach((one, index) => {
      if (one.physics === undefined || !reached.has(index)) return;
      const by = unmuted.get(index) ?? new Set<string>();
      by.add(rule.timeline);
      unmuted.set(index, by);
    });
  }
  let mutedUntilKeyed = 0;
  // Each constraint whose setup values the stability clause read, by position — the
  // floor every animation's combination is taken from below.
  const setupCombos = new Map<number, StabilityCombo>();
  facts.constraints.forEach((constraint, index) => {
    const physics = constraint.physics;
    if (physics === undefined) return;
    const where = `physics "${constraint.name}"`;
    const components = PHYSICS_COMPONENTS.filter((k) => physics.components[k] > 0);
    if (!components.length) {
      fail(`${where} drives no component; it parses and does nothing`);
    }
    // --- a lever drive on a bone with no lever (issue #1195) ---------------
    //
    // `rotate`, `shearX` and `scaleX` are stepped off the bone's tip,
    // `length·(a, c)` (`stepPhysics` in `src/core/constraints_physics.ts`,
    // held to spine-core at tolerance 0); `x` and `y` read only the origin, so
    // they are not refused here — the editor's own example exports and
    // rigc's public builds carry them on bones of length 0 and they step as
    // authored. The two lever readings fail in opposite directions, so they
    // print two sentences:
    //
    // 📏 rotate / shearX: the offset chases `atan2(dy + ty, dx + tx)`, and with
    // no tip and no motion that is `atan2(0, 0)` = 0 — a WORLD direction —
    // where any tip at all makes it the bone's own previous direction.
    // Measured through the core on a four-bone chain held still for 3 s
    // (inertia 0.5, strength 100, damping 0.85, weight 0.2794): at length 0
    // the bone turns 26.602° from a 45° rest, 53.204° from 90°, 106.408° from
    // 180°, and holds there; at length 0.01 it moves 0.0000. The swing under
    // motion, by contrast, is continuous in the length (0.914° at 36.5 up to
    // 64.934° at 0 on one bounce) — that is the author's tuning, not a defect,
    // and this clause does not judge it.
    //
    // ⚠️ The rest ANGLE is not read. The same probe resting at world 0° moves
    // 0.000° at length 0 — but only because the bone already points where the
    // solver aims it. A key that turns the bone, or a parent that turns it,
    // breaks that, so a length-0 bone resting at 0° is the same defect waiting
    // for its first rotation, and refusing it by the angle would refuse a
    // pose rather than a rig.
    //
    // 📏 scaleX: the along-bone motion is divided by `length·|x column|` and
    // nothing is added when that is 0, so the drive does nothing — every
    // length-0 rung of the same probe read 0.0000, where 0.01 threw the tip
    // 806 units. It is this assertion's first clause reached through the bone
    // rather than the component fields.
    if (physics.boneLength === 0) {
      const turns = components.filter((k) => k === 'rotate' || k === 'shearX');
      if (turns.length) {
        fail(
          `${where} drives ${turns.join(' and ')} on bone "${physics.bone}" whose length is 0 — with no tip the solver aims the bone ` +
            `at world angle 0 and holds it there; give "${physics.bone}" a length or drive x/y instead`,
        );
      }
      if (components.includes('scaleX')) {
        fail(
          `${where} drives scaleX on bone "${physics.bone}" whose length is 0, which the solver divides the motion by, so it drives ` +
            `nothing; give "${physics.bone}" a length`,
        );
      }
    }
    const pose = physics.setup;
    // The four bounded fields, each judged by its `PHYSICS_POSE_RULES` row.
    // The wording is per-field and stays so: "it is muted" and "nothing
    // pulls it back" say what happens to THIS rig, which is what the author
    // needs, and the shared table supplies the predicate rather than the
    // sentence.
    for (const rule of PHYSICS_POSE_RULES) {
      const value = pose[rule.field];
      if (rule.poseOk(value)) continue;
      if (rule.inertAtSetup && unmuted.get(index)?.has(rule.timeline)) {
        // Only zero takes the runtime's muted-at-setup branch.
        if (value === 0) {
          mutedUntilKeyed++;
        } else {
          const reason = Number.isFinite(value) ? setupBasisSays(rule, value) : physicsOutsideSays(rule, value);
          fail(
            `${where} has mix ${value} at setup — ${reason}. An animation can switch on a setup mix of 0. ` +
              'Set setup mix to a finite value of 0 or above',
          );
        }
        continue;
      }
      const drivesAMesh = rule.timeline === 'damping' && meshBoneNames.has(physics.bone);
      fail(
        `${where} ${SETUP_POSE_SAYS[rule.timeline](pose, facts.animations, rule)}` +
          (drivesAMesh ? ' — and this bone drives a mesh, so the canvas never rests' : ''),
      );
    }
    if (physics.step <= 0 || !Number.isFinite(physics.step)) {
      fail(`${where} has step ${physics.step} (fps must be > 0)`);
    }
    // --- the step itself has to settle (issue #1416, part B) ------------------
    //
    // The rows above judge each value against its own interval; this is the one
    // joint condition, `physicsStepStability`'s. It is read only where the rows
    // it combines all hold — a value its own row refuses is named there, and a
    // second line about the same number would be the same fault twice — and
    // only on a constraint that drives something, which the first clause names
    // otherwise.
    if (components.length && stableInputs(pose, physics.step)) {
      const setupCombo: StabilityCombo = {
        strength: { value: pose.strength, from: 'setup' },
        massInverse: { value: pose.massInverse, from: 'setup' },
        damping: { value: pose.damping, from: 'setup' },
      };
      const at = physicsStepStability(pose.strength, pose.massInverse, pose.damping, physics.step);
      if (!at.stable) fail(`${where} has ${runawaySays(setupCombo, physics.step, at)}`);
      setupCombos.set(index, setupCombo);
    }
  });
  return { setupCombos, mutedUntilKeyed };
}
