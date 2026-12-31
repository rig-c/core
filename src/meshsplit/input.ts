import { splitRigSkin, type RigMeshAttachment, type RigMeshBinding, type RigSpec } from '../rig.ts';
import { isRecord, own, quoteList, SplitError, type SplitRequest } from './contract.ts';
import { partition } from './topology.ts';

export function readSource(rig: RigSpec, request: SplitRequest) {
  const skinName = request.skin ?? 'default';
  const slotName = request.slot;
  const where = (placeholder: string): string => `skin "${skinName}" slot "${slotName}" attachment "${placeholder}"`;

  // --- what the invocation names ----------------------------------------------------------------------------
  const slotNames: string[] = [];
  const declared = new Set<string>();
  for (const [i, slot] of rig.slots.entries()) {
    const name = slot?.name;
    if (typeof name !== 'string' || name.length === 0) {
      throw new SplitError(`slots[${i}].name is ${JSON.stringify(name)}; every slot needs a non-empty name`, 1);
    }
    if (declared.has(name)) throw new SplitError(`slots[${i}].name repeats "${name}"; slot names must be unique`, 1);
    declared.add(name);
    slotNames.push(name);
  }
  const slotIndex = slotNames.indexOf(slotName);
  if (slotIndex < 0) throw new SplitError(`the rig spec declares no slot "${slotName}"; it declares ${quoteList(slotNames)}`, 2);
  const skins = rig.skins ?? {};
  const skin = own(skins, skinName);
  if (skin === undefined) throw new SplitError(`the rig spec declares no skin "${skinName}"; it declares ${quoteList(Object.keys(skins))}`, 2);
  const attachments = splitRigSkin(skin, `skin "${skinName}"`).attachments;
  const filled = own(attachments, slotName);
  if (filled === undefined) {
    const fillers = Object.keys(skins).filter((name) => own(splitRigSkin(skins[name], `skin "${name}"`).attachments, slotName) !== undefined);
    throw new SplitError(`skin "${skinName}" fills nothing in slot "${slotName}"; the skins that fill it: ${quoteList(fillers)}`, 2);
  }
  // Any mesh, generated ones included, so that the one mesh a slot holds is named — and refused for its generator by
  // name below — rather than reported missing.
  const isMesh = (att: unknown): boolean => isRecord(att) && att.type === 'mesh';
  let placeholder = request.attachment;
  if (placeholder === undefined) {
    const meshes = Object.keys(filled).filter((p) => isMesh(filled[p]));
    if (meshes.length !== 1) {
      throw new SplitError(
        `slot "${slotName}" in skin "${skinName}" holds ${meshes.length} mesh(es) (${quoteList(meshes)}) among ${quoteList(Object.keys(filled))}; name the one to split with --attachment`,
        2,
      );
    }
    placeholder = meshes[0];
  }
  const original = own(filled, placeholder);
  if (original === undefined) {
    throw new SplitError(`slot "${slotName}" in skin "${skinName}" has no attachment "${placeholder}"; it has ${quoteList(Object.keys(filled))}`, 2);
  }

  // --- what the attachment is --------------------------------------------------------------------------------
  const at = where(placeholder);
  const fields: unknown = original;
  const type = isRecord(fields) && typeof fields.type === 'string' ? fields.type : 'region';
  if (type !== 'mesh') throw new SplitError(`${at} is a "${type}" attachment; only a mesh has triangles to split`, 1);
  const mesh = original as RigMeshAttachment;
  if (mesh.generator !== undefined) {
    throw new SplitError(`${at} is built by a "${mesh.generator.kind}" generator, which builds one outline by construction; there are no authored triangles to split`, 1);
  }
  if (mesh.sequence !== undefined) {
    throw new SplitError(`${at} carries a "sequence"; a numbered series over one triangulation would have to become one per piece, and which frames each piece shows is not something the spec states`, 1);
  }
  if (mesh.boneIndexing === 'raw') {
    throw new SplitError(`${at} states its weights as a raw index run ("boneIndexing": "raw"); write them as "weights", by name, and split that`, 1);
  }
  if (mesh.uvs === undefined || mesh.triangles === undefined || (mesh.vertices === undefined) === (mesh.weights === undefined)) {
    throw new SplitError(`${at} needs uvs, triangles and exactly one of vertices or weights to be split`, 1);
  }
  const uvs = mesh.uvs;
  const triangles = mesh.triangles;
  finiteRun(uvs, `${at}: uvs`);
  if (uvs.length % 2 !== 0) throw new SplitError(`${at} has ${uvs.length} uv numbers, which is not a whole number of pairs`, 1);
  const vertexCount = uvs.length / 2;
  const { pieces, orphans } = partition(vertexCount, triangles, at);
  const weights = mesh.weights;
  const unweighted = mesh.vertices;
  if (weights !== undefined && !Array.isArray(weights)) throw new SplitError(`${at}: weights must be an array of binding lists, got ${JSON.stringify(weights)}`, 1);
  if (unweighted !== undefined) finiteRun(unweighted, `${at}: vertices`);
  if (weights !== undefined && weights.length !== vertexCount) {
    throw new SplitError(`${at}: weights cover ${weights.length} vertices but there are ${vertexCount} uv pairs`, 1);
  }
  if (unweighted !== undefined && unweighted.length !== uvs.length) {
    throw new SplitError(`${at}: "vertices" is ${unweighted.length} numbers and the ${vertexCount} uv pairs need ${uvs.length}; a weighted run is written as "weights"`, 1);
  }
  if (weights !== undefined) checkBindings(weights, at);
  if (mesh.edges !== undefined) checkEdges(mesh.edges, vertexCount, at);
  return { at, slotIndex, slotName, skinName, placeholder, declared, mesh, uvs, triangles, vertexCount, weights, unweighted, pieces, orphans };
}

export type Source = ReturnType<typeof readSource>;

export function finiteRun(values: readonly number[], field: string): void {
  if (!Array.isArray(values)) throw new SplitError(`${field} must be an array, got ${JSON.stringify(values)}`, 1);
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) throw new SplitError(`${field}[${i}] is ${values[i]}; a finite number is required`, 1);
  }
}

// A missing row shifts every subsequent deform index. Check before computing
// offsets, including rows the triangle partition will eventually drop.
function checkBindings(weights: RigMeshBinding[][], at: string): void {
  for (const [v, row] of weights.entries()) {
    if (!Array.isArray(row) || row.length === 0) {
      throw new SplitError(`${at}: weights[${v}] is ${JSON.stringify(row)}; a weighted vertex needs at least one bone binding`, 1);
    }
    let sum = 0;
    for (const [i, binding] of row.entries()) {
      const field = `${at}: weights[${v}][${i}]`;
      if (binding == null || typeof binding !== 'object' || typeof binding.bone !== 'string' || binding.bone.length === 0) {
        throw new SplitError(`${field} is ${JSON.stringify(binding)}; a binding needs a non-empty bone name`, 1);
      }
      for (const key of ['x', 'y', 'weight'] as const) {
        const value = binding[key];
        if (!Number.isFinite(value) || !Number.isFinite(Math.fround(value))) {
          throw new SplitError(`${field}.${key} is ${value}; a finite float32 is required`, 1);
        }
      }
      // A20 measures authored bindings on the runtime's float32 grid. Zero is legal.
      const weight = Math.fround(binding.weight);
      if (weight < 0) throw new SplitError(`${field}.weight is ${binding.weight}; a non-negative weight is required`, 1);
      sum += weight;
    }
    if (Math.abs(sum - 1) > 1e-3) throw new SplitError(`${at}: weights[${v}] sum to ${sum}; expected 1 within 0.001`, 1);
  }
}

function checkEdges(edges: number[], vertexCount: number, at: string): void {
  if (!Array.isArray(edges) || edges.length % 2 !== 0) {
    throw new SplitError(`${at}: edges needs pairs of doubled vertex indices, got ${Array.isArray(edges) ? edges.length + ' indices' : JSON.stringify(edges)}`, 1);
  }
  for (const [i, value] of edges.entries()) {
    if (!Number.isInteger(value) || value % 2 !== 0 || value < 0 || value >= vertexCount * 2) {
      throw new SplitError(`${at}: edges[${i}] is ${value}; expected a doubled vertex index in 0..${2 * (vertexCount - 1)}`, 1);
    }
  }
}
