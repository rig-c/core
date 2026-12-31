import { type SplitRecord } from '../../../src/meshsplit.ts';
import { type RigSpec, type RigAttachment } from '../../../src/rig.ts';

/** The partition `record` states, read against the original mesh: every fault, or none. */
export function splitPartitionFaults(record: SplitRecord, original: { uvs: number[]; triangles: number[] }, proposal: RigSpec, label: string): string[] {
  const faults: string[] = [];
  const seen = new Map<number, string>();
  if (record.vertices !== original.uvs.length / 2) faults.push(`${label}: record states ${record.vertices} vertices, expected ${original.uvs.length / 2}`);
  if (record.triangles !== original.triangles.length / 3) faults.push(`${label}: record states ${record.triangles} triangles, expected ${original.triangles.length / 3}`);
  for (const v of record.dropped) {
    if (seen.has(v)) faults.push(`${label}: dropped vertex ${v} is listed twice`);
    seen.set(v, 'dropped');
  }
  const tris = new Set<number>();
  const skin = proposal.skins?.[record.skin];
  for (const piece of record.pieces) {
    for (const v of piece.vertices) {
      if (seen.has(v)) faults.push(`${label}: original vertex ${v} is in "${piece.slot}" and in ${seen.get(v)}`);
      seen.set(v, `"${piece.slot}"`);
    }
    for (const t of piece.triangles) {
      if (!Number.isInteger(t) || t < 0 || t >= original.triangles.length / 3) faults.push(`${label}: invalid triangle index ${t} in "${piece.slot}"`);
      if (tris.has(t)) faults.push(`${label}: original triangle ${t} is in two pieces`);
      tris.add(t);
    }
    const fields: unknown = skin === undefined ? undefined : (skin as Record<string, Record<string, RigAttachment>>)[piece.slot]?.[piece.attachment];
    const att = typeof fields === 'object' && fields !== null ? (fields as { uvs?: number[]; triangles?: number[] }) : null;
    if (att?.uvs === undefined || att.triangles === undefined) {
      faults.push(`${label}: the proposal files no mesh "${piece.attachment}" in slot "${piece.slot}"`);
      continue;
    }
    piece.vertices.forEach((v, j) => {
      if (att.uvs?.[2 * j] !== original.uvs[2 * v] || att.uvs?.[2 * j + 1] !== original.uvs[2 * v + 1]) faults.push(`${label}: "${piece.slot}" vertex ${j}'s uv is not original vertex ${v}'s`);
    });
    piece.triangles.forEach((t, k) => {
      const mapped = [0, 1, 2].map((c) => piece.vertices[att.triangles?.[3 * k + c] ?? -1]);
      const want = [0, 1, 2].map((c) => original.triangles[3 * t + c]);
      if (mapped.join() !== want.join()) faults.push(`${label}: "${piece.slot}" triangle ${k} maps back to [${mapped.join(', ')}], original triangle ${t} is [${want.join(', ')}]`);
    });
  }
  const vertexCount = original.uvs.length / 2;
  for (let v = 0; v < vertexCount; v++) if (!seen.has(v)) faults.push(`${label}: original vertex ${v} is in no piece and not dropped`);
  for (let t = 0; t < original.triangles.length / 3; t++) if (!tris.has(t)) faults.push(`${label}: original triangle ${t} is in no piece`);
  if (seen.size !== vertexCount) faults.push(`${label}: the record names ${seen.size} vertices, the mesh has ${vertexCount}`);
  return faults;
}
