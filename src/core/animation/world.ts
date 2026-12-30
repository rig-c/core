import { type PhysicsStepContext, stepPhysicsRecords } from '../constraints_physics.ts';
import { type LocalAdjust, type LocalAdjustContext, posedBones, adjustLocals } from './locals.ts';
import { type CompiledDocument, type CoreBoneRow, constraintRecords, activeBones, CoreInputError, gridRound, shownAttachment } from '../index.ts';
import type { CoreAnimationTimelines } from './timelines.ts';
import type { TimelinePlant } from './curves.ts';
import { type CoreConstraintTimelines, posedRecords, applyConstraints, solverRules, type CoreConstraintRecord } from '../constraints.ts';
import type { SliderApplication } from '../constraints_slider.ts';
import { type CoreWorld, worldTransforms } from '../world.ts';
import type { ModelBone } from '../../model.ts';
import { timelineIdentity, deformAt, deformedVertices } from '../deform.ts';

/**
 * One step of the stepped phase, as a walk hands it to the bones: the physics
 * context and the clock before the step (`../constraints_physics.ts`), and the
 * caller's adjustment of the locals (`LocalAdjust`). The adjustment rides here
 * rather than on the plant because it is not a rule the core measured and a
 * control plants back — it is the caller's input to one walk — and because
 * the step context exists exactly where a walk is stepped: the live track's
 * every pose but a `reset: 'setup'` pose 0, which no animation is applied to.
 */
export interface PoseStep {
  ctx: PhysicsStepContext;
  before: number;
  /** Callback and its authoritative evaluation identity travel together; no inferred clock fallback. */
  adjustment?: { callback: LocalAdjust; context: LocalAdjustContext };
}

/**
 * The bone rows at `t`, in the oracle's shape and rounding. With `constraints`
 * — the animation's constraint timelines — the document's constraints are
 * applied after the timelines, posed at `t` (`../constraints.ts`, construct
 * 5; each slider's application recorded into `sliders` for its slot
 * timelines), with the setup pose standing for the
 * previous pose a path's offset may read (`previousPassWhy` holds that);
 * without, the hierarchy and the timelines alone.
 */
export function posedBoneRows(doc: CompiledDocument, timelines: CoreAnimationTimelines, t: number, plant: TimelinePlant = {}, constraints?: CoreConstraintTimelines, sliders?: SliderApplication[]): CoreBoneRow[] {
  return posedBoneWorld(doc, timelines, t, plant, constraints, sliders).rows;
}

/** `posedBoneRows`, with the world transforms the rows were read off — what the sample's attachments are posed through. */
export function posedBoneWorld(doc: CompiledDocument, timelines: CoreAnimationTimelines, t: number, plant: TimelinePlant = {}, constraints?: CoreConstraintTimelines, sliders?: SliderApplication[], step?: PoseStep): { rows: CoreBoneRow[]; world: Map<string, CoreWorld> } {
  const posed = posedBoneStep(doc, timelines, t, plant, constraints, sliders, step);
  const stage = plant.stage;
  if (stage !== undefined) stage.begin('readout');
  const rows = stepRows(posed);
  if (stage !== undefined) stage.end('readout');
  return { rows, world: posed.world };
}

/**
 * `posedBoneWorld`'s world transforms without its rows (issue #1179, the
 * second part): the same pose by the same operations in the same order, since
 * `stepRows` only reads the world once it is posed. A walk reads `world` and
 * no row, so every walk asks for this — the scan's (`scanWalkIn` in
 * `../raw.ts`, A10's), the raw entry's batch walks and the live track's step.
 * The rows were the only thing the other variant adds, and their rounding
 * (`rawNumber`, `keptNumber`) refuses nothing, so leaving them out moves no
 * number and no refusal of a walk.
 */
export function posedBoneWorldAlone(doc: CompiledDocument, timelines: CoreAnimationTimelines, t: number, plant: TimelinePlant, constraints: CoreConstraintTimelines | undefined, sliders: SliderApplication[] | undefined, step: PoseStep | undefined): Map<string, CoreWorld> {
  return posedBoneStep(doc, timelines, t, plant, constraints, sliders, step).world;
}

/**
 * One pose of the bones before its rows are read: the world transforms, and
 * what the rows are rounded from. A stepped walk reads rows only off the step
 * that lands on a sample (issue #1134: of the stepped run's poses, nine in ten
 * are steps between samples), so `stepRows` rounds them when they are read,
 * once; every bone's transform is required here, at every step.
 */
export interface PosedStep {
  bones: ModelBone[];
  world: Map<string, CoreWorld>;
  active: ReadonlySet<string>;
  round: (v: number) => number | null;
  rows?: CoreBoneRow[];
}

/** A step's bone rows, in the oracle's shape and rounding, rounded the first time they are read. */
export function stepRows(posed: PosedStep): CoreBoneRow[] {
  if (posed.rows !== undefined) return posed.rows;
  const { world, active, round } = posed;
  posed.rows = posed.bones.map((b): CoreBoneRow => {
    const w = world.get(b.name) as CoreWorld;
    return [b.name, round(w.worldX), round(w.worldY), round(w.a), round(w.b), round(w.c), round(w.d), active.has(b.name) ? 1 : 0, b.parent ?? null];
  });
  return posed.rows;
}

/** `posedBoneWorld` up to its rows, refusing a bone the evaluator gave no transform (`PosedStep`). */
export function posedBoneStep(doc: CompiledDocument, timelines: CoreAnimationTimelines, t: number, plant: TimelinePlant, constraints: CoreConstraintTimelines | undefined, sliders: SliderApplication[] | undefined, step: PoseStep | undefined): PosedStep {
  const stage = plant.stage;
  if (stage !== undefined) stage.begin('timeline');
  const bones = posedBones(doc, timelines, t, plant);
  if (stage !== undefined) stage.end('timeline');
  // One step of the stepped phase (issue #956, `../constraints_physics.ts`): the physics records posed by their timelines and stepped under the walk's context; the deformed curve a path walks as above.
  if (constraints !== undefined && step !== undefined) {
    return steppedLocals(doc, bones, plant, () => pathDeformed(doc, posedRecords(constraintRecords(doc), constraints, t), timelines, t, plant), constraints.physicsKeyed ?? [], t, sliders, step);
  }
  const active = activeBones(doc);
  // The caller's adjustment, after the timelines and before anything reads the locals (`LocalAdjust`).
  if (step?.adjustment !== undefined) {
    if (stage !== undefined) stage.begin('timeline');
    adjustLocals(doc, bones, step.adjustment.callback, step.adjustment.context);
    if (stage !== undefined) stage.end('timeline');
  }
  if (stage !== undefined) stage.begin('world');
  const initialWorld = (plant.evaluate ?? worldTransforms)(bones, active);
  if (stage !== undefined) stage.end('world');
  let world = initialWorld;
  if (constraints !== undefined) {
    if (stage !== undefined) stage.begin('constraints');
    const setupRecords = constraintRecords(doc);
    // A path walks the curve the sample's deform timelines left on its slot (`../deform.ts`); a slider's deform of a walked path leaves the bones out (`pathAnimationsWhy`).
    const records = pathDeformed(doc, posedRecords(setupRecords, constraints, t), timelines, t, plant);
    // A path constraint may read a slot bone the runtime has not yet brought up to date in this pass, as the previous pass left it (`../constraints_path.ts`, *Which slot bone*); `poseAnimations` holds that pass to the setup pose's reading.
    const previous = setupRecords.some((r) => r.kind === 'path') ? applyConstraints(doc.bones, (plant.evaluate ?? worldTransforms)(doc.bones, active), active, plant.constraints ? plant.constraints(setupRecords) : setupRecords, null, undefined, undefined, undefined, solverRules(plant.solver)) : null;
    world = applyConstraints(bones, initialWorld, active, plant.constraints ? plant.constraints(records) : records, previous, sliders, undefined, plant.readLocals === undefined ? undefined : (state) => plant.readLocals?.(state.bones, sliders ?? []), solverRules(plant.solver));
    if (stage !== undefined) stage.end('constraints');
  }
  for (const b of bones) if (world.get(b.name) === undefined) throw new CoreInputError(`the evaluator returned no transform for bone "${b.name}"`);
  return { bones, world, active, round: plant.round ?? gridRound };
}

/**
 * One step of the stepped phase from locals already posed (issue #1336): the
 * caller's adjustment (`LocalAdjust`), the world transforms, the physics
 * records posed by `records` and stepped under the walk's context, then every
 * constraint. No previous pass: under the step it is the previous step's, and
 * `poseAnimations` leaves such bones out. A single animation's walk reaches it
 * through `posedBoneStep` with the locals `posedBones` posed; the live tracks
 * (`../tracks.ts`) with the locals their mixed entries posed — one pose path
 * past the timelines for both.
 */
function steppedLocals(doc: CompiledDocument, bones: ModelBone[], plant: TimelinePlant, records: () => CoreConstraintRecord[], physicsKeyed: NonNullable<CoreConstraintTimelines['physicsKeyed']>, t: number, sliders: SliderApplication[] | undefined, step: PoseStep): PosedStep {
  const stage = plant.stage;
  const active = activeBones(doc);
  // The caller's adjustment, after the timelines and before anything reads the locals (`LocalAdjust`).
  if (step.adjustment !== undefined) {
    if (stage !== undefined) stage.begin('timeline');
    adjustLocals(doc, bones, step.adjustment.callback, step.adjustment.context);
    if (stage !== undefined) stage.end('timeline');
  }
  if (stage !== undefined) stage.begin('world');
  const initialWorld = (plant.evaluate ?? worldTransforms)(bones, active);
  if (stage !== undefined) {
    stage.end('world');
    stage.begin('constraints');
  }
  const stepped = stepPhysicsRecords(records(), physicsKeyed, t, active, step.ctx, step.before);
  const world = applyConstraints(bones, initialWorld, active, plant.constraints ? plant.constraints(stepped) : stepped, null, sliders, step.ctx, plant.readLocals === undefined ? undefined : (state) => plant.readLocals?.(state.bones, sliders ?? []), solverRules(plant.solver));
  if (stage !== undefined) stage.end('constraints');
  for (const b of bones) if (world.get(b.name) === undefined) throw new CoreInputError(`the evaluator returned no transform for bone "${b.name}"`);
  return { bones, world, active, round: plant.round ?? gridRound };
}

/**
 * `steppedLocals`' world transforms, without the oracle's rows (as
 * `posedBoneWorldAlone` poses them): the live tracks' entry to the stepped
 * phase (`../tracks.ts`). The document's constraint records as they stand —
 * the live tracks mix no constraint timeline — and no physics timeline keyed.
 */
export function steppedLocalsWorld(doc: CompiledDocument, bones: ModelBone[], plant: TimelinePlant, sliders: SliderApplication[], step: PoseStep): Map<string, CoreWorld> {
  return steppedLocals(doc, bones, plant, () => constraintRecords(doc), [], 0, sliders, step).world;
}

/** Each path record with the curve its slot shows deformed by the sample's own deform timelines at `t` (`../deform.ts`), or as it was. */
function pathDeformed(doc: CompiledDocument, records: CoreConstraintRecord[], timelines: CoreAnimationTimelines, t: number, plant: TimelinePlant): CoreConstraintRecord[] {
  if (timelines.attachments.every((a) => a.deform === null)) return records;
  return records.map((r) => {
    if (r.kind !== 'path' || r.path === null) return r;
    const slot = doc.slots.find((x) => x.name === r.slot);
    const shown = slot === undefined ? null : (plant.shown ?? shownAttachment)(doc, slot);
    if (shown === null || 'conflict' in shown) return r;
    const identity = timelineIdentity(r.slot, shown);
    const keyed = timelines.attachments.find((a) => a.deform !== null && `${a.skin}/${a.slot}/${a.attachment}` === identity);
    if (keyed === undefined || keyed.deform === null) return r;
    const d = (plant.deform ?? deformAt)(r.path.vertices, keyed.deform, t);
    return d === null ? r : { ...r, path: { ...r.path, vertices: deformedVertices(r.path.vertices, d), exact: true } };
  });
}
