import { nonfiniteResidual } from '../contract.ts';
import type { Pt, SkinningEnvelope } from '../envelope.ts';
import { envelopeTerms, sampleResidual, termsAt, type SampleMesh, type SampleTerms } from '../samples.ts';
import { CARRY_TOLERANCE, type CarryCheck, type CarryPlant, type CarryReading, type Hit, type Pending } from './types.ts';

/** The permanent source terms, current candidate values, and the maximum by sample id. */
export class Residuals {
  readonly index: Map<string, number>;
  private readonly eps: number[];
  private readonly tau: number[];
  private readonly pivot: Pt[];
  /** The source's terms per sample, or null where the source does not carry the sample — fixed for the call. */
  private readonly sourceTerms: ReadonlyArray<SampleTerms | null>;
  /** What each sample is measured against: the source's terms (only the `previous-candidate` plant moves it). */
  private readonly base: Array<SampleTerms | null>;
  readonly value: Float64Array;
  private readonly size: number;
  private readonly tree: Int32Array;
  measured = 0;
  broken: string | null = null;
  plantMax = { value: -1, at: -1 };

  constructor(private readonly who: string, envelope: SkinningEnvelope, source: SampleMesh, sourceCarriers: Array<Hit | null>) {
    const terms = envelopeTerms(envelope);
    this.index = terms.index;
    this.eps = terms.eps;
    this.tau = terms.tau;
    this.pivot = terms.pivot;
    this.sourceTerms = sourceCarriers.map((c) => (c === null ? null : termsAt(source, c, this.index)));
    this.base = [...this.sourceTerms];
    const n = sourceCarriers.length;
    this.value = new Float64Array(n).fill(-1);
    let size = 1;
    while (size < Math.max(1, n)) size *= 2;
    this.size = size;
    this.tree = new Int32Array(2 * size).fill(-1);
  }

  /** Reuse identity terms, but still evaluate the bound: a finite lever input
   * can overflow before multiplication by a zero weight difference. */
  evaluate(j: number, candidate: SampleTerms | null): void {
    const r = this.base[j];
    this.setValue(j, r === null || candidate === null ? -1 : sampleResidual(r, candidate, this.eps, this.tau, this.pivot).total);
  }

  identity(j: number): void {
    this.evaluate(j, this.base[j]);
  }

  private better(a: number, b: number): number {
    if (a < 0) return b;
    if (b < 0) return a;
    return this.value[b] > this.value[a] ? b : a;
  }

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

  treeMax(): { value: number; at: number } {
    const at = this.tree[1];
    return at < 0 ? { value: -1, at: -1 } : { value: this.value[at], at };
  }

  finish(plant: CarryPlant | null, affected: number[], oldMax: { value: number; at: number }): void {
    if (plant === 'lost-maximum') {
      let best = { value: -1, at: -1 };
      for (const j of affected) if (this.value[j] > best.value) best = { value: this.value[j], at: j };
      const recomputed = affected.includes(oldMax.at);
      this.plantMax = recomputed ? best : best.value > this.plantMax.value ? best : this.plantMax;
    } else this.plantMax = this.treeMax();
  }

  commit(p: Pending): void {
    for (const [j, terms] of p.rebase) {
      if (this.base[j] === null) continue;
      this.base[j] = terms;
      this.identity(j);
    }
    if (p.rebase.length > 0) this.plantMax = this.treeMax();
  }

  rollback(p: Pending, plant: CarryPlant | null): void {
    this.broken = p.broken;
    if (plant === 'no-rollback') return;
    for (let i = p.log.length - 1; i >= 0; i--) this.setValue(p.log[i].j, p.log[i].value);
    this.measured = p.measured;
    this.plantMax = p.plantMax;
  }

  memoryBytes(): number {
    let based = 0;
    for (const b of this.base) if (b !== null) based++;
    const terms = based * 8 * (2 + 3 * this.eps.length);
    return this.value.byteLength + this.tree.byteLength + terms;
  }

  /**
   * The carried state held to the full recompute over `candidate`, the canonical form of the working mesh as it now
   * stands: every sample carried in it by `uvCarriers`, its terms by `termsAt` and its value by `sampleResidual` — the
   * measurement's own path, sample for sample.
   */
  compareWithFull(candidate: SampleMesh, carriers: Array<Hit | null>, reading: CarryReading, uncarried: number): CarryCheck {
    let sampleDiff = 0;
    let measuredMismatch = 0;
    let fullMax = -1;
    let fullMeasured = 0;
    let fullUncarried = 0;
    for (let j = 0; j < this.value.length; j++) {
      const c = carriers[j];
      if (c === null) fullUncarried++;
      const r = this.sourceTerms[j];
      const full = r === null || c === null ? -1 : sampleResidual(r, termsAt(candidate, c, this.index), this.eps, this.tau, this.pivot).total;
      if (full >= 0) fullMeasured++;
      fullMax = Math.max(fullMax, full);
      if ((full >= 0) !== (this.value[j] >= 0)) measuredMismatch++;
      else if (full >= 0) sampleDiff = Math.max(sampleDiff, Math.abs(full - this.value[j]));
    }
    const readMax = reading.state === 'measured' ? this.plantMax.value : -1;
    const equal = measuredMismatch === 0 && sampleDiff <= CARRY_TOLERANCE && fullUncarried === uncarried && fullMeasured === this.measured && Math.abs(readMax - fullMax) <= CARRY_TOLERANCE;
    return {
      equal,
      sampleDiff,
      measuredMismatch,
      carried: { max: readMax, measured: this.measured, uncarried, reading },
      full: { max: fullMax, measured: fullMeasured, uncarried: fullUncarried },
    };
  }
}
