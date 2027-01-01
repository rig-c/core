import { CompileError } from '../../errors.ts';
import { f32 } from '../../core/float32.ts';
import { buildSegmentsLattice, MeshError, type SegmentsInfluence } from '../../mesh.ts';
import type { ModelMeshAttachment } from '../../model.ts';
import type { RigMeshAttachment } from '../../rig.ts';
import type { AttachmentContext } from '../attachment-context.ts';
import { partPlate, plateAlpha } from '../atlas-source.ts';
import { generatedHullAndEdges } from '../mesh-geometry.ts';
import { segmentsGeometry, segmentsOptions } from '../segments.ts';
import { atlasedImage } from '../texture-attachments.ts';
import { checkedPlateBindings, meshBoneRef, type MeshPolicy } from './shared.ts';

/**
 * The `influence` block's four fields (issue #1415), each refused by name: none
 * has a default, because the reach and the cap are judgements about this
 * cloth and the shape decides how a link enters a vertex's blend. Stated
 * beside `falloff` it is refused too — the two are two models of one share.
 */
function readInfluence(
  segmentsInfluenceOf: MeshPolicy['segmentsInfluenceOf'],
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
  return segmentsInfluenceOf({ radius: i.radius, across: i.across, max: i.max, shape: i.shape }, where);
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
  { meshTextureKeys, segmentsInfluenceOf }: MeshPolicy,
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

  const influence = generator.influence === undefined ? null : readInfluence(segmentsInfluenceOf, generator, where);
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
  const storedVertices = checkedPlateBindings(vertices, where);
  ctx.meshBones.add(ctx.anchorBone);
  for (const name of boundBones) ctx.meshBones.add(name);
  ctx.meshes.push(report);
  return {
    kind: 'mesh',
    ...meshTextureKeys(att, placeholder),
    uvs: geometry.uvs.map(f32),
    triangles: geometry.triangles,
    vertices: storedVertices,
    ...generatedHullAndEdges(geometry, where),
    width: f32(w),
    height: f32(h),
  };
}
