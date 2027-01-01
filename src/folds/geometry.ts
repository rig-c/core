import { DEGENERATE_SHARE } from './constants.ts';
import type { FoldBox, FoldExtent, FoldPlant, FoldRest, SetupFaults } from './types.ts';

type Space = 'setup world' | 'setup UV' | 'posed world';

function refuse(rest: FoldRest, detail: string): never {
  throw new Error(`FOLDS_GEOMETRY_INVALID: slot ${JSON.stringify(rest.slot)} mesh ${JSON.stringify(rest.attachment)}: ${detail}`);
}

function triangleCount(rest: FoldRest): number {
  const { vertices, triangles } = rest;
  if (vertices.length % 2 !== 0) refuse(rest, `setup world has ${vertices.length} coordinates; required x, y pairs`);
  if (triangles.length % 3 !== 0) refuse(rest, `triangles has ${triangles.length} indices; required complete index triplets`);
  const count = vertices.length / 2;
  for (let i = 0; i < triangles.length; i++) {
    const v = triangles[i];
    if (!Number.isInteger(v) || v < 0 || v >= count) {
      refuse(rest, `triangles[${i}] is ${v}; required a whole vertex index in [0, ${count})`);
    }
  }
  return triangles.length / 3;
}

function coordinate(rest: FoldRest, xy: readonly number[], i: number, space: Space): number {
  const value = xy[i];
  if (!Number.isFinite(value)) refuse(rest, `${space} coordinate[${i}] is ${value}; required a finite number`);
  return value;
}

/** Twice the signed area of triangle `t` in `xy` (`x, y` per vertex). */
function cross2(rest: FoldRest, xy: readonly number[], t: number, space: Space): number {
  const { triangles } = rest;
  const a = triangles[3 * t] * 2;
  const b = triangles[3 * t + 1] * 2;
  const c = triangles[3 * t + 2] * 2;
  const twice = (xy[b] - xy[a]) * (xy[c + 1] - xy[a + 1]) - (xy[c] - xy[a]) * (xy[b + 1] - xy[a + 1]);
  if (!Number.isFinite(twice)) refuse(rest, `${space} triangle ${t} has doubled signed area ${twice}; required a finite number`);
  return twice;
}

/** The longest edge of triangle `t` in `xy`. */
function longestEdge(rest: FoldRest, xy: readonly number[], t: number, space: Space): number {
  const { triangles } = rest;
  const ids = [triangles[3 * t] * 2, triangles[3 * t + 1] * 2, triangles[3 * t + 2] * 2];
  let most = 0;
  for (const [i, j] of [[0, 1], [1, 2], [2, 0]] as const) {
    const dx = xy[ids[j]] - xy[ids[i]];
    const dy = xy[ids[j] + 1] - xy[ids[i] + 1];
    let length = Math.sqrt(dx * dx + dy * dy);
    if (!Number.isFinite(length)) {
      // Squaring can overflow while the length itself is representable.
      const scale = Math.max(Math.abs(dx), Math.abs(dy));
      const x = dx / scale;
      const y = dy / scale;
      length = scale * Math.sqrt(x * x + y * y);
      if (!Number.isFinite(length)) refuse(rest, `${space} triangle ${t} has a non-finite edge length; required a finite number`);
    }
    most = Math.max(most, length);
  }
  return most;
}

/** The largest coordinate magnitude in `xy` — what the rounding of every number in it is relative to. */
function magnitude(rest: FoldRest, xy: readonly number[], space: Space): number {
  let most = 0;
  for (let i = 0; i < xy.length; i++) most = Math.max(most, Math.abs(coordinate(rest, xy, i, space)));
  return most;
}

/**
 * The sign of triangle `t`'s area in `xy`: +1, −1, or 0 when it is degenerate
 * — its height over its longest edge at most `share` (`DEGENERATE_SHARE`
 * unplanted) of `scale`.
 */
function orientation(twice: number, edge: number, scale: number, share: number): -1 | 0 | 1 {
  if (edge === 0 || Math.abs(twice) / edge <= share * scale) return 0;
  return twice > 0 ? 1 : -1;
}

/** A mesh's setup reading: each triangle's world sign at the setup pose, and the triangles reported as setup faults. */
export interface SetupReading {
  /** Per triangle: +1 or −1, its world sign at the setup pose; 0 for a setup fault (never counted). */
  signs: Int8Array;
  faults: SetupFaults;
}

/** The setup reading of one mesh — see `reading.ts` for what degenerate and inverted mean. */
export function setupReading(rest: FoldRest, plant: FoldPlant = {}): SetupReading {
  const count = triangleCount(rest);
  const share = plant.degenerateShare ?? DEGENERATE_SHARE;
  const signs = new Int8Array(count);
  const world: number[] = [];
  const uvSigns: number[] = [];
  const worldScale = magnitude(rest, rest.vertices, 'setup world');
  const uvs = rest.uvs?.length === rest.vertices.length ? rest.uvs : undefined;
  const uvScale = uvs === undefined ? 0 : magnitude(rest, uvs, 'setup UV');
  let sense = 0;
  const degenerate: number[] = [];
  for (let t = 0; t < count; t++) {
    const twice = cross2(rest, rest.vertices, t, 'setup world');
    const w = orientation(twice, longestEdge(rest, rest.vertices, t, 'setup world'), worldScale, share);
    const u = uvs === undefined ? 1 : orientation(cross2(rest, uvs, t, 'setup UV'), longestEdge(rest, uvs, t, 'setup UV'), uvScale, share);
    world.push(w);
    uvSigns.push(u);
    if (w === 0 || u === 0) {
      degenerate.push(t);
      continue;
    }
    sense += w * u * Math.abs(twice);
  }
  const inverted: number[] = [];
  for (let t = 0; t < count; t++) {
    if (world[t] === 0 || uvSigns[t] === 0) continue;
    // A mesh whose two senses weigh exactly the same has no rest to be inverted against: none is flagged.
    if (sense !== 0 && Math.sign(world[t] * uvSigns[t]) !== Math.sign(sense)) {
      inverted.push(t);
      continue;
    }
    signs[t] = world[t];
  }
  if (plant.countSetupFaults) {
    for (let t = 0; t < count; t++) signs[t] = world[t] === 0 ? 1 : world[t];
  }
  return { signs, faults: { degenerate, inverted } };
}

/** The triangles of one mesh folded at one pose, ascending — `vertices` posed, `setup` its setup reading. */
export function foldedAt(rest: FoldRest, setup: SetupReading, vertices: readonly number[], plant: FoldPlant = {}): number[] {
  if (vertices.length !== rest.vertices.length) {
    throw new Error(
      `slot "${rest.slot}" mesh "${rest.attachment}": the rest table states ${rest.vertices.length / 2} vertices, the pose ${vertices.length / 2} — the poser disagrees with itself`,
    );
  }
  const scale = magnitude(rest, vertices, 'posed world');
  const share = plant.degenerateShare ?? DEGENERATE_SHARE;
  const out: number[] = [];
  for (let t = 0; t < setup.signs.length; t++) {
    const before = setup.signs[t];
    if (before === 0) continue;
    const now = orientation(cross2(rest, vertices, t, 'posed world'), longestEdge(rest, vertices, t, 'posed world'), scale, share);
    if (now === 0) continue;
    if (plant.signFlipped ? now === before : now === -before) out.push(t);
  }
  return out;
}

/** A mesh's area at the setup pose: every triangle's unsigned area in the rest table, summed in index order. */
export function setupArea(rest: FoldRest): number {
  const count = triangleCount(rest);
  let area = 0;
  for (let t = 0; t < count; t++) {
    area += Math.abs(cross2(rest, rest.vertices, t, 'setup world')) / 2;
    if (!Number.isFinite(area)) refuse(rest, `setup triangle ${t} makes the unsigned area sum ${area}; required a finite number`);
  }
  return area;
}

/**
 * Where `triangles` of one mesh are at one pose and how big they are: the world
 * box of their posed vertices, and their summed setup-pose area, alone and as a
 * share of `meshArea` (`setupArea(rest)`). `null` for no triangle.
 *
 * ⭐ The box is the pose's and the area is the setup pose's, on purpose. The box
 * answers "where is it in this frame" — it is what a picture is framed to. The
 * area answers "how much of the art is turned over", and a folded triangle's
 * posed area cannot: it passes through 0 at the frame the triangle turns, so one
 * triangle reads a different size on every frame it is folded and none of them
 * says how much art it carries.
 */
export function foldExtent(
  rest: FoldRest,
  vertices: readonly number[],
  triangles: readonly number[],
  meshArea: number,
  plant: FoldPlant = {},
): FoldExtent | null {
  if (triangles.length === 0) return null;
  const box: FoldBox = [Infinity, Infinity, -Infinity, -Infinity];
  const take = (v: number): void => {
    const x = coordinate(rest, vertices, 2 * v, 'posed world');
    const y = coordinate(rest, vertices, 2 * v + 1, 'posed world');
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  };
  if (plant.boxWholeMesh) for (let v = 0; v < vertices.length / 2; v++) take(v);
  let area = 0;
  for (const t of triangles) {
    if (!Number.isInteger(t) || t < 0 || 3 * t + 2 >= rest.triangles.length) {
      refuse(rest, `folded triangle index is ${t}; required a whole index into the setup triangle table`);
    }
    if (!plant.boxWholeMesh) for (let k = 0; k < 3; k++) take(rest.triangles[3 * t + k]);
    area += Math.abs(plant.areaPosed ? cross2(rest, vertices, t, 'posed world') : cross2(rest, rest.vertices, t, 'setup world')) / 2;
    if (!Number.isFinite(area)) refuse(rest, `folded triangle ${t} makes the unsigned area sum ${area}; required a finite number`);
  }
  if (!Number.isFinite(meshArea)) refuse(rest, `mesh area is ${meshArea}; required a finite number`);
  const share = meshArea > 0 ? area / meshArea : 0;
  if (!Number.isFinite(share)) refuse(rest, `folded area ${area} over mesh area ${meshArea} gives share ${share}; required a finite number`);
  return { box, area, share };
}
