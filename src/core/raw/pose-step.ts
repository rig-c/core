import { type CompiledDocument, type CoreSlotRow, CoreInputError, shownAttachment, poseSetup } from '../index.ts';
import type { TimelinePlant, CoreAnimationTimelines } from '../animation.ts';
import type { CoreWorld } from '../world.ts';
import { freshStepContext, steppedPreviousPassWhy } from '../constraints_physics.ts';
import { constraintsAbsentWhy, pathAnimationsWhy } from '../constraints.ts';
import type { CoreEventRow } from '../events.ts';
import type { SliderApplication } from '../constraints_slider.ts';
import { type CoreDrawOrderKey, drawOrderAt } from '../draw_order.ts';
import { attachmentStates } from '../deform.ts';
import type { RawPose, RawEvent } from './types.ts';
import { RAW_MODE, type WalkMode, roundPlant, finite } from './geometry.ts';
import { RAW_SHAPE, type PoseShape } from './pose-shape.ts';

/** Check the document before either a single or a mixed track starts its clock. */
export function walkContext(doc: CompiledDocument, plant: TimelinePlant) {
  const why = constraintsAbsentWhy(doc) ?? pathAnimationsWhy(doc) ?? steppedPreviousPassWhy(doc);
  if (why !== null) throw new CoreInputError(`the raw walk leaves the bones out: ${why}`);
  return freshStepContext(plant.physicsStep);
}

/** Pose zero under a setup reset, before any animation is applied. */
export function resetSetup<P>(doc: CompiledDocument, raw: TimelinePlant, ctx: ReturnType<typeof freshStepContext>, shape: PoseShape<P>, plant: TimelinePlant, mode: WalkMode): P {
  const setup = poseSetup(doc, raw, ctx);
  const absent = setup.absent.filter(([block]) => block !== 'setup.clipped');
  if (absent.length > 0) throw new CoreInputError(`the raw walk's reset pose leaves ${absent.map(([b, w]) => `${b} out (${w})`).join('; ')}`);
  if (setup.world === null || setup.shown === null || setup.setup.slots === null || setup.setup.drawOrder === null) throw new CoreInputError('the raw walk\'s reset pose was not posed');
  ctx.phase = 'update';
  return shape.setup(doc, setup.world, setup.setup.slots, setup.setup.drawOrder, setup.shown, plant, mode);
}

/**
 * What decides one step's pose before it is assembled (issue #1336): the bone
 * world through the stepped phase, filling the sliders it applied; the slot
 * rows, filling the placeholders the timelines left; the draw-order keys and
 * the time they are read at; the deform and sequence timelines' sample, or the
 * mixed deforms in its place; the events, computed when called. A walk's step
 * reads every one off one animation at its time (`stepWalk`); the live tracks
 * off their mixed entries (`../tracks.ts`). Everything past these is one body,
 * `poseStepFrom`.
 */
export interface StepPosers {
  world: (sliders: SliderApplication[]) => Map<string, CoreWorld>;
  slots: (sliders: readonly SliderApplication[], placeholders: Map<string, string | null>) => { rows: CoreSlotRow[]; conflicts: string[] };
  drawOrder: readonly CoreDrawOrderKey[];
  at: number;
  sample: { timelines: CoreAnimationTimelines; t: number } | null;
  mixed?: ReadonlyMap<string, { deform: number[] | null; seen: readonly string[] }>;
  events: () => CoreEventRow[];
}

/**
 * One step's pose from what decided it (`StepPosers`): the bone world, the
 * physics phase moved past the reset on `first`, the slot rows, the draw
 * order (the keys' order, else the setup's, then each slider's key), the
 * attachments drawn in it, and the pose assembled in `shape` — refused by name
 * where the core leaves a block out, in that order. The one body a walk's step
 * and a live tracks' step share.
 */
export function poseStepFrom<P>(doc: CompiledDocument, plant: TimelinePlant, resolve: NonNullable<TimelinePlant['shown']>, shape: PoseShape<P>, mode: WalkMode, ctx: ReturnType<typeof freshStepContext>, first: boolean, trackTime: number, animationTime: number, posers: StepPosers): P {
  const stage = plant.stage;
  const sliders: SliderApplication[] = [];
  const world = posers.world(sliders);
  if (first) ctx.phase = 'update';
  if (stage !== undefined) stage.begin('readout');
  const placeholders = new Map<string, string | null>();
  const slots = posers.slots(sliders, placeholders);
  if (slots.conflicts.length > 0) throw new CoreInputError(`the raw walk leaves the slots out: ${slots.conflicts.join('; ')}`);
  const evalOrder = plant.drawOrder ?? drawOrderAt;
  const baseOrder = evalOrder(doc.slots.length, posers.drawOrder, posers.at) ?? doc.slots.map((_s, k) => k);
  let order = baseOrder;
  for (const app of sliders) order = evalOrder(doc.slots.length, app.timelines.drawOrder, app.at) ?? order;
  const drawOrder = order.map((k) => doc.slots[k].name);
  if (stage !== undefined) {
    stage.end('readout');
    stage.begin('timeline');
  }
  const states = attachmentStates(doc, resolve, placeholders, posers.sample, sliders, plant, posers.mixed);
  if (stage !== undefined) stage.end('timeline');
  if (states.why.length > 0) throw new CoreInputError(`the raw walk leaves the attachments out: ${states.why.join('; ')}`);
  if (stage !== undefined) stage.begin('readout');
  const rank = new Map(drawOrder.map((n, r) => [n, r]));
  const shown = [...states.shown].sort((a, b) => (rank.get(a.slot) ?? 0) - (rank.get(b.slot) ?? 0));
  if (stage !== undefined) stage.end('readout');
  const events = (): RawEvent[] => posers.events().map((e): RawEvent => [e[0], finite(e[1], 'event time'), e[2], finite(e[3], 'event float'), e[4]]);
  return shape.step(doc, { trackTime, animationTime, world, slots: slots.rows, drawOrder, shown, events }, plant, mode);
}

/**
 * The live tracks' side of the raw pose path (issue #1336, `../tracks.ts`):
 * the refusals a walk makes before its first pose, a fresh physics context,
 * the plant with the raw entry's rounding, and the two ways a pose is made —
 * the setup pose reset (`reset: 'setup'`'s pose 0) and one step from what the
 * mixed entries decided, assembled as the raw entry's pose (`RAW_SHAPE`,
 * `RAW_MODE`: a non-finite value refused, every clipped row cut).
 */
export interface RawTracksPath {
  readonly ctx: ReturnType<typeof freshStepContext>;
  /** `plant` with the raw entry's rounding. */
  readonly raw: TimelinePlant;
  setupPose(): RawPose;
  step(first: boolean, trackTime: number, animationTime: number, posers: StepPosers): RawPose;
}

/** `RawTracksPath` opened on `doc`, refused by name where a walk on it would be (`openWalk`). */
export function openRawTracksPath(doc: CompiledDocument, plant: TimelinePlant): RawTracksPath {
  const ctx = walkContext(doc, plant);
  const raw: TimelinePlant = { ...plant, ...roundPlant(RAW_MODE) };
  const resolve = plant.shown ?? shownAttachment;
  return {
    ctx,
    raw,
    setupPose: () => resetSetup(doc, raw, ctx, RAW_SHAPE, plant, RAW_MODE),
    step: (first, trackTime, animationTime, posers) => poseStepFrom(doc, plant, resolve, RAW_SHAPE, RAW_MODE, ctx, first, trackTime, animationTime, posers),
  };
}
