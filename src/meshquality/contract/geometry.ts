import type { AlphaMask } from '../../mesh/mask.ts';

/** The art one attachment is measured against. Correction 1: one per attachment, never shared. */
export interface ArtInput {
  /** The art, on the grid it is read off: the plate's pixels, or a `scale:` page's texels. */
  mask: AlphaMask;
  /** Art is `alpha >= threshold`. Required, a whole number in 1..255. Never exchanged. */
  threshold: number;
  /** The frame the caller's distances are in — P3. Echoed in the report, never inferred. */
  frame: SourceFrame;
}

/** P3: the caller authors in drawing pixels, part-local, y down. */
export interface SourceFrame {
  space: 'part-local-drawing-px-y-down';
  /** The part window in drawing pixels. */
  width: number;
  height: number;
  /** The `scale:` the page states (1 when none) — the meaning of `ContourSpecInput.pageScale`. */
  pageScale: number;
  /** The conversion applied, stated rather than implied: texels = drawing px × pageScale. */
  conversion: 'texels = px * pageScale';
}

export interface AttachmentRef {
  skin: string | null;
  slot: string;
  attachment: string;
}

export interface SourceMesh {
  /** Part-local pixels of the drawing, y down. */
  points: Array<[number, number]>;
  /** Region UVs, 0..1, `v` from the top — one pair per point. */
  uvs: number[];
  /** Counter-clockwise in Spine world; hull first, as `checkHullOrder` requires. */
  triangles: number[];
  hull: number;
  /** Per vertex, by bone NAME (`ModelBinding` without the bind coordinates), or null for an unweighted mesh. */
  weights: Array<Array<{ bone: string; weight: number }>> | null;
}

/**
 * All distances in the drawing's pixels; converted to texels by `pageScale`.
 *
 * `maxOvershoot` and `maxUndercut` may be `null` — a bound **declared absent**
 * (issue #1254): the row is measured and reported `undeclared`, with its value
 * and worst sample, and never passes, fails, blocks a step or refuses a source.
 * A field left out (`undefined`) is still refused by name: an omission cannot be
 * told from a caller that forgot, and only the explicit `null` says "measured,
 * not bounded". `minCoverage` has no such form and is always required.
 */
export interface ArtFitBounds {
  /** Share of art pixel centres the triangles cover, 0..1. */
  minCoverage: number;
  /** Furthest a covered pixel may sit outside the filled silhouette, px; null = declared absent. */
  maxOvershoot: number | null;
  /** Furthest an uncovered art pixel may sit from the covered set, px; null = declared absent. */
  maxUndercut: number | null;
}

/** P16/P17: a local density requirement over a closed polygon. */
export interface RefinementRegion {
  /** Caller's name, echoed in the report; rigc reads nothing into it. */
  name: string;
  /** Closed polygon, part-local drawing pixels, y down — resolved by the caller (P17). */
  polygon: Array<[number, number]>;
  /** L0: every edge that intersects the closed polygon is at most this long, px. */
  maxEdgeLength: number;
  /** Width of the band outside the polygon over which the bound relaxes, px. Finite, >= 0; 0 is a hard edge. */
  transition: number;
  /** In the band, L(d) = L0 + grade × d, d the distance from the polygon, px per px. Finite, >= 0. */
  grade: number;
  /** P17: when the caller approximated another shape by this polygon, how — echoed, never read. */
  approximation: { from: string; policy: string; maxError: number } | null;
}

/** §6, with P19/P20 folded in. Echoed by `measureMeshQuality`; read by `reduceMesh`, stage B2. */
export interface ProtectedFeatures {
  /** P20: keep every source hull vertex. Required — no default inside the operation. */
  hull: boolean;
  /** Source vertex indices that must survive. */
  vertices: number[];
  /** P20: source edges (pairs of source indices) that must survive as edges. */
  edges: Array<[number, number]>;
  /** Region polygons whose boundary vertices must survive. */
  regionBoundaries: string[];
  /** L1 weight-vector difference above which an edge is protected (correction 3). Null = no such protection, reported. */
  weightJump: number | null;
  /** Bones whose binding may not be pruned from any vertex that carries it (P19). */
  influences: string[];
}

/** P19: stated on every weighted call, never inherited. */
export interface InfluenceLimits {
  /** The cap on bindings per vertex. */
  maxInfluences: number;
  /** Shares under this are dropped; 0 drops only shares that are zero on the weight grid. */
  minWeight: number;
}

/**
 * Issue #1326: an interior feature line of a source mesh — a chain of source vertices, each consecutive pair (and on a
 * closed line the last–first pair) an edge of a source triangle. It lives on the reduction's and the measurement's
 * input rather than on `SourceMesh`, so no field every measurement and comparison reads (and `sourceMeshDigest`
 * hashes) changes.
 */
export interface NamedLine {
  /** The caller's name, echoed in the row and in every refusal; rigc reads nothing into it. Unique among the input's lines. */
  name: string;
  /** Source vertex indices in order along the line, each once. */
  vertices: number[];
  /** Closed: the last joins the first, and at least 3 vertices. Open: two ends, at least 2 vertices. */
  closed: boolean;
  /** The bound `MQ_LINE_DEVIATION` is held to, drawing px, finite, 0 or more. Required: there is no default and no declared-absent form. */
  maxDeviation: number;
}

/**
 * Issue #1326: the source a measurement reads its lines against — the mesh their indices are into, by the caller's id.
 * The line's kept chain on the measured mesh is read by position: a line vertex is kept when the measured mesh has a
 * vertex at its exact position, as every vertex a reduction keeps does (P19: a survivor is never resampled).
 */
export interface LineSource {
  id: string;
  mesh: SourceMesh;
}

/**
 * One deform key of a timeline the reduced attachment is keyed under (§6, P18),
 * in the form the compiler emits it: a `vertices` run is the emitted `offset`
 * (an index into the deform array — two numbers per vertex unweighted, two per
 * influence weighted, AUTHORING §4.11) and the numbers copied in from there; a
 * `transform` key is a model the compile evaluates over the attachment's own
 * geometry (§4.11.1), so it has no run to remap; a `setup` key carries no run.
 */
export type DeformKeyInput =
  | { time: number; kind: 'setup' }
  | { time: number; kind: 'vertices'; offset: number; vertices: number[] }
  | { time: number; kind: 'transform' };

/** One deform timeline: the animation, the attachment it is keyed on, and its keys in order. */
export interface DeformTimelineInput {
  animation: string;
  /** The reduced attachment itself, or one of `MeshReductionInput.linkedMeshes`. */
  attachment: AttachmentRef;
  keys: DeformKeyInput[];
}
