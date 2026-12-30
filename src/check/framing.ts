import {
  type FramingFit,
  boxWidth,
  boxHeight,
  type ContentBox,
  type BoxPair,
  frameContentBox,
  fitFraming,
  fitSeparation,
  CYCLE_PIXELS,
  fitDistance,
  fitIsSettled,
  applyFit,
  unionBoxes,
  type OffsetGain,
  offsetIsWorthApplying,
} from '../framing.ts';
import type {
  Framing,
  Extent,
  PreparedSet,
  FramingReport,
  DeclaredBoxProbe,
  FramingSource,
  FramingRefinement,
} from './types.ts';
import type { Plate, RGBA } from '../../tools/plate.ts';
import { type Viewport, trimmedUnionBounds, PAD, viewportOfSize, FRAMES_SIDECAR } from '../render_shared.ts';
import { CheckError } from './error.ts';

// ---------------------------------------------------------------------------
// framing
// ---------------------------------------------------------------------------

/**
 * How many render → measure → correct passes the framing is allowed.
 *
 * A faithful candidate settles on the first look. What the old ceiling of 4 read
 * as "a jitter floor by the third or fourth pass" is, measured properly, an
 * **orbit**: on rung 6 the correction repeats with period 4, so passes 4–7 come
 * back as 8–11 and again as 12–15, to within 0.02 px. Stopping at 4 stopped
 * mid-orbit, on whichever phase pass 4 happened to be — and that phase was the
 * worst of the four, framed 0.063 % off the scale the frames were rendered at and
 * worth **5 MAE points** on that shot (8.73 against a pinned 3.50, issue #52).
 *
 * One more pass reaches the orbit's closest phase and takes the same shot to 5.62;
 * 6, 8, 12, 16 and 24 passes all return that same viewport, because `chosen`
 * keeps the closest pass and the orbit has no better one. So the ceiling is raised
 * to two full periods — enough to see every phase of an orbit this size — and
 * `fitSeparation` stops the loop the moment it recognises one, which costs the
 * cycling case one pass rather than four. A shot that is genuinely still
 * converging is unaffected: it settles and breaks out first.
 *
 * ⚠️ This is not a way to reach the right framing. Nothing in an extent fit can
 * be: at the box `frames.json` records — the one the frames were actually drawn
 * at — rung 6's edge residual is 0.41 px rms, **worse** than the 0.23 px the orbit
 * reaches, because the candidate's silhouette genuinely differs and the best fit
 * of two extents is not the best alignment of two pictures (`fitFraming`, "the
 * floor, stated plainly"). That is what `frameByDeclaredBox` is for.
 */
const FRAMING_PASSES = 8;

/**
 * How far the candidate's drawn pixels may sit from the reference's and still be
 * called the same place, in pixels.
 *
 * One pixel, and the margin on either side of it is enormous rather than fine.
 * What this threshold has to separate is a candidate authored in the frames' own
 * world coordinates from one authored in its own, and those differ by an origin
 * or a unit — tens to hundreds of pixels — not by a fraction of one. Rung 6's
 * candidate reads 0.45 px in the declared box; rung 3's mechanical transcription
 * reads 0.07; a rig scaled by 2 % reads about 5 before the scale is taken out and
 * about 0.07 after. Nothing measured so far lands between 1 and 5.
 */
export const COINCIDENT_PIXELS = 1;

/**
 * How far the correction may **reach**, as a fraction of the reference's own
 * content box, for the disagreement to be read as a silhouette rather than as
 * coordinates.
 *
 * ## 🎯 The question this settles, in the terms it is decidable in
 *
 * `COINCIDENT_PIXELS` above answers *"is this candidate in the frames' own
 * coordinates?"* with the worst corner displacement of one similarity fit, and on
 * a candidate whose silhouette is right that is a clean answer: a different origin
 * or a different unit is worth tens to hundreds of pixels, a right one 0.07.
 *
 * It is **not** clean on a candidate whose silhouette differs at the extremes,
 * because `fitFraming` registers extent: a union box a few per cent narrower than
 * the reference's reads as a few per cent of scale, which is arithmetically the
 * same displacement a units error gives. Rung 7 is that case twice over — the
 * candidate's setup box lands on the reference's **to the pixel** and it is
 * refused on all twelve sets — and the refusal is not free: pinned to the declared
 * box, that candidate reads better on **every one** of its twelve sets, by 0.28 to
 * 2.01 MAE over the reference's own pixels (issue #194).
 *
 * ## Two conditions, because one is not enough — measured
 *
 * The fixtures that must keep being refused are `selftest` C04 (the same rig at
 * 2 % different units, which the framing must stay blind to) and C06 (the same rig
 * 300 units away, which is the ordinary candidate under the ladder's honesty
 * rule). Probed at the declared box, per set:
 *
 * | candidate | correction | correction ÷ reference box | rms |
 * | --- | --- | --- | --- |
 * | rung 3, faithful | 0.08 px | 0.03 % | 0.10 px |
 * | rung 3, x1.02 units (C04) | 2.60–3.65 px | 1.1–1.6 % | **0.20–0.27 px** |
 * | rung 3, one part +20 units (C12) | 2.07–2.11 px | 0.9–1.8 % | **0.53–0.83 px** |
 * | rung 3, +300 units (C06) | 40.32 px | **17.2 %** | 44.15 px |
 * | rung 7, twelve sets | 1.67–13.02 px | 0.18–1.4 % | **3.32–16.85 px** |
 *
 * ⚠️ The obvious single clause — *"take it when the fit admits it cannot explain
 * what it asks for", `rms ≥ distance`* — was written first and **is wrong**: the
 * moved rig draws partly outside the declared box, so its content box is truncated
 * and the fit is garbage with a 44 px residual. That reads 1.09 against the
 * faithful candidate's own 1.25 and takes the box, framing a rig 300 units away as
 * though it were in the frames' coordinates (MAE 144). C06 caught it, which is
 * what C06 is for.
 *
 * ⇒ Both halves have to be asserted, and each carries its own margin:
 *
 * - **the correction reaches no further than `EXTENT_SPREAD_REACH` of the
 *   reference's own content box** — the two shots are in the same *place*. This is
 *   the half C06 fails: 17.2 % against a 5 % ceiling, with rung 7 at 1.4 %, so the
 *   line is 3.4x clear on both sides. Relative to the shot rather than in pixels,
 *   because a pixel count would have to be re-derived for every frame size;
 * - **and one similarity still cannot put the two shots on each other**, which is
 *   `rms` past `COINCIDENT_PIXELS` — the same pixel the report already warns at
 *   (*"no single scale and offset puts the two shots on each other — they are
 *   different shapes, not the same shape misframed"*). This is the half that says
 *   *silhouette*, and it is the half C04 fails: a pure difference of units is a
 *   similarity, so the fit absorbs it **exactly** and leaves 0.27 px where rung 7
 *   leaves 3.32 at its quietest. 3.3x clear above, 3.7x clear below.
 *
 * ⚠️ **What this deliberately does not do is widen `COINCIDENT_PIXELS`.** A plain
 * tolerance of "a few px at the extremes" accepts C04, whose whole point is that
 * the framing must stay blind to units and must not pay a fit's floor for a
 * candidate with no silhouette disagreement to plead. Both halves fire only on
 * evidence the fit itself produced, and `DeclaredBoxProbe` makes the report say
 * which clause decided, with its numbers.
 *
 * ⚠️ **What it leaves open, stated rather than hidden**: a candidate whose units
 * are off by *less* than this reach AND whose silhouette genuinely differs is
 * taken, and pays that scale error inside the declared box instead of having it
 * absorbed by a fit. On the shots measured that is a few pixels either way, the
 * same order as the fit's own floor — and the probe line prints the correction it
 * declined to apply, so the trade is visible rather than silent. `--viewport` and
 * `--framing shared` both override it.
 */
export const EXTENT_SPREAD_REACH = 0.05;

/**
 * The two content boxes in world units, each divided by its own render scale.
 *
 * `null` without a sidecar: the reference's scale is the only thing that makes
 * its pixels into units, and a frame set that predates `frames.json` does not
 * record one. Inventing a default there would print a number that looks measured.
 */
export function extentsOf(
  fit: FramingFit,
  candidateScale: number,
  referenceViewport: Framing | null,
): { candidate: Extent; reference: Extent; ratio: number } | null {
  if (!referenceViewport || candidateScale <= 0 || referenceViewport.scale <= 0) return null;
  const candidate = {
    width: boxWidth(fit.candidate) / candidateScale,
    height: boxHeight(fit.candidate) / candidateScale,
  };
  const reference = {
    width: boxWidth(fit.reference) / referenceViewport.scale,
    height: boxHeight(fit.reference) / referenceViewport.scale,
  };
  const area = reference.width * reference.height;
  // Area rather than either side: one ratio for a shot whose two axes can differ.
  const ratio = area > 0 ? Math.sqrt((candidate.width * candidate.height) / area) : 1;
  return { candidate, reference, ratio };
}

/**
 * The two content boxes of every frame that has both, in one array.
 *
 * Per frame rather than unioned, because that is what the fit is made from — see
 * `fitFraming`. `referenceBoxes` is indexed the same way `prepared.flatMap(pairs)`
 * is, which is the order it was built in.
 */
export function pairUpBoxes(
  prepared: PreparedSet[],
  pages: Map<string, Plate>,
  viewport: Viewport,
  background: RGBA,
  level: number,
  referenceBoxes: Array<ContentBox | null>,
): BoxPair[] {
  const out: BoxPair[] = [];
  let at = 0;
  for (const p of prepared) {
    for (const pair of p.pairs) {
      const reference = referenceBoxes[at++];
      const candidate = frameContentBox(pair.frame, pages, viewport, background, level);
      if (candidate && reference) out.push({ candidate, reference });
    }
  }
  return out;
}

/** One measured pass of the framing loop. */
interface FramingPass {
  viewport: Viewport;
  fit: FramingFit;
  distance: number;
}

/** A framing for one run of sets: the box, and what it still leaves over. */
interface FramedSets {
  viewport: Viewport;
  report: Omit<FramingReport, 'units'>;
}

/** A chain of passes and why it stopped. */
interface FramingChain {
  passes: FramingPass[];
  settled: boolean;
  cycled: boolean;
}

/**
 * Render → measure → correct, from one starting viewport, until it stops.
 *
 * ## Why it iterates
 *
 * The correction is measured on a render, and applying it changes the render it
 * was measured on. One pass leaves the candidate close; a second measures what is
 * left. It stops as soon as the correction is the identity to within
 * `SETTLED_PIXELS`, which for a faithful candidate is the first look.
 *
 * ## And why it also watches for an orbit
 *
 * When the fit has no fixed point on a shot — which happens whenever the
 * candidate's silhouette genuinely differs, because the fit registers extent and
 * extent is not alignment — the sequence does not wander and does not converge. It
 * **cycles**, and every further pass re-measures a state it has already been in at
 * the cost of a full re-render of every frame. `fitSeparation` recognises that in
 * one comparison per pass, so a cycling shot stops one pass after its orbit closes
 * instead of burning the whole budget, and the report can say which of the two
 * happened. Rung 6 cycles with period 4 (issue #52).
 */
function runFramingChain(
  seed: Viewport,
  prepared: PreparedSet[],
  pages: Map<string, Plate>,
  referenceBoxes: Array<ContentBox | null>,
  background: RGBA,
  level: number,
  pixelWidth: number,
  pixelHeight: number,
  cap: number,
): FramingChain {
  let viewport = seed;
  const passes: FramingPass[] = [];
  for (let pass = 1; pass <= cap; pass++) {
    const boxes = pairUpBoxes(prepared, pages, viewport, background, level, referenceBoxes);
    // A viewport the candidate draws nothing into ends the chain rather than
    // failing it, and both ways of reaching one are real. The declared box gets
    // there on its first pass whenever the candidate is authored somewhere else
    // entirely — rung 1's `drop` candidate is nowhere near the frames' own world
    // box — which is the declared path being refused, not an error. And a chain
    // that does not converge can walk its own box off its content later on, where
    // the answer is the closest pass already measured. The caller decides what an
    // empty chain means; only the fitted path treats it as a failure.
    if (boxes.length === 0) return { passes, settled: false, cycled: false };
    const fit = fitFraming(boxes);
    const cycled = passes.some((seen) => fitSeparation(fit, seen.fit) < CYCLE_PIXELS);
    passes.push({ viewport, fit, distance: fitDistance(fit) });
    if (fitIsSettled(fit)) return { passes, settled: true, cycled: false };
    if (cycled) return { passes, settled: false, cycled: true };
    viewport = applyFit(viewport, fit, pixelWidth, pixelHeight);
  }
  return { passes, settled: false, cycled: false };
}

/**
 * The pass whose correction is closest to the identity.
 *
 * ⚠️ The **closest** pass rather than the last, and the viewport handed back is
 * therefore one that was actually MEASURED, with the fit beside it being what it
 * still leaves over — never a correction applied on the way out and never looked
 * at. Near the answer the correction can jitter or orbit instead of converging, so
 * taking the last pass would hand back whichever phase the loop happened to stop
 * on, and applying one more unverified correction is a coin flip. A report that
 * describes a viewport nobody rendered is worse than a slightly worse viewport.
 */
function closestPass(chain: FramingChain): FramingPass {
  let best = chain.passes[0];
  for (const pass of chain.passes) if (pass.distance < best.distance) best = pass;
  return best;
}

/**
 * Put the candidate's drawn pixels on the reference's drawn pixels.
 *
 * Two ways in, and the second is tried first because when it applies it is exact
 * rather than estimated — see `frameByDeclaredBox`. The fitted path is the general
 * one and the only one available without a sidecar.
 *
 * ## Why the fitted start is trimmed
 *
 * The starting box is the union of the posed quads **trimmed to their opaque
 * texels**, not the quads themselves. It is only a starting point — the framing is
 * fitted on rendered pixels either way — but the fit's landing point depends on
 * where it starts, so a start that moved with an invisible margin would leave the
 * margin able to move the answer after all, by a fraction of a pixel instead of by
 * two. With the trim, art padded on both sides is byte-identical work: same start,
 * same passes, same numbers. `selftest` C03 asserts exactly that.
 */
export function frameCandidate(
  prepared: PreparedSet[],
  pages: Map<string, Plate>,
  referenceBoxes: Array<ContentBox | null>,
  background: RGBA,
  level: number,
  pixelWidth: number,
  pixelHeight: number,
  referenceViewport: Framing | null,
): FramedSets & { probe: DeclaredBoxProbe | null } {
  const declared = frameByDeclaredBox(
    prepared,
    pages,
    referenceBoxes,
    background,
    level,
    pixelWidth,
    pixelHeight,
    referenceViewport,
  );
  // The declared-box probe measures every frame in `frames.json`'s own box
  // whether or not it ends up being used, and that measurement is the only one
  // taken in a box every set shares. Handing it back is what lets a per-shot run
  // report `sharedFit` without a second render — see `CheckReport.sharedFit`.
  if (declared.framed) return { ...declared.framed, probe: declared.probe };

  const chain = runFramingChain(
    seedFromGeometry(prepared, pages, referenceBoxes, pixelWidth, pixelHeight),
    prepared,
    pages,
    referenceBoxes,
    background,
    level,
    pixelWidth,
    pixelHeight,
    FRAMING_PASSES,
  );
  if (chain.passes.length === 0) {
    throw new CheckError('the candidate drew no pixel in any frame that was compared');
  }
  const chosen = closestPass(chain);
  return {
    viewport: chosen.viewport,
    report: {
      fit: chosen.fit,
      passes: chain.passes.length,
      settled: chain.settled,
      source: 'derived',
      cycled: chain.cycled,
      agrees: chosen.distance <= COINCIDENT_PIXELS,
      applied: true,
      // Filled in by the refined pass, which runs once the box is decided.
      refinement: null,
    },
    probe: declared.probe,
  };
}

/**
 * The starting viewport, from the candidate's own posed geometry laid onto the
 * reference's own drawn extent.
 *
 * ## Why the reference's extent and not the frame
 *
 * The seed used to scale the candidate's trimmed quads to **fill the frame**, and
 * that is an assumption about the reference: that the shot its frames show was
 * framed around itself. Over a whole skeleton root it holds well enough, because
 * the sidecar's one box was chosen to hold every set. Over one SHORT set it can be
 * badly wrong — rung 3's `light` covers about half of the box its frames were
 * rendered in, so filling the frame starts it near 2x too large, and the chain
 * walks that back by only a few per cent a pass: `--frames <root>/light` on a
 * candidate in its own coordinates read **MAE 141** with a framing 65 % off, after
 * spending its whole pass budget (issue #100).
 *
 * The reference's own content box is already measured, on the same frames, with
 * the same predicate — it is what the fit is trying to reach. Starting there costs
 * nothing and starts the chain where it used to end up: the same shot now settles
 * on the first or second pass.
 *
 * The scale matches the two boxes by **area** rather than by either side, because
 * a candidate whose silhouette differs has two different side ratios and picking
 * one of them would seed the chain with that difference as a scale error.
 *
 * ⚠️ Falls back to filling the frame when there is no reference box to aim at —
 * every frame unreadable, or a set with nothing on disk.
 */
function seedFromGeometry(
  prepared: PreparedSet[],
  pages: Map<string, Plate>,
  referenceBoxes: Array<ContentBox | null>,
  pixelWidth: number,
  pixelHeight: number,
): Viewport {
  const quads = trimmedUnionBounds(
    prepared.map((p) => p.pairs.map((pair) => pair.frame)),
    pages,
  );
  if (!Number.isFinite(quads.minX)) {
    throw new CheckError('the candidate posed no drawable attachment in any frame that was compared');
  }
  const pad = Math.max(quads.maxX - quads.minX, quads.maxY - quads.minY) * PAD;
  const world = {
    minX: quads.minX - pad,
    minY: quads.minY - pad,
    maxX: quads.maxX + pad,
    maxY: quads.maxY + pad,
  };
  const worldWidth = world.maxX - world.minX;
  const worldHeight = world.maxY - world.minY;

  let reference: ContentBox | null = null;
  for (const box of referenceBoxes) reference = unionBoxes(reference, box);
  if (reference !== null && boxWidth(reference) > 0 && boxHeight(reference) > 0) {
    // The reference's box is the trimmed content, so pad it the same way the
    // candidate's is before the two are matched — otherwise the pad is a scale
    // error the chain then has to undo.
    const refWidth = boxWidth(reference) * (1 + 2 * PAD);
    const refHeight = boxHeight(reference) * (1 + 2 * PAD);
    const scale = Math.sqrt((refWidth * refHeight) / (worldWidth * worldHeight));
    const left = reference.left - boxWidth(reference) * PAD;
    const top = reference.top - boxHeight(reference) * PAD;
    // `projector` is px = (wx - minX)·k and py = (maxY - wy)·k, so putting the
    // candidate's padded box on the reference's is one subtraction per axis.
    const minX = world.minX - left / scale;
    const maxY = world.maxY + top / scale;
    return viewportOfSize(minX, maxY - pixelHeight / scale, pixelWidth / scale, pixelHeight / scale, scale, pixelWidth, pixelHeight);
  }

  const maxSide = Math.max(pixelWidth, pixelHeight);
  return viewportOfSize(
    world.minX,
    world.minY,
    worldWidth,
    worldHeight,
    maxSide / Math.max(worldWidth, worldHeight),
    pixelWidth,
    pixelHeight,
  );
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
 * [`docs/AUTHORING.md`](../docs/AUTHORING.md) §9 already tells an author to hand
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
  // and the comment above the constant records the fixture that proves it.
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

/**
 * What to do with the offset a scan found, given how the box was chosen.
 *
 * The whole judgement of `FramingRefinement` in one function, so that "a fitted
 * box is corrected and an exact one is only reported" is a single readable rule
 * rather than a condition spread over three call sites.
 */
export function refinementOf(gain: OffsetGain | null, source: FramingSource): FramingRefinement | null {
  if (gain === null) return null;
  const shape = {
    dx: gain.dx,
    dy: gain.dy,
    before: gain.identity,
    after: gain.best,
    radius: gain.radius,
    frames: gain.frames,
  };
  if (gain.dx === 0 && gain.dy === 0) return { ...shape, applied: false, declined: 'identity' };
  if (!offsetIsWorthApplying(gain)) return { ...shape, applied: false, declined: 'below-threshold' };
  if (source === 'pinned') return { ...shape, applied: false, declined: 'pinned' };
  if (source === 'declared') return { ...shape, applied: false, declined: 'box-is-exact' };
  return { ...shape, applied: true, declined: null };
}

/**
 * What the framing pass concluded, in the words that tell the three cases apart.
 *
 * The distinction the report used to be missing (issue #52): "did not settle, and
 * the two shots are nevertheless in the same place" is the tool reaching its own
 * floor, "did not settle, and they are not" is a finding about the candidate, and
 * "the correction is cycling" says more passes cannot change either answer.
 */
export function framingNotes(report: Omit<FramingReport, 'units'>, probe: DeclaredBoxProbe | null): string[] {
  if (report.source === 'declared' && probe !== null && probe.clause === 'extent-spread') {
    // ⭐ The tolerance states itself. A clause that widens what `check` accepts
    // and says nothing about having done so would be the same defect the
    // framing line was built to close: a number without its convention.
    return [
      `the candidate's world box was taken from ${FRAMES_SIDECAR} rather than fitted even though the two content ` +
        `boxes do NOT coincide — the EXTENT-SPREAD tolerance engaged. A fit at that box asks to move the candidate ` +
        `${probe.distance.toFixed(2)} px, which reaches less than the ${probe.reach.toFixed(2)} px this clause allows ` +
        `(${(EXTENT_SPREAD_REACH * 100).toFixed(0)}% of the reference's own content box), and it leaves ` +
        `${probe.rms.toFixed(2)} px rms across the frames' edges — so no single scale and offset puts the two shots ` +
        `on each other, over ${probe.frames} frame(s). A difference of origin or of units IS a similarity and would ` +
        "be absorbed exactly; a residual this size is a SILHOUETTE difference at the extremes, and the frames' own " +
        "box is where the frames were drawn whatever this candidate's outline does out there. ⇒ Read the `union " +
        'residual` and `aspect` on the framing line as the finding; the box below is exact and carries no fit floor. ' +
        'Pass --viewport to override, or --framing shared to measure every set in the fitted box instead.',
    ];
  }
  if (report.source === 'declared') {
    return [
      `the candidate's world box was taken from ${FRAMES_SIDECAR} rather than fitted, because rendering it into ` +
        `that box put its own drawn pixels on the reference's to within ${report.fit.rms.toFixed(2)} px rms — so ` +
        "the candidate is authored in the frames' own coordinates, measured rather than assumed, and the box they " +
        'were rendered at is exact where a fit of it is an estimate. The framing line below is still measured; what ' +
        `it leaves over is the extent fit's own floor${report.settled ? '' : ', which is why it does not read as the identity'}. ` +
        'Pass --viewport to override.',
    ];
  }
  const refused =
    probe === null || probe.clause !== 'coordinates'
      ? []
      : [
          `${FRAMES_SIDECAR}'s own box was refused for this set: a fit at it asks to move the candidate ` +
            `${probe.distance.toFixed(2)} px — ${probe.distance > probe.reach ? `further than the ${probe.reach.toFixed(2)} px the extent-spread tolerance reaches` : `and explains all but ${probe.rms.toFixed(2)} px rms of it, which a silhouette difference cannot be`}` +
            ` — over ${probe.frames} frame(s). That is what a different origin or a different unit looks like, so ` +
            'this candidate is in its own coordinates and is framed by the fitted path, which is blind to units by ' +
            "design and pays the extent fit's own floor for it.",
        ];
  if (report.settled) return refused;
  const how = report.cycled
    ? `the framing correction fell into a repeating orbit after ${report.passes} pass(es) rather than settling, so ` +
      'more passes cannot help: the fit has no fixed point on this shot'
    : `the framing did not settle in ${report.passes} pass(es)`;
  return [
    ...refused,
    report.agrees
      ? `${how}. The two content boxes nevertheless agree to within ${report.fit.rms.toFixed(2)} px rms, so this is ` +
        "the fit's own floor and not a shape mismatch — the fit registers extent, and on a silhouette that differs " +
        'anywhere the best fit of the extents is not the best alignment of the pictures. Pass --viewport to pin the ' +
        'box when you know your own coordinates.'
      : `${how}, and the two content boxes do not agree either — the correction below is what is left over after ` +
        'the closest pass. A residual much larger than a pixel means the two shots are different shapes, which is ' +
        'a finding about the candidate rather than about the loop.',
  ];
}
