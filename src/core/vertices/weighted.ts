import type { ModelVertices } from '../../model.ts';
import type { CoreWorld } from '../world.ts';

/** A weighted vertex array as the model states it. */
export type WeightedVertices = Extract<ModelVertices, { weighted: true }>;

/**
 * One influence of a compiled weighted vertex (issue #1580): its bone as an
 * index into `CompiledWeightedVertices.bones`, its raw coordinates (`x`, `y`)
 * for a caller passing a custom `coords`, and its `Math.fround`-rounded
 * coordinates (`fx`, `fy`) and `weight` for the default posing path.
 */
export interface CompiledBinding {
  readonly bone: number;
  readonly x: number;
  readonly y: number;
  readonly fx: number;
  readonly fy: number;
  readonly weight: number;
}

/**
 * A weighted vertex array's bone bindings compiled to integer indices into
 * `bones` (issue #1580): `bones` lists the distinct bone names in exact
 * first-occurrence order across `vertices.bindings`, and `bindings` keeps the
 * outer vertex order and inner influence order untouched so the summation
 * order and every posed coordinate stay bit-for-bit (`Object.is`) identical.
 */
export interface CompiledWeightedVertices {
  readonly bones: readonly string[];
  readonly bindings: ReadonlyArray<readonly CompiledBinding[]>;
}

/** Each weighted vertex array's compiled index table, keyed on the `WeightedVertices` object itself. */
const compiledWeightedByVertices = new WeakMap<WeightedVertices, CompiledWeightedVertices>();

/**
 * Compile `vertices`'s bone names to integer indices in first-occurrence order
 * (issue #1580). With `mapIndex`, each binding's index is passed through it
 * instead (the core suite's wrong-index plant).
 */
export function compileWeightedVertices(
  vertices: WeightedVertices,
  mapIndex?: (boneIndex: number, boneCount: number) => number,
): CompiledWeightedVertices {
  const bones: string[] = [];
  const indexByName = new Map<string, number>();
  for (const influences of vertices.bindings) {
    for (const binding of influences) {
      if (!indexByName.has(binding.bone)) {
        indexByName.set(binding.bone, bones.length);
        bones.push(binding.bone);
      }
    }
  }
  const count = bones.length;
  const bindings: CompiledBinding[][] = vertices.bindings.map((influences) =>
    influences.map((binding) => {
      const idx = indexByName.get(binding.bone) as number;
      return {
        bone: mapIndex === undefined ? idx : mapIndex(idx, count),
        x: binding.x,
        y: binding.y,
        fx: Math.fround(binding.x),
        fy: Math.fround(binding.y),
        weight: Math.fround(binding.weight),
      };
    }),
  );
  return { bones, bindings };
}

/**
 * The cached `CompiledWeightedVertices` for `vertices`, compiled once per
 * `WeightedVertices` object and never shared across two different vertex
 * objects.
 */
export function compiledWeightedOf(vertices: WeightedVertices): CompiledWeightedVertices {
  let kept = compiledWeightedByVertices.get(vertices);
  if (kept === undefined) {
    kept = compileWeightedVertices(vertices);
    compiledWeightedByVertices.set(vertices, kept);
  }
  return kept;
}

/**
 * Resolve each distinct bone of `bones` once per pose call into a dense array
 * indexed by `CompiledBinding.bone`. Because `bones` is in first-occurrence
 * order across `vertices.bindings`, a missing bone throws the same error on
 * the same bone name as a per-influence lookup.
 */
function resolveBindingBones(bones: readonly string[], world: ReadonlyMap<string, CoreWorld>): CoreWorld[] {
  const transforms = new Array<CoreWorld>(bones.length);
  for (let i = 0; i < bones.length; i++) {
    const name = bones[i];
    const t = world.get(name);
    if (t === undefined) throw new Error(`a binding names bone "${name}", which has no world transform (readModel refuses it first)`);
    transforms[i] = t;
  }
  return transforms;
}

/**
 * Evaluate a compiled weighted vertex table against `world` (issue #1580),
 * looking up each distinct bone once per call and summing influences in their
 * original order.
 */
export function compiledWorldVertices(
  compiled: CompiledWeightedVertices,
  world: ReadonlyMap<string, CoreWorld>,
  coords: (v: number) => number = Math.fround,
): number[] {
  const transforms = resolveBindingBones(compiled.bones, world);
  const out: number[] = [];
  const fround = coords === Math.fround;
  for (const influences of compiled.bindings) {
    let wx = 0;
    let wy = 0;
    for (const binding of influences) {
      const t = transforms[binding.bone];
      const x = fround ? binding.fx : coords(binding.x);
      const y = fround ? binding.fy : coords(binding.y);
      const weight = binding.weight;
      wx += (x * t.a + y * t.b + t.worldX) * weight;
      wy += (x * t.c + y * t.d + t.worldY) * weight;
    }
    out.push(wx, wy);
  }
  return out;
}

/**
 * Evaluate a compiled weighted vertex table with `deform` in one pass
 * (issues #1530, #1580), looking up each distinct bone once per call and
 * summing influences in their original order.
 */
export function compiledDeformedWorldVertices(
  compiled: CompiledWeightedVertices,
  deform: readonly number[],
  world: ReadonlyMap<string, CoreWorld>,
): number[] {
  const transforms = resolveBindingBones(compiled.bones, world);
  const out: number[] = [];
  let k = 0;
  for (const influences of compiled.bindings) {
    let wx = 0;
    let wy = 0;
    for (const binding of influences) {
      const t = transforms[binding.bone];
      const x = binding.fx + deform[k];
      const y = binding.fy + deform[k + 1];
      k += 2;
      const weight = binding.weight;
      wx += (x * t.a + y * t.b + t.worldX) * weight;
      wy += (x * t.c + y * t.d + t.worldY) * weight;
    }
    out.push(wx, wy);
  }
  return out;
}
