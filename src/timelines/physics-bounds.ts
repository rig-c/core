/**
 * A physics constraint's pose, as the four fields `A23` judges.
 *
 * Structural rather than spine-core's `PhysicsConstraintPose`, because this
 * module links no runtime — the runtime's class satisfies it,
 * and so does the probe `validate.ts` hands the runtime's own timeline `set` to
 * fill.
 */
export interface PhysicsJudgedPose {
  mix: number;
  massInverse: number;
  strength: number;
  damping: number;
}

/** One way out of a physics bound, and what the runtime does with a value that takes it. */
export interface PhysicsOutsideArm {
  /** True for the pose values this arm is about — every one of them outside the bound. */
  when: (poseValue: number) => boolean;
  /** What the runtime does with such a value, in the words both of `A23`'s arms print. */
  says: string;
}

/**
 * A value a basis arm is measured at: a stated number (a key's or the tuning
 * table's, before `toPose`) and the constraint `fps` it is stepped at, where the
 * arm's claim depends on the rate. Absent `fps` is the constraint's own rate.
 */
export interface PhysicsBasisWitness {
  value: number;
  fps?: number;
}

/**
 * Why one way out of a physics bound is refused, in the one of two kinds it is
 * (issue #798).
 *
 * - **arithmetic** — the runtime cannot compute the value: an expression in the
 *   integrator is non-finite at it, whatever the rest of the rig does.
 *   `expression` says which and `lines` cites where.
 * - **behavioural** — the runtime computes it, finitely, and the rig runs
 *   wrongly: a run-away, an inverted jiggle, a constraint doing nothing.
 *   Refusing it is rigc's call, and the sentence says so.
 *
 * ⚠️ The line between them is **non-finite within the walk that measures it**,
 * never "non-finite eventually". [measured] through spine-core on the generated
 * physics fixture, stepped from `Physics.reset` at 60 fps under a displacing
 * animation: a setup `damping` of 2 is finite for 1,064 steps and its velocity
 * is Infinity at step 1,065, and 1.0001 is finite over 4,000; a `mass` of −1
 * takes the offset to 2.7e6 in 120 steps and is finite on every one. Every
 * run-away overflows at SOME horizon, so "eventually" would call each of them
 * arithmetic and the distinction would say nothing. The arithmetic arms are
 * non-finite from the first or second step: `mass` 0 at step 1, a `damping` of
 * −0.5 at 45 fps at step 2.
 *
 * `witness` is the value `T113` steps through the runtime to hold `kind`
 * against it: an arithmetic arm has to go non-finite within its 120 steps, a
 * behavioural one has to stay finite for all of them.
 */
export type PhysicsBoundBasis =
  | {
      kind: 'arithmetic';
      /** True for the pose values this arm is about — every one of them outside the bound. */
      when: (poseValue: number) => boolean;
      witness: PhysicsBasisWitness;
      /** The expression that is non-finite at the value, and what that does to the pose. */
      expression: string;
      /** Where the runtime computes it, in spine-core 4.3.13's `dist`. */
      lines: string;
    }
  | {
      kind: 'behavioural';
      /** True for the pose values this arm is about — every one of them outside the bound. */
      when: (poseValue: number) => boolean;
      witness: PhysicsBasisWitness;
      /** What the runtime does with the value, finitely — the reason the rig is wrong. */
      does: string;
    };

/**
 * One arm's reason, in the words every sentence that refuses a value by it
 * prints: an arithmetic arm names its expression and lines, a behavioural one
 * says that refusing it is rigc's call and then what the value does.
 *
 * ⚠️ The behavioural reason ENDS on `does`, so a sentence built on it ends on
 * what the value does — `T100` holds `strength`'s setup sentences to ending on
 * the row's own `outside` arm, and this order is what keeps that true.
 */
export function physicsBasisSays(arm: PhysicsBoundBasis): string {
  return arm.kind === 'arithmetic'
    ? `${arm.expression} (\`${arm.lines}\`)`
    : `the runtime runs this value finitely, so refusing it is rigc's call rather than the runtime's: ${arm.does}`;
}

/** The arm of a row's `basis` that holds for a pose value, or `undefined` where none does. */
export function physicsBasisFor(rule: PhysicsPoseRule, poseValue: number): PhysicsBoundBasis | undefined {
  return rule.basis.find((arm) => arm.when(poseValue));
}

/**
 * One physics property `A23` has an opinion about, stated once for the two
 * layers that hold it.
 *
 * ⚠️ **The keyed number and the pose field are not always the same number.**
 * `mass` is the one: `PhysicsConstraintMassTimeline.set` is
 * `pose.massInverse = 1 / value` (`Animation.js:2132-2145`) and the parser does
 * the same to a constraint's own `mass` (`SkeletonJson.js:309`), so a key states
 * a mass and the integrator reads its reciprocal. `toPose` IS that transform, and
 * every predicate here is written against the pose field rather than against the
 * keyed number — which is what makes "the compiler and the assertion apply the
 * same criterion" a property of the code and not a claim about it.
 */
export interface PhysicsPoseRule {
  /** The timeline name in skeleton JSON, and the motion spec's `property`. */
  timeline: string;
  /** The pose field the integrator reads. */
  field: keyof PhysicsJudgedPose;
  /** The pose field, from the number a key or the rig's tuning table states. */
  toPose: (value: number) => number;
  /** True when the integrator can use that pose field. */
  poseOk: (poseValue: number) => boolean;
  /**
   * The same question asked of a KEY, where it differs — `null` means it does
   * not. **Two rows have one, and in both the widening is to 0 exactly**, for
   * the same reason: a setup pose states what a constraint IS and a key states
   * what it is doing for a stretch, so a value that makes a constraint
   * permanently useless can be a deliberate span inside an animation.
   *
   * - `mix`: `update` opens with `if (mix === 0) return;`
   *   (`PhysicsConstraint.js:109-111`) and `PhysicsConstraintPose` documents the
   *   field as "a percentage (0+)", so a mix of exactly 0 is a state the runtime
   *   has a branch for. Measured, not assumed: the editor's own `sack-pro`
   *   example keys mix to 0 on 24 of its 36 mix keys, and applying the setup
   *   rule to keys would refuse all 24 (issue #610).
   * - `strength`: 0 takes the restoring term out of the velocity update and
   *   leaves `damping` and `inertia` applied, which is a released span rather
   *   than a broken constraint. Measured through spine-core on the generated
   *   overlay fixture, keying 0 for a span and restoring it (issue #727): no
   *   NaN; with no wind or gravity the offset coasts to a LIMIT rather than
   *   running away — 0.5 s of it and 2.0 s of it end 0.95 % apart — and the
   *   restoring key takes the offset from 5.5063 back under 0.01 in 54 steps at
   *   60 fps. With `gravity -40` acting, the offset travels at
   *   terminal velocity while the key holds (178 units over 0.5 s, 843 over
   *   2.0 s) and the restoring key still pulls it back to the never-keyed run's
   *   own equilibrium — 39.999969 against 40.000000 — in 13 steps. What that
   *   measurement rules out is the thing a key cannot undo, and the neighbour
   *   that HAS one is the contrast: a keyed `mass` of 0 is NaN from the first
   *   sub-step and still NaN after the restoring key, so it stays refused.
   */
  keyOk: ((poseValue: number) => boolean) | null;
  /**
   * True where a SETUP value this bound refuses leaves the constraint doing
   * **nothing**, rather than doing something wrong — so an animation keying a
   * value the bound accepts makes it effective, and a rig resting outside the
   * bound is off rather than broken.
   *
   * Only `mix` is, and it is measured rather than argued (issue #743). At rest —
   * setup pose, no animation applied, 36 steps at 60 fps — a constraint resting
   * at `mix` 0 leaves its bone at worldX 12.0000 on every frame, while one
   * resting at `mass` 0 reads NaN on every frame *although an animation keys
   * `mass` to 1*, because `massInverse` is already Infinity before anything
   * plays. Measured with the fixture's gravity at 0 and again at −40: the second
   * rig is NaN either way, since `m = t * massInverse` is Infinity and the force
   * it multiplies need not be non-zero for the product to be NaN.
   *
   * The same asymmetry is in the runtime's own text: `update` opens with
   * `if (mix === 0) return;` (`PhysicsConstraint.js:109-111`) and has no such
   * branch for the other three.
   *
   * ⚠️ This is NOT `keyOk !== null`, which also widens `strength`. That
   * one says what a KEY may hold; this says whether a key can rescue the SETUP
   * value — two different questions.
   */
  inertAtSetup: boolean;
  /**
   * What the runtime does with a value outside the bound, one arm per way out,
   * where the ways out do different things — or `null` where one sentence covers
   * them all. `A23`'s SETUP sentence reads the arm that holds for the value, and
   * the row's `why` — the KEY's sentence — is written from the same arms, so the
   * two cannot say different things about one number (issue #748).
   *
   * Only `strength` has two, and they are measured rather than argued: resting
   * at 0 the offset is only the bone's own lag, since nothing restores it,
   * while resting below 0 the restoring term is added instead of taken out and
   * the offset runs away — on the generated physics fixture, stepped at 60 fps
   * from `Physics.reset`, a setup `strength` of −100 grew the offset 28.35× over
   * 0.5 s with no sign change. The single sentence this replaced said "nothing
   * pulls it back" of both, which sends an author reading the negative one to
   * the wrong fix.
   */
  outside: readonly PhysicsOutsideArm[] | null;
  /**
   * Why each way out of the bound is refused — one arm per way out, arithmetic
   * or behavioural, disjoint and together covering every pose value `poseOk`
   * refuses (issue #798). `A23`'s setup sentence prints the arm that holds for
   * the value, and the row's `why` — the key's sentence — opens with the arms a
   * key can still take. Until this field existed `src/types.ts` said of all four
   * rows that "the bounds are the runtime's, not a policy", which is true of two
   * of the nine ways out.
   */
  basis: readonly PhysicsBoundBasis[];
  /** The bound in words, for a message: what the value has to be. */
  states: string;
  /** The bound a KEY is held to, where `keyOk` widens it. */
  statesKeyed: string;
  /**
   * What the runtime does outside the bound, with the lines that say so. It
   * OPENS with the basis of the ways out a key can take — the arithmetic
   * arm's expression, or the behavioural arm's "refusing it is rigc's call"
   * and what the value does (issue #798) — quoted off the same `basis` objects
   * the setup sentence prints, so the two cannot say different things.
   *
   * ⚠️ It is the sentence a **key** is refused with — `physicsKeyRefusal` is
   * this field's only reader, and the setup pose's own wording lives beside
   * `A23` in `validate.ts`. So a row whose `keyOk` widens the bound states here
   * what is wrong with the values a key can still be refused for, not what is
   * wrong with the value the widening admitted (issue #727).
   */
  why: string;
}

/**
 * What `A23`'s setup arm says about a pose value its rule refuses: the arm of
 * `outside` that holds for it, or the bound itself where the row has no arms or
 * none holds (a non-number the parser handed over, say).
 */
export function physicsOutsideSays(rule: PhysicsPoseRule, poseValue: number): string {
  if (!Number.isFinite(poseValue)) return `must be finite and ${rule.states}`;
  return rule.outside?.find((arm) => arm.when(poseValue))?.says ?? `must be ${rule.states}`;
}

/**
 * Whether the number a KEY states is one the runtime can use, judged on the pose
 * field it becomes rather than on itself.
 *
 * `null` when it is. The string is the tail of a message and names the bound and
 * the reason, never just "invalid".
 */
export function physicsKeyRefusal(rule: PhysicsPoseRule, value: number, posedBy?: number): string | null {
  // ⚠️ `posedBy` exists so the VALIDATOR can hand over the number the runtime's
  // own `PhysicsConstraint*Timeline.set` wrote, rather than rigc's reading of
  // what that call does. The compiler cannot: it links no runtime, by the rule in
  // CLAUDE.md, so it passes nothing and `toPose` answers. Those are two paths to
  // one number and a selftest control measures that they agree — without it this
  // parameter would be exactly the silent second opinion this table exists to
  // remove.

  // A finite double can overflow the frame's float32 and serialize as null.
  // Check the key itself before a reciprocal or a supplied pose hides it.
  if (!Number.isFinite(Math.fround(value))) {
    return `${value}; ${rule.timeline} must be finite when stored as a float32`;
  }
  const posed = posedBy ?? rule.toPose(value);
  // Keep the mass row's explanation of a zero key and its infinite inverse.
  if (!Number.isFinite(posed) && !(rule.field === 'massInverse' && value === 0)) {
    return `${value} (${rule.field} ${posed}); ${rule.field} must be finite`;
  }
  const ok = rule.keyOk ?? rule.poseOk;
  if (ok(posed)) return null;
  // The pose field only when it is a different number from the keyed one, which
  // is derived rather than declared: it is exactly `mass`, and only where the
  // reciprocal has moved.
  const shown = posed === value ? '' : ` (${rule.field} ${posed})`;
  return `${value}${shown}; must be ${rule.statesKeyed} — ${rule.why}`;
}
