import type { ModelAtlasRect, ModelVertices } from '../../model.ts';
import type { CoreWorld } from '../world.ts';
import { poseClipped, REGION_TRIANGLES, REGION_UVS, type CoreClippedRow, type DrawStep, type ShapeClipper, type TriangleClipper } from '../clipping.ts';
import { deformedVertices } from '../deform/arrays.ts';
import type { CoreGeometry, CoreRegionGeometry } from './geometry.ts';
import { deformedWorldVertices, EXACT_COORDS, worldVertices, type DeformedVertexPoser, type VertexPoser } from './positions.ts';
import { cornersOf, type RegionPoser } from './region.ts';

/** One row of `setup.attachments`: `[slot, attachment, kind, vertices]`, the oracle's row. */
export type CoreAttachmentRow = [string, string, 'region' | 'mesh', Array<number | null>];
/** One row of `setup.clips`: `[slot, attachment, end, polygon]`, the oracle's row. */
export type CoreClipRow = [string, string, string | null, Array<number | null>];

/** One slot as the construct reads it: its name and bone, and what it shows — the record's name, kind and geometry — or nothing. */
export interface ShownGeometry {
  slot: string;
  bone: string;
  /** The name the oracle's row carries (`shownRow`). */
  name: string;
  placeholder: string;
  skin: string;
  geometry: CoreGeometry;
  /** The deform array a deform timeline set on the slot (`../deform.ts`), or none. */
  deform?: readonly number[];
  /** The frame a sequence timeline set on a region's series (`../deform.ts`), or none: the setup frame. */
  frame?: number;
}

/**
 * A row's numbers: `values` through `round`, as `values.map(round)` writes
 * them — and `values` itself, not a copy, where `round` leaves every one of
 * them the same number (`Object.is`, so a `-0` the round writes as `0` is a
 * change). Issue #1530: the raw entry's `rawNumber` is the identity on every
 * finite double but `-0`, so on every pose that drew a finite attachment the
 * map was a second array of the same numbers, per attachment per pose. The
 * array handed in is the poser's own (`regionCorners` and `worldVertices`
 * build a fresh one per call, and so does the deform path's
 * `deformedWorldVertices`), held by nothing but this call, so the row may own it; the
 * draw walk's step reads the same array and writes nothing into it
 * (`DrawStep`'s arrays are readonly). A planted poser that hands out an array
 * it keeps is the shape the core suite's retained-frame control plants.
 */
export function roundedRow(values: number[], round: (v: number) => number | null): Array<number | null> {
  for (let i = 0; i < values.length; i++) {
    const r = round(values[i]);
    if (Object.is(r, values[i])) continue;
    const out: Array<number | null> = values.slice(0, i);
    out.push(r);
    for (let j = i + 1; j < values.length; j++) out.push(round(values[j]));
    return out;
  }
  return values;
}

/** Resolves a linked mesh's source to its vertex array, or names why not. */
export type SourceOf = (skin: string, slot: string, source: string) => ModelVertices | string;

/**
 * What the draw walk of `../clipping.ts` needs past the shown records: the
 * draw order (every slot, showing something or not — a clip ends at a slot
 * whatever it shows), the active bones, and a mesh's `uvs` and `triangles`
 * by where a linked mesh's source is filed.
 */
export interface DrawWalk {
  order: readonly string[];
  active: ReadonlySet<string>;
  meshOf: (skin: string, slot: string, source: string) => { uvs: readonly number[]; triangles: readonly number[] } | undefined;
  clip?: TriangleClipper;
  /** What the drawn rows are cut through (`clipThrough`), replaceable by the render suite's plants. */
  through?: ShapeClipper;
}

/**
 * The two blocks from the slots' shown records, in slot order, every number
 * through `round` (the oracle's, `gridRound` in `../index.ts`), or — for
 * `attachments` — the reason it is absent: a shown region whose rectangle is
 * `null` (`../vertices.ts`'s ⛔), every one named. With `draw`, also the `clipped`
 * block (issue #964, `../clipping.ts`) from the unrounded geometry, or why it
 * is absent.
 */
export function poseGeometry(
  shown: readonly ShownGeometry[],
  world: ReadonlyMap<string, CoreWorld>,
  sourceOf: SourceOf,
  round: (v: number) => number | null,
  plant: { region?: RegionPoser; vertices?: VertexPoser; deformedVertices?: DeformedVertexPoser } = {},
  draw?: DrawWalk,
): { attachments: CoreAttachmentRow[] | null; attachmentsWhy: string | null; clips: CoreClipRow[]; clipped: CoreClippedRow[] | null; clippedWhy: string | null; drawnClipped: CoreClippedRow[] | null; drawnClippedWhy: string | null } {
  const vertices = plant.vertices ?? worldVertices;
  const deformPoser = plant.deformedVertices ?? deformedWorldVertices;
  const attachments: CoreAttachmentRow[] = [];
  const clips: CoreClipRow[] = [];
  const nulls: string[] = [];
  // Issue #1530: the draw walk cuts drawn attachments through the clips the pose shows, and with none shown it cuts nothing — `poseClipped`
  // over a walk with no clip step returns no row and no reason — so the walk's steps are built only where a clip is shown.
  const walked = draw !== undefined && shown.some((s) => s.geometry.kind === 'clipping');
  const steps = new Map<string, DrawStep>();
  for (const s of shown) {
    const bone = world.get(s.bone);
    if (bone === undefined) throw new Error(`slot "${s.slot}": bone "${s.bone}" has no world transform`);
    const g = s.geometry;
    // A deform array replaces the stored vertices, its coordinates read as they are (`../deform.ts`).
    // Unplanted, the deformed positions are read in one pass (`deformedWorldVertices`, issue #1530) rather than through a deformed copy of the array.
    const deform = s.deform;
    const drawn = (v: ModelVertices): number[] => (deform === undefined ? vertices(v, bone, world) : plant.vertices === undefined || plant.deformedVertices !== undefined ? deformPoser(v, deform, bone, world) : vertices(deformedVertices(v, deform), bone, world, EXACT_COORDS));
    if (g.kind === 'region') {
      const rect = s.frame === undefined ? g.region.atlas : (g.region.frames?.[s.frame] ?? g.region.atlas);
      if (rect === null) {
        nulls.push(`slot "${s.slot}" shows region "${s.name}" (skin "${s.skin}", placeholder "${s.placeholder}")`);
        continue;
      }
      // The record's own geometry wherever the rectangle drawn is its own (no series frame): the same fields, without a copy per pose.
      const geometry = rect === g.region.atlas ? (g.region as CoreRegionGeometry & { atlas: ModelAtlasRect }) : { ...g.region, atlas: rect };
      const corners = plant.region === undefined
        ? cornersOf(geometry, bone, s)
        : plant.region(geometry, bone);
      attachments.push([s.slot, s.name, 'region', roundedRow(corners, round)]);
      if (walked) steps.set(s.slot, { slot: s.slot, kind: 'draw', attachment: s.name, vertices: corners, triangles: REGION_TRIANGLES, uvs: REGION_UVS });
    } else if (g.kind === 'mesh') {
      const world = drawn(g.vertices);
      attachments.push([s.slot, s.name, 'mesh', roundedRow(world, round)]);
      if (walked) steps.set(s.slot, { slot: s.slot, kind: 'draw', attachment: s.name, vertices: world, triangles: g.triangles, uvs: g.uvs });
    } else if (g.kind === 'linkedmesh') {
      const source = sourceOf(g.skin, g.slot, g.source);
      if (typeof source === 'string') throw new Error(`slot "${s.slot}": ${source} (readModel refuses it first)`);
      const world = drawn(source);
      attachments.push([s.slot, s.name, 'mesh', roundedRow(world, round)]);
      // A linked mesh draws its source's triangles over its source's UVs.
      const mesh = draw?.meshOf(g.skin, g.slot, g.source);
      if (draw !== undefined && mesh === undefined) throw new Error(`slot "${s.slot}": the linked mesh's source "${g.source}" carries no triangles (readModel refuses it first)`);
      if (walked && mesh !== undefined) steps.set(s.slot, { slot: s.slot, kind: 'draw', attachment: s.name, vertices: world, triangles: mesh.triangles, uvs: mesh.uvs });
    } else if (g.kind === 'clipping') {
      const polygon = drawn(g.vertices);
      clips.push([s.slot, s.name, g.end, roundedRow(polygon, round)]);
      steps.set(s.slot, { slot: s.slot, kind: 'clip', attachment: s.name, active: draw?.active.has(s.bone) ?? false, end: g.end, polygon, inverse: g.inverse, convex: g.convex });
    }
  }
  const attachmentsWhy = nulls.length === 0
    ? null
    : `${nulls.join('; ')} — the model states the build had no atlas rectangle for it (atlas: null), and its corners read the trim and original size; a trim of 0 is not assumed`;
  let clipped: CoreClippedRow[] | null = null;
  let clippedWhy: string | null = draw === undefined ? 'the draw order was not given' : attachmentsWhy;
  let drawnClipped: CoreClippedRow[] | null = null;
  let drawnClippedWhy: string | null = clippedWhy;
  if (draw !== undefined && attachmentsWhy === null && !walked) {
    clipped = [];
    clippedWhy = null;
    drawnClipped = [];
    drawnClippedWhy = null;
  } else if (draw !== undefined && attachmentsWhy === null) {
    const walk = draw.order.map((slot): DrawStep => steps.get(slot) ?? { slot, kind: 'none' });
    const posed = poseClipped(walk, round, draw.clip, draw.through);
    clipped = posed.rows;
    clippedWhy = posed.why;
    drawnClipped = posed.drawn;
    drawnClippedWhy = posed.drawnWhy;
  }
  return { attachments: attachmentsWhy === null ? attachments : null, attachmentsWhy, clips, clipped, clippedWhy, drawnClipped, drawnClippedWhy };
}
