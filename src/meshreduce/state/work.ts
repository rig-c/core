import type { SourceMesh } from '../../meshquality/contract/geometry.ts';

export type Pt = readonly [number, number];

export type Binding = { bone: string; weight: number };

export interface Work {
  /** Number of source vertices: ids below it are source indices, ids from it are insertions in order. */
  nSource: number;
  pos: Pt[];
  uv: Array<[number, number]>;
  weights: Binding[][] | null;
  alive: boolean[];
  triangles: Array<[number, number, number]>;
  /** For an inserted id, the source triangle its UV and weights were interpolated in. */
  sourceTriangle: Map<number, number>;
}

export interface Canonical {
  mesh: SourceMesh;
  /** Result index → working id. */
  order: number[];
  /** Working id → result index. */
  indexOf: Map<number, number>;
}

// ---------------------------------------------------------------------------
// what an inserted vertex carries — §6: interpolate, then prune
// ---------------------------------------------------------------------------

export interface Tally {
  sharesDroppedOnGrid: number;
  sharesPruned: number;
}

export interface Interpolated {
  uv: [number, number];
  weights: Binding[] | null;
  sourceTriangle: number;
}

/** Where `insertPoint` puts `p`: on an edge of the working triangle that holds it, inside that triangle, or nowhere. */
export type Placement = { kind: 'edge'; a: number; b: number } | { kind: 'inside'; tri: [number, number, number] } | null;

/** A triangle an insertion would write that `MQ_DEGENERATE` reads as degenerate (issue #1311). */
export interface DegenerateWrite {
  /** Working ids, `NEW_VERTEX` for the inserted one, in the triangle's own winding. */
  corners: [number, number, number];
  /** The smallest magnitude of its area over the three corners it can be read from, px². */
  area: number;
  /** `areaBand` of the mesh the insertion would leave, px². */
  band: number;
}

export type PhaseEnd =
  | { kind: 'done' }
  | { kind: 'budget' }
  | { kind: 'stuck'; constraint: string }
  | { kind: 'replayed' };

/**
 * One removal tried: the working triangles after it and the edges it added — read through `added()`, built only when
 * read (issue #1307) — or the structural reason it cannot be made.
 */
export type Removal = { triangles: Array<[number, number, number]>; added: () => Array<[number, number]> } | { blocked: string };

/**
 * Issue #1326: a line's chord through a removed vertex — its kept neighbours along the line, `a` before and `c` after
 * in listed order, which the hole the vertex leaves has to join by an edge.
 */
export interface Chord {
  a: number;
  c: number;
  line: string;
}

/** Issue #1326: the chords a removal of `v` must keep, the vertices in `gone` already removed by the same operation; null when no line is declared. */
export type ChordsFor = ((v: number, gone: ReadonlySet<number>) => Chord[]) | null;

export type FlipResult = { triangles: Array<[number, number, number]>; flips: number; sweeps: number } | { bound: string; flips: number; sweeps: number };
