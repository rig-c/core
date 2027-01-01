import type { UvWindow } from '../pose/piece.ts';

/**
 * One colour channel of one texel, tinted — the whole of what a slot's colours
 * do to a pixel.
 *
 * With no dark colour this is the multiply it always was, to the bit: `dark`
 * absent returns `sample * light` and nothing else, which is why every frame in
 * this repository renders byte for byte as it did before two-colour tinting
 * existed.
 *
 * With one, the light colour multiplies the texel and the dark colour fills in
 * what the texel leaves behind, so a black region can be tinted to any colour
 * while its bright parts keep the light tint. [official] — spine-ts's own
 * two-colour fragment shader, `spine-ts/spine-webgl/src/Shader.ts`
 * (`newTwoColoredTextured`), read at branch `4.3` of `EsotericSoftware/spine-runtimes`:
 *
 *     gl_FragColor.a = texColor.a * v_light.a;
 *     gl_FragColor.rgb = ((texColor.a - 1.0) * v_dark.a + 1.0 - texColor.rgb) * v_dark.rgb
 *                        + texColor.rgb * v_light.rgb;
 *
 * ⚠️ `v_dark.a` in that line is **not a colour channel** — it is the
 * premultiplied-alpha flag, which is why the dark colour is six hex digits in
 * the file and four bytes on the vertex. `SkeletonRendererCore` packs it as such:
 * `darkColor = 0xff000000 | …` on the `pma` branch and `darkColor = (r << 16) |
 * (g << 8) | b` — alpha byte **zero** — on the other. This rasteriser composites
 * **straight** alpha (see `bilinear` in `sampling.ts`), so the flag is 0 and the shader
 * reduces to the two terms this function computes. Reading `dark.a` out of the
 * file here would be reading a flag as a colour.
 *
 * The clamp is on the dark path only, for the same reason: `sample * light` is
 * already inside the range whenever `light` is, and a clamp on that path would
 * be a change to pixels nothing asked to change.
 */
export function tintChannel(sample: number, light: number, dark: number | undefined): number {
  if (dark === undefined) return sample * light;
  const mixed = sample * light + (255 - sample) * dark;
  return mixed < 0 ? 0 : mixed > 255 ? 255 : mixed;
}

/** A destination pixel and the straight-alpha colour a piece put there. */
export type EmitPixel = (px: number, py: number, r: number, g: number, b: number, a: number) => void;

/** Refuse a projected vertex before it can disappear from the pixel bounds. */
export function checkedProjection(slot: string, vertex: number, point: [number, number]): [number, number] {
  const [x, y] = point;
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error(`slot "${slot}" world vertex ${vertex} projects to (${x}, ${y}), expected finite pixel coordinates`);
  }
  return point;
}

/**
 * Slack on a `UvWindow`'s edges, in page UVs.
 *
 * The window's bounds *are* the region rectangle's own UVs, and a piece's
 * interpolated UV reaches them exactly at its edge — so the test has to admit
 * equality, and a bare `<` would drop a boundary pixel whenever the arithmetic
 * lands a bit under. A billionth of a page is far below a texel and far above the
 * error of two multiplies.
 */
const WINDOW_SLACK = 1e-9;

/**
 * Is this texel outside the rectangle its piece is allowed to sample?
 *
 * `undefined` is the ordinary case — a piece posed from its own atlas has no
 * window — and answers `false` without arithmetic, which keeps this off the cost
 * of every reference frame ever rendered.
 */
export function outsideWindow(window: UvWindow | undefined, u: number, v: number): boolean {
  if (window === undefined) return false;
  return (
    u < window.u0 - WINDOW_SLACK ||
    u > window.u1 + WINDOW_SLACK ||
    v < window.v0 - WINDOW_SLACK ||
    v > window.v1 + WINDOW_SLACK
  );
}
