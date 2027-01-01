import type { Plate } from '../../../tools/plate.ts';
import { bilinear } from '../../render_shared.ts';
import { DEG } from '../coarse.ts';
import { buildSamples, errNearest, levelOf, type Level, type Samples } from '../pixels.ts';
import { POLISH_SAMPLES, PoseError } from '../settings.ts';
import type { Candidate } from './candidate.ts';

// The rasteriser's sampler rather than a second one written here: how a pixel is
// read between two pixel centres is exactly the kind of thing two
// implementations drift on.
//
// ⭐ `bilinear` — the PREMULTIPLIED tap — and the fourth channel is what makes
// that read oddly at first. `materialPlate` hands this file the frame's own RGB
// with alpha rewritten to mean "how much material is here", so the weighting is
// not a colour-space correction here: a texel with no material has no material
// COLOUR either — it carries the background's — so it must get a vote in the
// coverage and none in the colour. That is exactly what premultiplying by the
// fourth channel does, and interpolating the colours channel by channel is what
// mixed the ground into the material along every silhouette (issue #306, the
// same defect class as #292 in the instrument that prices placements).
//
// Both tap paths in the objective are colour-against-colour, and neither reads a
// mask as if it were a colour:
//   • the search and `measure` sample the MATERIAL PLATE — mask fourth channel,
//     the frame's own RGB;
//   • `rotationSelfSimilarity` samples the PART plate itself, whose fourth
//     channel is the art's own straight alpha — the #292 case verbatim.
// `bilinear` computes its fourth channel with the unchanged `lerpTap`, so the
// coverage term `errBilinear` gates on is bit-identical to what the
// channel-independent tap returned; only the colour moves, and only where a tap
// straddles an edge. #301 deliberately left this call on the old arithmetic to
// hold the fitting numbers still while the from-zero run 2 was in flight; #306
// moved it, with the re-baseline of every figure that quoted a residual.
/**
 * Same, sampled between pixel centres — what the refinement stages measure with.
 *
 * ⭐ The two halves of the tap are read differently on purpose, and `bilinear`
 * is what supplies both: the colour is the material-weighted mean (a texel with
 * no material contributes no colour), while `fa` — the coverage this charges
 * `1 − m` for — is the plain interpolation of the fourth channel, unchanged.
 * Weighting a mask as if it were a colour is the mistake the sampler comment
 * warns about; weighting the colour BY the mask is the objective.
 */
export function errBilinear(level: Level, plate: Plate, x: number, y: number, pr: number, pg: number, pb: number): number {
  if (x < 0 || y < 0 || x >= level.width || y >= level.height) return 1;
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new PoseError(`pose bilinear sample at (${x}, ${y}) with part RGB (${pr}, ${pg}, ${pb}): expected a finite residual, got NaN`);
  }
  const [fr, fg, fb, fa] = bilinear(plate, x - 0.5, y - 0.5);
  const m = fa / 255;
  if (m <= 0) return 1;
  const d = (Math.abs(fr - pr) + Math.abs(fg - pg) + Math.abs(fb - pb)) / 765;
  const residual = m * d + (1 - m);
  if (!Number.isFinite(residual)) {
    throw new PoseError(`pose bilinear sample at (${x}, ${y}) with part RGB (${pr}, ${pg}, ${pb}): expected a finite residual, got ${residual}`);
  }
  return residual;
}

export function residualAt(level: Level, plate: Plate, s: Samples, cand: Candidate, smooth: boolean): number {
  if (s.count === 0) return 1;
  const k = cand.scale / level.reduction;
  const cos = Math.cos(cand.rotDeg * DEG) * k;
  const sin = Math.sin(cand.rotDeg * DEG) * k;
  let acc = 0;
  for (let i = 0; i < s.count; i++) {
    const fx = cand.cx + s.u[i] * cos - s.v[i] * sin;
    const fy = cand.cy + s.u[i] * sin + s.v[i] * cos;
    acc += s.w[i] * (smooth ? errBilinear(level, plate, fx, fy, s.r[i], s.g[i], s.b[i]) : errNearest(level, fx, fy, s.r[i], s.g[i], s.b[i]));
  }
  return acc / s.weight;
}

/**
 * Is this part self-similar under rotation — a ball rather than an arm?
 *
 * Measured with the same objective, against the part itself: rotate it about its
 * own material centre and ask how much of it still lands on itself, in the same
 * colours. A disc answers ~0 at every angle; anything with a corner or a pattern
 * does not.
 */
export function rotationSelfSimilarity(part: Plate, anchorX: number, anchorY: number): number {
  const level = levelOf(part, 1);
  const samples = buildSamples(part, 1, anchorX, anchorY, POLISH_SAMPLES);
  if (samples.count === 0) return 1;
  const at = (deg: number): number =>
    residualAt(level, part, samples, { cx: anchorX, cy: anchorY, rotDeg: deg, scale: 1, residual: 0 }, true);
  // ⚠️ Measured against the IDENTITY, not against zero. A part with a soft rim
  // scores above zero when laid over itself unrotated — every partly transparent
  // pixel pays the `1 − material` term against its own partial alpha — so an
  // absolute reading calls a perfectly round anti-aliased ball asymmetric. On the
  // fixture's 32px ball that baseline is most of a 0.033 absolute reading, which
  // sits the wrong side of a tolerance the shape plainly deserves to pass.
  //
  // 📏 Re-baselined for #306: the absolute reading was 0.034 under the
  // channel-independent tap and the BASELINE did not move at all (0.0198 both
  // ways). It could not: at zero rotation every sample lands on a texel centre,
  // where premultiplying and dividing back out is the identity. What premultiplying
  // took off is the rotated readings — worst relative 0.0143 -> 0.0129 — which is
  // the ball's own soft rim no longer being compared against black.
  const baseline = at(0);
  let worst = 0;
  for (let deg = 30; deg < 360; deg += 30) {
    const r = at(deg) - baseline;
    if (r > worst) worst = r;
  }
  return worst;
}
