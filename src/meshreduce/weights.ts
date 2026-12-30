import type { MeshReductionInput } from '../meshquality.ts';
import { Stop, type Binding, type Interpolated, type Pt, type Tally, type Work } from './state.ts';
import { barycentric } from './triangles.ts';

/** Strongest first, ties by the bone's place in `boneOrder` — the values themselves untouched. */
export function sortBindings(list: readonly Binding[], boneRank: Map<string, number>): Binding[] {
  return list.map((b) => ({ bone: b.bone, weight: b.weight })).sort((p, q) => q.weight - p.weight || (boneRank.get(p.bone) ?? 0) - (boneRank.get(q.bone) ?? 0));
}

/**
 * UV and weights of a point by barycentric interpolation in the source triangle
 * containing it — the first by triangle index whose smallest coordinate is the
 * largest, so a point on a shared edge takes the lower-numbered triangle (the
 * two agree there) and a point rounded a hair outside onto the grid still finds
 * the triangle it belongs to.
 */
export function interpolate(r6: (value: number) => number, p: Pt, input: MeshReductionInput, boneRank: Map<string, number>, tally: Tally, who: string): Interpolated {
  const src = input.source;
  let best = -1;
  let bestMin = -Infinity;
  let bestL: [number, number, number] = [0, 0, 0];
  for (let t = 0; t * 3 + 2 < src.triangles.length; t++) {
    const [a, b, c] = [src.triangles[t * 3], src.triangles[t * 3 + 1], src.triangles[t * 3 + 2]];
    const l = barycentric(p, src.points[a], src.points[b], src.points[c]);
    if (l === null) continue;
    const m = Math.min(...l);
    if (m > bestMin + 1e-12) {
      best = t;
      bestMin = m;
      bestL = l;
    }
  }
  const clamped = bestL.map((v) => Math.max(0, v));
  const sum = clamped[0] + clamped[1] + clamped[2];
  const lam = clamped.map((v) => v / sum);
  const corners = [src.triangles[best * 3], src.triangles[best * 3 + 1], src.triangles[best * 3 + 2]];
  const uv: [number, number] = [0, 1].map((k) => r6(corners.reduce((s, v, i) => s + lam[i] * src.uvs[v * 2 + k], 0))) as [number, number];
  if (src.weights === null) return { uv, weights: null, sourceTriangle: best };
  const shares = new Map<string, number>();
  corners.forEach((v, i) => {
    for (const bnd of src.weights![v]) shares.set(bnd.bone, (shares.get(bnd.bone) ?? 0) + lam[i] * bnd.weight);
  });
  const where = `${who}: the vertex inserted at (${p[0]}, ${p[1]}) in source triangle ${best} (vertices ${corners.join(', ')})`;
  return { uv, weights: prune(r6, shares, input, boneRank, tally, where), sourceTriangle: best };
}

/**
 * `InfluenceLimits` applied to one interpolated weight vector (§6, P19): the
 * protected influences kept first, then the strongest others up to
 * `maxInfluences`; shares under `minWeight` dropped; a positive share that is 0
 * on the 6-decimal weight grid dropped and counted rather than written as a 0
 * binding (`minWeight: 0` drops only those); the rest closed at `1 − others`,
 * the `segmentShares` rule. Every bone it returns is one the source triangle
 * carried — interpolation cannot name another.
 */
function prune(r6: (value: number) => number, shares: Map<string, number>, input: MeshReductionInput, boneRank: Map<string, number>, tally: Tally, where: string): Binding[] {
  const limits = input.influences!;
  const guarded = new Set(input.protect.influences);
  const rank = (bone: string): number => boneRank.get(bone) ?? 0;
  let entries = [...shares.entries()].filter(([, s]) => s > 0).map(([bone, share]) => ({ bone, share }));
  entries.sort((p, q) => q.share - p.share || rank(p.bone) - rank(q.bone));
  const kept = entries.filter((e) => guarded.has(e.bone));
  if (kept.length > limits.maxInfluences) {
    throw new Stop(
      'invalid-input',
      'REDUCE_PROTECTED_INFLUENCES_OVER_CAP',
      `${where} carries ${kept.length} protected influence(s) (${kept.map((e) => e.bone).join(', ')}); required at most influences.maxInfluences = ${limits.maxInfluences} — a protected influence is never pruned silently`,
    );
  }
  for (const e of entries) {
    if (guarded.has(e.bone)) continue;
    if (kept.length < limits.maxInfluences) kept.push(e);
    else tally.sharesPruned++;
  }
  entries = kept.sort((p, q) => q.share - p.share || rank(p.bone) - rank(q.bone));
  const normalise = (): void => {
    const total = entries.reduce((s, e) => s + e.share, 0);
    for (const e of entries) e.share /= total;
  };
  normalise();
  if (limits.minWeight > 0) {
    const before = entries.length;
    entries = entries.filter((e) => guarded.has(e.bone) || e.share >= limits.minWeight);
    tally.sharesPruned += before - entries.length;
    normalise();
  }
  for (;;) {
    const zero = entries.find((e) => r6(e.share) === 0);
    if (zero === undefined) break;
    if (guarded.has(zero.bone)) {
      throw new Stop(
        'invalid-input',
        'REDUCE_PROTECTED_INFLUENCE_BELOW_GRID',
        `${where} gives the protected influence "${zero.bone}" a share of ${zero.share}, which is 0 on the 6-decimal weight grid; required a share that can be written as a positive binding — a protected influence is never dropped silently`,
      );
    }
    entries = entries.filter((e) => e !== zero);
    tally.sharesDroppedOnGrid++;
    normalise();
  }
  for (;;) {
    const out: Binding[] = [];
    let others = 0;
    entries.forEach((e, k) => {
      const w = k === entries.length - 1 ? r6(1 - others) : r6(e.share);
      others += w;
      out.push({ bone: e.bone, weight: w });
    });
    const last = out[out.length - 1];
    if (last.weight > 0) return out;
    // The closing share fell to 0 or below on the grid: it is a share the grid cannot hold.
    const lastEntry = entries[entries.length - 1];
    if (guarded.has(lastEntry.bone)) {
      throw new Stop(
        'invalid-input',
        'REDUCE_PROTECTED_INFLUENCE_BELOW_GRID',
        `${where} closes the protected influence "${lastEntry.bone}" at ${last.weight} on the 6-decimal weight grid; required a positive binding`,
      );
    }
    entries = entries.slice(0, -1);
    tally.sharesDroppedOnGrid++;
    normalise();
  }
}

/** L1 difference of two weight vectors over the bones they name. */
export function weightJump(work: Work, a: number, b: number): number {
  if (work.weights === null) return 0;
  const shares = new Map<string, number>();
  for (const bnd of work.weights[a]) shares.set(bnd.bone, (shares.get(bnd.bone) ?? 0) + bnd.weight);
  for (const bnd of work.weights[b]) shares.set(bnd.bone, (shares.get(bnd.bone) ?? 0) - bnd.weight);
  let sum = 0;
  for (const v of shares.values()) sum += Math.abs(v);
  return sum;
}

/**
 * Issue #1283, §8's deformation load of one edge: its length in px times half the L1 difference of its ends' weight
 * vectors (Δshare, the share of the field that changes along it). 0 on an unweighted mesh.
 */
export function edgeLoad(work: Work, a: number, b: number): number {
  const dx = work.pos[a][0] - work.pos[b][0];
  const dy = work.pos[a][1] - work.pos[b][1];
  return Math.sqrt(dx * dx + dy * dy) * (weightJump(work, a, b) / 2);
}
