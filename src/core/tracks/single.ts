import { CoreInputError, type CompiledDocument } from '../index.ts';
import { checkedClock, checkedPhysicsScope, environmentOf, openRawTrack, rotateOn, setEnvironmentOn, stepRawTrack, translateOn, type RawPose, type RawReset, type TrackState, type WalkMode } from '../raw.ts';
import type { LocalAdjust, TimelinePlant } from '../animation.ts';
import type { PhysicsEnvironment } from '../constraints_physics.ts';
import { LivePhysicsParameters, type PhysicsParameterPatch, type PhysicsParameterRead } from '../physics_parameters.ts';

/** How a live track is opened: whether it loops, and where its physics is reset (`RawReset`) — both the caller's, neither with a default — the caller's adjustment of every pose's bone locals (`../track.ts`'s *The adjustment*), and what each step moves the physics clock by (`../track.ts`'s *The physics clock*). */
export interface TrackOptions {
  loop: boolean;
  reset: RawReset;
  adjust?: LocalAdjust;
  /** What each step of `dt` moves the skeleton's physics clock by — `physicsClockStep` is the render's; absent, the step itself. The track time, the animation time and the events stay on the running sum of the steps. */
  clock?: (dt: number) => number;
}

/** A live track (`openTrack`): pose 0, then one pose per `step`. */
export interface LiveTrack {
  /** Pose 0, posed when the track was opened: the batch walk's first pose under the same `reset`. */
  readonly first: RawPose;
  /** The next pose: advance the track by a finite, nonnegative `dt` with a finite sum. Call once per pose, outside its callbacks. */
  step(dt: number): RawPose;
  /** The running sum of the steps taken, 0 before the first. */
  readonly trackTime: number;
  /** The time the latest pose applied the animation at (0 for pose 0). */
  readonly animationTime: number;
  /** The runtime's duration of the animation (`CoreAnimationTimelines.duration`). */
  readonly duration: number;
  /** Sets the world every physics constraint answers from the next pose on (`../track.ts`'s *The environment*): `wind` and `gravity` as spine-core's `Skeleton.windX, windY` and `gravityX, gravityY` — x right, y down — either left out to keep the one that stands. Until set, `{ wind: [1, 0], gravity: [0, 1] }`, the runtime's own. */
  setEnvironment(environment: Partial<PhysicsEnvironment>): void;
  /** The environment the next pose answers. */
  readonly environment: PhysicsEnvironment;
  /** Merges a finite six-field patch for one physics constraint, applied from the next pose until clear. */
  setPhysicsParameters(name: string, patch: PhysicsParameterPatch): void;
  /** Pending patch and the last evaluated six values; null effective means not yet evaluated (e.g. inactive). */
  readPhysicsParameters(name: string): PhysicsParameterRead;
  /** Removes the patch for the next pose without resetting velocities, offsets or the clock. */
  clearPhysicsParameters(name: string): void;
  /** Scope omitted: all physics; otherwise exact physics names, validated atomically. Empty selects none, duplicates select once.
   * Movement changes remembered world origins synchronously, before the next evaluation.
   * spine-core's `Skeleton.physicsTranslate`: the consumer moved the whole rig by `(x, y)` in the skeleton's world (y up) since the last pose, and every physics constraint's next update sees it. */
  physicsTranslate(x: number, y: number, scope?: readonly string[]): void;
  /** Same scope contract as physicsTranslate. The consumer turned by `degrees` (counter-clockwise) about explicit `(x, y)` in the skeleton's world; changes remembered origins, not tip direction or angular velocity. */
  physicsRotate(x: number, y: number, degrees: number, scope?: readonly string[]): void;
}

/** The two modes: a track that holds at its duration is the raw entry's walk; a looping one fires its events across the wrap and cuts its clipped rows (`live`). Neither keeps a non-finite value. */
const HELD: WalkMode = { loop: false, keep: false };
const LOOPED: WalkMode = { loop: true, keep: false, live: true };

/**
 * One animation opened on a live track (`../track.ts`): refused by name where the
 * batch walk refuses the same document and animation, pose 0 posed, then
 * stepped one `dt` at a time.
 */
export function openTrack(doc: CompiledDocument, animation: string, options: TrackOptions, plant: TimelinePlant = {}): LiveTrack {
  if (typeof options !== 'object' || options === null || typeof options.loop !== 'boolean') throw new CoreInputError(`the live track's options.loop is ${JSON.stringify((options as Partial<TrackOptions> | null)?.loop)}, not true or false`);
  if (options.reset !== 'animation' && options.reset !== 'setup') throw new CoreInputError(`the live track's options.reset is ${JSON.stringify(options.reset)}, not "animation" or "setup"`);
  if (options.adjust !== undefined && typeof options.adjust !== 'function') throw new CoreInputError(`the live track's options.adjust is ${typeof options.adjust}, not a function`);
  if (options.clock !== undefined && typeof options.clock !== 'function') throw new CoreInputError(`the live track's options.clock is ${typeof options.clock}, not a function`);
  const mode = { ...(options.loop ? LOOPED : HELD) };
  const clock = options.clock === undefined ? undefined : checkedClock(options.clock, 'the live track\'s');
  const parameters = new LivePhysicsParameters(doc);
  const { track, first } = openRawTrack(doc, animation, plant, options.reset, mode, options.adjust, (ctx) => {
    ctx.parameters = parameters;
    if (clock !== undefined) {
      mode.clock = (dt) => {
        const moved = clock(dt);
        if (!Number.isFinite(ctx.time + moved)) throw new CoreInputError(`the live track's physics clock is not finite after adding ${moved} to ${ctx.time}`);
        return moved;
      };
    }
  });
  return new Track(track, first, parameters);
}

class Track implements LiveTrack {
  readonly first: RawPose;
  private readonly track: TrackState<RawPose>;
  private steps = 0;
  private latest: number;
  private refused: string | null = null;
  private stepping = false;

  constructor(track: TrackState<RawPose>, first: RawPose, private readonly parameters: LivePhysicsParameters) {
    this.track = track;
    this.first = first;
    this.latest = first.animationTime;
  }

  get trackTime(): number {
    return this.track.trackTime;
  }

  get animationTime(): number {
    return this.latest;
  }

  get duration(): number {
    return this.track.duration;
  }

  get environment(): PhysicsEnvironment {
    return environmentOf(this.track.ctx);
  }

  setEnvironment(environment: Partial<PhysicsEnvironment>): void {
    this.live('setEnvironment');
    setEnvironmentOn(this.track.ctx, environment, 'the live track\'s');
  }

  setPhysicsParameters(name: string, patch: PhysicsParameterPatch): void {
    this.live('setPhysicsParameters');
    this.parameters.set(name, patch);
  }

  readPhysicsParameters(name: string): PhysicsParameterRead {
    return this.parameters.read(name);
  }

  clearPhysicsParameters(name: string): void {
    this.live('clearPhysicsParameters');
    this.parameters.clear(name);
  }

  physicsTranslate(x: number, y: number, scope?: readonly string[]): void {
    this.live('physicsTranslate');
    translateOn(this.track.ctx, x, y, 'the live track\'s', checkedPhysicsScope(this.track.doc, scope, 'the live track\'s'));
  }

  physicsRotate(x: number, y: number, degrees: number, scope?: readonly string[]): void {
    this.live('physicsRotate');
    rotateOn(this.track.ctx, x, y, degrees, 'the live track\'s', checkedPhysicsScope(this.track.doc, scope, 'the live track\'s'));
  }

  /** A refused track refuses every call that would move it, naming the step it was refused at. */
  private live(call: string): void {
    if (this.refused !== null) throw new CoreInputError(`the live track was refused at step ${this.refused}, after its time and physics had moved; open the track again (${call} not made)`);
  }

  step(dt: number): RawPose {
    const n = this.steps + 1;
    if (this.refused !== null) throw new CoreInputError(`the live track was refused at step ${this.refused}, after its time and physics had moved; open the track again`);
    if (this.stepping) throw new CoreInputError(`the live track's step ${n} is already in progress`);
    if (typeof dt !== 'number' || !Number.isFinite(dt) || dt < 0) throw new CoreInputError(`the live track's step ${n} is ${String(dt)}, not a finite time at or above 0`);
    if (!Number.isFinite(this.track.trackTime + dt)) throw new CoreInputError(`the live track's step ${n} would make the track time non-finite by adding ${dt} to ${this.track.trackTime}`);
    this.stepping = true;
    try {
      const pose = stepRawTrack(this.track, dt);
      this.steps = n;
      this.latest = pose.animationTime;
      return pose;
    } catch (err) {
      this.refused = `${n} (${err instanceof Error ? err.message : String(err)})`;
      throw err;
    } finally {
      this.stepping = false;
    }
  }
}
