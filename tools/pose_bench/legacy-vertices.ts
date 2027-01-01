import type { CoreWorld } from '../../src/core/world.ts';
import type { ModelVertices } from '../../src/model.ts';

// ---------------------------------------------------------------------------
// Pre-`core#1580` vertex posers (uncompiled per-influence Map.get)
// ---------------------------------------------------------------------------

export function worldVerticesPre1580(
  vertices: ModelVertices,
  bone: CoreWorld,
  world: ReadonlyMap<string, CoreWorld>,
  coords: (v: number) => number = Math.fround,
): number[] {
  const out: number[] = [];
  if (!vertices.weighted) {
    for (let i = 0; i + 1 < vertices.xy.length; i += 2) {
      const x = coords(vertices.xy[i]);
      const y = coords(vertices.xy[i + 1]);
      out.push(x * bone.a + y * bone.b + bone.worldX, x * bone.c + y * bone.d + bone.worldY);
    }
    return out;
  }
  for (const influences of vertices.bindings) {
    let wx = 0;
    let wy = 0;
    for (const binding of influences) {
      const t = world.get(binding.bone);
      if (t === undefined) throw new Error(`a binding names bone "${binding.bone}", which has no world transform`);
      const x = coords(binding.x);
      const y = coords(binding.y);
      const weight = Math.fround(binding.weight);
      wx += (x * t.a + y * t.b + t.worldX) * weight;
      wy += (x * t.c + y * t.d + t.worldY) * weight;
    }
    out.push(wx, wy);
  }
  return out;
}

export function deformedWorldVerticesPre1580(
  vertices: ModelVertices,
  deform: readonly number[],
  bone: CoreWorld,
  world: ReadonlyMap<string, CoreWorld>,
): number[] {
  const out: number[] = [];
  if (!vertices.weighted) {
    for (let i = 0; i + 1 < deform.length; i += 2) {
      const x = deform[i];
      const y = deform[i + 1];
      out.push(x * bone.a + y * bone.b + bone.worldX, x * bone.c + y * bone.d + bone.worldY);
    }
    return out;
  }
  let k = 0;
  for (const influences of vertices.bindings) {
    let wx = 0;
    let wy = 0;
    for (const binding of influences) {
      const t = world.get(binding.bone);
      if (t === undefined) throw new Error(`a binding names bone "${binding.bone}", which has no world transform`);
      const x = Math.fround(binding.x) + deform[k];
      const y = Math.fround(binding.y) + deform[k + 1];
      k += 2;
      const weight = Math.fround(binding.weight);
      wx += (x * t.a + y * t.b + t.worldX) * weight;
      wy += (x * t.c + y * t.d + t.worldY) * weight;
    }
    out.push(wx, wy);
  }
  return out;
}
