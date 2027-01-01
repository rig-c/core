export interface MeshVertexWeight {
  /** 'anchor' pins to the slot bone, 'control' to a control/chain bone. */
  bone: 'anchor' | 'control';
  /** Index into the control-bone list. Absent means 0. */
  control?: number;
  weight: number;
}

/** Which builder made a mesh's geometry. */
export type MeshKind = 'ring' | 'ribbon' | 'contour' | 'grid' | 'segments';

export interface MeshGeometry {
  kind: MeshKind;
  /** Vertex positions in part-local pixels, y down. */
  points: Array<[number, number]>;
  /** Normalised region UVs, v measured from the top edge. */
  uvs: number[];
  /**
   * Triangle indices, counter-clockwise in Spine world (y up) — every builder
   * here, measured on spine-core's posed world by `CT15` in `selftest.ts`
   * (issue #1236: `contour` and `ring` wound the other way until then).
   */
  triangles: number[];
  /** Per-vertex weights, parallel to `points`. */
  weights: MeshVertexWeight[][];
  /** Hull vertex count — emitted as `hull`, which the loader doubles. */
  hullVertices: number;
  /** What the contour builder measured about its own fit. Only `contour` has one. */
  contour?: ContourReport;
}

/** What the contour builder measured while building — reported, not asserted in prose. */
export interface ContourReport {
  /** Pixels at or above the threshold. */
  artPixels: number;
  /** Pixels in the largest 4-connected island of art. */
  islandPixels: number;
  /** How many 4-connected islands of art the mask holds. */
  islands: number;
  /** Transparent pixels the traced outline encloses — inside the mesh, drawing nothing. */
  holePixels: number;
  /** Corner-lattice vertices the trace produced, before simplification. */
  tracedVertices: number;
  /** Fraction of art pixels the emitted triangles cover, 0..1. */
  coverage: number;
  /** Furthest a covered pixel sits outside the filled silhouette, in pixels. */
  overshoot: number;
}

export class MeshError extends Error {}

/**
 * Mesh measurement and reduction refusals carry the codes in docs/MESH_REDUCTION.md.
 * Keep the class beside its base so every reader shares the public constructor
 * without importing the entry that re-exports the readers.
 */
export class MeshReductionError extends MeshError {
  readonly code: string;
  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
    this.code = code;
    this.name = 'MeshReductionError';
  }
}

/**
 * The generator's own grid: 6 decimals, never "-0". Its rows, weights and
 * shares are built on it, and what it produces reaches the file through the
 * compiler's `f32` at emission (issue #716), so the emitted text is still each
 * number's float32 name — this is the generator's resolution, not the file's.
 */
export function r6(n: number): number {
  const v = Math.round(n * 1e6) / 1e6;
  return v === 0 ? 0 : v;
}
