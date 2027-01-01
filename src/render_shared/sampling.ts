import { environmentAt } from '../environment.ts';
import { SETUP_POSE_DIR } from './naming.ts';
import type { Frame, PoseOptions } from './pose.ts';
import type { DrawOptions, Posed, Poser, PoseSource } from './poser.ts';
import { prerollTimes, prerollWrapTimes } from './preroll.ts';
import { poserOf } from './spine.ts';

/** A sampler's `PoseOptions` as a draw walk reads them, the subset resolved once, on the first frame posed. */
function drawResolver(poser: Poser, opts: PoseOptions | undefined): () => DrawOptions {
  let draw: DrawOptions | undefined;
  return () => {
    draw ??= { subset: poser.subset(opts, opts?.skin), unclipped: opts?.unclipped === true, texture: opts?.texture === true };
    return draw;
  };
}

/** One frame off one posed moment, with what `opts` asked to record beside the pieces. */
function frameOf(index: number, time: number, posed: Posed, draw: DrawOptions, opts: PoseOptions | undefined): Frame {
  let channels: Pick<Frame, 'channels' | 'channelError'> = {};
  if (opts?.channels) {
    try {
      if (posed.channels === undefined) throw new Error('poser does not expose local channels');
      channels = { channels: posed.channels() };
    }
    catch (err) { channels = { channelError: `frame ${index}: local channel read failed: ${err instanceof Error ? err.message : String(err)}` }; }
  }
  return {
    index,
    time,
    pieces: posed.pieces(draw),
    ...channels,
    ...(opts?.bones ? { bones: posed.bones() } : {}),
    ...(opts?.geometry ? { attachments: opts.channels ? posed.attachments(true) : posed.attachments() } : {}),
    ...(opts?.physics ? { physics: posed.physics() } : {}),
  };
}

/**
 * Sample one animation at a fixed rate and collect the posed pieces per frame.
 *
 * Frame `i` is the pose at `i/fps`, for `i = 0..round(duration·fps)` — the
 * schedule is this function's; how a pose reaches `i/fps` is the poser's.
 */
export function sampleAnimation(source: PoseSource, name: string, fps: number, opts?: PoseOptions): Frame[] {
  const poser = poserOf(source);
  const animation = poser.animations.find((a) => a.name === name);
  if (!animation) {
    throw new Error(
      `no animation "${name}" in this skeleton; it has [${poser.animations.map((a) => a.name).join(', ') || 'none'}]`,
    );
  }
  if (!Number.isFinite(fps) || fps <= 0) throw new Error(`animation "${name}" fps is ${fps}, expected a finite positive rate`);
  const step = 1 / fps;
  if (!Number.isFinite(step)) throw new Error(`animation "${name}" fps is ${fps}, expected a finite frame interval`);
  const count = Math.round(animation.duration * fps);
  if (!Number.isSafeInteger(count) || animation.duration < 0 || count >= 2 ** 32 - 1) {
    throw new Error(`animation "${name}" duration ${animation.duration} at ${fps} fps gives ${count} steps, expected a non-negative duration and fewer than ${2 ** 32 - 1} steps`);
  }
  const lastTime = count * step;
  if (!Number.isFinite(lastTime)) {
    throw new Error(`animation ${JSON.stringify(name)} frame ${count} time is ${lastTime} at ${fps} fps, expected finite seconds`);
  }
  const draw = drawResolver(poser, opts);
  const frames: Frame[] = [];
  const preroll = opts?.preroll;
  if (preroll !== undefined) {
    // Refused by name at the CLI first (`readPrerollFlag`); here so no other caller walks a pre-roll nobody defined.
    if (!Number.isInteger(preroll) || preroll < 1) throw new Error(`preroll is ${String(preroll)}, not a whole number of loops at or above 1`);
    if (opts?.environment !== undefined) throw new Error('preroll and environment were both given: nothing settles which clock the schedule is read on under a pre-roll');
    // The track loops; every pose before track time `preroll · duration` is walked and drawn by no frame (issue #1684).
    const { times, first, clock } = prerollTimes(animation.duration, fps, preroll);
    const recorded = (i: number, posed: Posed): void => {
      if (i >= first) frames.push(frameOf(i - first, (i - first) * step, posed, draw(), opts));
    };
    poser.animation(name, opts?.skin, fps, times.length - 1, recorded, undefined, opts?.channels === true ? true : undefined, times, true, clock, opts?.physicsMode);
    return frames;
  }
  const visit = (i: number, posed: Posed): void => {
    frames.push(frameOf(i, i * step, posed, draw(), opts));
  };
  // Without an environment the call is the one it always was, so a poser that takes none is asked nothing new.
  if (opts?.physicsMode === 'off') poser.animation(name, opts.skin, fps, count, visit, opts.environment === undefined ? undefined : environmentAt(opts.environment, fps), opts.channels, undefined, undefined, undefined, 'off');
  else if (opts?.channels) poser.animation(name, opts.skin, fps, count, visit, opts.environment === undefined ? undefined : environmentAt(opts.environment, fps), true);
  else if (opts?.environment === undefined) poser.animation(name, opts?.skin, fps, count, visit);
  else poser.animation(name, opts.skin, fps, count, visit, environmentAt(opts.environment, fps));
  return frames;
}

/** Sample the separate wrap observation without inserting a step into the take. */
export function sampleLoopWrap(poser: Poser, name: string, duration: number, fps: number, warmup: number, opts?: PoseOptions): Frame {
  const { times, clock, prior, end } = prerollWrapTimes(duration, fps, warmup);
  let wrap: Frame | undefined;
  const last = times.length - 1;
  // A schedule accompanies only the cold observation. The intermediate poses
  // still use the take's grid; the last step sees the world at the exact wrap.
  const schedule = opts?.environment;
  const onGrid = schedule === undefined ? undefined : environmentAt(schedule, fps);
  const atWrap = schedule?.find((step) => step.t > prior && step.t <= end);
  const environment = onGrid === undefined ? undefined : (i: number) => i === last ? atWrap : onGrid(i);
  poser.animation(name, opts?.skin, fps, last, (i, posed) => {
    if (i === last) wrap = frameOf(i, duration, posed, drawResolver(poser, opts)(), opts);
  }, environment, undefined, times, true, clock, opts?.physicsMode);
  if (wrap === undefined) throw new Error(`LOOP_SEAM_UNAVAILABLE: ${JSON.stringify(name)} did not pose its wrap`);
  return wrap;
}

/**
 * The setup pose as a single frame — what a skeleton with **no animation at all**
 * looks like.
 *
 * ⭐ Not a degenerate case to be tolerated: a static rig is a deliverable. The
 * ladder's first rung ships one (`1-weight-and-mass`'s second export), and its
 * whole content is the setup pose.
 */
export function sampleSetupPose(source: PoseSource, opts?: PoseOptions): Frame[] {
  const poser = poserOf(source);
  const posed = opts?.physicsMode === 'off' ? poser.setup(opts.skin, opts.channels, 'off') : opts?.channels ? poser.setup(opts.skin, true) : poser.setup(opts?.skin);
  return [frameOf(0, 0, posed, drawResolver(poser, opts)(), opts)];
}

/**
 * Every animation of one skeleton at one rate, keyed by the name its frames are
 * filed under. A skeleton with no animation at all contributes its setup pose
 * under `SETUP_POSE_DIR`.
 */
export function sampleAll(source: PoseSource, fps: number, opts?: PoseOptions): Map<string, Frame[]> {
  const poser = poserOf(source);
  const out = new Map<string, Frame[]>();
  if (poser.animations.length === 0) out.set(SETUP_POSE_DIR, sampleSetupPose(poser, opts));
  else for (const animation of poser.animations) out.set(animation.name, sampleAnimation(poser, animation.name, fps, opts));
  return out;
}
