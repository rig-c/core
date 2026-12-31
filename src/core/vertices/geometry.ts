import type { ModelAtlasRect, ModelVertices } from '../../model.ts';

/** What a region record carries for its corners — `atlas` already the rectangle of the frame shown at setup. */
export interface CoreRegionGeometry {
  x?: number;
  y?: number;
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  width: number;
  height: number;
  /** The rectangle drawn at setup, or `null` when the model states the build had none. */
  atlas: ModelAtlasRect | null;
  /** A sequence's rectangles, one per frame (`sequence.atlas`) — what a sequence timeline's frame draws (`../deform.ts`). */
  frames?: ModelAtlasRect[];
}

/** The geometry a record carries, by kind, as far as the construct reads it. */
export type CoreGeometry =
  | { kind: 'region'; region: CoreRegionGeometry }
  | { kind: 'mesh'; vertices: ModelVertices; uvs: number[]; triangles: number[]; hull?: number }
  | { kind: 'linkedmesh'; skin: string; slot: string; source: string }
  | { kind: 'clipping'; end: string | null; vertices: ModelVertices; inverse: boolean; convex: boolean }
  | { kind: 'boundingbox'; vertices: ModelVertices }
  | { kind: 'path'; vertices: ModelVertices; closed: boolean; constantSpeed: boolean; lengths: number[] };

/** A mesh's geometry as the document view files it — what `meshArraysOf` keys on. */
export type CoreMeshGeometry = Extract<CoreGeometry, { kind: 'mesh' }>;

/** A mesh's UVs and triangles as a pose hands them out: read-only, and the same arrays on every pose. */
export interface MeshArrays {
  readonly uvs: readonly number[];
  readonly triangles: readonly number[];
}

/** What hands out a mesh's `MeshArrays`: `meshArraysOf` unless a control passes another (the core suite's shared-array control). */
export type MeshArraysOf = (mesh: CoreMeshGeometry) => MeshArrays;

/** Each mesh geometry's frozen arrays, keyed on the document view's own geometry object, which no reader writes. */
const meshArraysByGeometry = new WeakMap<CoreMeshGeometry, MeshArrays>();

/**
 * A mesh's UVs and triangles, copied once per geometry object and frozen
 * (issue #1530). The raw entry used to spread both into new arrays on every
 * pose for every drawn mesh, so that a consumer writing into a pose's arrays
 * could not reach the document's; frozen, a write throws instead, and every
 * pose of every walk and track over the same document view hands out the
 * same two arrays — so a consumer keyed on them by identity reuses what it
 * built from them. The copy is what keeps the document's own arrays out of a
 * consumer's hands: they are the reader's, and freezing them would write to
 * a value the caller passed in.
 */
export function meshArraysOf(mesh: CoreMeshGeometry): MeshArrays {
  let kept = meshArraysByGeometry.get(mesh);
  if (kept === undefined) {
    kept = Object.freeze({ uvs: Object.freeze([...mesh.uvs]), triangles: Object.freeze([...mesh.triangles]) });
    meshArraysByGeometry.set(mesh, kept);
  }
  return kept;
}
