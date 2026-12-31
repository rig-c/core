import type { MotionDeformKey, MotionDeformTrack, MotionSpec } from '../types.ts';
import { SplitError, type SplitPlant } from './contract.ts';
import { finiteRun, type Source } from './input.ts';

export function splitDeform(motion: MotionSpec, source: Source, names: string[], orders: number[][], pieceOf: number[], plant: SplitPlant) {
  const { weights, vertexCount, pieces, at, skinName, slotName, placeholder } = source;
  // --- the deform array's layout: influences per vertex, and where each vertex starts --------------------------
  const influences = (v: number): number => (weights === undefined ? 1 : weights[v].length);
  const base: number[] = [];
  let length = 0;
  for (let v = 0; v < vertexCount; v++) {
    base.push(length);
    length += 2 * influences(v);
  }
  const positionOf = new Array<number>(vertexCount).fill(-1);
  const pieceBase: number[][] = [];
  const pieceLength: number[] = [];
  orders.forEach((order) => {
    let at2 = 0;
    const bases: number[] = [];
    order.forEach((v, j) => {
      positionOf[v] = j;
      bases.push(at2);
      at2 += 2 * influences(v);
    });
    pieceBase.push(bases);
    pieceLength.push(at2);
  });
  /** The vertex that owns original deform index `x`. */
  const ownerOf: number[] = [];
  for (let v = 0; v < vertexCount; v++) for (let k = 0; k < 2 * influences(v); k++) ownerOf.push(v);

  // --- the deform keys -----------------------------------------------------------------------------------------
  const splitKey = (key: MotionDeformKey, animation: string, i: number): MotionDeformKey[] => {
    const timing = (k: MotionDeformKey): MotionDeformKey => ({ t: k.t, ...(k.ease === undefined ? {} : { ease: k.ease }), ...(k.curve === undefined ? {} : { curve: k.curve }) });
    if (plant.deformUnrenumbered === true) {
      return pieces.map((_piece, p) => {
        const copy = structuredClone(key);
        if (copy.vertices === undefined || copy.vertices === null || copy.fromVertex !== undefined) return copy;
        const from = copy.offset ?? 0;
        if (from >= pieceLength[p]) return timing(key);
        copy.vertices = copy.vertices.slice(0, pieceLength[p] - from);
        return copy;
      });
    }
    const run = key.vertices;
    const where = `animation "${animation}" deform key ${i} (t=${key.t})`;
    if (key.offset !== undefined && key.fromVertex !== undefined) {
      throw new SplitError(`${where}: both "offset" ${key.offset} and "fromVertex" ${key.fromVertex} are set; state only one start`, 1);
    }
    if (run === undefined || run === null) {
      if (key.offset !== undefined || key.fromVertex !== undefined) {
        throw new SplitError(`${where}: start ${key.offset ?? key.fromVertex} without vertices; omit the start on a setup key`, 1);
      }
      return pieces.map(() => timing(key));
    }
    finiteRun(run, `${where}: vertices`);
    if (run.length === 0) throw new SplitError(`${where}: vertices is empty; omit it for setup or provide a non-empty run`, 1);
    if (key.offset !== undefined && !Number.isInteger(key.offset)) {
      throw new SplitError(`${where}: "offset" ${key.offset} must be an integer deform index`, 1);
    }
    let start = key.offset ?? 0;
    if (key.fromVertex !== undefined) {
      const fv = key.fromVertex;
      if (!Number.isInteger(fv) || fv < 0 || fv >= vertexCount) throw new SplitError(`animation "${animation}" deform key ${i} (t=${key.t}): "fromVertex" ${fv} is not a vertex of ${at} (0..${vertexCount - 1})`, 1);
      start = base[fv];
      if (weights !== undefined) {
        for (let x = start; x < start + run.length && x < length; x++) {
          if (influences(ownerOf[x]) > 1) {
            throw new SplitError(
              `animation "${animation}" deform key ${i} (t=${key.t}): "fromVertex" counts VERTICES, and this attachment is weighted — vertex ${ownerOf[x]} has ${influences(ownerOf[x])} of them; the compiler refuses this key, so the split does too`,
              1,
            );
          }
        }
      }
    }
    if (start < 0 || start + run.length > length) {
      throw new SplitError(`animation "${animation}" deform key ${i} (t=${key.t}): the run starts at deform index ${start} and is ${run.length} long, which ends at ${start + run.length}; ${at}'s deform array is ${length} long`, 1);
    }
    const runs = pieces.map(() => new Map<number, number>());
    run.forEach((value, k) => {
      const x = start + k;
      const v = ownerOf[x];
      const p = pieceOf[v];
      if (p < 0) return; // a dropped vertex: no triangle draws it in either rig
      runs[p].set(pieceBase[p][positionOf[v]] + (x - base[v]), value);
    });
    return runs.map((entries) => {
      if (entries.size === 0) return timing(key);
      const indices = [...entries.keys()];
      const lo = Math.min(...indices);
      const hi = Math.max(...indices);
      // A gap is an index the original run did not cover, and the parser left it at zero there too.
      const vertices = Array.from({ length: hi - lo + 1 }, (_v, k) => entries.get(lo + k) ?? 0);
      return { t: key.t, offset: lo, vertices, ...(key.ease === undefined ? {} : { ease: key.ease }), ...(key.curve === undefined ? {} : { curve: key.curve }) };
    });
  };
  const deformLines: string[] = [];
  for (const [animation, anim] of Object.entries(motion.animations)) {
    if (anim.deform === undefined) continue;
    const next: MotionDeformTrack[] = [];
    for (const track of anim.deform) {
      if ((track.skin ?? 'default') !== skinName || track.slot !== slotName || track.attachment !== placeholder) {
        next.push(track);
        continue;
      }
      const perKey = track.keys.map((key, i) => splitKey(key, animation, i));
      names.forEach((name, p) => next.push({ ...track, slot: name, keys: perKey.map((keys) => keys[p]) }));
      const moving = names.map((_n, p) => perKey.filter((keys) => keys[p].vertices !== undefined).length);
      deformLines.push(`deform   animation "${animation}": ${track.keys.length} key(s) re-sliced into ${names.length} timelines — ${names.map((n, p) => `"${n}" ${moving[p]} with a run`).join(', ')}`);
    }
    anim.deform = next;
  }
  return deformLines;
}
