import { BACKGROUND, type BoneSnapshot, type Frame, type Viewport, renderFrame } from '../render_shared.ts';
import type { Gathered } from './gather.ts';
import {
  AXIS_PIXELS,
  DIM_KEEP,
  FOLD_COLOUR,
  InspectError,
  type InspectPlant,
  type InspectRequest,
  type LegendBone,
  type LegendDeclared,
  type LegendDensitySlot,
  type LegendMesh,
  type LegendPoint,
  type LegendTile,
  type PixelBox,
  WEIGHT_FLOOR,
  colour,
} from './contract.ts';
import { Plate, type RGBA } from '../../tools/plate.ts';
import { filled, gridLabel, gridStep, line, multiples, put, square, text } from './drawing.ts';
import { densityAt, fillTriangle, heatTriangle } from './heat.ts';
import { edgesOf, restKey } from './mesh.ts';
import { extentText, foldExtent, foldedAt, setupArea, setupReading } from '../folds.ts';
import { hypot2 } from '../numeric.ts';
import { lineGap, worldAxisDegrees } from '../assertions/bodies/a51.ts';
import { GLYPH_H, textWidth } from '../../tools/font5x7.ts';
import { placeLabel } from './labels.ts';

interface TilePlace {
  x0: number;
  y0: number;
  viewport: Viewport;
  sheet: boolean;
  compare: boolean;
  weightsBone: string | undefined;
  /** The picture's first tile — the one whose notes are printed, so a sheet says a thing once. */
  first: boolean;
}

/** One tile: one build at one pose, drawn on its own plate in tile pixels, and its legend in picture pixels. */
export function drawTile(
  build: Gathered,
  pose: { frame: Frame; index: number },
  filtered: Map<string, string>,
  slotsOut: ReadonlySet<string>,
  place: TilePlace,
  request: InspectRequest,
  plant: InspectPlant,
  notes: string[],
): { tile: Plate; legend: LegendTile; weighted: boolean; anyMesh: boolean } {
  const { frame, index } = pose;
  const { x0, y0, viewport } = place;
  const { width, height, scale } = viewport;
  const first = place.first;
  const [shiftX, shiftY] = plant.overlayShift ?? [0, 0];
  const [lieX, lieY] = plant.legendShift ?? [0, 0];
  // ⭐ The one projection both the picture and the legend read: continuous pixels in the whole picture.
  const toPixel = (wx: number, wy: number): [number, number] => [
    x0 + (wx - viewport.minX) * scale,
    y0 + (plant.unflipped ? wy - viewport.minY : viewport.maxY - wy) * scale,
  ];
  const point = (wx: number, wy: number): LegendPoint => {
    const [px, py] = toPixel(wx, wy);
    return { world: [wx, wy], pixel: [px + lieX, py + lieY] };
  };
  const tile = request.show.includes('art') ? renderFrame(frame, build.pages, viewport, BACKGROUND) : filled(width, height, BACKGROUND);
  if (request.dim) {
    for (let p = 0; p < tile.data.length; p += 4) {
      for (let c = 0; c < 3; c++) tile.data[p + c] = Math.round(255 - (255 - tile.data[p + c]) * DIM_KEEP);
    }
  }
  // Drawn on the tile in tile pixels; `tx`/`ty` take a picture pixel back to the tile's.
  const tx = (px: number): number => px - x0;
  const ty = (py: number): number => py - y0;
  const legendTile: LegendTile = {
    ...(place.compare ? { build: build.tag } : {}),
    animation: request.animation,
    frame: index,
    time: request.animation === null ? 0 : index / request.fps,
    box: { x: x0, y: y0, width, height },
    transform: { minX: viewport.minX, maxY: viewport.maxY, scale, x0, y0 },
    bones: [],
  };
  if (request.show.includes('grid')) {
    const step = plant.gridInPixels ? gridStep(scale) / scale : gridStep(scale);
    const xs = multiples(viewport.minX, viewport.maxX, step);
    const ys = multiples(viewport.minY, viewport.maxY, step);
    for (const gx of xs) {
      const col = Math.floor(tx(toPixel(gx, 0)[0]));
      for (let y = 0; y < height; y++) put(tile, col, y, colour(gx === 0 ? 'gridZero' : 'grid'));
    }
    for (const gy of ys) {
      const row = Math.floor(ty(toPixel(0, gy)[1]));
      for (let x = 0; x < width; x++) put(tile, x, row, colour(gy === 0 ? 'gridZero' : 'grid'));
    }
    for (const gx of xs) text(tile, gridLabel(gx, step), Math.floor(tx(toPixel(gx, 0)[0])) + 2, 2, colour('gridZero'));
    for (const gy of ys) text(tile, gridLabel(gy, step), 2, Math.floor(ty(toPixel(0, gy)[1])) + 2, colour('gridZero'));
    legendTile.grid = { step, x: xs, y: ys };
  }
  // ── what a bone moves: weights under the edges, the edges under the hull ──
  let weighted = false;
  let anyMesh = false;
  // ── density: each kept part filled with its ratio's colour, under the heat and the edges ──
  if (build.rest !== null && build.weights !== null && request.show.includes('density')) {
    const shownAll = frame.attachments ?? [];
    const density = densityAt(shownAll, build.rest, build.weights, build.bones.map((b) => b.name), slotsOut, plant);
    legendTile.density = density;
    for (const row of density.slots) {
      const shown = shownAll[row.order];
      const rest = build.rest.get(restKey(shown.slot, shown.attachment));
      if (rest === undefined || row.rgba === null) continue;
      const rgba = row.rgba as RGBA;
      const at = (v: number): [number, number] => {
        const [px, py] = toPixel(shown.vertices[2 * v], shown.vertices[2 * v + 1]);
        return [tx(px), ty(py)];
      };
      for (let t = 0; t + 2 < rest.triangles.length; t += 3) fillTriangle(tile, [at(rest.triangles[t]), at(rest.triangles[t + 1]), at(rest.triangles[t + 2])], rgba);
    }
    if (first) {
      const f = density.figure;
      const fmt = (n: number): string => String(Number(n.toPrecision(4)));
      if (f.trianglesPerArea === null) notes.push(`density: ${f.why ?? ''} — nothing painted`);
      else {
        const by = density.slots.filter((r) => r.ratio !== null).sort((p, q) => (q.ratio ?? 0) - (p.ratio ?? 0) || p.order - q.order);
        const at = (r: LegendDensitySlot): string => `"${r.slot}" at ${fmt(r.ratio ?? 0)}x`;
        const ends =
          by.length === 0 ? '' : by.length === 1 ? `; the one listed, ${at(by[0])}` : `; of the ${density.slots.length} listed, the densest ${at(by[0])}, the sparsest ${at(by[by.length - 1])}`;
        notes.push(`density: the figure is ${f.triangles} triangles over ${Number(f.area.toFixed(2))} world units² across ${f.slots} slots${ends} — every row is in the legend`);
        const unrated = density.slots.filter((r) => r.ratio === null);
        if (unrated.length > 0) notes.push(`density: no ratio for ${unrated.map((r) => `"${r.slot}"`).join(', ')} — ${unrated[0].why ?? ''}`);
      }
    }
  }
  if (build.rest !== null) {
    legendTile.meshes = [];
    const [mx, my] = plant.meshShift ?? [0, 0];
    for (const shown of frame.attachments ?? []) {
      if (slotsOut.has(shown.slot)) continue;
      const rest = build.rest.get(restKey(shown.slot, shown.attachment));
      const vertexCount = shown.vertices.length / 2;
      if (rest === undefined || rest.vertices.length !== shown.vertices.length) {
        throw new Error(
          `slot "${shown.slot}" attachment "${shown.attachment}": the rest table ${rest === undefined ? 'has no entry for it' : `states ${rest.vertices.length / 2} vertices`}, the pose ${vertexCount} — the poser disagrees with itself`,
        );
      }
      const pixel: number[] = [];
      for (let v = 0; v < shown.vertices.length; v += 2) pixel.push(...toPixel(shown.vertices[v], shown.vertices[v + 1]));
      const at = (v: number): [number, number] => [tx(pixel[2 * v]), ty(pixel[2 * v + 1])];
      const edges = edgesOf(rest.triangles);
      const entry: LegendMesh = {
        slot: shown.slot,
        attachment: shown.attachment,
        kind: rest.kind,
        vertexCount,
        triangleCount: rest.triangles.length / 3,
        hull: rest.kind === 'mesh' ? (rest.hull ?? null) : null,
        edges,
        world: [...shown.vertices],
        pixel,
      };
      if (place.weightsBone !== undefined && build.weights !== null) {
        const read = build.weights(shown.slot, shown.attachment);
        if (typeof read === 'string') throw new InspectError(`--show weights:${place.weightsBone}: ${read}`);
        if (read.length !== vertexCount) {
          throw new InspectError(`--show weights:${place.weightsBone}: slot "${shown.slot}" attachment "${shown.attachment}" — skeleton.json weights ${read.length} vertices, the pose has ${vertexCount}`);
        }
        const bone = place.weightsBone;
        const weights = read.map((run) => run.reduce((sum, [name, w]) => (name === bone ? sum + w : sum), 0));
        entry.weights = weights;
        if (weights.some((w) => w >= WEIGHT_FLOOR)) weighted = true;
        for (let t = 0; t + 2 < rest.triangles.length; t += 3) {
          const corners = [rest.triangles[t], rest.triangles[t + 1], rest.triangles[t + 2]];
          heatTriangle(tile, corners.map(at), corners.map((v) => weights[v]));
        }
      }
      legendTile.meshes.push(entry);
    }
    // ── folds: each kept mesh's turned-over triangles filled, over the heat and under the edges (issue #1383) ──
    if (request.show.includes('folds')) {
      legendTile.folds = [];
      for (const shown of frame.attachments ?? []) {
        if (slotsOut.has(shown.slot)) continue;
        const rest = build.rest.get(restKey(shown.slot, shown.attachment));
        if (rest === undefined || rest.kind !== 'mesh') continue;
        const setup = setupReading(rest);
        const folded = foldedAt(rest, setup, shown.vertices);
        const { degenerate, inverted } = setup.faults;
        const fill = plant.foldsFillAll ? Array.from({ length: rest.triangles.length / 3 }, (_, i) => i) : folded;
        const at = (v: number): [number, number] => {
          const [px, py] = toPixel(shown.vertices[2 * v], shown.vertices[2 * v + 1]);
          return [tx(px), ty(py)];
        };
        for (const t of fill) fillTriangle(tile, [at(rest.triangles[3 * t]), at(rest.triangles[3 * t + 1]), at(rest.triangles[3 * t + 2])], [...FOLD_COLOUR.rgba] as RGBA);
        if (folded.length === 0 && degenerate.length === 0 && inverted.length === 0) continue;
        const extent = foldExtent(rest, shown.vertices, folded, setupArea(rest), plant.foldPlant);
        legendTile.folds.push({
          slot: shown.slot,
          attachment: shown.attachment,
          triangleCount: rest.triangles.length / 3,
          folded,
          degenerate,
          inverted,
          box: extent === null ? null : extent.box,
          area: extent === null ? 0 : extent.area,
          share: extent === null ? 0 : extent.share,
        });
      }
      if (first) {
        const count = legendTile.folds.reduce((n, f) => n + f.folded.length, 0);
        const meshes = legendTile.folds.filter((f) => f.folded.length > 0);
        notes.push(
          count === 0
            ? `folds: no mesh${request.slotFilter === undefined ? '' : ' the filter keeps'} has a triangle folded over at this pose — nothing filled`
            : `folds: ${count} triangle(s) folded over across ${meshes.length} mesh(es) — ${meshes
                .map((f) => `"${f.slot}" [${f.folded.join(', ')}]${f.box === null ? '' : ` ${extentText({ box: f.box, area: f.area, share: f.share })}`}`)
                .join(', ')} — every one is in the legend`,
        );
        const faulted = legendTile.folds.filter((f) => f.degenerate.length > 0 || f.inverted.length > 0);
        if (faulted.length > 0) notes.push(`folds: setup faults, never counted — ${faulted.map((f) => `"${f.slot}" degenerate [${f.degenerate.join(', ')}] inverted [${f.inverted.join(', ')}]`).join(', ')}`);
      }
    }
    for (const entry of legendTile.meshes) {
      if (entry.kind !== 'mesh') continue;
      anyMesh = true;
      const at = (v: number): [number, number] => [tx(entry.pixel[2 * v]) + mx, ty(entry.pixel[2 * v + 1]) + my];
      if (request.show.includes('mesh')) {
        for (const [p, q] of entry.edges) line(tile, ...at(p), ...at(q), colour('mesh'));
      }
      if (request.show.includes('hull')) {
        const hull = entry.hull ?? 0;
        const ring: Array<[number, number]> = plant.hullAllEdges ? entry.edges : Array.from({ length: hull }, (_, i): [number, number] => [i, (i + 1) % hull]);
        for (const [p, q] of ring) line(tile, ...at(p), ...at(q), colour('hull'));
      }
    }
  }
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
        entry.from = point(a.worldX, a.worldY);
        entry.to = point(b.worldX, b.worldY);
        // Across the whole tile: extend the line past both ends by the tile's diagonal, in world units.
        const reach = hypot2(viewport.maxX - viewport.minX, viewport.maxY - viewport.minY);
        const ux = (b.worldX - a.worldX) / hypot2(b.worldX - a.worldX, b.worldY - a.worldY);
        const uy = (b.worldY - a.worldY) / hypot2(b.worldX - a.worldX, b.worldY - a.worldY);
        const [p0x, p0y] = toPixel(a.worldX - ux * reach, a.worldY - uy * reach);
        const [p1x, p1y] = toPixel(a.worldX + ux * reach, a.worldY + uy * reach);
        line(tile, tx(p0x) + shiftX, ty(p0y) + shiftY, tx(p1x) + shiftX, ty(p1y) + shiftY, colour('declared'));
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
  const drawn: Array<{ bone: LegendBone; o: [number, number]; t: [number, number] }> = [];
  for (const declared of build.bones) {
    const s = snapshots.get(declared.name);
    const length = build.lengths.get(declared.name) ?? 0;
    const posedBone = isPosed(s);
    const left = filtered.get(declared.name);
    const ox = s?.worldX ?? 0;
    const oy = s?.worldY ?? 0;
    const bone: LegendBone = {
      name: declared.name,
      parent: declared.parent,
      length,
      zeroLength: length === 0,
      undrawn: !posedBone ? 'its world matrix is 0 at this time — unposed by the skin, or a scale of 0' : (left ?? null),
      origin: point(ox, oy),
      tip: point(ox + length * (s?.a ?? 0), oy + length * (s?.c ?? 0)),
    };
    const shows = posedBone && left === undefined;
    if (shows && request.show.includes('axes')) {
      const unit = AXIS_PIXELS / scale;
      bone.axes = { x: point(ox + s.a * unit, oy + s.c * unit), y: point(ox + s.b * unit, oy + s.d * unit) };
    }
    legendTile.bones.push(bone);
    if (shows) drawn.push({ bone, o: toPixel(ox, oy), t: toPixel(bone.tip.world[0], bone.tip.world[1]) });
  }
  // Lines, then axes, then slot numbers and names, then the marks — so a mark is never covered.
  const at = (p: [number, number]): [number, number] => [tx(p[0]) + shiftX, ty(p[1]) + shiftY];
  if (request.show.includes('bones')) {
    for (const { bone, o, t } of drawn) {
      if (bone.zeroLength) continue;
      const [ax, ay] = at(o);
      const [bx, by] = at(t);
      line(tile, ax, ay, bx, by, colour(held.has(bone.name) ? 'held' : 'bone'));
    }
  }
  if (request.show.includes('axes')) {
    for (const { bone, o } of drawn) {
      if (bone.axes === undefined) continue;
      const [ax, ay] = at(o);
      for (const [end, name] of [[bone.axes.y, 'axisY'], [bone.axes.x, 'axisX']] as const) {
        const [ex, ey] = at(toPixel(end.world[0], end.world[1]));
        line(tile, ax, ay, ex, ey, colour(name));
      }
    }
  }
  // ── labels: slot numbers, then names, placed in one pass so neither overprints the other ──
  const taken: PixelBox[] = [];
  const avoid = plant.noAvoid !== true;
  const toPicture = (b: PixelBox): PixelBox => ({ x: b.x + x0, y: b.y + y0, width: b.width, height: b.height });
  const writes: Array<() => void> = [];
  const leader = (ax: number, ay: number, box: PixelBox): void => line(tile, ax + 0.5, ay + 0.5, box.x - 0.5, box.y + Math.floor(box.height / 2) + 0.5, colour('leader'));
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
      const anchor = point((minX + maxX) / 2, (minY + maxY) / 2);
      const [apx, apy] = toPixel((minX + maxX) / 2, (minY + maxY) / 2);
      const [ax, ay] = [Math.floor(tx(apx)), Math.floor(ty(apy))];
      const label = String(order);
      const w = textWidth(label, 1) + 2;
      const h = GLYPH_H + 2;
      const placed = placeLabel({ x: ax - Math.floor(w / 2), y: ay - Math.floor(h / 2), width: w, height: h }, taken, avoid);
      writes.push(() => {
        if (placed.moved) leader(ax, ay, placed.box);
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
        if (placed.moved) leader(anchor[0], anchor[1], placed.box);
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
  if (place.sheet || place.compare) {
    const when = request.animation === null ? 'setup' : `t=${legendTile.time.toFixed(3)} f${index}`;
    const label = place.compare ? `${build.tag} ${build.poser}${place.sheet ? ` ${when}` : ''}` : when;
    const ly = height - GLYPH_H - 2;
    const box: PixelBox = { x: 1, y: ly - 1, width: textWidth(label, 1) + 2, height: GLYPH_H + 2 };
    for (let y = box.y; y < box.y + box.height; y++) for (let x = box.x; x < box.x + box.width; x++) put(tile, x, y, BACKGROUND);
    text(tile, label, 2, ly, colour('label'));
    legendTile.label = { text: label, box: toPicture(box) };
  }
  return { tile, legend: legendTile, weighted, anyMesh };
}
