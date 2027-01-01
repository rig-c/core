import { CoreInputError, sourceOfDoc, type CompiledDocument } from '../core/index.ts';
import type { RawPose } from '../core/raw.ts';
import { lookupSkins } from '../core/skins.ts';
import { regionCorners, worldVertices } from '../core/vertices.ts';
import type { CoreWorld } from '../core/world.ts';
import type { AttachmentPose } from '../render_shared/pose.ts';
import type { AttachmentRest } from '../render_shared/poser.ts';

/** The runtime's own triangulation of a region's quad — `src/render.ts`'s `QUAD_TRIANGLES`. */
const QUAD_TRIANGLES: readonly number[] = [0, 1, 2, 2, 3, 0];

/** The world transforms of a raw pose's bones, by name — what the rest table poses through. */
function worldOf(pose: RawPose): Map<string, CoreWorld> {
  return new Map(pose.bones.map((b) => [b.name, { a: b.a, b: b.b, c: b.c, d: b.d, worldX: b.worldX, worldY: b.worldY }]));
}

/**
 * The rest table (`restOf` in `src/render.ts`): every (slot, attachment) the
 * frames show, in order of first appearance, posed on the setup bones with no
 * deform — the attachment looked up by that name as a placeholder in the
 * posed skin, then the default skin, as `Skeleton.getAttachment` does.
 */
export function restOf(view: CompiledDocument, setup: RawPose, shown: readonly AttachmentPose[][]): AttachmentRest[] {
  const world = worldOf(setup);
  const bones = new Map(view.slots.map((s) => [s.name, s.bone]));
  const sourceOf = sourceOfDoc(view);
  const seen = new Map<string, Set<string>>();
  const out: AttachmentRest[] = [];
  for (const entries of shown) {
    for (const entry of entries) {
      const names = seen.get(entry.slot) ?? new Set<string>();
      if (names.has(entry.attachment)) continue;
      names.add(entry.attachment);
      seen.set(entry.slot, names);
      const skin = lookupSkins(view).find((k) => k.attachments[entry.slot]?.[entry.attachment] !== undefined);
      const record = skin?.attachments[entry.slot]?.[entry.attachment];
      const g = record?.geometry;
      const boneName = bones.get(entry.slot);
      const bone = boneName === undefined ? undefined : world.get(boneName);
      if (skin === undefined || g === undefined || bone === undefined || (g.kind !== 'region' && g.kind !== 'mesh' && g.kind !== 'linkedmesh')) {
        throw new Error(
          `slot ${JSON.stringify(entry.slot)} showed attachment ${JSON.stringify(entry.attachment)} in a frame, and ` +
            'the setup skeleton resolves no region or mesh of that name there',
        );
      }
      if (g.kind === 'region') {
        const rect = g.region.atlas;
        if (rect === null) throw new CoreInputError(`slot "${entry.slot}" region "${entry.attachment}": the model states the build had no atlas rectangle for it`);
        out.push({ slot: entry.slot, attachment: entry.attachment, kind: 'region', vertices: regionCorners({ ...g.region, atlas: rect }, bone), triangles: [...QUAD_TRIANGLES] });
        continue;
      }
      const mesh = g.kind === 'mesh' ? g : view.skins.find((k) => k.name === g.skin)?.attachments[g.slot]?.[g.source]?.geometry;
      const vertices = g.kind === 'mesh' ? g.vertices : sourceOf(g.skin, g.slot, g.source);
      if (mesh === undefined || mesh.kind !== 'mesh' || typeof vertices === 'string') throw new CoreInputError(`slot "${entry.slot}": the linked mesh "${entry.attachment}" resolves no source mesh`);
      if (mesh.hull === undefined) throw new CoreInputError(`slot "${entry.slot}" mesh "${entry.attachment}": the model states no hull`);
      out.push({
        slot: entry.slot,
        attachment: entry.attachment,
        kind: 'mesh',
        vertices: worldVertices(vertices, bone, world),
        triangles: [...mesh.triangles],
        hull: mesh.hull,
        uvs: [...mesh.uvs],
      });
    }
  }
  return out;
}
