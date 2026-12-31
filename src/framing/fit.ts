import { hypot2 } from '../numeric.ts';
import { boxHeight, boxWidth, type ContentBox, unionBoxes } from './content.ts';

/** One frame's two content boxes: what the candidate drew, and what is on disk. */
export interface BoxPair {
  candidate: ContentBox;
  reference: ContentBox;
}

/** What framing the candidate cost, and what it could not absorb. */
export interface FramingFit {
  /** The candidate's content box, unioned over every frame compared. */
  candidate: ContentBox;
  /** The reference frames' content box, over the same frames. */
  reference: ContentBox;
  /** How many frames the fit was made from. */
  frames: number;
  /**
   * Uniform scale carrying candidate pixels onto reference pixels.
   *
   * `> 1` means the candidate's content is SMALLER than the reference's and was
   * scaled up to meet it; `1` means the two agree.
   */
  scale: number;
  /** Translation in frame pixels, applied after the scale. */
  dx: number;
  dy: number;
  /** RMS of what the fit left over, across every edge of every frame, in pixels. */
  rms: number;
  /** What one uniform scale could not absorb on the union box: `scale·w − W`. */
  residualWidth: number;
  residualHeight: number;
  /** Candidate aspect ÷ reference aspect − 1, on the union box. */
  aspectError: number;
}

function checkBox(where: string, box: ContentBox): void {
  const width = boxWidth(box);
  const height = boxHeight(box);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`${where} box is ${width}x${height}, expected finite positive width and height`);
  }
}

/**
 * The similarity transform mapping the candidate's content onto the reference's,
 * by least squares over **every edge of every frame**.
 *
 * ## Why every frame, and not the union box
 *
 * The first version of this fitted one union box to the other, and that is still
 * an extreme-value statistic — it just moved the fragility from an invisible quad
 * corner to a visible pixel. Rung 5 demonstrates it: that candidate's runner has
 * rigid limbs where the reference's fly off the body, so on a handful of frames it
 * reaches about 1.5 px further left than anything in the reference does. Framing on
 * the union let those few frames rescale all 322 of them, and the reported MAE went
 * **4.35 → 19.7** against a viewport that is known to be right.
 *
 * Fitting over every frame gives each frame's four edges one vote out of `4N`, so
 * a pose that overreaches on three frames moves the framing by about `3/N` of what
 * it used to. What that overreach *should* do — and now does — is show up in the
 * residual, where it reads as "your shot covers more ground than the reference's".
 *
 * ## The derivation
 *
 * With `T(p) = s·p + t` the optimal `t` always centres the two clouds, so with `x`
 * the candidate's edge positions and `X` the reference's,
 *
 *   s = [Σ(x−x̄)(X−X̄) + Σ(y−ȳ)(Y−Ȳ)] / [Σ(x−x̄)² + Σ(y−ȳ)²]
 *
 * x and y pooled into one sum because the scale is uniform, with their own means
 * because the translation is not. The single-box case is this with `N = 1`.
 *
 * ## What it deliberately does NOT do: throw outliers away
 *
 * Four robust variants were written and measured against the five ladder
 * candidates and the selftest fixture — sigma trimming, Tukey IRLS, a median
 * estimator, and dropping whichever of the four edge kinds disagrees with the
 * other three. None of them beat plain least squares across the set, and two were
 * clearly worse on the one shot where a correct viewport is known (rung 5, whose
 * author matched the reference's world box by hand): 8.60 trimmed and 13.4 IRLS
 * against 12.5 plain, where the correct framing scores 4.35. The simplest
 * estimator that no single frame can move is the one that ships.
 *
 * ## The floor, stated plainly
 *
 * This registers two shots by their **extent**, and when the candidate's
 * silhouette genuinely differs the best fit of the extents is not the best
 * alignment of the pictures. Measured on rung 5: at the viewport known to be
 * right, the candidate's top edge sits 0.2 px inside the reference's, and the fit
 * spends 0.1 % of scale and a quarter-pixel of offset absorbing it — which costs
 * more than leaving it. That shot moves 1.35 MAE per 0.065 px of viewport, so a
 * framing good to a third of a pixel is worth several MAE there and nothing at all
 * on rung 4. The residual line says when this is happening (`union residual`
 * larger than a pixel, or `rms` above one) and `--viewport` pins the box when an
 * author knows better.
 *
 * ⚠️ What least squares cannot do is make two different shapes agree. If the
 * candidate covers a different extent the fit splits the difference, and the
 * leftover is reported as `residualWidth`/`residualHeight` and `rms` — computed
 * over **every** edge, trimmed ones included — rather than being silently spent.
 * That residual is the number that says "something is a different size, or is in
 * one shot and not the other", which used to arrive disguised as MAE.
 */
export function fitFraming(pairs: BoxPair[]): FramingFit {
  if (pairs.length === 0) throw new Error('fitFraming needs at least one frame to fit');
  const xs: Array<[number, number]> = [];
  const ys: Array<[number, number]> = [];
  let candidate: ContentBox | null = null;
  let reference: ContentBox | null = null;
  for (const [index, pair] of pairs.entries()) {
    checkBox(`fitFraming pair ${index} candidate`, pair.candidate);
    checkBox(`fitFraming pair ${index} reference`, pair.reference);
    xs.push([pair.candidate.left, pair.reference.left], [pair.candidate.right, pair.reference.right]);
    ys.push([pair.candidate.top, pair.reference.top], [pair.candidate.bottom, pair.reference.bottom]);
    candidate = unionBoxes(candidate, pair.candidate);
    reference = unionBoxes(reference, pair.reference);
  }
  const mean = (v: Array<[number, number]>, i: 0 | 1): number => v.reduce((a, p) => a + p[i], 0) / v.length;
  const xBar = mean(xs, 0);
  const XBar = mean(xs, 1);
  const yBar = mean(ys, 0);
  const YBar = mean(ys, 1);
  let numerator = 0;
  let denominator = 0;
  for (const [x, X] of xs) {
    numerator += (x - xBar) * (X - XBar);
    denominator += (x - xBar) ** 2;
  }
  for (const [y, Y] of ys) {
    numerator += (y - yBar) * (Y - YBar);
    denominator += (y - yBar) ** 2;
  }
  if (!Number.isFinite(denominator) || denominator <= 0) {
    throw new Error(`fitFraming candidate variance sum is ${denominator}, expected a finite positive sum`);
  }
  const scale = numerator / denominator;
  const dx = XBar - scale * xBar;
  const dy = YBar - scale * yBar;
  let squared = 0;
  for (const [x, X] of xs) squared += (scale * x + dx - X) ** 2;
  for (const [y, Y] of ys) squared += (scale * y + dy - Y) ** 2;

  const c = candidate as ContentBox;
  const r = reference as ContentBox;
  const candidateAspect = boxWidth(c) / boxHeight(c);
  const referenceAspect = boxWidth(r) / boxHeight(r);
  if (!(referenceAspect > 0) || !Number.isFinite(referenceAspect)) {
    throw new Error(`fitFraming reference aspect is ${referenceAspect}, expected a finite positive ratio`);
  }
  const fit = {
    candidate: c,
    reference: r,
    frames: pairs.length,
    scale,
    dx,
    dy,
    rms: Math.sqrt(squared / (xs.length + ys.length)),
    residualWidth: scale * boxWidth(c) - boxWidth(r),
    residualHeight: scale * boxHeight(c) - boxHeight(r),
    aspectError: candidateAspect / referenceAspect - 1,
  };
  for (const key of ['scale', 'dx', 'dy', 'rms', 'residualWidth', 'residualHeight', 'aspectError'] as const) {
    if (!Number.isFinite(fit[key])) throw new Error(`fitFraming ${key} is ${fit[key]}, expected a finite measurement`);
  }
  return fit;
}

/**
 * How far from the identity a fit may be and still be called settled, in pixels.
 *
 * A tenth of a pixel, because that is roughly the floor of the method: a content
 * box read off a rendered grid is quantised, and the sub-pixel edge estimate
 * recovers a fraction of that rather than all of it. Chasing below this is
 * chasing the measurement, and the loop starts jittering instead of converging.
 */
export const SETTLED_PIXELS = 0.1;

/** Is this fit close enough to the identity that another pass would only add noise? */
export function fitIsSettled(fit: FramingFit): boolean {
  return fitDistance(fit) < SETTLED_PIXELS;
}

/**
 * How far applying this fit would move the content, in pixels: the worst of its
 * four box corners.
 *
 * Not `|scale − 1|` and not `|t|` — either alone is misleading, because the
 * translation is chosen to centre the boxes and therefore *cancels* part of the
 * scale. What an author cares about, and what the loop should stop on, is how far
 * anything actually moves.
 */
export function fitDistance(fit: FramingFit): number {
  return cornerSpread(fit.candidate, (x, y) => [fit.scale * x + fit.dx - x, fit.scale * y + fit.dy - y]);
}

/**
 * How far apart two passes' corrections are, in pixels — the same corner measure
 * as `fitDistance`, applied to the difference between the two transforms.
 *
 * This is what tells a framing loop that it is **cycling** rather than
 * converging. The loop's passes are not independent samples: each one is measured
 * on the render the previous one produced, so when the fit has no fixed point the
 * sequence falls into a repeating orbit instead of wandering. Rung 6 does exactly
 * that with period 4 — passes 4–7 repeat as 8–11 and again as 12–15, agreeing to
 * within 0.02 px — and a loop that cannot tell that apart from slow convergence
 * spends every remaining pass re-measuring states it has already seen.
 *
 * The boxes come from `a`, because the two fits are measured against the same
 * reference frames and it is the candidate's own extent that the correction moves.
 */
export function fitSeparation(a: FramingFit, b: FramingFit): number {
  return cornerSpread(a.candidate, (x, y) => [
    a.scale * x + a.dx - (b.scale * x + b.dx),
    a.scale * y + a.dy - (b.scale * y + b.dy),
  ]);
}

/** The worst displacement a transform applies over a box's four corners. */
function cornerSpread(box: ContentBox, displace: (x: number, y: number) => [number, number]): number {
  const { left, top, right, bottom } = box;
  let worst = 0;
  for (const [x, y] of [
    [left, top],
    [right, top],
    [left, bottom],
    [right, bottom],
  ]) {
    const [dx, dy] = displace(x, y);
    worst = Math.max(worst, hypot2(dx, dy));
  }
  if (!Number.isFinite(worst)) throw new Error(`framing corner displacement is ${worst}, expected a finite pixel distance`);
  return worst;
}

/**
 * How far two passes' corrections may differ and still be called the same state.
 *
 * Half of `SETTLED_PIXELS`, and the gap it has to live in was measured rather than
 * picked: on rung 6 two passes one period apart differ by **0.018 px** while two
 * adjacent passes of the same orbit differ by **0.110 px**. A detector at 0.05 px
 * separates those by a factor of three either way. Loose enough to fire late, and
 * a late cycle report costs a pass; tight enough that it never fires on a loop
 * that is still moving, and a false one would stop a converging fit short.
 */
export const CYCLE_PIXELS = SETTLED_PIXELS / 2;
