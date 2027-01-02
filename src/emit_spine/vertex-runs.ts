import { CompileError } from '../errors.ts';
import type { ModelBone, ModelVertices } from '../model.ts';

/**
 * The bone index a weighted run writes for each name: its position in the model's
 * bone array, the array `emitBones` writes in the same order. A name that is not
 * a bone is refused by name — the builders resolve every binding before it
 * reaches the model, so this is the emitter declining to write an index for
 * something it cannot find rather than a check an author can reach.
 */
export function boneIndexOf(bones: readonly ModelBone[]): (bone: string) => number {
  const index = new Map<string, number>();
  for (let i = 0; i < bones.length; i++) {
    const name = bones[i].name;
    const prior = index.get(name);
    if (prior !== undefined) {
      throw new CompileError(
        `internal: bone "${name}" appears at both bones[${prior}] and bones[${i}]`,
        'CE_EMIT_INTERNAL_WEIGHT_BONE_DUPLICATE',
      );
    }
    index.set(name, i);
  }
  return (bone) => {
    const at = index.get(bone);
    if (at === undefined) throw new CompileError(`internal: a weighted vertex binds bone "${bone}", which is not in the model's bone list`, 'CE_EMIT_INTERNAL_WEIGHT_BONE_UNKNOWN');
    return at;
  };
}

/**
 * A vertex attachment's `vertices` array in Spine 4.3's encoding.
 *
 * Unweighted: `xy` verbatim. Weighted: per vertex its binding count, then per
 * binding `indexOf(bone), x, y, weight` — every number but the index copied from
 * the model untouched, since the model already holds the float32 values the
 * file carries. The reader tells the two apart by length alone (`readVertices`),
 * which is why the model says `weighted` out loud and this is the one place it
 * becomes a length.
 */
export function emitVertices(vertices: ModelVertices, indexOf: (bone: string) => number): number[] {
  if (!vertices.weighted) return vertices.xy.slice();
  const out: number[] = [];
  for (const vertex of vertices.bindings) {
    out.push(vertex.length);
    for (const binding of vertex) out.push(indexOf(binding.bone), binding.x, binding.y, binding.weight);
  }
  return out;
}
