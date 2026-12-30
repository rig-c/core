import type { MixAnimation } from './timelines.ts';

// ---------------------------------------------------------------------------
// the entries — `TrackEntry`
// ---------------------------------------------------------------------------

export interface Entry {
  anim: MixAnimation;
  loop: boolean;
  previous: Entry | null;
  next: Entry | null;
  mixingFrom: Entry | null;
  mixingTo: Entry | null;
  delay: number;
  trackTime: number;
  trackLast: number;
  nextTrackLast: number;
  trackEnd: number;
  animationLast: number;
  nextAnimationLast: number;
  mixTime: number;
  mixDuration: number;
  totalAlpha: number;
  /** `TrackEntry.alpha`. */
  alpha: number;
  /** `TrackEntry.additive`. */
  additive: boolean;
  keepHold: boolean;
  timelineMode: number[];
  timelineHoldMix: Array<Entry | null | undefined>;
  /** Each rotate timeline's remembered direction, two numbers per timeline; its length is what marks the first frame (`applyRotateTimeline`). */
  timelinesRotation: number[];
}

/** A new entry (`AnimationState.trackEntry`): every field the runtime's default; the mix duration 0, `AnimationStateData`'s default mix, alpha 1, not additive. */
export function newEntry(anim: MixAnimation, loop: boolean): Entry {
  return {
    anim, loop, previous: null, next: null, mixingFrom: null, mixingTo: null,
    delay: 0, trackTime: 0, trackLast: -1, nextTrackLast: -1, trackEnd: Number.MAX_VALUE,
    animationLast: -1, nextAnimationLast: -1, mixTime: 0, mixDuration: 0, totalAlpha: 0, alpha: 1, additive: false, keepHold: false,
    timelineMode: [], timelineHoldMix: [], timelinesRotation: [],
  };
}

/** `TrackEntry.getAnimationTime`: the track time wrapped by the duration (0 over a duration of 0) when looping, else held at the duration. */
export function animationTimeOf(e: Entry): number {
  if (!e.loop) return Math.min(e.trackTime + 0, e.anim.duration);
  const d = e.anim.duration;
  if (d === 0) return 0;
  return (e.trackTime % d) + 0;
}

/** `TrackEntry.getTrackComplete`: when a looping entry ends its current cycle, when a held one reaches its duration, or now. */
export function trackComplete(e: Entry): number {
  const d = e.anim.duration;
  if (d !== 0) {
    if (e.loop) return d * (1 + ((e.trackTime / d) | 0));
    if (e.trackTime < d) return d;
  }
  return e.trackTime;
}
