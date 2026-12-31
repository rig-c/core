import { r6 } from '../mesh/geometry.ts';
import type { MotionAmplitude } from '../meshquality/contract.ts';
import { unmeasured, type AllocationPlant, type Pt, type Reading, type Weights } from './contract.ts';
import { lengthOf, meshProblem, uniqueEdges } from './geometry.ts';

// ---------------------------------------------------------------------------
// the declared amplitude, per pair of bones
// ---------------------------------------------------------------------------

/** Half the L1 distance between two weight vectors: the share of weight that moves across an edge. */
export function shareJump(a: ReadonlyArray<{ bone: string; weight: number }>, b: ReadonlyArray<{ bone: string; weight: number }>): number {
  const d = deltaOf(a, b);
  let s = 0;
  for (const bone of [...d.keys()].sort()) s += Math.abs(d.get(bone)!);
  return s / 2;
}

function deltaOf(a: ReadonlyArray<{ bone: string; weight: number }>, b: ReadonlyArray<{ bone: string; weight: number }>): Map<string, number> {
  const m = new Map<string, number>();
  for (const x of a) m.set(x.bone, (m.get(x.bone) ?? 0) + x.weight);
  for (const x of b) m.set(x.bone, (m.get(x.bone) ?? 0) - x.weight);
  return m;
}

const pairKey = (p: string, q: string): string => (p < q ? `${p}\u0000${q}` : `${q}\u0000${p}`);

/**
 * The declared amplitude read per pair of bones: the largest θ, and the
 * largest θ / ε, any track declares for the pair. A share moving across an
 * edge from bones that lose it to bones that gain it is a flow between such
 * pairs, and |Σ Δw_b R_b| ≤ Σ flow · θ_pair ≤ Δshare · max θ_pair — so the
 * largest over the pairs an edge moves a share between bounds it.
 */
export class PairAmplitudes {
  private readonly theta = new Map<string, number>();
  private readonly ratio = new Map<string, number>();
  /** The first pair a share moved between that no track declares, in the order the measurement met it. */
  missing: { bones: [string, string]; edge: [number, number] } | null = null;

  constructor(
    declared: MotionAmplitude,
    private readonly plant: AllocationPlant | null,
  ) {
    for (const track of declared.tracks) {
      for (const pair of track.pairs) {
        const key = pairKey(pair.bones[0], pair.bones[1]);
        this.theta.set(key, Math.max(this.theta.get(key) ?? 0, pair.theta));
        this.ratio.set(key, Math.max(this.ratio.get(key) ?? 0, pair.theta / track.epsilon));
      }
    }
  }

  /** The largest declared θ and θ / ε over the pairs a share moves between across `a`→`b`; null when a pair is undeclared. */
  across(a: ReadonlyArray<{ bone: string; weight: number }>, b: ReadonlyArray<{ bone: string; weight: number }>, edge: [number, number]): { theta: number; ratio: number } | null {
    const d = deltaOf(a, b);
    const bones = [...d.keys()].sort();
    const gain = bones.filter((x) => d.get(x)! > 0);
    const loss = bones.filter((x) => d.get(x)! < 0);
    let theta = 0;
    let ratio = 0;
    for (const g of gain) {
      for (const l of loss) {
        const key = pairKey(g, l);
        const t = this.theta.get(key);
        if (t === undefined) {
          if (this.plant === 'undeclared-pair-is-rigid') continue;
          if (this.missing === null) this.missing = { bones: g < l ? [g, l] : [l, g], edge };
          return null;
        }
        theta = Math.max(theta, t);
        ratio = Math.max(ratio, this.ratio.get(key)!);
      }
    }
    return { theta, ratio };
  }
}

export function undeclaredPairReason(missing: NonNullable<PairAmplitudes['missing']>): string {
  return (
    `motionAmplitude declares no track moving bones "${missing.bones[0]}" and "${missing.bones[1]}", and a share moves between them across ` +
    `[${missing.edge[0]}, ${missing.edge[1]}]; required a { bones, theta } entry for every pair of bones a share moves between — no amplitude is assumed`
  );
}

// ---------------------------------------------------------------------------
// MQ_DEFORM_LOAD
// ---------------------------------------------------------------------------

/** The largest L · Δshare · θ / 4 over the edges, px, and the edge; `{ edge: null }` when every edge carries none. */
export function deformLoad(points: readonly Pt[], triangles: readonly number[], weights: Weights, declared: MotionAmplitude, plant: AllocationPlant | null): Reading<{ value: number; edge: [number, number] | null }> {
  const problem = meshProblem(points, triangles, weights);
  if (problem) return unmeasured(`MQ_DEFORM_LOAD: ${problem}`);
  if (triangles.length === 0) return unmeasured('MQ_DEFORM_LOAD: the mesh has no edge; required at least one triangle');
  const pairs = new PairAmplitudes(declared, plant);
  let best = 0;
  let at: [number, number] | null = null;
  for (const [u, v] of uniqueEdges(triangles)) {
    const amp = pairs.across(weights[u], weights[v], [u, v]);
    if (amp === null) return unmeasured(undeclaredPairReason(pairs.missing!));
    const theta = plant === 'load-without-theta' ? 1 : amp.theta;
    const load = (lengthOf(points[u], points[v]) * shareJump(weights[u], weights[v]) * theta) / 4;
    if (!Number.isFinite(load)) return unmeasured(`MQ_DEFORM_LOAD: edge [${u}, ${v}] has load ${load}; required a finite length in px`);
    if (load > best) {
      best = load;
      at = [u, v];
    }
  }
  const value = r6(best);
  if (!Number.isFinite(value)) return unmeasured(`MQ_DEFORM_LOAD: edge [${at}] has rounded load ${value}; required a finite length in px`);
  return { measured: true, value: { value, edge: at } };
}
