/** What `physicsStepStability` reads off one pose of a physics constraint. */
export interface PhysicsStepStability {
  /** `strength · massInverse · step²`, as the step's own products form it: `strength * (step * massInverse) * step`. */
  readonly k: number;
  /** The per-step velocity decay, `damping ** (60 * step)` — the runtime's own expression. */
  readonly d: number;
  /** `2 · (1 + d)`: for `d` below 1 the step is stable exactly when `k` is below it. */
  readonly bound: number;
  /** The largest magnitude among the step map's two eigenvalues — what one step multiplies an undisturbed offset by, at most. */
  readonly growth: number;
  /** `k < bound` and `d < 1`, both strictly. */
  readonly stable: boolean;
}

/**
 * Whether one pose of a physics constraint integrates to rest or runs away
 * (issue #1416, part B) — a joint condition on three of the four values
 * `PHYSICS_POSE_RULES` bounds one at a time, and on the constraint's `step`.
 *
 * 🔑 Every substep of `stepPhysics` (`src/core/constraints_physics.ts`, held to
 * spine-core's `PhysicsConstraint.update` at tolerance 0) is, on each driven
 * component, `v += (force − offset·strength)·m; offset += v·step; v *= d` with
 * `m = step · massInverse` and `d = damping ** (60·step)`. The force is
 * additive — wind and gravity set how far the offset goes, never whether it
 * comes back — so with `u = v·step` the step is the linear map
 * `[offset; u] ← [[1 − k, 1], [−k·d, d]]·[offset; u]`, `k = strength·m·step`:
 * trace `1 − k + d`, determinant `d`. For `d` in `[0, 1)` both eigenvalues lie
 * inside the unit circle exactly when `0 < k < 2·(1 + d)`. The lower end is the
 * strength row's; this is the upper.
 *
 * ⚠️ **Not at `d = 1`** — this comment said `[0, 1]` until issue #1422, and it
 * was false at that end. The determinant is `d`, so at `d = 1` the product of the
 * two eigenvalues is 1, and for every `0 < k < 4` they are a complex pair of
 * modulus `√d` = 1: on the circle, not inside it. One such link never decays
 * (marginal), and two on one chain stepping alike resonate and grow without
 * limit — measured on #1422, and the reason the damping row now ends below 1
 * (`DAMPING_AT_1`). `d` is 1 for a `damping` of 1 at every rate, and — in the
 * runtime's own doubles — for a `damping` a hair under 1 at a high enough rate:
 * [measured] the largest double below 1 gives `d` exactly 1 from fps 121 on,
 * while the largest float32 below 1, which is all a key can hold, needs about
 * 6.4·10¹⁰. The runtime then multiplies every velocity by exactly 1, so `stable`
 * requires `d < 1` as well, and A23 names that case by the decay it reached.
 *
 * ⚠️ **Strict.** At `k = 2·(1 + d)` one eigenvalue is exactly −1: the offset
 * flips sign every step and never settles, and at `d = 1` the two coincide and
 * it grows linearly.
 *
 * 📏 [measured, issue #1416's comment of 2026-10-14] on 270 generated rigs —
 * x, y, rotate, scaleX and shearX drives; strength 10/100/1000; mass 0.1/1; fps
 * 5/15/60; damping 0/0.85/1 — 115 of 115 with `k > bound` ran past 10⁶ units
 * under a unit gust along the drive (92 of them in the runtime's default world
 * with nothing set), 145 of 145 with `k < bound` stayed bounded, core and
 * spine-core identical bit for bit. The 10 exactly on it (damping 1, k = 4)
 * stayed under 10⁶ in the 6 s walk, which is why the 6 s classifier cannot
 * stand for this edge: the x, y and scaleX ones ended the walk at their peak,
 * still growing, and rotate and shearX swung their tip the bone's full length.
 * All 270 passed every gate before this, because each value was inside its
 * own row.
 *
 * The products are formed in the runtime's own order (`m = t * massInverse`,
 * `d = damping ** (60 * t)`), so the number printed is the runtime's `k`
 * rather than a re-association of it.
 */
export function physicsStepStability(strength: number, massInverse: number, damping: number, step: number): PhysicsStepStability {
  const m = step * massInverse;
  const k = strength * m * step;
  const d = damping ** (60 * step);
  const bound = 2 * (1 + d);
  const trace = 1 - k + d;
  const disc = trace * trace - 4 * d;
  const growth = disc >= 0 ? Math.max(Math.abs(trace + Math.sqrt(disc)), Math.abs(trace - Math.sqrt(disc))) / 2 : Math.sqrt(d);
  return { k, d, bound, growth, stable: k < bound && d < 1 };
}
