import type { PackFootprint } from './packing.ts';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumberList = (v: unknown): v is number[] => Array.isArray(v) && v.every((n) => typeof n === 'number' && Number.isFinite(n));

/**
 * What every packed region's attachments draw, read off the `skeleton.json` the
 * build emitted — the footprints `shape: 'polygon'` packs by (issue #1099).
 *
 * The emitted text and not the model, because the footprint has to be what the
 * runtime will sample: the mesh's UVs as the file writes them.
 *
 *   * The region an attachment samples is its `path`, else its `name`, else its
 *     key — the runtime's rule — and a `sequence` samples `that + (start +
 *     frame)` zero-padded to `digits`, for every frame (`start` 1 and `digits` 0
 *     when the file omits them, the parser's defaults).
 *   * A **region** attachment's footprint is its rectangle (`null` here).
 *   * A **mesh**'s is the polygon of its first `hull` vertices, closed from the
 *     last back to the first, and each of its triangles — the hull is the outer
 *     loop of the triangles' union, so for a well-formed mesh the triangles add
 *     nothing, and for one whose triangles reach outside its loop they protect
 *     what is drawn. In the region's own texels: `(u · width, v · height)`.
 *   * A **linked mesh** draws its source's geometry over its own region: the
 *     mesh keyed `source` (`parent` before 4.3) in the slot `slot` names (its
 *     own by default) of the skin `skin` names (`default` by default).
 *   * A region with **any** rectangle use is a rectangle, and so is every
 *     region whose drawing cannot be read as a polygon here — a mesh whose UVs
 *     leave 0..1 (it samples outside its own rectangle, which only the
 *     rectangle keeps the same), a hull or triangle list that does not index its
 *     vertices, a link whose source is not a mesh. Several meshes over one
 *     region give it the union of their polygons.
 *
 * Returns, per region name, its footprint, or `null` for a rectangle; a region
 * no attachment names is absent, and the packer treats it as a rectangle.
 * Nothing read here can be invented: every fallback is the rectangle, which is
 * the footprint `shape: 'rect'` gives everything.
 */
export function packFootprints(
  skeletonText: string,
  sizeOf: (region: string) => { width: number; height: number } | undefined,
): Map<string, PackFootprint | null> {
  const doc: unknown = JSON.parse(skeletonText);
  const skins = isObject(doc) && Array.isArray(doc.skins) ? doc.skins : [];
  const tableOf = (skin: string, slot: string): Record<string, unknown> | undefined => {
    for (const s of skins) {
      if (!isObject(s) || s.name !== skin || !isObject(s.attachments)) continue;
      const table = s.attachments[slot];
      return isObject(table) ? table : undefined;
    }
    return undefined;
  };
  /** A mesh's UV polygons — hull loop, then triangles — or null when they cannot be read as polygons over its own rectangle. */
  const uvPolygonsOf = (mesh: Record<string, unknown>): number[][] | null => {
    const { uvs, hull, triangles } = mesh;
    if (!isNumberList(uvs) || uvs.length % 2 !== 0 || typeof hull !== 'number' || !isNumberList(triangles)) return null;
    const vertices = uvs.length / 2;
    if (!Number.isInteger(hull) || hull < 3 || hull > vertices || triangles.length % 3 !== 0) return null;
    if (uvs.some((n) => n < 0 || n > 1)) return null;
    if (triangles.some((t) => !Number.isInteger(t) || t < 0 || t >= vertices)) return null;
    const out: number[][] = [uvs.slice(0, 2 * hull)];
    for (let t = 0; t < triangles.length; t += 3) {
      const [a, b, c] = [triangles[t], triangles[t + 1], triangles[t + 2]];
      out.push([uvs[2 * a], uvs[2 * a + 1], uvs[2 * b], uvs[2 * b + 1], uvs[2 * c], uvs[2 * c + 1]]);
    }
    return out;
  };
  const uses = new Map<string, number[][][] | null>();
  const use = (region: string, polygons: number[][] | null): void => {
    const held = uses.get(region);
    if (held === null) return;
    if (polygons === null) uses.set(region, null);
    else if (held === undefined) uses.set(region, [polygons]);
    else held.push(polygons);
  };
  for (const s of skins) {
    if (!isObject(s) || !isObject(s.attachments)) continue;
    for (const [slot, table] of Object.entries(s.attachments)) {
      if (!isObject(table)) continue;
      for (const [key, att] of Object.entries(table)) {
        if (!isObject(att)) continue;
        const type = att.type ?? 'region';
        if (type !== 'region' && type !== 'mesh' && type !== 'linkedmesh') continue;
        const base = typeof att.path === 'string' ? att.path : typeof att.name === 'string' ? att.name : key;
        const regions: string[] = [];
        const seq = att.sequence;
        if (isObject(seq) && typeof seq.count === 'number') {
          const start = typeof seq.start === 'number' ? seq.start : 1;
          const digits = typeof seq.digits === 'number' ? seq.digits : 0;
          for (let f = 0; f < seq.count; f++) regions.push(base + String(start + f).padStart(digits, '0'));
        } else regions.push(base);
        let polygons: number[][] | null = null;
        if (type === 'mesh') polygons = uvPolygonsOf(att);
        else if (type === 'linkedmesh') {
          const sourceKey = typeof att.source === 'string' ? att.source : typeof att.parent === 'string' ? att.parent : null;
          const source =
            sourceKey === null
              ? undefined
              : tableOf(typeof att.skin === 'string' ? att.skin : 'default', typeof att.slot === 'string' ? att.slot : slot)?.[sourceKey];
          polygons = isObject(source) && source.type === 'mesh' ? uvPolygonsOf(source) : null;
        }
        for (const region of regions) use(region, polygons);
      }
    }
  }
  const out = new Map<string, PackFootprint | null>();
  for (const [region, held] of uses) {
    const size = sizeOf(region);
    if (held === null || size === undefined) {
      out.set(region, null);
      continue;
    }
    const polygons = held.flat().map((poly) => poly.map((n, i) => n * (i % 2 === 0 ? size.width : size.height)));
    out.set(region, { polygons });
  }
  return out;
}
