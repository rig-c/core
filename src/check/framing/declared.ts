import { boxHeight, boxWidth, fitDistance, fitFraming, fitIsSettled, type ContentBox } from '../../framing.ts';
import { viewportOfSize, type Viewport } from '../../render_shared.ts';
import type { Plate, RGBA } from '../../../tools/plate.ts';
import type { DeclaredBoxProbe, Framing, FramingReport, PreparedSet } from '../types.ts';
import { pairUpBoxes } from './boxes.ts';
import { COINCIDENT_PIXELS, EXTENT_SPREAD_REACH } from './thresholds.ts';

/** A framing for one run of sets: the box, and what it still leaves over. */
export interface FramedSets {
  viewport: Viewport;
  report: Omit<FramingReport, 'units'>;
}

/**
 * The box `frames.json` records, used as the candidate's own — when, and only
 * when, the candidate's pixels are measured to land in it.
 *
 * ## 🔒 This is not reading the answer
 *
 * The thing the honesty rule protects is the reference **skeleton** — its bones,
 * its keys, its curves — and none of that is here. `frames.json` is a sidecar
 * `check` already reads, whose `viewport` it already prints, and which
 * [`docs/AUTHORING.md`](../../../docs/AUTHORING.md) §9 already tells an author to hand
 * back through `--viewport`. What changes is only that the tool now *checks* the
 * condition the guide asks the author to assert, instead of requiring them to
 * notice it and type it.
 *
 * ## Why a declared box beats a fitted one
 *
 * A fit is an estimate with a floor. `fitFraming` registers two shots by their
 * **extent**, so when the candidate's silhouette genuinely differs the best fit of
 * the extents is about a third of a pixel away from the best alignment of the
 * pictures — and on a small high-contrast shot a third of a pixel is several MAE.
 * Rung 6 measures that floor as a 5-point tax: 8.73 fitted against 3.50 in the box
 * the frames were actually drawn at, with every content box, residual and rms
 * under the method's own noise (issue #52).
 *
 * The declared box has no such floor. It is not an estimate of where the frames
 * were drawn; it is where they were drawn. So the only question is whether it
 * applies to *this* candidate, and that is one measurement: render the candidate
 * into the declared box, fit, and keep the box when the correction it asks for is
 * under `COINCIDENT_PIXELS`. Nothing is corrected and nothing is iterated —
 * either the candidate is in the frames' coordinates or it is not.
 *
 * ⚠️ **Correcting the declared box makes it worse, measured.** The obvious extra
 * step — accept it, then run the usual passes from there to polish — was written
 * and measured, and it walks off the answer: rung 5's candidate, whose author
 * matched the reference's world box by hand, reads **4.35** at the declared box and
 * **6.24** after three refining passes, and 4.35 is the figure `fitFraming` records
 * as this shot's correct framing. Rung 6 reads 3.50 at the box and drifts the same
 * way. The refinement is the extent fit, and the extent fit is exactly what the
 * declared box is here to avoid.
 *
 * A candidate authored in its own coordinates — the ordinary case, and the one the
 * ladder's honesty rule guarantees — misses by a wide margin and is framed by the
 * fitted path exactly as before. Rung 3's candidate put its origin on the pendulum's
 * pivot and the reference put its own elsewhere; in the declared box that candidate
 * reports MAE 146/255, and its fit says so long before the pixels are ever compared.
 * Rung 1's `drop` candidate draws nothing at all in the declared box.
 *
 * ⚠️ So does a rig in the frames' coordinates at **different units**, which is a
 * choice the framing must stay blind to (`selftest` C04). It is refused here and
 * framed by the fitted path, where the blindness lives — and it therefore pays the
 * fit's floor where a same-units candidate does not. Recovering the unit from the
 * fit and scaling the declared box by it was measured too: on a rig scaled by 2 %
 * it recovers 1.0196 against a true 1.02 and lands two thirds of the way back, which
 * is more machinery for a case no candidate in the corpus has and still not exact.
 */
export function frameByDeclaredBox(
  prepared: PreparedSet[],
  pages: Map<string, Plate>,
  referenceBoxes: Array<ContentBox | null>,
  background: RGBA,
  level: number,
  pixelWidth: number,
  pixelHeight: number,
  referenceViewport: Framing | null,
): { framed: FramedSets | null; probe: DeclaredBoxProbe | null } {
  if (!referenceViewport || referenceViewport.scale <= 0) return { framed: null, probe: null };
  const viewport = viewportOfSize(
    referenceViewport.x,
    referenceViewport.y,
    referenceViewport.width,
    referenceViewport.height,
    referenceViewport.scale,
    pixelWidth,
    pixelHeight,
  );
  const boxes = pairUpBoxes(prepared, pages, viewport, background, level, referenceBoxes);
  // Nothing drawn in the declared box is the loudest possible "not these
  // coordinates", not a failure: rung 1's `drop` candidate is nowhere near it.
  if (boxes.length === 0) {
    return {
      framed: null,
      probe: { distance: 0, rms: 0, reach: 0, frames: 0, taken: false, clause: 'no-pixels' },
    };
  }
  const fit = fitFraming(boxes);
  const distance = fitDistance(fit);
  const reach = EXTENT_SPREAD_REACH * Math.max(boxWidth(fit.reference), boxHeight(fit.reference));
  // The two clauses, in the order they are decidable — see `EXTENT_SPREAD_REACH`.
  // The first is a measurement of coincidence; the second needs BOTH of its halves,
  // and the comment on the constant records the fixture that proves it.
  const clause =
    distance <= COINCIDENT_PIXELS
      ? 'coincident'
      : distance <= reach && fit.rms > COINCIDENT_PIXELS
        ? 'extent-spread'
        : 'coordinates';
  const probe: DeclaredBoxProbe = {
    distance,
    rms: fit.rms,
    reach,
    frames: fit.frames,
    taken: clause !== 'coordinates',
    clause,
  };
  if (!probe.taken) return { framed: null, probe };
  return {
    framed: {
      viewport,
      report: {
        fit,
        passes: 1,
        settled: fitIsSettled(fit),
        source: 'declared',
        cycled: false,
        // A measurement, not a constant: under the extent-spread clause the two
        // content boxes do NOT coincide, and a report that said they did would be
        // hiding the very disagreement that clause was invoked to name.
        agrees: distance <= COINCIDENT_PIXELS,
        applied: true,
        refinement: null,
      },
    },
    probe,
  };
}
