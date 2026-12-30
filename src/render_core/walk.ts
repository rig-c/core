import type { TimelinePlant } from '../core/animation.ts';
import type { PhysicsStepper } from '../core/constraints_physics.ts';
import type { CompiledDocument } from '../core/index.ts';
import { PHYSICS_CLOCK_LEAD, physicsClockStep, poseRawAnimationEach, poseRawLoopEach, type RawPose, type StepEnvironment } from '../core/raw.ts';
import type { PieceArrays } from './arrays.ts';

/**
 * The raw walk the core poser steps an animation with (issue #1180):
 * `poseRawAnimationEach`, which hands each pose to `visit` as it is posed, so
 * one pose is held at a time rather than the animation's whole series. A plant
 * passes another (`RC44`).
 */
export type CoreRawWalk = (doc: CompiledDocument, animation: string, steps: readonly number[], plant: TimelinePlant, visit: (pose: RawPose, index: number) => void, environment?: StepEnvironment, loop?: boolean, clock?: (dt: number) => number) => void;

/**
 * The walk `corePoser` steps with unless a plant passes another: one pose posed, drawn and released before the next, the
 * physics clock moved by `physicsClockStep` (issue #1380), and `render --environment`'s change for each pose set before it
 * is posed (issue #1416, `StepEnvironment`). `loop` (issue #1684, `render --preroll`) walks the track looping
 * (`poseRawLoopEach`) — spine-core's poser sets the same track looping — and absent, the walk is the one it always was.
 * `clock` (issue #1687) is what each step moves the physics clock by in place of `physicsClockStep` of the step — the
 * pre-roll's walk passes one that reads its own step list (`Poser.animation`'s `clockSteps`) — and absent, the clock is
 * the render's, `physicsClockStep`.
 */
export const CORE_RAW_WALK: CoreRawWalk = (doc, animation, steps, plant, visit, environment, loop, clock = physicsClockStep) =>
  loop === true
    ? poseRawLoopEach(doc, animation, steps, plant, 'animation', visit, clock, environment)
    : poseRawAnimationEach(doc, animation, steps, plant, 'animation', visit, clock, environment);

/**
 * The physics clock a walk moves by `clockSteps` (issue #1687, `Poser.animation`): the walk asks its clock once for
 * the reset pose — a step of 0, which moves it by `physicsClockStep(0)`, nothing, as spine-core's `update(0)` at frame
 * 0 does — and then once per step in order, and step `i` moves it by `physicsClockStep(clockSteps[i])` in place of
 * `physicsClockStep` of the step's own length. One clock serves one walk: it counts the steps it was asked for.
 */
export function steppedClock(clockSteps: readonly number[]): (dt: number) => number {
  let next = -1;
  return (dt) => {
    const i = next++;
    return physicsClockStep(i < 0 ? dt : clockSteps[i]);
  };
}

/**
 * The render's physics clock (issue #1380): defined beside the walk that takes it (`../core/raw.ts`), where the mesh
 * comparison (`../meshcompare.ts`, issue #1389) reads the same clock without this module's closure.
 */
export { PHYSICS_CLOCK_LEAD, physicsClockStep };

/**
 * What a suite passes `corePoser` in place of the poser's own parts — `PieceArrays` (`RC43`), the raw walk (`RC44`), and
 * the physics step the walk runs (issue #1467: a step that does nothing has to read 0 on the render's `physics:` line).
 */
export interface CorePoserPlants {
  arrays?: () => PieceArrays;
  walk?: CoreRawWalk;
  physicsStep?: PhysicsStepper;
}
