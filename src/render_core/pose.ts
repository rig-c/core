import type { ShapeClipper } from '../core/clipping.ts';
import { CoreInputError, sourceOfDoc, type CoreSlotRow } from '../core/index.ts';
import type { RawDrawn, RawPose } from '../core/raw.ts';
import { drawnRegions, type DrawnRegion } from '../core/uvs.ts';
import { deformChannels, identifyAttachment } from '../render_channels.ts';
import type { AttachmentPose, BoneSnapshot, ChannelValue, Piece } from '../render_shared/pose.ts';
import type { DrawOptions, Posed } from '../render_shared/poser.ts';
import { boneSnapshots } from './bones.ts';
import type { CoreInput } from './pages.ts';
import { pieces } from './pieces.ts';

/** A slot row's number, which the raw entry writes as a double — `null` only for a value that is not finite. */
function channel(value: number | null, slot: string): number {
  if (value === null) throw new CoreInputError(`slot "${slot}": the raw pose computed a colour channel that is not finite`);
  return value;
}

/** One posed moment of the core, read through the seam's `Posed`. */
export function corePosed(input: CoreInput, pose: RawPose, through: ShapeClipper, stepped: readonly string[], channels?: ChannelValue[]): Posed {
  const slotRows = new Map<string, CoreSlotRow>(pose.slots.map((row) => [row[0], row]));
  let regions: Map<string, DrawnRegion> | null = null;
  const regionsOf = (): Map<string, DrawnRegion> => {
    if (regions !== null) return regions;
    const { drawn, why } = drawnRegions(input.doc, pose.shown, pose.drawOrder, input.source);
    if (drawn === null) throw new CoreInputError(`the page UVs are not posed: ${why}`);
    regions = new Map(drawn.map((d) => [d.slot, d]));
    return regions;
  };
  const tintOf = (d: RawDrawn): [number, number, number, number] => {
    const row = slotRows.get(d.slot);
    if (row === undefined) throw new CoreInputError(`slot "${d.slot}" drew and has no slot row`);
    return [
      channel(row[2], d.slot) * d.colour[0],
      channel(row[3], d.slot) * d.colour[1],
      channel(row[4], d.slot) * d.colour[2],
      channel(row[5], d.slot) * d.colour[3],
    ];
  };
  const darkOf = (d: RawDrawn): [number, number, number] | undefined => {
    const dark = slotRows.get(d.slot)?.[6] ?? null;
    return dark === null ? undefined : [channel(dark[0], d.slot), channel(dark[1], d.slot), channel(dark[2], d.slot)];
  };
  return {
    pieces: (draw: DrawOptions): Piece[] => pieces(input, pose, draw, regionsOf(), tintOf, darkOf, through),
    bones: (): BoneSnapshot[] => boneSnapshots(pose.bones),
    attachments: (identity = false): AttachmentPose[] =>
      pose.drawn.map((d) => {
        const row = { slot: d.slot, attachment: d.attachment, vertices: [...d.vertices], color: tintOf(d) };
        if (!identity) return row;
        const source = pose.shown.find((s) => s.slot === d.slot)?.geometry;
        if (source === undefined) throw new CoreInputError(`slot "${d.slot}" has no original attachment identity`);
        return identifyAttachment(row, source);
      }),
    ...(channels === undefined ? {} : { channels: (): ChannelValue[] => {
      const out = [...channels];
      for (const shown of pose.shown) {
        const g = shown.geometry;
        const v = g.kind === 'mesh' ? g.vertices : g.kind === 'linkedmesh' ? sourceOfDoc(input.doc)(g.skin, g.slot, g.source) : null;
        if (v === null || typeof v === 'string') continue;
        const setup = v.weighted ? new Array<number>(v.bindings.reduce((n, b) => n + b.length * 2, 0)).fill(0) : v.xy;
        out.push(...deformChannels(shown.slot, shown.name, shown.deform ?? [], setup, g));
      }
      return out;
    } }),
    physics: (): string[] => [...stepped],
  };
}
