import { physicsBasisSays, type PhysicsBoundBasis, type PhysicsOutsideArm, type PhysicsPoseRule } from './physics-bounds.ts';

/**
 * `strength`'s two ways out of its bound — two different rigs, so two sentences
 * (issue #748). Resting at 0 there is no restoring force and the offset is only
 * the bone's own lag; below 0 the restoring term has the wrong sign, so the
 * offset feeds its own velocity and runs away. The row's `outside` is this array
 * and its `why` quotes the first arm, which is the one a key can still take.
 */
const STRENGTH_OUTSIDE: readonly PhysicsOutsideArm[] = [
  {
    when: (v) => v < 0,
    says:
      'below 0 the restoring term is ADDED to the offset instead of taken out of it, so the offset is pushed ' +
      'away and grows with every step',
  },
  { when: (v) => v === 0, says: 'nothing pulls it back' },
];

/**
 * The nine ways out of the four bounds, each with its basis (issue #798). They
 * are named constants rather than literals inside the rows because each row's
 * `why` quotes its own — the key's sentence and `A23`'s setup sentence are then
 * one text about one number, as `STRENGTH_OUTSIDE` already made them for two.
 *
 * 📏 Every witness below was stepped through spine-core 4.3.13 on the generated
 * physics fixture — `x` and `y` driven, 120 steps from `Physics.reset` at 60 fps
 * under an animation that swings the constraint's bone and brings it back — as
 * the constraint's SETUP value: `mass` 0 is NaN at step 1 (`xVelocity`, and the
 * bone's `worldX` with it); `mass` −1 is finite on every step and runs the
 * offset away to 2.7e6; `strength` 0 and −5 are finite; `mix` 0 poses the bone
 * exactly where the rig with no constraint does, on every step; `mix` −0.5 is
 * finite and moves the bone by exactly −1× what +0.5 moves it by; `damping` 2 is
 * finite over the walk (Infinity only at step 1,065); `damping` −0.5 at 45 fps is
 * NaN at step 2. The ninth, `damping` 1 (issue #1422), is finite on every step
 * and its velocity never decays. `T113` re-takes all nine on every run.
 */
const MIX_BELOW_0: PhysicsBoundBasis = {
  kind: 'behavioural',
  when: (v) => v < 0,
  witness: { value: -0.5 },
  does:
    'below 0 the jiggle is applied inverted, on `x` and `y` exactly the offset a positive mix of the same size ' +
    'applies, mirrored (`PhysicsConstraint.js:172,174`), and `PhysicsConstraintPose` documents mix as ' +
    '"a percentage (0+)" where a transform constraint documents its own as "unbounded"',
};
const MIX_AT_0: PhysicsBoundBasis = {
  kind: 'behavioural',
  when: (v) => v === 0,
  witness: { value: 0 },
  does: 'at 0 `update` returns before it does anything (`PhysicsConstraint.js:109-111`), so the constraint is muted',
};
const MASS_AT_0: PhysicsBoundBasis = {
  kind: 'arithmetic',
  // The pose holds 1 / mass, so a mass of 0 arrives as Infinity (−0 as −Infinity).
  when: (v) => !Number.isFinite(v),
  witness: { value: 0 },
  expression:
    'at 0 `massInverse = 1 / mass` is Infinity and `m = t * massInverse` multiplies every velocity update, so the ' +
    'first step takes every velocity and offset to NaN',
  lines: 'SkeletonJson.js:309, Animation.js:2140, PhysicsConstraint.js:149,156,211',
};
const MASS_BELOW_0: PhysicsBoundBasis = {
  kind: 'behavioural',
  when: (v) => Number.isFinite(v) && v < 0,
  witness: { value: -1 },
  does:
    'below 0 `massInverse` is a finite negative, which flips the sign of every force the velocity update applies, ' +
    'so the restoring force pushes the offset away and it grows with every step',
};
const STRENGTH_BELOW_0: PhysicsBoundBasis = {
  kind: 'behavioural',
  when: STRENGTH_OUTSIDE[0].when,
  witness: { value: -5 },
  does: STRENGTH_OUTSIDE[0].says,
};
const STRENGTH_AT_0: PhysicsBoundBasis = {
  kind: 'behavioural',
  when: STRENGTH_OUTSIDE[1].when,
  witness: { value: 0 },
  does: STRENGTH_OUTSIDE[1].says,
};
const DAMPING_ABOVE_1: PhysicsBoundBasis = {
  kind: 'behavioural',
  when: (v) => v > 1,
  witness: { value: 2 },
  does: 'above 1 every velocity grows on every step and the offset diverges',
};
/**
 * `damping` at exactly 1 (issue #1422) — inside the bound from #794 until then.
 *
 * 🔑 The decay `damping ** (60 * step)` is 1 at every rate, so the step map
 * `physicsStepStability` derives has determinant 1, and for every `k` under the
 * bound its two eigenvalues are a complex pair of modulus √1 = 1: ON the unit
 * circle, where every other damping puts them inside it. Nothing an excitation
 * puts into the offset ever decays, so the rig is marginal at best — and the
 * excitation is not benign. [measured on issue #1422, spine-core and rigc's core
 * identical bit for bit, x drive, inertia 1, fps 30, strength 100, the runtime's
 * default world, 600 s at 60 Hz] one such link held its peak offset at 40.3 for
 * the whole walk; two identical ones on one chain grew it LINEARLY, 6.03e3 at
 * 60 s to 6.09e4 at 600 s; three ran past 10⁶ at 316 s. The parent's undamped
 * oscillation reaches the child through inertia at exactly the child's own
 * frequency. Detuning the second link's strength by 1 % held it flat, which is
 * why the refusal is of the value and not of a pair: equal maps are the edge,
 * and no authored number states how close is too close.
 */
const DAMPING_AT_1: PhysicsBoundBasis = {
  kind: 'behavioural',
  when: (v) => v === 1,
  witness: { value: 1 },
  does:
    'at 1 the per-step decay is 1 at every rate, so no velocity ever decays: the step\'s two eigenvalues lie ON the unit ' +
    'circle (modulus √1 = 1) rather than inside it, so nothing a push puts in (wind, gravity, a key, the bone moving) ever ' +
    'dies out, and two such constraints on one chain stepping alike resonate and grow without limit',
};
const DAMPING_BELOW_0: PhysicsBoundBasis = {
  kind: 'arithmetic',
  when: (v) => v < 0,
  // 45 rather than 60: at 60 the exponent is exactly 1 and a negative base is
  // finite, which is the whole of #748.
  witness: { value: -0.5, fps: 45 },
  expression: 'at any fps where `60 / fps` is not whole it is a negative number raised to a fractional power, which is NaN',
  lines: 'PhysicsConstraint.js:148,210',
};

/**
 * Every physics property with a bound, and **only** those — each bound either
 * where the runtime's arithmetic fails or where the value runs and runs wrongly,
 * and each row's `basis` says which.
 *
 * 🚫 `inertia`, `wind` and `gravity` are absent on purpose. The runtime
 * documents no range for any of them and the integrator diverges on none:
 * `inertia` scales how much bone movement is converted (`PhysicsConstraint.js:137,143`)
 * so 0 is an inert frame and nothing worse, and `wind`/`gravity` are forces along
 * the skeleton's own vectors (`:151-153, :214-215`) where a negative number is the
 * other direction — the corpus keys `wind` at −27.4 through −12.6 on all 48 of its
 * wind keys. Inventing a bound for them would refuse correct data, which is the
 * failure this repository has already paid for twice (issues #44, #262).
 *
 * 🚫 There is no UPPER bound on `mix` either, for the same reason and a stronger
 * one: `PhysicsConstraintPose` documents it as "a percentage (0+)", and on `x`
 * and `y` a keyed mix of 1.5 changes nothing inside the integration at all — it
 * multiplies the finished offset onto the bone (`:172,174,251,253`), so it is an
 * over-mix and an over-mix is a real idiom (the same argument
 * `CONSTRAINT_TIMELINES` makes for a transform mix).
 *
 * ⚠️ On `rotate` and `shearX` that is not the whole of it, and the sentence this
 * replaced said it was (issue #798): `mr = (rotate + shearX) * mix` (`:188`) is
 * read INSIDE the rotation solve (`:190,192,230`), so there mix changes what is
 * integrated as well as how much of it is applied. [measured] on the generated
 * physics fixture with `rotate: 1` added, 120 steps from `Physics.reset` at
 * 60 fps: a setup mix of −0.5 leaves `xOffset` equal to the mix-1 run's while
 * `rotateOffset` peaks at 1.4151 against the mix-1 run's 1.7994. Finite either
 * way, which is all the `mix` row's basis claims.
 *
 * 🔎 Each row's `basis` says, per way out, whether the runtime's arithmetic
 * fails there or the value runs and rigc refuses what it does (issue #798). Of
 * the nine ways out, two are arithmetic — `mass` at 0 and `damping` below 0 —
 * and seven are rigc's call.
 */
export const PHYSICS_POSE_RULES: PhysicsPoseRule[] = [
  {
    timeline: 'mix',
    field: 'mix',
    toPose: (v) => v,
    poseOk: (v) => Number.isFinite(v) && v > 0,
    keyOk: (v) => Number.isFinite(v) && v >= 0,
    inertAtSetup: true,
    outside: null,
    // 🔑 Both ways out are BEHAVIOURAL (issue #798), and the negative one is the
    // question #798 asked: a transform constraint resting at a negative mix is
    // accepted (`T105`) and a physics one is refused. [measured] the arithmetic
    // is the same on both sides, a signed scale of what the constraint applies
    // and finite on every step: on the generated physics fixture a setup mix of
    // −0.5 moves the bone by exactly −1× what +0.5 moves it by, step for step,
    // and a transform constraint at `mixRotate` −0.5 rotates its bone by exactly
    // −1× what +0.5 does. So neither the refusal nor the acceptance is the
    // runtime's arithmetic. What differs is the runtime's own DOCUMENTED range,
    // and each rule follows its own: `PhysicsConstraintPose.mix` is "a
    // percentage (0+)" and `TransformConstraintPose.mixRotate` is "a percentage
    // (unbounded)". Neither is wrong; both are rigc's call, made on the
    // runtime's text rather than on its arithmetic, and `T114` holds the
    // mirror, the finiteness and both documented ranges against the runtime.
    basis: [MIX_BELOW_0, MIX_AT_0],
    states: '> 0',
    statesKeyed: '>= 0',
    // A key is refused below 0 only, so the key's sentence is that arm's.
    why:
      `${physicsBasisSays(MIX_BELOW_0)}. 0 is a key the runtime has a branch for: \`update\` returns immediately ` +
      '(`PhysicsConstraint.js:109-111`), which mutes the constraint for the span',
  },
  {
    timeline: 'mass',
    field: 'massInverse',
    toPose: (v) => 1 / v,
    poseOk: (v) => Number.isFinite(v) && v > 0,
    keyOk: null,
    inertAtSetup: false,
    outside: null,
    // The one row with a way out of each kind: 0 is the runtime's arithmetic
    // and below 0 is rigc's call, so the key's sentence says both, in that order.
    basis: [MASS_AT_0, MASS_BELOW_0],
    states: '> 0',
    statesKeyed: '> 0',
    why: `${physicsBasisSays(MASS_AT_0)}; ${physicsBasisSays(MASS_BELOW_0)}`,
  },
  {
    timeline: 'strength',
    field: 'strength',
    toPose: (v) => v,
    poseOk: (v) => Number.isFinite(v) && v > 0,
    keyOk: (v) => Number.isFinite(v) && v >= 0,
    inertAtSetup: false,
    outside: STRENGTH_OUTSIDE,
    basis: [STRENGTH_BELOW_0, STRENGTH_AT_0],
    states: '> 0',
    statesKeyed: '>= 0',
    // The key's sentence names the arm a key can still take — below 0 — off the
    // same object the setup sentence reads, so the two say one thing about it.
    why:
      `${physicsBasisSays(STRENGTH_BELOW_0)}. It is the restoring force, \`velocity += (a - offset * strength) * m\` ` +
      '(`PhysicsConstraint.js:150,156,212,220`), and a multiplicand everywhere it is read. 0 is a key the runtime plays: ' +
      'it releases the constraint for the span, damping and inertia still apply, and the next key pulls the offset back',
  },
  {
    timeline: 'damping',
    field: 'damping',
    toPose: (v) => v,
    poseOk: (v) => v >= 0 && v < 1,
    keyOk: null,
    inertAtSetup: false,
    outside: null,
    // Below 0 is arithmetic at every rate where the exponent is fractional;
    // above 1 is a run-away, finite until the velocity overflows (step 1,065
    // for a setup of 2 at 60 fps), so it is behavioural by the line
    // `PhysicsBoundBasis` draws — the card that asked for the bases (#798)
    // counted it arithmetic, and the walk says otherwise. 1 itself is
    // behavioural too: finite on every step, and never decaying.
    basis: [DAMPING_ABOVE_1, DAMPING_AT_1, DAMPING_BELOW_0],
    states: 'inside [0, 1)',
    statesKeyed: 'inside [0, 1)',
    // 🔑 The interval is HALF-OPEN (issue #1422): 0 is in and 1 is out. `0 ** x`
    // is 0 for every positive exponent, so 0 follows the bone with no overshoot
    // at every `fps` — a rig somebody can mean. 1 was inside from #794 to #1422,
    // on the argument that `1 ** x` is 1 and finite at every rate, a jiggle held
    // rather than a fault. Finite it is — [measured] through spine-core on the
    // generated physics fixture, 120 steps from `Physics.reset` at 60, 45 and
    // 30 fps, every pose value finite and the velocity never 0 — and that is why
    // its arm is behavioural. What the argument missed is that a step whose
    // decay is 1 has its eigenvalues on the unit circle, so nothing that excites
    // it ever dies out, and a chain of such links resonates: `DAMPING_AT_1` has
    // the measurement. ⚠️ 1 is also 4.2's own parser default for an omitted
    // `damping` (`SkeletonJson.js:242` in 4.2.120,
    // `getValue(constraintMap, "damping", 1)`; 4.3.13 reads 0.85 at `:308`), so a
    // rig migrated from 4.2 that keys "the default" writes 1 and is refused; at
    // #1422 none of the public recipes, the gallery, the twelve example exports,
    // the trailer rig or the parts recipes states it, at rest or keyed.
    //
    // ⚠️ The frame-rate half is why the bound cannot be checked by playing a rig
    // at 60 fps (issue #748): `step` is `1 / fps`, the constraint's own rate, so
    // the exponent is exactly 1 there and a negative damping only flips the
    // velocity's sign. [measured] on the generated physics fixture, a keyed −0.5
    // stays finite at 60 fps and at 30 (exponent 2), and is NaN within three
    // steps of the key at 45 and at 120 (exponents 1.3333 and 0.5).
    why:
      'the per-step decay is `damping ** (60 * step)`, with `step` = 1 / the constraint\'s `fps`, and every velocity ' +
      `is multiplied by it (\`PhysicsConstraint.js:114,148,158,163,210,222,227\`), so ${DAMPING_ABOVE_1.does}, at ` +
      "every rate — finite on every step until the velocity overflows, so refusing it is rigc's call rather than the " +
      "runtime's. Below 0 the result depends on `fps`: where `60 / fps` is a " +
      'whole number a negative base stays finite — at 60 fps it is the velocity\'s sign flipped each step, which can ' +
      `look like a jiggle settling — and ${DAMPING_BELOW_0.expression} (\`(-0.5) ** (60 / 45)\`), so a rig tried only at 60 fps never shows the failure. ` +
      `And ${DAMPING_AT_1.does} — finite on every step as well, so that refusal is rigc's call too. 0 is inside: ` +
      'at 0 every velocity is zeroed on every step, so the offset follows the bone with no overshoot',
  },
];

/** The rule for one timeline name, or `undefined` where the runtime bounds nothing. */
export function physicsRuleFor(timeline: string): PhysicsPoseRule | undefined {
  return PHYSICS_POSE_RULES.find((rule) => rule.timeline === timeline);
}
