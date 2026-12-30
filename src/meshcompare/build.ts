import { CoreInputError, readModel, type CompiledDocument } from '../core/index.ts';
import { CORE_DEFAULT_SKIN } from '../core/skins.ts';
import type { AttachmentRef, SourceMesh } from '../meshquality.ts';
import type { BuiltCandidate } from './contract.ts';
import { isObject, missing, nameOf, refuse } from './input.ts';

export interface MeshOf {
  uvs: number[];
  triangles: number[];
  hull: number;
  weights: SourceMesh['weights'];
}

export interface Build {
  id: string;
  doc: CompiledDocument;
  raw: unknown;
  meshes: MeshOf[];
}

export function readBuild(b: BuiltCandidate, who: string, refs: readonly AttachmentRef[]): Build {
  let doc: CompiledDocument;
  try {
    doc = readModel(b.model, `${who} "${b.id}"`);
  } catch (err) {
    if (err instanceof CoreInputError) refuse('COMPARE_INPUT_MISSING', `${who} "${b.id}": the model document cannot be read — ${err.message}; required a skeleton.model.json as build writes it`);
    throw err;
  }
  const raw: unknown = JSON.parse(b.model);
  const meshes = refs.map((ref): MeshOf => {
    const skin = doc.skins.find((k) => k.name === tableSkin(ref));
    const record = skin?.attachments[ref.slot]?.[ref.attachment];
    const g = record?.geometry;
    if (g === undefined || g.kind !== 'mesh') {
      refuse('COMPARE_INPUT_MISSING', `${who} "${b.id}": attachment ${nameOf(ref)} is ${record === undefined ? 'not in the document' : `a ${record.kind}, not a mesh`}; required a mesh attachment under skin "${tableSkin(ref)}" (a linked mesh is compared through its source)`);
    }
    if (g.hull === undefined) refuse('COMPARE_INPUT_MISSING', `${who} "${b.id}": mesh ${nameOf(ref)} states no hull; required the hull the build derives`);
    const weights = g.vertices.weighted ? g.vertices.bindings.map((v) => v.map((e) => ({ bone: e.bone, weight: e.weight }))) : null;
    return { uvs: [...g.uvs], triangles: [...g.triangles], hull: g.hull, weights };
  });
  return { id: b.id, doc, raw, meshes };
}

/** The slots `rig.deformMayFold` names in a raw document — read off the document, refused by name when it does not state them. */
export function foldingSlots(raw: unknown, who: string): Set<string> {
  const rig = isObject(raw) ? raw.rig : undefined;
  const list = isObject(rig) ? rig.deformMayFold : undefined;
  if (!Array.isArray(list) || !list.every((s) => typeof s === 'string')) missing(`${who}'s rig.deformMayFold`, list, 'the list of slot names the build records (src/rig.ts, invariants.deformMayFold)');
  return new Set(list as string[]);
}

// ---------------------------------------------------------------------------
// correction 5 — every input not on the allowlist equal
// ---------------------------------------------------------------------------

/** One step of a path into a document: a key, or an array index with the element's `name` when it has one. */
type Step = { key: string } | { index: number; name: string | null; element: unknown };

function pathText(path: readonly Step[]): string {
  let out = '';
  for (const s of path) {
    if ('key' in s) out += out === '' ? s.key : `.${s.key}`;
    else out += s.name === null ? `[${s.index}]` : `[${JSON.stringify(s.name)}]`;
  }
  return out;
}

function shown(value: unknown): string {
  if (value === undefined) return 'nothing (the field is absent)';
  const text = JSON.stringify(value);
  return text.length > 160 ? `${text.slice(0, 157)}...` : text;
}

/** The skin-table skin an attachment reference resolves through: its own, or the default skin under no skin. */
export function tableSkin(ref: AttachmentRef): string {
  return ref.skin ?? CORE_DEFAULT_SKIN;
}

const keyOf = (s: Step | undefined): string | null => (s !== undefined && 'key' in s ? s.key : null);
const nameAt = (s: Step | undefined): string | null => (s !== undefined && 'index' in s ? s.name : null);

/**
 * The allowlist (correction 5, §3), as paths into the model document. Exactly:
 * (a) the compared attachments' `uvs`, `triangles`, `vertices` (positions and
 * bindings), `hull` and `edges`; (b) what follows from them by topology — a
 * deform key's run (every field but its `time` and `curve`), a `transform`
 * deform key's report (`deformTransforms`, every field but the key's identity
 * and time), the slot's `meshes` entry (every field but `slot` and
 * `attachments`), the bones the meshes bind (`meshBones`, and each physics
 * constraint's `drivesMesh`), and the slot's `rig.meshKinds`,
 * `rig.meshDeclaredBones` and `rig.meshSoftBones`; (c) atlas layout — `pages` —
 * which the comparison never reads, since it takes each mesh's region UVs from
 * the document's own attachment (the raw pose's `uvs`), so the conversion from
 * page UVs back to region UVs holds by construction; and the digest of the
 * Spine file written beside the document (`spine.sha256`), which changes with
 * every byte of the mesh. Nothing else may differ.
 */
function allowed(path: readonly Step[], compared: readonly AttachmentRef[]): boolean {
  const top = keyOf(path[0]);
  const slots = new Set(compared.map((r) => r.slot));
  const isCompared = (skin: string | null, slot: string | null, att: string | null): boolean => compared.some((r) => tableSkin(r) === skin && r.slot === slot && r.attachment === att);
  if (top === 'pages' || top === 'meshBones') return true;
  if (top === 'spine' && keyOf(path[1]) === 'sha256') return true;
  if (top === 'skins' && path.length >= 6 && keyOf(path[2]) === 'attachments') {
    return isCompared(nameAt(path[1]), keyOf(path[3]), keyOf(path[4])) && ['uvs', 'triangles', 'vertices', 'hull', 'edges'].includes(keyOf(path[5]) ?? '');
  }
  if (top === 'animations' && path.length >= 11 && keyOf(path[2]) === 'attachments' && keyOf(path[8]) === 'deform') {
    const field = keyOf(path[10]);
    return isCompared(nameAt(path[3]), nameAt(path[5]), nameAt(path[7])) && field !== null && field !== 'time' && field !== 'curve';
  }
  if (top === 'deformTransforms' && path.length >= 3) {
    const step = path[1];
    const e = 'index' in step ? step.element : undefined;
    if (!isObject(e)) return false;
    const field = keyOf(path[2]) ?? '';
    return isCompared(typeof e.skin === 'string' ? e.skin : null, typeof e.slot === 'string' ? e.slot : null, typeof e.attachment === 'string' ? e.attachment : null) && !['animation', 'skin', 'slot', 'attachment', 'time'].includes(field);
  }
  if (top === 'meshes' && path.length >= 3) {
    const step = path[1];
    const e = 'index' in step ? step.element : undefined;
    const field = keyOf(path[2]) ?? '';
    return isObject(e) && typeof e.slot === 'string' && slots.has(e.slot) && field !== 'slot' && field !== 'attachments';
  }
  if (top === 'physics' && keyOf(path[2]) === 'drivesMesh') return true;
  if (top === 'rig' && path.length >= 3 && ['meshKinds', 'meshDeclaredBones', 'meshSoftBones'].includes(keyOf(path[1]) ?? '')) return slots.has(keyOf(path[2]) ?? '');
  return false;
}

/** The first leaf at which two documents differ outside the allowlist, in the reference's key order; null when none does. */
function firstDifference(a: unknown, b: unknown, path: Step[], compared: readonly AttachmentRef[]): { path: string; reference: unknown; candidate: unknown } | null {
  if (path.length > 0 && allowed(path, compared)) return null;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return { path: `${pathText(path)}.length`, reference: a.length, candidate: b.length };
    for (let i = 0; i < a.length; i++) {
      const e = a[i];
      const name = isObject(e) && typeof e.name === 'string' ? e.name : null;
      const d = firstDifference(e, b[i], [...path, { index: i, name, element: e }], compared);
      if (d !== null) return d;
    }
    return null;
  }
  if (isObject(a) && isObject(b)) {
    const keys = [...Object.keys(a), ...Object.keys(b).filter((k) => !(k in a))];
    for (const k of keys) {
      const d = firstDifference(a[k], b[k], [...path, { key: k }], compared);
      if (d !== null) return d;
    }
    return null;
  }
  if (Object.is(a, b) || (typeof a === 'number' && a === b)) return null;
  return { path: pathText(path), reference: a, candidate: b };
}

export function requireSameInputs(reference: Build, candidates: readonly Build[], refs: readonly AttachmentRef[]): void {
  for (const c of candidates) {
    const d = firstDifference(reference.raw, c.raw, [], refs);
    if (d !== null) {
      refuse(
        'COMPARE_INPUTS_DIFFER',
        `candidate "${c.id}" differs from reference "${reference.id}" at ${d.path}: the reference has ${shown(d.reference)} and the candidate has ${shown(d.candidate)}; required every input outside the allowlist equal (correction 5) — the allowlist is the compared mesh's vertices, UVs, triangles, hull, edges and bindings, what follows from them by topology, and atlas layout`,
      );
    }
  }
}
