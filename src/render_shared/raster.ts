import type { Plate, RGBA } from '../../tools/plate.ts';
import type { ClipSource, Mesh, Piece, Quad, UvWindow } from '../render_shared.ts';

// ---------------------------------------------------------------------------
// rasterising
// ---------------------------------------------------------------------------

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
 * **straight** alpha (see `premultiplied` below), so the flag is 0 and the shader
 * reduces to the two terms this function computes. Reading `dark.a` out of the
 * file here would be reading a flag as a colour.
 *
 * The clamp is on the dark path only, for the same reason: `sample * light` is
 * already inside the range whenever `light` is, and a clamp on that path would
 * be a change to pixels nothing asked to change.
 */
function tintChannel(sample: number, light: number, dark: number | undefined): number {
  if (dark === undefined) return sample * light;
  const mixed = sample * light + (255 - sample) * dark;
  return mixed < 0 ? 0 : mixed > 255 ? 255 : mixed;
}

/**
 * Walk the destination pixels one affine quad covers, sampling the page.
 *
 * The quad is an affine image of the region's rectangle, so a destination pixel
 * maps back to a (s, t) inside it by inverting one 2x2 — no perspective divide,
 * no triangle split. `emit` is called for every covered pixel whose composited
 * alpha clears the coverage threshold, which is what makes "draw it" and
 * "measure where it landed" the same traversal rather than two that can drift.
 */
export function rasteriseQuad(
  page: Plate,
  quad: Quad,
  project: (wx: number, wy: number) => [number, number],
  clip: { width: number; height: number },
  emit: (px: number, py: number, r: number, g: number, b: number, a: number) => void,
): void {
  // spine-core's region order is br, bl, ul, ur.
  const [brx, bry, blx, bly, ulx, uly] = quad.world;
  const bl = project(blx, bly);
  const br = project(brx, bry);
  const ul = project(ulx, uly);
  const ex = [br[0] - bl[0], br[1] - bl[1]];
  const ey = [ul[0] - bl[0], ul[1] - bl[1]];
  const det = ex[0] * ey[1] - ex[1] * ey[0];
  if (Math.abs(det) < 1e-9) return; // degenerate: zero scale, nothing to draw
  const [ubr, vbr, ubl, vbl, uul, vul] = [quad.uvs[0], quad.uvs[1], quad.uvs[2], quad.uvs[3], quad.uvs[4], quad.uvs[5]];

  const corners = [bl, br, ul, [br[0] + ey[0], br[1] + ey[1]]];
  const minX = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[0]))));
  const maxX = Math.min(clip.width - 1, Math.ceil(Math.max(...corners.map((c) => c[0]))));
  const minY = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[1]))));
  const maxY = Math.min(clip.height - 1, Math.ceil(Math.max(...corners.map((c) => c[1]))));

  for (let py = minY; py <= maxY; py++) {
    for (let px = minX; px <= maxX; px++) {
      const rx = px + 0.5 - bl[0];
      const ry = py + 0.5 - bl[1];
      const s = (rx * ey[1] - ry * ey[0]) / det;
      const t = (ex[0] * ry - ex[1] * rx) / det;
      if (s < 0 || s > 1 || t < 0 || t > 1) continue;
      const u = ubl + s * (ubr - ubl) + t * (uul - ubl);
      const v = vbl + s * (vbr - vbl) + t * (vul - vbl);
      if (outsideWindow(quad.uvWindow, u, v)) continue;
      const sample = bilinear(page, u * page.width - 0.5, v * page.height - 0.5);
      const alpha = sample[3] * quad.tint[3];
      if (alpha <= 0.5) continue;
      emit(
        px,
        py,
        Math.round(tintChannel(sample[0], quad.tint[0], quad.dark?.[0])),
        Math.round(tintChannel(sample[1], quad.tint[1], quad.dark?.[1])),
        Math.round(tintChannel(sample[2], quad.tint[2], quad.dark?.[2])),
        Math.round(alpha),
      );
    }
  }
}

/** A destination pixel and the straight-alpha colour a piece put there. */
export type EmitPixel = (px: number, py: number, r: number, g: number, b: number, a: number) => void;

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
function outsideWindow(window: UvWindow | undefined, u: number, v: number): boolean {
  if (window === undefined) return false;
  return (
    u < window.u0 - WINDOW_SLACK ||
    u > window.u1 + WINDOW_SLACK ||
    v < window.v0 - WINDOW_SLACK ||
    v > window.v1 + WINDOW_SLACK
  );
}

/**
 * Is this edge a top or a left one, for the winding `rasteriseMesh` normalises to?
 *
 * Derived rather than copied, because the answer depends on the sign convention
 * of the edge function and the direction of y. With `edge(p) = dx·(py−y0) −
 * dy·(px−x0)` and y pointing **down**, the triangle `(0,0) → (1,0) → (0,1)` has
 * positive area, and its horizontal edge `(0,0) → (1,0)` — `dx > 0`, `dy = 0` —
 * is the one along its top. Its `(0,1) → (0,0)` edge — `dy < 0`, going up — is
 * the one down its left.
 *
 * What actually makes the rule watertight needs neither of those facts: the two
 * triangles sharing an edge traverse it in opposite directions, so `dy < 0` holds
 * for exactly one of them, and when `dy` is 0 for both, `dx > 0` holds for
 * exactly one. Every shared edge is therefore claimed once. Getting the
 * orientation right on top of that is what keeps the classic meaning — a pixel
 * centre on a boundary belongs to the triangle below-right of it.
 */
function isTopLeftEdge(dx: number, dy: number): boolean {
  return dy < 0 || (dy === 0 && dx > 0);
}

/**
 * Walk the destination pixels one posed mesh covers, sampling the page.
 *
 * Each triangle is filled independently with barycentric UV interpolation and no
 * perspective divide — a Spine mesh is a flat 2D deformation, so its UVs are
 * affine in screen space and there is no `w` to divide by. The winding is
 * normalised per triangle (a mesh's triangles are not guaranteed to agree, and a
 * bone with negative scale flips them all anyway), and the top-left rule then
 * makes every interior edge belong to exactly one of the two triangles that
 * share it.
 *
 * `emit` has the same contract as `rasteriseQuad`'s — every covered pixel whose
 * composited alpha clears the same 0.5 threshold — so "draw it" and "measure
 * where it landed" stay one traversal for meshes exactly as they are for regions.
 */
export function rasteriseMesh(
  page: Plate,
  mesh: Mesh,
  project: (wx: number, wy: number) => [number, number],
  clip: { width: number; height: number },
  emit: EmitPixel,
): void {
  const count = mesh.world.length / 2;
  // Project once per vertex, not once per triangle: an interior vertex of a
  // 40-vertex hull belongs to half a dozen triangles, and projecting it six times
  // invites six answers the moment anything about `project` stops being exact.
  const px = new Float64Array(count);
  const py = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const [x, y] = project(mesh.world[i * 2], mesh.world[i * 2 + 1]);
    px[i] = x;
    py[i] = y;
  }

  for (let t = 0; t + 2 < mesh.triangles.length; t += 3) {
    let i0 = mesh.triangles[t];
    let i1 = mesh.triangles[t + 1];
    const i2 = mesh.triangles[t + 2];
    let area = (px[i1] - px[i0]) * (py[i2] - py[i0]) - (py[i1] - py[i0]) * (px[i2] - px[i0]);
    if (area === 0) continue; // degenerate: a zero-height triangle covers nothing
    if (area < 0) {
      const swap = i0;
      i0 = i1;
      i1 = swap;
      area = -area;
    }

    const x0 = px[i0];
    const y0 = py[i0];
    const x1 = px[i1];
    const y1 = py[i1];
    const x2 = px[i2];
    const y2 = py[i2];
    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
    const maxX = Math.min(clip.width - 1, Math.ceil(Math.max(x0, x1, x2)));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
    const maxY = Math.min(clip.height - 1, Math.ceil(Math.max(y0, y1, y2)));
    if (maxX < minX || maxY < minY) continue;

    // Edge `k` is the one opposite vertex `k`, so its edge function IS the
    // unnormalised barycentric weight of that vertex.
    const topLeft0 = isTopLeftEdge(x2 - x1, y2 - y1);
    const topLeft1 = isTopLeftEdge(x0 - x2, y0 - y2);
    const topLeft2 = isTopLeftEdge(x1 - x0, y1 - y0);

    const u0 = mesh.uvs[i0 * 2];
    const v0 = mesh.uvs[i0 * 2 + 1];
    const u1 = mesh.uvs[i1 * 2];
    const v1 = mesh.uvs[i1 * 2 + 1];
    const u2 = mesh.uvs[i2 * 2];
    const v2 = mesh.uvs[i2 * 2 + 1];

    // A clipped piece (`Mesh.source`, issue #964): the UV of a pixel is the SOURCE triangle's affine map, in doubles from its own
    // projected corners and page UVs, so which convex pieces the clipper cut changes no pixel. Coverage is still this triangle's.
    const src = mesh.source === undefined ? null : sourceMap(mesh.source, t / 3, project);

    for (let y = minY; y <= maxY; y++) {
      const sy = y + 0.5;
      for (let x = minX; x <= maxX; x++) {
        const sx = x + 0.5;
        const w0 = (x2 - x1) * (sy - y1) - (y2 - y1) * (sx - x1);
        if (topLeft0 ? w0 < 0 : w0 <= 0) continue;
        const w1 = (x0 - x2) * (sy - y2) - (y0 - y2) * (sx - x2);
        if (topLeft1 ? w1 < 0 : w1 <= 0) continue;
        const w2 = (x1 - x0) * (sy - y0) - (y1 - y0) * (sx - x0);
        if (topLeft2 ? w2 < 0 : w2 <= 0) continue;

        let u: number;
        let v: number;
        if (src === null) {
          const b0 = w0 / area;
          const b1 = w1 / area;
          const b2 = w2 / area;
          u = b0 * u0 + b1 * u1 + b2 * u2;
          v = b0 * v0 + b1 * v1 + b2 * v2;
        } else [u, v] = src(sx, sy);
        if (outsideWindow(mesh.uvWindow, u, v)) continue;
        const sample = bilinear(page, u * page.width - 0.5, v * page.height - 0.5);
        const alpha = sample[3] * mesh.tint[3];
        if (alpha <= 0.5) continue;
        emit(
          x,
          y,
          Math.round(tintChannel(sample[0], mesh.tint[0], mesh.dark?.[0])),
          Math.round(tintChannel(sample[1], mesh.tint[1], mesh.dark?.[1])),
          Math.round(tintChannel(sample[2], mesh.tint[2], mesh.dark?.[2])),
          Math.round(alpha),
        );
      }
    }
  }
}

/**
 * The UV map of a clipped piece's drawn triangle `t`: its source triangle's
 * affine map (`Mesh.source`), from the three projected source corners and their
 * page UVs, in doubles — the barycentric weights of the pixel centre in the
 * projected source triangle times the corners' UVs. The same for every
 * decomposition of the source triangle, which is the point (issue #964).
 */
function sourceMap(source: ClipSource, t: number, project: (wx: number, wy: number) => [number, number]): (sx: number, sy: number) => [number, number] {
  const o = t * 6;
  const [ax, ay] = project(source.world[o], source.world[o + 1]);
  const [bx, by] = project(source.world[o + 2], source.world[o + 3]);
  const [cx, cy] = project(source.world[o + 4], source.world[o + 5]);
  const uv = source.uvs;
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  return (sx, sy) => {
    const wa = ((cx - bx) * (sy - by) - (cy - by) * (sx - bx)) / area;
    const wb = ((ax - cx) * (sy - cy) - (ay - cy) * (sx - cx)) / area;
    const wc = ((bx - ax) * (sy - ay) - (by - ay) * (sx - ax)) / area;
    return [wa * uv[o] + wb * uv[o + 2] + wc * uv[o + 4], wa * uv[o + 1] + wb * uv[o + 3] + wc * uv[o + 5]];
  };
}

/**
 * Rasterise whichever shape this piece is.
 *
 * ⭐ Every caller that used to reach for `rasteriseQuad` goes through here, so
 * "what counts as a covered pixel" has one definition for both shapes — which is
 * what lets `frameGeometry`, the framing box and the drawn frame agree about a
 * mesh without any of them knowing what a triangle is.
 */
export function rasterisePiece(
  page: Plate,
  piece: Piece,
  project: (wx: number, wy: number) => [number, number],
  clip: { width: number; height: number },
  emit: EmitPixel,
): void {
  if (piece.kind === 'mesh') rasteriseMesh(page, piece, project, clip, emit);
  else rasteriseQuad(page, piece, project, clip, emit);
}

/** Blit one piece onto the plate, source-over. */
export function blitPiece(
  dst: Plate,
  page: Plate,
  piece: Piece,
  project: (wx: number, wy: number) => [number, number],
): void {
  rasterisePiece(page, piece, project, dst, (px, py, r, g, b, a) => dst.blend(px, py, [r, g, b, a]));
}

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
