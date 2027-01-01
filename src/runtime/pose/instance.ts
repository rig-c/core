/**
 * The runtime poser's per-instance half (issue #1591, stage 9): one
 * `RuntimePose` per skeleton on screen, every buffer allocated when it is
 * made and overwritten in place on every pose, so that posing a frame
 * allocates nothing.
 *
 * ## What a pose is
 *
 * The oracle's sample, as `src/core/animation.ts` poses it (`poseAnimations`):
 * every pose is posed from the setup pose — the bones' setup local values,
 * then the animation's bone timelines at `t` at full weight, then the world
 * transforms parents first, then the draw order and each slot's light and dark
 * colour, attachment and own deform timelines, then the ik, transform, path,
 * physics and slider constraints in the document's order with their timelines'
 * values at `t`, each followed by the bones below what it moved posed again,
 * then the sliders' draw-order, slot and deform timelines; then, when asked,
 * every shown attachment's world vertices. Nothing of one unstepped pose
 * survives but key cursors. A stepped pose also keeps its physics clock,
 * offsets, velocities and lags; sliders select values within this pose rather
 * than advancing an independent track.
 *
 * ## The arithmetic is the oracle's
 *
 * Every formula below is the one the named function of `src/core/` computes,
 * in its order of operations, on the same doubles: a bone's frame and its
 * five inherit modes (`world.ts`), the timelines (`animation.ts`), the one-
 * and two-bone ik, the world-space transform, the path constraint (`constraints_path.ts`),
 * the read-back of a moved bone's local values and the update order (`constraints.ts`),
 * a region's corners and a mesh's vertices (`vertices.ts`). Each of those orders was fixed
 * there by measurement against spine-core 4.3.13 to the last bit; the runtime
 * does not re-measure them, it is held to the oracle at tolerance 0
 * (`tools/core_gate.ts`, *The runtime poser*), so an order changed here is a
 * difference there.
 *
 * ⚠️ The exactness hazards, each kept as the oracle has it: the setup value
 * plus 0 before a timeline's first key (which turns a `-0` setup into `0`);
 * a keyed ik, transform or path value reaching the pose through the setup blend
 * `setup + (value − setup)·1`; `Math.PI` for a folded uniform two-bone ik and
 * the runtime's 3.1415927 everywhere else; the `(−180, 180]` wrap; a mix of
 * exactly 0 touching nothing; an inactive bone posed as zeros by the
 * hierarchy and never posed again by a constraint, nor the bones below it.
 */

import type { CorePhysicsRecord } from '../../core/constraints_physics.ts';
import { RuntimeDrawClipper } from '../clip_draw.ts';
import { freshPhysicsState, resetPhysicsState, type PhysicsState } from '../physics.ts';
import { LOCALS, RuntimeInputError, WORLDS, type RuntimeAnimation, type RuntimeEvent, type RuntimeModel } from '../model.ts';
import { poseConstraintPass, type ConstraintFrame } from './instance-constraints.ts';
import {
  advanceTrackTime, checkApplyInputs, checkResetTarget, checkRestoreTimes, checkStepClock, checkStepDelta, poseClock,
} from './instance-input.ts';
import { poseSliderAttachments } from './instance-slots.ts';
import type { PathScratch } from './path-constraint.ts';
import {
  advancedPhysicsTime, checkPhysicsPhase, checkPhysicsScope, physicsTimelines, resetPhysicsValues,
  rotatePhysics, setPhysicsEnvironment, translatePhysics,
} from './physics-state.ts';
import { deformValues, slotValues } from './slots.ts';
import { collectEvents, poseBoneTimelines } from './timelines.ts';
import { computeVertices } from './vertices.ts';
import { createHierarchyTrig, poseHierarchy } from './world.ts';

/** A caller-supplied physics clock; animation/track time still uses dt itself. */
export interface RuntimePoseOptions { readonly clock?: (dt: number) => number }
export type RuntimePhysicsPhase = 'none' | 'reset' | 'update';

/** One skeleton's pose, every value in place. Read `world`, `light`, `dark`, `shown`, `drawOrder` and `vertices` after a pose. */
export class RuntimePose {
  readonly model: RuntimeModel;
  /** Every bone's local values, `LOCALS` per bone (`L_*`). */
  readonly locals: Float64Array;
  /** Every bone's world transform, `WORLDS` per bone (`W_*`). */
  readonly world: Float64Array;
  /** Every slot's light colour, four per slot. */
  readonly light: Float64Array;
  /** Every slot's dark colour, three per slot (`r2`, `g2`, `b2`), or zeros when `model.slots[s].dark === null`. */
  readonly dark: Float64Array;
  /** What every slot shows: an index into `model.attachments`, or −1 for nothing. */
  readonly shown: Int32Array;
  /** The slot indices in the live frame's draw order (`0 .. model.slots.length - 1`), updated in place. */
  readonly drawOrder: Int32Array;
  /** Every attachment's world vertices at its `offset`, written by `computeVertices` for the attachments shown. */
  readonly vertices: Float64Array;
  /** Buffered clipping output; null when the compiled model has no clipping attachments. */
  readonly clipping: RuntimeDrawClipper | null;
  /** Held/interpolated deform values, one pair per binding when weighted. */
  declare readonly deform: Float64Array;
  private readonly deformBuffer: Float64Array;
  private deformExposed: boolean;
  private deformWritten: boolean;
  private deformReset: boolean;
  private readonly deformed: Uint8Array;
  private readonly previousShown: Int32Array;
  private hasAttachmentTimeline: boolean;
  /** The running sum of `step`'s steps, and the animation time the last pose was posed at. */
  trackTime = 0;
  time = 0;

  private readonly fired: RuntimeEvent[] = [];
  /** Borrowed immutable event records, in delivery order, until the next apply/step. */
  get events(): readonly RuntimeEvent[] { return this.fired; }
  private eventTime = -1;

  private current: RuntimeAnimation | null = null;
  private readonly cursors: Int32Array;
  // Keep the pose's own keys stable through construction and first use.
  readonly #hierarchyTrig: Float64Array;
  // The constraints' values as posed: an ik's mix, softness and flags, a transform's six mixes, a path's position, spacing and three mixes.
  private readonly ikMix: Float64Array;
  private readonly ikSoftness: Float64Array;
  private readonly ikFlags: Uint8Array;
  private readonly mixes: Float64Array;
  private readonly pathValues: Float64Array;
  private readonly pathSlotSign: Int8Array;
  private readonly pathSpaces: Float64Array;
  private readonly pathLengths: Float64Array;
  private readonly pathPositions: Float64Array;
  private readonly pathWorldPts: Float64Array;
  private readonly pathChain: Float64Array;
  private readonly pathCurveEnds: Float64Array;
  private readonly pathSegmentEnds = new Float64Array(10);
  // The update order's scratch: the bones a constraint changed and moved in world space, in order (repeats kept, as the oracle keeps them), and per-bone marks.
  private readonly changed: Int32Array;
  private readonly inWorld: Int32Array;
  private readonly changedMark: Uint8Array;
  private readonly inWorldMark: Uint8Array;
  private readonly below: Uint8Array;
  readonly #allActive: boolean;
  private readonly visit: Uint8Array;
  private readonly w = new Float64Array(WORLDS);

  /** Sum of caller-supplied physics deltas, independent of animation time. */
  physicsTime = 0;
  private physicsLast = -1;
  private physicsPhase: RuntimePhysicsPhase = 'none';
  private physicsReady = false;
  private readonly hasPhysics: boolean;
  private readonly physicsStates: PhysicsState[];
  private readonly physicsRecords: Array<CorePhysicsRecord | null>;
  private readonly physicsScope: Uint8Array;
  private readonly environment = new Float64Array([1, 0, 0, 1]);
  private readonly sliderTime: Float64Array;
  private readonly sliderMix: Float64Array;
  private readonly sliderAt: Float64Array;
  private readonly clock: ((dt: number) => number) | undefined;

  readonly #pathScratch: PathScratch;
  readonly #constraintFrame: ConstraintFrame;
  readonly #physicsMovement: Float64Array;
  readonly #prepareDeform = (write: boolean): void => {
    this.resetDeform();
    if (write) this.deformWritten = true;
  };

  static {
    Object.defineProperty(RuntimePose.prototype, 'deform', {
      configurable: true,
      get(this: RuntimePose): Float64Array {
        this.deformExposed = true;
        return this.deformBuffer;
      },
    });
  }

  constructor(model: RuntimeModel, options: RuntimePoseOptions = {}) {
    this.model = model;
    this.clipping = model.attachments.some(at => at.clip !== undefined) ? new RuntimeDrawClipper(model) : null;
    this.clock = poseClock(options);
    this.hasPhysics = model.constraints.some(c => c.kind === 'physics');
    this.physicsStates = model.constraints.map(() => freshPhysicsState());
    this.physicsRecords = model.constraints.map(c => c.kind === 'physics' ? { ...c.setup } : null);
    this.sliderTime = new Float64Array(model.constraints.length);
    this.sliderMix = new Float64Array(model.constraints.length);
    this.sliderAt = new Float64Array(model.constraints.length);
    const nb = model.boneNames.length;
    const ns = model.slots.length;
    const nc = model.constraints.length;
    this.physicsScope = new Uint8Array(nc);
    this.#physicsMovement = new Float64Array(this.hasPhysics ? nc * 4 : 0);
    this.locals = new Float64Array(nb * LOCALS);
    this.world = new Float64Array(nb * WORLDS);
    this.#hierarchyTrig = createHierarchyTrig(nb);
    this.light = new Float64Array(ns * 4);
    this.dark = new Float64Array(ns * 3);
    this.shown = new Int32Array(ns);
    this.previousShown = new Int32Array(ns);
    this.hasAttachmentTimeline = false;
    this.drawOrder = new Int32Array(ns);
    for (let s = 0; s < ns; s++) this.drawOrder[s] = s;
    this.vertices = new Float64Array(model.vertexCount);
    this.deformBuffer = new Float64Array(model.deformCount);
    this.deformExposed = false;
    this.deformWritten = false;
    this.deformReset = false;
    this.deformed = new Uint8Array(model.attachments.length);
    this.cursors = new Int32Array(Math.max(1, model.cursors)).fill(-1);
    this.ikMix = new Float64Array(nc);
    this.ikSoftness = new Float64Array(nc);
    this.ikFlags = new Uint8Array(nc);
    this.mixes = new Float64Array(nc * 6);
    this.pathValues = new Float64Array(nc * 5);
    this.pathSlotSign = new Int8Array(nc);
    const ms = model.maxPathSpaces;
    const mv = model.maxPathVertices;
    this.pathSpaces = new Float64Array(ms);
    this.pathLengths = new Float64Array(ms);
    this.pathPositions = new Float64Array(ms > 0 ? ms * 3 + 2 : 0);
    this.pathWorldPts = new Float64Array(mv);
    this.pathChain = new Float64Array(mv > 0 ? mv + 4 : 0);
    this.pathCurveEnds = new Float64Array(mv > 0 ? Math.ceil(mv / 6) + 1 : 0);
    this.#pathScratch = {
      spaces: this.pathSpaces,
      lengths: this.pathLengths,
      positions: this.pathPositions,
      worldPoints: this.pathWorldPts,
      chain: this.pathChain,
      curveEnds: this.pathCurveEnds,
      segmentEnds: this.pathSegmentEnds,
    };
    // Sized by the longest target list (`RuntimeModel.scratch`): a transform may name one bone several times, and every entry is applied and reposed.
    this.changed = new Int32Array(model.scratch);
    this.inWorld = new Int32Array(model.scratch);
    this.changedMark = new Uint8Array(nb);
    this.inWorldMark = new Uint8Array(nb);
    this.below = new Uint8Array(nb);
    this.#allActive = model.active.every(flag => flag === 1);
    this.visit = new Uint8Array(nb);
    this.#constraintFrame = {
      world: this.world,
      locals: this.locals,
      cursors: this.cursors,
      ikMix: this.ikMix,
      ikSoftness: this.ikSoftness,
      ikFlags: this.ikFlags,
      mixes: this.mixes,
      sliderTime: this.sliderTime,
      sliderMix: this.sliderMix,
      sliderAt: this.sliderAt,
      pathValues: this.pathValues,
      pathSlotSign: this.pathSlotSign,
      pathScratch: this.#pathScratch,
      deform: this.deformBuffer,
      deformed: this.deformed,
      transformWorld: this.w,
      changed: this.changed,
      inWorld: this.inWorld,
      changedMark: this.changedMark,
      inWorldMark: this.inWorldMark,
      below: this.below,
      allActive: this.#allActive,
      visit: this.visit,
      physicsRecords: this.physicsRecords,
      physicsStates: this.physicsStates,
      environment: this.environment,
    };
  }

  /** The animation this pose plays (a covered one: `model.animation` throws a `RuntimeRefusal` for a refused one), from track time 0. */
  setAnimation(name: string): void {
    this.current = this.model.animation(name);
    this.hasAttachmentTimeline = this.current.slots.some(tl => tl.attachments !== null);
    this.physicsTime = 0;
    this.physicsLast = -1;
    this.physicsReady = false;
    for (let k = 0; k < this.physicsStates.length; k++) resetPhysicsState(this.physicsStates[k], 0);
    this.cursors.fill(-1);
    this.trackTime = 0;
    this.time = 0;
    this.eventTime = -1;
    this.fired.length = 0;
  }

  /**
   * Restore one animation's two clocks without delivering keys already passed.
   * A skin/view replacement uses the old pose's trackTime and wrapped time.
   * Unlike setAnimation + apply, restoration never replays the initial interval.
   */
  restore(name: string, trackTime: number, animationTime: number): void {
    checkRestoreTimes(trackTime, animationTime);
    this.setAnimation(name);
    this.trackTime = trackTime;
    if (!this.model.restoreEventsFromStart) this.eventTime = animationTime;
    this.apply(animationTime);
  }

  /** The setup pose: every constraint applied with its own values, every slot as it is set up. */
  setupPose(physics: RuntimePhysicsPhase = 'none'): void {
    checkPhysicsPhase('setupPose', physics);
    this.physicsPhase = physics;
    this.current = null;
    this.time = 0;
    this.eventTime = -1;
    this.fired.length = 0;
    this.physicsValues(null, 0, false);
    this.locals.set(this.model.setup);
    this.hierarchy();
    this.poseAttachments(null, 0);
    this.poseConstraints(null, 0);
  }

  /** The animation posed at its time `t`, from the setup pose (the header). */
  apply(t: number, physics: RuntimePhysicsPhase = 'none', delta = 0): void {
    const anim = this.current;
    if (anim === null) throw new RuntimeInputError('apply: no animation is set (setAnimation first)');
    checkApplyInputs(t, delta, physics);
    const updatesPhysics = physics !== 'none';
    const nextPhysicsTime = updatesPhysics ? advancedPhysicsTime('apply', this.physicsTime, delta) : this.physicsTime;
    this.physicsPhase = physics;
    // Reset keys see the old clock. The skeleton moves by delta only after application.
    this.physicsValues(anim, t, updatesPhysics);
    if (updatesPhysics) {
      this.physicsTime = nextPhysicsTime;
      this.physicsReady = true;
    }
    collectEvents(this.fired, anim, this.eventTime, t, this.model.eventWrapOffByOne);
    this.eventTime = t;
    this.time = t;
    poseBoneTimelines(this.locals, this.model.setup, this.cursors, anim, t);
    this.hierarchy();
    this.poseAttachments(anim, t);
    this.poseConstraints(anim, t);
  }

  /** One step of a looping track: the track time moved by `dt`, the animation posed at it wrapped by the duration (`loopedTime` in src/core/raw.ts). */
  step(dt: number): void {
    const anim = this.current;
    if (anim === null) throw new RuntimeInputError('step: no animation is set (setAnimation first)');
    checkStepDelta(dt);
    const moved = this.clock === undefined ? dt : this.clock(dt);
    checkStepClock(moved);
    const trackTime = advanceTrackTime(this.trackTime, dt);
    advancedPhysicsTime('step', this.physicsTime, moved);
    if (!this.physicsReady && this.hasPhysics) {
      // Only a valid step can reset physics. Preserve its event interval.
      const lastEventTime = this.eventTime;
      this.apply(this.time, 'reset', 0);
      this.eventTime = lastEventTime;
    }
    this.trackTime = trackTime;
    this.apply(anim.duration === 0 ? 0 : trackTime % anim.duration, 'update', moved);
  }

  /** Every bone's world transform from its locals, parents first (`worldTransforms`): an inactive bone as zeros. */
  private hierarchy(): void {
    poseHierarchy(this.model, this.world, this.locals, this.#hierarchyTrig);
  }

  private poseAttachments(anim: RuntimeAnimation | null, t: number): void {
    // A borrowed array can be written between any two frames. A slider can clear
    // an attachment's active flag while leaving the written bytes in its range.
    const needsAttachmentCheck = !this.deformExposed && !this.deformWritten;
    const previous = needsAttachmentCheck && anim !== null && this.hasAttachmentTimeline ? this.previousShown : null;
    const attachmentsChanged = slotValues(
      this.model, this.light, this.dark, this.shown, this.drawOrder, this.cursors, anim, t, needsAttachmentCheck, previous,
    );
    this.deformReset = false;
    if (!needsAttachmentCheck || attachmentsChanged) this.resetDeform();
    deformValues(this.model, this.shown, this.deformBuffer, this.deformed, this.cursors, anim, t, this.#prepareDeform);
  }

  private poseConstraints(anim: RuntimeAnimation | null, t: number): void {
    if (this.model.constraints.length === 0) return;
    poseConstraintPass(
      this.model, this.#constraintFrame, anim, t, this.time, this.physicsTime,
      this.physicsPhase !== 'none', this.physicsPhase === 'reset',
    );
    this.sliderAttachments();
  }

  /** Reset where the consumer starts: the setup pose or animation pose zero. */
  resetPhysics(at: 'setup' | 'animation' = 'animation'): void {
    checkResetTarget(at);
    if (at === 'animation' && this.current === null) {
      // Keep apply's refusal, but leave the clocks and springs intact.
      throw new RuntimeInputError('apply: no animation is set (setAnimation first)');
    }
    this.physicsTime = 0;
    this.physicsLast = -1;
    for (let k = 0; k < this.physicsStates.length; k++) resetPhysicsState(this.physicsStates[k], 0);
    if (at === 'animation') this.apply(0, 'reset', 0);
    else {
      const current = this.current;
      this.setupPose('reset');
      this.current = current;
    }
    this.physicsReady = true;
  }

  /** External motion changes the previous origin, never the authored locals. */
  physicsTranslate(x: number, y: number, scope?: readonly string[]): void {
    const selected = checkPhysicsScope(this.model.constraints, this.physicsScope, this.model.ignorePhysicsScope, scope);
    translatePhysics(this.physicsStates, this.model.constraints, this.#physicsMovement, x, y, selected);
  }

  physicsRotate(x: number, y: number, degrees: number, scope?: readonly string[]): void {
    const selected = checkPhysicsScope(this.model.constraints, this.physicsScope, this.model.ignorePhysicsScope, scope);
    rotatePhysics(this.physicsStates, this.model.constraints, this.#physicsMovement, x, y, degrees, selected);
  }

  setEnvironment(env: { readonly wind: readonly [number, number]; readonly gravity: readonly [number, number] }): void {
    setPhysicsEnvironment(this.environment, env);
  }

  /** The per-pass values start at setup, before any slider writes. */
  private physicsValues(anim: RuntimeAnimation | null, t: number, resets: boolean): void {
    if (!this.hasPhysics) return;
    resetPhysicsValues(this.model.constraints, this.physicsRecords);
    if (anim !== null) {
      physicsTimelines(
        anim.physics, this.model.constraints, this.physicsRecords, this.physicsStates, this.cursors,
        t, 1, false, true, resets ? this.physicsLast : undefined, this.physicsTime,
      );
    }
    if (resets) this.physicsLast = t;
  }

  private sliderAttachments(): void {
    poseSliderAttachments(this.model, this, this.sliderMix, this.sliderAt, this.deformBuffer, this.deformed, this.cursors, this.#prepareDeform);
  }

  /** Reset the flags and values at most once per pose, before the first write that needs it. */
  private resetDeform(): void {
    if (this.deformReset) return;
    this.deformed.fill(0);
    this.deformBuffer.fill(0);
    this.deformReset = true;
    this.deformWritten = false;
  }

  /** Recompute vertices and overwrite clipping output, without per-frame allocation.
   * Concave/inverse rows describe the core's drawn coverage, not Spine's native triangle list.
   */
  computeClipped(): void {
    this.computeVertices();
    this.clipping?.frame(this);
  }

  /** Every shown attachment's world vertices into `vertices` at its offset (`regionCorners`, `worldVertices`). */
  computeVertices(): void {
    computeVertices(this.model, this.world, this.vertices, this.shown, this.deformBuffer, this.deformed);
  }
}
