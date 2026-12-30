import { type PhysicsEnvironment, type PhysicsStepContext, DEFAULT_PHYSICS_ENVIRONMENT, translatePhysics, rotatePhysics } from '../constraints_physics.ts';
import { CoreInputError, type CompiledDocument } from '../index.ts';

/**
 * What a batch walk sets on its physics before a pose (issue #1416, part C):
 * pose `index`'s change to the world every physics constraint answers — either
 * half, merged over the one standing as a live track's `setEnvironment` merges
 * it (`setEnvironmentOn`) — or `undefined` for none. Pose 0 is the reset pose;
 * pose `k + 1` is the one step `k` makes. `rigc render --environment` is the
 * caller (`src/render_core.ts`), and spine-core's poser sets the same values on
 * its `Skeleton` before the same update (`src/render.ts`), so the two posers
 * see one world at every step.
 */
export type StepEnvironment = (index: number) => Partial<PhysicsEnvironment> | undefined;

/** `environment`'s change for pose `index`, set on `ctx` as a live track sets one — validated and merged by `setEnvironmentOn`. */
export function setStepEnvironment(ctx: PhysicsStepContext, environment: StepEnvironment | undefined, index: number): void {
  const change = environment?.(index);
  if (change !== undefined) setEnvironmentOn(ctx, change, `the walk's, at pose ${index},`);
}

/**
 * How much faster than the frames a render's physics clock runs — and, since issue
 * #1389, a mesh comparison's (`src/meshcompare.ts`, `comparisonWalk`): each frame
 * moves the skeleton's clock — the time a physics constraint integrates — by
 * `physicsClockStep(1 / fps)`, the frame's step and `2⁻³⁰` of it more, while
 * the animation is applied at the running sum of the frame steps as before
 * (issue #1380).
 *
 * ⭐ **Why a render's physics clock is not the frame clock.** A physics
 * constraint keeps the time it has not yet integrated (`remaining`), takes
 * whole steps of `1 / fps` (its own `fps`, 60 by default) while at least one
 * step remains, and shows `offset − lag·(1 − remaining / step)`, `lag` being
 * everything this update's steps moved (`src/core/constraints_physics.ts`,
 * *The step*). Whenever a frame lasts a whole number of physics steps — 12,
 * 20, 30 and 60 fps against 60 Hz, and every second frame at 24 — the time
 * left at the frame's end is zero in exact arithmetic, and in doubles it is
 * either a few ulps above zero or a few ulps short of one whole step. Which of
 * the two is decided by rounding, not by the motion: the shown weight is 1 or
 * 0, so the spring is drawn one frame late or on time, and it changes regime
 * on a single frame. Measured on the public trailer (`show`, 20 fps, 321
 * frames): every spring jumps at frames 5, 12, 45 and 188 — the four frames
 * that arithmetic alone predicts — and the loop's start (frame 80, on time)
 * and end (frame 320, a frame late, which is what exact arithmetic draws)
 * differ by 31.70 units of vertex and 10.37 of bone
 * while every keyed bone agrees to 1.3e-12. spine-core 4.3.13 stepped the
 * same way draws the same frames to the bit: this is the runtime under a
 * fixed offline step, not a defect of the core's port, which is why the fix
 * is the render's schedule and the physics is untouched.
 *
 * Running the clock `2⁻³⁰` fast puts the time left a little ABOVE every
 * whole number of steps instead of on it, by `2⁻³⁰ · t` after `t` seconds:
 * 1.5e-8 s at 16 s, against a rounding error of at most a few ulps of the
 * clock (3.6e-15 s at 16 s) — so every tie resolves the way exact arithmetic
 * resolves it, a step taken, and the shown weight sits at 1 − 9e-7 rather
 * than flipping. It stays below the smallest gap a step boundary can fall
 * into for 7.8e5 s even at 23 fps against 60 Hz (a gap of 1/1380 s), and a
 * physics `reset` key, which restarts the time left from zero, is resolved
 * the same way on every frame after it, because the lead is taken on every
 * frame rather than once (read off the clock arithmetic with a reset at frame
 * 100, 16 s at the five rates: no tie; no tree probe keys a reset under the
 * render's clock). A pose stays a function of its frame
 * index alone: the lead does not depend on how many frames are asked for.
 *
 * Rejected, measured over the same arithmetic (16 s at 12, 20, 24, 25, 30 and
 * 60 fps): the clock as `i / fps` rather than a running sum (90 frames still
 * flipped at 20 fps); a one-time lead of half a step (114 flipped at 24 fps,
 * where half a step lands on the other tie); a one-time lead of any size,
 * which a `reset` key cancels; and snapping `remaining` inside the physics,
 * which changes the runtime's physics rather than the render's schedule and
 * which spine-core's poser could not follow.
 */
export const PHYSICS_CLOCK_LEAD = 2 ** -30;

/** What one frame of `step` seconds moves a render's physics clock by — `PHYSICS_CLOCK_LEAD`; both render posers and the mesh comparison step with it. */
export function physicsClockStep(step: number): number {
  return step + step * PHYSICS_CLOCK_LEAD;
}

/**
 * A live track's `clock` option (issue #1396, `../track.ts` and `../tracks.ts`):
 * the caller's function, called with each step, its answer checked before the
 * skeleton's clock moves by it — a finite time at or above 0, or the step
 * refused by name, as a step itself is. `who` names the track in the refusal.
 */
export function checkedClock(clock: (dt: number) => number, who: string): (dt: number) => number {
  return (dt) => {
    const moved = clock(dt);
    if (typeof moved !== 'number' || !Number.isFinite(moved) || moved < 0) throw new CoreInputError(`${who} clock moved the physics by ${String(moved)} for a step of ${dt}, not a finite time at or above 0`);
    return moved;
  };
}

/**
 * A live track's `setEnvironment` (issue #1416, `../track.ts` and `../tracks.ts`):
 * the world every physics constraint answers from the next pose on, set on the
 * track's physics context — `wind` and `gravity` each a pair of finite numbers,
 * either left out to keep the one that stands, and nothing else — or refused by
 * name, before anything moves. The pair is copied: the caller's array changed
 * later moves nothing.
 */
export function setEnvironmentOn(ctx: PhysicsStepContext, env: unknown, who: string): void {
  if (typeof env !== 'object' || env === null || Array.isArray(env)) throw new CoreInputError(`${who} setEnvironment was given ${env === null ? 'null' : Array.isArray(env) ? 'an array' : typeof env}, not an object { wind?: [x, y], gravity?: [x, y] }`);
  const given = env as Record<string, unknown>;
  for (const key of Object.keys(given)) {
    if (key !== 'wind' && key !== 'gravity') throw new CoreInputError(`${who} setEnvironment names "${key}", which is not one of [wind, gravity]`);
  }
  const pair = (key: 'wind' | 'gravity'): readonly [number, number] | undefined => {
    const v = given[key];
    if (v === undefined) return undefined;
    if (!Array.isArray(v) || v.length !== 2 || !Number.isFinite(v[0]) || !Number.isFinite(v[1])) throw new CoreInputError(`${who} setEnvironment's ${key} is ${JSON.stringify(v)}, not a pair of finite numbers [x, y] (x to the right, y down)`);
    return Object.freeze([v[0] as number, v[1] as number] as const);
  };
  const wind = pair('wind');
  const gravity = pair('gravity');
  const standing = ctx.env ?? DEFAULT_PHYSICS_ENVIRONMENT;
  ctx.env = Object.freeze({ wind: wind ?? standing.wind, gravity: gravity ?? standing.gravity });
}

/** The environment a live track's physics answers now (`setEnvironmentOn`): spine-core's initial one where none was set. */
export function environmentOf(ctx: PhysicsStepContext): PhysicsEnvironment {
  return ctx.env ?? DEFAULT_PHYSICS_ENVIRONMENT;
}

/** Validate the complete explicit selection before any remembered state changes. */
export function checkedPhysicsScope(doc: CompiledDocument, scope: readonly string[] | undefined, who: string): ReadonlySet<string> | undefined {
  if (scope === undefined) return undefined;
  if (!Array.isArray(scope)) throw new CoreInputError(`${who} physics movement scope is ${String(scope)}, not an array of physics constraint names`);
  const selected = new Set<string>();
  for (const name of scope) {
    if (typeof name !== 'string') throw new CoreInputError(`${who} physics movement scope name ${String(name)} is not a string`);
    const constraint = doc.constraints.find((c) => c.kind === 'physics' && c.name === name)
      ?? doc.constraints.find((c) => c.name === name);
    if (constraint === undefined) throw new CoreInputError(`${who} physics movement scope: no constraint "${name}"; this document declares [${doc.constraints.map((c) => c.name).join(', ')}]`);
    if (constraint.kind !== 'physics') throw new CoreInputError(`${who} physics movement scope: constraint "${name}" is ${constraint.kind}, not physics`);
    selected.add(name);
  }
  return selected;
}

/** A live track's `physicsTranslate` (issue #1416): `x` and `y` finite, or refused by name before anything moves; then `translatePhysics`. */
export function translateOn(ctx: PhysicsStepContext, x: number, y: number, who: string, scope?: ReadonlySet<string>): void {
  for (const [k, v] of [['x', x], ['y', y]] as const) {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new CoreInputError(`${who} physicsTranslate's ${k} is ${String(v)}, not a finite distance in the skeleton's world`);
  }
  translatePhysics(ctx, x, y, scope);
}

/** A live track's `physicsRotate` (issue #1416): `x`, `y` and `degrees` finite, or refused by name before anything moves; then `rotatePhysics`. */
export function rotateOn(ctx: PhysicsStepContext, x: number, y: number, degrees: number, who: string, scope?: ReadonlySet<string>): void {
  for (const [k, v] of [['x', x], ['y', y], ['degrees', degrees]] as const) {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new CoreInputError(`${who} physicsRotate's ${k} is ${String(v)}, not a finite number`);
  }
  rotatePhysics(ctx, x, y, degrees, scope);
}

/**
 * The animation time a looping track applies its animation at (`../walk.ts`,
 * *The time*): the track time wrapped by the duration, and 0 over a duration
 * of 0.
 */
export function loopedTime(trackTime: number, duration: number): number {
  return duration === 0 ? 0 : trackTime % duration;
}
