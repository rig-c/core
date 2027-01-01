import { GLYPH_H, textWidth } from '../../../tools/font5x7.ts';
import { BACKGROUND, type Frame } from '../../render_shared.ts';
import type { Gathered } from '../gather.ts';
import { type PixelBox, colour } from '../contract.ts';
import { put, text } from '../drawing.ts';
import { placeLabel } from '../labels.ts';
import type { DrawnBone, TileDrawing } from './coordinates.ts';

export function drawLabels(drawing: TileDrawing, build: Gathered, frame: Frame, drawn: DrawnBone[], slotsOut: ReadonlySet<string>): void {
  const { tile, legendTile, request, plant, place, toPixel, point, toPicture, tx, ty, at, drawLine } = drawing;
  const { x0, y0 } = place;
  // ── labels: slot numbers, then names, placed in one pass so neither overprints the other ──
  const taken: PixelBox[] = [];
  const avoid = plant.noAvoid !== true;
  const writes: Array<() => void> = [];
  const leader = (ax: number, ay: number, box: PixelBox, subject: string): void => {
    drawLine([ax + 0.5, ay + 0.5], [box.x - 0.5, box.y + Math.floor(box.height / 2) + 0.5], colour('leader'), subject);
  };
  if (request.show.includes('slots')) {
    legendTile.slots = [];
    const shown = frame.attachments ?? [];
    for (const [i, att] of shown.entries()) {
      // A left-out slot keeps its place: a number is the slot's place in the whole draw order, filtered or not.
      if (slotsOut.has(att.slot)) continue;
      const order = plant.slotsReversed ? shown.length - 1 - i : i;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let v = 0; v + 1 < att.vertices.length; v += 2) {
        minX = Math.min(minX, att.vertices[v]);
        maxX = Math.max(maxX, att.vertices[v]);
        minY = Math.min(minY, att.vertices[v + 1]);
        maxY = Math.max(maxY, att.vertices[v + 1]);
      }
      const anchor = point((minX + maxX) / 2, (minY + maxY) / 2, `slot "${att.slot}" attachment "${att.attachment}" anchor`);
      const [apx, apy] = toPixel((minX + maxX) / 2, (minY + maxY) / 2);
      const [ax, ay] = [Math.floor(tx(apx)), Math.floor(ty(apy))];
      const label = String(order);
      const w = textWidth(label, 1) + 2;
      const h = GLYPH_H + 2;
      const placed = placeLabel({ x: ax - Math.floor(w / 2), y: ay - Math.floor(h / 2), width: w, height: h }, taken, avoid);
      writes.push(() => {
        if (placed.moved) leader(ax, ay, placed.box, `slot "${att.slot}" attachment "${att.attachment}" label leader`);
      });
      writes.push(() => {
        for (let y = placed.box.y; y < placed.box.y + h; y++) for (let x = placed.box.x; x < placed.box.x + w; x++) put(tile, x, y, colour('slotBack'));
        text(tile, label, placed.box.x + 1, placed.box.y + 1, colour('slot'));
      });
      const slotBone = build.slots.find((s) => s.name === att.slot)?.bone;
      if (slotBone === undefined) throw new Error(`slot "${att.slot}" shows an attachment and is not in the poser's slot list — the poser disagrees with itself`);
      legendTile.slots.push({
        order,
        slot: att.slot,
        attachment: att.attachment,
        bone: slotBone,
        anchor,
        box: toPicture(placed.box),
        moved: placed.moved,
        overlaps: placed.overlaps,
      });
    }
    legendTile.slots.sort((p, q) => p.order - q.order);
  }
  if (request.show.includes('names')) {
    // ⭐ One label per pixel. What overprints is two labels starting on one pixel — a `_ctl` and its child, a chain's
    // joint — and the pixel is the unit of that, not the world origin: two origins 0.3 px apart overprint as surely as
    // two that coincide, and two that coincide always share a pixel.
    legendTile.labels = [];
    const groups = new Map<string, { anchor: [number, number]; bones: string[] }>();
    for (const { bone, o } of drawn) {
      const [ax, ay] = at(o);
      const anchor: [number, number] = [Math.floor(ax), Math.floor(ay)];
      const key = plant.noFold ? `${anchor[0]},${anchor[1]},${bone.name}` : `${anchor[0]},${anchor[1]}`;
      const group = groups.get(key) ?? { anchor, bones: [] };
      group.bones.push(bone.name);
      groups.set(key, group);
    }
    for (const { anchor, bones } of groups.values()) {
      const label = bones.length > 1 ? `${bones[0]} +${bones.length - 1}` : bones[0];
      const placed = placeLabel({ x: anchor[0] + 4, y: anchor[1] + 3, width: textWidth(label, 1), height: GLYPH_H }, taken, avoid);
      writes.push(() => {
        if (placed.moved) leader(anchor[0], anchor[1], placed.box, `bone "${bones[0]}" name leader`);
      });
      writes.push(() => text(tile, label, placed.box.x, placed.box.y, colour('name')));
      legendTile.labels.push({
        text: label,
        bones,
        anchor: [anchor[0] + x0, anchor[1] + y0],
        box: toPicture(placed.box),
        moved: placed.moved,
        overlaps: placed.overlaps,
      });
    }
  }
  // Every leader first, then every label, so no leader crosses a label's text.
  for (const w of writes.filter((_, i) => i % 2 === 0)) w();
  for (const w of writes.filter((_, i) => i % 2 === 1)) w();
}

export function drawCaption(drawing: TileDrawing, build: Gathered, index: number): void {
  const { tile, legendTile, request, place, toPicture } = drawing;
  const { height } = place.viewport;
  if (place.sheet || place.compare) {
    const when = request.animation === null ? 'setup' : `t=${legendTile.time.toFixed(3)} f${index}`;
    const label = place.compare ? `${build.tag} ${build.poser}${place.sheet ? ` ${when}` : ''}` : when;
    const ly = height - GLYPH_H - 2;
    const box: PixelBox = { x: 1, y: ly - 1, width: textWidth(label, 1) + 2, height: GLYPH_H + 2 };
    for (let y = box.y; y < box.y + box.height; y++) for (let x = box.x; x < box.x + box.width; x++) put(tile, x, y, BACKGROUND);
    text(tile, label, 2, ly, colour('label'));
    legendTile.label = { text: label, box: toPicture(box) };
  }
}
