import { f32 } from '../core/float32.ts';
import { CompileError } from '../errors.ts';
import { type ModelMeshAttachment, type ModelVertices } from '../model.ts';
import { type RigMeshAttachment } from '../rig.ts';
import { type AttachmentContext } from './attachment-context.ts';
import { partPlate, plateAlpha } from './atlas-source.ts';
import { deformGeometryOf } from './deform-geometry.ts';
import { authoredHullAndEdges, measureAuthoredFit, drawingOvershoot } from './mesh-geometry.ts';
import { buildGeneratedMesh, meshTextureKeys, sampleMeshDepth } from './rig-mesh-generators.ts';
import { sheetGridOf } from './mesh-sheets.ts';
import { bindRawRun, checkRawRunShape } from './rig-vertex-geometry.ts';
import { atlasedImage, sequenceFrameSize, sequenceFrames, buildSequence } from './texture-attachments.ts';
import { bindNamedWeights } from './vertex-attachments.ts';

export function buildRigMesh(
  att: RigMeshAttachment,
  placeholder: string,
  where: string,
  ctx: AttachmentContext,
): ModelMeshAttachment {
  const authored =
    att.uvs !== undefined || att.triangles !== undefined || att.vertices !== undefined || att.weights !== undefined;
  if (authored && att.generator) {
    throw new CompileError(`${where}: a mesh is either authored geometry or a generator, never both`, 'CE_COMPILE_MESH_AUTHORED_AND_GENERATED');
  }
  if (att.generator) {
    if (att.depth !== undefined) {
      throw new CompileError(`${where}: attachment "depth" describes authored geometry; a generated mesh states its depth on the contour or grid generator instead`, 'CE_COMPILE_DEPTH_AUTHORED_REQUIRED');
    }
    return buildGeneratedMesh(att, att.generator, placeholder, where, ctx);
  }
  if (att.vertices && att.weights) {
    throw new CompileError(
      `${where}: a mesh gives geometry as "vertices" or as "weights", never both — "weights" is the by-name form of the same data`, 'CE_COMPILE_MESH_GEOMETRY_SOURCES_CONFLICT',
    );
  }
  if (!att.uvs || !att.triangles || !(att.vertices || att.weights)) {
    throw new CompileError(`${where}: an authored mesh needs uvs, triangles and vertices or weights (or a "generator")`, 'CE_COMPILE_MESH_GEOMETRY_MISSING');
  }
  const uvCount = att.uvs.length;
  let vertices: ModelVertices;
  let boundBones: string[] = [];
  if (att.weights) {
    if (att.boneIndexing === 'raw') {
      throw new CompileError(`${where}: "boneIndexing": "raw" describes a "vertices" run; "weights" always binds by name`, 'CE_COMPILE_NAMED_WEIGHTS_RAW_INDEXING');
    }
    if (att.weights.length !== uvCount / 2) {
      throw new CompileError(
        `${where}: weights cover ${att.weights.length} vertices but there are ${uvCount / 2} uv pairs`, 'CE_COMPILE_MESH_WEIGHT_UV_COUNT',
      );
    }
    vertices = { weighted: true, bindings: bindNamedWeights(att.weights, where, ctx) };
    boundBones = [...new Set(att.weights.flat().map((b) => b.bone))];
  } else {
    const raw = att.vertices!;
    // An unweighted mesh is one x,y per uv pair. It names no bone, so there is
    // nothing here to rebind and nothing to opt into.
    const weighted = raw.length !== uvCount;
    if (weighted && att.boneIndexing !== 'raw') {
      throw new CompileError(
        `${where}: this mesh's "vertices" is a weighted run, whose bone INDEXES point into the emitted bone array — ` +
          'a list the spec never writes, so inserting a bone rebinds every vertex in silence. ' +
          'Give the bindings by name as "weights": [[{ "bone": …, "x": …, "y": …, "weight": … }, …], …], ' +
          'or say "boneIndexing": "raw" on this attachment to keep the index form deliberately.', 'CE_COMPILE_MESH_WEIGHTED_RUN_IMPLICIT',
      );
    }
    if (weighted) {
      // Decoded to names once, here, against the model's bone order — which is
      // the order the emitter writes the indexes back in, so the emitted run is
      // the run the spec stated. A run the model cannot hold is refused by name
      // rather than left to `A20` at the gate (issue #917).
      checkRawRunShape(raw, uvCount / 2, `there are ${uvCount / 2} uv pairs`, where);
      const bindings = bindRawRun(raw, ctx.bones, where);
      vertices = { weighted: true, bindings };
      boundBones = [...new Set(bindings.flat().map((b) => b.bone))];
    } else {
      vertices = { weighted: false, xy: raw.map(f32) };
    }
  }
  const { hull, edges } = authoredHullAndEdges(att, uvCount / 2, att.triangles, where, { skin: ctx.skinName, slot: ctx.slotName, placeholder });
  // `width`/`height` are the size of the image the mesh is drawn on. Stated
  // wins; otherwise the PNG the attachment names, already measured for the
  // atlas — the same `CompiledImage.width` a region reads, so a page with a
  // `scale:` yields the drawing's size and not its texels. With neither stated
  // nor measurable it is a refusal, as it is for a region: 0 is not a size the
  // spec stated, and the editor shows whatever is written here as the image's
  // dimensions (it showed 32x32, its missing-image placeholder, for a 0x0 mesh).
  const img = att.image === undefined ? undefined : atlasedImage(att.image, where, ctx);
  const seqSize = att.sequence === undefined ? null : sequenceFrameSize(sequenceFrames(att, placeholder, where, ctx), att, where);
  const width = seqSize !== null ? seqSize.width : (att.width ?? img?.width);
  const height = seqSize !== null ? seqSize.height : (att.height ?? img?.height);
  if (width === undefined || height === undefined) {
    throw new CompileError(
      `${where}: a mesh needs width and height — give them, or give an "image" and rigc will measure the PNG`, 'CE_COMPILE_MESH_SIZE_MISSING',
    );
  }
  const out: ModelMeshAttachment = {
    kind: 'mesh',
    ...meshTextureKeys(att, placeholder),
    uvs: att.uvs.map(f32),
    triangles: att.triangles,
    vertices,
    hull,
    edges,
    width: f32(width),
    height: f32(height),
  };
  if (att.sequence !== undefined) out.sequence = buildSequence(att.sequence);
  let depth: ReturnType<typeof sampleMeshDepth> | undefined;
  if (att.depth !== undefined) {
    if (img === undefined) {
      throw new CompileError(`${where}: an authored mesh with "depth" needs an "image" to locate the part's pixel grid`, 'CE_COMPILE_DEPTH_IMAGE_REQUIRED');
    }
    const anchor = ctx.transforms.get(ctx.anchorBone);
    if (!anchor) throw new CompileError(`${where}: slot bone "${ctx.anchorBone}" has no setup transform`, 'CE_COMPILE_SLOT_SETUP_TRANSFORM_MISSING');
    const geometry = deformGeometryOf(out, where, ctx.transforms, anchor);
    if (geometry.setup === null) {
      throw new CompileError(`${where}: depth needs resolved setup positions — ${geometry.setupWhy}`, 'CE_COMPILE_DEFORM_TRANSFORM_SETUP_UNRESOLVED');
    }
    const world = geometry.setup;
    const plate = partPlate(img);
    const toArt = img.width / plate.width;
    // The generator's window is centred on the slot bone's setup WORLD origin.
    // UVs describe texture placement, not a vertex's position in that window.
    const points: Array<[number, number]> = [];
    for (let v = 0; v < world.length; v += 2) {
      points.push([(world[v] - anchor.worldX + img.width / 2) / toArt,
        (img.height / 2 - (world[v + 1] - anchor.worldY)) / toArt]);
    }
    depth = sampleMeshDepth(att.depth, where, 'authored', points, att.triangles,
      (px, py) => [anchor.worldX + px * toArt - img.width / 2, anchor.worldY + img.height / 2 - py * toArt],
      img.pageGrid === undefined ? plateAlpha(plate) : { unlocated: img.pageGrid.said },
      sheetGridOf(img, plate), ctx,
      Array.from({ length: world.length / 2 }, (_, v) => [world[2 * v], world[2 * v + 1]]));
    geometry.depth = depth.z;
    ctx.depths.set(`${ctx.skinName}/${ctx.slotName}/${placeholder}`, { z: depth.z, geometry });
  }
  // Register it as `authored`: geometry rigc did not build and whose topology it
  // therefore gets to assume nothing about. The generator-topology assertions
  // read this and skip rather than measuring a ring that was never a ring.
  ctx.meshBones.add(ctx.anchorBone);
  for (const name of boundBones) ctx.meshBones.add(name);
  const measured = measureAuthoredFit(att, ctx);
  const fit = measured === null || 'withheld' in measured ? null : measured;
  ctx.meshes.push({
    slot: ctx.slotName,
    kind: 'authored',
    ...(depth === undefined ? {} : { depth: depth.summary }),
    attachments: [ctx.slotName],
    vertices: uvCount / 2,
    triangles: att.triangles.length / 3,
    bones: boundBones.length ? boundBones : [ctx.anchorBone],
    coverage: fit === null ? undefined : f32(fit.coverage),
    ...(fit === null ? {} : drawingOvershoot(fit.overshoot, fit.pageScale)),
    ...(measured !== null && 'withheld' in measured ? { fitWithheld: measured.withheld } : {}),
  });
  return out;
}
