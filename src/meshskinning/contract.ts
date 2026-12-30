import { hypot2 } from '../numeric.ts';
import type { SkinningEnvelope } from './envelope.ts';
import type { SampleMesh, SkinningPlant, SkinningSample } from './samples.ts';

/** Half a step of the 6-decimal weight grid the bindings are written on (§6, P19): a vertex's shares further from 1 are not closed. */
export const WEIGHT_SUM_SLACK = 5e-7;

/** One `r6` half-step, of a point or of a UV (its error carried through the frame is that times the frame's size). */
export const R6_HALF_STEP = 5e-7;

export function invalidWeight(who: string, bone: string, weight: number): string {
  return `SKINNING_WEIGHT_INVALID: ${who} binds bone "${bone}" with weight ${weight}; required a finite share, 0 or more`;
}

export function nonfiniteResidual(who: string, value: number): string {
  return `SKINNING_RESIDUAL_NONFINITE: ${who} has residual ${value}; required a finite bound in drawing px on the r6 grid`;
}

/** What the measurement's contract checks leave the value to be read over: the samples, and the contract's own figures. */
export interface SkinningContract {
  samples: SkinningSample[];
  art: number;
  who: string;
  slack: [number, number];
  vertexGap: number;
  weightSumGap: number;
}

/** Bone coverage, share closure and the setup map are common to measurement and reduction admission. */
export function checkMeshes(
  who: string,
  id: string,
  source: SampleMesh,
  candidate: SampleMesh,
  envelope: SkinningEnvelope,
  frame: { width: number; height: number },
  plant: SkinningPlant | null,
  r6: (n: number) => number,
): Pick<SkinningContract, 'slack' | 'vertexGap' | 'weightSumGap'> | { state: 'refused' | 'not-measurable'; reason: string } {
  const out = (state: 'refused' | 'not-measurable', reason: string) => ({ state, reason });
  // Which bones bind, and that the envelope declares every one of them.
  if (source.weights === null || candidate.weights === null) {
    if (source.weights === null && candidate.weights === null) {
      return out('not-measurable', `${who}: neither the source "${id}" nor the candidate is weighted, so no vertex has a binding to compare — an unweighted mesh follows its slot's bone, which no envelope entry describes`);
    }
    return out('refused', `SKINNING_UNWEIGHTED: ${who}: the ${source.weights === null ? `source "${id}"` : 'candidate'} is unweighted and the ${source.weights === null ? 'candidate' : 'source'} is weighted; required both weighted — the residual compares two bindings of one attachment`);
  }
  const declared = new Set(envelope.bones.map((b) => b.bone));
  const bound = new Set<string>();
  for (const [label, mesh] of [[`source "${id}"`, source], ['candidate', candidate]] as const) {
    if (mesh.uvs.length !== 2 * mesh.points.length || mesh.weights!.length !== mesh.points.length) {
      return out('refused', `REDUCE_INPUT_MISSING: ${who}: ${label} has ${mesh.uvs.length} UV coordinates and ${mesh.weights!.length} binding lists for ${mesh.points.length} vertices; required one UV pair and one binding list per vertex`);
    }
    for (let v = 0; v < mesh.weights!.length; v++) {
      for (const b of mesh.weights![v]) {
        if (!Number.isFinite(b.weight) || b.weight < 0) {
          return out('refused', invalidWeight(`${who}: ${label} vertex ${v}`, b.bone, b.weight));
        }
        if (label !== 'candidate') bound.add(b.bone);
        if (b.bone === envelope.reference || declared.has(b.bone) || plant === 'undeclared-bone-ignored') continue;
        return out(
          'refused',
          `SKINNING_BONE_NOT_DECLARED: ${who}: ${label} vertex ${v} binds bone "${b.bone}", which skinning.envelope neither declares nor names as its reference "${envelope.reference}"; required an envelope entry for every bone either mesh binds — an undeclared bone's motion is unbounded`,
        );
      }
    }
  }
  if (plant !== 'unknown-bone-accepted') {
    const i = envelope.bones.findIndex((b) => !bound.has(b.bone));
    if (i >= 0) {
      return out(
        'refused',
        `SKINNING_BONE_UNKNOWN: ${who}: skinning.envelope.bones[${i}] declares bone "${envelope.bones[i].bone}", which no vertex of the source "${id}" binds; required envelope bones the source binds — the source binds ${[...bound].sort().map((b) => `"${b}"`).join(', ')}`,
      );
    }
  }

  // The shares: each vertex's sum is 1 on the weight grid, or the reference bone's motion would enter the difference.
  let weightSumGap = 0;
  for (const [label, mesh] of [[`source "${id}"`, source], ['candidate', candidate]] as const) {
    for (let v = 0; v < mesh.weights!.length; v++) {
      const sum = mesh.weights![v].reduce((s, b) => s + b.weight, 0);
      const gap = Math.abs(sum - 1);
      weightSumGap = Math.max(weightSumGap, gap);
      if (gap > WEIGHT_SUM_SLACK) {
        return out(
          'refused',
          `SKINNING_WEIGHT_SUM: ${who}: ${label} vertex ${v}'s shares sum to ${sum}; required 1 within ${WEIGHT_SUM_SLACK} (half a step of the 6-decimal weight grid) — a deficit moves the vertex with the reference bone's own motion, which the envelope does not bound`,
        );
      }
    }
  }

  // The setup positions: every vertex of either mesh at its UV carried through the frame, so one UV is one setup point.
  const slack: [number, number] = [2 * R6_HALF_STEP * (1 + frame.width), 2 * R6_HALF_STEP * (1 + frame.height)];
  let vertexGap = 0;
  for (const [label, mesh] of [[`source "${id}"`, source], ['candidate', candidate]] as const) {
    for (let v = 0; v < mesh.points.length; v++) {
      const dx = Math.abs(mesh.points[v][0] - mesh.uvs[v * 2] * frame.width);
      const dy = Math.abs(mesh.points[v][1] - mesh.uvs[v * 2 + 1] * frame.height);
      vertexGap = Math.max(vertexGap, hypot2(dx, dy));
      if (!(dx <= slack[0] && dy <= slack[1]) && plant !== 'setup-unchecked') {
        return out(
          'refused',
          `SKINNING_SETUP_MISMATCH: ${who}: ${label} vertex ${v} is at (${mesh.points[v][0]}, ${mesh.points[v][1]}) and its UV (${mesh.uvs[v * 2]}, ${mesh.uvs[v * 2 + 1]}) carried through the ${frame.width}x${frame.height} px frame is at (${r6(mesh.uvs[v * 2] * frame.width)}, ${r6(mesh.uvs[v * 2 + 1] * frame.height)}); required within (${slack[0]}, ${slack[1]}) px per axis (two r6 half-steps, of the point and of the UV) — both meshes have to place one UV at one setup position`,
        );
      }
    }
  }

  return { slack, vertexGap, weightSumGap };
}
