import type { CorePhysicsRecord } from '../../core/constraints_physics.ts';
import {
  IK_COMPRESS, IK_STRETCH, W_A, W_B, W_C, W_D, WORLDS,
  type RuntimeAnimation, type RuntimeConstraint, type RuntimeIk, type RuntimeModel, type RuntimeSlider,
} from '../model.ts';
import { stepRuntimePhysics, type PhysicsState } from '../physics.ts';
import { constraintValues } from './constraint-values.ts';
import { solveOne, solveTwo } from './ik.ts';
import { solvePath, type PathScratch } from './path-constraint.ts';
import { physicsTimelines } from './physics-state.ts';
import { repose } from './repose.ts';
import { sliderBones, sliderSampleTime } from './slider.ts';
import { solveTransform } from './transform-constraint.ts';

/** Borrowed pose buffers, bound once for the constraint pass. */
export interface ConstraintFrame {
  readonly world: Float64Array;
  readonly locals: Float64Array;
  readonly cursors: Int32Array;
  readonly ikMix: Float64Array;
  readonly ikSoftness: Float64Array;
  readonly ikFlags: Uint8Array;
  readonly mixes: Float64Array;
  readonly sliderTime: Float64Array;
  readonly sliderMix: Float64Array;
  readonly sliderAt: Float64Array;
  readonly pathValues: Float64Array;
  readonly pathSlotSign: Int8Array;
  readonly pathScratch: PathScratch;
  readonly deform: Float64Array;
  readonly deformed: Uint8Array;
  readonly transformWorld: Float64Array;
  readonly changed: Int32Array;
  readonly inWorld: Int32Array;
  readonly changedMark: Uint8Array;
  readonly inWorldMark: Uint8Array;
  readonly below: Uint8Array;
  readonly allActive: boolean;
  readonly visit: Uint8Array;
  readonly physicsRecords: Array<CorePhysicsRecord | null>;
  readonly physicsStates: PhysicsState[];
  readonly environment: Float64Array;
}

/** Pose constraint values, then solve in document order and repose each set of changed bones. */
export function poseConstraintPass(
  model: RuntimeModel, frame: ConstraintFrame, anim: RuntimeAnimation | null, t: number,
  time: number, physicsTime: number, usePhysics: boolean, resetPhysics: boolean,
): void {
  const cs = model.constraints;
  constraintValues(
    cs, frame.cursors, anim, t, frame.ikMix, frame.ikSoftness, frame.ikFlags, frame.mixes,
    frame.sliderTime, frame.sliderMix, frame.pathValues,
  );
  const hasPath = model.hasPath;
  const world = frame.world;
  for (let k = 0; k < cs.length; k++) {
    if (hasPath) snapPathSlotSigns(cs, world, frame.pathSlotSign, k, false);
    const c = cs[k];
    if (!c.applied) continue;
    if (c.kind === 'ik') applyIk(model, frame, c, k);
    else if (c.kind === 'transform') {
      const n = solveTransform(c, k, frame.mixes, frame.locals, world, frame.transformWorld, frame.changed, frame.inWorld);
      if (n > 0) reposeChanged(model, frame, n, c.localTarget ? 0 : n);
    } else if (c.kind === 'slider') applySlider(model, frame, c, k, time, physicsTime, usePhysics);
    else if (c.kind === 'path') {
      const n = solvePath(
        model, c, k, world, frame.pathValues, frame.pathSlotSign,
        frame.pathScratch, frame.deform, frame.deformed, frame.changed, frame.inWorld,
      );
      if (n > 0) reposeChanged(model, frame, n, n);
    } else if (usePhysics && !model.omitPhysics) {
      const b = c.bones[0];
      if (stepRuntimePhysics(frame.physicsRecords[k]!, frame.physicsStates[k], world, b * WORLDS, model.lengths[b], physicsTime, resetPhysics, frame.environment)) {
        frame.changed[0] = frame.inWorld[0] = b;
        reposeChanged(model, frame, 1, 1);
      }
    }
    if (hasPath) snapPathSlotSigns(cs, world, frame.pathSlotSign, k, true);
  }
}

/** Capture the orientation at the event the path's rotation offset reads. */
function snapPathSlotSigns(
  constraints: readonly RuntimeConstraint[], world: Float64Array, slotSigns: Int8Array, at: number, after: boolean,
): void {
  for (let k = 0; k < constraints.length; k++) {
    const c = constraints[k];
    if (c.kind !== 'path' || c.slotEventAt !== at || c.slotEventAfter !== after || (k === at && !after)) continue;
    const sb = c.slotBone * WORLDS;
    slotSigns[k] = world[sb + W_A] * world[sb + W_D] - world[sb + W_B] * world[sb + W_C] > 0 ? 1 : -1;
  }
}

function applyIk(model: RuntimeModel, frame: ConstraintFrame, c: RuntimeIk, k: number): void {
  const mix = frame.ikMix[k];
  if (mix === 0) return;
  const flags = frame.ikFlags[k];
  if (c.bones.length === 1) {
    solveOne(model, frame.locals, frame.world, c.bones[0], c.target, mix, (flags & IK_COMPRESS) !== 0, (flags & IK_STRETCH) !== 0, c.scaleY);
  } else if (!solveTwo(model, frame.locals, frame.world, c, mix, frame.ikSoftness[k], flags)) return;
  frame.changed[0] = c.bones[0];
  reposeChanged(model, frame, 1, 0);
}

function applySlider(
  model: RuntimeModel, frame: ConstraintFrame, c: RuntimeSlider, k: number, time: number, physicsTime: number, usePhysics: boolean,
): void {
  const alpha = frame.sliderMix[k];
  if (alpha === 0) return;
  const at = model.sliderAsTrack ? time : sliderSampleTime(c, frame.sliderTime[k], frame.world, frame.locals);
  frame.sliderAt[k] = at;
  if (usePhysics) {
    physicsTimelines(
      c.animation.physics, model.constraints, frame.physicsRecords, frame.physicsStates, frame.cursors,
      at, alpha, c.setup.additive, false, undefined, physicsTime,
    );
  }
  sliderBones(c, at, alpha, frame.locals, model.setup, frame.cursors);
  for (let q = 0; q < c.bones.length; q++) frame.changed[q] = c.bones[q];
  if (c.bones.length > 0) reposeChanged(model, frame, c.bones.length, 0);
}

function reposeChanged(model: RuntimeModel, frame: ConstraintFrame, nChanged: number, nInWorld: number): void {
  repose(
    model, frame.world, frame.locals, frame.changed, frame.inWorld,
    frame.changedMark, frame.inWorldMark, frame.below, frame.visit, frame.allActive, nChanged, nInWorld,
  );
}
