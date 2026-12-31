import type { TracksPlant } from '../contract.ts';
import type { Entry } from '../entry.ts';
import { CURRENT, FIRST, HOLD, type MixAnimation, SETUP, addable } from '../timelines.ts';
import { additiveOf } from './timing.ts';

/** Whether `computeHold` reads an entry as additive — never under the plant that holds as if none were. */
function holdsAdditive(plant: TracksPlant, e: Entry | null): boolean {
  return e !== null && additiveOf(plant, e) && plant.additiveHeld !== true;
}

/** `_animationsChanged`: every track's entries' modes, oldest first, the property owners cleared after. */
export function computeModes(tracks: readonly (Entry | null)[], plant: TracksPlant): void {
  const owners = new Map<string, number>();
  for (const key of Object.keys(tracks)) {
    const i = Number(key);
    const top = tracks[i];
    if (top === null) continue;
    let entry: Entry | null = top;
    while (entry.mixingFrom !== null) entry = entry.mixingFrom;
    do {
      computeHold(owners, plant, entry, i);
      entry = entry.mixingTo;
    } while (entry !== null);
  }
}

function computeHold(owners: Map<string, number>, plant: TracksPlant, entry: Entry, track: number): void {
  const timelines = entry.anim.timelines;
  const modes = entry.timelineMode;
  modes.length = timelines.length;
  const holdMix = entry.timelineHoldMix;
  holdMix.length = 0;
  const to = entry.mixingTo;
  const add = holdsAdditive(plant, entry);
  const toAdds = holdsAdditive(plant, to);
  timelines.forEach((tl, i) => {
    const from = propertyFrom(owners, track, tl.ids);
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
        if ((holdsAdditive(plant, next) && addable(tl)) || !hasAny(next.anim, tl.ids)) {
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
function propertyFrom(owners: Map<string, number>, track: number, ids: readonly string[]): number {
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

function hasAny(anim: MixAnimation, ids: readonly string[]): boolean {
  for (const id of ids) if (anim.ids.has(id)) return true;
  return false;
}
