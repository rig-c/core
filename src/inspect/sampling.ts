import { type Frame, type PoseOptions, type Poser, sampleAnimation, sampleSetupPose } from '../render_shared.ts';
import { InspectError, type InspectRequest } from './contract.ts';
import { gridFrame } from './query.ts';

// ---------------------------------------------------------------------------
// the view
// ---------------------------------------------------------------------------

/**
 * The poses one picture is of: the frames, in the order the request named their
 * times — and every frame of the grid they were taken from, which `--zoom folds`
 * reads when nothing is folded at the times drawn.
 */
export function posesOf(poser: Poser, request: InspectRequest, needAttachments: boolean): { poses: Array<{ frame: Frame; index: number }>; grid: Frame[] } {
  const opts: PoseOptions = { bones: true, ...(needAttachments ? { geometry: true } : {}), ...(request.skin === undefined ? {} : { skin: request.skin }) };
  if (request.animation === null) {
    const grid = sampleSetupPose(poser, opts);
    return { poses: [{ frame: grid[0], index: 0 }], grid };
  }
  const animation = poser.animations.find((a) => a.name === request.animation);
  if (animation === undefined) {
    throw new InspectError(`no animation ${JSON.stringify(request.animation)} in this skeleton; it has [${poser.animations.map((a) => a.name).join(', ') || 'none'}]`);
  }
  const indices = request.times.map((t) => gridFrame(t, request.fps, animation.duration, animation.name));
  const seen = new Set<number>();
  for (const [i, index] of indices.entries()) {
    if (seen.has(index)) throw new InspectError(`--at names frame ${index} (${(index / request.fps).toFixed(4)}s) twice — at ${request.times[i]}`);
    seen.add(index);
  }
  const frames = sampleAnimation(poser, animation.name, request.fps, opts);
  return { poses: indices.map((index) => ({ frame: frames[index], index })), grid: frames };
}
