import { join, relative } from 'node:path';
import { existsSync } from 'node:fs';
import {
  DEPTH_TONE_IDENTITY,
  depthDigest,
  sampleLevel,
  toneLevel,
  turnCeiling,
  type DepthMap,
  type DepthNear,
  type DepthTone,
} from '../depth.ts';
import { CompileError } from '../errors.ts';
import { f32 } from '../core/float32.ts';
import { type CompileResult, type CompiledImage } from '../types.ts';
import { type RigDepthMap, type RigSoftRegion } from '../rig.ts';
import { type MeshVertexWeight } from '../mesh.ts';
import { Plate, readPlate } from '../../tools/plate.ts';
import { type AttachmentContext } from './attachment-context.ts';

export type CheckDepth = (tone: DepthTone, zScale: number, where: string) => void;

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
export function sampleMeshDepth(
  checkDepth: CheckDepth,
  spec: RigDepthMap,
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
  where: string,
  ctx: AttachmentContext,
  /** Authored setup-world vertices, already in the depth turn's evaluation space. */
  turnPoints?: ReadonlyArray<readonly [number, number]>,
): {
  z: number[];
  /** The tone-curved 0..1 nearness per vertex, which `bind` thresholds. */
  nearness: number[];
  summary: NonNullable<CompileResult['meshes'][number]['depth']>;
} {
  if (typeof spec.image !== 'string' || spec.image.length === 0) {
    throw new CompileError(`${where}: the depth block has no "image"; it is the sheet to sample, relative to the rig's images directory`, 'CE_COMPILE_DEPTH_IMAGE_MISSING');
  }
  if (spec.near !== 'white' && spec.near !== 'black') {
    throw new CompileError(
      `${where}: the depth block says "near": ${JSON.stringify(spec.near)}; it is "white" or "black". Both ` +
        'conventions are in use, and a sheet read with the wrong one turns the part inside out with every gate green.', 'CE_COMPILE_DEPTH_NEAR_INVALID',
    );
  }
  const tone: DepthTone = {
    gamma: spec.gamma ?? DEPTH_TONE_IDENTITY.gamma,
    contrast: spec.contrast ?? DEPTH_TONE_IDENTITY.contrast,
    bias: spec.bias ?? DEPTH_TONE_IDENTITY.bias,
  };
  checkDepth(tone, spec.zScale, where);

  const { map, cover, opaqueEverywhere } = readGreySheet(spec.image, 'depth', grid, where, ctx);
  const { partWidth, partHeight } = grid;
  // Where each vertex lands on the sheet: its own position, or on a `scale:`
  // page the same point of the drawing (issue #762). `[1, 1]` everywhere else,
  // and a product with 1 is the operand, so those routes read what they read.
  const [toSheetX, toSheetY] = sheetRatio(grid);

  // Every texel a bilinear tap touches has to be covered, not just the nearest
  // one: a vertex half a pixel outside the sheet blends real depth with the
  // background and lands somewhere neither states.
  //
  // 🔒 One walk, one footprint, two readings. `cover` is the SHEET's alpha and
  // decides a refusal; `partAlpha` is the PART's and decides a count. They are
  // deliberately the same four taps and the same clamp — the second is the
  // first's instinct applied to the other input (issue #449), and writing it as
  // a second loop is how the two would come to disagree about which texels a
  // vertex reads. On a `scale:` page the two inputs are on two grids (#762),
  // so the one footprint is placed on each: the sheet's at the vertex's
  // drawing position, the part's at its texel position — the same point of
  // the picture. Everywhere else the two placements are one.
  const sheetWidth = map.width;
  const sheetHeight = map.height;
  const clampTo = (n: number) => (i: number): number => (i < 0 ? 0 : i > n - 1 ? n - 1 : i);
  const cx = clampTo(partWidth);
  const cy = clampTo(partHeight);
  const sx = clampTo(sheetWidth);
  const sy = clampTo(sheetHeight);
  const uncovered: number[] = [];
  let undrawn = 0;
  for (let v = 0; v < points.length; v++) {
    const x0 = Math.floor(points[v][0] - 0.5);
    const y0 = Math.floor(points[v][1] - 0.5);
    const sx0 = Math.floor(points[v][0] * toSheetX - 0.5);
    const sy0 = Math.floor(points[v][1] * toSheetY - 0.5);
    let covered = true;
    let drawn = true;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const at = cy(y0 + dy) * partWidth + cx(x0 + dx);
      if (cover[sy(sy0 + dy) * sheetWidth + sx(sx0 + dx)] !== 255) covered = false;
      // Zero, not a threshold: "the part image draws nothing here" is a fact
      // about the file, and any other cut-off would be rigc deciding how faint
      // a texel has to be before it stops counting as art.
      if (partAlpha instanceof Uint8Array && partAlpha[at] === 0) drawn = false;
    }
    if (!opaqueEverywhere && !covered) uncovered.push(v);
    if (!drawn) undrawn++;
  }
  if (uncovered.length > 0) {
    const first = uncovered[0];
    // The two topologies run out of sheet for different reasons, and a message
    // that explains the wrong one sends the author to the wrong fix.
    const why =
      kind === 'contour'
        ? 'A contour mesh puts every vertex ON the silhouette and pushes it out by the margin, so a sheet cut to ' +
          'the art stops short of every one of them. Dilate the sheet past the mesh margin, or lower the margin.'
        : kind === 'authored'
          ? 'The authored setup vertices reach outside the sheet coverage. Extend the sheet to cover their bilinear taps, or correct the setup geometry.'
          : 'A grid spans the whole part window, corners included, while a sheet is usually cut to the art — so the ' +
          'lattice reaches past it wherever the art does not fill the window. Dilate the sheet to the window, or ' +
          'state "us"/"vs" that keep the lattice inside the art.';
    throw new CompileError(
      `${where}: the depth map "${spec.image}" does not cover ${uncovered.length} of the mesh's ${points.length} ` +
        `vertices — the first is vertex ${first} at (${points[first][0]}, ${points[first][1]})` +
        // On a `scale:` page that position is in the page's texels and the sheet
        // is the drawing's (issue #762), so the pixel of the sheet is named too.
        (grid.scaled === undefined
          ? ''
          : ` in the page's texels, pixel (${f32(points[first][0] * toSheetX)}, ${f32(points[first][1] * toSheetY)}) of ` +
            'the drawing-sized sheet') +
        `. ${why} ` +
        'Sampling anyway would give those vertices the sheet\'s background depth and fold them away from the turn.', 'CE_COMPILE_DEPTH_COVERAGE_INCOMPLETE',
    );
  }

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

/**
 * The grid a mesh's vertices are in, and the grid a sheet made for its part is in.
 *
 * The vertices are in the PLATE's grid — the texels the part's alpha is read
 * off (`partPlate`). A sheet is made beside the art, at the drawing's size,
 * which is what `CompiledImage.width/height` are on every route. The two are
 * one grid on a loose part and on a page at scale 1; on a page that declares a
 * `scale:` other than 1 the plate is the drawing times that scale, and `scaled`
 * carries the drawing's size and the stated scale (issue #762).
 */
interface SheetGrid {
  /** The plate's size, in the grid the vertices are in. */
  partWidth: number;
  partHeight: number;
  /** The drawing's size and the page's stated `scale:`, when that is not 1. */
  scaled?: { width: number; height: number; scale: number };
}

/** The grid a sheet for this part is read in: the plate's, and the drawing's beside it on a `scale:` page. */
export function sheetGridOf(img: CompiledImage, plate: Plate): SheetGrid {
  return img.atlasScale === undefined
    ? { partWidth: plate.width, partHeight: plate.height }
    : { partWidth: plate.width, partHeight: plate.height, scaled: { width: img.width, height: img.height, scale: img.atlasScale } };
}

/**
 * Where a vertex at a plate position lands on a sheet read in `grid` — the
 * position itself, or on a `scale:` page the same point of the drawing: the
 * texel position times the ratio of the drawing to the plate, which is the
 * atlas's stated scale undone. Two numbers the compiler was handed, divided;
 * nothing resampled, nothing chosen.
 */
function sheetRatio(grid: SheetGrid): readonly [number, number] {
  return grid.scaled === undefined
    ? [1, 1]
    : [grid.scaled.width / grid.partWidth, grid.scaled.height / grid.partHeight];
}

/**
 * Read a one-channel sheet in a part's own pixel grid.
 *
 * Two callers want the same three refusals — the depth map and the soft-region
 * mask — and both are a greyscale image that has to line up with the art. What
 * they do with the levels differs; that a colour file or a mismatched size is a
 * refusal by name does not.
 *
 * `purpose` only spells the messages. It is not a mode: the checks are the same
 * either way, and a reader has to be told which of their inputs is at fault.
 *
 * 📐 **The part's own pixel grid is the drawing's** (issue #762). On a page
 * that declares a `scale:` it used to be the page's texels, so a sheet made at
 * the art's size — the size this attachment's loose `image` is, and the one
 * `docs/AUTHORING.md` asks for — was refused on the restatement `A06` itself
 * prints (`is 96x64 and the part is 48x32`), and the same rig spec stopped
 * resolving against a pack of the same parts. The sheet is now compared to the
 * drawing and read at each vertex's drawing position (`sheetRatio`), so one
 * sheet serves every route. A drawing whose descaled size is not whole — the
 * pack's rounding — has no sheet of its size, and the refusal says both sizes.
 */
function readGreySheet(
  image: string,
  purpose: 'depth' | 'soft',
  grid: SheetGrid,
  where: string,
  ctx: AttachmentContext,
): { map: DepthMap; cover: Uint8Array; opaqueEverywhere: boolean } {
  const { scaled } = grid;
  const sheetWidth = scaled === undefined ? grid.partWidth : scaled.width;
  const sheetHeight = scaled === undefined ? grid.partHeight : scaled.height;
  const noun = purpose === 'depth' ? 'depth map' : 'soft mask';
  if (typeof image !== 'string' || image.length === 0) {
    throw new CompileError(`${where}: the "${purpose}" block has no image to read`, 'CE_COMPILE_GREY_SHEET_IMAGE_MISSING');
  }
  const path = join(ctx.imagesDir, image);
  if (!existsSync(path)) {
    throw new CompileError(`${where}: the ${noun} "${image}" is not at ${relative(process.cwd(), path)}`, 'CE_COMPILE_GREY_SHEET_IMAGE_NOT_FOUND');
  }
  const sheet = readPlate(path);
  if (sheet.width !== sheetWidth || sheet.height !== sheetHeight) {
    throw new CompileError(
      scaled === undefined
        ? `${where}: the ${noun} "${image}" is ${sheet.width}x${sheet.height} and the part is ` +
            `${grid.partWidth}x${grid.partHeight}. It is sampled in the part's own pixel grid, so the two are the same size — ` +
            'resample the sheet, or point at the one that was made for this part.'
        : `${where}: the ${noun} "${image}" is ${sheet.width}x${sheet.height} and the part is a ` +
            `${scaled.width}x${scaled.height} drawing — ${grid.partWidth}x${grid.partHeight} texels on a page that ` +
            `declares scale: ${scaled.scale}, which makes a texel ${f32(1 / scaled.scale)}px of the drawing. It is ` +
            "sampled in the part's own pixel grid, which is the drawing's, at each vertex's texel position over " +
            `that scale — so the sheet is ${scaled.width}x${scaled.height}, the size of the loose art, whatever the ` +
            'page holds. Resample the sheet, or point at the one that was made for this part.', 'CE_COMPILE_GREY_SHEET_SIZE_MISMATCH',
    );
  }
  // One channel, proved rather than assumed.
  const level = new Uint8Array(sheet.width * sheet.height);
  const cover = new Uint8Array(sheet.width * sheet.height);
  let opaqueEverywhere = true;
  for (let i = 0; i < level.length; i++) {
    const r = sheet.data[i * 4];
    const g = sheet.data[i * 4 + 1];
    const b = sheet.data[i * 4 + 2];
    if (r !== g || g !== b) {
      throw new CompileError(
        `${where}: the ${noun} "${image}" is not greyscale — pixel (${i % sheet.width}, ${Math.floor(i / sheet.width)}) ` +
          `is rgb(${r}, ${g}, ${b}). It is one channel; reading red out of a colour file would use whatever that ` +
          'channel happened to hold.', 'CE_COMPILE_GREY_SHEET_NOT_GREYSCALE',
      );
    }
    level[i] = r;
    const a = sheet.data[i * 4 + 3];
    cover[i] = a;
    if (a !== 255) opaqueEverywhere = false;
  }
  return { map: { width: sheet.width, height: sheet.height, level }, cover, opaqueEverywhere };
}

/**
 * Read a soft-region mask and turn it into mesh weights on a second bone.
 *
 * ⭐ The level IS the weight — black still, white carried — sampled at each
 * vertex with the same bilinear the depth map uses, so a painted falloff
 * reaches the mesh as a painted falloff. The remainder always stays on the slot
 * bone, so every vertex closes at 1 by construction rather than by A20 catching
 * it later.
 *
 * 🚨 This was a DEPTH THRESHOLD for one day and that was wrong: softness and
 * prominence are different properties, the most prominent thing on a face is
 * the nose, and a nose does not wobble. See `RigSoftRegion` for the whole of
 * that correction.
 */
export function softRegionWeights(
  spec: RigSoftRegion,
  points: ReadonlyArray<readonly [number, number]>,
  grid: SheetGrid,
  where: string,
  ctx: AttachmentContext,
): { weights: MeshVertexWeight[][]; levels: number[]; bone: string; mask: string; digest: string; carried: number; ramped: number } {
  const { bone } = spec;
  if (typeof bone !== 'string' || bone.length === 0) {
    throw new CompileError(`${where}: the "soft" block has no "bone"; it is the bone the soft region is carried by`, 'CE_COMPILE_SOFT_BONE_MISSING');
  }
  if (!ctx.bones.some((b) => b.name === bone)) {
    throw new CompileError(
      `${where}: "soft" names bone "${bone}", which this rig does not declare. rigc binds a region to a bone that ` +
        'already exists rather than creating one — a bone a physics constraint has to target is part of the ' +
        'skeleton, not a side effect of a mesh.', 'CE_COMPILE_SOFT_BONE_UNKNOWN',
    );
  }
  if (bone === ctx.anchorBone) {
    throw new CompileError(
      `${where}: "soft" names "${bone}", which is this slot's own bone. Carrying the region with the bone the rest ` +
        'of the mesh is already pinned to moves nothing — a soft region needs a bone that can move independently, ' +
        'which is what a physics constraint is put on.', 'CE_COMPILE_SOFT_BONE_IS_ANCHOR',
    );
  }
  const { map: sheet } = readGreySheet(spec.mask, 'soft', grid, where, ctx);
  // Read at the drawing's position on a `scale:` page, as the depth map is (issue #762).
  const [toSheetX, toSheetY] = sheetRatio(grid);
  let carried = 0;
  let ramped = 0;
  const levels: number[] = [];
  const weights = points.map(([x, y]) => {
    const w = sampleLevel(sheet, x * toSheetX, y * toSheetY) / 255;
    levels.push(w);
    if (w >= 1) carried++;
    else if (w > 0) ramped++;
    if (w <= 0) return [{ bone: 'anchor', weight: 1 }] as MeshVertexWeight[];
    if (w >= 1) return [{ bone: 'control', control: 0, weight: 1 }] as MeshVertexWeight[];
    return [
      { bone: 'anchor', weight: 1 - w },
      { bone: 'control', control: 0, weight: w },
    ] as MeshVertexWeight[];
  });
  if (carried === 0 && ramped === 0) {
    throw new CompileError(
      `${where}: the soft mask "${spec.mask}" carries no vertex of this mesh — every one of its ${points.length} ` +
        'vertices samples black. A region that moves nothing is a physics constraint with nothing on the end of it; ' +
        'check that the mask is painted where the mesh actually is, and that it is white where the art is soft.', 'CE_COMPILE_SOFT_MASK_INERT',
    );
  }
  return { weights, levels, bone, mask: spec.mask, digest: depthDigest(sheet), carried, ramped };
}
