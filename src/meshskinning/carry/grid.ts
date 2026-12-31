import type { SkinningSample } from '../samples.ts';
import type { TriangleSlots } from './slots.ts';
import type { CarriedMesh, CarryOps, CarryPlant, CarryTally, Hit, Pending } from './types.ts';

type Changes = Exclude<ReturnType<TriangleSlots['update']>, string>;

/** Pixel centres have a direct grid lookup. The remaining samples are hull UVs. */
export class SampleGrid {
  private readonly n: number;
  private readonly su: Float64Array;
  private readonly sv: Float64Array;
  private readonly pixelSample: Int32Array;
  private readonly stamp: Int32Array;
  private stampAt = 0;

  constructor(samples: SkinningSample[], private readonly art: number, private readonly maskWidth: number, private readonly maskHeight: number) {
    this.n = samples.length;
    this.su = new Float64Array(this.n);
    this.sv = new Float64Array(this.n);
    this.pixelSample = new Int32Array(maskWidth * maskHeight).fill(-1);
    samples.forEach((s, j) => {
      this.su[j] = s.uv[0];
      this.sv[j] = s.uv[1];
      if (s.pixel !== null) this.pixelSample[s.pixel[1] * maskWidth + s.pixel[0]] = j;
    });
    this.stamp = new Int32Array(this.n);
  }

  samples(): Array<{ uv: [number, number] }> {
    const samples: Array<{ uv: [number, number] }> = [];
    for (let j = 0; j < this.n; j++) samples.push({ uv: [this.su[j], this.sv[j]] });
    return samples;
  }

  memoryBytes(): number {
    return this.su.byteLength + this.sv.byteLength + this.pixelSample.byteLength + this.stamp.byteLength;
  }

  affected(slots: TriangleSlots, changes: Changes, pending: Pending, cSlot: Int32Array, plant: CarryPlant | null): number[] {
    const affected: number[] = [];
    this.stampAt++;
    const take = (j: number): void => {
      if (this.stamp[j] === this.stampAt) return;
      this.stamp[j] = this.stampAt;
      affected.push(j);
    };
    if (pending.fallback) {
      for (let j = 0; j < this.n; j++) take(j);
    } else {
      if (plant !== 'stale-carrier') for (const s of pending.removed) for (const j of slots.slotSamples[s]) take(j);
      for (const s of changes.liveAdded) {
        const [x0, y0, x1, y1] = [slots.slotBox[s * 4], slots.slotBox[s * 4 + 1], slots.slotBox[s * 4 + 2], slots.slotBox[s * 4 + 3]];
        const W = this.maskWidth;
        const H = this.maskHeight;
        const xa = Math.max(0, Math.floor(x0 * W - 0.5) - 1);
        const xb = Math.min(W - 1, Math.ceil(x1 * W - 0.5) + 1);
        const ya = Math.max(0, Math.floor(y0 * H - 0.5) - 1);
        const yb = Math.min(H - 1, Math.ceil(y1 * H - 0.5) + 1);
        for (let y = ya; y <= yb; y++) {
          for (let x = xa; x <= xb; x++) {
            const j = this.pixelSample[y * W + x];
            if (j >= 0 && cSlot[j] === -1) take(j);
          }
        }
        for (let j = this.art; j < this.n; j++) {
          if (cSlot[j] !== -1) continue;
          if (this.su[j] < x0 - 1e-9 || this.su[j] > x1 + 1e-9 || this.sv[j] < y0 - 1e-9 || this.sv[j] > y1 + 1e-9) continue;
          take(j);
        }
      }
    }
    affected.sort((a, b) => a - b);
    return affected;
  }

  /** Build the per-trial search once. Neighbours are only needed after a miss. */
  search(ops: CarryOps, who: string, slots: TriangleSlots, changes: Changes, pending: Pending, tally: CarryTally, uv: CarriedMesh['uv']) {
    const { isRemoved, neighbourhood, liveAdded, allLive } = changes;
    const test = (j: number, s: number): Hit | null => {
      tally.containmentTests++;
      const c = slots.slotCorners[s];
      const box = slots.slotBox;
      return ops.carrierIn(this.su[j], this.sv[j], box[s * 4], box[s * 4 + 1], box[s * 4 + 2], box[s * 4 + 3],
        c[0], c[1], c[2], (v) => uv[v][0], (v) => uv[v][1], s);
    };
    return (j: number, old: number): Hit | null => {
      const hits: Hit[] = [];
      for (const s of allLive ?? liveAdded) {
        const h = test(j, s);
        if (h !== null) hits.push(h);
      }
      if (allLive === null && hits.length === 0 && old >= 0 && isRemoved[old]) {
        for (const s of neighbourhood()) {
          const h = test(j, s);
          if (h !== null) hits.push(h);
        }
      }
      try {
        return ops.resolveCarriers(this.su[j], this.sv[j], hits, `${who}: candidate (working vertex ids)`, (v) => uv[v]);
      } catch (err) {
        if (!ops.isMeshError(err)) throw err;
        if (pending.refused === null) pending.refused = `SKINNING_UV_CARRIER_NOT_UNIQUE: ${err.message}`;
        return null; // No unique carrier. The trial reports the refusal above.
      }
    };
  }
}
