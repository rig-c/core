import {
  applyFit, boxHeight, boxWidth, CYCLE_PIXELS, fitDistance, fitFraming, fitIsSettled, fitSeparation,
  unionBoxes, type ContentBox, type FramingFit,
} from '../../framing.ts';
import { PAD, trimmedUnionBounds, viewportOfSize, type Viewport } from '../../render_shared.ts';
import type { Plate, RGBA } from '../../../tools/plate.ts';
import { CheckError } from '../error.ts';
import type { DeclaredBoxProbe, Framing, PreparedSet } from '../types.ts';
import { checkPairing, pairUpBoxes } from './boxes.ts';
import { frameByDeclaredBox, type FramedSets } from './declared.ts';
import { COINCIDENT_PIXELS } from './thresholds.ts';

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

/** One measured pass of the framing loop. */
interface FramingPass {
  viewport: Viewport;
  fit: FramingFit;
  distance: number;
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
  // Without a declared box the seed is the first reader of the parallel arrays.
  checkPairing(prepared, referenceBoxes);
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
