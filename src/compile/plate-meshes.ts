import { CompileError } from '../errors.ts';
import { f32 } from '../core/float32.ts';
import { type RigMeshAttachment, RIG_INFLUENCE_SHAPES } from '../rig.ts';
import {
  buildContourMesh,
  buildGridMesh,
  bindWeightedVertices,
  MeshError,
  buildSegmentsLattice,
  type MeshBoneRef,
  type SegmentsInfluence,
} from '../mesh.ts';
import { toBoneLocal } from '../transform.ts';
import { type ModelMeshAttachment } from '../model.ts';
import { partPlate, plateAlpha } from './atlas-source.ts';
import { atlasedImage } from './texture-attachments.ts';
import { type AttachmentContext } from './attachment-context.ts';
import { bindingsOnF32 } from './vertex-attachments.ts';
import { drawingOvershoot, generatedHullAndEdges } from './mesh-geometry.ts';
import { segmentsGeometry, segmentsOptions } from './segments.ts';

import { sampleMeshDepth, sheetGridOf, softRegionWeights, type CheckDepth } from './mesh-sheets.ts';

interface MeshPolicy {
  meshTextureKeys: (att: RigMeshAttachment, placeholder: string) => Pick<ModelMeshAttachment, 'path' | 'color'>;
  checkDepth: CheckDepth;
  contourDefaults: { readonly margin: number; readonly maxVertices: number; readonly alpha: number };
}

/** One bone of the rig as `bindWeightedVertices` wants it: by name, with its setup inverse. */
function meshBoneRef(name: string, where: string, ctx: AttachmentContext): MeshBoneRef {
  const transform = ctx.transforms.get(name);
  if (!transform) throw new CompileError(`${where}: bone "${name}" has no setup transform`, 'CE_COMPILE_MESH_BONE_SETUP_TRANSFORM_MISSING');
  if (!ctx.bones.some((b) => b.name === name)) throw new CompileError(`${where}: bone "${name}" is not in the rig's bone list`, 'CE_COMPILE_MESH_BONE_NOT_DECLARED');
  return { name, toBind: (wx, wy) => toBoneLocal(transform, wx, wy) };
}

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
  { meshTextureKeys, checkDepth }: MeshPolicy,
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
          checkDepth,
          generator.depth,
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
          where,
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
    vertices: bindingsOnF32(vertices),
    ...generatedHullAndEdges(geometry, where),
    width: f32(w),
    height: f32(h),
  };
  return out;
}

/**
 * The `influence` block's four fields (issue #1415), each refused by name: none
 * has a default, because the reach and the cap are judgements about this
 * cloth and the shape decides how a link enters a vertex's blend. Stated
 * beside `falloff` it is refused too — the two are two models of one share.
 */
function segmentsInfluenceOf(
  generator: Extract<NonNullable<RigMeshAttachment['generator']>, { kind: 'segments' }>,
  where: string,
): SegmentsInfluence {
  const spec: unknown = generator.influence;
  if (generator.falloff !== undefined) {
    throw new CompileError(
      `${where}: the "segments" generator states both "falloff" and "influence". Both turn a distance into a ` +
        'share — "falloff" as 1 / (d + radius)^power over every segment, "influence" as a pull that reaches zero at ' +
        'its "radius" — and a mesh is weighted by one of them: remove the other', 'CE_COMPILE_SEGMENTS_WEIGHT_MODE_CONFLICT',
    );
  }
  if (typeof spec !== 'object' || spec === null || Array.isArray(spec)) {
    throw new CompileError(
      `${where}: "influence" is ${JSON.stringify(spec)}; it is { "radius", "across", "max", "shape" }, every one required`, 'CE_COMPILE_SEGMENTS_INFLUENCE_INVALID',
    );
  }
  const i = spec as Partial<Record<keyof SegmentsInfluence, unknown>>;
  if (typeof i.radius !== 'number' || !Number.isFinite(i.radius) || !(i.radius > 0)) {
    throw new CompileError(
      `${where}: "influence.radius" is ${JSON.stringify(i.radius) ?? 'absent'}; it is how far a link reaches, in ` +
        "the part's pixels, a positive number with no default — a length on this art: a link whose segment is that " +
        'far from a vertex or farther never pulls it', 'CE_COMPILE_SEGMENTS_INFLUENCE_RADIUS_INVALID',
    );
  }
  if (typeof i.across !== 'boolean') {
    throw new CompileError(
      `${where}: "influence.across" is ${JSON.stringify(i.across) ?? 'absent'}; it is true (every link within ` +
        '"radius" pulls, across the entries of "bones") or false (only the links of the entry nearest the vertex), ' +
        "with no default — whether a chain may pull its neighbour's cloth is the decision this field is", 'CE_COMPILE_SEGMENTS_INFLUENCE_ACROSS_INVALID',
    );
  }
  if (typeof i.max !== 'number' || !Number.isInteger(i.max) || i.max < 1) {
    throw new CompileError(
      `${where}: "influence.max" is ${JSON.stringify(i.max) ?? 'absent'}; it is how many links may pull one vertex, ` +
        'the strongest kept, a whole number of at least 1 with no default', 'CE_COMPILE_SEGMENTS_INFLUENCE_MAX_INVALID',
    );
  }
  const shape = RIG_INFLUENCE_SHAPES.find((name) => name === i.shape);
  if (shape === undefined) {
    throw new CompileError(
      `${where}: "influence.shape" is ${JSON.stringify(i.shape) ?? 'absent'}; one of ` +
        `${RIG_INFLUENCE_SHAPES.map((name) => JSON.stringify(name)).join(', ')} — how a pull falls from 1 on a link ` +
        'to 0 at "radius", with no default: "linear" is 1 - d/radius, "smooth" arrives at both ends with zero slope', 'CE_COMPILE_SEGMENTS_INFLUENCE_SHAPE_INVALID',
    );
  }
  return { radius: i.radius, across: i.across, max: i.max, shape };
}

/**
 * Build a `segments` mesh: a lattice over the part's alpha, weighted by distance
 * to the bone segments `bones` names.
 *
 * ⭐ `bones` is the one decision the author makes, and everything else is read
 * off something already in front of the compiler: the lattice off the image's
 * alpha, each segment off the skeleton's setup pose (a bone's origin, the next
 * chain link's origin, a bone's `length` tip) or off the two points a span
 * states, and every weight off the distance between a vertex and those
 * segments. No segment is invented — a bone with no `length` and no next link
 * has an origin and no segment, and is refused by name.
 *
 * The placement is the one every generator on this route uses — the slot bone
 * at the window's centre — unless `anchor` says where in the part's pixels the
 * slot bone sits, which is what a part drawn somewhere other than centred on
 * its bone needs, because unlike a pinned generator this one's weights depend
 * on where the art is relative to the bones.
 */
export function buildSegmentsAttachment(
  { meshTextureKeys }: MeshPolicy,
  att: RigMeshAttachment,
  generator: Extract<NonNullable<RigMeshAttachment['generator']>, { kind: 'segments' }>,
  placeholder: string,
  where: string,
  ctx: AttachmentContext,
): ModelMeshAttachment {
  if (att.image === undefined) {
    throw new CompileError(
      `${where}: a "segments" generator lays its lattice over the part's own alpha, so the attachment needs an ` +
        '"image" — there is nothing else here that says which pixels are art', 'CE_COMPILE_SEGMENTS_IMAGE_MISSING',
    );
  }
  const img = atlasedImage(att.image, where, ctx);
  if (img.pageGrid !== undefined) {
    throw new CompileError(
      `${where}: a "segments" generator lays its lattice over the part's own alpha, and "${att.image}" is lifted ` +
        'off a packed page at the coordinates the atlas states, which on this file are not where its texels are — ' +
        `so there is no art here to cover, only another part of the page. ${img.pageGrid.sentence}`, 'CE_COMPILE_SEGMENTS_ATLAS_GRID_UNSUPPORTED',
    );
  }
  if (img.atlasScale !== undefined) {
    throw new CompileError(
      `${where}: a "segments" generator measures its "cell" and its falloff "radius" in the part's pixels, and ` +
        `"${att.image}" sits on a page that declares scale: ${img.atlasScale}, where a pixel of the drawing is not a ` +
        'texel of the page. This generator does not convert between the two; build it from the loose part, or ' +
        'from a pack at scale 1', 'CE_COMPILE_SEGMENTS_ATLAS_SCALE_UNSUPPORTED',
    );
  }

  const influence = generator.influence === undefined ? null : segmentsInfluenceOf(generator, where);
  const options = segmentsOptions(generator, where, influence);
  const plate = partPlate(img);
  let lattice;
  try {
    lattice = buildSegmentsLattice({
      mask: { width: plate.width, height: plate.height, alpha: plateAlpha(plate) },
      threshold: options.threshold,
      cell: generator.cell,
    });
  } catch (err) {
    if (err instanceof MeshError) throw new CompileError(`${where}: ${err.message}`, 'CE_COMPILE_SEGMENTS_LATTICE_INVALID');
    throw err;
  }
  const { geometry, vertices, report, boundBones, w, h } = segmentsGeometry({
    att, generator, placeholder, where, ctx, img, plate, lattice, options,
    boneRef: (name) => meshBoneRef(name, where, ctx),
  });
  ctx.meshBones.add(ctx.anchorBone);
  for (const name of boundBones) ctx.meshBones.add(name);
  ctx.meshes.push(report);
  return {
    kind: 'mesh',
    ...meshTextureKeys(att, placeholder),
    uvs: geometry.uvs.map(f32),
    triangles: geometry.triangles,
    vertices: bindingsOnF32(vertices),
    ...generatedHullAndEdges(geometry, where),
    width: f32(w),
    height: f32(h),
  };
}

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
 * [`tools/plate.ts`](../tools/plate.ts) — the same codec `render` and `check`
 * already sample pages with, so "what alpha does this file have" has one answer
 * in this repository rather than two.
 *
 * The placement is the one the generator path documents: no manifest means no
 * crop to flip against, so the part window is centred on its own slot bone —
 * which is also what puts an undeformed contour mesh exactly where the plain
 * region attachment would have drawn it.
 */
export function buildContourAttachment(
  { meshTextureKeys, checkDepth, contourDefaults }: MeshPolicy,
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
  ctx.meshBones.add(ctx.anchorBone);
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
          checkDepth,
          generator.depth,
          'contour',
          geometry.points,
          geometry.triangles,
          (px, py) => toBoneLocal(frame, frame.worldX + px * toArt - w / 2, frame.worldY + h / 2 - py * toArt),
          alpha,
          sheetGridOf(img, plate),
          where,
          ctx,
        );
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
    vertices: bindingsOnF32(vertices),
    ...generatedHullAndEdges(geometry, where),
    width: f32(w),
    height: f32(h),
  };
  return out;
}
