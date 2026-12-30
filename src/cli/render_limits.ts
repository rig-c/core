import { AngleRangeError, type BonePair, readBonePairs } from '../anglerange.ts';
import { type PassPair, PassThroughError, readPassPairs } from '../passthrough.ts';
import { readSeamPairs, SeamError, type SeamPair } from '../seam.ts';
import { environmentCollisions, environmentFrame, environmentResponse, type EnvironmentStep } from '../environment.ts';
import { prerollStart, prerollWarmPoints, type SkeletonFacts } from '../render_shared.ts';
import { UsageError } from './args.ts';

/**
 * Out-of-range refusal for `--frames-at` across every set this invocation
 * renders (issue #1831): names the set, the offending index and that set's
 * last index, before anything is written.
 */
export function framesAtRefusal(
  framesAt: readonly number[],
  fps: number,
  sets: ReadonlyArray<{ name: string; animation: string | null; last: number }>,
): string | null {
  for (const set of sets) {
    for (const index of framesAt) {
      if (index < 0 || index > set.last) {
        const target = set.animation === null ? `setup-pose set ${JSON.stringify(set.name)}` : `animation ${JSON.stringify(set.animation)}`;
        return (
          `--frames-at: frame ${index} is out of range for ${target} at ${fps} fps ` +
          `(last index is ${set.last}, valid indices 0..${set.last} across ${set.last + 1} sampled frame(s))`
        );
      }
    }
  }
  return null;
}

/** The most steps a walk's step list holds: the longest array the language makes (`2^32 − 1`). */
export const WALK_STEPS_HELD = 2 ** 32 - 1;

/**
 * The refusal of a pre-roll this candidate, at this rate, would not walk (issue
 * #1684), each a frame set from rest printed under a flag that says it is warm,
 * or a walk that could not be taken:
 *
 * - a skeleton with no animation, whose one frame is the setup pose;
 * - a skeleton that declares no physics constraint, where nothing carries from
 *   one loop into the next;
 * - a set drawn that spans no frame at `fps`, whose loop takes no step;
 * - a walk longer than a step list holds (`WALK_STEPS_HELD`), which would
 *   otherwise die on the array's own error rather than on a name.
 *
 * `durations` are the poser's, of the sets this run draws; `physics` the
 * physics constraints the skeleton declares.
 */
export function prerollRefusal(preroll: number, fps: number, durations: ReadonlyArray<{ name: string; duration: number }>, physics: readonly string[]): string | null {
  if (durations.length === 0) return `--preroll ${preroll}: the skeleton has no animation — its one frame is the setup pose, where nothing loops and no physics step runs`;
  if (physics.length === 0) {
    return `--preroll ${preroll}: the skeleton declares no physics constraint, so nothing carries from one loop into the next and the loop recorded would be the render from rest`;
  }
  const still = durations.find(({ duration }) => Math.round(duration * fps) === 0);
  if (still !== undefined) {
    return (
      `--preroll ${preroll}: "${still.name}" lasts ${still.duration}s, which is 0 frames at ${fps} fps — a loop of it walks no step, so no pre-roll ` +
      'moves its physics. Name another set with --animation, or raise --fps'
    );
  }
  for (const { name, duration } of durations) {
    // `prerollTimes`' own length, counted rather than built: the grid before the wrap, the step onto it, and the loop recorded.
    const steps = prerollWarmPoints(prerollStart(duration, preroll), fps) + Math.round(duration * fps);
    if (steps > WALK_STEPS_HELD) return `--preroll ${preroll}: "${name}" would walk ${steps} steps at ${fps} fps, more than a walk's step list holds (${WALK_STEPS_HELD})`;
  }
  return null;
}

/**
 * The refusals of a well-formed schedule that this candidate, at this rate,
 * would quietly not draw (issue #1416) — each one a render that would print a
 * plausible frame set showing nothing the schedule asked for:
 *
 * - a skeleton with no animation, whose one frame is the setup pose, where no
 *   physics step runs;
 * - a half the schedule changes that no physics constraint answers — none
 *   states it non-zero and no animation keys it — so every frame would draw as
 *   without the flag;
 * - two steps on one frame of the render's grid, the first never posed;
 * - a step after the last frame of every set drawn.
 *
 * `durations` are the poser's, of the sets this run draws.
 */
export function environmentRefusal(given: string, steps: readonly EnvironmentStep[], skeletonText: string, fps: number, durations: ReadonlyArray<{ name: string; duration: number }>): string | null {
  if (durations.length === 0) return `--environment ${given}: the skeleton has no animation — its one frame is the setup pose, where no physics step runs, so no environment moves it`;
  const response = environmentResponse(skeletonText);
  if (response.declared.length === 0) return `--environment ${given}: the skeleton declares no physics constraint, so no environment moves anything in it`;
  for (const half of ['wind', 'gravity'] as const) {
    const changing = steps.map((step, i) => (step[half] === undefined ? -1 : i)).filter((i) => i >= 0);
    if (changing.length > 0 && response[half].length === 0) {
      return (
        `--environment ${given}: entry ${changing[0]} changes ${half}, and no physics constraint answers it — [${response.declared.map((n) => JSON.stringify(n)).join(', ')}] each state ${half} 0 and no animation keys it — ` +
        `so every frame would draw as it does without the schedule. A constraint's own ${half} is its response (AUTHORING §4.6)`
      );
    }
  }
  const collision = environmentCollisions(steps, fps)[0];
  if (collision !== undefined) {
    return (
      `--environment ${given}: entries [${collision.entries.join(', ')}] (t ${collision.entries.map((i) => steps[i].t).join(', ')}) land on one frame at ${fps} fps — frame ${collision.frame}, ` +
      `t=${(collision.frame / fps).toFixed(4)}s — so entry ${collision.entries[0]} would never be posed. Raise --fps, or merge them`
    );
  }
  const lastFrames = durations.map(({ name, duration }) => ({ name, last: Math.round(duration * fps) }));
  const longest = lastFrames.reduce((a, b) => (b.last > a.last ? b : a));
  const late = steps.findIndex((step) => environmentFrame(step.t, fps) > longest.last);
  if (late >= 0) {
    return (
      `--environment ${given}: entry ${late}'s t ${steps[late].t} falls after the last frame of every set drawn — the longest, "${longest.name}", ends at frame ${longest.last}, ` +
      `t=${(longest.last / fps).toFixed(4)}s at ${fps} fps — so it would change nothing`
    );
  }
  return null;
}

/**
 * `--pass-through <cloth>:<leg>[,…]` read against the skeleton's slots (issue
 * #1413, `../passthrough.ts`), or refused as a usage error before anything is
 * posed: a malformed list, an empty name, a slot the skeleton does not have, a
 * pair named twice — each by its entry. `undefined` without the flag.
 */
export function readPassThroughFlag(raw: string | undefined, facts: SkeletonFacts): PassPair[] | undefined {
  if (raw === undefined) return undefined;
  try {
    return readPassPairs(raw, facts.slots.map((slot) => slot.name));
  } catch (err) {
    if (err instanceof PassThroughError) throw new UsageError(err.message);
    throw err;
  }
}

/**
 * `--seam <a>:<b>[,…]` read against the skeleton's slots (issue #1456,
 * `../seam.ts`), or refused as a usage error before anything is posed: a
 * malformed list, an empty name, a slot the skeleton does not have, a slot paired
 * with itself, a pair named twice in either order — each by its entry.
 * `undefined` without the flag.
 */
export function readSeamFlag(raw: string | undefined, facts: SkeletonFacts): SeamPair[] | undefined {
  if (raw === undefined) return undefined;
  try {
    return readSeamPairs(raw, facts.slots.map((slot) => slot.name));
  } catch (err) {
    if (err instanceof SeamError) throw new UsageError(err.message);
    throw err;
  }
}

/**
 * `--angle-range`'s pairs, read against the skeleton's bones (issue #1414,
 * `../anglerange.ts`), or refused as a usage error before anything is posed: a
 * malformed list, an empty name, a bone the skeleton does not have, a bone read
 * against itself, a pair named twice — each by its entry. `undefined` without the flag.
 */
export function readAngleRangeFlag(raw: string | undefined, facts: SkeletonFacts): BonePair[] | undefined {
  if (raw === undefined) return undefined;
  try {
    return readBonePairs(raw, facts.bones.map((bone) => bone.name));
  } catch (err) {
    if (err instanceof AngleRangeError) throw new UsageError(err.message);
    throw err;
  }
}
