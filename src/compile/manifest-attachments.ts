import { type FaceManifestPart, type FaceManifest, type CompiledImage } from '../types.ts';
import { partWindow } from './bones.ts';
import { CompileError } from '../errors.ts';
import { hypot2 } from '../numeric.ts';
import { f32 } from '../core/float32.ts';
import { type BoneTransform, toBoneLocal, cropToSpineY, normaliseDegrees } from '../transform.ts';
import { type ModelRegionAttachment, type ModelBone, type ModelMeshAttachment } from '../model.ts';
import { imageAtlasRect } from './texture-attachments.ts';
import {
  type MeshBoneRef,
  buildRibbonMesh,
  ringControlAngles,
  buildRingMesh,
  MeshError,
  bindWeightedVertices,
} from '../mesh.ts';
import { bindingsOnF32 } from './vertex-attachments.ts';
import { generatedHullAndEdges } from './mesh-geometry.ts';

/**
 * The base plate is the part whose window IS the crop, and that is a structural
 * fact rather than a naming convention.
 *
 * It matters twice. A full-frame mesh is a full-frame canvas that can never
 * dirty-skip, so the base must never be
 * a mesh — and the validator recognises the same shape from the other side, which
 * is why assertion A14 already covers this without a new check. And a full-frame
 * region is the one page allowed to be opaque (A19).
 */
export function isBasePlate(part: FaceManifestPart, manifest: FaceManifest): boolean {
  const win = partWindow(part, manifest);
  return win.x === 0 && win.y === 0 && win.w === manifest.crop.w && win.h === manifest.crop.h;
}

/** The rig slot a manifest part joins on. See the `parts` mapping in `compileInto`. */
export function rigSlotOf(part: FaceManifestPart): string {
  return part.rig_slot ?? part.slot;
}

/** The control bones a mesh part drives, in declaration order. */
export function meshControlBones(part: FaceManifestPart): string[] {
  const spec = part.mesh;
  if (!spec) return [];
  const kind = spec.kind ?? 'ring';
  if (kind === 'ribbon') return spec.chain ?? [];
  if (spec.control_bones?.length) return spec.control_bones;
  return spec.control_bone ? [spec.control_bone] : [];
}

/**
 * A manifest that disagrees with itself is the cheapest bug to catch and the
 * worst to debug three files later, so the axis unit vector is checked against
 * the axis angle before anything is built from either.
 */
export function checkAxisSelfConsistency(manifest: FaceManifest): void {
  if (!manifest.axis) return;
  const { deg, unit } = manifest.axis;
  if (!Array.isArray(unit) || unit.length !== 2) {
    throw new CompileError(`manifest axis.unit must be [x, y], got ${JSON.stringify(unit)}`, 'CE_COMPILE_AXIS_UNIT_INVALID');
  }
  const ex = Math.cos((deg * Math.PI) / 180);
  const ey = Math.sin((deg * Math.PI) / 180);
  if (hypot2(unit[0] - ex, unit[1] - ey) > 1e-3) {
    throw new CompileError(
      `manifest axis.unit [${unit[0]}, ${unit[1]}] does not match axis.deg ${deg} (expected [${f32(ex)}, ${f32(ey)}])`, 'CE_COMPILE_AXIS_UNIT_DEG_MISMATCH',
    );
  }
}

/**
 * Place a rigid region on its bone.
 *
 * Two offsets are folded in here. The attachment is centred on the part window
 * rather than on the bone, because several slots may share one bone — a part and
 * its motion-blur variant, an occluder and what pools against it — while their
 * windows sit in different places. And the attachment's own `rotation` cancels
 * the bone's world rotation, because a plate is authored in screen space:
 * without it every slot hanging off a rotated axis bone would render tilted by
 * the cut's axis angle.
 *
 * On an unrotated bone sitting at its window centre both terms are zero, and the
 * emitter leaves a zero out, which is why a formation with no axis emits the
 * same bytes it always did.
 */
export function placeRegion(
  part: FaceManifestPart,
  manifest: FaceManifest,
  bone: BoneTransform,
  img: CompiledImage,
): ModelRegionAttachment {
  const win = partWindow(part, manifest);
  // width/height are NOT optional: omitting them loads as NaN with no error.
  // The compiler fills them from the PNG.
  const [ax, ay] = toBoneLocal(bone, win.x + win.w / 2, cropToSpineY(win.y + win.h / 2, manifest.crop.h)).map(f32);
  const rotation = f32(normaliseDegrees(-bone.worldRotation));
  // All three held, 0 included: leaving a 0 out is the emitter's (`emitRegion`).
  return { kind: 'region', width: img.width, height: img.height, x: ax, y: ay, rotation, atlas: imageAtlasRect(img) };
}

/**
 * Build one mesh for a manifest part and encode its weighted vertices.
 *
 * Two generators, one call site. A `ring` pins its two outer rings and moves only
 * the aperture; a `ribbon` pins its entry row and lets the chain stretch the rest.
 * Which one a part gets is manifest data, not a guess — the compiler will not
 * infer a deformation model from a polygon's shape.
 */
export function buildMesh(
  part: FaceManifestPart,
  manifest: FaceManifest,
  bones: ModelBone[],
  transforms: Map<string, BoneTransform>,
  /** The same bones in the exact frame (`computeExactFrameTransforms`): what the control angles are measured in. */
  exactFrames: Map<string, BoneTransform>,
  anchorName: string,
): { attachment: ModelMeshAttachment; kind: 'ring' | 'ribbon' } {
  const spec = part.mesh!;
  const kind = spec.kind ?? 'ring';
  const win = partWindow(part, manifest);
  const cropH = manifest.crop.h;
  const controls = meshControlBones(part);

  const refFor = (name: string): MeshBoneRef => {
    if (!bones.some((b) => b.name === name)) throw new CompileError(`internal: mesh bone "${name}" is not in the bone list`, 'CE_COMPILE_INTERNAL_MESH_BONE_UNKNOWN');
    const m = transforms.get(name);
    if (!m) throw new CompileError(`internal: no setup transform for mesh bone "${name}"`, 'CE_COMPILE_INTERNAL_MESH_BONE_TRANSFORM_MISSING');
    return { name, toBind: (wx, wy) => toBoneLocal(m, wx, wy) };
  };

  let geometry;
  try {
    if (kind === 'ribbon') {
      geometry = buildRibbonMesh({ size: [win.w, win.h], rows: spec.rows!, chainCount: controls.length });
    } else {
      const centre: [number, number] = [spec.center![0] - win.x, spec.center![1] - win.y];
      // Control bones enter the ring builder as ANGLES about the aperture, taken
      // from where the rig actually put them. The alternative — a per-bone angle
      // in the manifest — would let the declared angle drift away from the
      // declared position, and then the ring would deform toward a bone that is
      // somewhere else.
      //
      // The angle itself is `ringControlAngles`, shared with the rig-spec route
      // (issue #684). What stays here is this route's own conversion: a manifest
      // measures in crop pixels, y down, and Spine world is that crop flipped, so
      // `cropH - worldY` is the whole of it. `spec.center` is in the same crop
      // pixels, which is why the centre passed here is not the window-local
      // `centre` two lines up. The positions are read in the exact frame
      // (issue #1021): an angle is a statement about where the spec put the
      // bone, it orders the split and refuses a tie, and the runtime's last
      // bits turned an authored 90 into 89.99999734089101 in that refusal.
      const controlAngles = ringControlAngles(controls, spec.center!, (name) => {
        const m = exactFrames.get(name);
        if (!m) throw new CompileError(`internal: no setup transform for control bone "${name}"`, 'CE_COMPILE_INTERNAL_CONTROL_BONE_TRANSFORM_MISSING');
        return [m.worldX, cropH - m.worldY];
      });
      geometry = buildRingMesh({
        hull: (part.polygon ?? []).map(([x, y]) => [x - win.x, y - win.y] as [number, number]),
        center: centre,
        inner: spec.inner!,
        size: [win.w, win.h],
        bias: spec.bias ? { axis_deg: spec.bias.axis_deg, ramp: spec.bias.ramp } : undefined,
        controlAngles,
      });
    }
  } catch (err) {
    if (err instanceof MeshError) throw new CompileError(`slot "${part.slot}" mesh: ${err.message}`, 'CE_COMPILE_MANIFEST_RING_RIBBON_INVALID');
    throw err;
  }

  const vertices = bindWeightedVertices(
    geometry,
    (px, py) => [win.x + px, cropToSpineY(win.y + py, cropH)],
    { anchor: refFor(anchorName), controls: controls.map(refFor) },
  );

  return {
    // `kind` is what chose the builder above, so it is the claim; `geometry.kind`
    // is the wider `MeshKind`, which a strict tsc refuses here (and a dependant
    // with `strict: true` reads this file through `src/render.ts`).
    kind,
    attachment: {
      kind: 'mesh',
      uvs: geometry.uvs.map(f32),
      triangles: geometry.triangles,
      vertices: bindingsOnF32(vertices),
      ...generatedHullAndEdges(geometry, `slot "${part.slot}" mesh`),
      width: win.w,
      height: win.h,
    },
  };
}
