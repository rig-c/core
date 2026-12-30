import { type Entry, animationTimeOf, newEntry, trackComplete } from './entry.ts';
import { CURRENT, FIRST, HOLD, MODE, type MixAnimation, type MixTimeline, SETUP, addable, mixAnimationOf } from './timelines.ts';
import { type CompiledDocument, WHITE, rawNumber } from '../index.ts';
import type { TracksPlant } from './contract.ts';
import { ATTACH_RETAIN, ATTACH_SETUP, NO_DARK, Pose } from './pose.ts';
import { type CoreKey, SLOT_COLOUR_TIMELINES, channelAt, keyIndexAt } from '../animation.ts';
import { eventsFired } from '../events.ts';
import { deformAt, setupArray } from '../deform.ts';

const signum = (v: number): number => (v > 0 ? 1 : v < 0 ? -1 : 0);

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

// ---------------------------------------------------------------------------
// the state — `AnimationState`
// ---------------------------------------------------------------------------

export class Mixer {
  readonly tracks: Array<Entry | null> = [];
  private animationsChanged = false;
  private readonly propertyIds = new Map<string, number>();
  private readonly anims = new Map<string, MixAnimation>();

  constructor(
    private readonly doc: CompiledDocument,
    private readonly plant: TracksPlant,
  ) {}

  animation(name: string): MixAnimation {
    let a = this.anims.get(name);
    if (a === undefined) {
      a = mixAnimationOf(this.doc, name);
      this.anims.set(name, a);
    }
    return a;
  }

  private changed(): void {
    this.animationsChanged = true;
  }

  private expandToIndex(index: number): Entry | null {
    while (this.tracks.length <= index) this.tracks.push(null);
    return this.tracks[index];
  }

  private clearNext(entry: Entry): void {
    entry.next = null;
  }

  private setTrack(index: number, current: Entry): void {
    const from = this.expandToIndex(index);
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
    let current = this.expandToIndex(track);
    if (current !== null) {
      if (current.nextTrackLast === -1 && current.anim === anim) {
        // Don't mix from an entry that was never applied.
        this.tracks[track] = current.mixingFrom;
        this.changed();
        this.clearNext(current);
        current = current.mixingFrom;
      } else this.clearNext(current);
    }
    const entry = newEntry(anim, loop);
    this.setTrack(track, entry);
    return entry;
  }

  addAnimation(track: number, anim: MixAnimation, loop: boolean, delay: number): Entry {
    let last = this.expandToIndex(track);
    if (last !== null) while (last.next !== null) last = last.next;
    const entry = newEntry(anim, loop);
    if (last === null) {
      this.setTrack(track, entry);
      if (delay < 0) delay = 0;
    } else {
      last.next = entry;
      entry.previous = last;
      if (delay <= 0) delay = Math.max(delay + this.complete(last) - entry.mixDuration, 0);
    }
    entry.delay = delay;
    return entry;
  }

  /** `TrackEntry.setMixDuration(mixDuration, delay)`. */
  setMixDuration(entry: Entry, mixDuration: number, delay: number): void {
    entry.mixDuration = mixDuration;
    if (delay <= 0) delay = entry.previous === null ? 0 : Math.max(delay + this.complete(entry.previous) - mixDuration, 0);
    entry.delay = delay;
  }

  /** `getTrackComplete`, or 0 under the plant that reads a queued delay as "now". */
  complete(e: Entry): number {
    return this.plant.queueDelayNow === true ? e.trackTime : trackComplete(e);
  }

  /** `TrackEntry.mix()`: `mixTime / mixDuration` clamped to 1, 1 over a mix of 0 — reversed under the plant. */
  mixOf(e: Entry): number {
    let m: number;
    if (e.mixDuration === 0) m = 1;
    else {
      m = e.mixTime / e.mixDuration;
      if (m >= 1) m = 1;
    }
    return this.plant.mixReversed === true ? 1 - m : m;
  }

  /** `TrackEntry.alpha` — inverted or ignored under the plants. */
  alphaOf(e: Entry): number {
    if (this.plant.alphaIgnored === true) return 1;
    return this.plant.alphaInverted === true ? 1 - e.alpha : e.alpha;
  }

  /** `TrackEntry.additive` — never under the plant that applies an additive entry as a replacing one. */
  additiveOf(e: Entry): boolean {
    return e.additive && this.plant.additiveAsReplace !== true;
  }

  /** Whether `computeHold` reads an entry as additive — never under the plant that holds as if none were. */
  private holdsAdditive(e: Entry | null): boolean {
    return e !== null && this.additiveOf(e) && this.plant.additiveHeld !== true;
  }

  update(delta: number): void {
    const tracks = this.tracks;
    for (let i = 0, n = tracks.length; i < n; i++) {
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
          next.trackTime += nextTime + delta;
          current.trackTime += currentDelta;
          this.setTrack(i, next);
          while (next.mixingFrom !== null) {
            next.mixTime += delta;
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
      if (current.mixingFrom !== null && this.updateMixingFrom(current, delta)) {
        // End mixing from entries once all have completed.
        const from = current.mixingFrom;
        current.mixingFrom = null;
        if (from !== null) from.mixingTo = null;
        this.changed();
      }
      current.trackTime += currentDelta;
    }
  }

  private updateMixingFrom(to: Entry, delta: number): boolean {
    const from = to.mixingFrom;
    if (from === null) return true;
    const finished = this.updateMixingFrom(from, delta);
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
    from.trackTime += delta;
    to.mixTime += delta;
    return false;
  }

  /** `AnimationState.apply` onto one step's pose, every track in order; returns track 0's current entry's animation time (0 where it applied none). */
  apply(pose: Pose): number {
    if (this.animationsChanged) this.computeModes();
    let base = 0;
    const tracks = this.tracks;
    for (let i = 0, n = tracks.length; i < n; i++) {
      const current = tracks[i];
      if (current === null || current.delay > 0) continue;
      // Apply mixing from entries first.
      let alpha = this.alphaOf(current);
      if (current.mixingFrom !== null) alpha *= this.applyMixingFrom(current, pose, i);
      else if (current.trackTime >= current.trackEnd && current.next === null) alpha = 0;
      // Apply the current entry.
      const animationLast = current.animationLast;
      const animationTime = animationTimeOf(current);
      const timelines = current.anim.timelines;
      const count = timelines.length;
      if (i === 0 && alpha === 1) {
        // Track 0 at full weight poses from the setup pose and adds nothing, additive or not — the runtime passes `add` false here.
        for (const tl of timelines) {
          if (tl.type === 'attachment') this.applyAttachment(pose, tl, animationTime, SETUP, true);
          else this.applyTimeline(pose, tl, animationLast, animationTime, true, 1, SETUP, false, false);
        }
      } else {
        const modes = current.timelineMode;
        // `alphaAttachmentThreshold` is 0: an entry keeps its attachments at any alpha, 0 included.
        const retain = this.plant.attachmentsBelowHalfAlpha === true ? alpha >= 0.5 : alpha >= 0;
        const add = this.additiveOf(current);
        // `shortestRotation = add || …`: an additive entry's rotations go through the timeline itself, never the remembered direction.
        const shortest = add && this.plant.additiveRotateRemembered !== true;
        const firstFrame = !shortest && current.timelinesRotation.length !== count << 1;
        if (firstFrame) current.timelinesRotation.length = count << 1;
        timelines.forEach((tl, ii) => {
          const from = this.fromOf(modes[ii] & MODE, i);
          if (!shortest && tl.type === 'bone' && tl.kind === 'rotate') this.applyRotate(pose, tl, animationTime, alpha, from, current.timelinesRotation, ii << 1, firstFrame);
          else if (tl.type === 'attachment') {
            if (add && this.plant.additiveAttachmentsDirect === true) this.applyAttachmentDirect(pose, tl, animationTime, from, false);
            else this.applyAttachment(pose, tl, animationTime, from, retain);
          } else this.applyTimeline(pose, tl, animationLast, animationTime, true, alpha, from, false, add);
        });
      }
      if (i === 0) base = animationTime;
      current.nextAnimationLast = animationTime;
      current.nextTrackLast = current.trackTime;
    }
    // Set slot attachments to the setup pose if they were set temporarily to apply deform timelines.
    pose.slots.forEach((s, k) => {
      if (s.attachmentState === ATTACH_SETUP) pose.setAttachment(k, this.doc.slots[k].setup);
    });
    return base;
  }

  /** Where a timeline mixes from — `CURRENT` read as `SETUP` above track 0 under the plant. */
  private fromOf(from: number, track: number): number {
    return this.plant.higherTracksFromSetup === true && track > 0 && from === CURRENT ? SETUP : from;
  }

  private applyMixingFrom(to: Entry, pose: Pose, track: number): number {
    const from = to.mixingFrom as Entry;
    const fromMix = from.mixingFrom !== null ? this.applyMixingFrom(from, pose, track) : 1;
    const mix = this.mixOf(to);
    const a = this.alphaOf(from) * fromMix;
    const keep = 1 - mix * (this.plant.holdIgnoresEntryAlpha === true ? 1 : this.alphaOf(to));
    const alphaMix = a * (1 - mix);
    const alphaHold = keep > 0 ? alphaMix / keep : a;
    const timelines = from.anim.timelines;
    const count = timelines.length;
    const modes = from.timelineMode;
    const holdMix = from.timelineHoldMix;
    const add = this.additiveOf(from);
    const shortest = add && this.plant.additiveRotateRemembered !== true;
    const firstFrame = !shortest && from.timelinesRotation.length !== count << 1;
    if (firstFrame) from.timelinesRotation.length = count << 1;
    const animationLast = from.animationLast;
    const animationTime = animationTimeOf(from);
    const fire = this.plant.eventsUntilHalfMix === true && mix < 0.5;
    from.totalAlpha = 0;
    timelines.forEach((tl, i) => {
      const mode = modes[i];
      const mixFrom = this.fromOf(mode & MODE, track);
      let alpha: number;
      if ((mode & HOLD) !== 0 && this.plant.holdFaded !== true) {
        const h = holdMix[i];
        alpha = h === null || h === undefined ? alphaHold : alphaHold * (1 - this.mixOf(h));
      } else alpha = alphaMix;
      from.totalAlpha += alpha;
      if (!shortest && tl.type === 'bone' && tl.kind === 'rotate') this.applyRotate(pose, tl, animationTime, alpha, mixFrom, from.timelinesRotation, i << 1, firstFrame);
      else if (tl.type === 'attachment') {
        // `mixAttachmentThreshold` is 0: an entry mixing out never keeps an attachment, whatever its alpha.
        if (add && this.plant.additiveAttachmentsDirect === true) this.applyAttachmentDirect(pose, tl, animationTime, mixFrom, true);
        else this.applyAttachment(pose, tl, animationTime, mixFrom, false);
      }
      // An entry mixing out fires no event: `eventThreshold` is 0 and its events are applied only while the mix is below it.
      // An additive one mixing out adds at the faded alpha — its additive timelines are never held (`computeHold`).
      else this.applyTimeline(pose, tl, animationLast, animationTime, fire, alpha, mixFrom, true, add);
    });
    from.nextAnimationLast = animationTime;
    from.nextTrackLast = from.trackTime;
    return mix;
  }

  /** `_animationsChanged`: every track's entries' modes, oldest first, the property owners cleared after. */
  private computeModes(): void {
    this.animationsChanged = false;
    this.tracks.forEach((top, i) => {
      if (top === null) return;
      let entry: Entry | null = top;
      while (entry.mixingFrom !== null) entry = entry.mixingFrom;
      do {
        this.computeHold(entry, i);
        entry = entry.mixingTo;
      } while (entry !== null);
    });
    this.propertyIds.clear();
  }

  private computeHold(entry: Entry, track: number): void {
    const timelines = entry.anim.timelines;
    const modes = entry.timelineMode;
    modes.length = timelines.length;
    const holdMix = entry.timelineHoldMix;
    holdMix.length = 0;
    const to = entry.mixingTo;
    const add = this.holdsAdditive(entry);
    const toAdds = this.holdsAdditive(to);
    timelines.forEach((tl, i) => {
      const from = this.propertyFrom(track, tl.ids);
      // An additive entry's additive timelines are never held, and the entry's keepHold does not reach them.
      if (add && addable(tl)) {
        modes[i] = from;
        return;
      }
      let mode: number;
      // Hold if the next entry will overwrite this property — an additive one adding to it does not.
      if (to === null || tl.instant || (toAdds && addable(tl)) || !hasAny(to.anim, tl.ids)) mode = from;
      else {
        mode = from | HOLD;
        // Find the next entry that doesn't overwrite this property. Its mix fades out the hold, instead of it ending abruptly.
        for (let next = to.mixingTo; next !== null; next = next.mixingTo) {
          if ((this.holdsAdditive(next) && addable(tl)) || !hasAny(next.anim, tl.ids)) {
            if (next.mixDuration > 0) holdMix[i] = next;
            break;
          }
        }
      }
      if (entry.keepHold) mode = (mode & ~HOLD) | ((modes[i] ?? 0) & HOLD);
      modes[i] = mode;
    });
  }

  /** `AnimationState.from`: `SETUP` for a property no one keyed yet, `FIRST` for one this track keyed first, `CURRENT` for one a lower track keyed. */
  private propertyFrom(track: number, ids: readonly string[]): number {
    const owners = this.propertyIds;
    let from = SETUP;
    for (let i = 0, n = ids.length; i < n; i++) {
      const owner = owners.get(ids[i]);
      if (owner === undefined) owners.set(ids[i], track);
      else {
        if (owner !== track) {
          while (++i < n) if (!owners.has(ids[i])) owners.set(ids[i], track);
          return CURRENT;
        }
        from = FIRST;
      }
    }
    return from;
  }

  // -------------------------------------------------------------------------
  // the timelines' `apply`
  // -------------------------------------------------------------------------

  private values(keys: readonly CoreKey[], t: number): number[] | null {
    const index = (this.plant.search ?? keyIndexAt)(keys, t);
    if (index < 0) return null;
    const channel = this.plant.channel ?? channelAt;
    return keys[index].values.map((_v, c) => channel(keys, index, c, t));
  }

  /** `Timeline.apply` for every timeline but an attachment's and a rotation mixed below full weight; `add` is the entry's, read only by the timelines the runtime adds (`addable`). */
  private applyTimeline(pose: Pose, tl: MixTimeline, lastTime: number, time: number, fire: boolean, alpha: number, from: number, out: boolean, add: boolean): void {
    switch (tl.type) {
      case 'bone': return this.applyBone(pose, tl, time, alpha, from, out, add);
      case 'colour': return this.applyColour(pose, tl, time, alpha, from);
      case 'deform': return this.applyDeform(pose, tl, time, alpha, from, add);
      case 'events':
        if (fire) pose.events.push(...eventsFired(tl.keys, lastTime, time, rawNumber, time < lastTime));
        return;
      case 'attachment': return;
    }
  }

  private applyBone(pose: Pose, tl: Extract<MixTimeline, { type: 'bone' }>, time: number, alpha: number, from: number, out: boolean, add: boolean): void {
    const bone = pose.bone(tl.bone);
    if (bone === null) return;
    const setup = this.doc.bones[tl.bone];
    if (tl.kind === 'inherit') {
      const restore = (): void => {
        if (setup.inheritMode === undefined) delete bone.inheritMode;
        else bone.inheritMode = setup.inheritMode;
      };
      if (out) {
        if (from !== CURRENT) restore();
        return;
      }
      const index = (this.plant.search ?? keyIndexAt)(tl.keys, time);
      if (index < 0) {
        if (from !== CURRENT) restore();
      } else bone.inheritMode = tl.keys[index].mode;
      return;
    }
    const v = this.values(tl.keys, time);
    const relative = (field: 'x' | 'y' | 'rotation' | 'shearX' | 'shearY', i: number): void => {
      const s = setup[field] ?? 0;
      const c = bone[field] ?? 0;
      // `getRelativeValue`: from the setup pose the same either way; else the keyed value added, or the value over the setup mixed in.
      bone[field] = v === null ? beforeFirstKey(from, alpha, c, s) : from === SETUP ? s + v[i] * alpha : c + (add ? v[i] : v[i] + s - c) * alpha;
    };
    const pair = (fx: 'x' | 'shearX', fy: 'y' | 'shearY'): void => {
      const sx = setup[fx] ?? 0;
      const sy = setup[fy] ?? 0;
      if (v === null) {
        if (from === SETUP) {
          bone[fx] = sx;
          bone[fy] = sy;
        } else if (from === FIRST) {
          bone[fx] = (bone[fx] ?? 0) + (sx - (bone[fx] ?? 0)) * alpha;
          bone[fy] = (bone[fy] ?? 0) + (sy - (bone[fy] ?? 0)) * alpha;
        }
        return;
      }
      if (from === SETUP) {
        bone[fx] = sx + v[0] * alpha;
        bone[fy] = sy + v[1] * alpha;
      } else if (add) {
        bone[fx] = (bone[fx] ?? 0) + v[0] * alpha;
        bone[fy] = (bone[fy] ?? 0) + v[1] * alpha;
      } else {
        bone[fx] = (bone[fx] ?? 0) + (sx + v[0] - (bone[fx] ?? 0)) * alpha;
        bone[fy] = (bone[fy] ?? 0) + (sy + v[1] - (bone[fy] ?? 0)) * alpha;
      }
    };
    const scale = (field: 'scaleX' | 'scaleY', i: number): void => {
      const s = setup[field] ?? 1;
      const c = bone[field] ?? 1;
      bone[field] = v === null ? beforeFirstKey(from, alpha, c, s) : scaleValue(v[i] * s, alpha, from, out, add, c, s);
    };
    switch (tl.kind) {
      case 'rotate': relative('rotation', 0); break;
      case 'translate': pair('x', 'y'); break;
      case 'translatex': relative('x', 0); break;
      case 'translatey': relative('y', 0); break;
      case 'shear': pair('shearX', 'shearY'); break;
      case 'shearx': relative('shearX', 0); break;
      case 'sheary': relative('shearY', 0); break;
      case 'scale':
        if (v === null) {
          const sx = setup.scaleX ?? 1;
          const sy = setup.scaleY ?? 1;
          if (from === SETUP) {
            bone.scaleX = sx;
            bone.scaleY = sy;
          } else if (from === FIRST) {
            bone.scaleX = (bone.scaleX ?? 1) + (sx - (bone.scaleX ?? 1)) * alpha;
            bone.scaleY = (bone.scaleY ?? 1) + (sy - (bone.scaleY ?? 1)) * alpha;
          }
        } else {
          bone.scaleX = scaleValue(v[0] * (setup.scaleX ?? 1), alpha, from, out, add, bone.scaleX ?? 1, setup.scaleX ?? 1);
          bone.scaleY = scaleValue(v[1] * (setup.scaleY ?? 1), alpha, from, out, add, bone.scaleY ?? 1, setup.scaleY ?? 1);
        }
        break;
      case 'scalex': scale('scaleX', 0); break;
      case 'scaley': scale('scaleY', 0); break;
    }
  }

  /** `applyRotateTimeline`: a rotation mixed below full weight turns the way it first turned. */
  private applyRotate(pose: Pose, tl: Extract<MixTimeline, { type: 'bone' }>, time: number, alpha: number, from: number, rotations: number[], i: number, firstFrame: boolean): void {
    if (firstFrame) rotations[i] = 0;
    if (alpha === 1) {
      this.applyBone(pose, tl, time, 1, from, false, false);
      return;
    }
    const bone = pose.bone(tl.bone);
    if (bone === null) return;
    const setup = this.doc.bones[tl.bone].rotation ?? 0;
    const v = this.values(tl.keys, time);
    let r1: number;
    let r2: number;
    if (v === null) {
      if (from === SETUP) {
        bone.rotation = setup;
        return;
      }
      if (from === CURRENT) return;
      r1 = bone.rotation ?? 0;
      r2 = setup;
    } else {
      r1 = from === SETUP ? setup : (bone.rotation ?? 0);
      r2 = setup + v[0];
    }
    // Mix between rotations using the direction of the shortest route on the first frame while detecting crosses.
    let total: number;
    let diff = r2 - r1;
    diff -= Math.ceil(diff / 360 - 0.5) * 360;
    if (diff === 0) total = rotations[i];
    else {
      let lastTotal: number;
      let lastDiff: number;
      if (firstFrame) {
        lastTotal = 0;
        lastDiff = diff;
      } else {
        lastTotal = rotations[i];
        // A slot the runtime's array never wrote reads `undefined`, which compares as NaN.
        lastDiff = rotations[i + 1] ?? Number.NaN;
      }
      const loops = lastTotal - (lastTotal % 360);
      total = diff + loops;
      const current = diff >= 0;
      let dir = lastTotal >= 0;
      if (Math.abs(lastDiff) <= 90 && signum(lastDiff) !== signum(diff)) {
        if (Math.abs(lastTotal - loops) > 180) {
          total += 360 * signum(lastTotal);
          dir = current;
        } else if (loops !== 0) total -= 360 * signum(lastTotal);
        else dir = current;
      }
      if (dir !== current) total += 360 * signum(lastTotal);
      rotations[i] = total;
    }
    rotations[i + 1] = diff;
    bone.rotation = r1 + total * alpha;
  }

  /** `applyAttachmentTimeline`: shown for good when retained, else for the deform timelines only and set back at the end of the apply. */
  private applyAttachment(pose: Pose, tl: Extract<MixTimeline, { type: 'attachment' }>, time: number, from: number, retain: boolean): void {
    if (!pose.slotLive(tl.slot)) return;
    const s = pose.slots[tl.slot];
    if (!retain && s.attachmentState === ATTACH_RETAIN) return;
    const index = (this.plant.search ?? keyIndexAt)(tl.keys, time);
    let setup = index < 0;
    let name: string | null = null;
    if (!setup) {
      name = tl.keys[index].name ?? null;
      setup = !retain && name === null;
    }
    if (setup) {
      if (from === CURRENT) return;
      name = this.doc.slots[tl.slot].setup;
    }
    pose.setAttachment(tl.slot, name);
    if (retain) s.attachmentState = ATTACH_RETAIN;
    else if (!setup) s.attachmentState = ATTACH_SETUP;
  }

  /** `AttachmentTimeline.apply` — the plain timeline, writing no attachment state: only `additiveAttachmentsDirect` reaches it, the reading `CO52` rejects. */
  private applyAttachmentDirect(pose: Pose, tl: Extract<MixTimeline, { type: 'attachment' }>, time: number, from: number, out: boolean): void {
    if (!pose.slotLive(tl.slot)) return;
    const index = (this.plant.search ?? keyIndexAt)(tl.keys, time);
    if (out || index < 0) {
      if (from !== CURRENT) pose.setAttachment(tl.slot, this.doc.slots[tl.slot].setup);
    } else pose.setAttachment(tl.slot, tl.keys[index].name ?? null);
  }

  private applyColour(pose: Pose, tl: Extract<MixTimeline, { type: 'colour' }>, time: number, alpha: number, from: number): void {
    if (!pose.slotLive(tl.slot)) return;
    const slot = this.doc.slots[tl.slot];
    const s = pose.slots[tl.slot];
    const l = s.light;
    const d = s.dark;
    // The setup colours, read only: the view's (`viewColours`), or a planted reader's light colour.
    const sl = slot.color === undefined ? WHITE : (this.plant.colour ?? pose.stated)(slot.color);
    const sd = slot.dark === undefined ? NO_DARK : pose.stated(slot.dark);
    const clampLight = (): void => {
      for (let k = 0; k < 4; k++) l[k] = clamp01(l[k]);
    };
    const v = this.values(tl.keys, time);
    const channels = SLOT_COLOUR_TIMELINES[tl.kind].channels.length;
    switch (tl.kind) {
      case 'rgba': {
        if (v === null) {
          if (from === SETUP) for (let k = 0; k < 4; k++) l[k] = sl[k];
          else if (from === FIRST) {
            for (let k = 0; k < 4; k++) l[k] += (sl[k] - l[k]) * alpha;
            clampLight();
          }
          return;
        }
        if (alpha === 1) for (let k = 0; k < 4; k++) l[k] = v[k];
        else if (from === SETUP) for (let k = 0; k < 4; k++) l[k] = sl[k] + (v[k] - sl[k]) * alpha;
        else for (let k = 0; k < 4; k++) l[k] += (v[k] - l[k]) * alpha;
        clampLight();
        return;
      }
      case 'rgb': {
        if (v === null) {
          if (from === SETUP) for (let k = 0; k < 3; k++) l[k] = sl[k];
          else if (from === FIRST) for (let k = 0; k < 3; k++) l[k] += (sl[k] - l[k]) * alpha;
          return;
        }
        const rgb = [v[0], v[1], v[2]];
        if (alpha !== 1) for (let k = 0; k < 3; k++) rgb[k] = from === SETUP ? sl[k] + (rgb[k] - sl[k]) * alpha : l[k] + (rgb[k] - l[k]) * alpha;
        for (let k = 0; k < 3; k++) l[k] = clamp01(rgb[k]);
        return;
      }
      case 'alpha': {
        if (v === null) {
          if (from === SETUP) l[3] = sl[3];
          else if (from === FIRST) l[3] += (sl[3] - l[3]) * alpha;
          return;
        }
        let a = v[0];
        if (alpha !== 1) a = from === SETUP ? sl[3] + (a - sl[3]) * alpha : l[3] + (a - l[3]) * alpha;
        l[3] = clamp01(a);
        return;
      }
      case 'rgba2':
      case 'rgb2': {
        if (d === null) return;
        const withAlpha = tl.kind === 'rgba2';
        const lightN = withAlpha ? 4 : 3;
        if (v === null) {
          if (from === SETUP) {
            for (let k = 0; k < lightN; k++) l[k] = sl[k];
            for (let k = 0; k < 3; k++) d[k] = sd[k];
          } else if (from === FIRST) {
            for (let k = 0; k < lightN; k++) l[k] += (sl[k] - l[k]) * alpha;
            if (withAlpha) clampLight();
            for (let k = 0; k < 3; k++) d[k] += (sd[k] - d[k]) * alpha;
          }
          return;
        }
        const light = v.slice(0, lightN);
        const dark = v.slice(lightN, channels);
        if (withAlpha) {
          if (alpha === 1) for (let k = 0; k < 4; k++) l[k] = light[k];
          else if (from === SETUP) {
            for (let k = 0; k < 4; k++) l[k] = sl[k] + (light[k] - sl[k]) * alpha;
            for (let k = 0; k < 3; k++) dark[k] = sd[k] + (dark[k] - sd[k]) * alpha;
          } else {
            for (let k = 0; k < 4; k++) l[k] += (light[k] - l[k]) * alpha;
            for (let k = 0; k < 3; k++) dark[k] = d[k] + (dark[k] - d[k]) * alpha;
          }
          clampLight();
        } else {
          if (alpha !== 1) {
            for (let k = 0; k < 3; k++) {
              light[k] = from === SETUP ? sl[k] + (light[k] - sl[k]) * alpha : l[k] + (light[k] - l[k]) * alpha;
              dark[k] = from === SETUP ? sd[k] + (dark[k] - sd[k]) * alpha : d[k] + (dark[k] - d[k]) * alpha;
            }
          }
          for (let k = 0; k < 3; k++) l[k] = clamp01(light[k]);
        }
        for (let k = 0; k < 3; k++) d[k] = clamp01(dark[k]);
        return;
      }
    }
  }

  /** `DeformTimeline.apply`: every live slot showing the record the timeline keys, its deform array mixed. */
  private applyDeform(pose: Pose, tl: Extract<MixTimeline, { type: 'deform' }>, time: number, alpha: number, from: number, add: boolean): void {
    const keys = tl.timeline.deform;
    if (keys === null) return;
    pose.slots.forEach((s, k) => {
      if (!pose.slotLive(k)) return;
      const shown = pose.resolve(k, s.placeholder);
      if (!shown.vertex || shown.timeline !== tl.identity || shown.vertices === null) return;
      const vertices = shown.vertices;
      if (!s.seen.includes(tl.identity)) s.seen.push(tl.identity);
      const target = (this.plant.deform ?? deformAt)(vertices, keys, time);
      let mixFrom = from;
      if (s.deform === null) mixFrom = SETUP;
      if (target === null) {
        // `applyBeforeFirst`.
        if (mixFrom === SETUP) s.deform = null;
        else if (mixFrom === FIRST) {
          if (alpha === 1) {
            s.deform = null;
            return;
          }
          const current = s.deform as number[];
          if (!vertices.weighted) {
            const setup = setupArray(vertices);
            s.deform = current.map((c, i) => c + (setup[i] - c) * alpha);
          } else {
            const keep = 1 - alpha;
            s.deform = current.map((c) => c * keep);
          }
        }
        return;
      }
      // `applyToSlot`: added only over a deform already there — over none it is the setup pose's branch, additive or not.
      const fromSetup = mixFrom === SETUP;
      if (alpha === 1) {
        if (add && !fromSetup) {
          const current = s.deform as number[];
          if (!vertices.weighted) {
            const setup = setupArray(vertices);
            s.deform = current.map((c, i) => c + (target[i] - setup[i]));
          } else s.deform = current.map((c, i) => c + target[i]);
        } else s.deform = [...target];
      } else if (fromSetup) {
        if (!vertices.weighted) {
          const setup = setupArray(vertices);
          s.deform = target.map((v, i) => setup[i] + (v - setup[i]) * alpha);
        } else s.deform = target.map((v) => v * alpha);
      } else if (add) {
        const current = s.deform as number[];
        if (!vertices.weighted) {
          const setup = setupArray(vertices);
          s.deform = current.map((c, i) => c + (target[i] - setup[i]) * alpha);
        } else s.deform = current.map((c, i) => c + target[i] * alpha);
      } else {
        const current = s.deform as number[];
        s.deform = current.map((c, i) => c + (target[i] - c) * alpha);
      }
    });
  }
}

/** `CurveTimeline1.beforeFirstKey`. */
function beforeFirstKey(from: number, alpha: number, current: number, setup: number): number {
  if (from === SETUP) return setup;
  if (from === FIRST) return current + (setup - current) * alpha;
  return current;
}

/** `CurveTimeline1.getScaleValue` past the first key, `value` the curve times the setup scale; added, its offset from the setup scale is added to the base. */
function scaleValue(value: number, alpha: number, from: number, out: boolean, add: boolean, current: number, setup: number): number {
  if (alpha === 1 && !add) return value;
  let base = from === SETUP ? setup : current;
  if (add) return base + (value - setup) * alpha;
  if (out) return base + (Math.abs(value) * Math.sign(base) - base) * alpha;
  base = Math.abs(base) * Math.sign(value);
  return base + (value - base) * alpha;
}

function hasAny(anim: MixAnimation, ids: readonly string[]): boolean {
  for (const id of ids) if (anim.ids.has(id)) return true;
  return false;
}
