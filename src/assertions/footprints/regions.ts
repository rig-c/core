import { pageFootprint } from '../../atlas.ts';
import type { AtlasRegionEntry, AtlasRegionFacts } from '../facts/atlas_regions.ts';
import type { MeshEntry, MeshFacts } from '../facts/mesh_attachments.ts';
import type { RegionJoinFacts } from '../facts/region_joins.ts';
import { cross, earClip, type PagePoint } from './polygon.ts';

/** A region's rectangle on its page, as `pageFootprint` derives it (a turned region's is transposed). */
export interface PageRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** What one region draws. */
export interface RegionFootprint {
  readonly region: AtlasRegionEntry;
  readonly rect: PageRect;
  /** `true` when the footprint is the whole rectangle. */
  readonly whole: boolean;
  /** What draws it, as the failure sentence states it. */
  readonly drawn: string;
  /** Its convex pieces, each a loop of page points; one piece, the rectangle, when `whole`. */
  readonly pieces: ReadonlyArray<readonly PagePoint[]>;
}

/** The rectangle of a region on its page. */
export function pageRectOf(region: AtlasRegionEntry): PageRect {
  const foot = pageFootprint(region);
  return { x: region.x, y: region.y, width: foot.width, height: foot.height };
}

function rectPiece(r: PageRect): PagePoint[] {
  return [
    [r.x, r.y],
    [r.x + r.width, r.y],
    [r.x + r.width, r.y + r.height],
    [r.x, r.y + r.height],
  ];
}

/** A mesh's UV polygons over its own drawing — the hull loop, then each triangle — or why they cannot be read as polygons over its rectangle. */
function meshPolygons(mesh: MeshEntry): { loops: number[][] } | { why: string } {
  const uvs = mesh.regionUVs;
  const vertices = uvs.length / 2;
  const hull = mesh.hullLength / 2;
  if (uvs.length % 2 !== 0 || !Number.isInteger(hull) || hull < 3 || hull > vertices) return { why: `mesh "${mesh.placeholder}" states a hull of ${hull} over ${vertices} vertex(es)` };
  // The runtime keeps the raw UV values. A null or string cannot stand for a
  // numeric texel coordinate, and iteration also sees holes that `some` skips.
  for (const n of uvs) {
    if (typeof n !== 'number' || !(n >= 0 && n <= 1)) return { why: `mesh "${mesh.placeholder}"'s UVs leave 0..1, so it samples outside its own rectangle` };
  }
  const { triangles } = mesh;
  const loops: number[][] = [uvs.slice(0, 2 * hull)];
  for (let t = 0; t < triangles.length; t += 3) {
    const indices = [triangles[t], triangles[t + 1], triangles[t + 2]];
    if (indices.some((index) => !Number.isInteger(index) || index < 0 || index >= vertices)) {
      return { why: `mesh "${mesh.placeholder}"'s triangles do not index its ${vertices} vertex(es)` };
    }
    const [a, b, c] = indices;
    loops.push([uvs[2 * a], uvs[2 * a + 1], uvs[2 * b], uvs[2 * b + 1], uvs[2 * c], uvs[2 * c + 1]]);
  }
  return { loops };
}

// Each field is a name from the skeleton and may contain a delimiter.
const keyOf = (skin: string, slot: string, placeholder: string): string => JSON.stringify([skin, slot, placeholder]);

/**
 * Every region's footprint, in the atlas's region order. `meshes` is `null`
 * where the skeleton did not load (the round trip's own failure is A00's): then
 * which region a mesh draws is not known, and every footprint is its rectangle.
 */
export function regionFootprints({ atlas }: AtlasRegionFacts, { joins }: RegionJoinFacts, meshes: MeshFacts | null): RegionFootprint[] {
  if (atlas === null) return [];
  const rectOf = (region: AtlasRegionEntry, drawn: string): RegionFootprint => {
    const rect = pageRectOf(region);
    return { region, rect, whole: true, drawn, pieces: [rectPiece(rect)] };
  };
  if (meshes === null || joins === null) {
    const why = meshes === null ? 'the skeleton did not load, so what draws it is not known' : 'the skeleton did not parse, so what draws it is not known';
    return atlas.regions.map((region) => rectOf(region, `its whole rectangle (${why})`));
  }
  const unread = joins.find((join) => join.lookups === null);
  if (unread !== undefined) {
    const why = `skin "${unread.skin}" slot "${unread.slot}" entry "${unread.placeholder}" states a sequence whose frames cannot be read, so which regions a mesh reaches is not known`;
    return atlas.regions.map((region) => rectOf(region, `its whole rectangle (${why})`));
  }
  const meshAt = new Map<string, MeshEntry>();
  for (const mesh of meshes.meshes) {
    const key = keyOf(mesh.skin, mesh.slot, mesh.placeholder);
    if (!meshAt.has(key)) meshAt.set(key, mesh);
  }
  /** Per region drawn: the meshes over it, or the reason it is a rectangle. */
  const uses = new Map<AtlasRegionEntry, { meshes: MeshEntry[]; rect: string | null }>();
  for (const join of joins) {
    const mesh = meshAt.get(keyOf(join.skin, join.slot, join.placeholder));
    for (const name of join.lookups ?? []) {
      const region = atlas.findRegion(name);
      if (region === null) continue; // A08 names a lookup that finds no region
      const use = uses.get(region) ?? { meshes: [], rect: null };
      uses.set(region, use);
      if (mesh === undefined) use.rect ??= `its whole rectangle, which region attachment "${join.placeholder}" (skin "${join.skin}", slot "${join.slot}") draws`;
      else use.meshes.push(mesh);
    }
  }
  return atlas.regions.map((region) => {
    const use = uses.get(region);
    if (use === undefined) return rectOf(region, 'its whole rectangle, which no attachment draws');
    if (use.rect !== null) return rectOf(region, use.rect);
    if (region.degrees !== 0) return rectOf(region, `its whole rectangle (it is turned ${region.degrees} degrees, and a hull is not turned here)`);
    const pieces: PagePoint[][] = [];
    const left = region.x - region.offsetX;
    const top = region.y - (region.originalHeight - region.offsetY - region.height);
    for (const mesh of use.meshes) {
      const read = meshPolygons(mesh);
      if ('why' in read) return rectOf(region, `its whole rectangle (${read.why})`);
      read.loops.forEach((loop, i) => {
        const points: PagePoint[] = [];
        for (let k = 0; k + 1 < loop.length; k += 2) points.push([left + loop[k] * region.originalWidth, top + loop[k + 1] * region.originalHeight]);
        if (i === 0) pieces.push(...earClip(points));
        else if (cross(points[0], points[1], points[2]) !== 0) pieces.push(points);
      });
    }
    const named = use.meshes.map((m) => `"${m.placeholder}" (skin "${m.skin}", slot "${m.slot}")`);
    const drawn = named.length === 1 ? `the hull of mesh ${named[0]}` : `the hulls of meshes ${named.join(', ')}`;
    return { region, rect: pageRectOf(region), whole: false, drawn, pieces };
  });
}
