/**
 * ## What is posed, and what is left out
 *
 * Rows in the pose's draw order, one per slot showing a region, a mesh or a
 * linked mesh — the slots the `attachments` block lists, whatever their bone
 * or alpha. Which record a slot shows and the frame its series is at are the
 * ones `../deform.ts`'s `attachmentStates` computes for the same pose, from the
 * placeholders the sample's own timelines leave (`posedSlots`) and the
 * sliders' applications (`posedBoneWorld`); at setup, from the setup
 * placeholders and the sliders applied to the setup pose. That repeats the
 * walk `poseSetup` and `poseAnimations` make, because neither returns the
 * frame (issue #966 retains it in the raw entry); the gate holds the two
 * walks to one answer by comparing both against the runtime.
 *
 * A region the atlas does not have is refused by name (`CoreInputError`):
 * spine-core refuses to load the same pair. The block is left out, with the
 * reason, where what a slot shows is not posed — the slots or the draw order
 * absent — and where a linked mesh stating its own sequence is stepped by a
 * sequence timeline counted over its source's frames, a case never measured.
 */

import { activeBones, constraintRecords, shownAttachment, type CompiledDocument, type CoreAnimation } from '../index.ts';
import { posedBoneWorld, posedSlots } from '../animation.ts';
import { applyConstraints } from '../constraints.ts';
import type { SliderApplication } from '../constraints_slider.ts';
import { attachmentStates } from '../deform.ts';
import type { ShownGeometry } from '../vertices.ts';
import { worldTransforms } from '../world.ts';

/**
 * Each slot's shown record and its series' frame at the setup pose — what
 * `poseSetup` hands `poseGeometry`: the setup placeholders, and the sliders
 * applied to the setup bones (`applyConstraints`), each slider's attachment,
 * deform and sequence keys applied in order by `attachmentStates`.
 */
export function shownAtSetup(doc: CompiledDocument): { shown: ShownGeometry[]; why: string[] } {
  const active = activeBones(doc);
  const applied: SliderApplication[] = [];
  applyConstraints(doc.bones, worldTransforms(doc.bones, active), active, constraintRecords(doc), null, applied);
  const placeholders = new Map(doc.slots.map((s) => [s.name, s.setup]));
  return attachmentStates(doc, shownAttachment, placeholders, null, applied);
}

/**
 * Each slot's shown record and its series' frame at time `t` of `anim` — what
 * `poseAnimations` hands `poseGeometry` under `--physics none`: the sliders
 * `posedBoneWorld` applies at `t`, the placeholders the sample's own
 * timelines leave (`posedSlots`), then `attachmentStates`.
 */
export function shownAtSample(doc: CompiledDocument, anim: CoreAnimation, t: number): { shown: ShownGeometry[]; why: string[] } {
  const sliders: SliderApplication[] = [];
  // The bones are posed for what the sliders apply, and only a slider constraint applies one (`applySlider`): with none, the list stays empty and the pose would be read for nothing (issue #1134).
  if (doc.constraints.some((c) => c.kind === 'slider')) posedBoneWorld(doc, anim.timelines, t, {}, anim.constraints, sliders);
  const placeholders = new Map<string, string | null>();
  posedSlots(doc, anim.timelines, t, {}, sliders, placeholders);
  return attachmentStates(doc, shownAttachment, placeholders, { timelines: anim.timelines, t }, sliders);
}

/** Why a document's `uvs` blocks are not posed under the stepped phase, or null: a slider keying a slot's attachment or a series — its time is read off bones the step moves, and this walk poses them unstepped. */
export function steppedUvsWhy(doc: CompiledDocument): string | null {
  const keyed = doc.constraints.flatMap((c) => {
    if (c.kind !== 'slider') return [];
    const anim = doc.animations.find((a) => a.name === c.animation);
    if (anim === undefined) return [];
    const switches = anim.timelines.slots.some((sl) => sl.timelines.some((tl) => tl.kind === 'attachment'));
    const frames = anim.timelines.attachments.some((a) => a.sequence !== null);
    return switches || frames ? [`slider "${c.name}" applies animation "${c.animation}", which keys ${switches ? 'a slot\'s attachment' : 'a sequence'}`] : [];
  });
  return keyed.length === 0 ? null : `${keyed.join('; ')} — under --physics step its time is read off stepped bones, and the uvs walk poses the sliders unstepped`;
}
