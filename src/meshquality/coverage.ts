import { rasteriseTriangles, squaredDistanceToSet } from '../mesh/raster.ts';
import type { ArtRasters, CoverageReading, SilhouetteReading } from '../meshrasters.ts';

/**
 * The coverage reading of a triangle set measured on its own — the full path:
 * every triangle drawn (`rasteriseTriangles`), the whole distance transform,
 * and the covered art and islands counted over every pixel.
 */
export function coverageOf(onGrid: Array<[number, number]>, triangles: number[], w: number, h: number, rasters: ArtRasters): CoverageReading {
  const artBits = rasters.artBits();
  const covered = rasteriseTriangles(onGrid, triangles, w, h);
  let coveredArt = 0;
  for (let i = 0; i < artBits.length; i++) if (artBits[i] && covered[i]) coveredArt++;
  const toCovered = squaredDistanceToSet(covered, w, h);
  const anyCovered = covered.some((c) => c === 1);
  let undercutAt = -1;
  let undercutSq = 0;
  for (let i = 0; i < artBits.length; i++) {
    if (!artBits[i] || covered[i]) continue;
    if (undercutAt === -1 || toCovered[i] > undercutSq) {
      undercutAt = i;
      undercutSq = toCovered[i];
    }
  }
  const { label } = rasters.islands();
  const touched = new Set<number>();
  for (let i = 0; i < label.length; i++) if (label[i] && covered[i]) touched.add(label[i]);
  const secondIsland = touched.size >= 2 ? [...touched].sort((p, q) => p - q)[1] : 0;
  const silhouette = (connectivity: 4 | 8): SilhouetteReading => {
    const fills = rasters.fills();
    const filled = connectivity === 8 ? fills.fill8 : fills.fill4;
    const toFilled = rasters.toFilled(connectivity);
    let overAt = -1;
    let overSq = 0;
    let holes = 0;
    let holeAt = -1;
    for (let i = 0; i < covered.length; i++) {
      if (!covered[i]) continue;
      if (!filled[i]) {
        if (overAt === -1 || toFilled[i] > overSq) {
          overAt = i;
          overSq = toFilled[i];
        }
      } else if (!artBits[i]) {
        holes++;
        if (holeAt === -1) holeAt = i;
      }
    }
    return { overAt, overSq, holes, holeAt };
  };
  return { covered, toCovered, coveredArt, anyCovered, undercut: { at: undercutAt, sq: undercutSq }, silhouette, islandsTouched: touched.size, secondIsland };
}
