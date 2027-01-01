import type { ModelVertices } from '../../model.ts';
import { bezierPolyline, keyIndexAt } from '../animation/curves.ts';
import { heldArray } from './arrays.ts';
import type { CoreDeformKey } from './timelines.ts';

/** The far end the deform curve's recurrence runs to — the header's measurement. */
export const DEFORM_CURVE_END = 0.99999999;

/** The nine stored points inside one deform segment. */
export function deformPolyline(a: CoreDeformKey, b: CoreDeformKey, c: number[]): number[] {
  return bezierPolyline(a.stated, 0, c[0], c[1], c[2], c[3], b.stated, DEFORM_CURVE_END);
}

/** The fraction of the way from key `a` to key `b` at `t` — the header's two curves. */
export function deformPercent(a: CoreDeformKey, b: CoreDeformKey, t: number): number {
  if (a.curve === 'stepped') return 0;
  if (a.curve === 'linear') return (t - a.time) / (b.time - a.time);
  const inner = deformPolyline(a, b, a.curve);
  const points = [a.time, 0, ...inner, b.time, 1];
  let i = 2;
  while (i < points.length - 2 && points[i] < t) i += 2;
  const [x0, y0, x1, y1] = [points[i - 2], points[i - 1], points[i], points[i + 1]];
  // The two end pieces multiply before they divide — the header's *which form each piece takes*.
  if (i === 2) return (y1 * (t - x0)) / (x1 - x0);
  if (i === points.length - 2) return y0 + ((1 - y0) * (t - x0)) / (x1 - x0);
  return y0 + ((t - x0) / (x1 - x0)) * (y1 - y0);
}

/** What evaluates a deform timeline at `t`: `deformAt` unless a plant passes another. */
export type DeformEvaluator = (vertices: ModelVertices, keys: readonly CoreDeformKey[], t: number) => number[] | null;

/** The deform array a timeline sets at `t`, or `null` before its first key — the header's *at a sample time*. */
export function deformAt(vertices: ModelVertices, keys: readonly CoreDeformKey[], t: number): number[] | null {
  const i = keyIndexAt(keys, t);
  if (i < 0) return null;
  const a = keys[i];
  const held = heldArray(vertices, a);
  const b = keys[i + 1];
  if (b === undefined || a.curve === 'stepped') return held;
  const next = heldArray(vertices, b);
  const p = deformPercent(a, b, t);
  // Each held array belongs to this sample, so it can also hold the interpolation.
  for (let k = 0; k < held.length; k++) {
    if (!(k in held)) continue;
    const v = held[k];
    held[k] = v + (next[k] - v) * p;
  }
  return held;
}
