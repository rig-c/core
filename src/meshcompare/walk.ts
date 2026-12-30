import { r6 } from '../mesh.ts';
import type { AttachmentRef, FrameRef, MotionSchedule } from '../meshquality.ts';
import { CoreInputError, readModel, underNoSkin, underSkin, type CompiledDocument } from '../core/index.ts';
import { physicsClockStep, poseRawAnimationEach, poseRawSetup, type RawPose } from '../core/raw.ts';
import { sampleTime, type TimelinePlant } from '../core/animation.ts';
import { missing, refuse } from './input.ts';
import { tableSkin } from './build.ts';

// ---------------------------------------------------------------------------
// the schedule — P10, P11
// ---------------------------------------------------------------------------

export interface Walk {
  animation: string;
  phase: 'grid' | 'irr' | null;
  /** The deltas the raw walk takes after its reset pose. */
  deltas: number[];
}

export interface Planned {
  ref: FrameRef;
  /** Index into the walks, or null for the setup pose. */
  walk: number | null;
  /** The pose of that walk the frame is (0 = the reset pose at time 0). */
  pose: number;
}

/** A time as a frame id names it: on the `r6` grid. */
const idTime = (t: number): number => r6(t);

/**
 * The frames and walks a schedule names, in walk order: `setup` first where
 * listed, then each entry's frames in the order given — a rate under each
 * phase in `phases` order, explicit times once. A rate walks
 * `count = round(duration × fps)` intervals (the render's count,
 * `sampleAnimation` in `src/render_shared.ts`): `grid` takes `count + 1`
 * samples at `sampleTime('grid', …)` — `i / fps` on a whole number of frames —
 * and `irr` takes `count` at `sampleTime('irr', …)`, each a frame interval's
 * `IRR_OFFSET` past its grid sample (`src/core/animation.ts`). Explicit times
 * have no phase: their id spells `explicit` where a phase would be.
 */
export function planSchedule(schedule: MotionSchedule, doc: CompiledDocument, physicsConstraints: number): { frames: Planned[]; walks: Walk[]; walkSteps: number[] } {
  const selection = new Set(schedule.selection);
  const physics = schedule.physics;
  if (physics.mode === 'none' && physicsConstraints > 0) {
    refuse('COMPARE_INPUT_MISSING', `schedule.physics.mode is "none" and the reference declares ${physicsConstraints} physics constraint(s); required { mode: 'step', dt, warmupSteps: 0 } — P10: mode and dt are required whenever a physics constraint is active`);
  }
  const frames: Planned[] = [];
  const walks: Walk[] = [];
  const walkSteps: number[] = [];
  const ids = new Set<string>();
  const role = (id: string): FrameRef['role'] => (id === 'setup' ? 'baseline' : selection.has(id) ? 'selection' : 'held-out');
  const add = (ref: Omit<FrameRef, 'role'>, walk: number | null, pose: number): void => {
    if (ids.has(ref.id)) refuse('COMPARE_INPUT_MISSING', `schedule.frames names the frame "${ref.id}" twice; required every frame id once (P11: a frame is named by one stable id)`);
    ids.add(ref.id);
    frames.push({ ref: { ...ref, role: role(ref.id) }, walk, pose });
  };
  const walkTo = (animation: string, phase: 'grid' | 'irr' | null, targets: Array<{ time: number; index: number }>): void => {
    const sorted = [...new Set(targets.map((t) => t.time))].sort((a, b) => a - b);
    // Absolute step times from the reset at 0: the oracle's `stepSchedule` rule under physics, one jump per frame without.
    const absolute: number[] = [];
    const poseAt = new Map<number, number>();
    let now = 0;
    for (const t of sorted) {
      if (t > now) {
        if (physics.mode === 'step') {
          const from = now;
          for (let k = 1; from + k * physics.dt < t; k++) absolute.push(from + k * physics.dt);
        }
        absolute.push(t);
        now = t;
      }
      poseAt.set(t, t === 0 ? 0 : absolute.length);
    }
    const deltas = absolute.map((s, i) => s - (i === 0 ? 0 : absolute[i - 1]));
    const w = walks.length;
    walks.push({ animation, phase, deltas });
    walkSteps.push(deltas.length);
    for (const t of targets) {
      const time = idTime(t.time);
      add({ id: `${animation}@${phase ?? 'explicit'}@${time}`, animation, phase, time, index: t.index }, w, poseAt.get(t.time) ?? 0);
    }
  };
  schedule.frames.forEach((f, i) => {
    if (f === 'setup') {
      add({ id: 'setup', animation: null, phase: null, time: null, index: null }, null, 0);
      return;
    }
    const anim = doc.animations.find((a) => a.name === f.animation);
    if (anim === undefined) missing(`schedule.frames[${i}].animation`, f.animation, `one of the reference's animations [${doc.animations.map((a) => a.name).join(', ')}]`);
    const d = anim.timelines.duration;
    if ('times' in f) {
      const late = f.times.find((t) => t > d);
      if (late !== undefined) missing(`schedule.frames[${i}].times`, late, `a time at most the animation's duration ${d} — past it the track holds, and the id would name a time that was not posed`);
      walkTo(f.animation, null, f.times.map((time, index) => ({ time, index })));
      return;
    }
    const count = Math.round(d * f.fps);
    for (const phase of schedule.phases) {
      const n = phase === 'grid' ? count + 1 : count;
      const targets: Array<{ time: number; index: number }> = [];
      for (let k = 0; k < n; k++) targets.push({ time: sampleTime(phase, d, k, n), index: k });
      if (targets.length > 0) walkTo(f.animation, phase, targets);
    }
  });
  const unscheduled = schedule.selection.filter((id) => !ids.has(id));
  if (unscheduled.length > 0) {
    refuse('COMPARE_INPUT_MISSING', `schedule.selection names ${unscheduled.map((id) => `"${id}"`).join(', ')}, which the schedule does not walk; required every selection id to be a scheduled frame's id (P11: rigc invents no split, and a selection it cannot place would be read as held out)`);
  }
  return { frames, walks, walkSteps };
}

// ---------------------------------------------------------------------------
// posing — rigc's core, the same steps for every build
// ---------------------------------------------------------------------------

/** One build posed at every planned frame: the compared attachments' world vertices (null where the slot drew something else). */
export interface Posed {
  setup: Array<number[] | null>;
  /** Per planned frame, per attachment. */
  frames: Array<Array<number[] | null>>;
  /** Each bone's setup world 2×2, by name. */
  setupBones: Map<string, [number, number, number, number]>;
}

function viewOf(doc: CompiledDocument, skin: string | null): CompiledDocument {
  return skin === null ? underNoSkin(doc) : underSkin(doc, skin);
}

/** The compared attachment's world vertices in one pose, or null when its slot shows something else or nothing. */
function drawnOf(pose: RawPose, ref: AttachmentRef): number[] | null {
  const shownRow = pose.shown.find((s) => s.slot === ref.slot);
  if (shownRow === undefined || shownRow.placeholder !== ref.attachment || shownRow.skin !== tableSkin(ref) || shownRow.geometry.kind !== 'mesh') return null;
  const row = pose.drawn.find((d) => d.slot === ref.slot);
  return row === undefined ? null : row.vertices;
}

/**
 * The walk every build of a comparison is posed on (issue #1389): `poseRawAnimationEach`, reset at the animation, the
 * physics clock moved by `physicsClockStep` of each step — the render's clock (`src/core/raw.ts`). A walk time that
 * ends on a whole number of a physics constraint's steps leaves zero time over in exact arithmetic and a few ulps
 * either side of zero in doubles, so with the step itself as the clock the constraint took one step too few or one
 * too many by rounding. Measured over the clock arithmetic on 300 durations as the core reads them (float32, as Spine
 * does: n/12 s to 20 s and tenths to 8 s): at 12 fps and `dt` 1/12, the rate `@rig-c/parts` walks, 11,248 of 44,486
 * grid updates sit on a tie against a 60 Hz constraint and the frame clock happens to resolve every one as exact
 * arithmetic does, while against 30, 24 and 50 Hz it mis-steps 3,274, 3,350 and 3,160 of them; at 4 fps and `dt` 1/60
 * it mis-steps 19,876 grid and 594 irr updates against 60 Hz. The render's clock mis-steps none of any, so no time
 * that is not a tie came within its lead of a whole step. `clock: 'frame'` is that walk, the step itself — `ComparePlant`
 * `'frame-physics-clock'` and `MQ178`'s planted red. With no physics constraint the clock is read by nothing, so every
 * pose is the same either way (`MQ179`); with one, the lead moves the shown lag weight by about `2⁻³⁰` of the time
 * walked even where no step moves: on `MQ179`'s spring at parts' rate and 60 Hz, one unit of a row's sixth decimal,
 * which can move the worst sample to a neighbour that nearly ties it.
 */
export function comparisonWalk(doc: CompiledDocument, animation: string, deltas: readonly number[], plant: TimelinePlant, visit: (pose: RawPose, index: number) => void, clock: 'render' | 'frame' = 'render'): void {
  poseRawAnimationEach(doc, animation, deltas, plant, 'animation', visit, clock === 'render' ? physicsClockStep : undefined);
}

/**
 * The walks `schedule` plans over the model document `model`, in walk order, each with the steps every build is posed
 * on — `planSchedule`'s, read for the `mesh-compare` suite's `MQ178`. Internal: merely exported, so not promised; it
 * reads the schedule without the input checks `compareMeshesInMotion` runs first.
 */
export function comparisonWalks(schedule: MotionSchedule, model: string): Array<{ animation: string; phase: 'grid' | 'irr' | null; deltas: number[] }> {
  const doc = readModel(model, 'the model document');
  return planSchedule(schedule, doc, doc.constraints.filter((c) => c.kind === 'physics').length).walks.map((w) => ({ animation: w.animation, phase: w.phase, deltas: [...w.deltas] }));
}

export function poseBuild(doc: CompiledDocument, refs: readonly AttachmentRef[], frames: readonly Planned[], walks: readonly Walk[], clock: 'render' | 'frame'): Posed | { refused: string } {
  try {
    const view = viewOf(doc, refs[0].skin);
    const setupPose = poseRawSetup(view);
    const setup = refs.map((r) => drawnOf(setupPose, r));
    const setupBones = new Map(setupPose.bones.map((b): [string, [number, number, number, number]] => [b.name, [b.a, b.b, b.c, b.d]]));
    const out: Array<Array<number[] | null>> = frames.map(() => refs.map(() => null));
    frames.forEach((f, i) => {
      if (f.walk === null) out[i] = setup;
    });
    walks.forEach((w, wi) => {
      const wanted = new Map<number, number[]>();
      frames.forEach((f, i) => {
        if (f.walk !== wi) return;
        const list = wanted.get(f.pose) ?? [];
        list.push(i);
        wanted.set(f.pose, list);
      });
      comparisonWalk(
        view,
        w.animation,
        w.deltas,
        {},
        (pose, index) => {
          const at = wanted.get(index);
          if (at === undefined) return;
          const drawn = refs.map((r) => drawnOf(pose, r));
          for (const i of at) out[i] = drawn;
        },
        clock,
      );
    });
    return { setup, frames: out, setupBones };
  } catch (err) {
    if (err instanceof CoreInputError) return { refused: `rigc's core does not pose this build: ${err.message}` };
    throw err;
  }
}
