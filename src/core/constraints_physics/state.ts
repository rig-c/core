import { RUNTIME_PI, type CoreWorld } from '../world.ts';
import type { CorePhysicsRecord } from './records.ts';

/** Degrees to radians as the runtime converts them (`MathUtils.degRad`, `pi / 180` with the runtime's pi). */
const RUNTIME_RAD = RUNTIME_PI / 180;

/** One physics constraint's state between two updates (the header's *The step*). */
export interface PhysicsState {
  /** The next update takes the bone where it is and integrates nothing: set by a reset and on a constraint never updated. */
  pending: boolean;
  lastTime: number;
  remaining: number;
  ux: number;
  uy: number;
  cx: number;
  cy: number;
  tx: number;
  ty: number;
  xOffset: number;
  xLag: number;
  xVelocity: number;
  yOffset: number;
  yLag: number;
  yVelocity: number;
  rotateOffset: number;
  rotateLag: number;
  rotateVelocity: number;
  scaleOffset: number;
  scaleLag: number;
  scaleVelocity: number;
}

/** A constraint's state before its first update: pending, its clock at 0. */
export function freshPhysicsState(): PhysicsState {
  return { pending: true, lastTime: 0, remaining: 0, ux: 0, uy: 0, cx: 0, cy: 0, tx: 0, ty: 0, xOffset: 0, xLag: 0, xVelocity: 0, yOffset: 0, yLag: 0, yVelocity: 0, rotateOffset: 0, rotateLag: 0, rotateVelocity: 0, scaleOffset: 0, scaleLag: 0, scaleVelocity: 0 };
}

/** A reset: offsets, velocities and lags cleared, nothing remaining, the clock read at `time`, pending. */
export function resetPhysicsState(s: PhysicsState, time: number): void {
  s.remaining = 0;
  s.lastTime = time;
  s.pending = true;
  s.xOffset = s.xLag = s.xVelocity = 0;
  s.yOffset = s.yLag = s.yVelocity = 0;
  s.rotateOffset = s.rotateLag = s.rotateVelocity = 0;
  s.scaleOffset = s.scaleLag = s.scaleVelocity = 0;
}

/** The runtime's two phases the oracle steps with: `reset` resets the state first. */
export type PhysicsPhase = 'reset' | 'update';

/** What steps one constraint — `stepPhysics` unless a plant passes another. */
export type PhysicsStepper = (r: CorePhysicsRecord, w: CoreWorld, length: number, ctx: PhysicsStepContext) => boolean;

/** What a stepped pose carries into every physics constraint it applies. */
export interface PhysicsStepContext {
  phase: PhysicsPhase;
  /** Live track's final parameter layer, after authored/keyed/slider values (issue #1541). */
  parameters?: { apply(record: CorePhysicsRecord): CorePhysicsRecord };
  /** The skeleton's clock: the sum of every step's delta so far. */
  time: number;
  /** Each constraint's state, by name, carried from update to update. */
  states: Map<string, PhysicsState>;
  /** The step itself; a control passes a planted copy. */
  step?: PhysicsStepper;
  /**
   * The animation time the walk last applied the animation at, −1 before its
   * first apply — a fresh track's `TrackEntry.animationLast`, read −1 on
   * spine-core 4.3.13 (issue #960). A `reset` key fires on an apply from it
   * to the step's time (`resetCrossed`).
   */
  last: number;
  /**
   * The walk's track loops (`../walk.ts`, issue #1025): a step whose animation
   * time went down from `last` wrapped, and crosses the keys `resetCrossed`
   * names for that. Absent on every walk but the looping one.
   */
  loop?: boolean;
  /** A plant only (issue #1049, `sliderPhysicsLastsOnePass: false`): what the sliders wrote on the step before, by constraint and field. */
  carried?: Map<string, Partial<Record<'inertia' | 'strength' | 'damping' | 'massInverse' | 'wind' | 'gravity' | 'mix', number>>>;
  /** Each `constraint/field` the step's own animation keys — what the planted carried write gives way to. */
  keyedNow?: Set<string>;
  /** A plant only (issue #1049, `sliderPhysicsFromCurrent: false`): each physics record's setup values, before the step's own animation. */
  setupRecords?: Map<string, CorePhysicsRecord>;
  /**
   * The world every constraint answers (issue #1416, the header's *The
   * environment*): the skeleton's wind and gravity directions, as a caller set
   * them on the live track. Absent, spine-core's own initial values
   * (`DEFAULT_PHYSICS_ENVIRONMENT`), which is every walk but a live one a
   * caller set it on.
   */
  env?: PhysicsEnvironment;
}

/**
 * The world a physics constraint answers (issue #1416): spine-core 4.3.13's
 * four skeleton fields `windX`, `windY`, `gravityX` and `gravityY`, as
 * `wind: [windX, windY]` and `gravity: [gravityX, gravityY]` — the
 * DIRECTIONS the constraints' own `wind` and `gravity` act along, which are
 * each constraint's response to them (the header's *The environment*). In the
 * runtime's convention: x to the right, **y down** — a positive y component
 * pulls a constraint toward the bottom of the screen, as `gravity: [0, 1]`
 * does.
 */
export interface PhysicsEnvironment {
  readonly wind: readonly [number, number];
  readonly gravity: readonly [number, number];
}

/** spine-core 4.3.13's initial `Skeleton.windX, windY, gravityX, gravityY` — `1, 0, 0, 1` — the world of every walk nobody set one on. */
export const DEFAULT_PHYSICS_ENVIRONMENT: PhysicsEnvironment = Object.freeze({ wind: Object.freeze([1, 0] as const), gravity: Object.freeze([0, 1] as const) });

/**
 * `Skeleton.physicsTranslate(x, y)` on the states in `ctx` (issue #1416): every
 * constraint's next update sees its bone moved by `(x, y)` in the skeleton's
 * world (y up) — the consumer moved the whole rig by that much since the last
 * pose. A constraint with no state yet has not been updated, and its first
 * update is pending, so the runtime's translation of it is read by nothing.
 */
export function translatePhysics(ctx: PhysicsStepContext, x: number, y: number, scope?: ReadonlySet<string>): void {
  for (const [name, s] of ctx.states) {
    if (scope !== undefined && !scope.has(name)) continue;
    s.ux -= x;
    s.uy -= y;
    s.cx -= x;
    s.cy -= y;
  }
}

/**
 * `Skeleton.physicsRotate(x, y, degrees)` on the states in `ctx` (issue
 * #1416): every constraint's next update sees its bone turned by `degrees`
 * (counter-clockwise, the runtime's pi) about `(x, y)` in the skeleton's world —
 * a translation of each constraint by how far that turn carries the origin it
 * last saw, as `PhysicsConstraint.rotate` computes it.
 */
export function rotatePhysics(ctx: PhysicsStepContext, x: number, y: number, degrees: number, scope?: ReadonlySet<string>): void {
  const r = degrees * RUNTIME_RAD;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  for (const [name, s] of ctx.states) {
    if (scope !== undefined && !scope.has(name)) continue;
    const dx = s.cx - x;
    const dy = s.cy - y;
    const tx = dx * cos - dy * sin - dx;
    const ty = dx * sin + dy * cos - dy;
    s.ux -= tx;
    s.uy -= ty;
    s.cx -= tx;
    s.cy -= ty;
  }
}

/** A constraint's state in `ctx`, created fresh on its first update. */
export function physicsState(ctx: PhysicsStepContext, name: string): PhysicsState {
  let s = ctx.states.get(name);
  if (s === undefined) {
    s = freshPhysicsState();
    ctx.states.set(name, s);
  }
  return s;
}

/** A fresh step context for one animation's walk (or the setup's reset), the plant's step in place of `stepPhysics` when a control passes one. */
export function freshStepContext(step?: PhysicsStepper): PhysicsStepContext {
  return { phase: 'reset', time: 0, states: new Map(), last: -1, ...(step ? { step } : {}) };
}
