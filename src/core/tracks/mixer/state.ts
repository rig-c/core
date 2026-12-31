import { CoreInputError } from '../../index/schema.ts';
import type { CompiledDocument } from '../../index.ts';
import type { TracksPlant } from '../contract.ts';
import { type Entry, newEntry } from '../entry.ts';
import type { Pose } from '../pose.ts';
import type { MixAnimation } from '../timelines.ts';
import { trackAnimation } from './animation.ts';
import { applyTracks } from './apply.ts';
import { computeModes } from './modes.ts';
import { additiveOf, alphaOf, complete, finiteTime, mixOf } from './timing.ts';

// ---------------------------------------------------------------------------
// the state — `AnimationState`
// ---------------------------------------------------------------------------

export class Mixer {
  readonly tracks: Array<Entry | null> = [];
  // Entries can start late or end early. None of their clocks covers the entire update stream.
  private elapsed = 0;
  private animationsChanged = false;
  private readonly anims = new Map<string, MixAnimation>();

  constructor(
    private readonly doc: CompiledDocument,
    private readonly plant: TracksPlant,
  ) {}

  animation(name: string): MixAnimation {
    let a = this.anims.get(name);
    if (a === undefined) {
      a = trackAnimation(this.doc, name);
      this.anims.set(name, a);
    }
    return a;
  }

  private changed(): void {
    this.animationsChanged = true;
  }

  private clearNext(entry: Entry): void {
    entry.next = null;
  }

  private setTrack(index: number, current: Entry): void {
    const from = this.tracks[index] ?? null;
    this.tracks[index] = current;
    current.previous = null;
    if (from !== null) {
      from.next = null;
      current.mixingFrom = from;
      from.mixingTo = current;
      current.mixTime = 0;
      // Reset rotation for mixing out, in case the entry was mixed in.
      from.timelinesRotation.length = 0;
    }
    this.changed();
  }

  setAnimation(track: number, anim: MixAnimation, loop: boolean): Entry {
    const current = this.tracks[track] ?? null;
    if (current !== null) {
      if (current.nextTrackLast === -1 && current.anim === anim) {
        // Don't mix from an entry that was never applied.
        this.tracks[track] = current.mixingFrom;
        this.changed();
        this.clearNext(current);
      } else this.clearNext(current);
    }
    const entry = newEntry(anim, loop);
    this.setTrack(track, entry);
    return entry;
  }

  addAnimation(track: number, anim: MixAnimation, loop: boolean, delay: number): Entry {
    let last = this.tracks[track] ?? null;
    if (last !== null) while (last.next !== null) last = last.next;
    const entry = newEntry(anim, loop);
    if (last === null) {
      this.setTrack(track, entry);
      if (delay < 0) delay = 0;
    } else {
      if (delay <= 0) delay = Math.max(delay + this.complete(last) - entry.mixDuration, 0);
      last.next = entry;
      entry.previous = last;
    }
    entry.delay = delay;
    return entry;
  }

  /** `TrackEntry.setMixDuration(mixDuration, delay)`. */
  setMixDuration(entry: Entry, mixDuration: number, delay: number): void {
    if (delay <= 0) delay = entry.previous === null ? 0 : Math.max(delay + this.complete(entry.previous) - mixDuration, 0);
    entry.mixDuration = mixDuration;
    entry.delay = delay;
  }

  /** `getTrackComplete`, or 0 under the plant that reads a queued delay as "now". */
  complete(e: Entry): number {
    return complete(this.plant, e);
  }

  /** `TrackEntry.mix()`: `mixTime / mixDuration` clamped to 1, 1 over a mix of 0 — reversed under the plant. */
  mixOf(e: Entry): number {
    return mixOf(this.plant, e);
  }

  /** `TrackEntry.alpha` — inverted or ignored under the plants. */
  alphaOf(e: Entry): number {
    return alphaOf(this.plant, e);
  }

  /** `TrackEntry.additive` — never under the plant that applies an additive entry as a replacing one. */
  additiveOf(e: Entry): boolean {
    return additiveOf(this.plant, e);
  }

  update(delta: number): void {
    const tracks = this.tracks;
    // Array-index keys arrive in ascending order, even across large gaps.
    for (const key of Object.keys(tracks)) {
      const i = Number(key);
      const current = tracks[i];
      if (current === null) continue;
      current.animationLast = current.nextAnimationLast;
      current.trackLast = current.nextTrackLast;
      let currentDelta = delta;
      if (current.delay > 0) {
        current.delay -= currentDelta;
        if (current.delay > 0) continue;
        currentDelta = -current.delay;
        current.delay = 0;
      }
      let next = current.next;
      if (next !== null) {
        // When the next entry's delay is passed, change to the next entry, preserving leftover time.
        const nextTime = current.trackLast - next.delay;
        if (nextTime >= 0) {
          next.delay = 0;
          next.trackTime = finiteTime(i, next, 'trackTime', next.trackTime + (nextTime + delta));
          current.trackTime = finiteTime(i, current, 'trackTime', current.trackTime + currentDelta);
          this.setTrack(i, next);
          while (next.mixingFrom !== null) {
            next.mixTime = finiteTime(i, next, 'mixTime', next.mixTime + delta);
            next = next.mixingFrom;
          }
          continue;
        }
      } else if (current.trackLast >= current.trackEnd && current.mixingFrom === null) {
        tracks[i] = null;
        this.changed();
        this.clearNext(current);
        continue;
      }
      if (current.mixingFrom !== null && this.updateMixingFrom(current, delta, i)) {
        // End mixing from entries once all have completed.
        const from = current.mixingFrom;
        current.mixingFrom = null;
        if (from !== null) from.mixingTo = null;
        this.changed();
      }
      current.trackTime = finiteTime(i, current, 'trackTime', current.trackTime + currentDelta);
    }
    this.elapsed += delta;
    if (!Number.isFinite(this.elapsed)) {
      throw new CoreInputError(`the live tracks' elapsed time is ${this.elapsed} after step ${delta}, expected a finite time`);
    }
  }

  private updateMixingFrom(to: Entry, delta: number, track: number): boolean {
    const from = to.mixingFrom;
    if (from === null) return true;
    const finished = this.updateMixingFrom(from, delta, track);
    from.animationLast = from.nextAnimationLast;
    from.trackLast = from.nextTrackLast;
    // The from entry was applied at least once and the mix is complete.
    if (to.nextTrackLast !== -1 && to.mixTime >= to.mixDuration) {
      // Mixing is complete for all entries before the from entry or the mix is instantaneous.
      if (from.totalAlpha === 0 || to.mixDuration === 0) {
        to.mixingFrom = from.mixingFrom;
        if (from.mixingFrom !== null) from.mixingFrom.mixingTo = to;
        if (from.totalAlpha === 0) for (let next: Entry | null = to; next.mixingTo !== null; next = next.mixingTo) next.keepHold = true;
        this.changed();
      }
      return finished;
    }
    from.trackTime = finiteTime(track, from, 'trackTime', from.trackTime + delta);
    to.mixTime = finiteTime(track, to, 'mixTime', to.mixTime + delta);
    return false;
  }

  /** `AnimationState.apply` onto one step's pose, every track in order; returns track 0's current entry's animation time (0 where it applied none). */
  apply(pose: Pose): number {
    if (this.animationsChanged) {
      this.animationsChanged = false;
      computeModes(this.tracks, this.plant);
    }
    return applyTracks(this.tracks, this.doc, this.plant, pose);
  }
}
