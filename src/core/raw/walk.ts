import { type CompiledDocument, type CoreSlotRow, type CorePlant, CoreInputError, shownAttachment, poseSetup, rawNumber } from '../index.ts';
import { type TimelinePlant, type LocalAdjust, posedBoneWorldAlone, posedSlots, type CoreAnimationTimelines } from '../animation.ts';
import type { RawReset, RawPose, ScanPose, RawEvent } from './types.ts';
import { RAW_MODE, type WalkMode, type ScanPlant, rawBones, rawDrawn, drawOrderOf, scanBones, scanDrawn, roundPlant, finite } from './geometry.ts';
import { type StepEnvironment, loopedTime, setStepEnvironment } from './physics.ts';
import type { CoreWorld } from '../world.ts';
import type { ShownGeometry } from '../vertices.ts';
import { freshStepContext, type PhysicsStepContext, steppedPreviousPassWhy } from '../constraints_physics.ts';
import { constraintsAbsentWhy, pathAnimationsWhy } from '../constraints.ts';
import { eventsFired, type CoreEventRow } from '../events.ts';
import type { SliderApplication } from '../constraints_slider.ts';
import { type CoreDrawOrderKey, drawOrderAt } from '../draw_order.ts';
import { attachmentStates } from '../deform.ts';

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
  walkEach(doc, animation, steps, plant, reset, clock === undefined ? RAW_MODE : { ...RAW_MODE, clock: (dt) => clock(dt) }, RAW_SHAPE, visit, environment);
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
  walkEach(doc, animation, steps, plant, reset, clock === undefined ? RAW_LOOPED_MODE : { ...RAW_LOOPED_MODE, clock: (dt) => clock(dt) }, RAW_SHAPE, visit, environment);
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

/** What one step of a walk posed, before a pose is assembled from it (`PoseShape`). */
interface WalkStep {
  trackTime: number;
  animationTime: number;
  world: Map<string, CoreWorld>;
  slots: CoreSlotRow[];
  drawOrder: string[];
  shown: ShownGeometry[];
  /** The events the step fired, computed when called — after the drawn rows, as the raw entry has always ordered its refusals. */
  events: () => RawEvent[];
}

/**
 * What a walk assembles each pose into (issue #1179, the second part): the raw
 * entry's whole pose (`RAW_SHAPE`), or the scan's (`SCAN_SHAPE`). The walk
 * (`walkEach`) is one body: every number a pose carries is computed there and
 * in the two assemblers below, by the same calls, whatever the shape. A shape
 * chooses only what is assembled from what was posed — the scan drops the
 * readings and copies nothing it reads is computed from — and keeps the
 * order of every call that can refuse.
 *
 * No shape forms the oracle's bone rows: no walk pose carries them, and the
 * rounding they are formed through refuses nothing, so every step poses the
 * world alone (`posedBoneWorldAlone`). The rows are the sample's
 * (`posedBoneRows`, `posedBoneWorld`), formed there as before. The core
 * suite's `CO62` reads the walk's modules for a call that forms them.
 */
interface PoseShape<P> {
  /** The reset pose at the setup (`reset: 'setup'`). */
  setup: (doc: CompiledDocument, world: Map<string, CoreWorld>, slots: CoreSlotRow[], drawOrder: string[], shown: ShownGeometry[], plant: CorePlant, mode: WalkMode) => P;
  /** One step's pose. */
  step: (doc: CompiledDocument, posed: WalkStep, plant: CorePlant, mode: WalkMode) => P;
}

/** The raw entry's pose, assembled as it always was: at the reset the bones, then the drawn rows; at a step the drawn rows, the events, then the bones. */
const RAW_SHAPE: PoseShape<RawPose> = {
  setup: (doc, world, slots, drawOrder, shown, plant, mode) => ({ trackTime: 0, animationTime: 0, bones: rawBones(doc, world), slots, drawOrder, ...rawDrawn(doc, shown, world, drawOrder, plant, mode), events: [], shown: drawOrderOf(shown, drawOrder) }),
  step: (doc, p, plant, mode) => {
    const drawn = rawDrawn(doc, p.shown, p.world, p.drawOrder, plant, mode);
    const stage = plant.stage;
    if (stage !== undefined) stage.begin('readout');
    const events = p.events();
    const pose: RawPose = { trackTime: p.trackTime, animationTime: p.animationTime, bones: rawBones(doc, p.world), slots: p.slots, drawOrder: p.drawOrder, ...drawn, events, shown: p.shown };
    if (stage !== undefined) stage.end('readout');
    return pose;
  },
};

/** The scan's pose (`ScanPose`), in the raw shape's order: the scan's walk is a looping one, which fires no event. */
function scanShape(scanPlant: ScanPlant): PoseShape<ScanPose> {
  return {
    setup: (doc, world, slots, drawOrder, shown, plant, mode) => {
      const bones = scanBones(doc, world);
      return { animationTime: 0, bones, slots, drawn: scanDrawn(doc, shown, world, drawOrder, plant, mode, scanPlant) };
    },
    step: (doc, p, plant, mode) => {
      const drawn = scanDrawn(doc, p.shown, p.world, p.drawOrder, plant, mode, scanPlant);
      return { animationTime: p.animationTime, bones: scanBones(doc, p.world), slots: p.slots, drawn };
    },
  };
}
const SCAN_SHAPE: PoseShape<ScanPose> = scanShape({});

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
  const why = constraintsAbsentWhy(doc) ?? pathAnimationsWhy(doc) ?? steppedPreviousPassWhy(doc);
  if (why !== null) throw new CoreInputError(`the raw walk leaves the bones out: ${why}`);
  const ctx = freshStepContext(plant.physicsStep);
  // What the caller sets before pose 0 (issue #1416, part C): the batch walk's environment for the reset pose.
  before?.(ctx);
  if (mode.loop && mode.wrapResets !== false) ctx.loop = true;
  const track: TrackState<P> = { doc, anim, duration: anim.timelines.duration, mode, plant, raw: { ...plant, ...roundPlant(mode) }, resolve: plant.shown ?? shownAttachment, shape, ctx, adjust, trackTime: 0, last: -1 };
  if (reset === 'setup') {
    // The reset taken at the setup pose, before the animation is applied (`src/deformmeasure.ts`'s `poseAt`): pose 0 is the setup pose.
    const setup = poseSetup(doc, { ...plant, ...roundPlant(mode) }, ctx);
    const absent = setup.absent.filter(([block]) => block !== 'setup.clipped');
    if (absent.length > 0) throw new CoreInputError(`the raw walk's reset pose leaves ${absent.map(([b, w]) => `${b} out (${w})`).join('; ')}`);
    if (setup.world === null || setup.shown === null || setup.setup.slots === null || setup.setup.drawOrder === null) throw new CoreInputError('the raw walk\'s reset pose was not posed');
    ctx.phase = 'update';
    return { track, first: shape.setup(doc, setup.world, setup.setup.slots, setup.setup.drawOrder, setup.shown, plant, mode) };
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
  const last = track.last;
  const t = mode.loop ? (mode.time ?? loopedTime)(trackTime, duration, trackTime - dt) : trackTime < duration ? trackTime : duration;
  const before = ctx.time;
  ctx.time += mode.clock === undefined ? dt : mode.clock(dt, t - (first ? 0 : Math.max(last, 0)));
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

/**
 * What decides one step's pose before it is assembled (issue #1336): the bone
 * world through the stepped phase, filling the sliders it applied; the slot
 * rows, filling the placeholders the timelines left; the draw-order keys and
 * the time they are read at; the deform and sequence timelines' sample, or the
 * mixed deforms in its place; the events, computed when called. A walk's step
 * reads every one off one animation at its time (`stepWalk`); the live tracks
 * off their mixed entries (`../tracks.ts`). Everything past these is one body,
 * `poseStepFrom`.
 */
export interface StepPosers {
  world: (sliders: SliderApplication[]) => Map<string, CoreWorld>;
  slots: (sliders: readonly SliderApplication[], placeholders: Map<string, string | null>) => { rows: CoreSlotRow[]; conflicts: string[] };
  drawOrder: readonly CoreDrawOrderKey[];
  at: number;
  sample: { timelines: CoreAnimationTimelines; t: number } | null;
  mixed?: ReadonlyMap<string, { deform: number[] | null; seen: readonly string[] }>;
  events: () => CoreEventRow[];
}

/**
 * One step's pose from what decided it (`StepPosers`): the bone world, the
 * physics phase moved past the reset on `first`, the slot rows, the draw
 * order (the keys' order, else the setup's, then each slider's key), the
 * attachments drawn in it, and the pose assembled in `shape` — refused by name
 * where the core leaves a block out, in that order. The one body a walk's step
 * and a live tracks' step share.
 */
function poseStepFrom<P>(doc: CompiledDocument, plant: TimelinePlant, resolve: NonNullable<TimelinePlant['shown']>, shape: PoseShape<P>, mode: WalkMode, ctx: ReturnType<typeof freshStepContext>, first: boolean, trackTime: number, animationTime: number, posers: StepPosers): P {
  const stage = plant.stage;
  const sliders: SliderApplication[] = [];
  const world = posers.world(sliders);
  if (first) ctx.phase = 'update';
  if (stage !== undefined) stage.begin('readout');
  const placeholders = new Map<string, string | null>();
  const slots = posers.slots(sliders, placeholders);
  if (slots.conflicts.length > 0) throw new CoreInputError(`the raw walk leaves the slots out: ${slots.conflicts.join('; ')}`);
  const evalOrder = plant.drawOrder ?? drawOrderAt;
  const baseOrder = evalOrder(doc.slots.length, posers.drawOrder, posers.at) ?? doc.slots.map((_s, k) => k);
  let order = baseOrder;
  for (const app of sliders) order = evalOrder(doc.slots.length, app.timelines.drawOrder, app.at) ?? order;
  const drawOrder = order.map((k) => doc.slots[k].name);
  if (stage !== undefined) {
    stage.end('readout');
    stage.begin('timeline');
  }
  const states = attachmentStates(doc, resolve, placeholders, posers.sample, sliders, plant, posers.mixed);
  if (stage !== undefined) stage.end('timeline');
  if (states.why.length > 0) throw new CoreInputError(`the raw walk leaves the attachments out: ${states.why.join('; ')}`);
  if (stage !== undefined) stage.begin('readout');
  const rank = new Map(drawOrder.map((n, r) => [n, r]));
  const shown = [...states.shown].sort((a, b) => (rank.get(a.slot) ?? 0) - (rank.get(b.slot) ?? 0));
  if (stage !== undefined) stage.end('readout');
  const events = (): RawEvent[] => posers.events().map((e): RawEvent => [e[0], finite(e[1], 'event time'), e[2], finite(e[3], 'event float'), e[4]]);
  return shape.step(doc, { trackTime, animationTime, world, slots: slots.rows, drawOrder, shown, events }, plant, mode);
}

/**
 * The live tracks' side of the raw pose path (issue #1336, `../tracks.ts`):
 * the refusals a walk makes before its first pose, a fresh physics context,
 * the plant with the raw entry's rounding, and the two ways a pose is made —
 * the setup pose reset (`reset: 'setup'`'s pose 0) and one step from what the
 * mixed entries decided, assembled as the raw entry's pose (`RAW_SHAPE`,
 * `RAW_MODE`: a non-finite value refused, every clipped row cut).
 */
export interface RawTracksPath {
  readonly ctx: ReturnType<typeof freshStepContext>;
  /** `plant` with the raw entry's rounding. */
  readonly raw: TimelinePlant;
  setupPose(): RawPose;
  step(first: boolean, trackTime: number, animationTime: number, posers: StepPosers): RawPose;
}

/** `RawTracksPath` opened on `doc`, refused by name where a walk on it would be (`openWalk`). */
export function openRawTracksPath(doc: CompiledDocument, plant: TimelinePlant): RawTracksPath {
  const why = constraintsAbsentWhy(doc) ?? pathAnimationsWhy(doc) ?? steppedPreviousPassWhy(doc);
  if (why !== null) throw new CoreInputError(`the raw walk leaves the bones out: ${why}`);
  const ctx = freshStepContext(plant.physicsStep);
  const raw: TimelinePlant = { ...plant, ...roundPlant(RAW_MODE) };
  const resolve = plant.shown ?? shownAttachment;
  return {
    ctx,
    raw,
    setupPose: () => {
      const setup = poseSetup(doc, raw, ctx);
      const absent = setup.absent.filter(([block]) => block !== 'setup.clipped');
      if (absent.length > 0) throw new CoreInputError(`the raw walk's reset pose leaves ${absent.map(([b, w]) => `${b} out (${w})`).join('; ')}`);
      if (setup.world === null || setup.shown === null || setup.setup.slots === null || setup.setup.drawOrder === null) throw new CoreInputError('the raw walk\'s reset pose was not posed');
      ctx.phase = 'update';
      return RAW_SHAPE.setup(doc, setup.world, setup.setup.slots, setup.setup.drawOrder, setup.shown, plant, RAW_MODE);
    },
    step: (first, trackTime, animationTime, posers) => poseStepFrom(doc, plant, resolve, RAW_SHAPE, RAW_MODE, ctx, first, trackTime, animationTime, posers),
  };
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
