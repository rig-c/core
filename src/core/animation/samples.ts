import { type CoreEventRow, eventsFired } from '../events.ts';
import { type CoreBoneRow, type CoreSlotRow, type CompiledDocument, activeBones, constraintRecords, shownAttachment, gridRound, type CoreAnimation, sourceOfDoc, drawWalkOf, slidersKeyingWhy } from '../index.ts';
import { type CoreAttachmentRow, type CoreClipRow, poseGeometry } from '../vertices.ts';
import type { CoreClippedRow } from '../clipping.ts';
import type { TimelinePlant } from './curves.ts';
import { previousPassSlotBones, applyConstraints, solverRules, constraintsAbsentWhy, pathAnimationsWhy } from '../constraints.ts';
import { worldTransforms, type CoreWorld } from '../world.ts';
import { steppedPreviousPassWhy, freshStepContext, stepSchedule } from '../constraints_physics.ts';
import type { SliderApplication } from '../constraints_slider.ts';
import { type PosedStep, posedBoneStep, stepRows, posedBoneWorld } from './world.ts';
import { posedSlots } from './locals.ts';
import { drawOrderAt } from '../draw_order.ts';
import { attachmentStates } from '../deform.ts';

// ---------------------------------------------------------------------------
// the samples
// ---------------------------------------------------------------------------

/** The oracle's phases, as `tools/pose_oracle.ts` names them. */
export type SamplePhase = 'grid' | 'off' | 'irr' | 'dense';

/** `1 − 1/φ`, the tool's irrational offset, to the nine places it writes. */
export const IRR_OFFSET = 0.381966011;

/**
 * Sample `i` of `n` over duration `d` under `phase` — the tool's formula
 * (`tools/pose_oracle.ts`, *Sample times*), held here so the two dumpers
 * sample at one set of times: `grid` `d·i/(n−1)` (`0` when `n` is 1), `off`
 * `d·(i+0.5)/n`, `irr` and `dense` `d·(i+IRR_OFFSET)/n`.
 */
export function sampleTime(phase: SamplePhase, d: number, i: number, n: number): number {
  if (phase === 'off') return (d * (i + 0.5)) / n;
  if (phase === 'irr' || phase === 'dense') return (d * (i + IRR_OFFSET)) / n;
  return n === 1 ? 0 : (d * i) / (n - 1);
}

/** One posed sample: the time and the blocks this construct produces (`null` where it leaves one out). */
export interface CoreSample {
  t: number | null;
  events: CoreEventRow[] | null;
  bones: CoreBoneRow[] | null;
  slots: CoreSlotRow[] | null;
  drawOrder: string[] | null;
  attachments: CoreAttachmentRow[] | null;
  clips: CoreClipRow[] | null;
  /** The triangles drawn under a clip (issue #964, `../clipping.ts`). */
  clipped: CoreClippedRow[] | null;
}

export interface CoreAnimationPose {
  name: string;
  duration: number | null;
  samples: CoreSample[];
}


/** Why the animation slots are left out because a slider poses them and the bones are absent, or null. */
function slidersWhy(doc: CompiledDocument): string | null {
  const keyed = doc.constraints.flatMap((c) => {
    if (c.kind !== 'slider') return [];
    const slots = doc.animations.find((a) => a.name === c.animation)?.slots ?? [];
    return slots.length === 0 ? [] : [`slider "${c.name}" applies animation "${c.animation}", which keys slot(s) ${slots.map((x) => `"${x}"`).join(', ')}`];
  });
  return keyed.length === 0 ? null : `${keyed.join('; ')} — the oracle applies sliders after every animation, and a slider poses the slots its animation keys at a time read off the bones, which are absent`;
}

/**
 * Why the samples' bones are left out although each was posed, or null: a
 * path constraint whose offset reads its slot bone from the previous pass
 * (`previousPassSlotBones`) is posed with the setup pose's reading of it,
 * which is the runtime's exactly when that bone's world keeps the sign of
 * its determinant — its reflection — at the setup pose and at every sample;
 * the oracle's previous pass is the sample before, in its own order of
 * animations, which the model does not hold.
 */
function previousPassWhy(doc: CompiledDocument, animations: readonly CoreAnimationPose[], plant: TimelinePlant): string | null {
  const active = activeBones(doc);
  const reads = previousPassSlotBones(doc, active);
  if (reads.length === 0) return null;
  const records = constraintRecords(doc);
  const setup = applyConstraints(doc.bones, (plant.evaluate ?? worldTransforms)(doc.bones, active), active, plant.constraints ? plant.constraints(records) : records, null, undefined, undefined, undefined, solverRules(plant.solver));
  const bad: string[] = [];
  for (const { constraint, bone } of reads) {
    const w = setup.get(bone);
    const sign = w === undefined ? 0 : Math.sign(w.a * w.d - w.b * w.c);
    const flips = animations.flatMap((a) => a.samples.filter((x) => {
      const row = x.bones?.find((r) => r[0] === bone);
      if (row === undefined || row[3] === null || row[4] === null || row[5] === null || row[6] === null) return true;
      const det = row[3] * row[6] - row[4] * row[5];
      return Math.abs(det) < 1e-6 || Math.sign(det) !== sign;
    }).map((x) => `${a.name}@${x.t}`));
    if (sign === 0 || flips.length > 0) bad.push(`path constraint "${constraint}" reads slot bone "${bone}" from the previous pose, and its reflection is not the setup's at ${flips.slice(0, 3).join(', ')}${flips.length > 3 ? ` and ${flips.length - 3} more` : ''}`);
  }
  return bad.length === 0 ? null : `${bad.join('; ')} — the runtime's previous pose is the sample before in the Spine file's order of animations, which the model does not hold`;
}

/**
 * Every animation of the document sampled as the oracle samples it: `n`
 * samples in `phase` over each animation's runtime duration, each the bone
 * rows and the slot rows at `t`, in the model's order of animations. Returns
 * the blocks left out with their reasons, `animations.bones` and
 * `animations.slots` in document order.
 */
export function poseAnimations(doc: CompiledDocument, phase: SamplePhase, n: number, plant: TimelinePlant = {}, dt?: number): { animations: CoreAnimationPose[]; absent: Array<[string, string]> } {
  let bonesReason = constraintsAbsentWhy(doc, solverRules(plant.solver)) ?? pathAnimationsWhy(doc) ?? (dt === undefined ? null : steppedPreviousPassWhy(doc));
  const slotConflicts: string[] = [];
  const attachmentWhy: string[] = [];
  const clippedWhy: string[] = [];
  const resolve = plant.shown ?? shownAttachment;
  const round = plant.round ?? gridRound;
  const animations = doc.animations.map((anim: CoreAnimation): CoreAnimationPose => {
    const d = anim.timelines.duration;
    const samples: CoreSample[] = [];
    let last = -1;
    // Under `--physics step` (issue #956): one walk per animation — reset at 0, then the oracle's schedule, each sample posed off its last step (`../constraints_physics.ts`).
    const walk = dt === undefined || bonesReason !== null ? null : { ctx: freshStepContext(plant.physicsStep), now: 0, schedule: stepSchedule(phase, d, n, dt), sliders: [] as SliderApplication[], posed: null as PosedStep | null };
    if (walk !== null) {
      walk.posed = posedBoneStep(doc, anim.timelines, 0, plant, anim.constraints, walk.sliders, { ctx: walk.ctx, before: 0 });
      walk.ctx.phase = 'update';
    }
    for (let i = 0; i < n; i++) {
      const t = sampleTime(phase, d, i, n);
      let sliders: SliderApplication[] = [];
      let posed: { rows: CoreBoneRow[]; world: Map<string, CoreWorld> } | null = null;
      if (walk !== null) {
        for (const s of walk.schedule[i]) {
          const before = walk.ctx.time;
          walk.ctx.time += s - walk.now;
          walk.sliders = [];
          walk.posed = posedBoneStep(doc, anim.timelines, s, plant, anim.constraints, walk.sliders, { ctx: walk.ctx, before });
          walk.now = s;
        }
        sliders = walk.sliders;
        posed = walk.posed === null ? null : { rows: stepRows(walk.posed), world: walk.posed.world };
      } else posed = bonesReason === null ? posedBoneWorld(doc, anim.timelines, t, plant, anim.constraints, sliders) : null;
      const placeholders = new Map<string, string | null>();
      const slots = posedSlots(doc, anim.timelines, t, plant, sliders, placeholders);
      for (const c of slots.conflicts) if (!slotConflicts.includes(`${c} at animation "${anim.name}"`)) slotConflicts.push(`${c} at animation "${anim.name}"`);
      // The draw order: the sample's key, or the setup order before it, then each slider's key (`../draw_order.ts`).
      const evalOrder = plant.drawOrder ?? drawOrderAt;
      let order = evalOrder(doc.slots.length, anim.timelines.drawOrder, t) ?? doc.slots.map((_s, k) => k);
      for (const app of sliders) order = evalOrder(doc.slots.length, app.timelines.drawOrder, app.at) ?? order;
      const drawOrder = order.map((k) => doc.slots[k].name);
      // The attachments and clips, in the draw order, with the deform and sequence timelines' state (`../deform.ts`).
      let attachments: CoreAttachmentRow[] | null = null;
      let clips: CoreClipRow[] | null = null;
      let clipped: CoreClippedRow[] | null = null;
      if (posed !== null) {
        const states = attachmentStates(doc, resolve, placeholders, { timelines: anim.timelines, t }, sliders, plant);
        for (const w of states.why) if (!attachmentWhy.includes(w)) attachmentWhy.push(w);
        const rank = new Map(order.map((k, r) => [doc.slots[k].name, r]));
        const shown = [...states.shown].sort((a, b) => (rank.get(a.slot) ?? 0) - (rank.get(b.slot) ?? 0));
        const geometry = poseGeometry(shown, posed.world, sourceOfDoc(doc), round, { region: plant.region, vertices: plant.vertices }, drawWalkOf(doc, drawOrder, plant));
        if (geometry.attachmentsWhy !== null && !attachmentWhy.includes(geometry.attachmentsWhy)) attachmentWhy.push(geometry.attachmentsWhy);
        attachments = geometry.attachments;
        clips = geometry.clips;
        clipped = geometry.clipped;
        if (geometry.clippedWhy !== null && geometry.attachmentsWhy === null && !clippedWhy.includes(geometry.clippedWhy)) clippedWhy.push(geometry.clippedWhy);
      }
      const events = (plant.events ?? eventsFired)(anim.timelines.events, last, t, round);
      last = t;
      samples.push({ t: round(t), events, bones: posed === null ? null : posed.rows, slots: slots.rows, drawOrder, attachments, clips, clipped });
    }
    return { name: anim.name, duration: round(d), samples };
  });
  if (bonesReason === null && dt === undefined) bonesReason = previousPassWhy(doc, animations, plant);
  if (bonesReason !== null) for (const a of animations) for (const s of a.samples) s.bones = null;
  const slotsReason = (bonesReason === null ? null : slidersWhy(doc)) ?? (slotConflicts.length === 0
    ? null
    : `${slotConflicts.slice(0, 5).join('; ')}${slotConflicts.length > 5 ? `; and ${slotConflicts.length - 5} more` : ''} — under --skin all the LAST of them in the Spine file's skin order wins, and that order is the emitter's, not the model's`);
  if (slotsReason !== null) for (const a of animations) for (const s of a.samples) s.slots = null;
  const orderReason = bonesReason === null ? null : slidersKeyingWhy(doc, 'drawOrder');
  if (orderReason !== null) for (const a of animations) for (const s of a.samples) s.drawOrder = null;
  // Every vertex goes through a bone's world matrix and follows what the slot shows, so the attachments and clips need both blocks.
  const upstream = [bonesReason === null ? null : `animations.bones is absent (${bonesReason}), and every vertex goes through a bone's world matrix`, slotsReason === null ? null : 'animations.slots is absent, so what a slot shows is not posed'].filter((x): x is string => x !== null);
  const clipsReason = upstream.length > 0 ? upstream.join('; ') : attachmentWhy.some((w) => !w.includes('(atlas: null)')) ? attachmentWhy.filter((w) => !w.includes('(atlas: null)')).join('; ') : null;
  const attachmentsReason = clipsReason ?? (attachmentWhy.length === 0 ? null : attachmentWhy.join('; '));
  if (attachmentsReason !== null) for (const a of animations) for (const s of a.samples) s.attachments = null;
  if (clipsReason !== null) for (const a of animations) for (const s of a.samples) s.clips = null;
  // The clipped triangles follow the attachments and the clips, and are left out where a clip starts over a polygon the core does not clip against (`../clipping.ts`).
  const clippedReason = attachmentsReason ?? orderReason ?? (clippedWhy.length === 0 ? null : clippedWhy.join('; '));
  if (clippedReason !== null) for (const a of animations) for (const s of a.samples) s.clipped = null;
  const absent: Array<[string, string]> = [];
  if (bonesReason !== null) absent.push(['animations.bones', bonesReason]);
  if (slotsReason !== null) absent.push(['animations.slots', slotsReason]);
  if (orderReason !== null) absent.push(['animations.drawOrder', orderReason]);
  if (attachmentsReason !== null) absent.push(['animations.attachments', attachmentsReason]);
  if (clipsReason !== null) absent.push(['animations.clips', clipsReason]);
  if (clippedReason !== null) absent.push(['animations.clipped', clippedReason]);
  return { animations, absent };
}
