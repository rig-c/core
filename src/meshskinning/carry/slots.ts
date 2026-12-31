import { areaBand, triangleAreas } from '../../areaband.ts';
import { triangleFault } from './admission.ts';
import type { CarriedMesh, CarryTally, Pending, Tri } from './types.ts';

/** A triangle's identity across trials: its corners rotated to start at the smallest id, winding kept. */
function triKey(t: Tri): string {
  const k = t[0] < t[1] ? (t[0] < t[2] ? 0 : 2) : t[1] < t[2] ? 1 : 2;
  return `${t[k]},${t[(k + 1) % 3]},${t[(k + 2) % 3]}`;
}

/** Stable triangle ids and their sample lists. Only a commit changes the key index. */
export class TriangleSlots {
  readonly slotCorners: Array<[number, number, number]> = [];
  readonly slotKey: string[] = [];
  readonly slotArea: number[] = [];
  readonly slotLive: boolean[] = [];
  readonly slotBox: number[] = [];
  readonly slotSamples: number[][] = [];
  private readonly keyToSlot = new Map<string, number>();

  constructor(private readonly mesh: CarriedMesh, triangles: readonly Tri[], flatUv: number[], flatTri: number[]) {
    const areas = triangleAreas(flatUv, flatTri);
    const band = areaBand(areas, flatUv);
    triangles.forEach((t, i) => this.addSlot(t, areas[i], band));
    this.indexFrom(0);
  }

  private indexFrom(first: number): void {
    // At a shared edge or vertex the carrier reader picks the first hit.
    // A later copy must never hide the slot whose samples need to be removed.
    for (let s = first; s < this.slotCorners.length; s++) {
      if (!this.keyToSlot.has(this.slotKey[s])) this.keyToSlot.set(this.slotKey[s], s);
    }
  }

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

  /** Diff by oriented identity. A repeated key must go through carrier resolution
   * again, since two hits in the interior are an overlap even at identical UVs. */
  update(triangles: readonly Tri[], pending: Pending, tally: CarryTally, who: string, check: (v: number) => string | null) {
    const seen = new Uint8Array(this.slotCorners.length);
    const added: Tri[] = [];
    let largest = 0;
    let coordinate = 0;
    const uv = this.mesh.uv;
    for (let i = 0; i < triangles.length; i++) {
      const t = triangles[i];
      const fault = triangleFault(who, i, t, this.mesh.pos.length);
      if (fault) return fault;
      const s = this.keyToSlot.get(triKey(t));
      if (s === undefined) {
        for (const v of t) {
          const reason = check(v);
          if (reason) return reason;
        }
        added.push(t);
      } else if (seen[s]) {
        if (seen[s] === 1) added.push(this.slotCorners[s]);
        seen[s] = 2;
        added.push(t);
      } else {
        seen[s] = 1;
        largest = Math.max(largest, Math.abs(this.slotArea[s]));
      }
      for (let k = 0; k < 3; k++) coordinate = Math.max(coordinate, Math.abs(uv[t[k]][0]), Math.abs(uv[t[k]][1]));
    }
    const addedAreas = added.map((t) => this.uvArea(t));
    for (const a of addedAreas) largest = Math.max(largest, Math.abs(a));
    // areaBand's two bands over the candidate: the relative one and the float32 noise of its UVs.
    const band = Math.max(largest * 1e-6, 4 * coordinate * coordinate * 2 ** -24);
    const removed = pending.removed;
    let moved = false;
    for (const s of this.keyToSlot.values()) {
      if (seen[s] !== 1) removed.push(s);
      else if (Math.abs(this.slotArea[s]) > band !== this.slotLive[s]) moved = true;
    }
    removed.sort((a, b) => a - b);
    tally.trianglesRemoved += removed.length;
    tally.trianglesAdded += added.length;
    const addedSlots = added.map((t, i) => this.addSlot(t, addedAreas[i], band));
    const isRemoved = new Uint8Array(this.slotCorners.length);
    for (const s of removed) isRemoved[s] = 1;

    pending.fallback = moved;
    if (moved) {
      // The bounded fallback: an unchanged triangle crossed the band, so every carrier is searched again.
      tally.fullRecarries++;
      for (let s = 0; s < pending.firstAdded; s++) {
        if (seen[s] !== 1) continue;
        pending.liveWas.push([s, this.slotLive[s]]);
        this.slotLive[s] = Math.abs(this.slotArea[s]) > band;
      }
    }
    const retained = (s: number): boolean => seen[s] === 1 && this.slotLive[s];
    // Where a sample a removal leaves outside every added triangle may still lie: on an unchanged triangle that shares a
    // vertex with a removed one. Computed once, when first needed.
    let around: number[] | null = null;
    const neighbourhood = (): number[] => {
      if (around !== null) return around;
      const corners = new Set<number>();
      for (const s of removed) for (const v of this.slotCorners[s]) corners.add(v);
      around = [];
      for (const s of this.keyToSlot.values()) if (retained(s) && this.slotCorners[s].some((v) => corners.has(v))) around.push(s);
      around.sort((a, b) => a - b);
      return around;
    };
    const liveAdded = addedSlots.filter((s) => this.slotLive[s]);
    const allLive = moved ? [...this.keyToSlot.values()].filter(retained).concat(liveAdded).sort((a, b) => a - b) : null;
    return { isRemoved, neighbourhood, liveAdded, allLive };
  }

  rebuildLists(cSlot: Int32Array): void {
    for (let s = 0; s < this.slotSamples.length; s++) this.slotSamples[s] = [];
    for (let j = 0; j < cSlot.length; j++) if (cSlot[j] >= 0) this.slotSamples[cSlot[j]].push(j);
  }

  commit(p: Pending): void {
    for (const s of p.removed) {
      this.keyToSlot.delete(this.slotKey[s]);
      this.slotSamples[s] = [];
    }
    this.indexFrom(p.firstAdded);
  }

  rollback(p: Pending, cSlot: Int32Array): void {
    for (let i = p.appended.length - 1; i >= 0; i--) this.slotSamples[p.appended[i][0]].pop();
    const keep = p.firstAdded;
    this.slotCorners.length = keep;
    this.slotKey.length = keep;
    this.slotArea.length = keep;
    this.slotLive.length = keep;
    this.slotBox.length = keep * 4;
    this.slotSamples.length = keep;
    for (const [s, live] of p.liveWas) this.slotLive[s] = live;
    if (p.fallback) this.rebuildLists(cSlot);
  }

  memoryBytes(): number {
    let listed = 0;
    for (const s of this.keyToSlot.values()) listed += this.slotSamples[s].length;
    return this.keyToSlot.size * 8 * (3 + 1 + 4) + listed * 8;
  }
}
