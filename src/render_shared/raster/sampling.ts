import type { Plate, RGBA } from '../../../tools/plate.ts';

/** The four texels one bilinear tap reads, and the fractions between them. */
interface Taps {
  c00: RGBA;
  c10: RGBA;
  c01: RGBA;
  c11: RGBA;
  fx: number;
  fy: number;
}

/**
 * The four texels around `(x, y)`, CLAMPED at the page edge.
 *
 * ⚠️ The clamp is load-bearing beyond this function: `src/atlas.ts` sizes the
 * gutter between packed regions against the fact that one tap reaches exactly one
 * texel, and `gallery/portrait`'s lid runs its art flush to its own window
 * because a clamped tap has no transparent neighbour to reach into. Widening the
 * tap is not a local change.
 */
function taps(page: Plate, x: number, y: number): Taps {
  // Non-finite fractions produce NaN alpha, which would pass the coverage rejection.
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error(`bilinear sample (${x}, ${y}), expected finite texel coordinates`);
  }
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const at = (ix: number, iy: number): RGBA => {
    const cx = Math.max(0, Math.min(page.width - 1, ix));
    const cy = Math.max(0, Math.min(page.height - 1, iy));
    return page.get(cx, cy);
  };
  return { c00: at(x0, y0), c10: at(x0 + 1, y0), c01: at(x0, y0 + 1), c11: at(x0 + 1, y0 + 1), fx: x - x0, fy: y - y0 };
}

/** One channel of a bilinear tap: lerp along x on both rows, then between them. */
function lerpTap(v00: number, v10: number, v01: number, v11: number, fx: number, fy: number): number {
  const top = v00 + (v10 - v00) * fx;
  const bottom = v01 + (v11 - v01) * fx;
  return top + (bottom - top) * fy;
}

/**
 * Sample a straight-alpha page bilinearly — interpolating in PREMULTIPLIED space.
 *
 * ⭐ **Why the premultiply.** The source is straight alpha, so a transparent
 * texel beside the art is `(0, 0, 0, 0)`: its colour is not a colour, it is the
 * absence of one. Averaging R, G and B against it pulls the sample toward black
 * while alpha only drops part of the way, and the difference between those two
 * rates IS a dark rim, one pixel wide, drawn over whatever is behind the part.
 * Weighting each colour by its own alpha and dividing the sum back out gives the
 * transparent texel no vote in the colour, which is the whole of the fix: two
 * parts of one colour, overlapping, come out that colour. Measured before the
 * fix at −60/255 between two parts sharing one flat field, and −31/255 down
 * `gallery/portrait`'s forehead — issue #292.
 *
 * ⭐ **Why alpha is computed the old way, and why equal alpha short-circuits.**
 * `rasteriseQuad` and `rasteriseMesh` gate coverage on `alpha > 0.5`, so the
 * alpha arithmetic decides WHICH pixels are drawn — and through `frameGeometry`,
 * the framing box every reference frame was rendered inside. `lerpTap` on the
 * alpha channel is therefore the original expression, unchanged, not an
 * algebraically equal rearrangement: equal-but-rearranged is a last-bit
 * difference, and a last bit either side of 0.5 is a pixel.
 *
 * For the same reason the equal-alpha case returns early. When all four taps
 * carry one alpha, premultiplying by it and dividing it back out is the identity
 * — so the straight path is not an approximation there, it is the same number,
 * and taking it reproduces the five committed rungs BIT for bit rather than
 * merely closely. What moves is exactly the mixed-alpha tap: the edges, where the
 * rim was.
 */
export function bilinear(page: Plate, x: number, y: number): [number, number, number, number] {
  const { c00, c10, c01, c11, fx, fy } = taps(page, x, y);
  const a = lerpTap(c00[3], c10[3], c01[3], c11[3], fx, fy);
  if (c00[3] === c10[3] && c00[3] === c01[3] && c00[3] === c11[3]) {
    return [
      lerpTap(c00[0], c10[0], c01[0], c11[0], fx, fy),
      lerpTap(c00[1], c10[1], c01[1], c11[1], fx, fy),
      lerpTap(c00[2], c10[2], c01[2], c11[2], fx, fy),
      a,
    ];
  }
  // Every tap is transparent in some proportion that sums to nothing: there is no
  // colour to recover and no pixel to draw (both callers gate on alpha anyway).
  if (a <= 0) return [0, 0, 0, 0];
  const out: [number, number, number, number] = [0, 0, 0, a];
  for (let c = 0; c < 3; c++) {
    const pm = lerpTap(c00[c] * c00[3], c10[c] * c10[3], c01[c] * c01[3], c11[c] * c11[3], fx, fy);
    // Bounded by 255 in exact arithmetic — the weighted mean of the taps' colours
    // cannot exceed their maximum — so the clamp absorbs float error only. It is
    // here rather than trusted because `Plate`'s store is a `Uint8Array`, which
    // WRAPS: 256 would land as a black pixel in the brightest part of the art.
    out[c] = Math.min(255, pm / a);
  }
  return out;
}

/**
 * The same tap, each channel interpolated independently — the arithmetic
 * `bilinear` used until #292, kept as the CONTROL that fix is measured against.
 *
 * 🚫 **Nothing in `src/` calls this, and nothing in `src/` should.** It had one
 * production caller until #306: `src/pose.ts`'s `errBilinear`, on the argument
 * that `materialPlate`'s fourth channel is a material mask rather than opacity.
 * That argument was wrong in the direction that mattered — the mask is exactly
 * the weight the colour wanted, because a texel with no material carries the
 * background's colour and not the part's — so `errBilinear` now takes
 * `bilinear` too, and the only importer left is `selftest.ts`.
 *
 * ⭐ It lives here rather than in the suite so the control shares `taps` — the
 * edge clamp above — with the sampler it is a control for. A hand copy in the
 * test file would drift from it silently, and then `SM01` would be comparing the
 * fix against something that is not what the renderer used to do.
 * `SM08_NO_PRODUCTION_MODULE_READS_THE_STRAIGHT_TAP` is what keeps the first
 * paragraph true rather than merely written down.
 */
export function bilinearChannels(page: Plate, x: number, y: number): [number, number, number, number] {
  const { c00, c10, c01, c11, fx, fy } = taps(page, x, y);
  const out: [number, number, number, number] = [0, 0, 0, 0];
  for (let c = 0; c < 4; c++) out[c] = lerpTap(c00[c], c10[c], c01[c], c11[c], fx, fy);
  return out;
}
