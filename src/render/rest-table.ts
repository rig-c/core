import type { AttachmentPose, AttachmentRest } from '../render_shared.ts';
import { QUAD_TRIANGLES } from './piece-assembly.ts';

interface RestMeshLike {
  readonly triangles: ArrayLike<number>;
  readonly hullLength: number;
  readonly regionUVs: ArrayLike<number>;
}

/** Collect rest geometry once per (slot, attachment), in first-appearance order. */
export function restTable(
  shown: readonly AttachmentPose[][],
  read: (slot: string, attachment: string) => AttachmentRest | undefined,
): AttachmentRest[] {
  const seen = new Map<string, Set<string>>();
  const out: AttachmentRest[] = [];
  for (const entries of shown) {
    for (const { slot, attachment } of entries) {
      const names = seen.get(slot) ?? new Set<string>();
      if (names.has(attachment)) continue;
      names.add(attachment);
      seen.set(slot, names);
      const rest = read(slot, attachment);
      if (rest === undefined) {
        throw new Error(
          `slot ${JSON.stringify(slot)} showed attachment ${JSON.stringify(attachment)} in a frame, and ` +
            'the setup skeleton resolves no region or mesh of that name there',
        );
      }
      out.push(rest);
    }
  }
  return out;
}

/** Refuse a missing or non-clipping setup clip attachment with its coordinates. */
export function requireClipAttachment<ClipT>(
  skin: string,
  slotName: string,
  attachmentName: string,
  slot: unknown,
  clip: ClipT | null,
): ClipT {
  if (slot === undefined || clip === null) {
    throw new Error(
      `setup clip skin ${JSON.stringify(skin)} slot ${JSON.stringify(slotName)} attachment ${JSON.stringify(attachmentName)} did not resolve`,
    );
  }
  return clip;
}

/** Build one `AttachmentRest` entry from an already-posed mesh or region. */
export function restEntryOf(
  slot: string,
  attachment: string,
  vertices: number[],
  mesh: RestMeshLike | null,
): AttachmentRest {
  return mesh !== null
    ? {
        slot,
        attachment,
        kind: 'mesh',
        vertices,
        triangles: Array.from(mesh.triangles),
        hull: mesh.hullLength / 2,
        uvs: Array.from(mesh.regionUVs),
      }
    : { slot, attachment, kind: 'region', vertices, triangles: [...QUAD_TRIANGLES] };
}
