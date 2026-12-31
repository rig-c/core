import type { CompiledDocument } from '../../index.ts';
import { CoreInputError } from '../../index/schema.ts';
import { type MixAnimation, mixAnimationOf } from '../timelines.ts';

/** Keep the last record for each target (RP29), in the surviving records' order. */
function lastTargets<T extends { name: string }>(targets: T[]): T[] {
  const last = new Map(targets.map((target, i) => [target.name, i]));
  return last.size === targets.length ? targets : targets.filter((target, i) => last.get(target.name) === i);
}

export function trackAnimation(doc: CompiledDocument, name: string): MixAnimation {
  const index = doc.animations.findIndex((anim) => anim.name === name);
  const anim = doc.animations[index];
  let trackDoc = doc;
  if (anim !== undefined) {
    // Sliders still read every target from the original document. The duration
    // still covers every key, including those in an earlier target record.
    const timelines = anim.timelines;
    const bones = lastTargets(timelines.bones);
    const slots = lastTargets(timelines.slots);
    if (bones !== timelines.bones || slots !== timelines.slots) {
      const animations = [...doc.animations];
      animations[index] = { ...anim, timelines: { ...timelines, bones, slots } };
      trackDoc = { ...doc, animations };
    }
  }
  const mixed = mixAnimationOf(trackDoc, name);
  if (!Number.isFinite(mixed.duration)) {
    throw new CoreInputError(`animation ${JSON.stringify(mixed.name)} has live track duration ${mixed.duration} after rounding its key times, expected a finite duration`);
  }
  for (const timeline of mixed.timelines) {
    if (timeline.type !== 'bone' && timeline.type !== 'colour') continue;
    const target = timeline.type === 'bone' ? doc.bones[timeline.bone] : doc.slots[timeline.slot];
    for (const key of timeline.keys) {
      const channel = key.values.findIndex((v) => !Number.isFinite(v));
      if (channel !== -1) {
        throw new CoreInputError(`animation "${name}", ${timeline.type} target "${target.name}" ${timeline.kind} at ${key.stated.time}: channel ${channel} value ${key.stated.values[channel]} stores as ${key.values[channel]}, expected a finite float32 value`);
      }
    }
  }
  return mixed;
}
