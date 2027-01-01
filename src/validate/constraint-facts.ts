import type { ConstraintEntry, ConstraintFacts, ConstraintTimeline as ConstraintTimelineFact } from '../assertions/facts/constraints.ts';
import type { LoadedData, Timeline } from './loaded-types.ts';

type Constraint = LoadedData['constraints'][number];

export interface ConstraintReader {
  isPhysicsData(constraint: Constraint): boolean;
  isConstraintTimeline(timeline: Timeline): timeline is Timeline & { constraintIndex: number };
  propertyName(id: string): string | undefined;
  isReset(timeline: Timeline): boolean;
  isPath(attachment: object): boolean;
  unnamedPhysicsReach(timeline: Timeline, constraints: Constraint[]): Constraint[];
  channelValues(timeline: Timeline, channel: number): number[];
  physicsPose(timeline: Timeline, word: string): ((value: number) => number) | undefined;
}

/**
 * The motion spec's word for what a constraint timeline keys, off the
 * runtime's own `Property` name: `physicsConstraintWind` -> `wind`,
 * `pathConstraintMix` -> `mix`, `sliderTime` -> `time`, `ikConstraint` ->
 * `ik` — the name with the constraint kind taken off the front. Derived
 * rather than tabulated: a table here would be one more hand-kept list of the
 * runtime's enum.
 */
function keyedWord(property: string, kind: string): string {
  const rest = property.replace(/^(ik|transform|path|physics|slider)(Constraint)?/, '');
  return rest === '' ? kind : rest.charAt(0).toLowerCase() + rest.slice(1);
}

/** Loaded update order, timeline frame storage, and the slots available to path constraints. */
export function loadedConstraintFacts(data: LoadedData, entryOf: (constraint: Constraint) => ConstraintEntry, reader: ConstraintReader): ConstraintFacts {
  const constraints = data.constraints.map(entryOf);
  const physicsData = data.constraints.filter(reader.isPhysicsData);
  const timelines: ConstraintTimelineFact[] = [];
  for (const animation of data.animations) {
    for (const timeline of animation.timelines) {
      if (!reader.isConstraintTimeline(timeline)) continue;
      const property = String(reader.propertyName(timeline.propertyIds[0].split('|')[0]) ?? timeline.propertyIds[0]);
      const kind = (/^(ik|transform|path|physics|slider)/.exec(property)?.[1] ?? '') as ConstraintFacts['constraints'][number]['kind'];
      const word = keyedWord(property, kind);
      const reset = reader.isReset(timeline);
      const frames: Array<{ time: number; value: number }> = [];
      if (!reset) {
        const entries = timeline.getFrameEntries();
        for (let i = 0; i < timeline.frames.length; i += entries) frames.push({ time: timeline.frames[i], value: timeline.frames[i + 1] });
      }
      const posed = reader.physicsPose(timeline, word);
      timelines.push({
        animation: animation.name,
        kind,
        word,
        constraint: timeline.constraintIndex,
        reach: timeline.constraintIndex >= 0 ? [timeline.constraintIndex] : reader.unnamedPhysicsReach(timeline, physicsData).map((one) => data.constraints.indexOf(one)),
        frames,
        channelValues: (channel) => (reset ? [] : reader.channelValues(timeline, channel)),
        ...(posed === undefined ? {} : { posed }),
      });
    }
  }
  const pathSlots: string[] = [];
  for (const skin of data.skins) {
    for (const entry of skin.getAttachments()) {
      if (!reader.isPath(entry.attachment)) continue;
      const name = data.slots[entry.slotIndex].name;
      if (!pathSlots.includes(name)) pathSlots.push(name);
    }
  }
  return { animations: data.animations.length, constraints, timelines, pathSlots };
}
