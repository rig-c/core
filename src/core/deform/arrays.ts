import type { ModelVertices } from '../../model.ts';
import { CoreInputError } from '../index/schema.ts';
import type { CoreDeformKey } from './timelines.ts';

/** How long the deform array of a vertex array is: a pair per vertex, or per binding when weighted. */
export function deformLength(vertices: ModelVertices): number {
  return vertices.weighted ? 2 * vertices.bindings.reduce((n, b) => n + b.length, 0) : vertices.xy.length;
}

/** Add a stored offset to a stored setup coordinate, then store the position. */
export function storedPosition(setup: number, offset: number): number {
  return Math.fround(setup + offset);
}

/** The array a key holds — the header's *what a key holds*: positions unweighted, offsets weighted. */
export function heldArray(vertices: ModelVertices, key: CoreDeformKey): number[] {
  const out = setupArray(vertices);
  key.vertices.forEach((v, i) => {
    const at = key.offset + i;
    out[at] = vertices.weighted ? Math.fround(v) : storedPosition(out[at], Math.fround(v));
  });
  return out;
}

/** The deform array of no deform: the setup positions (float32) unweighted, zero offsets weighted. */
export function setupArray(vertices: ModelVertices): number[] {
  return vertices.weighted ? new Array<number>(deformLength(vertices)).fill(0) : vertices.xy.map((v) => Math.fround(v));
}

/** What blends a slider's deform over the current one: `blendDeform` unless a plant passes another. */
export type DeformBlender = (vertices: ModelVertices, current: readonly number[] | null, target: readonly number[], alpha: number, additive: boolean) => number[];

/** A slider's deform over the current one — the header's *under a slider*. */
export function blendDeform(vertices: ModelVertices, current: readonly number[] | null, target: readonly number[], alpha: number, additive: boolean): number[] {
  const setup = setupArray(vertices);
  const from = current ?? setup;
  // #969: non-additive at mix 1 the target itself, not `c + (target − c)·1`, which is last-bit off it (measured, `../hooks.ts`' DM01).
  if (!additive && alpha === 1) return [...target];
  // #993: additive at mix 1 over no current deform the target too, not `setup + (target − setup)·1` (measured, the core suite's CR10).
  if (additive && alpha === 1 && current === null) return [...target];
  return from.map((c, k) => {
    const base = additive ? setup[k] : c;
    const value = c + (target[k] - base) * alpha;
    if (!Number.isFinite(value)) throw new CoreInputError(`slider deform coordinate ${k}: current ${c}, target ${target[k]}, blend base ${base} and mix ${alpha} produce ${value}, expected a finite coordinate`);
    return value;
  });
}

/**
 * The vertex array a deform array draws: unweighted the positions
 * themselves, weighted each binding's float32 coordinate plus its offset —
 * numbers the world-vertex computation reads as they are, not through
 * `Math.fround` again (`worldVertices`' `coords`).
 */
export function deformedVertices(vertices: ModelVertices, deform: readonly number[]): ModelVertices {
  if (!vertices.weighted) return { weighted: false, xy: [...deform] };
  let k = 0;
  return {
    weighted: true,
    bindings: vertices.bindings.map((influences) => influences.map((b) => {
      const x = Math.fround(b.x) + deform[k];
      const y = Math.fround(b.y) + deform[k + 1];
      k += 2;
      return { ...b, x, y };
    })),
  };
}
