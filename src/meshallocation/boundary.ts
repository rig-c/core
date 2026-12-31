import type { AllocationArt, AllocationPlant, Pt } from './contract.ts';
import { shortcutTest } from './shortcuts.ts';

/** B\*, its outline (indices into the hull, in walk order) and the work the search took. */
export interface BoundaryNecessity {
  count: number;
  path: number[];
  /** Shortcuts tested; at most n × (n − 2) for n hull vertices — every forward skip of 2 or more from every vertex, once. */
  tests: number;
  /** n × (n − 2): the bound `tests` is held to. */
  bound: number;
}

/**
 * B\*: the fewest vertices of `hull` a closed outline of at least three of
 * them can keep, in order, when each skip is a valid shortcut. Every forward
 * shortcut from every vertex is tested once (n × (n − 2) tests at most), then
 * a breadth-first walk round the loop from every start, its hop count capped
 * at 3 so a two-vertex "outline" is never the answer. Ties: the lowest start,
 * then the first path found in ascending offsets.
 */
export function boundaryNecessity(hull: readonly Pt[], delta: number, art: AllocationArt, plant: AllocationPlant | null): BoundaryNecessity {
  const n = hull.length;
  const shortcut = shortcutTest(hull, delta, art, plant);
  const adj: number[][] = [];
  for (let i = 0; i < n; i++) {
    const out: number[] = [];
    for (let k = 1; k < n; k++) if (shortcut.valid(i, (i + k) % n)) out.push(k);
    adj.push(out);
  }
  let best = n;
  let bestPath = hull.map((_, i) => i);
  // States: (offset, hops capped at 3). dist[off * 4 + c].
  for (let s = 0; s < n; s++) {
    const dist = new Array<number>((n + 1) * 4).fill(Infinity);
    const prev = new Array<number>((n + 1) * 4).fill(-1);
    dist[0] = 0;
    for (let off = 0; off < n; off++) {
      for (let c = 0; c < 4; c++) {
        const here = dist[off * 4 + c];
        if (here === Infinity) continue;
        for (const k of adj[(s + off) % n]) {
          if (off + k > n) continue;
          const nc = Math.min(c + 1, 3);
          const to = (off + k) * 4 + nc;
          if (here + 1 < dist[to]) {
            dist[to] = here + 1;
            prev[to] = off * 4 + c;
          }
        }
      }
    }
    const end = n * 4 + 3;
    if (dist[end] < best) {
      best = dist[end];
      const path: number[] = [];
      for (let st = prev[end]; st > 0; st = prev[st]) path.push((s + Math.floor(st / 4)) % n);
      path.push(s);
      bestPath = path.reverse();
    }
  }
  return { count: best, path: bestPath, tests: shortcut.tests(), bound: n * (n - 2) };
}

/**
 * B\* for one hull, delta and art, once per art rasters object: `reduceMesh`
 * measures every step against the same source hull, so its B\* is a function
 * of the call and is computed once for it. Keyed by the hull's coordinates and
 * the deviation; the plant is part of the key.
 */
const necessityMemo = new WeakMap<object, Map<string, BoundaryNecessity>>();

export function boundaryNecessityOnce(owner: object, hull: readonly Pt[], delta: number, art: AllocationArt, plant: AllocationPlant | null): BoundaryNecessity {
  let memo = necessityMemo.get(owner);
  if (memo === undefined) {
    memo = new Map();
    necessityMemo.set(owner, memo);
  }
  const key = `${plant ?? ''}|${delta}|${hull.map((p) => `${p?.[0]},${p?.[1]}`).join(';')}`;
  let found = memo.get(key);
  if (found === undefined) {
    found = boundaryNecessity(hull, delta, art, plant);
    memo.set(key, found);
  }
  return found;
}
