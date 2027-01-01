import { type Plate } from '../../../tools/plate.ts';
import { dedupe, polish, residualAt, type Candidate } from '../objective.ts';
import { type Level } from '../pixels.ts';
import { COARSE_ROTATION_STEP, REFINE_CANDIDATES, POLISH_SCALE_ESCAPES, REFINE_SAMPLES, POLISH_SAMPLES } from '../settings.ts';
import { type PoseTrace, type PoseTraceLevel, type PoseTraceStep } from '../types.ts';
import { type CoarseSearch, type partSamples } from './coarse-search.ts';
import { describeLevel } from './trace.ts';

interface Refinement {
  subject: { part: Plate; name: string; anchorX: number; anchorY: number; span: number; rotationFree: boolean };
  levels: Level[];
  plates: Plate[];
  scaleBounds: { min: number; max: number };
  rotationBounds: { min: number; max: number; wraps: boolean };
  scaleReference: number;
  searchRotations: number[];
  coarse: CoarseSearch;
  coarseBudget: number;
  samplesFor: ReturnType<typeof partSamples>;
}

// Refine down the pyramid. Every level doubles the coordinates and halves the
// steps; the candidate list narrows as it goes so the budget follows the
// placements that are still plausible.
//
// One level RE-GRIDS rotation instead of narrowing: a blurred blob does not
// have a measurable angle, and the field keeps only one rotation per cell.
// A first seed can be in the right place with the wrong angle. Re-grid at the
// first level with detail so a candidate like that can reach the right basin.
function refineLane(
  search: Refinement,
  initial: Candidate[],
  supplemental: boolean,
  levelTrace: PoseTraceLevel[] | undefined,
  trace: PoseTrace | undefined,
): Candidate[] {
  const { subject, levels, plates, scaleBounds, rotationBounds, scaleReference, searchRotations, coarse, coarseBudget, samplesFor } = search;
  const { span, rotationFree } = subject;
  const { coarseIndex, coarseSamples, grid: { stride } } = coarse;
  let candidates = initial;
  const branchLevel = Math.max(0, coarseIndex - 1);
  /** How many rotations survive the re-grid at the branch level, per position. */
  const BRANCH_ROTATIONS = 3;
  let rotStep = rotationFree ? 0 : COARSE_ROTATION_STEP / 2;
  for (let li = coarseIndex; li >= 0; li--) {
    const level = levels[li];
    const plate = plates[li];
    const smooth = li !== coarseIndex;
    const branch = li === branchLevel;
    // Coarse scale scores are not comparable. Give the coverage pool its
    // first detailed/rotation-regridded reading before ranking scales together.
    const keep = li === coarseIndex || (supplemental && li === branchLevel) ? coarseBudget : REFINE_CANDIDATES;
    const s = samplesFor(level.reduction, li === 0 ? POLISH_SAMPLES : REFINE_SAMPLES);
    // The coarse pass only sampled every `stride` pixels, so entering the
    // refinement the anchor can be half a stride out; the first polish gets a
    // step big enough to cross that rather than a step that assumes a pixel.
    const step = { translate: li === coarseIndex ? Math.max(1.5, stride) : 1.5, rotate: rotStep, scale: 0.08 };
    const floor =
      li === 0 ? { translate: 0.05, rotate: 0.1, scale: 0.001 } : { translate: 0.25, rotate: 0.5, scale: 0.01 };
    const seeds: Candidate[] = [];
    for (const start of candidates.slice(0, keep)) {
      if (branch && !rotationFree) {
        const grid: Candidate[] = [];
        for (const rotDeg of searchRotations) {
          const turned: Candidate = { ...start, rotDeg, residual: 0 };
          turned.residual = residualAt(level, plate, s, turned, smooth);
          grid.push(turned);
        }
        grid.sort((a, b) => a.residual - b.residual);
        // One position and one scale throughout, so this dedupe is a spread over
        // rotation alone: an angle within 25 degrees of one already kept is the
        // same basin under a slightly different name.
        seeds.push(...dedupe(grid, 1, 25, Infinity).slice(0, BRANCH_ROTATIONS));
        continue;
      }
      seeds.push(start);
    }
    const paths = seeds.map((): { start: number; steps: PoseTraceStep[] } => ({ start: 0, steps: [] }));
    candidates = seeds.map((seed, i) =>
      polish(level, plate, s, seed, step, floor, smooth, scaleBounds, rotationBounds, li === 0 ? POLISH_SCALE_ESCAPES : [], trace === undefined ? undefined : paths[i]),
    );
    const polished = candidates.slice();
    candidates.sort((a, b) => a.residual - b.residual);
    // ⚠️ Eight branches that walked to one optimum are one candidate, not eight —
    // and the radius has to scale with the PART rather than be a pixel count.
    // Narrowing by residual alone lets near-copies of the best hill fill the
    // budget and crowd the SECOND hill out, which is exactly the answer this
    // instrument exists to keep: with a fixed one-pixel radius the fixture lost
    // one of its two identical arms.
    candidates = dedupe(candidates, Math.max(1, (0.2 * span * scaleReference) / level.reduction), 5, 1.03);
    if (trace !== undefined && levelTrace !== undefined) {
      const coarseLevel = li === coarseIndex ? { samples: coarseSamples, rotations: searchRotations } : null;
      levelTrace.push(describeLevel(subject, level, plate, s, li, keep, smooth, seeds, paths, polished, candidates, trace.probe, coarseLevel));
    }
    if (li > 0) {
      candidates = candidates.map((c) => ({ ...c, cx: c.cx * 2, cy: c.cy * 2 }));
      // A rotation-free part keeps its step at zero all the way down, so the
      // polish never touches an angle that means nothing and the report's 0° is
      // the placeholder it says it is rather than a wandered-to number.
      if (!rotationFree) rotStep = Math.max(1, rotStep / 2);
    }
  }

  // The one rotation family the translation scan cannot see: a part that is its
  // own mirror after a quarter or a half turn sits in the SAME place at more than
  // one angle, so the field records only whichever won. Probe them explicitly.
  //
  // 🚨 Only the turns the window contains, and this is the other half of #719's
  // measurement. A quarter turn off is a SEED, not a ladder rung — so under
  // `--rotation -5,5` it entered the answer from outside a window the report was
  // calling the search, and the candidate who ran the exam read `rot=91.2°`
  // under `rotation -5°–5°`. A caller who bounds the rotation has said the part
  // is not a quarter turn over; the honest response is not to look there rather
  // than to look and report it.
  if (!rotationFree && candidates.length > 0) {
    const primary = candidates[0];
    const s = samplesFor(1, POLISH_SAMPLES);
    for (const turn of [90, 180, 270]) {
      const turned = primary.rotDeg + turn;
      if (!rotationBounds.wraps && (turned < rotationBounds.min - 1e-9 || turned > rotationBounds.max + 1e-9)) continue;
      candidates.push(
        polish(
          levels[0],
          plates[0],
          s,
          { ...primary, rotDeg: turned },
          { translate: 1.5, rotate: 4, scale: 0.04 },
          { translate: 0.05, rotate: 0.1, scale: 0.001 },
          true,
          scaleBounds,
          rotationBounds,
          [],
        ),
      );
    }
    candidates.sort((a, b) => a.residual - b.residual);
  }

  return candidates;
}

export function refinePlacements(search: Refinement, trace?: PoseTrace): Candidate[] {
  const { candidates, supplementalSeeds } = search.coarse;
  const baselineCandidates = refineLane(search, candidates, false, trace?.levels, trace);
  supplementalSeeds.sort((a, b) => a.residual - b.residual);
  const extraTrace: PoseTraceLevel[] | undefined = trace === undefined ? undefined : [];
  if (trace !== undefined && extraTrace !== undefined) (trace.supplemental ??= []).push({ part: search.subject.name, levels: extraTrace });
  return [...baselineCandidates, ...refineLane(search, supplementalSeeds, true, extraTrace, trace)];
}
