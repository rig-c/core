import { keyedOrder } from '../compile/editor-order.ts';
import type { CoreAttachmentTimeline, CoreDeformKey } from '../core/deform/timelines.ts';
import type { CoreAnimation } from '../core/index.ts';
import type { SurveyAnimation, SurveyDeformTimeline } from './types.ts';

/** The deform timelines and slot key times of one animation. */
export function animationOf(
  a: CoreAnimation,
  slotIndex: ReadonlyMap<string, number>,
  deformOf: (timeline: CoreAttachmentTimeline, keys: readonly CoreDeformKey[]) => SurveyDeformTimeline,
): SurveyAnimation {
  const deforms: SurveyDeformTimeline[] = [];
  for (const t of attachmentTimelinesInFileOrder(a.timelines.attachments)) if (t.deform !== null) deforms.push(deformOf(t, t.deform));
  return {
    name: a.name,
    deforms,
    slotKeyTimes: (slots) => {
      const times: number[] = [];
      for (const target of a.timelines.slots) {
        const at = slotIndex.get(target.name);
        if (at === undefined || !slots.has(at)) continue;
        for (const tl of target.timelines) for (const k of tl.keys) times.push(k.time);
      }
      for (const t of a.timelines.attachments) {
        const at = slotIndex.get(t.slot);
        if (at === undefined || !slots.has(at)) continue;
        for (const k of [...(t.deform ?? []), ...(t.sequence ?? [])]) times.push(k.time);
      }
      return times;
    },
  };
}

/**
 * An animation's attachment timelines in the order the Spine file keys them
 * (issue #1034): the emitter writes `attachments` as three nested objects —
 * skin, slot, attachment — each filled in the model's order, and an object
 * lists an integer-like key first (`keyedOrder`). So the model's list is
 * grouped skin by skin and slot by slot in the order each first appears, and
 * each level put through `keyedOrder`. Measured on a build whose deform
 * timelines are filed under slots `10`, `5`, `-a` in the model: the file and
 * spine-core list `5, 10, -a`.
 */
function attachmentTimelinesInFileOrder(timelines: readonly CoreAttachmentTimeline[]): CoreAttachmentTimeline[] {
  const firsts = (names: readonly string[]): string[] => keyedOrder(names.filter((name, i) => names.indexOf(name) === i));
  const out: CoreAttachmentTimeline[] = [];
  for (const skin of firsts(timelines.map((t) => t.skin))) {
    const inSkin = timelines.filter((t) => t.skin === skin);
    for (const slot of firsts(inSkin.map((t) => t.slot))) {
      const inSlot = inSkin.filter((t) => t.slot === slot);
      for (const attachment of firsts(inSlot.map((t) => t.attachment))) out.push(...inSlot.filter((t) => t.attachment === attachment));
    }
  }
  return out;
}
