import type { ModelBinding, ModelVertices } from '../../model.ts';
import { f32 } from '../../core/float32.ts';
import { CompileError } from '../../errors.ts';
import type { RigMeshBinding } from '../../rig.ts';
import type { AttachmentContext } from '../attachment-context.ts';

/** Every number of a weighted binding list on the float32 grid — what `.map(f32)` did to the run. */
export function bindingsOnF32(vertices: Extract<ModelVertices, { weighted: true }>): Extract<ModelVertices, { weighted: true }> {
  return {
    weighted: true,
    bindings: vertices.bindings.map((vertex) => vertex.map((b) => ({ bone: b.bone, x: f32(b.x), y: f32(b.y), weight: f32(b.weight) }))),
  };
}

/**
 * Resolve an authored attachment's by-name weights into the model's bindings.
 *
 * 🚨 This is the whole point of the `weights` form. Spine's run is
 * `boneCount, (boneIndex, bindX, bindY, weight) x n` per vertex and those
 * indices are positions in the emitted bone array — a thing the rig spec never
 * writes. Keeping the NAME here, and letting the emitter write the index from
 * the model's bone order (`emitVertices`), is what makes "insert a bone" a
 * renumbering rather than a rebinding: the names still point at the same bones,
 * so the emitted indices move and the mesh does not.
 *
 * An unknown name is a `CompileError`, the same as a bone's `parent`, a slot's
 * `bone` or a constraint's `target`. The alternative — the raw form — cannot
 * refuse a rebind, because an index has no name to be wrong.
 */
export function bindNamedWeights(weights: RigMeshBinding[][], where: string, ctx: AttachmentContext): ModelBinding[][] {
  // Array.map skips missing vertices and influences. Read every authored position.
  return Array.from(weights, (vertex, i) => {
    if (!Object.hasOwn(weights, i) || !Array.isArray(vertex) || vertex.length === 0) {
      throw new CompileError(`${where}: vertex ${i} has no bone bindings; a weighted vertex names at least one bone`, 'CE_COMPILE_VERTEX_BINDINGS_EMPTY');
    }
    return Array.from(vertex, (binding, j) => {
      if (!Object.hasOwn(vertex, j) || binding === null || typeof binding !== 'object' || Array.isArray(binding)) {
        const found = Object.hasOwn(vertex, j) ? String(binding) : 'missing';
        throw new CompileError(
          `${where}: vertex ${i} binding ${j} is ${found}; required an object with bone, x, y and weight`,
          'CE_COMPILE_VERTEX_BINDING_INVALID',
        );
      }
      if (!ctx.bones.some((b) => b.name === binding.bone)) {
        throw new CompileError(
          `${where}: vertex ${i} binds bone ${JSON.stringify(binding.bone)}, which the rig does not declare as a bone`, 'CE_COMPILE_VERTEX_BIND_BONE_UNKNOWN',
        );
      }
      for (const field of ['x', 'y', 'weight'] as const) {
        const value = binding[field];
        if (typeof value !== 'number' || !Number.isFinite(Math.fround(value))) {
          throw new CompileError(
            `${where}: vertex ${i} binding ${j} for bone ${JSON.stringify(binding.bone)} has ${field}=${String(value)}; required a finite float32 number`,
            'CE_COMPILE_VERTEX_BIND_VALUE_NONFINITE',
          );
        }
      }
      return { bone: binding.bone, x: f32(binding.x), y: f32(binding.y), weight: f32(binding.weight) };
    });
  });
}
