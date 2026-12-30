import type { RawPose, RawReset } from '../raw.ts';
import type { LocalAdjust, TimelinePlant } from '../animation.ts';
import type { PhysicsEnvironment } from '../constraints_physics.ts';
import type { PhysicsParameterPatch, PhysicsParameterRead } from '../physics_parameters.ts';

/** How the live tracks are opened: where the physics is reset (`RawReset`, the caller's, no default), the caller's adjustment of every pose's bone locals, and what each step moves the physics clock by (the header's *The physics clock*). */
export interface TracksOptions {
  reset: RawReset;
  adjust?: LocalAdjust;
  /** What each step of `dt` moves the skeleton's physics clock by — `physicsClockStep` is the render's; absent, the step itself. Every entry's track time, the mixes, the queue and the events stay on the steps. */
  clock?: (dt: number) => number;
}

/**
 * How `setAnimation` starts an entry: whether it loops, over how many seconds
 * the entry it replaces mixes out (0 cuts), and — issue #1344 — how strongly
 * it applies and whether it adds (the header's *Alpha and additive entries*).
 */
export interface MixOptions {
  loop: boolean;
  mixDuration: number;
  /** `TrackEntry.alpha`: from 0 to 1, multiplied into every timeline's weight; 1 when absent. Changed while the entry plays with `LiveTracks.setAlpha`. */
  alpha?: number;
  /** `TrackEntry.additive`: the entry's bone and deform timelines add their keyed values to what the tracks below posed rather than replacing it; `false` when absent. Fixed when the entry is set or queued, as the runtime fixes it before the next apply. */
  additive?: boolean;
}

/** How `addAnimation` queues an entry: `MixOptions`, and its delay — at or below 0 relative to when the entry before it completes, above 0 seconds after the entry before starts. */
export interface QueueOptions extends MixOptions {
  delay: number;
}

/** A track's current entry as a player reads it: what it plays (`null` the empty animation), its times and the animation's duration — what a player detects a completion from. */
export interface TrackEntryView {
  animation: string | null;
  loop: boolean;
  trackTime: number;
  /** The animation time the entry applies at now (`getAnimationTime`): the track time wrapped or held at the duration. */
  animationTime: number;
  duration: number;
  /** The entry's alpha as it stands (`MixOptions.alpha`, `LiveTracks.setAlpha`). */
  alpha: number;
  /** Whether the entry adds (`MixOptions.additive`). */
  additive: boolean;
}

/** The live tracks (`openTracks`). */
export interface LiveTracks {
  /** Replaces what `track` plays; the entry it replaces mixes out over `mixDuration` seconds (0 cuts). Every queued entry on the track is dropped. */
  setAnimation(track: number, animation: string, options: MixOptions): void;
  /** Mixes `track` out to nothing over `mixDuration` seconds. */
  setEmptyAnimation(track: number, mixDuration: number): void;
  /** Queues `animation` after the last entry on `track` (`QueueOptions`); on an empty track, it is set. */
  addAnimation(track: number, animation: string, options: QueueOptions): void;
  /** Queues a mix out to nothing after the last entry on `track`; `delay` 0 ends the mix when that entry completes. */
  addEmptyAnimation(track: number, mixDuration: number, delay: number): void;
  /** Sets the alpha of `track`'s current entry (`TrackEntry.alpha`), from the next pose on; an entry it mixes from keeps its own. A track playing nothing is refused. */
  setAlpha(track: number, alpha: number): void;
  /** Pose 0, the reset (the header's *What a step is*): once, before the first `step`. */
  start(): RawPose;
  /** The next pose: every entry moved by `dt`, a finite time at or above 0. */
  step(dt: number): RawPose;
  /** `track`'s current entry, or `null` where it plays nothing. */
  current(track: number): TrackEntryView | null;
  /** The running sum of the steps taken, 0 before the first. */
  readonly trackTime: number;
  /** Sets the world every physics constraint answers from the next pose on, as `LiveTrack.setEnvironment` (`../track.ts`, *The environment*). */
  setEnvironment(environment: Partial<PhysicsEnvironment>): void;
  /** The environment the next pose answers. */
  readonly environment: PhysicsEnvironment;
  /** Per-instance final parameter layer, as LiveTrack.setPhysicsParameters. Persists across entry changes. */
  setPhysicsParameters(name: string, patch: PhysicsParameterPatch): void;
  /** Detached pending patch and last evaluated six values, or null effective before start / when never active. */
  readPhysicsParameters(name: string): PhysicsParameterRead;
  /** Removes the patch without resetting the physics history, as LiveTrack.clearPhysicsParameters. */
  clearPhysicsParameters(name: string): void;
  /** Scope omitted: all physics; otherwise exact physics names, validated atomically. Empty selects none, duplicates select once.
   * Movement changes remembered world origins synchronously, before the next evaluation.
   * spine-core's `Skeleton.physicsTranslate`, as `LiveTrack.physicsTranslate`. */
  physicsTranslate(x: number, y: number, scope?: readonly string[]): void;
  /** Same exact-name scope and explicit world pivot as `LiveTrack.physicsRotate`. */
  physicsRotate(x: number, y: number, degrees: number, scope?: readonly string[]): void;
}

/**
 * The rejected readings `CO51` plants back, each on its own: the mix reversed
 * (`1 − mix`), every track above 0 mixed from the setup pose rather than the
 * value the tracks below left, the hold ignored (an entry mixing out faded on
 * a property the entry mixing in keys too), a queued entry's delay at or
 * below 0 read as "now" rather than as the entry before's completion, and an
 * entry mixing out firing its events until the mix passes one half. Nothing
 * but a control passes one.
 */
export interface TracksPlant extends TimelinePlant {
  mixReversed?: boolean;
  higherTracksFromSetup?: boolean;
  holdFaded?: boolean;
  queueDelayNow?: boolean;
  /** An entry mixing out fires its events while the mix is below one half — the reading the issue's brief stated, which the runtime's `eventThreshold` of 0 contradicts. */
  eventsUntilHalfMix?: boolean;
  /** `CO52`'s, issue #1344: every entry's alpha read as `1 − alpha`. */
  alphaInverted?: boolean;
  /** Every entry's alpha read as 1 — the option ignored. */
  alphaIgnored?: boolean;
  /** An additive entry applied, and its modes computed, as a replacing one. */
  additiveAsReplace?: boolean;
  /** An additive entry's rotations mixed through the remembered direction (`applyRotateTimeline`) as a replacing entry's are, rather than added through the timeline itself. */
  additiveRotateRemembered?: boolean;
  /** An additive entry's attachment timelines applied as a plain timeline (`AttachmentTimeline.apply`, no attachment state) rather than under the threshold rule (`applyAttachmentTimeline`). */
  additiveAttachmentsDirect?: boolean;
  /** The hold alpha computed as if the entry mixing in were at alpha 1 (`keep = 1 − mix`, not `1 − mix·to.alpha`). */
  holdIgnoresEntryAlpha?: boolean;
  /** The holds computed as if no entry were additive: an additive entry's own timelines held, and a timeline held under an additive entry mixing in. */
  additiveHeld?: boolean;
  /** An entry applied below alpha one half keeps none of its attachments — a threshold the runtime's `alphaAttachmentThreshold` of 0 does not have. */
  attachmentsBelowHalfAlpha?: boolean;
}
