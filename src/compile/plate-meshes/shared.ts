import { CompileError } from '../../errors.ts';
import type { MeshBoneRef, SegmentsInfluence } from '../../mesh.ts';
import type { ModelMeshAttachment } from '../../model.ts';
import type { RigMeshAttachment } from '../../rig.ts';
import { toBoneLocal } from '../../transform.ts';
import type { AttachmentContext } from '../attachment-context.ts';
import type { SampleMeshDepth } from '../mesh-sheets.ts';
import { bindingsOnF32 } from '../vertex-attachments.ts';

export type InfluenceInput = Omit<SegmentsInfluence, 'shape'> & { shape: unknown };

export interface MeshPolicy {
  segmentsInfluenceOf: (input: InfluenceInput, where: string) => SegmentsInfluence;
  meshTextureKeys: (att: RigMeshAttachment, placeholder: string) => Pick<ModelMeshAttachment, 'path' | 'color'>;
  sampleMeshDepth: SampleMeshDepth;
  contourDefaults: { readonly margin: number; readonly maxVertices: number; readonly alpha: number };
}

/** One bone of the rig as `bindWeightedVertices` wants it: by name, with its setup inverse. */
export function meshBoneRef(name: string, where: string, ctx: AttachmentContext): MeshBoneRef {
  const transform = ctx.transforms.get(name);
  if (!transform) throw new CompileError(`${where}: bone "${name}" has no setup transform`, 'CE_COMPILE_MESH_BONE_SETUP_TRANSFORM_MISSING');
  if (!ctx.bones.some((b) => b.name === name)) throw new CompileError(`${where}: bone "${name}" is not in the rig's bone list`, 'CE_COMPILE_MESH_BONE_NOT_DECLARED');
  return { name, toBind: (wx, wy) => toBoneLocal(transform, wx, wy) };
}

/**
 * A finite source number can overflow float32 after the inverse setup
 * transform. Refuse it before serialisation can turn the binding into null.
 */
export function checkedPlateBindings(vertices: Parameters<typeof bindingsOnF32>[0], where: string): ReturnType<typeof bindingsOnF32> {
  const fields = ['x', 'y', 'weight'] as const;
  for (const [i, vertex] of vertices.bindings.entries()) {
    for (const [j, binding] of vertex.entries()) {
      for (const field of fields) {
        const value = binding[field];
        if (!Number.isFinite(Math.fround(value))) {
          throw new CompileError(
            `${where}: vertex ${i} binding ${j} for bone ${JSON.stringify(binding.bone)} has ${field}=${String(value)}; required a finite float32 number`,
            'CE_COMPILE_VERTEX_BIND_VALUE_NONFINITE',
          );
        }
      }
    }
  }
  return bindingsOnF32(vertices);
}
