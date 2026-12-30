import { Plate, type RGBA } from '../../tools/plate.ts';
import { DENSITY_RAMP, InspectError, type InspectPlant, type LegendDensity, type LegendDensitySlot, WEIGHT_FLOOR, WEIGHT_RAMP } from './contract.ts';
import { put } from './drawing.ts';
import type { AttachmentPose, AttachmentRest } from '../render_shared.ts';
import { type VertexWeights, restKey } from './mesh.ts';

/** The ramp's colour at `weight` (clamped to 0..1): linear between the two stops either side, each channel rounded. */
export function rampColour(weight: number): RGBA {
  const w = Math.min(1, Math.max(0, weight));
  for (let i = 0; i + 1 < WEIGHT_RAMP.length; i++) {
    const lo = WEIGHT_RAMP[i];
    const hi = WEIGHT_RAMP[i + 1];
    if (w > hi.weight) continue;
    const t = (w - lo.weight) / (hi.weight - lo.weight);
    return [0, 1, 2, 3].map((c) => Math.round(lo.rgba[c] + (hi.rgba[c] - lo.rgba[c]) * t)) as RGBA;
  }
  return [...WEIGHT_RAMP[WEIGHT_RAMP.length - 1].rgba] as RGBA;
}

/**
 * The heat over one triangle: every pixel whose centre the triangle holds,
 * painted the ramp's colour at the barycentric blend of its corners' weights —
 * so a pixel whose centre is a vertex is that vertex's weight exactly.
 */
export function heatTriangle(plate: Plate, p: ReadonlyArray<[number, number]>, w: readonly number[]): void {
  const [[x0, y0], [x1, y1], [x2, y2]] = p;
  const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  if (area === 0 || w.every((v) => v < WEIGHT_FLOOR)) return;
  const left = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
  const right = Math.min(plate.width - 1, Math.floor(Math.max(x0, x1, x2)));
  const top = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
  const bottom = Math.min(plate.height - 1, Math.floor(Math.max(y0, y1, y2)));
  // A pixel centre ON a vertex or an edge is inside: posed vertices carry float noise of ~1e-7 world units, which
  // must not leave the pixel under a vertex unpainted. In barycentric units, so it is the same share of every triangle.
  const inside = -1e-6;
  for (let py = top; py <= bottom; py++) {
    for (let px = left; px <= right; px++) {
      const cx = px + 0.5;
      const cy = py + 0.5;
      const b0 = ((x1 - cx) * (y2 - cy) - (x2 - cx) * (y1 - cy)) / area;
      const b1 = ((x2 - cx) * (y0 - cy) - (x0 - cx) * (y2 - cy)) / area;
      const b2 = 1 - b0 - b1;
      if (b0 < inside || b1 < inside || b2 < inside) continue;
      const weight = b0 * w[0] + b1 * w[1] + b2 * w[2];
      if (weight < WEIGHT_FLOOR) continue;
      put(plate, px, py, rampColour(weight));
    }
  }
}

/**
 * The density ramp's colour at `ratio`: interpolated in log₂ of the ratio
 * between the two stops either side, each channel rounded, clamped to the end
 * stops. `linear` is the mutant's reading — interpolated in the ratio itself.
 */
export function densityColour(ratio: number, linear = false): RGBA {
  const at = (r: number): number => (linear ? r : Math.log2(r));
  const first = DENSITY_RAMP[0];
  const last = DENSITY_RAMP[DENSITY_RAMP.length - 1];
  if (ratio <= first.ratio) return [...first.rgba] as RGBA;
  if (ratio >= last.ratio) return [...last.rgba] as RGBA;
  for (let i = 0; i + 1 < DENSITY_RAMP.length; i++) {
    const lo = DENSITY_RAMP[i];
    const hi = DENSITY_RAMP[i + 1];
    if (ratio > hi.ratio) continue;
    const t = (at(ratio) - at(lo.ratio)) / (at(hi.ratio) - at(lo.ratio));
    return [0, 1, 2, 3].map((c) => Math.round(lo.rgba[c] + (hi.rgba[c] - lo.rgba[c]) * t)) as RGBA;
  }
  return [...last.rgba] as RGBA;
}

/** A posed attachment's area: the sum of its triangles' absolute areas, in the units its vertices are in. */
export function trianglesArea(vertices: readonly number[], triangles: readonly number[]): number {
  let sum = 0;
  for (let t = 0; t + 2 < triangles.length; t += 3) {
    const [a, b, c] = [triangles[t] * 2, triangles[t + 1] * 2, triangles[t + 2] * 2];
    sum += Math.abs((vertices[b] - vertices[a]) * (vertices[c + 1] - vertices[a + 1]) - (vertices[c] - vertices[a]) * (vertices[b + 1] - vertices[a + 1])) / 2;
  }
  return sum;
}

/** The bounding box of the vertices, as an area — the density mutant's wrong reading of a part's size. */
function boxArea(vertices: readonly number[]): number {
  const xs = vertices.filter((_, i) => i % 2 === 0);
  const ys = vertices.filter((_, i) => i % 2 === 1);
  return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
}

/** Every pixel whose centre the triangle holds, painted one colour — the heat's inside test. */
export function fillTriangle(plate: Plate, p: ReadonlyArray<[number, number]>, rgba: RGBA): void {
  const [[x0, y0], [x1, y1], [x2, y2]] = p;
  const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  if (area === 0) return;
  const left = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
  const right = Math.min(plate.width - 1, Math.floor(Math.max(x0, x1, x2)));
  const top = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
  const bottom = Math.min(plate.height - 1, Math.floor(Math.max(y0, y1, y2)));
  const inside = -1e-6;
  for (let py = top; py <= bottom; py++) {
    for (let px = left; px <= right; px++) {
      const cx = px + 0.5;
      const cy = py + 0.5;
      const b0 = ((x1 - cx) * (y2 - cy) - (x2 - cx) * (y1 - cy)) / area;
      const b1 = ((x2 - cx) * (y0 - cy) - (x0 - cx) * (y2 - cy)) / area;
      if (b0 < inside || b1 < inside || 1 - b0 - b1 < inside) continue;
      put(plate, px, py, rgba);
    }
  }
}

/**
 * The density table at one pose: every region and mesh the pose shows, in the
 * posed draw order, with the figure's totals over all of them — the slot filter
 * decides which rows are listed and painted, never what the figure is. Read,
 * never filled in: a part whose posed area is 0 has no density and says why,
 * and a figure with no area has none either.
 */
export function densityAt(
  attachments: readonly AttachmentPose[],
  rest: ReadonlyMap<string, AttachmentRest>,
  weights: (slot: string, attachment: string) => VertexWeights | string,
  boneOrder: readonly string[],
  slotsOut: ReadonlySet<string>,
  plant: InspectPlant,
): LegendDensity {
  const rows: Array<LegendDensitySlot & { kept: boolean }> = [];
  for (const [order, shown] of attachments.entries()) {
    const r = rest.get(restKey(shown.slot, shown.attachment));
    if (r === undefined) throw new Error(`slot "${shown.slot}" attachment "${shown.attachment}": the rest table has no entry for it — the poser disagrees with itself`);
    const read = weights(shown.slot, shown.attachment);
    if (typeof read === 'string') throw new InspectError(`--show density: ${read}`);
    const named = new Set<string>();
    for (const run of read) for (const [bone, w] of run) if (w > 0) named.add(bone);
    const boneNames = boneOrder.filter((b) => named.has(b));
    const triangles = r.triangles.length / 3;
    const area = plant.densityAreaOfBox ? boxArea(shown.vertices) : trianglesArea(shown.vertices, r.triangles);
    rows.push({
      order,
      slot: shown.slot,
      attachment: shown.attachment,
      kind: r.kind,
      alpha: shown.color[3],
      vertices: shown.vertices.length / 2,
      triangles,
      hull: r.kind === 'mesh' ? (r.hull ?? null) : null,
      area,
      trianglesPerArea: area > 0 ? triangles / area : null,
      ratio: null,
      rgba: null,
      bones: boneNames.length,
      boneNames,
      why: area > 0 ? null : 'its posed area is 0 — every triangle collapsed to a line or a point at this pose (a scale of 0 does), so it covers nothing and has no density',
      kept: !slotsOut.has(shown.slot),
    });
  }
  const over = plant.densityTotalsFiltered ? rows.filter((r) => r.kept) : rows;
  const triangles = over.reduce((n, r) => n + r.triangles, 0);
  const area = over.reduce((n, r) => n + r.area, 0);
  const figurePerArea = area > 0 ? triangles / area : null;
  const figure = {
    slots: over.length,
    triangles,
    area,
    trianglesPerArea: figurePerArea,
    why: figurePerArea !== null ? null : over.length === 0 ? 'the pose shows no region or mesh' : "every part's posed area is 0, so the figure covers nothing and has no density",
  };
  const slots: LegendDensitySlot[] = [];
  for (const { kept, ...row } of rows) {
    if (!kept) continue;
    if (row.trianglesPerArea !== null && figurePerArea !== null) {
      row.ratio = plant.densityRatioInverted ? figurePerArea / row.trianglesPerArea : row.trianglesPerArea / figurePerArea;
      row.rgba = [...densityColour(row.ratio, plant.densityLinearRamp === true)];
    } else if (row.why === null) {
      row.why = `the figure has no density: ${figure.why ?? ''}`;
    }
    slots.push(row);
  }
  return { figure, slots };
}
