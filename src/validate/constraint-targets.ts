import { isObj, type Json } from '../assertions/values.ts';
import type { ConstraintTargetFacts, TargetAnimation, TargetKeyArray } from '../assertions/facts/constraint_targets.ts';

const NAMED_TIMELINE_GROUPS = ['path', 'physics', 'slider'] as const;

/** Preserve object order and malformed key spellings for A34. The caller supplies physics reach. */
export function constraintTargets(raw: Json, reach: (name: string, physics: Json[]) => ReturnType<ConstraintTargetFacts['reach']>): ConstraintTargetFacts {
  const objects = (Array.isArray(raw.constraints) ? (raw.constraints as unknown[]) : []).filter((entry): entry is Json => isObj(entry));
  const constraints = objects.map((entry) => ({ name: typeof entry.name === 'string' ? entry.name : null, type: String(entry.type), spelled: String(entry.name) }));
  const rawPhysics = objects.filter((entry) => entry.type === 'physics');
  const keyArray = (timeline: string, keys: unknown): TargetKeyArray => ({ timeline, keys: Array.isArray(keys) ? { count: keys.length } : { spelled: `${JSON.stringify(keys)}` } });
  let animations: TargetAnimation[] | null = null;
  if (isObj(raw.animations)) {
    animations = [];
    for (const [name, anim] of Object.entries(raw.animations)) {
      if (!isObj(anim)) continue;
      const groups: TargetAnimation['groups'][number][] = [];
      for (const group of ['ik', 'transform'] as const) {
        if (!isObj(anim[group])) continue;
        groups.push({ group, entries: Object.entries(anim[group] as Json).map(([target, keys]) => ({ name: target, bare: null, keyArrays: [keyArray('', keys)] })) });
      }
      for (const group of NAMED_TIMELINE_GROUPS) {
        if (!isObj(anim[group])) continue;
        groups.push({
          group,
          entries: Object.entries(anim[group] as Json).map(([target, timelines]) =>
            isObj(timelines) ? { name: target, bare: null, keyArrays: Object.entries(timelines).map(([timeline, keys]) => keyArray(timeline, keys)) } : { name: target, bare: JSON.stringify(timelines), keyArrays: [] },
          ),
        });
      }
      animations.push({ name, groups });
    }
  }
  return {
    constraints,
    groupsByAnimation: animations,
    reach: (name) => reach(name, rawPhysics),
  };
}
