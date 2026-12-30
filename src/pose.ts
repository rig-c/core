/**
 * pose — where each loose part sits in one pose frame.
 *
 * ⭐ This is an ENTRY instrument, and the distinction decides every choice below.
 * The user hands over a condition — "here is the pose I want" as a picture — and
 * an agent has to turn it into spec coordinates. Nothing here grades anything:
 * the poses become inputs the spec then states by construction, so no pass bar
 * attaches to any number this file produces. The residual exists so the agent
 * knows **how much to trust** a placement and **where two answers are equally
 * good**, which is a different job from scoring and needs the opposite defaults.
 *
 * What that means in practice: a refusal names the part and the reason and still
 * prints the best it found, an ambiguity reports BOTH optima rather than picking,
 * and a part whose rotation genuinely does not matter is reported as having a free
 * degree of freedom instead of a bad one.
 *
 * 🔍 The estimator. For every part PNG it searches the rigid family
 * (translation, one rotation, one uniform scale) for the placement whose pixels
 * best explain the frame's pixels **inside the part's own alpha footprint**. The
 * objective is an alpha-weighted mean absolute colour error in 0..1:
 *
 *   err(part pixel) = material · |partRGB − frameRGB| / 255   +   (1 − material)
 *
 * where `material` is how much of the frame is *not* background there — so a part
 * pixel hanging over the background, or off the canvas entirely, costs the maximum
 * 1 rather than whatever colour distance the background happens to give.
 * Normalising by the part's own alpha weight is what makes residuals comparable
 * between a thumb and a torso.
 *
 * ⚠️ Measuring on the part's own footprint is also the only occlusion robustness
 * here, and it is deliberately not a solver. A part drawn *behind* another in the
 * frame has the occluder's pixels where its own should be, so its residual rises
 * even at the correct placement. `unexplained` separates the two readings: a low
 * residual is a confident placement, a middling residual with a high `unexplained`
 * is usually a correct placement seen through something else. Weigh accordingly;
 * do not read either as a verdict.
 *
 * Coordinates are the frame's own: **frame pixels, y down, origin top-left**, the
 * same convention a cut manifest uses. `rotationDeg` is screen degrees — positive
 * turns clockwise on screen — so `screenToSpineDegrees` in `src/transform.ts` is
 * the one conversion to Spine's y-up CCW world, and `cropToSpineY` the other.
 *
 * ⭐ **This file owns the objective, and `src/chainfit.ts` borrows it rather than
 * holding a second opinion about it.** The pixel machinery below — the background
 * read, the material plate, the alpha-weighted halving, the sample sets and the
 * two error functions — is exported for exactly one caller, whose whole claim is
 * that it is *this* estimator with the occluders taken out of the denominator. Two
 * implementations of "how well does this part explain these pixels" would make the
 * two instruments' residuals incomparable, which is the one thing a caller reading
 * both of them needs them not to be. What `chainfit` does NOT borrow is the search:
 * it has the candidate rig, so it searches one degree of freedom where this file
 * searches four.
 */

import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Plate, readPlate } from '../tools/plate.ts';
import { levelOf, materialPlate, pyramid, readBackground } from './pose/pixels.ts';
import { type PosePlacement } from './pose/legibility.ts';
import {
  PoseError,
  POSE_SPEC,
  COARSE_LONG_SIDE,
  COARSE_PART_SPAN,
  DEFAULT_SCALE_MIN,
  DEFAULT_SCALE_MAX,
  DEFAULT_MAX_RESIDUAL,
  AMBIGUITY_ABSOLUTE,
  AMBIGUITY_RELATIVE,
  COARSE_GRID,
} from './pose/settings.ts';
import { type PoseWall, type PoseReport, type PoseOptions } from './pose/types.ts';
import { roundTo } from './pose/objective.ts';
import { scaleLadder, rotationLadder, ladderStep, searchRotationClause, wallClause } from './pose/window.ts';
import { placePart } from './pose/placement.ts';

export {
  BACKGROUND_BORDER_SHARE, BACKGROUND_TOLERANCE, buildSamples, errNearest, halvePlate, levelOf,
  materialPlate, partTexture, readBackground, type Level, type PoseBackground, type Samples,
} from './pose/pixels.ts';
export {
  POSE_FLOOR, REPEAT_DISTANCE_SPANS, REPEAT_SCALE_RATIO, floorClause, floorSide, legibilityReading,
  repeatedPlaces, type PoseLegibility, type PosePlacement, type PoseRepeat,
} from './pose/legibility.ts';

export {
  PoseError,
  POSE_SPEC,
  COARSE_LONG_SIDE,
  COARSE_PART_SPAN,
  COARSE_STRIDE_FRACTION,
  COARSE_SUPPRESSION_CELLS,
  SCALE_STEPS_PER_OCTAVE,
  COARSE_ROTATION_STEP,
  DEFAULT_SCALE_MIN,
  DEFAULT_SCALE_MAX,
  DEFAULT_MAX_RESIDUAL,
  AMBIGUITY_ABSOLUTE,
  AMBIGUITY_RELATIVE,
  ROTATION_FREE_TOLERANCE,
  UNEXPLAINED_TOLERANCE,
  MINIMA_PER_SCALE,
  type PoseCoarseGrid,
  COARSE_GRID,
} from './pose/settings.ts';
export {
  type PoseRefusalReason,
  type PoseRefusal,
  type PoseWall,
  type PosePart,
  type PoseSearch,
  type PoseReport,
  type PoseOptions,
  type PoseTraceCandidate,
  type PoseTraceStep,
  type PoseTraceLevel,
  type PoseTrace,
} from './pose/types.ts';
export { errBilinear, poseCoarseMinima, roundTo, normaliseDegrees } from './pose/objective.ts';
export { rotationLadder, searchRotationClause, windowEdgeNote, wallClause, placementWalls } from './pose/window.ts';

/** The PNGs in a directory, in name order — the parts, and the order the report lists them. */
export function partFiles(imagesDir: string, exclude: string): string[] {
  const dir = resolve(imagesDir);
  if (!existsSync(dir)) throw new PoseError(`no parts directory at ${dir}`);
  if (!statSync(dir).isDirectory()) throw new PoseError(`${dir} is not a directory — --images takes the directory the part PNGs are in`);
  const excluded = resolve(exclude);
  const files = readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith('.png'))
    .map((f) => join(dir, f))
    .filter((f) => resolve(f) !== excluded)
    .sort();
  if (files.length === 0) throw new PoseError(`no .png files in ${dir} — there is nothing to place`);
  return files;
}

// ---------------------------------------------------------------------------
// the instrument
// ---------------------------------------------------------------------------

export function estimatePose(options: PoseOptions): PoseReport {
  if (options.coarsePolicy !== undefined && options.coarsePolicy !== 'legacy-only' && options.coarsePolicy !== 'short-support') {
    throw new PoseError(`coarsePolicy ${JSON.stringify(options.coarsePolicy)}: expected "short-support" or "legacy-only" — omit it for the current search`);
  }
  const framePath = resolve(options.framePath);
  if (!existsSync(framePath)) throw new PoseError(`no pose frame at ${framePath}`);
  let frame: Plate;
  try {
    frame = readPlate(framePath);
  } catch (err) {
    throw new PoseError(`cannot read the pose frame ${framePath}: ${(err as Error).message}`);
  }
  const paths =
    options.parts === undefined
      ? partFiles(options.imagesDir, framePath)
      : options.parts.map((p) => resolve(p)).filter((p) => p !== framePath);
  if (paths.length === 0) throw new PoseError(`no parts to place — there is nothing to search for in ${framePath}`);

  const scaleMin = options.scale?.min ?? DEFAULT_SCALE_MIN;
  const scaleMax = options.scale?.max ?? DEFAULT_SCALE_MAX;
  const rotMin = options.rotation?.minDeg ?? -180;
  const rotMax = options.rotation?.maxDeg ?? 180;
  const maxResidual = options.maxResidual ?? DEFAULT_MAX_RESIDUAL;
  if (!Number.isFinite(maxResidual)) throw new PoseError(`pose maxResidual ${maxResidual}: expected a finite number`);
  const scales = scaleLadder(scaleMin, scaleMax);
  const rotations = rotationLadder(rotMin, rotMax);

  const background = readBackground(frame);
  const material = materialPlate(frame, background);
  background.materialShare = roundTo(material.share, 4);
  const framePyramid = pyramid(material.plate, 6, COARSE_LONG_SIDE);
  const levels = framePyramid.map((p, i) => levelOf(p, 2 ** i));

  const report: PoseReport = {
    spec: POSE_SPEC,
    space:
      'frame pixels, y down, origin top-left. (x, y) is where the part image\'s own centre lands; rotationDeg is ' +
      'screen degrees, positive clockwise; scale is frame pixels per part pixel. Reconstruct a part pixel p as ' +
      'centre + scale * R(rotationDeg) * (p - (width/2, height/2)). src/transform.ts converts to Spine world ' +
      '(screenToSpineDegrees, cropToSpineY).',
    images: resolve(options.imagesDir),
    frame: { path: framePath, width: frame.width, height: frame.height, background },
    search: {
      scale: { min: scaleMin, max: scaleMax, steps: scales.length },
      rotation: {
        minDeg: rotMin,
        maxDeg: rotMax,
        // ⚠️ Neither of these is rounded, and every other number in this report
        // is. Rounding them would make the reported ladder a near-copy of the
        // applied one, which is the defect this field exists to close — a window
        // that divides into thirds has angles no decimal place holds. The console
        // rounds for display; the record is exact.
        stepDeg: ladderStep(rotations),
        steps: rotations.length,
        degrees: [...rotations],
      },
      coarse: {
        frameLongSide: COARSE_LONG_SIDE,
        partSpan: COARSE_PART_SPAN,
        strideFraction: (options.coarseGrid ?? COARSE_GRID).strideFraction,
        framePyramid: framePyramid.length,
      },
      maxResidual,
      ambiguity: { absolute: AMBIGUITY_ABSOLUTE, relative: AMBIGUITY_RELATIVE },
    },
    caveats: [
      'No number here is a score and none of them has a pass bar. The residual says how well the placed part ' +
        'explains the frame under it, which is a measure of how far to trust the placement.',
      'Residuals degrade under OCCLUSION. A part drawn behind another has the occluder\'s pixels where its own ' +
        'should be, so its residual rises at the correct placement; `unexplained` is the share of the part that ' +
        'disagrees, and a middling residual with a high `unexplained` usually means "right place, seen through ' +
        'something else" rather than "wrong place". Nothing here solves for depth.',
      'An `ambiguous` part has two or more placements this instrument cannot separate. Both are reported. ' +
        'Choosing between them needs something it cannot see — anatomy, the other frame, or a human.',
      'A `rotationFree` part is self-similar under rotation, so its reported rotation is a placeholder and the ' +
        'value is yours to choose.',
      'The search is bounded to the scale and rotation windows named in `search`, with the part anchor placed ' +
        'only inside the frame canvas. ⚠️ A window that does not contain the true value does NOT reliably ' +
        'refuse: a part shrunk inside the region it came from still explains those pixels, so the answer is the ' +
        'best placement available INSIDE the window and its residual can look reasonable. That is why the window ' +
        'is a reported field — if the numbers surprise you, check it before you trust them. A part whose placement ' +
        'stopped ON a wall of the window lists it in `walls`, whatever its verdict: a refused one also names it in ' +
        '`refusal.detail`, an accepted one beside the value on its console line. That value is where the search was ' +
        'held rather than where it came to rest, and the window is the first thing to move. An empty `walls` is ' +
        'not evidence the truth is inside the window — a placement can settle inside it on another optimum.',
    ],
    parts: [],
  };

  // A window spanning a whole turn contains every angle there is, so nothing is
  // outside it and nothing has to be held inside it.
  const rotationBounds = { min: rotMin, max: rotMax, wraps: rotMax - rotMin >= 360 - 1e-9 };
  for (const path of paths) {
    report.parts.push(
      placePart(
        path,
        frame,
        levels,
        framePyramid,
        scales,
        rotations,
        maxResidual,
        { min: scaleMin, max: scaleMax },
        rotationBounds,
        options.coarseGrid ?? COARSE_GRID,
        options.coarsePolicy ?? 'short-support',
        options.trace,
      ),
    );
  }
  return report;
}

// ---------------------------------------------------------------------------
// the console report
// ---------------------------------------------------------------------------

/**
 * One placement as the console prints it, with the wall each value stands on
 * written beside that value (issue #737) — `scale=2.000 (the ceiling of --scale
 * 0.5,2)` — so the number and the fact that the window chose it are read
 * together. Only an accepted part's own placement is passed walls: a refusal
 * already prints the whole sentence on the line below it.
 */
function placementLine(p: PosePlacement, walls: readonly PoseWall[] = []): string {
  const beside = (axis: PoseWall['axis']): string =>
    walls
      .filter((wall) => wall.axis === axis)
      .map((wall) => ` (${wallClause(wall.axis, wall.edge, wall.window)})`)
      .join('');
  return (
    `x=${p.x.toFixed(1).padStart(7)}  y=${p.y.toFixed(1).padStart(7)}  rot=${p.rotationDeg.toFixed(1).padStart(7)}°${beside('rotation')}  ` +
    `scale=${p.scale.toFixed(3)}${beside('scale')}  residual=${p.residual.toFixed(4)}  unexplained=${(p.unexplained * 100).toFixed(0).padStart(3)}%`
  );
}

export function poseLines(report: PoseReport): string[] {
  const bg = report.frame.background;
  const bgText =
    bg.kind === 'colour' && bg.colour !== null
      ? `rgb(${bg.colour.join(', ')}) over ${(bg.borderShare * 100).toFixed(0)}% of the border ring`
      : bg.kind === 'transparent'
        ? `transparency over ${(bg.borderShare * 100).toFixed(0)}% of the border ring`
        : 'UNKNOWN — the border ring has no dominant colour, so every pixel counts as material and the silhouette ' +
          'signal is gone; residuals here are colour agreement only';
  const lines = [
    `  ..    frame   ${report.frame.path}  (${report.frame.width}x${report.frame.height})`,
    `  ..    ground  ${bgText}`,
    `  ..    parts   ${report.images}  (${report.parts.length} png)`,
    `  ..    search  scale ${report.search.scale.min}–${report.search.scale.max} in ${report.search.scale.steps} step(s) · ` +
      // The step is the ladder's own rather than the constant it was capped at.
      // Printing the constant here is what issue #719 was: a line that said
      // `step 15°` over a window ten degrees wide, which no run had ever walked.
      `${searchRotationClause(report.search.rotation)} · ` +
      `refuse above residual ${report.search.maxResidual}`,
  ];
  const width = Math.max(8, ...report.parts.map((p) => p.part.length));
  for (const part of report.parts) {
    const label = part.part.padEnd(width);
    if (part.placement === null) {
      lines.push(`  REFUSE ${label}  ${part.refusal?.reason ?? 'unplaced'}: ${part.refusal?.detail ?? ''}`);
      continue;
    }
    const tag = part.refusal !== null ? 'REFUSE' : part.ambiguous ? 'AMBIG ' : 'PLACE ';
    lines.push(`  ${tag} ${label}  ${placementLine(part.placement, part.refusal === null ? part.walls : [])}`);
    if (part.coarse !== null) {
      lines.push(
        `         ${' '.repeat(width)}  found on a ${part.coarse.cols}x${part.coarse.rows} anchor grid, ` +
          `step ${part.coarse.stride} at ${part.coarse.reduction}x reduction`,
      );
    }
    if (part.rotationFree) lines.push(`         ${' '.repeat(width)}  rotation is a FREE degree of freedom — the 0° above is a placeholder`);
    part.alternates.forEach((alt, i) => {
      lines.push(`         ${' '.repeat(width)}  alt ${i + 2}: ${placementLine(alt)}`);
    });
    if (part.refusal !== null) lines.push(`         ${' '.repeat(width)}  ${part.refusal.reason}: ${part.refusal.detail}`);
    else if (part.legibility?.reading) lines.push(`         ${' '.repeat(width)}  ambiguous: ${part.legibility.reading}`);
  }
  lines.push('');
  lines.push('  ..    residuals are a trust signal, not a score — nothing here has a pass bar.');
  lines.push('  ..    they degrade under occlusion: a high `unexplained` on a plausible placement usually means');
  lines.push('  ..    the part is drawn behind something, not that it is in the wrong place.');
  return lines;
}
