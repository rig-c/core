import { areaBand, triangleAreas } from '../areaband.ts';
import type { Pt, SkinningEnvelope } from './envelope.ts';
import { envelopeTerms, sampleResidual, skinningSamplesOf, termsAt, type SampleLocation, type SampleMesh, type SampleTerms } from './samples.ts';
import { invalidWeight, nonfiniteResidual, R6_HALF_STEP, WEIGHT_SUM_SLACK } from './contract.ts';

interface Hit extends SampleLocation {
  triangle: number;
}

/** Operations owned by the mesh entry and its carrier reader. Bound once when a reduction starts. */
interface CarryOps {
  r6: (n: number) => number;
  isMeshError: (error: unknown) => error is Error;
  uvCarriers: (uvs: readonly number[], triangles: readonly number[], samples: ReadonlyArray<{ uv: [number, number] }>, who: string) => Array<Hit | null>;
  carrierIn: (x: number, y: number, x0: number, y0: number, x1: number, y1: number, a: number, b: number, c: number,
    u: (v: number) => number, v: (v: number) => number, slot: number) => Hit | null;
  resolveCarriers: (x: number, y: number, hits: readonly Hit[], who: string, uv: (v: number) => Pt) => Hit | null;
}

/** A reduction's working mesh as the carried residual reads it: vertices by stable id, read live — the reduction appends to these arrays. */
export interface CarriedMesh {
  pos: ReadonlyArray<readonly [number, number]>;
  uv: ReadonlyArray<readonly [number, number]>;
  weights: ReadonlyArray<ReadonlyArray<{ bone: string; weight: number }>>;
}

/**
 * Faults planted in the carried residual, for the `mesh-compare` suite's controls (MQ134 onward); a reduction plants
 * none. `stale-carrier`: the samples of a removed triangle are not re-carried, so they keep its carrier and value.
 * `lost-maximum`: when the sample that held the largest value is recomputed, the largest is taken over the recomputed
 * samples alone. `no-rollback`: a refused trial leaves its values in place. `previous-candidate`: each accepted trial
 * becomes the baseline, so the next is measured against the previous accepted candidate rather than the source.
 */
export type CarryPlant = 'stale-carrier' | 'lost-maximum' | 'no-rollback' | 'previous-candidate';

/** What the carried residual computed — the work a control and §7 read; the report carries none of it. */
export interface CarryTally {
  /** Trials made: one per removal, run or post-pass the static rows let through, and one per refinement insertion. */
  trials: number;
  commits: number;
  rollbacks: number;
  /** Samples whose carrier was searched again and whose value was recomputed, over every trial. */
  samplesRecomputed: number;
  /** Sample × triangle containment tests made by those searches. */
  containmentTests: number;
  trianglesRemoved: number;
  trianglesAdded: number;
  /** Trials that re-carried every sample — the bounded fallback, taken only when the area band moved a triangle it did not change. */
  fullRecarries: number;
  /** The most samples one trial recomputed. */
  peakAffected: number;
}

/** The carried residual's reading of the working mesh: a value on the `r6` grid, or why there is none. */
export type CarryReading = { state: 'measured'; value: number } | { state: 'refused' | 'not-measurable'; reason: string };

/** What a control reads when it holds the carried state to the full recompute (`SkinningCarry.compareWithFull`). */
export interface CarryCheck {
  /** Every sample's value within `CARRY_TOLERANCE`, the same samples measured, and the same uncarried counts. */
  equal: boolean;
  /** The largest |carried − full| over samples both measure. */
  sampleDiff: number;
  /** Samples measured by one and not the other. */
  measuredMismatch: number;
  carried: { max: number; measured: number; uncarried: number; reading: CarryReading };
  full: { max: number; measured: number; uncarried: number };
}

/**
 * How far a carried sample value may sit from the full recompute's, px. The two read the same terms through
 * `sampleResidual`; they differ only in the order a triangle's corners are summed (the working mesh's order against
 * the canonical mesh's) and, for a sample on an edge two triangles share, in which of them carries it — float
 * rounding of terms of order 10² px. Measured on the controls (MQ135) and stated there.
 */
export const CARRY_TOLERANCE = 1e-9;

export type Tri = readonly [number, number, number];

/** A triangle's identity across trials: its corners rotated to start at the smallest id, winding kept. */
function triKey(t: Tri): string {
  const k = t[0] < t[1] ? (t[0] < t[2] ? 0 : 2) : t[1] < t[2] ? 1 : 2;
  return `${t[k]},${t[(k + 1) % 3]},${t[(k + 2) % 3]}`;
}

interface CarryLogEntry {
  j: number;
  slot: number;
  b0: number;
  b1: number;
  b2: number;
  value: number;
}

interface Pending {
  removed: number[];
  firstAdded: number;
  log: CarryLogEntry[];
  appended: Array<[number, number]>;
  measured: number;
  uncarried: number;
  refused: string | null;
  broken: string | null;
  plantMax: { value: number; at: number };
  /** Under `previous-candidate`: the candidate terms of each sample the trial recomputed, made the baseline on commit. */
  rebase: Array<[number, SampleTerms | null]>;
  checked: number[];
  /** A fallback trial: every list is rebuilt from the carriers, and rebuilt again on rollback; with the live flags it moved. */
  fallback: boolean;
  liveWas: Array<[number, boolean]>;
}

/**
 * `MQ_SKINNING_RESIDUAL` carried through a reduction's steps (issue #1295) — the value `skinningResidual` reads of the
 * working mesh against the fixed original source, kept per sample so that a step recomputes only what it changed.
 *
 * - **Fixed for the call:** the §3 samples, each one's carrier in the source and the source's terms there (one
 *   `uvCarriers` over the source), and the envelope. The baseline is the source supplied, never a previous candidate.
 * - **Carried per sample:** the candidate's carrier (triangle, barycentric) and the sample's value; per triangle, the
 *   samples it carries; a max tree over the values, so the largest — the row's value — is re-derived in O(log n) when
 *   the sample that held it is recomputed, without a scan.
 * - **A trial** (`trial`) diffs the working triangles against the carried ones: the samples of every removed triangle,
 *   and the uncarried samples inside an added triangle's box, are searched again among the added triangles (and,
 *   for a sample a removal leaves outside them, among the unchanged triangles that share a vertex with a removed
 *   one); everything else is untouched. `commit` keeps it; `rollback` restores every carrier, value, list, count and
 *   the maximum. Work per trial: the triangles' keys (one pass over the triangles) and the affected samples times
 *   the triangles searched for them.
 * - **The bounded fallback:** the live set — triangles whose UV area clears `areaBand`, the band `uvCarriers` reads —
 *   depends on the largest triangle, so a trial that moves an unchanged triangle across the band re-carries every
 *   sample, counted in `fullRecarries`; it is the only full scan, and it is taken only then.
 *
 * Pure: no clock, no randomness, no runtime; every loop runs in a fixed order.
 */
export class CarryState {
  readonly tally: CarryTally = { trials: 0, commits: 0, rollbacks: 0, samplesRecomputed: 0, containmentTests: 0, trianglesRemoved: 0, trianglesAdded: 0, fullRecarries: 0, peakAffected: 0 };
  private readonly n: number;
  private readonly K: number;
  private readonly index: Map<string, number>;
  private readonly eps: number[];
  private readonly tau: number[];
  private readonly pivot: Pt[];
  private readonly su: Float64Array;
  private readonly sv: Float64Array;
  private readonly art: number;
  private readonly pixelSample: Int32Array;
  private readonly maskWidth: number;
  private readonly maskHeight: number;
  /** The source's terms per sample, or null where the source does not carry the sample — fixed for the call. */
  private readonly sourceTerms: ReadonlyArray<SampleTerms | null>;
  /** What each sample is measured against: the source's terms (only the `previous-candidate` plant moves it). */
  private readonly base: Array<SampleTerms | null>;
  private readonly cSlot: Int32Array;
  private readonly cBary: Float64Array;
  private readonly value: Float64Array;
  private readonly size: number;
  private readonly tree: Int32Array;
  private slotCorners: Array<[number, number, number]> = [];
  private slotKey: string[] = [];
  private slotArea: number[] = [];
  private slotLive: boolean[] = [];
  private slotBox: number[] = [];
  private slotSamples: number[][] = [];
  private readonly keyToSlot = new Map<string, number>();
  private measured = 0;
  private uncarried = 0;
  private broken: string | null = null;
  private readonly checked = new Set<number>();
  private pending: Pending | null = null;
  private plantMax = { value: -1, at: -1 };
  private stamp: Int32Array;
  private stampAt = 0;

  constructor(
    private readonly ops: CarryOps,
    private readonly who: string,
    private readonly mesh: CarriedMesh,
    private readonly nSource: number,
    triangles: ReadonlyArray<Tri>,
    source: SampleMesh,
    envelope: SkinningEnvelope,
    artBits: Uint8Array,
    maskWidth: number,
    maskHeight: number,
    private readonly frame: { width: number; height: number },
    private readonly plant: CarryPlant | null = null,
  ) {
    const { samples, art } = skinningSamplesOf(artBits, maskWidth, maskHeight, source);
    const terms = envelopeTerms(envelope);
    this.index = terms.index;
    this.eps = terms.eps;
    this.tau = terms.tau;
    this.pivot = terms.pivot;
    this.K = this.eps.length;
    this.n = samples.length;
    this.art = art;
    this.maskWidth = maskWidth;
    this.maskHeight = maskHeight;
    this.su = new Float64Array(this.n);
    this.sv = new Float64Array(this.n);
    this.pixelSample = new Int32Array(maskWidth * maskHeight).fill(-1);
    samples.forEach((s, j) => {
      this.su[j] = s.uv[0];
      this.sv[j] = s.uv[1];
      if (s.pixel !== null) this.pixelSample[s.pixel[1] * maskWidth + s.pixel[0]] = j;
    });
    // The source's carriers and terms, once: the measurement's own `uvCarriers` and `termsAt`.
    const sourceCarriers = this.ops.uvCarriers(source.uvs, source.triangles, samples, `${who}: source`);
    this.sourceTerms = sourceCarriers.map((c) => (c === null ? null : termsAt(source, c, this.index)));
    this.base = [...this.sourceTerms];
    // The candidate starts as the working mesh handed in — the source, before any step.
    this.cSlot = new Int32Array(this.n).fill(-1);
    this.cBary = new Float64Array(this.n * 3);
    this.value = new Float64Array(this.n).fill(-1);
    let size = 1;
    while (size < Math.max(1, this.n)) size *= 2;
    this.size = size;
    this.tree = new Int32Array(2 * size).fill(-1);
    this.stamp = new Int32Array(this.n);
    const flatUv: number[] = [];
    for (let v = 0; v < mesh.uv.length; v++) flatUv.push(mesh.uv[v][0], mesh.uv[v][1]);
    const flatTri: number[] = [];
    for (const t of triangles) flatTri.push(t[0], t[1], t[2]);
    const areas = triangleAreas(flatUv, flatTri);
    const band = areaBand(areas, flatUv);
    triangles.forEach((t, i) => this.addSlot(t, areas[i], band));
    for (let s = 0; s < this.slotCorners.length; s++) this.keyToSlot.set(this.slotKey[s], s);
    // The working mesh handed in is the source itself (the reduction builds the carry before any step), so its carriers
    // are the source's — one search, not two; any other mesh is searched as it is.
    const same = flatTri.length === source.triangles.length && flatTri.every((v, i) => v === source.triangles[i]) && flatUv.length === source.uvs.length && flatUv.every((v, i) => v === source.uvs[i]);
    const candidateCarriers = same ? sourceCarriers : this.ops.uvCarriers(flatUv, flatTri, samples, `${who}: candidate`);
    // Equal UVs and triangles permit carrier reuse. A zero residual additionally needs identical setup terms.
    const identical = same && mesh.pos.length === source.points.length && mesh.pos.every(([x, y], v) => {
      const bindings = source.weights![v];
      return x === source.points[v][0] && y === source.points[v][1] && bindings.length === mesh.weights[v].length &&
        bindings.every((b, i) => b.bone === mesh.weights[v][i].bone && b.weight === mesh.weights[v][i].weight);
    });
    candidateCarriers.forEach((c, j) => {
      if (c === null) {
        this.uncarried++;
        return;
      }
      this.cSlot[j] = c.triangle;
      this.cBary[j * 3] = c.bary[0];
      this.cBary[j * 3 + 1] = c.bary[1];
      this.cBary[j * 3 + 2] = c.bary[2];
      this.slotSamples[c.triangle].push(j);
      // The candidate is the source and carries the sample in the same triangle: its terms are the source's, and
      // `sampleResidual` of equal terms is 0 exactly — so it is not recomputed.
      this.setValue(j, identical ? (this.base[j] === null ? -1 : 0) : this.valueAt(j));
    });
    this.plantMax = this.treeMax();
  }

  // --- the max tree ---------------------------------------------------------

  private better(a: number, b: number): number {
    if (a < 0) return b;
    if (b < 0) return a;
    return this.value[b] > this.value[a] ? b : a;
  }

  /** Set a sample's value; the tree is updated unless the constructor is still filling it. */
  private setValue(j: number, v: number): void {
    if (!Number.isFinite(v)) this.broken ??= nonfiniteResidual(`${this.who} sample ${j}`, v);
    const was = this.value[j];
    if (was >= 0) this.measured--;
    this.value[j] = v;
    if (v >= 0) this.measured++;
    let i = this.size + j;
    this.tree[i] = v >= 0 ? j : -1;
    for (i >>= 1; i >= 1; i >>= 1) this.tree[i] = this.better(this.tree[2 * i], this.tree[2 * i + 1]);
  }

  private treeMax(): { value: number; at: number } {
    const at = this.tree[1];
    return at < 0 ? { value: -1, at: -1 } : { value: this.value[at], at };
  }

  // --- slots ----------------------------------------------------------------

  private addSlot(t: Tri, area: number, band: number): number {
    const s = this.slotCorners.length;
    this.slotCorners.push([t[0], t[1], t[2]]);
    this.slotKey.push(triKey(t));
    this.slotArea.push(area);
    this.slotLive.push(Math.abs(area) > band);
    const xs = [this.mesh.uv[t[0]][0], this.mesh.uv[t[1]][0], this.mesh.uv[t[2]][0]];
    const ys = [this.mesh.uv[t[0]][1], this.mesh.uv[t[1]][1], this.mesh.uv[t[2]][1]];
    this.slotBox.push(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
    this.slotSamples.push([]);
    return s;
  }

  private uvArea(t: Tri): number {
    const uv = this.mesh.uv;
    const x0 = uv[t[0]][0];
    const y0 = uv[t[0]][1];
    return 0.5 * ((uv[t[1]][0] - x0) * (uv[t[2]][1] - y0) - (uv[t[2]][0] - x0) * (uv[t[1]][1] - y0));
  }

  private test(j: number, s: number): Hit | null {
    this.tally.containmentTests++;
    const c = this.slotCorners[s];
    const uv = this.mesh.uv;
    return this.ops.carrierIn(this.su[j], this.sv[j], this.slotBox[s * 4], this.slotBox[s * 4 + 1], this.slotBox[s * 4 + 2], this.slotBox[s * 4 + 3], c[0], c[1], c[2], (v) => uv[v][0], (v) => uv[v][1], s);
  }

  // --- values ---------------------------------------------------------------

  private candidateTerms(j: number): SampleTerms | null {
    const s = this.cSlot[j];
    if (s < 0) return null;
    return termsAt({ points: this.mesh.pos, weights: this.mesh.weights }, { corners: this.slotCorners[s], bary: [this.cBary[j * 3], this.cBary[j * 3 + 1], this.cBary[j * 3 + 2]] }, this.index);
  }

  private valueAt(j: number): number {
    const r = this.base[j];
    const c = this.candidateTerms(j);
    if (r === null || c === null) return -1;
    return sampleResidual(r, c, this.eps, this.tau, this.pivot).total;
  }

  // --- a trial --------------------------------------------------------------

  /**
   * The working triangles after a proposed operation, carried provisionally: the reading of the mesh they make. Ends
   * in exactly one `commit` or `rollback`.
   */
  trial(triangles: ReadonlyArray<Tri>): CarryReading {
    if (this.pending !== null) throw new Error('SkinningCarry: a trial was begun while another was pending');
    this.tally.trials++;
    const seen = new Uint8Array(this.slotCorners.length);
    const added: Tri[] = [];
    let largest = 0;
    let coordinate = 0;
    const uv = this.mesh.uv;
    for (const t of triangles) {
      const s = this.keyToSlot.get(triKey(t));
      if (s === undefined) added.push(t);
      else {
        seen[s] = 1;
        largest = Math.max(largest, Math.abs(this.slotArea[s]));
      }
      for (let k = 0; k < 3; k++) coordinate = Math.max(coordinate, Math.abs(uv[t[k]][0]), Math.abs(uv[t[k]][1]));
    }
    const addedAreas = added.map((t) => this.uvArea(t));
    for (const a of addedAreas) largest = Math.max(largest, Math.abs(a));
    // areaBand's two bands over the candidate: the relative one and the float32 noise of its UVs.
    const band = Math.max(largest * 1e-6, 4 * coordinate * coordinate * 2 ** -24);
    const removed: number[] = [];
    let moved = false;
    for (const s of this.keyToSlot.values()) {
      if (!seen[s]) removed.push(s);
      else if (Math.abs(this.slotArea[s]) > band !== this.slotLive[s]) moved = true;
    }
    removed.sort((a, b) => a - b);
    const pending: Pending = {
      removed,
      firstAdded: this.slotCorners.length,
      log: [],
      appended: [],
      measured: this.measured,
      uncarried: this.uncarried,
      refused: null,
      broken: this.broken,
      plantMax: { ...this.plantMax },
      rebase: [],
      checked: [],
      fallback: moved,
      liveWas: [],
    };
    this.pending = pending;
    this.tally.trianglesRemoved += removed.length;
    this.tally.trianglesAdded += added.length;
    const addedSlots = added.map((t, i) => this.addSlot(t, addedAreas[i], band));
    const isRemoved = new Uint8Array(this.slotCorners.length);
    for (const s of removed) isRemoved[s] = 1;

    // The contract an inserted vertex has to meet, as the measurement checks every vertex of the candidate.
    for (const s of addedSlots) for (const v of this.slotCorners[s]) if (v >= this.nSource && !this.checked.has(v)) this.checkInserted(v, pending);

    const oldMax = this.treeMax();
    const affected: number[] = [];
    this.stampAt++;
    const take = (j: number): void => {
      if (this.stamp[j] === this.stampAt) return;
      this.stamp[j] = this.stampAt;
      affected.push(j);
    };
    if (moved) {
      // The bounded fallback: an unchanged triangle crossed the band, so every carrier is searched again.
      this.tally.fullRecarries++;
      for (let s = 0; s < pending.firstAdded; s++) {
        if (!seen[s]) continue;
        pending.liveWas.push([s, this.slotLive[s]]);
        this.slotLive[s] = Math.abs(this.slotArea[s]) > band;
      }
      for (let j = 0; j < this.n; j++) take(j);
    } else {
      if (this.plant !== 'stale-carrier') for (const s of removed) for (const j of this.slotSamples[s]) take(j);
      for (const s of addedSlots) {
        if (!this.slotLive[s]) continue;
        const [x0, y0, x1, y1] = [this.slotBox[s * 4], this.slotBox[s * 4 + 1], this.slotBox[s * 4 + 2], this.slotBox[s * 4 + 3]];
        const W = this.maskWidth;
        const H = this.maskHeight;
        const xa = Math.max(0, Math.floor(x0 * W - 0.5) - 1);
        const xb = Math.min(W - 1, Math.ceil(x1 * W - 0.5) + 1);
        const ya = Math.max(0, Math.floor(y0 * H - 0.5) - 1);
        const yb = Math.min(H - 1, Math.ceil(y1 * H - 0.5) + 1);
        for (let y = ya; y <= yb; y++) {
          for (let x = xa; x <= xb; x++) {
            const j = this.pixelSample[y * W + x];
            if (j >= 0 && this.cSlot[j] === -1) take(j);
          }
        }
        for (let j = this.art; j < this.n; j++) {
          if (this.cSlot[j] !== -1) continue;
          if (this.su[j] < x0 - 1e-9 || this.su[j] > x1 + 1e-9 || this.sv[j] < y0 - 1e-9 || this.sv[j] > y1 + 1e-9) continue;
          take(j);
        }
      }
    }
    affected.sort((a, b) => a - b);
    this.tally.peakAffected = Math.max(this.tally.peakAffected, affected.length);
    this.tally.samplesRecomputed += affected.length;

    // Where a sample a removal leaves outside every added triangle may still lie: on an unchanged triangle that shares a
    // vertex with a removed one. Computed once, when first needed.
    let around: number[] | null = null;
    const neighbourhood = (): number[] => {
      if (around !== null) return around;
      const corners = new Set<number>();
      for (const s of removed) for (const v of this.slotCorners[s]) corners.add(v);
      around = [];
      for (const s of this.keyToSlot.values()) if (seen[s] && this.slotLive[s] && this.slotCorners[s].some((v) => corners.has(v))) around.push(s);
      around.sort((a, b) => a - b);
      return around;
    };
    const liveAdded = addedSlots.filter((s) => this.slotLive[s]);
    const allLive = moved ? [...this.keyToSlot.values()].filter((s) => seen[s] && this.slotLive[s]).concat(liveAdded).sort((a, b) => a - b) : null;
    for (const j of affected) {
      const old = this.cSlot[j];
      const hits: Hit[] = [];
      if (allLive !== null) {
        for (const s of allLive) {
          const h = this.test(j, s);
          if (h !== null) hits.push(h);
        }
      } else {
        for (const s of liveAdded) {
          const h = this.test(j, s);
          if (h !== null) hits.push(h);
        }
        if (hits.length === 0 && old >= 0 && isRemoved[old]) {
          for (const s of neighbourhood()) {
            const h = this.test(j, s);
            if (h !== null) hits.push(h);
          }
        }
      }
      let carrier: Hit | null;
      try {
        carrier = this.ops.resolveCarriers(this.su[j], this.sv[j], hits, `${this.who}: candidate (working vertex ids)`, (v) => this.mesh.uv[v]);
      } catch (err) {
        if (!this.ops.isMeshError(err)) throw err;
        if (pending.refused === null) pending.refused = `SKINNING_UV_CARRIER_NOT_UNIQUE: ${err.message}`;
        carrier = hits[0];
      }
      pending.log.push({ j, slot: old, b0: this.cBary[j * 3], b1: this.cBary[j * 3 + 1], b2: this.cBary[j * 3 + 2], value: this.value[j] });
      const now = carrier === null ? -1 : carrier.triangle;
      if (old === -1 && now !== -1) this.uncarried--;
      if (old !== -1 && now === -1) this.uncarried++;
      this.cSlot[j] = now;
      if (carrier !== null) {
        this.cBary[j * 3] = carrier.bary[0];
        this.cBary[j * 3 + 1] = carrier.bary[1];
        this.cBary[j * 3 + 2] = carrier.bary[2];
        if (!moved) {
          this.slotSamples[now].push(j);
          if (now < pending.firstAdded) pending.appended.push([now, j]);
        }
      }
      this.setValue(j, this.valueAt(j));
      if (this.plant === 'previous-candidate') pending.rebase.push([j, this.candidateTerms(j)]);
    }
    if (moved) this.rebuildLists();
    if (this.plant === 'lost-maximum') {
      let best = { value: -1, at: -1 };
      for (const j of affected) if (this.value[j] > best.value) best = { value: this.value[j], at: j };
      const recomputed = affected.includes(oldMax.at);
      this.plantMax = recomputed ? best : best.value > this.plantMax.value ? best : this.plantMax;
    } else this.plantMax = this.treeMax();
    return this.reading();
  }

  private checkInserted(v: number, pending: Pending): void {
    this.checked.add(v);
    pending.checked.push(v);
    const shares = this.mesh.weights[v];
    for (const b of shares) {
      if (!Number.isFinite(b.weight) || b.weight < 0) {
        this.broken ??= invalidWeight(`${this.who}: inserted vertex ${v}`, b.bone, b.weight);
      } else if (!this.index.has(b.bone)) {
        this.broken ??= `SKINNING_BONE_NOT_DECLARED: ${this.who}: inserted vertex ${v} binds bone "${b.bone}"; required the reference or a declared envelope bone`;
      }
    }
    const sum = shares.reduce((s, b) => s + b.weight, 0);
    const p = this.mesh.pos[v];
    const u = this.mesh.uv[v];
    const slack: [number, number] = [2 * R6_HALF_STEP * (1 + this.frame.width), 2 * R6_HALF_STEP * (1 + this.frame.height)];
    if (Math.abs(sum - 1) > WEIGHT_SUM_SLACK) {
      this.broken ??= `SKINNING_WEIGHT_SUM: ${this.who}: the vertex the refinement inserted at (${p[0]}, ${p[1]}) has shares summing to ${sum}; required 1 within ${WEIGHT_SUM_SLACK} (half a step of the 6-decimal weight grid)`;
    } else if (Math.abs(p[0] - u[0] * this.frame.width) > slack[0] || Math.abs(p[1] - u[1] * this.frame.height) > slack[1]) {
      this.broken ??= `SKINNING_SETUP_MISMATCH: ${this.who}: the vertex the refinement inserted at (${p[0]}, ${p[1]}) has UV (${u[0]}, ${u[1]}), at (${this.ops.r6(u[0] * this.frame.width)}, ${this.ops.r6(u[1] * this.frame.height)}) through the ${this.frame.width}x${this.frame.height} px frame; required within (${slack[0]}, ${slack[1]}) px per axis`;
    }
  }

  /** The reading of the state as it stands — after a trial, its provisional state. */
  reading(): CarryReading {
    if (this.broken !== null) return { state: 'refused', reason: this.broken };
    if (this.pending !== null && this.pending.refused !== null) return { state: 'refused', reason: this.pending.refused };
    if (this.measured === 0) return { state: 'not-measurable', reason: `${this.who}: no sample is carried by both the source's and the candidate's UV triangles, so there is nothing to bound` };
    const value = this.ops.r6(this.plantMax.value);
    if (!Number.isFinite(value)) return { state: 'refused', reason: nonfiniteResidual(`${this.who} sample ${this.plantMax.at}`, value) };
    return { state: 'measured', value };
  }

  /** Every triangle's sample list read again off the carriers — the fallback's, and its rollback's. */
  private rebuildLists(): void {
    for (let s = 0; s < this.slotSamples.length; s++) this.slotSamples[s] = [];
    for (let j = 0; j < this.n; j++) if (this.cSlot[j] >= 0) this.slotSamples[this.cSlot[j]].push(j);
  }

  /** Keep the pending trial. */
  commit(): void {
    const p = this.pending;
    if (p === null) throw new Error('SkinningCarry: commit with no trial pending');
    for (const s of p.removed) {
      this.keyToSlot.delete(this.slotKey[s]);
      this.slotSamples[s] = [];
    }
    for (let s = p.firstAdded; s < this.slotCorners.length; s++) this.keyToSlot.set(this.slotKey[s], s);
    for (const [j, terms] of p.rebase) {
      if (this.base[j] === null) continue;
      this.base[j] = terms;
      this.setValue(j, this.valueAt(j));
    }
    if (p.rebase.length > 0) this.plantMax = this.treeMax();
    this.pending = null;
    this.tally.commits++;
  }

  /** Undo the pending trial: every carrier, value, list, count and the maximum as they were before it. */
  rollback(): void {
    const p = this.pending;
    if (p === null) throw new Error('SkinningCarry: rollback with no trial pending');
    for (let i = p.appended.length - 1; i >= 0; i--) this.slotSamples[p.appended[i][0]].pop();
    for (let i = p.log.length - 1; i >= 0; i--) {
      const e = p.log[i];
      this.cSlot[e.j] = e.slot;
      this.cBary[e.j * 3] = e.b0;
      this.cBary[e.j * 3 + 1] = e.b1;
      this.cBary[e.j * 3 + 2] = e.b2;
      if (this.plant !== 'no-rollback') this.setValue(e.j, e.value);
    }
    if (this.plant !== 'no-rollback') this.measured = p.measured;
    this.uncarried = p.uncarried;
    const keep = p.firstAdded;
    this.slotCorners.length = keep;
    this.slotKey.length = keep;
    this.slotArea.length = keep;
    this.slotLive.length = keep;
    this.slotBox.length = keep * 4;
    this.slotSamples.length = keep;
    for (const [s, live] of p.liveWas) this.slotLive[s] = live;
    if (p.fallback) this.rebuildLists();
    for (const v of p.checked) this.checked.delete(v);
    this.broken = p.broken;
    if (this.plant !== 'no-rollback') this.plantMax = p.plantMax;
    this.pending = null;
    this.tally.rollbacks++;
  }

  /** Bytes the carried state holds: the typed arrays, the baseline terms, the triangles and their sample lists. */
  memoryBytes(): number {
    const typed = this.su.byteLength + this.sv.byteLength + this.pixelSample.byteLength + this.cSlot.byteLength + this.cBary.byteLength + this.value.byteLength + this.tree.byteLength + this.stamp.byteLength;
    let based = 0;
    for (const b of this.base) if (b !== null) based++;
    const terms = based * 8 * (2 + 3 * this.K);
    let listed = 0;
    for (const s of this.keyToSlot.values()) listed += this.slotSamples[s].length;
    const slots = this.keyToSlot.size * 8 * (3 + 1 + 4) + listed * 8;
    return typed + terms + slots;
  }

  /**
   * The carried state held to the full recompute over `candidate`, the canonical form of the working mesh as it now
   * stands: every sample carried in it by `uvCarriers`, its terms by `termsAt` and its value by `sampleResidual` — the
   * measurement's own path, sample for sample.
   */
  compareWithFull(candidate: SampleMesh): CarryCheck {
    const samples: Array<{ uv: [number, number] }> = [];
    for (let j = 0; j < this.n; j++) samples.push({ uv: [this.su[j], this.sv[j]] });
    const carriers = this.ops.uvCarriers(candidate.uvs, candidate.triangles, samples, `${this.who}: candidate`);
    let sampleDiff = 0;
    let measuredMismatch = 0;
    let fullMax = -1;
    let fullMeasured = 0;
    let fullUncarried = 0;
    let carriedMax = -1;
    for (let j = 0; j < this.n; j++) {
      const c = carriers[j];
      if (c === null) fullUncarried++;
      const r = this.sourceTerms[j];
      const full = r === null || c === null ? -1 : sampleResidual(r, termsAt(candidate, c, this.index), this.eps, this.tau, this.pivot).total;
      if (full >= 0) fullMeasured++;
      fullMax = Math.max(fullMax, full);
      carriedMax = Math.max(carriedMax, this.value[j]);
      if ((full >= 0) !== (this.value[j] >= 0)) measuredMismatch++;
      else if (full >= 0) sampleDiff = Math.max(sampleDiff, Math.abs(full - this.value[j]));
    }
    const reading = this.reading();
    const readMax = reading.state === 'measured' ? this.plantMax.value : -1;
    const equal = measuredMismatch === 0 && sampleDiff <= CARRY_TOLERANCE && fullUncarried === this.uncarried && fullMeasured === this.measured && Math.abs(readMax - fullMax) <= CARRY_TOLERANCE;
    return {
      equal,
      sampleDiff,
      measuredMismatch,
      carried: { max: readMax, measured: this.measured, uncarried: this.uncarried, reading },
      full: { max: fullMax, measured: fullMeasured, uncarried: fullUncarried },
    };
  }
}
