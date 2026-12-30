import { constraintAt } from '../rig.ts';
import { walkTimelines } from '../timelines.ts';
import type { Reports } from './contract.ts';
import { arr, isObj, nameOf, obj, type JsonObject } from './json.ts';
import { ANIMATION_GROUPS } from './timeline-keys.ts';

/**
 * The timeline walker visits only key arrays. Check their containers first,
 * before a filtered entry can look like an omitted group. Resolve targets on
 * the source, including a physics constraint the rebuild will omit.
 */
export function checkTimelineSources(root: JsonObject, report: Reports): void {
  if (root.animations === undefined) return;
  const bones = new Set(arr(root.bones).map(nameOf));
  const slots = new Set(arr(root.slots).map(nameOf));
  const constraints = new Set<string>();
  for (const raw of arr(root.constraints)) {
    const { type, name } = obj(raw);
    if (typeof type === 'string' && typeof name === 'string') constraints.add(constraintAt(type, name));
  }

  function wrongShape(path: string, value: unknown, expected: string): void {
    const found = Array.isArray(value) ? 'an array' : isObj(value) ? 'an object' : JSON.stringify(value);
    report.timelineField(path, `found ${found}, expected ${expected}`);
  }
  function entries(path: string, value: unknown): [string, unknown][] {
    if (isObj(value)) return Object.entries(value);
    wrongShape(path, value, 'an object');
    return [];
  }
  function keys(path: string, value: unknown): void {
    if (!Array.isArray(value)) wrongShape(path, value, 'an array of timeline keys');
  }
  function properties(path: string, value: unknown): void {
    for (const [name, timeline] of entries(path, value)) keys(`${path}.${name}`, timeline);
  }

  for (const [name, raw] of entries('animations', root.animations)) {
    for (const [group, value] of entries(`animations.${name}`, raw)) {
      const path = `${name}.${group}`;
      if (group === 'events' || group === 'drawOrder') {
        keys(path, value);
      } else if (group === 'attachments') {
        for (const [skin, perSkin] of entries(path, value)) {
          for (const [slot, perSlot] of entries(`${path}.${skin}`, perSkin)) {
            for (const [attachment, timelines] of entries(`${path}.${skin}.${slot}`, perSlot)) {
              properties(`${path}.${skin}.${slot}.${attachment}`, timelines);
            }
          }
        }
      } else if (ANIMATION_GROUPS.includes(group)) {
        for (const [target, timelines] of entries(path, value)) {
          const at = `${path}.${target}`;
          const kind = group === 'bones' ? 'bone' : group === 'slots' ? 'slot' : `${group} constraint`;
          const known = group === 'bones' ? bones.has(target) : group === 'slots' ? slots.has(target)
            : (group === 'physics' && target === '') || constraints.has(constraintAt(group, target));
          if (!known) report.timelineField(at, `unknown ${kind} "${target}", expected a declared ${kind} of that name`);
          if (group === 'ik' || group === 'transform') keys(at, timelines);
          else properties(at, timelines);
        }
      }
    }
  }

  // Read the source before transcription. An absent time means zero, but an
  // explicit null would become the same zero and escape the motion parser.
  // Event keys may fire together. Other timelines need distinct ordered keys.
  walkTimelines(root, (path, kind, _name, keys) => {
    let previous = -Infinity;
    for (const [index, raw] of keys.entries()) {
      if (!isObj(raw)) {
        wrongShape(`${path}[${index}]`, raw, 'a timeline key object');
        continue;
      }
      const stated = raw.time;
      const time = stated === undefined ? 0 : stated;
      const where = `${path}[${index}].time`;
      if (typeof time !== 'number' || !Number.isFinite(Math.fround(time)) || time < 0) {
        const found = typeof time === 'number' ? String(time) : JSON.stringify(time);
        report.timelineField(where, `time is ${found}, expected a finite float32 time at or after 0`);
        continue;
      }
      if (time < previous || (kind !== 'event' && time === previous)) {
        const order = kind === 'event' ? 'at or after' : 'strictly after';
        report.timeOrder(where, `time is ${time}, expected a time ${order} the previous key at ${previous}`);
      }
      previous = time;
    }
  });
}
