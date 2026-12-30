import { basename } from 'node:path';
import { Plate, readPlate } from '../../tools/plate.ts';
import { hypot2 } from '../numeric.ts';
import { buildSamples, materialBox, partTexture, pyramid, type Level, type Samples } from './pixels.ts';
import { coarseCellResidual, coarseScan, DEG } from './coarse.ts';
import { floorSide, legibilityReading, repeatedPlaces } from './legibility.ts';
import {
  COARSE_PART_SPAN,
  COARSE_PART_THICKNESS,
  COARSE_ROTATION_STEP,
  AMBIGUITY_ABSOLUTE,
  AMBIGUITY_RELATIVE,
  ROTATION_FREE_TOLERANCE,
  type PoseCoarseGrid,
  REFINE_CANDIDATES,
  POLISH_SCALE_ESCAPES,
  COARSE_SAMPLES,
  REFINE_SAMPLES,
  POLISH_SAMPLES,
  MAX_ALTERNATES,
} from './settings.ts';
import {
  type PosePart,
  type PoseTraceCandidate,
  type PoseTraceStep,
  type PoseTraceLevel,
  type PoseTrace,
} from './types.ts';
import {
  type Candidate,
  residualAt,
  poseCoarseMinima,
  polish,
  dedupe,
  measure,
  roundTo,
  normaliseDegrees,
  toPlacement,
  rotationSelfSimilarity,
} from './objective.ts';
import { windowEdgeNote, wallClause, placementWalls } from './window.ts';

export function placePart(
  path: string,
  frame: Plate,
  levels: Level[],
  plates: Plate[],
  scales: number[],
  rotations: number[],
  maxResidual: number,
  scaleBounds: { min: number; max: number },
  rotationBounds: { min: number; max: number; wraps: boolean },
  coarseGrid: PoseCoarseGrid,
  coarsePolicy: 'legacy-only' | 'short-support',
  trace?: PoseTrace,
): PosePart {
  const scaleMin = scaleBounds.min;
  /** The scale the sample sets are sized for — the middle of the window, and NOT the scale under test. */
  const scaleReference = Math.sqrt(scaleBounds.min * scaleBounds.max);
  const name = basename(path);
  let part: Plate;
  try {
    part = readPlate(path);
  } catch (err) {
    return {
      part: name,
      path,
      width: 0,
      height: 0,
      refusal: { reason: 'empty-part', detail: `cannot decode ${name}: ${(err as Error).message}` },
      placement: null,
      walls: [],
      alternates: [],
      ambiguous: false,
      rotationFree: false,
      rotationSelfSimilarity: 1,
      coarse: null,
      legibility: null,
      notes: [`${name} could not be decoded, so it was not placed.`],
    };
  }
  const base: PosePart = {
    part: name,
    path,
    width: part.width,
    height: part.height,
    refusal: null,
    placement: null,
    walls: [],
    alternates: [],
    ambiguous: false,
    rotationFree: false,
    rotationSelfSimilarity: 1,
    coarse: null,
    legibility: null,
    notes: [],
  };

  const box = materialBox(part);
  if (box === null) {
    base.refusal = { reason: 'empty-part', detail: `${name} is ${part.width}x${part.height} and every pixel of it is transparent` };
    base.notes.push(`${name} has no material to place.`);
    return base;
  }
  const tw = box.maxX - box.minX;
  const th = box.maxY - box.minY;
  const fitsUpright = tw * scaleMin <= frame.width && th * scaleMin <= frame.height;
  const fitsTurned = th * scaleMin <= frame.width && tw * scaleMin <= frame.height;
  if (!fitsUpright && !fitsTurned) {
    base.refusal = {
      reason: 'larger-than-canvas',
      detail:
        `${name}'s material is ${tw}x${th} part px; at the smallest tested scale ${scaleMin} that is ` +
        `${roundTo(tw * scaleMin, 1)}x${roundTo(th * scaleMin, 1)} frame px, which does not fit a ` +
        `${frame.width}x${frame.height} canvas at any rotation`,
    };
    base.notes.push(`${name} cannot be contained by this frame at any tested scale — lower --scale or check the pair.`);
    return base;
  }

  /** Longest side of the part's material, in part pixels — the yardstick "near" is measured in. */
  const span = Math.max(tw, th);
  const anchorX = (box.minX + box.maxX) / 2;
  const anchorY = (box.minY + box.maxY) / 2;

  // Rotation freedom is settled before the search, because a part it applies to
  // does not need a rotation ladder at all — and searching one would invent a
  // precise-looking angle for a quantity that has none.
  const selfSimilarity = rotationSelfSimilarity(part, anchorX, anchorY);
  const rotationFree = selfSimilarity <= ROTATION_FREE_TOLERANCE;
  base.rotationFree = rotationFree;
  base.rotationSelfSimilarity = roundTo(selfSimilarity, 5);
  const searchRotations = rotationFree ? [0] : rotations;
  if (rotationFree) {
    base.notes.push(
      `${name} is self-similar under rotation (worst self-residual ${roundTo(selfSimilarity, 4)} over 11 probes, ` +
        `tolerance ${ROTATION_FREE_TOLERANCE}), so rotation is a free degree of freedom — the reported 0° is a ` +
        'placeholder, not a measurement.',
    );
  }

  const partPyramid = pyramid(part, 6, 4);
  const samplesCache = new Map<string, Samples>();
  /**
   * The part's sample set for one search level.
   *
   * 🚨 The mip is chosen from the level and the MIDDLE of the scale window, never
   * from the scale being tried — and that is the whole reason scale is
   * identifiable at all. Sizing the sample set to each candidate scale looks
   * obviously right (sample the part as finely as the frame can resolve it) and
   * collapses the search: a small scale then gets a coarse, few-pixel mip whose
   * every sample is an average of a large patch, those samples land deep inside
   * the blob, and the residual goes to nothing. Measured on the fixture: a 22px
   * head found its optimum at scale 0.39 with residual 0.065, against 0.017 at
   * the true 1.15 — the search preferred a placement the objective itself scores
   * worse, because the two were not scored on the same pixels. One sample set per
   * level puts every candidate scale on the same material, and then a scale that
   * squeezes six samples into three frame pixels has to explain why they disagree.
   */
  const samplesFor = (levelReduction: number, cap: number): Samples => {
    const wanted = Math.max(0, Math.round(Math.log2(Math.max(1e-6, levelReduction / scaleReference))));
    const mip = Math.min(partPyramid.length - 1, wanted);
    const key = `${mip}:${cap}`;
    const hit = samplesCache.get(key);
    if (hit) return hit;
    const built = buildSamples(partPyramid[mip], 2 ** mip, anchorX, anchorY, cap);
    samplesCache.set(key, built);
    return built;
  };

  // ⭐ Which level the exhaustive pass runs at is a decision about the PART, not
  // only about the frame. The pyramid stops when the frame fits in
  // COARSE_LONG_SIDE; this then walks back UP it until the part still spans
  // COARSE_PART_SPAN pixels there, because a level that has reduced the part to
  // three pixels cannot say where the part is at any price — and until its short
  // side still spans COARSE_PART_THICKNESS, which is the same sentence about a
  // part that is long and thin.
  let coarseIndex = levels.length - 1;
  const thickness = Math.min(tw, th);
  while (
    coarseIndex > 0 &&
    ((span * scaleReference) / levels[coarseIndex].reduction < COARSE_PART_SPAN ||
      (thickness * scaleReference) / levels[coarseIndex].reduction < COARSE_PART_THICKNESS)
  ) {
    coarseIndex--;
  }
  const coarse = levels[coarseIndex];
  const spanAtCoarse = (span * scaleReference) / coarse.reduction;
  const stride = Math.max(1, Math.round(spanAtCoarse * coarseGrid.strideFraction));
  const coarseSamples = samplesFor(coarse.reduction, COARSE_SAMPLES);
  let candidates: Candidate[] = [];
  const supplementalSeeds: Candidate[] = [];
  let grid = { reduction: coarse.reduction, cols: 0, rows: 0, stride };
  for (const scale of scales) {
    const field = coarseScan(coarse, coarseSamples, scale, searchRotations, stride);
    grid = { reduction: coarse.reduction, cols: field.cols, rows: field.rows, stride };
    const legacy = poseCoarseMinima(field, coarseGrid.suppressionCells, coarseGrid.minimaPerScale);
    candidates.push(...legacy);
    if (coarsePolicy === 'short-support') {
      // An isotropic half-LONG-span neighborhood can suppress another position
      // along a thin part. Its inscribed material disk supplies a rotation-free
      // bound, in level pixels, derived from the actual rung scale (issue #1649).
      const support = thickness * scale / (2 * coarse.reduction);
      const extra = poseCoarseMinima(field, coarseGrid.suppressionCells, coarseGrid.minimaPerScale, support, legacy);
      // Charge the independent budget AFTER excluding already represented
      // positions; charging it first spends its slots on seeds then discarded.
      supplementalSeeds.push(...extra);
    }
  }
  base.coarse = grid;
  candidates.sort((a, b) => a.residual - b.residual);
  if (candidates.length === 0) {
    base.refusal = { reason: 'no-match', detail: `${name}: the coarse scan found no finite placement in this frame` };
    base.notes.push(`${name} matched nowhere in this frame.`);
    return base;
  }

  // Refine down the pyramid. Every level doubles the coordinates and halves the
  // steps; the candidate list narrows as it goes so the budget follows the
  // placements that are still plausible.
  //
  // 🚨 One level RE-GRIDS rotation instead of narrowing, for the same reason the
  // coarse fields are kept apart by scale: a blurred blob does not have a
  // measurable angle either, and the field keeps only one rotation per cell. On
  // the fixture the right arm was found at exactly the right PLACE carrying
  // rotation -122 degrees, which no 7.5 degree local step could ever leave — and
  // that arm is one half of the two-identical-limbs answer the whole instrument
  // exists to report. Re-gridding the ladder at the first level with real detail
  // brought it back at +35.
  const refineLane = (initial: Candidate[], supplemental = false, levelTrace?: PoseTraceLevel[]): Candidate[] => {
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
      const keep = li === coarseIndex || (supplemental && li === branchLevel) ? scales.length * coarseGrid.minimaPerScale : REFINE_CANDIDATES;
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
            const probe: Candidate = { ...start, rotDeg, residual: 0 };
            probe.residual = residualAt(level, plate, s, probe, smooth);
            grid.push(probe);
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
        const ou = part.width / 2 - anchorX;
        const ov = part.height / 2 - anchorY;
        const said = (c: Candidate): PoseTraceCandidate => {
          const cos = Math.cos(c.rotDeg * DEG) * c.scale;
          const sin = Math.sin(c.rotDeg * DEG) * c.scale;
          return {
            x: c.cx * level.reduction + ou * cos - ov * sin,
            y: c.cy * level.reduction + ou * sin + ov * cos,
            rotationDeg: normaliseDegrees(c.rotDeg),
            scale: c.scale,
            residual: c.residual,
          };
        };
        let probeResidual: number | null = null;
        if (trace.probe !== undefined) {
          const q = trace.probe;
          const cos = Math.cos(q.rotationDeg * DEG) * q.scale;
          const sin = Math.sin(q.rotationDeg * DEG) * q.scale;
          const at: Candidate = {
            cx: (q.x - (ou * cos - ov * sin)) / level.reduction,
            cy: (q.y - (ou * sin + ov * cos)) / level.reduction,
            rotDeg: q.rotationDeg,
            scale: q.scale,
            residual: 0,
          };
          probeResidual = residualAt(level, plate, s, at, smooth);
        }
        levelTrace.push({
          part: name,
          level: li,
          reduction: level.reduction,
          keep,
          seeds: seeds.map(said),
          starts: paths.map((p) => p.start),
          paths: paths.map((p) => p.steps),
          polished: polished.map(said),
          out: candidates.map(said),
          probeResidual,
          coarseRotations:
            li === coarseIndex
              ? {
                  ladder: searchRotations.slice(),
                  residuals: seeds.map((seed) =>
                    searchRotations.map((rotDeg) => coarseCellResidual(level, coarseSamples, seed.scale, rotDeg, seed.cx, seed.cy)),
                  ),
                }
              : null,
        });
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
  };
  const baselineCandidates = refineLane(candidates, false, trace?.levels);
  supplementalSeeds.sort((a, b) => a.residual - b.residual);
  const extraTrace: PoseTraceLevel[] | undefined = trace === undefined ? undefined : [];
  if (trace !== undefined && extraTrace !== undefined) (trace.supplemental ??= []).push({ part: name, levels: extraTrace });
  candidates = [...baselineCandidates, ...refineLane(supplementalSeeds, true, extraTrace)];

  // Measured at full resolution over every pixel, then de-duplicated: two
  // candidates that walked to the same optimum are one answer, not two.
  const measured = candidates.map((cand) => ({ cand, placement: toPlacement(part, anchorX, anchorY, cand, measure(levels[0], plates[0], part, anchorX, anchorY, cand)) }));
  measured.sort((a, b) => a.placement.residual - b.placement.residual || b.placement.footprint - a.placement.footprint);
  trace?.measured.push({
    part: name,
    candidates: measured.map((m) => ({
      x: m.placement.x,
      y: m.placement.y,
      rotationDeg: m.placement.rotationDeg,
      scale: m.placement.scale,
      residual: m.placement.residual,
    })),
  });
  const distinct: typeof measured = [];
  for (const m of measured) {
    const same = distinct.some(
      (d) =>
        hypot2(d.placement.x - m.placement.x, d.placement.y - m.placement.y) <= Math.max(1.5, 0.03 * span * m.placement.scale) &&
        Math.abs(normaliseDegrees(d.placement.rotationDeg - m.placement.rotationDeg)) <= 5 &&
        Math.abs(Math.log(d.placement.scale / m.placement.scale)) <= Math.log(1.05),
    );
    if (!same) distinct.push(m);
  }

  const best = distinct[0].placement;
  const second = distinct.length > 1 ? distinct[1].placement.residual : null;
  base.legibility = {
    width: tw,
    height: th,
    span: roundTo(span * best.scale, 1),
    opaqueShare: roundTo(box.weight / (tw * th), 4),
    texture: roundTo(partTexture(part), 4),
    detail: roundTo(partTexture(part) * span, 3),
    candidates: distinct.length,
    best: best.residual,
    next: second,
    spread: second === null ? null : roundTo(second - best.residual, 5),
    floor: 'above',
    reading: null,
  };
  // The part's OWN size, not `span`: `span` is scaled by the best placement,
  // and on the parts this reading exists for that placement is the one in
  // doubt — a gun cut at 32 px read as 16 px under the half-scale optimum it
  // wrongly settled on. The floor was measured at scale 1, where the two agree.
  base.legibility.floor = floorSide(Math.max(tw, th), base.legibility.detail);
  const margin = Math.max(AMBIGUITY_ABSOLUTE, best.residual * AMBIGUITY_RELATIVE);
  const close = distinct.slice(1).filter((d) => d.placement.residual - best.residual <= margin);
  base.placement = best;
  base.alternates = close.slice(0, MAX_ALTERNATES).map((d) => d.placement);
  base.ambiguous = close.length > 0;
  if (base.ambiguous) {
    base.notes.push(
      `${name} has ${close.length + 1} placements within ${roundTo(margin, 4)} residual of each other — all of them ` +
        'are reported and none was picked. Two identical limbs look exactly like this; so does a part that fits ' +
        'its own silhouette at more than one angle.',
    );
  }
  // 🔒 Which walls the answer stands on, read once and for every verdict — the
  // refusal below quotes them and an accepted line carries them (issue #737).
  // The candidate rather than the rounded placement, and in the window's own
  // spelling: the clamp holds `rotDeg` inside `170,190` as written, so its
  // ceiling is 190 there even though the report normalises it to −170°.
  base.walls = placementWalls(distinct[0].cand.scale, distinct[0].cand.rotDeg, scaleBounds, rotationBounds, rotationFree);
  if (best.residual > maxResidual) {
    // ⭐ The wall the answer stopped against, named in the refusal that reports
    // it (issue #719). A refusal that states only the residual and the threshold
    // sends an author to the one remedy that cannot work — every part of a frame
    // rendered below the scale floor came back refused at the floor, and the
    // window that could not reach the truth was a line further up the report
    // nobody was told to read.
    //
    // A window with no interior — `min === max` — has no wall to be at, so it
    // gets no sentence: being at the only value there is says nothing about
    // where the truth is. `placementWalls` holds that rule for both verdicts.
    const edges = base.walls.map((wall) =>
      windowEdgeNote(
        wall.axis,
        wall.edge,
        wall.axis === 'scale' ? best.scale.toFixed(3) : `${best.rotationDeg.toFixed(1)}°`,
        wall.window,
      ),
    );
    base.refusal = {
      reason: 'no-match',
      detail:
        `${name}: the best placement found has residual ${best.residual.toFixed(4)}, above --max-residual ${maxResidual}` +
        (edges.length === 0 ? '' : `; ${edges.join('; ')}`),
    };
    base.notes.push(
      `${name} matches nowhere in this frame well enough to report. The best placement found is still in ` +
        '`placement` — a refusal names why not to trust it, it does not hide it.',
    );
    if (edges.length > 0) {
      base.notes.push(
        `${name}'s best placement sits on a wall of the search window, so the window is the first thing to move: ` +
          `${edges.join('; ')}.`,
      );
    }
  } else if (base.walls.length > 0) {
    // ⭐ And an ACCEPTED placement on a wall says so too (issue #737), which
    // #719 had declined on the grounds that a window chosen to bracket the
    // answer puts correct placements near its edges. Near, measured, is not on:
    // the refinement is clamped, so a value held by a wall IS the bound, while
    // correct placements that settled inside stopped short of their wall by at
    // least the polish's last step. The mark is on the placements whose number
    // is the window's rather than the picture's, and not on the ones a
    // well-chosen window merely brackets closely.
    //
    // ⚠️ It names the wall and nothing more — not "the truth may lie beyond",
    // which a refusal says. Measured on the rendered corpus under a window
    // bracketing every truth, the floor held parts shrunk into their own region
    // whose truth was inside the window, so which side the truth is on is the one
    // thing an accepted placement on a wall does not know.
    base.notes.push(
      `${name} was accepted, but its placement stopped ON a wall of the search window rather than settling inside ` +
        'it, so that value is where the search was held and not where it came to rest: ' +
        `${base.walls.map((wall) => wallClause(wall.axis, wall.edge, wall.window)).join('; ')}.`,
    );
  }
  // ⭐ Which of the two readings a refusal or an ambiguity is (issue #857),
  // in the refusal's own detail and in a note, from the figures `legibility`
  // already carries. After the walls on purpose: a wall is the first thing to
  // move, and this sentence is about what moving it cannot change.
  if (base.refusal !== null || base.ambiguous) {
    const verdict = base.refusal !== null ? 'refused' : 'ambiguous';
    // The whole margin rather than the alternates kept, so a repeat is not
    // read off a list `MAX_ALTERNATES` truncated.
    const repeat =
      verdict === 'ambiguous'
        ? repeatedPlaces(
            best,
            close.map((d) => d.placement),
            span * best.scale,
          )
        : null;
    const reading = legibilityReading(base.legibility, verdict, repeat);
    base.legibility.reading = reading;
    if (base.refusal !== null) base.refusal.detail += `; ${reading}`;
    base.notes.push(`${name}: ${reading}.`);
  }
  if (best.unexplained > 0.25 && best.residual <= maxResidual) {
    base.notes.push(
      `${roundTo(best.unexplained * 100, 1)}% of ${name}'s material disagrees with the frame at this placement. ` +
        'Another part drawn over it is the usual reason; the placement can be right and the residual still high.',
    );
  }
  if (best.offCanvas > 0.01) {
    base.notes.push(`${roundTo(best.offCanvas * 100, 1)}% of ${name}'s material falls outside the frame canvas at this placement.`);
  }
  return base;
}
