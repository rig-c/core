import { distanceToSegment } from '../mesh/polygon.ts';
import { hausdorff } from './hausdorff.ts';
import type { Pt } from './polygon.ts';
import type { OutlineMemo, StepRasters } from '../meshrasters.ts';

/** A point as a key: both coordinates' shortest round-trip decimals, a negative zero told from a positive one. */
export function pointKey(p: Pt): string {
  const k = (v: number): string => (v === 0 && 1 / v < 0 ? '-0' : String(v));
  return `${k(p[0])},${k(p[1])}`;
}

/**
 * `hausdorff`'s point-to-edge distance lists for one outline slot of a
 * reduction, carried from the slot's last reading (`OutlineMemo`, issue #1246).
 * Every list is the one `directedHausdorff` computes — `distanceToSegment(p,
 * b[j], b[(j + 1) % m])` for every edge `j` — had in one of three ways, each
 * the same function of the same input:
 *
 * - **toward the polygon read against** (fixed in a reduction): the list
 *   kept for the same point, handed back whole while that polygon is equal;
 * - **toward the outline**, which a step changes: the last reading's list for
 *   the same point, each distance copied when its edge — both ends, exactly —
 *   is an edge of the last outline, and computed when it is not;
 * - anything else: computed.
 */
function carriedDistances(
  memo: OutlineMemo,
  outline: readonly Pt[],
  against: readonly Pt[],
  steps: StepRasters,
): { forward: (p: Pt) => Float64Array; backward: (p: Pt) => Float64Array; commit: () => void } {
  const { tally, plant } = steps;
  memo.readings++;
  const reading = memo.readings;
  // The polygon read against: keep the lists while it is equal, coordinate by coordinate.
  const againstFlat = new Float64Array(against.length * 2);
  against.forEach((p, i) => {
    againstFlat[i * 2] = p[0];
    againstFlat[i * 2 + 1] = p[1];
  });
  const sameAgainst = memo.against !== null && memo.against.length === againstFlat.length && memo.against.every((v, i) => Object.is(v, againstFlat[i]));
  if (!sameAgainst) {
    memo.toAgainst.clear();
    memo.against = againstFlat;
  }
  const ma = against.length;
  const forward = (p: Pt): Float64Array => {
    tally.distanceLists++;
    const key = pointKey(p);
    const kept = memo.toAgainst.get(key);
    if (kept !== undefined) {
      kept.used = reading;
      tally.distanceListsReused++;
      return kept.list;
    }
    const list = new Float64Array(ma);
    for (let j = 0; j < ma; j++) list[j] = distanceToSegment(p, against[j], against[(j + 1) % ma]);
    tally.edgesComputed += ma;
    memo.toAgainst.set(key, { list, used: reading });
    return list;
  };
  // The outline's edges, and where each sat in the last outline.
  const mo = outline.length;
  const edges = new Map<string, number>();
  const from = new Int32Array(mo);
  const lastEdges = memo.outlineEdges;
  let plantPending = plant === 'skip-an-edge';
  for (let j = 0; j < mo; j++) {
    const key = `${pointKey(outline[j])};${pointKey(outline[(j + 1) % mo])}`;
    edges.set(key, j);
    const was = lastEdges?.get(key);
    from[j] = was ?? -1;
    if (was === undefined && plantPending && lastEdges !== null && j < lastEdges.size) {
      // The plant: one new edge read as if it were the last outline's edge at the same index.
      plantPending = false;
      from[j] = j;
    }
  }
  const last = memo.toOutline;
  const next = new Map<string, Float64Array>();
  const backward = (p: Pt): Float64Array => {
    tally.distanceLists++;
    const key = pointKey(p);
    const done = next.get(key);
    if (done !== undefined) {
      tally.distanceListsReused++;
      return done;
    }
    const before = last.get(key);
    const list = new Float64Array(mo);
    if (before === undefined) {
      for (let j = 0; j < mo; j++) list[j] = distanceToSegment(p, outline[j], outline[(j + 1) % mo]);
      tally.edgesComputed += mo;
    } else {
      tally.distanceListsCarried++;
      for (let j = 0; j < mo; j++) {
        if (from[j] >= 0) {
          list[j] = before[from[j]];
          tally.edgesCarried++;
        } else {
          list[j] = distanceToSegment(p, outline[j], outline[(j + 1) % mo]);
          tally.edgesComputed++;
        }
      }
    }
    next.set(key, list);
    return list;
  };
  return {
    forward,
    backward,
    commit: () => {
      // Keep this reading's outline lists for the next one; drop the lists toward the fixed polygon the last two readings did not ask for.
      memo.toOutline = next;
      memo.outlineEdges = edges;
      for (const [key, entry] of memo.toAgainst) if (entry.used < reading - 1) memo.toAgainst.delete(key);
    },
  };
}

/** `hausdorff` through a reduction's carried distances (`carriedDistances`), dropping what the last two readings of the slot did not ask for. */
export function hausdorffCarried(memo: OutlineMemo, candidate: readonly Pt[], reference: readonly Pt[], steps: StepRasters): { d: number; candidateEdge: number } {
  const carried = carriedDistances(memo, candidate, reference, steps);
  const value = hausdorff(distanceToSegment, candidate, reference, carried);
  carried.commit();
  return value;
}
