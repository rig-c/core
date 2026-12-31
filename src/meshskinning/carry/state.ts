import { MeshError } from '../../mesh/geometry.ts';
import { nonfiniteResidual } from '../contract.ts';
import type { SkinningEnvelope } from '../envelope.ts';
import { skinningSamplesOf, termsAt, type SampleMesh, type SampleTerms } from '../samples.ts';
import { insertedFault, prepare } from './admission.ts';
import { SampleGrid } from './grid.ts';
import { Residuals } from './residual.ts';
import { TriangleSlots } from './slots.ts';
import type { CarriedMesh, CarryCheck, CarryOps, CarryPlant, CarryReading, CarryTally, Pending, Tri } from './types.ts';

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
  private readonly grid: SampleGrid;
  private readonly slots: TriangleSlots;
  private readonly residual: Residuals;
  private readonly cSlot: Int32Array;
  private readonly cBary: Float64Array;
  private uncarried = 0;
  private readonly checked = new Set<number>();
  private pending: Pending | null = null;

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
    if (!Number.isInteger(maskWidth) || !Number.isInteger(maskHeight) || maskWidth < 0 || maskHeight < 0 || artBits.length !== maskWidth * maskHeight) {
      throw new MeshError(`REDUCE_MASK_SIZE: ${who}: artBits has ${artBits.length} entries for ${maskWidth}x${maskHeight}; required whole nonnegative dimensions and one entry per pixel`);
    }
    const { flatUv, flatTri, broken } = prepare(who, mesh, triangles, source, envelope, frame, ops.r6);
    const { samples, art } = skinningSamplesOf(artBits, maskWidth, maskHeight, source);
    this.grid = new SampleGrid(samples, art, maskWidth, maskHeight);
    this.slots = new TriangleSlots(mesh, triangles, flatUv, flatTri);
    // The source's carriers and terms, once: the measurement's own `uvCarriers` and `termsAt`.
    const sourceCarriers = this.ops.uvCarriers(source.uvs, source.triangles, samples, `${who}: source`);
    this.residual = new Residuals(who, envelope, source, sourceCarriers);
    this.residual.broken = broken;
    this.cSlot = new Int32Array(samples.length).fill(-1);
    this.cBary = new Float64Array(samples.length * 3);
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
      this.slots.slotSamples[c.triangle].push(j);
      if (identical) this.residual.identity(j);
      else this.residual.evaluate(j, this.candidateTerms(j));
    });
    this.residual.plantMax = this.residual.treeMax();
  }

  private candidateTerms(j: number): SampleTerms | null {
    const s = this.cSlot[j];
    if (s < 0) return null;
    return termsAt({ points: this.mesh.pos, weights: this.mesh.weights }, { corners: this.slots.slotCorners[s], bary: [this.cBary[j * 3], this.cBary[j * 3 + 1], this.cBary[j * 3 + 2]] }, this.residual.index);
  }

  /**
   * The working triangles after a proposed operation, carried provisionally: the reading of the mesh they make. Ends
   * in exactly one `commit` or `rollback`.
   */
  trial(triangles: ReadonlyArray<Tri>): CarryReading {
    if (this.pending !== null) throw new Error('SkinningCarry: a trial was begun while another was pending');
    this.tally.trials++;
    const pending: Pending = {
      removed: [],
      firstAdded: this.slots.slotCorners.length,
      log: [],
      appended: [],
      measured: this.residual.measured,
      uncarried: this.uncarried,
      refused: null,
      broken: this.residual.broken,
      plantMax: { ...this.residual.plantMax },
      rebase: [],
      checked: [],
      fallback: false,
      liveWas: [],
    };
    this.pending = pending;
    const changes = this.slots.update(triangles, pending, this.tally, this.who, (v) => {
      if (v < this.nSource || this.checked.has(v)) return null;
      this.checked.add(v);
      pending.checked.push(v);
      return insertedFault(this.who, this.mesh, v, this.residual.index, this.frame, this.ops.r6);
    });
    if (typeof changes === 'string') {
      this.residual.broken ??= changes;
      return this.reading();
    }

    const oldMax = this.residual.treeMax();
    const affected = this.grid.affected(this.slots, changes, pending, this.cSlot, this.plant);
    this.tally.peakAffected = Math.max(this.tally.peakAffected, affected.length);
    this.tally.samplesRecomputed += affected.length;
    const search = this.grid.search(this.ops, this.who, this.slots, changes, pending, this.tally, this.mesh.uv);
    for (const j of affected) {
      const old = this.cSlot[j];
      const carrier = search(j, old);
      pending.log.push({ j, slot: old, b0: this.cBary[j * 3], b1: this.cBary[j * 3 + 1], b2: this.cBary[j * 3 + 2], value: this.residual.value[j] });
      const now = carrier === null ? -1 : carrier.triangle;
      if (old === -1 && now !== -1) this.uncarried--;
      if (old !== -1 && now === -1) this.uncarried++;
      this.cSlot[j] = now;
      if (carrier !== null) {
        this.cBary[j * 3] = carrier.bary[0];
        this.cBary[j * 3 + 1] = carrier.bary[1];
        this.cBary[j * 3 + 2] = carrier.bary[2];
        if (!pending.fallback) {
          this.slots.slotSamples[now].push(j);
          if (now < pending.firstAdded) pending.appended.push([now, j]);
        }
      }
      const terms = this.candidateTerms(j);
      this.residual.evaluate(j, terms);
      if (this.plant === 'previous-candidate') pending.rebase.push([j, terms]);
    }
    if (pending.fallback) this.slots.rebuildLists(this.cSlot);
    this.residual.finish(this.plant, affected, oldMax);
    return this.reading();
  }

  /** The reading of the state as it stands — after a trial, its provisional state. */
  reading(): CarryReading {
    if (this.residual.broken !== null) return { state: 'refused', reason: this.residual.broken };
    if (this.pending !== null && this.pending.refused !== null) return { state: 'refused', reason: this.pending.refused };
    if (this.residual.measured === 0) return { state: 'not-measurable', reason: `${this.who}: no sample is carried by both the source's and the candidate's UV triangles, so there is nothing to bound` };
    const value = this.ops.r6(this.residual.plantMax.value);
    if (!Number.isFinite(value)) return { state: 'refused', reason: nonfiniteResidual(`${this.who} sample ${this.residual.plantMax.at}`, value) };
    return { state: 'measured', value };
  }

  /** Keep the pending trial. */
  commit(): void {
    const p = this.pending;
    if (p === null) throw new Error('SkinningCarry: commit with no trial pending');
    // Refinement follows the mesh unconditionally. A committed overlap must
    // still refuse the next reading, even after the trial log has gone away.
    this.residual.broken ??= p.refused;
    this.slots.commit(p);
    this.residual.commit(p);
    this.pending = null;
    this.tally.commits++;
  }

  /** Undo the pending trial: every carrier, value, list, count and the maximum as they were before it. */
  rollback(): void {
    const p = this.pending;
    if (p === null) throw new Error('SkinningCarry: rollback with no trial pending');
    for (let i = p.log.length - 1; i >= 0; i--) {
      const e = p.log[i];
      this.cSlot[e.j] = e.slot;
      this.cBary[e.j * 3] = e.b0;
      this.cBary[e.j * 3 + 1] = e.b1;
      this.cBary[e.j * 3 + 2] = e.b2;
    }
    this.uncarried = p.uncarried;
    this.slots.rollback(p, this.cSlot);
    this.residual.rollback(p, this.plant);
    for (const v of p.checked) this.checked.delete(v);
    this.pending = null;
    this.tally.rollbacks++;
  }

  /** Bytes the carried state holds: the typed arrays, the baseline terms, the triangles and their sample lists. */
  memoryBytes(): number {
    return this.grid.memoryBytes() + this.cSlot.byteLength + this.cBary.byteLength + this.residual.memoryBytes() + this.slots.memoryBytes();
  }

  compareWithFull(candidate: SampleMesh): CarryCheck {
    const carriers = this.ops.uvCarriers(candidate.uvs, candidate.triangles, this.grid.samples(), `${this.who}: candidate`);
    return this.residual.compareWithFull(candidate, carriers, this.reading(), this.uncarried);
  }
}
