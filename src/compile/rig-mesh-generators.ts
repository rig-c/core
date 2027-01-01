import { f32 } from '../core/float32.ts';
import { DEPTH_TONE_IDENTITY, DepthError, checkTone, checkZScale, type DepthTone } from '../depth.ts';
import { CompileError } from '../errors.ts';
import {
  buildRibbonMesh,
  buildRingMesh,
  bindWeightedVertices,
  MeshError,
  ringControlAngles,
  type MeshBoneRef,
  type SegmentsInfluence,
} from '../mesh.ts';
import { type ModelMeshAttachment } from '../model.ts';
import { RIG_INFLUENCE_SHAPES, type RigDepthMap, type RigMeshAttachment } from '../rig.ts';
import { toBoneLocal, type BoneTransform } from '../transform.ts';
import { type AttachmentContext } from './attachment-context.ts';
import { generatedHullAndEdges } from './mesh-geometry.ts';
import { sampleDepthSheet, type DepthInputs } from './mesh-sheets.ts';
import { buildContourAttachment, buildGridAttachment, buildSegmentsAttachment, type InfluenceInput } from './plate-meshes.ts';
import { attachmentPath } from './texture-attachments.ts';
import { bindingsOnF32 } from './vertex-attachments.ts';

/**
 * A mesh attachment's `path` and `color` — the two values every mesh builder
 * spreads into its record, and which `emitMesh` (`src/emit_spine.ts`) writes
 * right after `type` (issue #791; the position moved to the emitter with #917).
 *
 * 🔬 The editor writes a mesh `type, path, color, uvs, …`: right after `type`,
 * `path` before `color` — measured on a production set (#791), not on
 * `examples/`. There 18 meshes whose `path` differs from their name wrote it
 * second and 1 mesh with a `color` wrote that second; no object carried both, so
 * `path` before `color` is the order the two measured positions leave, not a
 * third measurement. The twelve exports carry neither key on a mesh, which is
 * why `EDITOR_KEY_ORDER`'s `mesh attachment` row does not list them: an unlisted
 * key keeps its constructor's index, so the position is stated in the one
 * constructor that writes the bytes, `emitMesh`, and the row stays what the
 * public exports derive.
 *
 * ⚠️ Not a linked mesh's, and not a region's. Neither was in the measured set —
 * a region's `path` stays where `buildRigRegion` puts it, a linked mesh's
 * keys where `buildRigLinkedMesh` does — because the analogy to a mesh is
 * obvious and it is not a measurement.
 */
export function meshTextureKeys(att: { name?: string; path?: string; image?: string; color?: string }, placeholder: string): Pick<ModelMeshAttachment, 'path' | 'color'> {
  const out: Pick<ModelMeshAttachment, 'path' | 'color'> = {};
  const path = attachmentPath(att, placeholder);
  if (path !== undefined) out.path = path;
  if (att.color !== undefined) out.color = att.color;
  return out;
}

/**
 * Invoke a `src/mesh.ts` builder from rig-spec data.
 *
 * ⚠️ This is the path a skeleton with NO cut manifest takes. A cut that has one
 * invokes the same builders through the manifest's `mesh` block instead, because
 * everything the builders need — the mask contour, the aperture centre, the part
 * window — is measured art, and measured art has exactly one home.
 */
export function buildGeneratedMesh(
  att: RigMeshAttachment,
  generator: NonNullable<RigMeshAttachment['generator']>,
  placeholder: string,
  where: string,
  ctx: AttachmentContext,
): ModelMeshAttachment {
  if (generator.kind === 'contour') return buildContourAttachment(meshPolicy, att, generator, placeholder, where, ctx);
  if (generator.kind === 'grid') return buildGridAttachment(meshPolicy, att, generator, placeholder, where, ctx);
  if (generator.kind === 'segments') return buildSegmentsAttachment(meshPolicy, att, generator, placeholder, where, ctx);
  const controls = generator.kind === 'ring' ? generator.controls : generator.chain;
  // Resolving the bone and its setup transform is one step with two named
  // refusals, because the ring's control angles need the transform and the bind
  // needs the bone — and the two must refuse a bone the rig lacks in the same
  // words whichever of them asks for it first.
  // Two readings of one bone (issue #1021): the runtime's matrices to bind
  // through, and the exact frame to measure the control angles in.
  const resolve = (name: string, frames: Map<string, BoneTransform> = ctx.transforms): BoneTransform => {
    if (!ctx.bones.some((b) => b.name === name)) throw new CompileError(`${where}: mesh bone "${name}" is not in the rig's bone list`, 'CE_COMPILE_MESH_BONE_UNKNOWN');
    const transform = frames.get(name);
    if (!transform) throw new CompileError(`${where}: no setup transform for mesh bone "${name}"`, 'CE_COMPILE_MESH_BONE_TRANSFORM_MISSING');
    return transform;
  };
  const refFor = (name: string): MeshBoneRef => {
    const transform = resolve(name);
    return { name, toBind: (wx, wy) => toBoneLocal(transform, wx, wy) };
  };
  // The generator works in part-local pixels, y down. Without a manifest there is
  // no crop to flip against, so the part window is centred on its own slot bone.
  // `place` is that placement and `toPartLocal` is its inverse — which is the
  // conversion a control bone's own position has to come back through before its
  // angle about the aperture means anything (issue #684).
  const [w, h] = generator.size;
  const anchor = ctx.transforms.get(ctx.anchorBone);
  if (!anchor) throw new CompileError(`${where}: slot bone "${ctx.anchorBone}" has no setup transform`, 'CE_COMPILE_SLOT_SETUP_TRANSFORM_MISSING');
  const place = (px: number, py: number): [number, number] => [anchor.worldX + px - w / 2, anchor.worldY + h / 2 - py];
  // The inverse a control angle is measured through, in the exact frame: the
  // anchor's and the control's positions as the spec put them, not as the
  // runtime's last bits put them (issue #1021).
  const exactAnchor = resolve(ctx.anchorBone, ctx.exactFrames);
  const toPartLocal = (wx: number, wy: number): [number, number] => [wx - exactAnchor.worldX + w / 2, exactAnchor.worldY + h / 2 - wy];
  let geometry;
  try {
    geometry =
      generator.kind === 'ribbon'
        ? buildRibbonMesh({ size: generator.size, rows: generator.rows, chainCount: generator.chain.length })
        : buildRingMesh({
            hull: generator.hull,
            center: generator.center,
            inner: generator.inner,
            size: generator.size,
            bias: generator.bias,
            controlAngles: ringControlAngles(controls, generator.center, (name) => {
              const transform = resolve(name, ctx.exactFrames);
              return toPartLocal(transform.worldX, transform.worldY);
            }),
          });
  } catch (err) {
    if (err instanceof MeshError) throw new CompileError(`${where}: ${err.message}`, 'CE_COMPILE_RING_RIBBON_GENERATOR_INVALID');
    throw err;
  }
  const vertices = bindWeightedVertices(
    geometry,
    // The world point is an INTERMEDIATE — `toBind` makes it local and the
    // result is what is emitted, through `f32` below — so it carries the double.
    // Quantising it here rounded a point near 300 world units to its float, 4
    // float steps of the LOCAL coordinate emitted from it (issue #716).
    (px, py) => place(px, py),
    { anchor: refFor(ctx.anchorBone), controls: controls.map(refFor) },
  );
  ctx.meshBones.add(ctx.anchorBone);
  for (const name of controls) ctx.meshBones.add(name);
  ctx.meshes.push({
    slot: ctx.slotName,
    kind: geometry.kind,
    attachments: [ctx.slotName],
    vertices: geometry.uvs.length / 2,
    triangles: geometry.triangles.length / 3,
    bones: [ctx.anchorBone, ...controls],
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

export function sampleMeshDepth(spec: RigDepthMap, where: string, ...inputs: DepthInputs) {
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
  try {
    checkTone(tone, where);
    checkZScale(spec.zScale, where);
  } catch (err) {
    if (err instanceof DepthError) throw new CompileError(err.message, 'CE_COMPILE_DEPTH_TONE_SCALE_INVALID');
    throw err;
  }
  return sampleDepthSheet(spec, where, tone, ...inputs);
}

/** Defaults for the `contour` generator's optional parameters, stated once. */
const CONTOUR_DEFAULTS = { margin: 1, maxVertices: 64, alpha: 1 } as const;

function segmentsInfluenceOf(i: InfluenceInput, where: string): SegmentsInfluence {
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

const meshPolicy = { segmentsInfluenceOf, meshTextureKeys, sampleMeshDepth, contourDefaults: CONTOUR_DEFAULTS };
