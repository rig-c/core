import { type Plate } from '../../../tools/plate.ts';
import { hypot2 } from '../../numeric.ts';
import { floorSide, legibilityReading, repeatedPlaces } from '../legibility.ts';
import { measure, normaliseDegrees, roundTo, toPlacement, type Candidate } from '../objective.ts';
import { partTexture, type Level } from '../pixels.ts';
import { AMBIGUITY_ABSOLUTE, AMBIGUITY_RELATIVE, MAX_ALTERNATES } from '../settings.ts';
import { type PosePart, type PoseTrace } from '../types.ts';
import { placementWalls, wallClause, windowEdgeNote } from '../window.ts';
import { type PartMaterial } from './part.ts';

export function reportPlacements(
  base: PosePart,
  material: PartMaterial,
  level: Level,
  plate: Plate,
  candidates: Candidate[],
  maxResidual: number,
  scaleBounds: { min: number; max: number },
  rotationBounds: { min: number; max: number; wraps: boolean },
  trace?: PoseTrace,
): PosePart {
  const { part, width: tw, height: th, weight, anchorX, anchorY, span } = material;
  const { part: name, rotationFree } = base;
  // Measured at full resolution over every pixel, then de-duplicated: two
  // candidates that walked to the same optimum are one answer, not two.
  const measured = candidates.map((cand) => ({ cand, placement: toPlacement(part, anchorX, anchorY, cand, measure(level, plate, part, anchorX, anchorY, cand)) }));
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
    opaqueShare: roundTo(weight / (tw * th), 4),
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
