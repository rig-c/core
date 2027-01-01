import type { AnimationDurationFacts } from '../assertions/facts/animation_durations.ts';
import type { SliderCompositionFacts, SliderFact, SliderTimelineFact } from '../assertions/facts/slider_composition.ts';
import type { LoadedData, Timeline } from './loaded-types.ts';
import type { TimelineAddBehaviour } from './additive.ts';

type Animation = LoadedData['animations'][number];
type Constraint = LoadedData['constraints'][number];

export interface TimelineOwners {
  isBoneTimeline(timeline: Timeline): timeline is Timeline & { boneIndex: number };
  isSlotTimeline(timeline: Timeline): timeline is Timeline & { slotIndex: number };
  isConstraintTimeline(timeline: Timeline): timeline is Timeline & { constraintIndex: number };
}

export interface SliderReader extends TimelineOwners {
  propertyName(id: string): string | undefined;
  attachmentAddress(data: LoadedData): (attachment: object) => string;
  attachmentOf(timeline: Timeline): object | null;
  deformOf(timeline: Timeline): { slotIndex: number; attachment: { name: string } } | null;
  sliderOf(constraint: Constraint): { name: string; setupPose: { mix: number }; additive: boolean; skinRequired: boolean; animation: Animation | null } | null;
  timelineAddBehaviour(data: LoadedData, timeline: Timeline): TimelineAddBehaviour;
}

/**
 * The runtime's supply of A09's facts (issue #1025, cut 4c-3): the loaded
 * animations in the loaded order — the file's — each with its duration and
 * every loaded timeline's `getDuration()`, as A09 always read them. The model
 * side's supply is `./assertions/model/animation_durations.ts`.
 */
export function spineAnimationDurations(data: LoadedData): AnimationDurationFacts {
  return { animations: data.animations.map((anim) => ({ name: anim.name, duration: anim.duration, timelineDurations: anim.timelines.map((t) => t.getDuration()) })) };
}

export function spineSliderComposition(data: LoadedData, reader: SliderReader): SliderCompositionFacts {
  const address = reader.attachmentAddress(data);
  /** What a property id points at, in the words the rig spec uses — A40's `describe`. */
  const describe = (timeline: Timeline, id: string): string => {
    const property = reader.propertyName(id.split('|')[0]) ?? id;
    if (reader.isBoneTimeline(timeline)) return `bone "${data.bones[timeline.boneIndex]?.name ?? timeline.boneIndex}" ${property}`;
    const deform = reader.deformOf(timeline);
    if (deform !== null) {
      return `slot "${data.slots[deform.slotIndex]?.name ?? deform.slotIndex}" deform of "${deform.attachment.name}"`;
    }
    if (reader.isSlotTimeline(timeline)) return `slot "${data.slots[timeline.slotIndex]?.name ?? timeline.slotIndex}" ${property}`;
    if (reader.isConstraintTimeline(timeline) && timeline.constraintIndex >= 0) {
      return `constraint "${data.constraints[timeline.constraintIndex]?.name ?? timeline.constraintIndex}" ${property}`;
    }
    return `the skeleton's ${property}`;
  };
  /** An id as the facts spell it: the property's name in place of its number, an attachment's address in place of its serial. */
  const idOf = (timeline: Timeline, id: string): string => {
    const [head, ...rest] = id.split('|');
    const named = [reader.propertyName(head) ?? head, ...rest];
    const attachment = reader.attachmentOf(timeline);
    if (attachment !== null) named[2] = address(attachment);
    return named.join('|');
  };
  const timelinesOf = (animation: Animation): SliderTimelineFact[] =>
    animation.timelines.map((timeline) => ({
      runtimeClass: timeline.constructor.name,
      properties: timeline.propertyIds.map((id) => ({ id: idOf(timeline, id), property: reader.propertyName(id.split('|')[0]) ?? id, names: describe(timeline, id) })),
    }));
  const sliders: SliderFact[] = [];
  data.constraints.forEach((c, index) => {
    const slider = reader.sliderOf(c);
    if (slider === null) return;
    sliders.push({
      name: slider.name,
      index,
      mix: slider.setupPose.mix,
      additive: slider.additive,
      skinRequired: slider.skinRequired,
      skins: data.skins.filter((skin) => skin.constraints.includes(c)).map((skin) => skin.name),
      animation: slider.animation === null ? null : { name: slider.animation.name, timelines: timelinesOf(slider.animation) },
    });
  });
  return {
    sliders,
    behaviour: (animationName, at) => {
      const timeline = data.findAnimation(animationName)?.timelines[at];
      if (timeline === undefined) throw new Error(`internal: animation "${animationName}" has no timeline ${at}`);
      return reader.timelineAddBehaviour(data, timeline);
    },
  };
}

/**
 * Which timeline this is, in words that both sides of a comparison can reach.
 *
 * The class name and the OWNER'S NAME — never the property ids, which carry
 * array indices and, for a deform timeline, a counter. A rig that reorders its
 * bones is a structural finding `diff` already makes; it must not also arrive
 * here as a timeline nobody can pair.
 */
export function timelineKey(timeline: Timeline, data: LoadedData, reader: TimelineOwners): string {
  const kind = timeline.constructor?.name ?? 'Timeline';
  if (reader.isBoneTimeline(timeline)) return `${kind}/bone:${data.bones[timeline.boneIndex]?.name ?? `#${timeline.boneIndex}`}`;
  if (reader.isSlotTimeline(timeline)) {
    const slot = data.slots[timeline.slotIndex]?.name ?? `#${timeline.slotIndex}`;
    const attachment = (timeline as Timeline & Partial<{ attachment: { name: string } }>).attachment;
    return `${kind}/slot:${slot}${attachment === undefined ? '' : `:${attachment.name}`}`;
  }
  if (reader.isConstraintTimeline(timeline)) {
    return `${kind}/constraint:${data.constraints[timeline.constraintIndex]?.name ?? `#${timeline.constraintIndex}`}`;
  }
  return `${kind}/skeleton`;
}
