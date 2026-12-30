import { PoseError, SCALE_STEPS_PER_OCTAVE, COARSE_ROTATION_STEP } from './settings.ts';
import { type PoseWall, type PoseSearch } from './types.ts';
import { roundTo } from './objective.ts';

// ---------------------------------------------------------------------------
// arguments
// ---------------------------------------------------------------------------

export function scaleLadder(min: number, max: number): number[] {
  if (!(min > 0 && max >= min && Number.isFinite(max) && Number.isFinite(max / min))) {
    throw new PoseError(`pose scale window [${min}, ${max}]: expected 0 < min <= max with finite endpoints and a finite max/min ratio`);
  }
  if (max === min) return [min];
  const octaves = Math.log2(max / min);
  const steps = Math.max(1, Math.round(octaves * SCALE_STEPS_PER_OCTAVE));
  const out: number[] = [];
  for (let i = 0; i <= steps; i++) out.push(min * (max / min) ** (i / steps));
  return out;
}

/**
 * The angles the coarse pass actually walks, evenly dividing the window.
 *
 * ⭐ `scaleLadder` above is the shape this follows, and it is the reason the
 * defect was reachable: that one takes a rung count off its window and divides,
 * so the rung it reports is the rung it walks. This one used to march
 * `COARSE_ROTATION_STEP` off the floor and then append the ceiling, which left
 * two ways for the reported step to be a different number from the applied one —
 * a window narrower than the constant got its two endpoints and a gap of the
 * window's own width, and any window whose span is not a whole number of steps
 * got a short final gap. Both printed `step 15°`.
 *
 * ⚠️ The count is a CEILING rather than a rounding, which is not tidiness: a
 * rounding down would make the applied step wider than `COARSE_ROTATION_STEP`
 * for a window like 20°, so the constant would stop being an upper bound on the
 * step. Rounding up cannot coarsen the search — measured against the old ladder,
 * every window it changes gets at least as many angles as before.
 */
export function rotationLadder(minDeg: number, maxDeg: number): number[] {
  const span = maxDeg - minDeg;
  if (!Number.isFinite(span) || span < 0 || span > 360) {
    throw new PoseError(`pose rotation window [${minDeg}, ${maxDeg}]: expected finite endpoints with 0 <= max - min <= 360 degrees`);
  }
  if (span === 0) return [minDeg];
  // The tolerance for exact multiples must never erase a positive interval.
  const steps = Math.max(1, Math.ceil(span / COARSE_ROTATION_STEP - 1e-9));
  const out: number[] = [];
  for (let i = 0; i <= steps; i++) out.push(minDeg + (span * i) / steps);
  // A full turn's two endpoints are the same rotation, so it gets one of them.
  if (span >= 360 - 1e-9) out.pop();
  return out;
}

/** The step a ladder walks, read off the ladder rather than off the constant it was built from. */
export function ladderStep(degrees: number[]): number {
  return degrees.length > 1 ? degrees[1] - degrees[0] : 0;
}

/**
 * The `search` line's rotation clause.
 *
 * ⭐ Exported for the same reason `windowEdgeNote` is: `docs/AUTHORING.md`
 * quotes this line, and a guide that spells a report's own sentence by hand is
 * a second implementation of it. `CUR47` builds the clause here and looks for it
 * in the page, so the two go stale together or not at all.
 */
export function searchRotationClause(rotation: PoseSearch['rotation']): string {
  // Rounded for the console alone — `search.rotation` in the JSON carries the
  // ladder unrounded, because a window that divides into thirds has angles no
  // decimal place holds.
  return `rotation ${rotation.minDeg}°–${rotation.maxDeg}° in ${rotation.steps} step(s) of ${roundTo(rotation.stepDeg, 3)}°`;
}

/**
 * The sentence a refusal carries when its best placement sits on a WALL of the
 * search window rather than somewhere inside it.
 *
 * ⭐ Exported because the guide quotes it and `CUR48` compares the two: a
 * message and the document that teaches it are the same interface, and the only
 * way they cannot drift is for one of them to be built from the other.
 *
 * The claim is deliberately weak — *may* lie outside — because that is all that
 * is known. The search was bounded, the optimum walked to the bound and stopped;
 * whether the truth is past it or the part simply does not appear in this frame
 * are two readings this instrument cannot separate. Naming the wall is what lets
 * an author separate them, by moving the wall.
 */
export function windowEdgeNote(axis: 'scale' | 'rotation', edge: 'floor' | 'ceiling', at: string, window: string): string {
  return (
    `best placement at ${axis} ${at}, ${wallClause(axis, edge, window)} — ` +
    `the truth may lie ${edge === 'floor' ? 'below' : 'above'} the window`
  );
}

/**
 * The wall named on its own — `the ceiling of --scale 0.5,2` — which is the part
 * of `windowEdgeNote` an ACCEPTED placement's console line carries (issue #737).
 *
 * ⭐ One clause, two sentences, so the refusal and the accepted line cannot spell
 * the same wall two ways. The accepted line carries the wall and not the "truth
 * may lie" half on purpose: measured over the corpus, a floor holds truths below
 * the window and parts shrunk into their own region alike, so which side the
 * truth is on is exactly what an accepted placement does not know.
 */
export function wallClause(axis: 'scale' | 'rotation', edge: 'floor' | 'ceiling', window: string): string {
  return `the ${edge} of --${axis} ${window}`;
}

/**
 * The walls of the window one placement stands on — the single reading both a
 * refusal and an accepted placement are marked from (issue #737).
 *
 * 🔑 Read off the UNROUNDED candidate, because the clamp writes the bound itself
 * and so "on" is an equality — while the reported `scale` is rounded to five
 * places and a window need not be: under `--scale 0.0931424…,0.3725…` the report
 * prints `0.09314`, below its own floor, for a candidate the clamp put exactly on
 * it. The `1e-9` is float slack on a ladder rung computed as `min + span·i/steps`,
 * not a notion of "near": the nearest correct placement that settled inside the
 * window was measured 0.125% off its wall, the polish's last scale step.
 *
 * A window with no interior — `min === max` — has no wall to be at: being at the
 * only value there is says nothing about where the answer is (issue #719). A
 * window spanning a full turn has none either, and neither has the rotation of a
 * `rotationFree` part, whose `0°` is a placeholder the search never moved.
 */
export function placementWalls(
  scale: number,
  rotationDeg: number,
  scaleBounds: { min: number; max: number },
  rotationBounds: { min: number; max: number; wraps: boolean },
  rotationFree: boolean,
): PoseWall[] {
  const walls: PoseWall[] = [];
  const at = (value: number, bound: number): boolean => Math.abs(value - bound) <= 1e-9 * Math.max(1, Math.abs(bound));
  if (scaleBounds.max > scaleBounds.min) {
    const window = `${scaleBounds.min},${scaleBounds.max}`;
    if (at(scale, scaleBounds.min)) walls.push({ axis: 'scale', edge: 'floor', window });
    else if (at(scale, scaleBounds.max)) walls.push({ axis: 'scale', edge: 'ceiling', window });
  }
  if (!rotationFree && !rotationBounds.wraps && rotationBounds.max > rotationBounds.min) {
    const window = `${rotationBounds.min},${rotationBounds.max}`;
    if (at(rotationDeg, rotationBounds.min)) walls.push({ axis: 'rotation', edge: 'floor', window });
    else if (at(rotationDeg, rotationBounds.max)) walls.push({ axis: 'rotation', edge: 'ceiling', window });
  }
  return walls;
}
