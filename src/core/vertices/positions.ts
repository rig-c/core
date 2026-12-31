import type { ModelVertices } from '../../model.ts';
import type { CoreWorld } from '../world.ts';
import { compiledDeformedWorldVertices, compiledWeightedOf, compiledWorldVertices } from './weighted.ts';

/** What computes a vertex array's world positions: `worldVertices` unless a caller passes another. */
export type VertexPoser = (vertices: ModelVertices, bone: CoreWorld, world: ReadonlyMap<string, CoreWorld>, coords?: (v: number) => number) => number[];
/** What computes a deformed vertex array's world positions in one pass: `deformedWorldVertices` unless a caller passes another. */
export type DeformedVertexPoser = (vertices: ModelVertices, deform: readonly number[], bone: CoreWorld, world: ReadonlyMap<string, CoreWorld>) => number[];

/** A deformed array's coordinates are read as they are (`../deform.ts`, `deformedVertices`): they are not the stored float32s. */
export const EXACT_COORDS = (v: number): number => v;

/**
 * A vertex array's world positions — `../vertices.ts`'s mesh rule, every stored
 * number through `Math.fround`; with `coords`, the coordinates through it
 * instead (a deformed array's are read as they are, `EXACT_COORDS`), the
 * weights through `Math.fround` still. Weighted bone bindings are compiled once
 * per vertex object to integer indices (`compiledWeightedOf`, issue #1580) so
 * each pose looks up each distinct bone once rather than per influence.
 */
export function worldVertices(vertices: ModelVertices, bone: CoreWorld, world: ReadonlyMap<string, CoreWorld>, coords: (v: number) => number = Math.fround): number[] {
  if (!vertices.weighted) {
    const out: number[] = [];
    for (let i = 0; i + 1 < vertices.xy.length; i += 2) {
      const x = coords(vertices.xy[i]);
      const y = coords(vertices.xy[i + 1]);
      out.push(x * bone.a + y * bone.b + bone.worldX, x * bone.c + y * bone.d + bone.worldY);
    }
    return out;
  }
  return compiledWorldVertices(compiledWeightedOf(vertices), world, coords);
}

/**
 * `worldVertices(deformedVertices(vertices, deform), bone, world, EXACT_COORDS)`
 * in one pass (issues #1530, #1580): the same operations on the same numbers in the
 * same order — an unweighted vertex's coordinates are the deform array's,
 * read as they are; a weighted binding's are its float32 coordinate plus the
 * deform's pair, its weight through `Math.fround`, its bone transform indexed
 * through `compiledWeightedOf` — without building the deformed array (and,
 * weighted, one binding record per influence) on every pose only to map it
 * again. A planted vertex poser still reads the deformed array (`poseGeometry`).
 * Posed output is held equal by the core gate's sample attachments and by
 * `tools/posed_frames.ts` across the change.
 */
export function deformedWorldVertices(vertices: ModelVertices, deform: readonly number[], bone: CoreWorld, world: ReadonlyMap<string, CoreWorld>): number[] {
  if (!vertices.weighted) {
    const out: number[] = [];
    for (let i = 0; i + 1 < deform.length; i += 2) {
      const x = deform[i];
      const y = deform[i + 1];
      out.push(x * bone.a + y * bone.b + bone.worldX, x * bone.c + y * bone.d + bone.worldY);
    }
    return out;
  }
  return compiledDeformedWorldVertices(compiledWeightedOf(vertices), deform, world);
}
