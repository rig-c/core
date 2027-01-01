import type { RGBA } from '../../../tools/plate.ts';
import type { AttachmentRest, Frame } from '../../render_shared.ts';
import { extentText, foldExtent, foldedAt, setupArea, setupReading } from '../../folds.ts';
import { FOLD_COLOUR } from '../contract.ts';
import { fillTriangle } from '../heat.ts';
import { restKey } from '../mesh.ts';
import type { TileDrawing } from './coordinates.ts';

/** Fill turned-over triangles over the heat and under the mesh edges. */
export function drawFolds(drawing: TileDrawing, frame: Frame, restTable: ReadonlyMap<string, AttachmentRest>, slotsOut: ReadonlySet<string>, notes: string[]): void {
  const { tile, legendTile, request, place, plant, toPixel, tx, ty } = drawing;
  const { first } = place;
  legendTile.folds = [];
  for (const shown of frame.attachments ?? []) {
    if (slotsOut.has(shown.slot)) continue;
    const rest = restTable.get(restKey(shown.slot, shown.attachment));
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
