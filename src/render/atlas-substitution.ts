import { regionKey, type SubstituteRegion } from '../render_shared.ts';

interface AtlasRegion {
  name: string;
  index: number;
  page: SubstituteRegion['page'];
  x: number;
  y: number;
  width: number;
  height: number;
  degrees: number;
}

/** Atlas identity and bounds, with a projection from original art UVs supplied by the reader. */
export function substitutionOf<Region extends AtlasRegion>(
  atlas: { pages: readonly { name: string }[]; regions: readonly Region[] },
  pageUvs: (region: Region, art: readonly number[]) => number[],
): { pages: string[]; regions: Map<string, SubstituteRegion> } {
  const regions = new Map<string, SubstituteRegion>();
  const pages = atlas.pages.map((page) => page.name);
  for (const region of atlas.regions) {
    const page = { name: region.page.name, width: region.page.width, height: region.page.height };
    regions.set(regionKey(region), {
      page,
      x: region.x,
      y: region.y,
      width: region.width,
      height: region.height,
      degrees: region.degrees,
      pageUvs: (art) => pageUvs(region, art),
    });
  }
  return { pages, regions };
}
