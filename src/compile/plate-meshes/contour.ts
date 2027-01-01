import { CompileError } from '../../errors.ts';
import { f32 } from '../../core/float32.ts';
import { bindWeightedVertices, buildContourMesh, MeshError } from '../../mesh.ts';
import type { ModelMeshAttachment } from '../../model.ts';
import type { RigMeshAttachment } from '../../rig.ts';
import { toBoneLocal } from '../../transform.ts';
import type { AttachmentContext } from '../attachment-context.ts';
import { partPlate, plateAlpha } from '../atlas-source.ts';
import { drawingOvershoot, generatedHullAndEdges } from '../mesh-geometry.ts';
import { sheetGridOf } from '../mesh-sheets.ts';
import { atlasedImage } from '../texture-attachments.ts';
import { checkedPlateBindings, type MeshPolicy } from './shared.ts';

/**
 * Build a `contour` mesh: measure the attachment's own PNG, trace it, mesh it.
 *
 * ## Why this branch does not share the one above
 *
 * A `ring` or a `ribbon` takes its window size from the spec and its authority
 * from control bones. A contour takes both from the art: the size is the PNG's
 * own (so there is no number to disagree with the pixels), and there are no
 * control bones at all, because every vertex is pinned to the slot bone —
 * `buildContourMesh`'s header says why that is the whole weighting model.
 *
 * ⚠️ It reads PIXELS, which nothing else in this compiler does. `src/png.ts`
 * deliberately stops at the header, so the decode comes from
 * [`tools/plate.ts`](../../../tools/plate.ts) — the same codec `render` and `check`
 * already sample pages with, so "what alpha does this file have" has one answer
 * in this repository rather than two.
 *
 * The placement is the one the generator path documents: no manifest means no
 * crop to flip against, so the part window is centred on its own slot bone —
 * which is also what puts an undeformed contour mesh exactly where the plain
 * region attachment would have drawn it.
 */
export function buildContourAttachment(
  { meshTextureKeys, sampleMeshDepth, contourDefaults }: MeshPolicy,
  att: RigMeshAttachment,
  generator: Extract<NonNullable<RigMeshAttachment['generator']>, { kind: 'contour' }>,
  placeholder: string,
  where: string,
  ctx: AttachmentContext,
): ModelMeshAttachment {
  if (att.image === undefined) {
    throw new CompileError(
      `${where}: a "contour" generator traces the part's own alpha, so the attachment needs an "image" — ` +
        'there is nothing else here that says which pixels to measure', 'CE_COMPILE_CONTOUR_IMAGE_MISSING',
    );
  }
  const img = atlasedImage(att.image, where, ctx);
  // 🔒 **A trace needs the part's texels, and on a page that is not its
  // declared size the lift does not have them** (issue #750). `extractRegion`
  // addresses the page at the coordinates the atlas states; on a file of any
  // other size those are a different part of the picture — measured on a
  // half-resolution pack, the lift came back with no pixel above alpha 0 and
  // the build refused with "there is no silhouette to trace", a true sentence
  // about the wrong texels. Unlike an authored mesh's fit, which is a
  // measurement and is withheld, this outline IS the geometry: there is no mesh
  // to build without it, and the compiler invents none. So it is refused, with
  // `A06`'s own sentence, which names the ratio and the repair — on `build`
  // this refusal arrives before the gate, where `A06` would have said it.
  if (img.pageGrid !== undefined) {
    throw new CompileError(
      `${where}: a "contour" generator traces the part's own alpha, and "${att.image}" is lifted off a packed ` +
        'page at the coordinates the atlas states, which on this file are not where its texels are — so there is ' +
        `no silhouette here to trace, only another part of the page. ${img.pageGrid.sentence}`, 'CE_COMPILE_CONTOUR_ATLAS_GRID_UNSUPPORTED',
    );
  }
  // ⚠️ Nothing here reads the PNG's colour type. `hasAlpha` answers "where does
  // this file keep its alpha", not "is any pixel of it transparent" — a tRNS
  // chunk is real transparency (issue #215) and an all-255 alpha channel is
  // none — so "this part has no silhouette to trace" is a question about pixels,
  // and `buildContourMesh` refuses it by counting them.
  const plate = partPlate(img);
  const alpha = plateAlpha(plate);

  const margin = generator.margin ?? contourDefaults.margin;
  const maxVertices = generator.maxVertices ?? contourDefaults.maxVertices;
  const threshold = generator.alpha ?? contourDefaults.alpha;
  let geometry;
  try {
    geometry = buildContourMesh({
      mask: { width: plate.width, height: plate.height, alpha },
      threshold,
      tolerance: generator.tolerance,
      margin,
      maxVertices,
      // The spec's two distances are the drawing's pixels; on a `scale:` page
      // the trace runs on texels, and the STATED scale is what converts them
      // (issue #779). Off one, `atlasScale` is absent and nothing is multiplied.
      ...(img.atlasScale === undefined ? {} : { pageScale: img.atlasScale }),
    });
  } catch (err) {
    if (err instanceof MeshError) throw new CompileError(`${where}: ${err.message}`, 'CE_COMPILE_CONTOUR_GENERATOR_INVALID');
    throw err;
  }

  // Two grids, and they are the same one except on an imported page that
  // declares a `scale:`. The trace happens on the pixels that exist — the
  // plate's — and the mapping into world units below is the DRAWING's, which is
  // what `img.width/height` are (`resolveFromAtlas`). Keeping them apart is what
  // stops a contour mesh and a plain region attachment of the same imported art
  // from landing in different units (#267); on the loose path and on any pack at
  // `scale: 1` the two are equal and `toArt` is 1, so nothing moves.
  const w = img.width;
  const h = img.height;
  const toArt = w / plate.width;
  if (att.width !== undefined && att.width !== w) {
    throw new CompileError(`${where}: the spec says width ${att.width} and "${att.image}" measures ${w}`, 'CE_COMPILE_GENERATED_IMAGE_WIDTH_MISMATCH');
  }
  if (att.height !== undefined && att.height !== h) {
    throw new CompileError(`${where}: the spec says height ${att.height} and "${att.image}" measures ${h}`, 'CE_COMPILE_GENERATED_IMAGE_HEIGHT_MISMATCH');
  }
  const anchor = ctx.transforms.get(ctx.anchorBone);
  const frame = ctx.exactFrames.get(ctx.anchorBone);
  if (!anchor || !frame) throw new CompileError(`${where}: slot bone "${ctx.anchorBone}" has no setup transform`, 'CE_COMPILE_SLOT_SETUP_TRANSFORM_MISSING');
  if (!ctx.bones.some((b) => b.name === ctx.anchorBone)) {
    throw new CompileError(`${where}: slot bone "${ctx.anchorBone}" is not in the rig's bone list`, 'CE_COMPILE_SLOT_BONE_NOT_DECLARED');
  }
  const vertices = bindWeightedVertices(
    geometry,
    (px, py) => [anchor.worldX + px * toArt - w / 2, anchor.worldY + h / 2 - py * toArt],
    { anchor: { name: ctx.anchorBone, toBind: (wx, wy) => toBoneLocal(anchor, wx, wy) }, controls: [] },
  );
  // The vertices are on the TRACED grid — the plate's — and the depth map is
  // read at the same point of the drawing, which on a `scale:` page is that
  // position over the stated scale (`sheetRatio`, issue #762). `toArt` scales
  // positions into world units afterwards and does not touch `z`, which
  // carries its own stated scale.
  const depth =
    generator.depth === undefined
      ? undefined
      :
        sampleMeshDepth(
          generator.depth,
          where,
          'contour',
          geometry.points,
          geometry.triangles,
          (px, py) => toBoneLocal(frame, frame.worldX + px * toArt - w / 2, frame.worldY + h / 2 - py * toArt),
          alpha,
          sheetGridOf(img, plate),
          ctx,
        );
  const storedVertices = checkedPlateBindings(vertices, where);
  ctx.meshBones.add(ctx.anchorBone);
  if (depth !== undefined) ctx.depths.set(`${ctx.skinName}/${ctx.slotName}/${placeholder}`, depth.z);
  ctx.meshes.push({
    slot: ctx.slotName,
    kind: 'contour',
    attachments: [placeholder],
    vertices: geometry.uvs.length / 2,
    triangles: geometry.triangles.length / 3,
    bones: [ctx.anchorBone],
    coverage: geometry.contour?.coverage,
    // In the drawing's pixels, like the authored fit's (issue #762). The trace
    // runs on the plate's grid with the spec's margin and tolerance converted
    // onto it by the stated scale (issue #779), and its refusals state both.
    ...(geometry.contour === undefined ? {} : drawingOvershoot(geometry.contour.overshoot, img.atlasScale)),
    holePixels: geometry.contour?.holePixels,
    depth: depth?.summary,
  });
  // Same rule a region attachment follows: the atlas region is the PNG's
  // basename, so a placeholder named anything else needs `path` written down or
  // the loader resolves nothing. Stated once in `attachmentPath` since #577 —
  // this comment used to be the rule's only statement, beside four emit sites
  // that disagreed with it — and spread right after `type` by
  // `meshTextureKeys` since #791.
  const out: ModelMeshAttachment = {
    kind: 'mesh',
    ...meshTextureKeys(att, placeholder),
    uvs: geometry.uvs.map(f32),
    triangles: geometry.triangles,
    vertices: storedVertices,
    ...generatedHullAndEdges(geometry, where),
    width: f32(w),
    height: f32(h),
  };
  return out;
}
