import { eventsFired } from '../../events.ts';
import { type CompiledDocument, rawNumber } from '../../index.ts';
import type { TracksPlant } from '../contract.ts';
import { type Entry, animationTimeOf } from '../entry.ts';
import { ATTACH_SETUP, type Pose } from '../pose.ts';
import { CURRENT, HOLD, MODE, type MixTimeline, SETUP } from '../timelines.ts';
import { applyBone, applyRotate } from './bones.ts';
import { applyDeform } from './deform.ts';
import { applyAttachment, applyAttachmentDirect, applyColour } from './slots.ts';
import { additiveOf, alphaOf, mixOf } from './timing.ts';

export function applyTracks(tracks: readonly (Entry | null)[], doc: CompiledDocument, plant: TracksPlant, pose: Pose): number {
  let base = 0;
  for (const key of Object.keys(tracks)) {
    const i = Number(key);
    const current = tracks[i];
    if (current === null || current.delay > 0) continue;
    // Apply mixing from entries first.
    let alpha = alphaOf(plant, current);
    if (current.mixingFrom !== null) alpha *= applyMixingFrom(doc, plant, current, pose, i);
    else if (current.trackTime >= current.trackEnd && current.next === null) alpha = 0;
    // Apply the current entry.
    const animationLast = current.animationLast;
    const animationTime = animationTimeOf(current);
    const timelines = current.anim.timelines;
    const count = timelines.length;
    if (i === 0 && alpha === 1) {
      // Track 0 at full weight poses from the setup pose and adds nothing, additive or not — the runtime passes `add` false here.
      for (const tl of timelines) {
        if (tl.type === 'attachment') applyAttachment(doc, plant, pose, tl, animationTime, SETUP, true);
        else applyTimeline(doc, plant, pose, tl, animationLast, animationTime, true, 1, SETUP, false, false);
      }
    } else {
      const modes = current.timelineMode;
      // `alphaAttachmentThreshold` is 0: an entry keeps its attachments at any alpha, 0 included.
      const retain = plant.attachmentsBelowHalfAlpha === true ? alpha >= 0.5 : alpha >= 0;
      const add = additiveOf(plant, current);
      // `shortestRotation = add || …`: an additive entry's rotations go through the timeline itself, never the remembered direction.
      const shortest = add && plant.additiveRotateRemembered !== true;
      const firstFrame = !shortest && current.timelinesRotation.length !== count << 1;
      if (firstFrame) current.timelinesRotation.length = count << 1;
      timelines.forEach((tl, ii) => {
        const from = fromOf(plant, modes[ii] & MODE, i);
        if (!shortest && tl.type === 'bone' && tl.kind === 'rotate') applyRotate(doc, plant, pose, tl, animationTime, alpha, from, current.timelinesRotation, ii << 1, firstFrame);
        else if (tl.type === 'attachment') {
          if (add && plant.additiveAttachmentsDirect === true) applyAttachmentDirect(doc, plant, pose, tl, animationTime, from, false);
          else applyAttachment(doc, plant, pose, tl, animationTime, from, retain);
        } else applyTimeline(doc, plant, pose, tl, animationLast, animationTime, true, alpha, from, false, add);
      });
    }
    if (i === 0) base = animationTime;
    current.nextAnimationLast = animationTime;
    current.nextTrackLast = current.trackTime;
  }
  // Set slot attachments to the setup pose if they were set temporarily to apply deform timelines.
  pose.slots.forEach((s, k) => {
    if (s.attachmentState === ATTACH_SETUP) pose.setAttachment(k, doc.slots[k].setup);
  });
  return base;
}

/** Where a timeline mixes from — `CURRENT` read as `SETUP` above track 0 under the plant. */
function fromOf(plant: TracksPlant, from: number, track: number): number {
  return plant.higherTracksFromSetup === true && track > 0 && from === CURRENT ? SETUP : from;
}

function applyMixingFrom(doc: CompiledDocument, plant: TracksPlant, to: Entry, pose: Pose, track: number): number {
  const from = to.mixingFrom as Entry;
  const fromMix = from.mixingFrom !== null ? applyMixingFrom(doc, plant, from, pose, track) : 1;
  const mix = mixOf(plant, to);
  const a = alphaOf(plant, from) * fromMix;
  const keep = 1 - mix * (plant.holdIgnoresEntryAlpha === true ? 1 : alphaOf(plant, to));
  const alphaMix = a * (1 - mix);
  const alphaHold = keep > 0 ? alphaMix / keep : a;
  const timelines = from.anim.timelines;
  const count = timelines.length;
  const modes = from.timelineMode;
  const holdMix = from.timelineHoldMix;
  const add = additiveOf(plant, from);
  const shortest = add && plant.additiveRotateRemembered !== true;
  const firstFrame = !shortest && from.timelinesRotation.length !== count << 1;
  if (firstFrame) from.timelinesRotation.length = count << 1;
  const animationLast = from.animationLast;
  const animationTime = animationTimeOf(from);
  const fire = plant.eventsUntilHalfMix === true && mix < 0.5;
  from.totalAlpha = 0;
  timelines.forEach((tl, i) => {
    const mode = modes[i];
    const mixFrom = fromOf(plant, mode & MODE, track);
    let alpha: number;
    if ((mode & HOLD) !== 0 && plant.holdFaded !== true) {
      const h = holdMix[i];
      alpha = h === null || h === undefined ? alphaHold : alphaHold * (1 - mixOf(plant, h));
    } else alpha = alphaMix;
    from.totalAlpha += alpha;
    if (!shortest && tl.type === 'bone' && tl.kind === 'rotate') applyRotate(doc, plant, pose, tl, animationTime, alpha, mixFrom, from.timelinesRotation, i << 1, firstFrame);
    else if (tl.type === 'attachment') {
      // `mixAttachmentThreshold` is 0: an entry mixing out never keeps an attachment, whatever its alpha.
      if (add && plant.additiveAttachmentsDirect === true) applyAttachmentDirect(doc, plant, pose, tl, animationTime, mixFrom, true);
      else applyAttachment(doc, plant, pose, tl, animationTime, mixFrom, false);
    }
    // An entry mixing out fires no event: `eventThreshold` is 0 and its events are applied only while the mix is below it.
    // An additive one mixing out adds at the faded alpha — its additive timelines are never held (`computeHold`).
    else applyTimeline(doc, plant, pose, tl, animationLast, animationTime, fire, alpha, mixFrom, true, add);
  });
  from.nextAnimationLast = animationTime;
  from.nextTrackLast = from.trackTime;
  return mix;
}

// -------------------------------------------------------------------------
// the timelines' `apply`
// -------------------------------------------------------------------------

/** `Timeline.apply` for every timeline but an attachment's and a rotation mixed below full weight; `add` is the entry's, read only by the timelines the runtime adds (`addable`). */
function applyTimeline(doc: CompiledDocument, plant: TracksPlant, pose: Pose, tl: MixTimeline, lastTime: number, time: number, fire: boolean, alpha: number, from: number, out: boolean, add: boolean): void {
  switch (tl.type) {
    case 'bone': return applyBone(doc, plant, pose, tl, time, alpha, from, out, add);
    case 'colour': return applyColour(doc, plant, pose, tl, time, alpha, from);
    case 'deform': return applyDeform(plant, pose, tl, time, alpha, from, add);
    case 'events':
      if (fire) pose.events.push(...eventsFired(tl.keys, lastTime, time, rawNumber, time < lastTime));
      return;
    case 'attachment': return;
  }
}
