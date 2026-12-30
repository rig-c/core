import { type CompiledDocument, CoreInputError } from '../index.ts';
import type { LiveTracks, MixOptions, QueueOptions, TrackEntryView, TracksOptions, TracksPlant } from './contract.ts';
import {
  type RawPose,
  type RawReset,
  type RawTracksPath,
  checkedClock,
  checkedPhysicsScope,
  environmentOf,
  openRawTracksPath,
  rotateOn,
  setEnvironmentOn,
  translateOn,
} from '../raw.ts';
import { Mixer } from './mixer.ts';
import { LivePhysicsParameters, type PhysicsParameterPatch, type PhysicsParameterRead } from '../physics_parameters.ts';
import { type LocalAdjust, type SlotBase, slotRowsFrom, steppedLocalsWorld } from '../animation.ts';
import type { PhysicsEnvironment } from '../constraints_physics.ts';
import { EMPTY } from './timelines.ts';
import { animationTimeOf } from './entry.ts';
import { Pose } from './pose.ts';

// ---------------------------------------------------------------------------
// the live tracks
// ---------------------------------------------------------------------------

/** A track index: a whole number at or above 0, or the call refused naming it. */
function trackIndex(track: number, call: string): number {
  if (typeof track !== 'number' || !Number.isInteger(track) || track < 0) throw new CoreInputError(`the live tracks' ${call} names track ${String(track)}, not a whole number at or above 0`);
  // A track occupies an array index. Reject the length sentinel before expansion.
  if (track >= 2 ** 32 - 1) throw new CoreInputError(`the live tracks' ${call} names track ${track}, above the last array index ${2 ** 32 - 2}`);
  return track;
}

function finiteAtOrAbove0(v: number, what: string, call: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new CoreInputError(`the live tracks' ${call} ${what} is ${String(v)}, not a finite time at or above 0`);
  return v;
}

function loopOf(options: MixOptions | undefined, call: string): boolean {
  if (typeof options !== 'object' || options === null || typeof options.loop !== 'boolean') throw new CoreInputError(`the live tracks' ${call} options.loop is ${JSON.stringify((options as Partial<MixOptions> | null | undefined)?.loop)}, not true or false`);
  return options.loop;
}

/** An alpha: a finite number from 0 to 1, or the call refused naming it — the runtime clamps nothing and defines no weight outside it. */
function alphaValue(v: unknown, what: string, call: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) throw new CoreInputError(`the live tracks' ${call} ${what} is ${typeof v === 'number' ? String(v) : JSON.stringify(v)}, not a number from 0 to 1`);
  return v;
}

/** `options.alpha` and `options.additive`: 1 and `false` when absent, else refused by name where they are not a weight and a boolean. */
function blendOf(options: MixOptions, call: string): { alpha: number; additive: boolean } {
  const alpha = options.alpha === undefined ? 1 : alphaValue(options.alpha, 'options.alpha', call);
  const additive: unknown = options.additive;
  if (additive !== undefined && typeof additive !== 'boolean') throw new CoreInputError(`the live tracks' ${call} options.additive is ${JSON.stringify(additive)}, not true or false — an entry adds or it does not`);
  return { alpha, additive: additive === true };
}

function delayOf(v: number, call: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new CoreInputError(`the live tracks' ${call} delay is ${String(v)}, not a finite number`);
  return v;
}

/**
 * The live tracks over `doc` (the header): refused by name where a walk on the
 * document would be, then animations set, queued and mixed out on any track,
 * pose 0 posed by `start()` and one pose per `step`.
 */
export function openTracks(doc: CompiledDocument, options: TracksOptions, plant: TracksPlant = {}): LiveTracks {
  if (typeof options !== 'object' || options === null || (options.reset !== 'animation' && options.reset !== 'setup')) throw new CoreInputError(`the live tracks' options.reset is ${JSON.stringify((options as Partial<TracksOptions> | null)?.reset)}, not "animation" or "setup"`);
  if (options.adjust !== undefined && typeof options.adjust !== 'function') throw new CoreInputError(`the live tracks' options.adjust is ${typeof options.adjust}, not a function`);
  if (options.clock !== undefined && typeof options.clock !== 'function') throw new CoreInputError(`the live tracks' options.clock is ${typeof options.clock}, not a function`);
  const clock = options.clock === undefined ? undefined : checkedClock(options.clock, 'the live tracks\'');
  return new Tracks(doc, options.reset, options.adjust, clock, plant, openRawTracksPath(doc, plant));
}

class Tracks implements LiveTracks {
  private readonly mixer: Mixer;
  private readonly parameters: LivePhysicsParameters;
  private started = false;
  private steps = 0;
  private time = 0;
  private refused: string | null = null;

  constructor(
    private readonly doc: CompiledDocument,
    private readonly reset: RawReset,
    private readonly adjust: LocalAdjust | undefined,
    private readonly clock: ((dt: number) => number) | undefined,
    private readonly plant: TracksPlant,
    private readonly path: RawTracksPath,
  ) {
    this.mixer = new Mixer(doc, plant);
    this.parameters = new LivePhysicsParameters(doc);
    this.path.ctx.parameters = this.parameters;
  }

  get trackTime(): number {
    return this.time;
  }

  get environment(): PhysicsEnvironment {
    return environmentOf(this.path.ctx);
  }

  setEnvironment(environment: Partial<PhysicsEnvironment>): void {
    this.live('setEnvironment');
    setEnvironmentOn(this.path.ctx, environment, 'the live tracks\'');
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
    translateOn(this.path.ctx, x, y, 'the live tracks\'', checkedPhysicsScope(this.doc, scope, 'the live tracks\''));
  }

  physicsRotate(x: number, y: number, degrees: number, scope?: readonly string[]): void {
    this.live('physicsRotate');
    rotateOn(this.path.ctx, x, y, degrees, 'the live tracks\'', checkedPhysicsScope(this.doc, scope, 'the live tracks\''));
  }

  private live(call: string): void {
    if (this.refused !== null) throw new CoreInputError(`the live tracks were refused at ${this.refused}, after their entries and physics had moved; open them again (${call} not made)`);
  }

  setAnimation(track: number, animation: string, options: MixOptions): void {
    this.live('setAnimation');
    const i = trackIndex(track, 'setAnimation');
    const loop = loopOf(options, 'setAnimation');
    const mix = finiteAtOrAbove0(options.mixDuration, 'mixDuration', 'setAnimation');
    const blend = blendOf(options, 'setAnimation');
    const entry = this.mixer.setAnimation(i, this.mixer.animation(animation), loop);
    entry.mixDuration = mix;
    entry.alpha = blend.alpha;
    entry.additive = blend.additive;
  }

  setEmptyAnimation(track: number, mixDuration: number): void {
    this.live('setEmptyAnimation');
    const i = trackIndex(track, 'setEmptyAnimation');
    const mix = finiteAtOrAbove0(mixDuration, 'mixDuration', 'setEmptyAnimation');
    const entry = this.mixer.setAnimation(i, EMPTY, false);
    entry.mixDuration = mix;
    entry.trackEnd = mix;
  }

  addAnimation(track: number, animation: string, options: QueueOptions): void {
    this.live('addAnimation');
    const i = trackIndex(track, 'addAnimation');
    const loop = loopOf(options, 'addAnimation');
    const mix = finiteAtOrAbove0(options.mixDuration, 'mixDuration', 'addAnimation');
    const delay = delayOf(options.delay, 'addAnimation');
    const blend = blendOf(options, 'addAnimation');
    const entry = this.mixer.addAnimation(i, this.mixer.animation(animation), loop, delay);
    this.mixer.setMixDuration(entry, mix, delay);
    entry.alpha = blend.alpha;
    entry.additive = blend.additive;
  }

  addEmptyAnimation(track: number, mixDuration: number, delay: number): void {
    this.live('addEmptyAnimation');
    const i = trackIndex(track, 'addEmptyAnimation');
    const mix = finiteAtOrAbove0(mixDuration, 'mixDuration', 'addEmptyAnimation');
    const d = delayOf(delay, 'addEmptyAnimation');
    const entry = this.mixer.addAnimation(i, EMPTY, false, d);
    if (d <= 0) entry.delay = Math.max(entry.delay + entry.mixDuration - mix, 0);
    entry.mixDuration = mix;
    entry.trackEnd = mix;
  }

  setAlpha(track: number, alpha: number): void {
    this.live('setAlpha');
    const i = trackIndex(track, 'setAlpha');
    const a = alphaValue(alpha, 'alpha', 'setAlpha');
    const e = this.mixer.tracks[i] ?? null;
    if (e === null) throw new CoreInputError(`the live tracks' setAlpha names track ${i}, which plays nothing — there is no entry to weigh`);
    e.alpha = a;
  }

  current(track: number): TrackEntryView | null {
    const e = this.mixer.tracks[trackIndex(track, 'current')] ?? null;
    if (e === null) return null;
    return { animation: e.anim.name, loop: e.loop, trackTime: e.trackTime, animationTime: animationTimeOf(e), duration: e.anim.duration, alpha: e.alpha, additive: e.additive };
  }

  start(): RawPose {
    this.live('start');
    if (this.started) throw new CoreInputError('the live tracks were started already; pose 0 is posed once');
    this.started = true;
    return this.guard('start', () => {
      if (this.reset === 'setup') return this.path.setupPose();
      return this.pose(0, true);
    });
  }

  step(dt: number): RawPose {
    const n = this.steps + 1;
    this.live(`step ${n}`);
    if (!this.started) throw new CoreInputError(`the live tracks' step ${n} comes before start(), which poses pose 0`);
    if (typeof dt !== 'number' || !Number.isFinite(dt) || dt < 0) throw new CoreInputError(`the live tracks' step ${n} is ${String(dt)}, not a finite time at or above 0`);
    return this.guard(`step ${n}`, () => {
      this.time += dt;
      const stage = this.plant.stage;
      if (stage !== undefined) stage.begin('timeline');
      this.mixer.update(dt);
      if (stage !== undefined) stage.end('timeline');
      const pose = this.pose(dt, false);
      this.steps = n;
      return pose;
    });
  }

  /** `f`, the state refused for good if it throws once anything has moved. */
  private guard(call: string, f: () => RawPose): RawPose {
    try {
      return f();
    } catch (err) {
      this.refused = `${call} (${err instanceof Error ? err.message : String(err)})`;
      throw err;
    }
  }

  /** One pose: the entries applied over the setup pose, then the raw pose path (`openRawTracksPath`). */
  private pose(dt: number, first: boolean): RawPose {
    const { doc, path } = this;
    const ctx = path.ctx;
    const before = ctx.time;
    ctx.time += this.clock === undefined ? dt : this.clock(dt);
    const stage = this.plant.stage;
    if (stage !== undefined) stage.begin('timeline');
    const pose = new Pose(doc, this.plant);
    const animationTime = this.mixer.apply(pose);
    const entry = this.mixer.tracks[0] ?? null;
    const adjustment = this.adjust === undefined ? undefined : {
      callback: this.adjust,
      context: { trackTime: entry?.trackTime ?? null, animation: entry?.anim.name ?? null, globalTime: this.time },
    };
    const mixed = new Map(doc.slots.map((s, k) => [s.name, { deform: pose.slots[k].deform, seen: pose.slots[k].seen }]));
    if (stage !== undefined) stage.end('timeline');
    return path.step(first, this.time, animationTime, {
      world: (sliders) => steppedLocalsWorld(doc, pose.bones, path.raw, sliders, { ctx, before, adjustment }),
      slots: (sliders, placeholders) => slotRowsFrom(doc, path.raw, sliders, placeholders, (_slot, _live): SlotBase => {
        const s = pose.slots[doc.slots.indexOf(_slot)];
        return { placeholder: s.placeholder, light: s.light, dark: s.dark };
      }),
      drawOrder: [],
      at: 0,
      sample: null,
      mixed,
      events: () => pose.events,
    });
  }
}
