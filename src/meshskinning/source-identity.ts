import { createHash } from 'node:crypto';
import type { SourceMesh } from '../meshquality/contract/geometry.ts';
import type { SkinningEcho, SkinningResidualInput } from '../meshquality/contract/skinning.ts';

/** `sha256:<hex>` of the mesh's own fields, written in a fixed key order — the same bytes for the same mesh, whatever order its objects were built in. */
export function sourceMeshDigest(mesh: SourceMesh): string {
  const canonical = JSON.stringify({
    points: mesh.points.map((p) => [p[0], p[1]]),
    uvs: [...mesh.uvs],
    triangles: [...mesh.triangles],
    hull: mesh.hull,
    weights: mesh.weights === null ? null : mesh.weights.map((v) => v.map((b) => ({ bone: b.bone, weight: b.weight }))),
  });
  return `sha256:${createHash('sha256').update(canonical).digest('hex')}`;
}

/** The echo `effective.skinning` writes. */
export function skinningEchoOf(skinning: SkinningResidualInput | null): SkinningEcho | null {
  if (skinning === null) return null;
  return { source: { id: skinning.source.id, digest: sourceMeshDigest(skinning.source.mesh) }, envelope: skinning.envelope, maxResidual: skinning.maxResidual, deform: skinning.deform };
}
