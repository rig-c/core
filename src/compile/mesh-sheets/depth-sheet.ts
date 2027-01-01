import { depthDigest, sampleLevel, toneLevel, turnCeiling, type DepthNear, type DepthTone } from '../../depth.ts';
import { f32 } from '../../core/float32.ts';
import type { RigDepthMap } from '../../rig.ts';
import type { CompileResult } from '../../types.ts';
import type { AttachmentContext } from '../attachment-context.ts';
import { measureDepthCoverage } from './depth-coverage.ts';
import { sheetRatio, type SheetGrid } from './grid.ts';
import { readGreySheet } from './read-sheet.ts';

export type SampleMeshDepth = (spec: RigDepthMap, where: string, ...inputs: DepthInputs) => ReturnType<typeof sampleDepthSheet>;

export type DepthInputs = [
  kind: 'contour' | 'grid' | 'authored',
  points: ReadonlyArray<readonly [number, number]>,
  /** The mesh's own triangle list, for the turn ceiling. */
  triangles: ReadonlyArray<number>,
  /**
   * A part-local pixel to the BIND space this mesh's vertices are emitted in —
   * the same composition `bindWeightedVertices` applies, handed in rather than
   * rebuilt so the two cannot diverge — taken in the slot bone's exact frame
   * (`computeExactFrameTransforms`) rather than the runtime's. The two differ
   * in the last bits only, and those bits are the runtime's π rather than the
   * mesh: an unrotated bone reads `b = −2.3e-8` there, which turns the exact
   * zero this ceiling reads as "this axis cannot fold" into a fold at
   * 89.99997° (issue #1021; `TC03` and `TC06` are that claim).
   *
   * 🚨 The ceiling has to be taken in bind space and in no other. A deform
   * offset is authored there, so a rotated slot bone MIXES the two axes: a
   * ceiling measured in part-aligned pixels would report the yaw limit of a
   * turn nobody is taking. It is also scale-sensitive — a ratio of an area to
   * an area with a depth substituted into it — so part pixels have to reach the
   * units `z` is already in before it is taken.
   */
  toBind: (px: number, py: number) => readonly [number, number],
  /**
   * The PART's own alpha channel, in the same grid the sheet is sampled in —
   * what the drawing actually covers, as against what the sheet covers.
   *
   * The two are different questions and the header says why. This one has no
   * refusal behind it: it is counted, reported, and left to the author.
   *
   * `unlocated` in its place when the part's texels cannot be located — a
   * region lifted off a page whose file is not its declared size (issue #750),
   * carrying `pageGridSaid`'s clause — and the count is then `null` with that
   * clause beside it: withheld, rather than taken off another part of the page.
   */
  partAlpha: Uint8Array | { unlocated: string },
  /** The plate's grid the points and `partAlpha` are in, and on a `scale:` page the drawing's the sheet is in. */
  grid: SheetGrid,
  ctx: AttachmentContext,
  /** Authored setup-world vertices, already in the depth turn's evaluation space. */
  turnPoints?: ReadonlyArray<readonly [number, number]>,
];

/**
 * Read a depth map, check it against the part it claims to describe, and put a
 * `z` on every vertex.
 *
 * ## The three refusals, and why each one is a refusal
 *
 * **A size that is not the part's.** The map is sampled in part-local pixels,
 * so a sheet of a different size is a different coordinate system; sampling it
 * anyway would read the right shape from the wrong place and produce a turn
 * that is subtly, plausibly wrong everywhere.
 *
 * **A colour image.** A depth map is one channel. Silently taking red from an
 * RGB file works right up until somebody hands over a normal map or a tinted
 * preview, and then the part turns by whatever the red channel happened to say.
 *
 * **A vertex the map does not cover.** This is the one that is easy to miss and
 * ruins the result. A `contour` mesh's vertices are ALL on the silhouette, and
 * the outline is pushed `margin` pixels OUTSIDE it — while a depth sheet is
 * usually cut to the art's own alpha. Sample naively and every vertex reads the
 * sheet's transparent background, the whole rim takes the background depth, and
 * the silhouette folds away from the turn. Nothing about that is detectable
 * downstream: the arithmetic is correct and the numbers are plausible. So a
 * sheet that carries an alpha channel is held to it, and the fix — dilate the
 * sheet past the mesh margin — is named in the message.
 *
 * ## The count beside the third refusal, and why it is a count (issue #449)
 *
 * A sheet with no transparent texel anywhere covers its whole grid by
 * construction, so the third refusal has nothing to hold it to and skips. That
 * is the encoding a monocular depth estimator produces — a full-frame opaque
 * render with the background in it — and it is a legitimate statement, so
 * skipping the refusal is right. What was wrong is that nothing took its place:
 * measured on one cell and one depth field, the same 54 %-background mesh is a
 * named refusal when the sheet's alpha is cut to the art and a green build when
 * it is 255 everywhere.
 *
 * ⚠️ **`range` is not where that shows up**, and this header said it was until
 * #449 measured it. On the build above `range` reads `[0, 223.97]` of a stated
 * 224 — full, healthy — because the background is a legitimate depth value and
 * a map that is half background has exactly as full a range as one that is all
 * subject. "Covers its whole grid" is true and about the wrong grid: the
 * question was never coverage of the *sheet*, it was whether the mesh is
 * sampling **art**.
 *
 * ⇒ what shows it is `undrawn`: how many of the mesh's vertices take their
 * depth from a texel **the part image does not draw**, over the same four
 * bilinear taps the refusal walks. That is a measurement, not a guess, so it is
 * reported and never refused — a full-frame sheet is a statement rigc has no
 * authority to guess away.
 *
 * 🔸 It is a raw count with no reach subtracted from it, which is why a
 * `contour` mesh reports most or all of its vertices: its outline is pushed
 * `margin` pixels outside the silhouette by design, and out there the part
 * draws nothing. That is the true reading of that geometry rather than a defect
 * in the count — the rim's depth really did come from off the art, which is
 * benign on a sheet dilated past the margin and is the whole failure on a
 * full-frame estimate. Discounting the margin would be borrowing a number
 * authored for the trace to mean "close enough" for the sheet, and rigc does
 * not invent tolerances.
 */
export function sampleDepthSheet(
  spec: RigDepthMap,
  where: string,
  tone: DepthTone,
  ...[kind, points, triangles, toBind, partAlpha, grid, ctx, turnPoints]: DepthInputs
): {
  z: number[];
  /** The tone-curved 0..1 nearness per vertex, which `bind` thresholds. */
  nearness: number[];
  summary: NonNullable<CompileResult['meshes'][number]['depth']>;
} {
  const { map, cover, opaqueEverywhere } = readGreySheet(spec.image, 'depth', grid, where, ctx);
  // Where each vertex lands on the sheet: its own position, or on a `scale:`
  // page the same point of the drawing (issue #762). `[1, 1]` everywhere else,
  // and a product with 1 is the operand, so those routes read what they read.
  const [toSheetX, toSheetY] = sheetRatio(grid);

  const undrawn = measureDepthCoverage(spec.image, where, kind, points, partAlpha, grid, map, cover, opaqueEverywhere);

  const z: number[] = [];
  const nearness: number[] = [];
  let lo = Infinity;
  let hi = -Infinity;
  for (const [x, y] of points) {
    const n = toneLevel(sampleLevel(map, x * toSheetX, y * toSheetY), spec.near as DepthNear, tone);
    const d = n * spec.zScale;
    nearness.push(n);
    z.push(d);
    if (d < lo) lo = d;
    if (d > hi) hi = d;
  }
  return {
    z,
    nearness,
    summary: {
      image: spec.image,
      digest: depthDigest(map),
      near: spec.near,
      zScale: spec.zScale,
      tone,
      range: [f32(lo), f32(hi)],
      ...(partAlpha instanceof Uint8Array ? { undrawn } : { undrawn: null, unlocated: partAlpha.unlocated }),
      ceiling: turnCeiling(
        turnPoints ?? points.map(([px, py]) => toBind(px, py)),
        z,
        triangles,
        ctx.turnNarrowing === undefined ? undefined : { narrowing: ctx.turnNarrowing },
      ),
    },
  };
}
