import type { RGBA } from '../../../tools/plate.ts';
import type { Frame } from '../../render_shared.ts';
import type { Gathered } from '../gather.ts';
import { InspectError, type LegendDensitySlot, type LegendMesh, WEIGHT_FLOOR, colour } from '../contract.ts';
import { densityAt, fillTriangle, heatTriangle } from '../heat.ts';
import { edgesOf, restKey } from '../mesh.ts';
import type { TileDrawing } from './coordinates.ts';
import { drawFolds } from './folds.ts';

/** Draw density, weight heat, folds, mesh edges and hulls in that order. */
export function drawMeshViews(drawing: TileDrawing, build: Gathered, frame: Frame, slotsOut: ReadonlySet<string>, notes: string[]): { weighted: boolean; anyMesh: boolean } {
  const { tile, legendTile, request, place, plant, toPixel, project, tx, ty, drawLine } = drawing;
  const { first } = place;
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
      const subject = `slot "${shown.slot}" attachment "${shown.attachment}"`;
      for (let v = 0; v < shown.vertices.length; v += 2) {
        pixel.push(...project(shown.vertices[v], shown.vertices[v + 1], `${subject} vertex ${v / 2}`));
      }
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
    if (request.show.includes('folds')) drawFolds(drawing, frame, build.rest, slotsOut, notes);
    for (const entry of legendTile.meshes) {
      if (entry.kind !== 'mesh') continue;
      anyMesh = true;
      const at = (v: number): [number, number] => [tx(entry.pixel[2 * v]) + mx, ty(entry.pixel[2 * v + 1]) + my];
      const subject = `slot "${entry.slot}" attachment "${entry.attachment}"`;
      if (request.show.includes('mesh')) {
        for (const [p, q] of entry.edges) drawLine(at(p), at(q), colour('mesh'), `${subject} mesh edge ${p}-${q}`);
      }
      if (request.show.includes('hull')) {
        const hull = entry.hull ?? 0;
        const ring: Array<[number, number]> = plant.hullAllEdges ? entry.edges : Array.from({ length: hull }, (_, i): [number, number] => [i, (i + 1) % hull]);
        for (const [p, q] of ring) drawLine(at(p), at(q), colour('hull'), `${subject} hull edge ${p}-${q}`);
      }
    }
  }
  return { weighted, anyMesh };
}
