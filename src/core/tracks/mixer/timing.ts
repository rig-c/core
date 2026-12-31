import { CoreInputError } from '../../index/schema.ts';
import type { TracksPlant } from '../contract.ts';
import { type Entry, trackComplete } from '../entry.ts';

/** A finite step can still overflow the entry's accumulated time. */
export function finiteTime(track: number, entry: Entry, field: 'trackTime' | 'mixTime', value: number): number {
  if (!Number.isFinite(value)) {
    throw new CoreInputError(`the live tracks' track ${track}, animation ${JSON.stringify(entry.anim.name)}: ${field} is ${value} after update, expected a finite time`);
  }
  return value;
}

/** `getTrackComplete`, or 0 under the plant that reads a queued delay as "now". */
export function complete(plant: TracksPlant, e: Entry): number {
  if (plant.queueDelayNow === true) return e.trackTime;
  const duration = e.anim.duration;
  // trackComplete uses the runtime's signed 32-bit truncation. Past its range
  // a relative queue delay can silently become 0 or point to a cycle long past.
  if (e.loop && duration > 0 && e.trackTime / duration >= 2 ** 31) {
    throw new CoreInputError(`animation ${JSON.stringify(e.anim.name)} cannot compute a relative live track queue delay at trackTime ${e.trackTime} with duration ${duration}, expected a cycle index below ${2 ** 31}`);
  }
  return trackComplete(e);
}

/** `TrackEntry.mix()`: `mixTime / mixDuration` clamped to 1, 1 over a mix of 0 — reversed under the plant. */
export function mixOf(plant: TracksPlant, e: Entry): number {
  let m: number;
  if (e.mixDuration === 0) m = 1;
  else {
    m = e.mixTime / e.mixDuration;
    if (m >= 1) m = 1;
  }
  return plant.mixReversed === true ? 1 - m : m;
}

/** `TrackEntry.alpha` — inverted or ignored under the plants. */
export function alphaOf(plant: TracksPlant, e: Entry): number {
  if (plant.alphaIgnored === true) return 1;
  return plant.alphaInverted === true ? 1 - e.alpha : e.alpha;
}

/** `TrackEntry.additive` — never under the plant that applies an additive entry as a replacing one. */
export function additiveOf(plant: TracksPlant, e: Entry): boolean {
  return e.additive && plant.additiveAsReplace !== true;
}
