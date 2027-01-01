import { CompileError } from '../../errors.ts';
import { f32 } from '../../core/float32.ts';
import { bindWeightedVertices, buildGridMesh, MeshError } from '../../mesh.ts';
import type { ModelMeshAttachment } from '../../model.ts';
import type { RigMeshAttachment } from '../../rig.ts';
import { toBoneLocal } from '../../transform.ts';
import type { AttachmentContext } from '../attachment-context.ts';
import { partPlate, plateAlpha } from '../atlas-source.ts';
import { generatedHullAndEdges } from '../mesh-geometry.ts';
import { sheetGridOf, softRegionWeights } from '../mesh-sheets.ts';
import { atlasedImage } from '../texture-attachments.ts';
import { checkedPlateBindings, meshBoneRef, type MeshPolicy } from './shared.ts';

/**
 * Build a `grid` mesh: a lattice over the part window, at stated positions.
 *
 * It shares `contour`'s placement and weighting exactly — the window is the
 * PNG's own size, the mesh is centred on its slot bone, and every vertex is
 * pinned to that bone at weight 1 — and differs only in where the vertices go.
 * The two are kept as separate functions rather than one with a branch because
 * what they measure is different: a contour asks the art where its edge is and
 * reports how well it covered it, and a grid asks nothing of the art at all.
 *
 * ⭐ Why this exists at all: the lattice was being written BY HAND. The worked
 * portrait shipped 25 vertex pairs, 32 triangles and a perimeter numbered in
 * the one order the loader accepts — all of it a person's arithmetic, on the
 * one topology whose correctness is least visible. A hand-numbered hull that
 * lists an interior vertex first loads, draws and deforms wrong.
 */
export function buildGridAttachment(
  { meshTextureKeys, sampleMeshDepth }: MeshPolicy,
  att: RigMeshAttachment,
  generator: Extract<NonNullable<RigMeshAttachment['generator']>, { kind: 'grid' }>,
  placeholder: string,
  where: string,
  ctx: AttachmentContext,
): ModelMeshAttachment {
  if (att.image === undefined) {
    throw new CompileError(
      `${where}: a "grid" generator lays its lattice over the part's own window, so the attachment needs an ` +
        '"image" — there is nothing else here that says how big that window is', 'CE_COMPILE_GRID_IMAGE_MISSING',
    );
  }
  const stated = generator.us !== undefined || generator.vs !== undefined;
  const even = generator.cols !== undefined || generator.rows !== undefined;
  if (stated && even) {
    throw new CompileError(
      `${where}: the "grid" generator states both positions ("us"/"vs") and a count ("cols"/"rows"). They are two ` +
        'answers to where the columns go, and a spec carrying both leaves a reader unable to say which one built ' +
        'the mesh. Drop one — positions are the more precise of the two.', 'CE_COMPILE_GRID_POSITIONS_AND_COUNT',
    );
  }
  if (!stated && !even) {
    throw new CompileError(
      `${where}: the "grid" generator says neither where its columns go ("us"/"vs", fractions of the window) nor ` +
        'how many there are ("cols"/"rows"). A lattice is not a default.', 'CE_COMPILE_GRID_POSITION_AND_COUNT_MISSING',
    );
  }
  const spread = (n: unknown, name: string): number[] => {
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 2) {
      throw new CompileError(`${where}: "${name}" is ${JSON.stringify(n)}; it is a whole number of at least 2`, 'CE_COMPILE_GRID_COUNT_INVALID');
    }
    // An even division spans the whole window. A lattice that should sit inside
    // it states its own positions — which is what `us`/`vs` are for.
    return Array.from({ length: n }, (_, i) => i / (n - 1));
  };
  const us = stated ? generator.us : spread(generator.cols, 'cols');
  const vs = stated ? generator.vs : spread(generator.rows, 'rows');
  if (us === undefined || vs === undefined) {
    throw new CompileError(
      `${where}: the "grid" generator states ${us === undefined ? '"vs"' : '"us"'} and not ` +
        `${us === undefined ? '"us"' : '"vs"'}; a lattice needs both axes`, 'CE_COMPILE_GRID_AXIS_MISSING',
    );
  }

  const img = atlasedImage(att.image, where, ctx);
  const plate = partPlate(img);

  let geometry;
  try {
    geometry = buildGridMesh({ size: [plate.width, plate.height], us, vs });
  } catch (err) {
    if (err instanceof MeshError) throw new CompileError(`${where}: ${err.message}`, 'CE_COMPILE_GRID_GENERATOR_INVALID');
    throw err;
  }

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
  // Sampled BEFORE the encode, because `bind` rewrites the weights the encode
  // then writes out.
  const depth =
    generator.depth === undefined
      ? undefined
      :
        sampleMeshDepth(
          generator.depth,
          where,
          'grid',
          geometry.points,
          geometry.triangles,
          (px, py) => toBoneLocal(frame, frame.worldX + px * toArt - w / 2, frame.worldY + h / 2 - py * toArt),
          // The lattice's geometry takes nothing off the texels — its window is
          // the plate's size, which is the atlas's own `offsets` — so a page
          // whose file is not its declared size costs a grid only this one
          // count, and the count is what is withheld (issue #750).
          img.pageGrid === undefined ? plateAlpha(plate) : { unlocated: img.pageGrid.said },
          sheetGridOf(img, plate),
          ctx,
        );
  const bound =
    generator.soft === undefined
      ? undefined
      : softRegionWeights(generator.soft, geometry.points, sheetGridOf(img, plate), where, ctx);
  if (bound) geometry = { ...geometry, weights: bound.weights };
  const vertices = bindWeightedVertices(
    geometry,
    (px, py) => [anchor.worldX + px * toArt - w / 2, anchor.worldY + h / 2 - py * toArt],
    {
      anchor: { name: ctx.anchorBone, toBind: (wx, wy) => toBoneLocal(anchor, wx, wy) },
      controls: bound ? [meshBoneRef(bound.bone, where, ctx)] : [],
    },
  );
  const storedVertices = checkedPlateBindings(vertices, where);
  ctx.meshBones.add(ctx.anchorBone);
  if (bound) ctx.meshBones.add(bound.bone);
  if (depth !== undefined) ctx.depths.set(`${ctx.skinName}/${ctx.slotName}/${placeholder}`, depth.z);
  if (bound) ctx.softMasks.set(`${ctx.skinName}/${ctx.slotName}/${placeholder}`, { mask: bound.mask, levels: bound.levels });
  ctx.meshes.push({
    slot: ctx.slotName,
    kind: 'grid',
    attachments: [placeholder],
    vertices: geometry.uvs.length / 2,
    triangles: geometry.triangles.length / 3,
    bones: bound ? [ctx.anchorBone, bound.bone] : [ctx.anchorBone],
    depth: depth?.summary,
    soft:
      bound === undefined
        ? undefined
        : { mask: bound.mask, digest: bound.digest, bone: bound.bone, carried: bound.carried, ramped: bound.ramped },
  });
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
