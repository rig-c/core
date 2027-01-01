/**
 * The track time `render --preroll`'s loop recorded starts at (issue #1684): the
 * end of `preroll` whole loops, `preroll · duration` — where the track has
 * wrapped `preroll` times and the animation time is 0.
 *
 * ⚠️ The product is a float only when `preroll · duration` fits one; where it
 * does not, it rounds to the nearer float, and that can sit just short of the
 * wrap — at `duration · 3` for a duration of 1.03, measured — where the
 * animation time is the duration less an ulp: the pose at the loop's end, not
 * its start. So a product that lands short is moved to the next float above
 * it, past the wrap, where the animation time is under one ulp of the product
 * past 0. No float lies on the wrap there, and this is the one past it.
 */
export function prerollStart(duration: number, preroll: number): number {
  if (!Number.isFinite(duration) || duration < 0) throw new Error(`preroll duration is ${duration}, expected a finite non-negative number`);
  // The loop-seam observation also uses the cold walk (zero loops).
  if (!Number.isInteger(preroll) || preroll < 0) throw new Error(`preroll loops is ${preroll}, expected a non-negative integer`);
  let start = preroll * duration;
  if (!Number.isFinite(start)) throw new Error(`preroll start is ${start} for ${preroll} loops of ${duration}, expected a finite time`);
  while (duration > 0 && start % duration > duration / 2) start = nextFloatAbove(start);
  return start;
}

/** The float just above a positive finite `x`. */
function nextFloatAbove(x: number): number {
  const box = new Float64Array([x]);
  const bits = new BigUint64Array(box.buffer);
  bits[0] += 1n;
  return box[0];
}

/**
 * How many points of the render's grid, `j / fps` from `j = 0`, lie strictly
 * before track time `start` — the steps a pre-roll walks before the one that
 * lands on `start` (`prerollTimes`).
 */
export function prerollWarmPoints(start: number, fps: number): number {
  if (!Number.isFinite(start) || start < 0) throw new Error(`preroll start is ${start}, expected a finite non-negative time`);
  if (!Number.isFinite(fps) || fps <= 0) throw new Error(`preroll fps is ${fps}, expected a finite positive rate`);
  if (start === 0) return 0;
  // Beyond integer precision m++ may never advance. Return the oversized
  // count for the CLI's existing step-limit refusal before any allocation.
  if (start * fps >= Number.MAX_SAFE_INTEGER) return Math.ceil(start * fps);
  let m = Math.max(0, Math.ceil(start * fps) - 1);
  while ((m + 1) / fps < start) m++;
  while (m > 0 && m / fps >= start) m--;
  return m + 1;
}

/**
 * The walk a pre-roll of `preroll` loops takes, for `Poser.animation`'s `times`
 * and `clockSteps` (issues #1684, #1687): the track times — the render's grid
 * `j / fps` up to the last point before `prerollStart`, one step onto it, then
 * the loop recorded, `start + i / fps` for `i = 1..count` — and what each step
 * moves the physics clock by. `first` is the index of `start`, the pose frame 0
 * is.
 *
 * ⭐ **The track lands on `start` exactly.** Both posers step a track by the
 * differences of `times` and add them up (`trackTime += delta`), and every
 * difference before `start` is exact — two floats within a factor of two of
 * each other subtract without rounding — so each running sum is the time it
 * steps to, by induction, and the last is `start`. A uniform grid of
 * `preroll · count` steps instead lands on `preroll · count / fps`, which is
 * the wrap only where `duration · fps` is whole: elsewhere the loop recorded
 * started at the wrong phase while frame 0 was filed at time 0.
 *
 * ⭐ **The physics clock lands on the grid, not on `start`** (issue #1687). The
 * step onto `start` is a frame only where the duration is exactly `count /
 * fps`. Where it is not — a duration read as a float32, `count / fps` less
 * `δ` — it is a frame short by `preroll · δ`: 3.2e-7 s at 2 loops of a
 * 2.6666665 s idle at 12 fps, against the 5.0e-9 s of `PHYSICS_CLOCK_LEAD`
 * the clock has gathered there. A physics constraint takes the whole steps
 * that fit, so a clock moved by that short step takes one fewer (4 in place
 * of 5 at 12 fps against 60 Hz) and leaves 0.99998 of a step remaining where
 * the plain walk leaves 3e-7 of one; every frame after keeps that phase, and
 * the loop recorded is a fresh transient — measured on the selftest's
 * four-link `preroll_probe`, its springs 26.4 units off the plain walk's loop
 * on a stepped idle and 37.6 on an eased one, and its seam 1.38× its largest
 * step after 10 loops (`PRE08`). ⚠️ The ⭐ above once stood alone as the
 * walk's whole claim: it is true of the track and said nothing of the
 * physics, which took the same step.
 *
 * So the physics clock is stepped by the same differences except the step
 * onto `start`, which moves it to the grid point nearest the wrap,
 * `round(start · fps) / fps`, and not to `start`: a whole frame where the
 * wrap sits just short of a grid point, and nothing where it sits just past
 * one — `δ` below 0, where that grid point is the last before `start` and the
 * step onto `start` is the sliver past it. The loop recorded is then loop
 * `preroll + 1` of a plain looping walk on the uniform grid, its physics clock
 * off that walk's by rounding alone (`PRE07`), and frame 0 is still the wrap:
 * the animation is re-phased onto it by `preroll · δ`, the one difference
 * between the two that the physics answers. Where the duration is exactly
 * `count / fps`, `start` is that grid point and the clock steps are the
 * track's, so nothing moves; on a loop that is no whole number of frames at
 * all (`PRE06`'s 1.03 s at 12 fps) the physics stays on the frame grid the
 * same way and the animation is re-phased by under half a frame.
 */
export function prerollTimes(duration: number, fps: number, preroll: number): { times: number[]; first: number; clock: number[] } {
  const walk = loopGrid(duration, fps, preroll);
  requireFiniteWalk('pre-roll', fps, walk.times, walk.clock);
  return walk;
}

function loopGrid(duration: number, fps: number, preroll: number): { times: number[]; first: number; clock: number[] } {
  const start = prerollStart(duration, preroll);
  const count = Math.round(duration * fps);
  const first = prerollWarmPoints(start, fps);
  const length = first + 1 + count;
  if (length > 2 ** 32 - 1) throw new Error(`preroll walk length is ${length}, expected at most ${2 ** 32 - 1} points`);
  const times = Array.from({ length: first }, (_, j) => j / fps);
  times.push(start);
  for (let i = 1; i <= count; i++) times.push(start + i / fps);
  const clock = times.slice(1).map((t, i) => t - times[i]);
  if (first > 0) clock[first - 1] = Math.round(start * fps) / fps - times[first - 1];
  return { times, first, clock };
}

/** The separate seam observation ends at the period boundary, even off the grid. */
export function prerollWrapTimes(duration: number, fps: number, warmup: number): { times: number[]; clock: number[]; prior: number; end: number } {
  const { times, first, clock } = loopGrid(duration, fps, warmup);
  const end = prerollStart(duration, warmup + 1);
  if (times.length > first + 1 && times[times.length - 1] >= end) {
    times.pop();
    clock.pop();
  }
  // The track reaches the wrap; the physics clock reaches the corresponding grid point.
  const gridSteps = times.length - 1 - first;
  clock.push((Math.round(duration * fps) - gridSteps) / fps);
  const prior = times[times.length - 1];
  times.push(end);
  requireFiniteWalk('loop wrap', fps, times, clock);
  return { times, clock, prior, end };
}

function requireFiniteWalk(where: string, fps: number, times: readonly number[], clock: readonly number[]): void {
  const last = times.length - 1;
  if (!Number.isFinite(times[last])) {
    throw new Error(`${where} track time at step ${last} is ${times[last]} at ${fps} fps, expected finite seconds`);
  }
  let elapsed = 0;
  for (let i = 0; i < clock.length; i++) {
    const step = clock[i];
    if (!Number.isFinite(step)) {
      throw new Error(`${where} physics clock step ${i + 1} is ${step} at ${fps} fps, expected finite seconds`);
    }
    elapsed += step;
    if (!Number.isFinite(elapsed)) {
      throw new Error(`${where} physics clock time after step ${i + 1} is ${elapsed} at ${fps} fps, expected finite seconds`);
    }
  }
}
