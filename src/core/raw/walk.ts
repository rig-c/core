import { type CompiledDocument, CoreInputError, shownAttachment, rawNumber } from '../index.ts';
import { type TimelinePlant, type LocalAdjust, posedBoneWorldAlone, posedSlots } from '../animation.ts';
import type { RawReset, RawPose, ScanPose } from './types.ts';
import { RAW_MODE, type WalkMode, type ScanPlant, roundPlant } from './geometry.ts';
import { type StepEnvironment, checkedClock, loopedTime, setStepEnvironment } from './physics.ts';
import type { freshStepContext, PhysicsStepContext } from '../constraints_physics.ts';
import { eventsFired } from '../events.ts';
import { RAW_SHAPE, SCAN_SHAPE, scanShape, type PoseShape } from './pose-shape.ts';
import { poseStepFrom, resetSetup, walkContext } from './pose-step.ts';

export { openRawTracksPath, type RawTracksPath, type StepPosers } from './pose-step.ts';

function withClock(mode: WalkMode, clock?: (dt: number) => number): WalkMode {
  if (clock === undefined) return mode;
  if (typeof clock !== 'function') throw new CoreInputError(`the raw walk's clock is ${typeof clock}, not a function`);
  return { ...mode, clock: checkedClock(clock, "the raw walk's") };
}

/**
 * One animation walked at the caller's steps (the header's *One step*): the
 * reset pose at 0, then one pose per step of `steps` — `steps.length + 1`
 * poses in all. `src/render.ts`'s walk is `count` steps of `1/fps`;
 * `src/deformmeasure.ts`'s is one step of `time`. A step must be a finite
 * time at or above 0; the animation must be the document's; a construct the
 * core would leave out refuses the call by name. `reset` is where the
 * physics is reset (`RawReset`): `animation` for render's walk, `setup` for
 * deformmeasure's one jump.
 */
export function poseRawAnimation(doc: CompiledDocument, animation: string, steps: readonly number[], plant: TimelinePlant = {}, reset: RawReset = 'animation'): RawPose[] {
  return walkIn(doc, animation, steps, plant, reset, RAW_MODE);
}

/**
 * `poseRawAnimation`, each pose handed to `visit` as it is posed rather than
 * collected (issue #1180): the same walk, the same poses in the same order,
 * and the caller holds as many of them as it keeps. `src/render_core.ts`
 * draws each and lets it go, so a render holds one pose and not an
 * animation's series — on the production rig the core poser's render peaked
 * highest on, the largest animation's series was 153 MiB of retained heap.
 * A refusal is thrown from the pose it is met at, after `visit` has seen the
 * poses before it. `clock`, when given, is what each step moves the physics
 * clock by in place of the step itself — the render's offline schedule
 * (`physicsClockStep` below, issue #1380); the track time and
 * the animation time are the steps' running sum either way.
 */
export function poseRawAnimationEach(doc: CompiledDocument, animation: string, steps: readonly number[], plant: TimelinePlant, reset: RawReset, visit: (pose: RawPose, index: number) => void, clock?: (dt: number) => number, environment?: StepEnvironment): void {
  walkEach(doc, animation, steps, plant, reset, withClock(RAW_MODE, clock), RAW_SHAPE, visit, environment);
}

/**
 * The live track's looping mode (`../track.ts`, issue #1276) as a batch walk's:
 * the animation time the track time wrapped by the duration, `reset` keys
 * fired across the wrap, the clipped rows cut as the raw entry cuts them, and
 * no value that is not finite kept.
 */
const RAW_LOOPED_MODE: WalkMode = { loop: true, keep: false, live: true };

/**
 * `poseRawAnimationEach` on a looping track (issue #1684): the same walk in the
 * live track's looping mode (`RAW_LOOPED_MODE`) — the walk `render --preroll`
 * takes, which carries the physics across every wrap as a player's looping
 * track does. Not part of the entry's promised surface: `src/render_core.ts`
 * is its one caller, and spine-core's poser takes the same walk through
 * `setAnimation(0, name, true)`.
 */
export function poseRawLoopEach(doc: CompiledDocument, animation: string, steps: readonly number[], plant: TimelinePlant, reset: RawReset, visit: (pose: RawPose, index: number) => void, clock?: (dt: number) => number, environment?: StepEnvironment): void {
  walkEach(doc, animation, steps, plant, reset, withClock(RAW_LOOPED_MODE, clock), RAW_SHAPE, visit, environment);
}

/**
 * `poseRawAnimation` in `mode`: the raw entry's walk, or the looping walk
 * `../walk.ts` documents — the animation time the track time wrapped by the
 * duration, every value kept whatever it is. Each difference is a branch on
 * `mode` here, so the raw entry's walk is the one it was.
 */
export function walkIn(doc: CompiledDocument, animation: string, steps: readonly number[], plant: TimelinePlant, reset: RawReset, mode: WalkMode): RawPose[] {
  const poses: RawPose[] = [];
  walkEach(doc, animation, steps, plant, reset, mode, RAW_SHAPE, (pose) => poses.push(pose));
  return poses;
}

/**
 * `walkIn` as the scan reads it (`ScanPose`, issue #1179, the second part):
 * the same walk — every pose posed by the same operations in the same order,
 * every refusal at the same place — each pose assembled into what A10 reads.
 * `../walk.ts`'s `scanLoopingWalk` is its one caller.
 */
export function scanWalkIn(doc: CompiledDocument, animation: string, steps: readonly number[], plant: TimelinePlant, reset: RawReset, mode: WalkMode, scanPlant: ScanPlant = {}): ScanPose[] {
  const poses: ScanPose[] = [];
  walkEach(doc, animation, steps, plant, reset, mode, scanPlant.vertices === undefined ? SCAN_SHAPE : scanShape(scanPlant), (pose) => poses.push(pose));
  return poses;
}

/**
 * A walk between two of its steps (issue #1276): everything `walkEach` carries
 * from one step to the next, held in one object, so the walk can be stepped one
 * `dt` at a time (`openTrack` in `../track.ts`) as well as over a list. That is
 * the physics context (`ctx`: the skeleton's clock, the phase, each physics
 * constraint's state, the animation time a `reset` key is crossed from, whether
 * the track loops), the running track time, the animation time of the step
 * before (−1 before the first) and what the walk was opened with. Nothing else
 * survives a step: every pose is posed from the setup pose at its time.
 */
export interface TrackState<P> {
  readonly doc: CompiledDocument;
  readonly anim: CompiledDocument['animations'][number];
  /** The runtime's duration (`CoreAnimationTimelines.duration`). */
  readonly duration: number;
  readonly mode: WalkMode;
  readonly plant: TimelinePlant;
  /** `plant` with the mode's rounding (`roundPlant`). */
  readonly raw: TimelinePlant;
  readonly resolve: NonNullable<TimelinePlant['shown']>;
  readonly shape: PoseShape<P>;
  readonly ctx: ReturnType<typeof freshStepContext>;
  /** The caller's adjustment of each step's locals (`LocalAdjust` in `../animation.ts`): the live track's `adjust`, absent on every batch walk. */
  readonly adjust?: LocalAdjust;
  /** The running sum of the steps taken. */
  trackTime: number;
  /** The animation time of the step before, −1 before the first. */
  last: number;
}

/** The document's animation named `animation`, or the walk refused naming the document's animations. */
function animationOf(doc: CompiledDocument, animation: string): CompiledDocument['animations'][number] {
  const anim = doc.animations.find((a) => a.name === animation);
  if (anim === undefined) throw new CoreInputError(`animation "${animation}" is not one of this document's [${doc.animations.map((a) => a.name).join(', ')}]`);
  return anim;
}

/**
 * A walk opened (issue #1276): the refusals a walk makes before its first pose,
 * then pose 0 — the reset — and the state the walk steps on from. Under
 * `reset: 'setup'` pose 0 is the setup pose, reset; under `animation` it is the
 * animation applied at 0 and reset there, a step of 0 (`stepWalk`'s `first`).
 */
function openWalk<P>(doc: CompiledDocument, anim: CompiledDocument['animations'][number], plant: TimelinePlant, reset: RawReset, mode: WalkMode, shape: PoseShape<P>, adjust?: LocalAdjust, before?: (ctx: PhysicsStepContext) => void): { track: TrackState<P>; first: P } {
  if (reset !== 'setup' && reset !== 'animation') throw new CoreInputError(`the raw walk's reset is "${String(reset)}", expected "animation" or "setup"`);
  const ctx = walkContext(doc, plant);
  // What the caller sets before pose 0 (issue #1416, part C): the batch walk's environment for the reset pose.
  before?.(ctx);
  if (mode.loop && mode.wrapResets !== false) ctx.loop = true;
  const track: TrackState<P> = { doc, anim, duration: anim.timelines.duration, mode, plant, raw: { ...plant, ...roundPlant(mode) }, resolve: plant.shown ?? shownAttachment, shape, ctx, adjust, trackTime: 0, last: -1 };
  if (reset === 'setup') {
    return { track, first: resetSetup(doc, { ...plant, ...roundPlant(mode) }, ctx, shape, plant, mode) };
  }
  return { track, first: stepWalk(track, 0, true) };
}

/**
 * One step of a walk (the header's *One step*): the track time moved by `dt`,
 * the animation applied at the mode's time from the setup pose, the physics
 * clock moved by the step, and the pose assembled in the track's shape.
 * `first` is the reset pose under `reset: 'animation'` — a step of 0 that
 * resets the physics there — and nothing else passes it.
 */
function stepWalk<P>(track: TrackState<P>, dt: number, first = false): P {
  const { doc, anim, duration, mode, plant, raw, resolve, shape, ctx, adjust } = track;
  track.trackTime += dt;
  const trackTime = track.trackTime;
  if (!mode.keep && !Number.isFinite(trackTime)) throw new CoreInputError(`the raw walk's track time is ${trackTime} after a step of ${dt}, expected a finite time`);
  const last = track.last;
  const t = mode.loop ? (mode.time ?? loopedTime)(trackTime, duration, trackTime - dt) : trackTime < duration ? trackTime : duration;
  const before = ctx.time;
  ctx.time += mode.clock === undefined ? dt : mode.clock(dt, t - (first ? 0 : Math.max(last, 0)));
  if (!mode.keep && !Number.isFinite(ctx.time)) throw new CoreInputError(`the raw walk's physics time is ${ctx.time} after a step of ${dt}, expected a finite time`);
  // A10's looping walk fires no event here — its one reader reads none — nor cuts its drawn attachments through a clip (`NO_CLIPPED_ROWS`), so its
  // `clipped` rows are empty. The live track's looping mode (`live`) fires its events across the wrap by the rule `../track.ts` states as measured.
  const fire = plant.events ?? eventsFired;
  const keys = anim.timelines.events;
  const adjustment = adjust === undefined ? undefined : { callback: adjust, context: { trackTime, animation: anim.name, globalTime: trackTime } };
  const pose = poseStepFrom(doc, plant, resolve, shape, mode, ctx, first, trackTime, t, {
    world: (sliders) => posedBoneWorldAlone(doc, anim.timelines, t, raw, anim.constraints, sliders, { ctx, before, adjustment }),
    slots: (sliders, placeholders) => posedSlots(doc, anim.timelines, t, raw, sliders, placeholders),
    drawOrder: anim.timelines.drawOrder,
    at: t,
    sample: { timelines: anim.timelines, t },
    events: () => (mode.loop && mode.live !== true ? [] : mode.loop ? fire(keys, last, t, rawNumber, t < last) : fire(keys, last, t, rawNumber)),
  });
  track.last = t;
  return pose;
}

/** `walkIn`'s walk, each pose assembled in `shape` and handed to `visit` in order as it is posed (`poseRawAnimationEach`): the walk opened, then stepped over `steps`. */
function walkEach<P>(doc: CompiledDocument, animation: string, steps: readonly number[], plant: TimelinePlant, reset: RawReset, mode: WalkMode, shape: PoseShape<P>, visit: (pose: P, index: number) => void, environment?: StepEnvironment): void {
  const anim = animationOf(doc, animation);
  const bad = steps.findIndex((s) => !Number.isFinite(s) || s < 0);
  if (bad >= 0) throw new CoreInputError(`step ${bad} is ${steps[bad]}, not a finite time at or above 0`);
  const { track, first } = openWalk(doc, anim, plant, reset, mode, shape, undefined, environment === undefined ? undefined : (ctx) => setStepEnvironment(ctx, environment, 0));
  let visited = 0;
  visit(first, visited++);
  for (const dt of steps) {
    setStepEnvironment(track.ctx, environment, visited);
    visit(stepWalk(track, dt), visited++);
  }
}

/**
 * The raw entry's walk opened for stepping one `dt` at a time (issue #1276,
 * `openTrack` in `../track.ts`): the same refusals in the same order as
 * `walkIn`'s past the step list, pose 0 as `walkIn` poses it, and the state
 * `stepRawTrack` steps. Every pose is assembled as the raw entry's
 * (`RAW_SHAPE`).
 */
export function openRawTrack(doc: CompiledDocument, animation: string, plant: TimelinePlant, reset: RawReset, mode: WalkMode, adjust?: LocalAdjust, before?: (ctx: PhysicsStepContext) => void): { track: TrackState<RawPose>; first: RawPose } {
  return openWalk(doc, animationOf(doc, animation), plant, reset, mode, RAW_SHAPE, adjust, before);
}

/** One step of an opened raw track (`openRawTrack`): `walkIn`'s step, the step itself checked by the caller. */
export function stepRawTrack(track: TrackState<RawPose>, dt: number): RawPose {
  return stepWalk(track, dt);
}
