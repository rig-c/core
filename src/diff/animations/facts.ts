import { UsageError } from '../../cli/args.ts';
import { walkTimelines } from '../../timelines.ts';
import { isObj, type Json, num } from '../json.ts';
import { animationEntryError } from './entries.ts';

export interface AnimationFacts {
  names: string[];
  /** `<anim>` -> last key time. Skeleton JSON has no duration field. */
  duration: Map<string, number>;
  /** `[animation, kind]` -> number of timelines. */
  kinds: Map<string, number>;
  /** `[animation, kind]` -> number of keys. */
  keys: Map<string, number>;
  /** `[animation, curve shape]` -> number of keys with that curve. */
  curves: Map<string, number>;
  events: Map<string, number>;
  hasDrawOrder: Map<string, boolean>;
  hasDeform: Map<string, boolean>;
}

export function animationFacts(root: Json, side: string): AnimationFacts {
  const facts: AnimationFacts = {
    names: [],
    duration: new Map(),
    kinds: new Map(),
    keys: new Map(),
    curves: new Map(),
    events: new Map(),
    hasDrawOrder: new Map(),
    hasDeform: new Map(),
  };
  if (!isObj(root.animations)) return facts;
  const bump = (m: Map<string, number>, k: string, by = 1) => m.set(k, (m.get(k) ?? 0) + by);
  for (const [anim, body] of Object.entries(root.animations)) {
    if (!isObj(body)) {
      throw animationEntryError(`${side}.animations.${anim}`, body, 'an animation object');
    }
    facts.names.push(anim);
    facts.duration.set(anim, 0);
    facts.events.set(anim, 0);
    facts.hasDrawOrder.set(anim, false);
    facts.hasDeform.set(anim, false);

    // A walk path is a display string. A dot in a shot name cannot delimit it.
    walkTimelines({ animations: { [anim]: body } }, (path, kind, name, keys) => {
      // Keep the timeline kind and leave the target to the wiring measures.
      const timeline = JSON.stringify([anim, `${kind}.${name}`]);
      bump(facts.kinds, timeline);
      bump(facts.keys, timeline, keys.length);
      if (kind === 'drawOrder' || kind === 'drawOrderFolder') facts.hasDrawOrder.set(anim, true);
      if (kind === 'attachment' && name === 'deform') facts.hasDeform.set(anim, true);
      if (kind === 'event') bump(facts.events, anim, keys.length);
      for (const [i, key] of keys.entries()) {
        const at = `${side}.animations.${path}[${i}]`;
        if (!Object.hasOwn(keys, i) || !isObj(key)) {
          throw new UsageError(`DIFF_ENTRY: ${at} is ${Object.hasOwn(keys, i) ? JSON.stringify(key) : 'missing'}, expected a key object`);
        }
        const statedTime = key.time;
        // The parser reads omitted and null frame times as zero. A stated
        // non-number can coerce to another time or NaN, so it cannot score as zero.
        if (statedTime != null && typeof statedTime !== 'number') {
          throw animationEntryError(`${at}.time`, statedTime, 'a numeric key time');
        }
        const time = num(statedTime, `${at}.time`) ?? 0;
        if (!Number.isFinite(Math.fround(time))) {
          throw new UsageError(`DIFF_NUMBER: ${at}.time is ${time}, expected a finite float32 key time`);
        }
        if (time > (facts.duration.get(anim) ?? 0)) facts.duration.set(anim, time);
        const curve = key.curve;
        const shape = curve === undefined ? 'linear' : curve === 'stepped' ? 'stepped' : Array.isArray(curve) ? 'bezier' : 'other';
        bump(facts.curves, JSON.stringify([anim, shape]));
      }
    });
  }
  return facts;
}
