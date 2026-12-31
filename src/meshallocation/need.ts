import { distanceToSegment } from '../mesh/polygon.ts';
import type { RefinementRegion } from '../meshquality/contract.ts';
import { inClosedPolygon } from '../meshquality/polygon.ts';
import { hypot2 } from '../numeric.ts';
import type { PairAmplitudes } from './amplitude.ts';
import type { Pt, Weights } from './contract.ts';
import { lengthOf } from './geometry.ts';

/**
 * h\*: the largest local size every primary need allows at a point, each relaxed at gradation G away from its source —
 * G the caller's `motionAmplitude.gradation`, never a constant of this module: §8 measured that it derives from nothing
 * a rig declares and that Δ moves with it (issue #1291). A region relaxes at its own declared `grade` over its band.
 */
interface Need {
  at(p: Pt): number;
}

export function needField(points: readonly Pt[], triangles: readonly number[], weights: Weights, silhouette: number[] | null, regions: readonly RefinementRegion[], pairs: PairAmplitudes, gradation: number): Need | null {
  const sources: Array<{ a: Pt; b: Pt; h: number }> = [];
  if (silhouette !== null && silhouette.length >= 3) {
    for (let i = 0; i < silhouette.length; i++) {
      const a = points[silhouette[i]];
      const b = points[silhouette[(i + 1) % silhouette.length]];
      sources.push({ a, b, h: lengthOf(a, b) });
    }
  }
  const bones = [...new Set(weights.flatMap((v) => v.map((x) => x.bone)))].sort();
  for (let t = 0; t + 2 < triangles.length; t += 3) {
    const [i, j, k] = [triangles[t], triangles[t + 1], triangles[t + 2]];
    const [A, B, C] = [points[i], points[j], points[k]];
    const det = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
    if (Math.abs(det) < 1e-12) continue;
    let tv = 0;
    for (const bone of bones) {
      const wt = (v: number): number => weights[v].find((x) => x.bone === bone)?.weight ?? 0;
      const [wa, wb, wc] = [wt(i), wt(j), wt(k)];
      const gx = ((wb - wa) * (C[1] - A[1]) - (wc - wa) * (B[1] - A[1])) / det;
      const gy = ((wc - wa) * (B[0] - A[0]) - (wb - wa) * (C[0] - A[0])) / det;
      tv += hypot2(gx, gy);
    }
    tv /= 2;
    if (tv <= 0) continue;
    let ratio = 0;
    for (const [u, v] of [
      [i, j],
      [j, k],
      [k, i],
    ] as const) {
      const amp = pairs.across(weights[u], weights[v], [Math.min(u, v), Math.max(u, v)]);
      if (amp === null) return null;
      ratio = Math.max(ratio, amp.ratio);
    }
    if (ratio <= 0) continue;
    const c: Pt = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3];
    sources.push({ a: c, b: c, h: Math.sqrt(4 / (ratio * tv)) });
  }
  return {
    at(p: Pt): number {
      let need = Infinity;
      for (const s of sources) need = Math.min(need, s.h + gradation * distanceToSegment(p, s.a, s.b));
      for (const r of regions) {
        const poly = r.polygon;
        let d = 0;
        if (!inClosedPolygon(p, poly)) {
          d = Infinity;
          for (let q = 0; q < poly.length; q++) d = Math.min(d, distanceToSegment(p, poly[q], poly[(q + 1) % poly.length]));
        }
        const here = d === 0 ? r.maxEdgeLength : r.transition > 0 && d <= r.transition ? r.maxEdgeLength + r.grade * d : Infinity;
        need = Math.min(need, here);
      }
      return need;
    },
  };
}
