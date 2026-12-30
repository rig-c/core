import { hypot2 } from '../numeric.ts';
import { MeshError, r6 } from './geometry.ts';
import { artOf, fillEnclosed, type AlphaMask } from './mask.ts';
import { rasteriseTriangles, squaredDistanceToSet } from './raster.ts';

/**
 * Rasterise a triangle set over the part's pixel grid and measure two things the
 * skeleton file cannot say: how much of the art the mesh covers, and how far past
 * the silhouette it reaches.
 *
 * Coverage is against the ART (every pixel at or above the threshold, on any
 * island), so a second island the outline could never reach shows up as missing
 * coverage rather than as a passing build. Overshoot is against the FILLED
 * silhouette — the island plus the transparent pixels it encloses — because a
 * hole the mesh spans is not the mesh reaching past the art, it is the mesh
 * spanning a gap in it, and those pixels draw nothing either way.
 *
 * A pixel counts as covered when its CENTRE is in or on a triangle, which is the
 * same convention `src/render.ts` rasterises by. `radius` bounds the distance
 * search: nothing beyond it needs a number, because a mesh that reaches that far
 * out is refused whatever the exact figure is.
 */
export function measureContourFit(
  mask: AlphaMask,
  threshold: number,
  filled: Uint8Array,
  points: Array<[number, number]>,
  triangles: number[],
  radius: number,
): { coverage: number; overshoot: number; artPixels: number; coveredArt: number } {
  const { width: w, height: h } = mask;
  const art = artOf(mask, threshold);
  const covered = rasteriseTriangles(points, triangles, w, h);
  let artPixels = 0;
  let coveredArt = 0;
  for (let i = 0; i < art.length; i++) {
    if (!art[i]) continue;
    artPixels++;
    if (covered[i]) coveredArt++;
  }
  const reach = Math.max(1, Math.ceil(radius));
  let overshoot = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!covered[i] || filled[i]) continue;
      let best = reach + 1;
      // A large finite margin can make -reach + 1 equal -reach. Intersect
      // with the raster before stepping so every increment advances.
      for (let dy = Math.max(-reach, -y); dy <= Math.min(reach, h - 1 - y); dy++) {
        const ny = y + dy;
        for (let dx = Math.max(-reach, -x); dx <= Math.min(reach, w - 1 - x); dx++) {
          const nx = x + dx;
          if (!filled[ny * w + nx]) continue;
          const d = hypot2(dx, dy);
          if (d < best) best = d;
        }
      }
      if (best > overshoot) overshoot = best;
    }
  }
  return {
    coverage: artPixels === 0 ? 0 : coveredArt / artPixels,
    overshoot: r6(overshoot),
    artPixels,
    coveredArt,
  };
}

/** What a mesh's triangles measure against the art the attachment names. */
export interface MeshFitReport {
  /** Pixels at or above the threshold. */
  artPixels: number;
  /** How many of them a triangle covers. */
  coveredArt: number;
  /** `coveredArt / artPixels`, 0..1. */
  coverage: number;
  /** Furthest a covered pixel sits outside the filled silhouette, in pixels. */
  overshoot: number;
}

/**
 * The same measurement for geometry rigc did NOT build — issue #277.
 *
 * ## Why an authored mesh can be measured at all
 *
 * Issue #44's lesson was that rigc must not apply a GENERATOR's topology rules to
 * authored geometry: where a rim is, how rows pair, which edge is pinned. It did
 * not build the mesh, so it cannot know any of that. Coverage is not topology.
 * It is a number between two things the compiler has in front of it — the emitted
 * triangles, and the PNG the attachment names with `image` — and it assumes
 * nothing whatever about how the vertices are arranged. The defect it catches is
 * the renderer's, not the author's: texture outside the triangles is not drawn,
 * so art outside the mesh disappears on every runtime. A 9-vertex fan whose 8 rim
 * vertices sit exactly on a round part's silhouette loses its whole ink outline
 * between the spokes — an octagon's sides pass `R·cos(π/8)` from its centre — and
 * measured 94.31%, five points under the bar the same art would have been refused
 * at as a `contour`, with nothing in the report saying so.
 *
 * ## Two differences from `measureContourFit`, both deliberate
 *
 * **The filled silhouette is ALL the art plus what it encloses**, not the largest
 * island plus what that encloses. A contour is one traced loop and can only ever
 * enclose one island; an authored mesh over a part drawn as several islands is
 * ordinary, correct data.
 *
 * **The overshoot search has no radius.** `measureContourFit` bounds it because a
 * contour past its bound is refused and needs no exact figure. An authored mesh
 * is never refused, so every figure needs a number — hence the exact distance
 * transform below rather than a neighbourhood search that would have to stop
 * somewhere.
 *
 * ## Which background is enclosed — `connectivity` (issue #1262)
 *
 * The background is flooded 4-connected by default, as it always has been, so
 * every call that passes four arguments reads exactly what it read before.
 * `8` floods through corners too — the fill `measureMeshQuality`'s
 * `MQ_OVERSHOOT` and `MQ_HOLES` rows are taken against (P12), by the same
 * `fillEnclosed` call — so a background pocket joined to the outside only
 * diagonally is read as outside, and a caller gating with this figure reads
 * the number the rows read. The two fills agree on every mask without such a
 * pocket. Any other value is refused by name: a silent fallback to one of the
 * two would answer a question the caller did not ask.
 */
export function measureAuthoredMeshFit(
  mask: AlphaMask,
  threshold: number,
  points: Array<[number, number]>,
  triangles: number[],
  connectivity: 4 | 8 = 4,
): MeshFitReport {
  return authoredMeshFitOf(mask, threshold, points, triangles, connectivity, null).report;
}

/**
 * A fault planted on purpose in `authoredMeshFitOf`, for the mesh-quality
 * suite's negative control: `'fill-4-under-8'` takes the connectivity it is
 * passed and floods 4 whatever it was. `measureAuthoredMeshFit` plants none.
 */
export type AuthoredFitPlant = 'fill-4-under-8';

/**
 * `measureAuthoredMeshFit`'s measurement, with the pixel its overshoot is
 * read at — the first covered pixel outside the filled silhouette at the
 * largest distance, by the tie rule `MQ_OVERSHOOT` names its pixel with, or
 * -1 when no covered pixel lies outside — so a control can name where two
 * readings part.
 */
export function authoredMeshFitOf(
  mask: AlphaMask,
  threshold: number,
  points: Array<[number, number]>,
  triangles: number[],
  connectivity: 4 | 8,
  plant: AuthoredFitPlant | null,
): { report: MeshFitReport; overshootAt: number } {
  if (connectivity !== 4 && connectivity !== 8) {
    throw new MeshError(`measureAuthoredMeshFit: connectivity is ${JSON.stringify(connectivity)}; required 4 (the default, the legacy fill) or 8 (the fill MQ_OVERSHOOT reads, P12)`);
  }
  const { width: w, height: h } = mask;
  const art = artOf(mask, threshold);
  const { filled } = fillEnclosed(art, w, h, plant === 'fill-4-under-8' ? 4 : connectivity);
  const covered = rasteriseTriangles(points, triangles, w, h);
  let artPixels = 0;
  let coveredArt = 0;
  for (let i = 0; i < art.length; i++) {
    if (!art[i]) continue;
    artPixels++;
    if (covered[i]) coveredArt++;
  }
  const squared = squaredDistanceToSet(filled, w, h);
  let worst = 0;
  let overshootAt = -1;
  for (let i = 0; i < covered.length; i++) {
    if (!covered[i] || filled[i]) continue;
    if (overshootAt === -1 || squared[i] > worst) {
      overshootAt = i;
      worst = squared[i];
    }
  }
  return {
    report: {
      artPixels,
      coveredArt,
      coverage: artPixels === 0 ? 0 : coveredArt / artPixels,
      overshoot: r6(Math.sqrt(worst)),
    },
    overshootAt,
  };
}
