import { lineGap, worldAxisDegrees } from '../../assertions/bodies/a51.ts';
import { hypot2 } from '../../numeric.ts';
import type { BoneSnapshot, Frame } from '../../render_shared.ts';
import type { Gathered } from '../gather.ts';
import { AXIS_PIXELS, type LegendBone, type LegendDeclared, colour } from '../contract.ts';
import { square } from '../drawing.ts';
import type { DrawnBone, TileDrawing } from './coordinates.ts';

/** Draw declared axes, then bone lines and local axes. Marks go over the labels later. */
export function drawBones(drawing: TileDrawing, build: Gathered, frame: Frame, filtered: Map<string, string>, notes: string[]): DrawnBone[] {
  const { legendTile, request, place, toPixel, project, point, at, drawLine } = drawing;
  const { viewport, first } = place;
  const { scale } = viewport;
  const snapshots = new Map<string, BoneSnapshot>((frame.bones ?? []).map((b) => [b.name, b]));
  const isPosed = (b: BoneSnapshot | undefined): b is BoneSnapshot => b !== undefined && !(b.a === 0 && b.b === 0 && b.c === 0 && b.d === 0);
  const held = new Set<string>();
  if (request.show.includes('declared')) {
    legendTile.declared = [];
    for (const axis of build.axes) {
      const a = snapshots.get(axis.through[0]);
      const b = snapshots.get(axis.through[1]);
      const entry: LegendDeclared = { name: axis.name, through: axis.through, tolerance: axis.tolerance, degrees: null, why: null, from: null, to: null, bones: [] };
      if (!isPosed(a) || !isPosed(b)) {
        entry.why = `${!isPosed(a) ? axis.through[0] : axis.through[1]} is not posed at this time (its world matrix is 0), so the line has no point there`;
      } else if (a.worldX === b.worldX && a.worldY === b.worldY) {
        entry.why = `"${axis.through[0]}" and "${axis.through[1]}" share the world origin (${a.worldX}, ${a.worldY}), so they draw no line`;
      } else {
        const degrees = (Math.atan2(b.worldY - a.worldY, b.worldX - a.worldX) * 180) / Math.PI;
        entry.degrees = degrees;
        const subject = `declared axis "${axis.name}"`;
        entry.from = point(a.worldX, a.worldY, `${subject} start bone "${axis.through[0]}"`);
        entry.to = point(b.worldX, b.worldY, `${subject} end bone "${axis.through[1]}"`);
        // Across the whole tile: extend the line past both ends by the tile's diagonal, in world units.
        const reach = hypot2(viewport.maxX - viewport.minX, viewport.maxY - viewport.minY);
        const ux = (b.worldX - a.worldX) / hypot2(b.worldX - a.worldX, b.worldY - a.worldY);
        const uy = (b.worldY - a.worldY) / hypot2(b.worldX - a.worldX, b.worldY - a.worldY);
        const start = project(a.worldX - ux * reach, a.worldY - uy * reach, `${subject} extended start`);
        const end = project(a.worldX + ux * reach, a.worldY + uy * reach, `${subject} extended end`);
        drawLine(at(start), at(end), colour('declared'), `${subject} line`);
        for (const name of axis.bones) {
          const s = snapshots.get(name);
          if (!isPosed(s) || (s.a === 0 && s.c === 0)) {
            entry.bones.push({ name, degrees: null, off: null });
            continue;
          }
          const found = worldAxisDegrees(s);
          entry.bones.push({ name, degrees: found, off: lineGap(found, degrees) });
          held.add(name);
        }
      }
      if (entry.why !== null && first) notes.push(`declared: axis "${axis.name}" — ${entry.why}`);
      legendTile.declared.push(entry);
    }
    if (build.axes.length === 0 && first) notes.push('declared: the rig declares no invariants.axes — nothing drawn for it');
  }
  // Every bone, in declaration order — drawn or not, so the legend names each.
  const drawn: DrawnBone[] = [];
  for (const declared of build.bones) {
    const s = snapshots.get(declared.name);
    const length = build.lengths.get(declared.name) ?? 0;
    const posedBone = isPosed(s);
    const left = filtered.get(declared.name);
    const ox = s?.worldX ?? 0;
    const oy = s?.worldY ?? 0;
    const subject = `bone "${declared.name}"`;
    const bone: LegendBone = {
      name: declared.name,
      parent: declared.parent,
      length,
      zeroLength: length === 0,
      undrawn: !posedBone ? 'its world matrix is 0 at this time — unposed by the skin, or a scale of 0' : (left ?? null),
      origin: point(ox, oy, `${subject} origin`),
      tip: point(ox + length * (s?.a ?? 0), oy + length * (s?.c ?? 0), `${subject} tip`),
    };
    const shows = posedBone && left === undefined;
    if (shows && request.show.includes('axes')) {
      const unit = AXIS_PIXELS / scale;
      bone.axes = {
        x: point(ox + s.a * unit, oy + s.c * unit, `${subject} x axis`),
        y: point(ox + s.b * unit, oy + s.d * unit, `${subject} y axis`),
      };
    }
    legendTile.bones.push(bone);
    if (shows) drawn.push({ bone, o: toPixel(ox, oy), t: toPixel(bone.tip.world[0], bone.tip.world[1]) });
  }
  if (request.show.includes('bones')) {
    for (const { bone, o, t } of drawn) {
      if (bone.zeroLength) continue;
      drawLine(at(o), at(t), colour(held.has(bone.name) ? 'held' : 'bone'), `bone "${bone.name}" line`);
    }
  }
  if (request.show.includes('axes')) {
    for (const { bone, o } of drawn) {
      if (bone.axes === undefined) continue;
      for (const [end, name] of [[bone.axes.y, 'axisY'], [bone.axes.x, 'axisX']] as const) {
        drawLine(at(o), at(toPixel(end.world[0], end.world[1])), colour(name), `bone "${bone.name}" ${name === 'axisX' ? 'x' : 'y'} axis line`);
      }
    }
  }
  return drawn;
}

export function drawBoneMarks(drawing: TileDrawing, drawn: DrawnBone[]): void {
  const { tile, request, at } = drawing;
  if (request.show.includes('bones')) {
    for (const { bone, t } of drawn) {
      if (bone.zeroLength) continue;
      const [bx, by] = at(t);
      square(tile, Math.floor(bx), Math.floor(by), 1, true, colour('tip'));
    }
    for (const { bone, o } of drawn) {
      const [ax, ay] = at(o);
      if (bone.zeroLength) square(tile, Math.floor(ax), Math.floor(ay), 2, true, colour('zero'));
      square(tile, Math.floor(ax), Math.floor(ay), 1, false, colour('origin'));
    }
  }
}
