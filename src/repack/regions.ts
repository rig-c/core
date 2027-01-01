import { extractRegion, footprintCell, packFootprints } from '../atlas.ts';
import { type Plate } from '../../tools/plate.ts';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { type InputPage } from './atlas-refusals.ts';

/** Every region the atlas names, lifted, in file order, by its (trimmed) name. */
export interface Lift {
  parts: Map<string, Plate>;
  /** How many were turned on their page, and how many were trimmed of whitespace — what the command line says it read. */
  turned: number;
  trimmed: number;
}

/**
 * Lift every region off `pages` — `atlasRefusals`' pages, which it found
 * nothing wrong with — and, when `liftDir` is given, write each part to
 * `<liftDir>/<name>.png`. One `extractRegion` per region, and nothing else.
 */
export function liftAtlas(pages: readonly InputPage[], liftDir?: string): Lift {
  const parts = new Map<string, Plate>();
  let turned = 0;
  let trimmed = 0;
  for (const { page, plate } of pages) {
    if (plate === null) throw new Error(`internal: page "${page.name}" was lifted with no texels; atlasRefusals names it`);
    for (const region of page.regions) {
      const name = region.name.trim();
      const part = extractRegion(plate, region);
      parts.set(name, part);
      if (region.degrees !== 0) turned++;
      if (region.width !== region.originalWidth || region.height !== region.originalHeight) trimmed++;
      if (liftDir !== undefined) {
        const file = join(liftDir, `${name}.png`);
        mkdirSync(dirname(file), { recursive: true });
        part.writePng(file);
      }
    }
  }
  return { parts, turned, trimmed };
}

/**
 * The texels of a region a page keeps as that region's own, as a test over
 * the region's drawing (x right, y down from its top-left) — or `null` for
 * every texel of its rectangle. Under `--pack-shape polygon` a region only
 * meshes draw owns its footprint (the mesh's hull and triangles, dilated by
 * the padding) and a neighbour may sit in the rest of its rectangle by design;
 * every other region owns its rectangle.
 */
export type OwnedTexels = (region: string) => ((x: number, y: number) => boolean) | null;

/**
 * The owned texels of a `polygon` pack, by the packer's own two functions:
 * `packFootprints` over the skeleton the pack was made for, and `footprintCell`
 * at the pack's padding — the set `packAtlas` wrote each region's values into
 * last (`extrudeOwned`), so nothing else on the page is that region's.
 */
export function polygonOwnedTexels(skeletonText: string, parts: ReadonlyMap<string, Plate>, padding: number): OwnedTexels {
  const footprints = packFootprints(skeletonText, (region) => {
    const part = parts.get(region);
    return part === undefined ? undefined : { width: part.width, height: part.height };
  });
  return (region) => {
    const footprint = footprints.get(region);
    const part = parts.get(region);
    if (footprint === undefined || footprint === null || part === undefined) return null;
    const cell = footprintCell(part.width, part.height, padding, footprint);
    if (cell.whole) return null;
    return (x, y) => cell.mask[(y + padding) * cell.width + (x + padding)] === 1;
  };
}

/**
 * Every region of `before` against the region of the same name in `after`,
 * over the texels `owned` says the new page keeps as its own (every texel when
 * it is not given): the count of identical ones, how many were compared over
 * a footprint rather than the whole rectangle, and every difference — a name
 * one side lacks, another size, or the first texel apart with both values —
 * in `before`'s order.
 */
export function regionDifferences(
  before: ReadonlyMap<string, Plate>,
  after: ReadonlyMap<string, Plate>,
  owned?: OwnedTexels,
): { identical: number; byFootprint: number; differences: string[] } {
  const differences: string[] = [];
  let identical = 0;
  let byFootprint = 0;
  for (const [name, old] of before) {
    const next = after.get(name);
    if (next === undefined) {
      differences.push(
        `region "${name}" is not in the repacked atlas — a rebuild packs the regions this skeleton's attachments draw and no other, so a region ` +
          'nothing here draws (an atlas several skeletons share, a leftover) does not come back',
      );
      continue;
    }
    if (old.width !== next.width || old.height !== next.height) {
      differences.push(`region "${name}" lifts ${old.width}x${old.height} off the input's pages and ${next.width}x${next.height} off the repacked ones`);
      continue;
    }
    const own = owned?.(name) ?? null;
    if (own !== null) byFootprint++;
    const at = firstTexelApart(old, next, own);
    if (at === null) {
      identical++;
      continue;
    }
    const [x, y] = at;
    differences.push(
      `region "${name}": texel ${x},${y}${own === null ? '' : ' (inside the footprint it owns)'} is ${old.get(x, y).join(',')} off the input's pages and ${next.get(x, y).join(',')} off the repacked ones`,
    );
  }
  for (const name of after.keys()) if (!before.has(name)) differences.push(`region "${name}" is in the repacked atlas and not in the input's`);
  return { identical, byFootprint, differences };
}

/** The first texel (x, y) at which two plates of one size differ, in row order, among those `own` keeps (all, when null), or null. */
function firstTexelApart(a: Plate, b: Plate, own: ((x: number, y: number) => boolean) | null): [number, number] | null {
  for (let i = 0; i < a.data.length; i++) {
    if (a.data[i] !== b.data[i]) {
      const texel = Math.floor(i / 4);
      const x = texel % a.width;
      const y = Math.floor(texel / a.width);
      if (own === null || own(x, y)) return [x, y];
    }
  }
  return null;
}
