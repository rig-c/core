import type { Piece, SlotSubset } from '../render_shared.ts';

interface DrawSlot {
  data: { name: string };
  bone: { active: boolean };
}

interface ClipWalk<Slot, Clip> {
  start(slot: Slot, attachment: Clip): void;
  end(slot?: Slot): void;
}

/** Visit visible drawables while clipping still follows the whole slot order. */
export function walkDrawOrder<Slot extends DrawSlot, Clip>(
  slots: readonly Slot[],
  subset: SlotSubset | undefined,
  read: (slot: Slot) => Piece | null,
  clippingAttachment: (slot: Slot) => Clip | undefined,
  clipper: ClipWalk<Slot, Clip> | undefined,
): Piece[] {
  const named = subset === undefined ? undefined : new Set(subset.names);
  const pieces: Piece[] = [];
  for (const slot of slots) {
    const attachment = clippingAttachment(slot);
    if (attachment !== undefined) {
      if (clipper !== undefined) {
        clipper.end(slot);
        // Match the runtime draw order even if the clip itself is inactive.
        if (slot.bone.active) clipper.start(slot, attachment);
      }
      continue;
    }
    const drawn = subset === undefined || named?.has(slot.data.name) === (subset.mode === 'slots');
    const piece = drawn ? read(slot) : null;
    if (piece !== null) pieces.push(piece);
    clipper?.end(slot);
  }
  clipper?.end();
  return pieces;
}
