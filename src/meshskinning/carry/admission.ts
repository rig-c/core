import { MeshError } from '../../mesh/geometry.ts';
import { checkMeshes, invalidWeight, R6_HALF_STEP, WEIGHT_SUM_SLACK } from '../contract.ts';
import { checkTarget, shown } from '../declaration.ts';
import type { SkinningEnvelope } from '../envelope.ts';
import type { SampleMesh } from '../samples.ts';
import type { CarriedMesh, CarryOps, Tri } from './types.ts';

type Frame = { width: number; height: number };

function bindingShape(who: string, bindings: CarriedMesh['weights'][number]): string | null {
  if (!Array.isArray(bindings)) return `REDUCE_INPUT_MISSING: ${who} has bindings ${shown(bindings)}; required a binding list`;
  for (let i = 0; i < bindings.length; i++) {
    const b = bindings[i];
    if (typeof b?.bone !== 'string') return `REDUCE_INPUT_MISSING: ${who} binding ${i} is ${shown(b)}; required a bone name and weight`;
  }
  return null;
}

export function triangleFault(who: string, i: number, t: Tri, count: number): string | null {
  if (!t || t.length !== 3) return `REDUCE_INPUT_MISSING: ${who} triangle ${i} is ${shown(t)}; required three vertex indices`;
  for (let k = 0; k < 3; k++) {
    const v = t[k];
    if (!Number.isInteger(v) || v < 0 || v >= count) return `REDUCE_INPUT_MISSING: ${who} triangle ${i} corner ${k} is ${v}; required a vertex index into ${count} points`;
  }
  return null;
}

/** Direct carry callers do not necessarily pass through reduction admission.
 * Check structure before interpolation, then use the measurement's binding and setup contract. */
export function prepare(who: string, mesh: CarriedMesh, triangles: readonly Tri[], source: SampleMesh, envelope: SkinningEnvelope, frame: Frame, r6: CarryOps['r6']) {
  checkTarget((code, reason) => { throw new MeshError(`${code}: ${reason}`); }, who, { envelope, maxResidual: null });
  if (source.weights === null) throw new MeshError(`SKINNING_UNWEIGHTED: ${who}: source is unweighted; required a weighted source for the carried residual`);
  if (!Number.isInteger(source.hull) || source.hull < 0 || source.hull > source.points.length) {
    throw new MeshError(`REDUCE_INPUT_MISSING: ${who}: source.hull is ${source.hull}; required a whole number of hull samples within ${source.points.length} vertices`);
  }
  const flatUv: number[] = [];
  for (let v = 0; v < mesh.uv.length; v++) {
    const u = mesh.uv[v];
    if (!u) throw new MeshError(`REDUCE_INPUT_MISSING: ${who}: candidate vertex ${v} has UV ${shown(u)}; required a UV pair`);
    flatUv.push(u[0], u[1]);
  }
  const flatTri: number[] = [];
  for (let i = 0; i < triangles.length; i++) {
    const t = triangles[i];
    const reason = triangleFault(who, i, t, mesh.pos.length);
    if (reason) throw new MeshError(reason);
    flatTri.push(t[0], t[1], t[2]);
  }
  const candidate = { ...source, points: mesh.pos, weights: mesh.weights, triangles: flatTri, uvs: flatUv };
  for (const [label, m] of [['source', source], ['candidate', candidate]] as const) {
    if (m.uvs.length !== 2 * m.points.length) {
      throw new MeshError(`REDUCE_INPUT_MISSING: ${who}: ${label} has ${m.uvs.length} UV coordinates for ${m.points.length} points; required one UV pair per point`);
    }
    for (let v = 0; v < m.points.length; v++) {
      const at = `${who}: ${label} vertex ${v}`;
      if (!m.points[v]) throw new MeshError(`REDUCE_INPUT_MISSING: ${at} is ${shown(m.points[v])}; required a setup point`);
      const reason = bindingShape(at, m.weights![v]);
      if (reason) throw new MeshError(reason);
    }
  }
  for (let i = 0; i < source.triangles.length; i += 3) {
    const t = source.triangles;
    const reason = triangleFault(`${who}: source`, i / 3, [t[i], t[i + 1], t[i + 2]], source.points.length);
    if (reason) throw new MeshError(reason);
  }
  const checked = checkMeshes(who, 'source', source, candidate, envelope, frame, null, r6);
  return { flatUv, flatTri, broken: 'state' in checked ? checked.reason : null };
}

/** Check every new vertex before its UV can change the area band, even on a dead triangle. */
export function insertedFault(who: string, mesh: CarriedMesh, v: number, index: ReadonlyMap<string, number>, frame: Frame, r6: CarryOps['r6']): string | null {
  const at = `${who}: inserted vertex ${v}`;
  const p = mesh.pos[v];
  const u = mesh.uv[v];
  if (!p || !u) return `REDUCE_INPUT_MISSING: ${at} has position ${shown(p)} and UV ${shown(u)}; required both pairs`;
  const shares = mesh.weights[v];
  const fault = bindingShape(at, shares);
  if (fault) return fault;
  for (const b of shares) {
    if (!Number.isFinite(b.weight) || b.weight < 0) return invalidWeight(at, b.bone, b.weight);
    if (!index.has(b.bone)) return `SKINNING_BONE_NOT_DECLARED: ${at} binds bone "${b.bone}"; required the reference or a declared envelope bone`;
  }
  const sum = shares.reduce((s, b) => s + b.weight, 0);
  const slack = [2 * R6_HALF_STEP * (1 + frame.width), 2 * R6_HALF_STEP * (1 + frame.height)];
  if (Math.abs(sum - 1) > WEIGHT_SUM_SLACK) {
    return `SKINNING_WEIGHT_SUM: ${who}: the vertex the refinement inserted at (${p[0]}, ${p[1]}) has shares summing to ${sum}; required 1 within ${WEIGHT_SUM_SLACK} (half a step of the 6-decimal weight grid)`;
  }
  if (!(Math.abs(p[0] - u[0] * frame.width) <= slack[0] && Math.abs(p[1] - u[1] * frame.height) <= slack[1])) {
    return `SKINNING_SETUP_MISMATCH: ${who}: the vertex the refinement inserted at (${p[0]}, ${p[1]}) has UV (${u[0]}, ${u[1]}), at (${r6(u[0] * frame.width)}, ${r6(u[1] * frame.height)}) through the ${frame.width}x${frame.height} px frame; required within (${slack[0]}, ${slack[1]}) px per axis`;
  }
  return null;
}
