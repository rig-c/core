/**
 * Polygon and alpha-mask geometry helpers for `tools/hull_ceiling.ts`.
 */
import type { AtlasRegion } from '../../src/atlas.ts';
import { signedArea, type AlphaMask } from '../../src/mesh.ts';
import type { Plate } from '../plate.ts';
import { traceOutline } from '../trace_footprint.ts';
import type { ContourReader, Point } from './types.ts';

/**
 * `traceAlphaOutline` at threshold 1, unsimplified: the area its corner-lattice
 * outline encloses and how many islands it saw, or why it refused — `pinch`
 * (a diagonal pinch), `empty` (no art) or `islands` (the largest island under
 * `CONTOUR_MIN_COVERAGE` of the art, which the mesher refuses).
 */
export const traceContour: ContourReader = (mask) => {
  // The outline `tools/pack_anchor.ts --trace-regions` packs by (`traceOutline`), so the ceiling and the realised figure read one polygon.
  const traced = traceOutline(mask);
  if ('refused' in traced) return { refused: traced.refused };
  return { area: Math.abs(signedArea(traced.outline)), islands: traced.islands };
};

/** A polygon clipped to an axis-aligned rectangle (Sutherland-Hodgman; the area is right for a concave subject). */
export function clipToRect(poly: readonly Point[], x0: number, y0: number, x1: number, y1: number): Point[] {
  const edges: Array<{ inside: (p: Point) => boolean; cut: (a: Point, b: Point) => Point }> = [
    { inside: (p) => p[0] >= x0, cut: (a, b) => [x0, a[1] + ((b[1] - a[1]) * (x0 - a[0])) / (b[0] - a[0])] },
    { inside: (p) => p[0] <= x1, cut: (a, b) => [x1, a[1] + ((b[1] - a[1]) * (x1 - a[0])) / (b[0] - a[0])] },
    { inside: (p) => p[1] >= y0, cut: (a, b) => [a[0] + ((b[0] - a[0]) * (y0 - a[1])) / (b[1] - a[1]), y0] },
    { inside: (p) => p[1] <= y1, cut: (a, b) => [a[0] + ((b[0] - a[0]) * (y1 - a[1])) / (b[1] - a[1]), y1] },
  ];
  let out: Point[] = poly.map(([x, y]) => [x, y]);
  for (const edge of edges) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const here = input[i];
      const prev = input[(i + input.length - 1) % input.length];
      if (edge.inside(here)) {
        if (!edge.inside(prev)) out.push(edge.cut(prev, here));
        out.push(here);
      } else if (edge.inside(prev)) out.push(edge.cut(prev, here));
    }
    if (out.length === 0) break;
  }
  return out;
}

/** The convex hull's area of a point set (Andrew's monotone chain). */
export function convexArea(points: Point[]): number {
  if (points.length < 3) return 0;
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Point, a: Point, b: Point): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Point[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Point[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return Math.abs(signedArea([...lower.slice(0, -1), ...upper.slice(0, -1)]));
}

/**
 * The kept rectangle of a region, in the DRAWING's orientation (`width` x
 * `height`, y down), read off its page through the same index map
 * `extractRegion` in src/atlas.ts applies at 0, 90, 180 and 270 — the inverse
 * of `MeshAttachment.computeUVs` by that function's own account. Read here
 * rather than through `extractRegion` because that lifts the whole untrimmed
 * drawing one `RGBA` array per texel; HUL06 holds the two byte for byte at all
 * four turns.
 */
export function regionWindow(page: Plate, region: AtlasRegion): AlphaMask {
  const { width: w, height: h, degrees } = region;
  const alpha = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = degrees === 90 ? region.x + y : degrees === 180 ? region.x + w - 1 - x : degrees === 270 ? region.x + h - 1 - y : region.x + x;
      const py = degrees === 90 ? region.y + w - 1 - x : degrees === 180 ? region.y + h - 1 - y : degrees === 270 ? region.y + x : region.y + y;
      alpha[y * w + x] = px >= 0 && py >= 0 && px < page.width && py < page.height ? page.data[(py * page.width + px) * 4 + 3] : 0;
    }
  }
  return { width: w, height: h, alpha };
}

/** Even-odd: is `p` inside `poly`? */
function inside(poly: readonly Point[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/**
 * A window's opaque count, the convex hull of its art texels' squares and the
 * opaque count inside `drawn` (window coordinates; null = the whole window).
 * Per row only the leftmost and rightmost art texel matter to a convex hull,
 * so those two squares' corners are its point set. A texel is inside `drawn`
 * when its centre is, the convention `src/render.ts` rasterises by.
 */
export function windowCounts(mask: AlphaMask, drawn: readonly Point[] | null): { opaque: number; opaqueDrawn: number; convex: number; silhouette: number } {
  const { width: w, height: h, alpha } = mask;
  let opaque = 0;
  let opaqueDrawn = 0;
  const corners: Point[] = [];
  for (let j = 0; j < h; j++) {
    let lo = -1;
    let hi = -1;
    for (let i = 0; i < w; i++) {
      if (alpha[j * w + i] === 0) continue;
      opaque++;
      if (drawn === null || inside(drawn, i + 0.5, j + 0.5)) opaqueDrawn++;
      if (lo < 0) lo = i;
      hi = i;
    }
    if (lo >= 0) corners.push([lo, j], [lo, j + 1], [hi + 1, j], [hi + 1, j + 1]);
  }
  return { opaque, opaqueDrawn, convex: convexArea(corners), silhouette: silhouetteOf(mask) };
}

/**
 * Texels with alpha > 0, plus every transparent texel no 4-connected path
 * reaches from the mask's border — the fill `traceAlphaOutline` applies to its
 * one island, applied to all of them at once.
 */
export function silhouetteOf(mask: AlphaMask): number {
  const { width: w, height: h, alpha } = mask;
  const reach = new Uint8Array(w * h);
  const stack: number[] = [];
  const seed = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = y * w + x;
    if (alpha[i] > 0 || reach[i]) return;
    reach[i] = 1;
    stack.push(i);
  };
  for (let x = 0; x < w; x++) {
    seed(x, 0);
    seed(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    seed(0, y);
    seed(w - 1, y);
  }
  while (stack.length > 0) {
    const i = stack.pop() as number;
    const x = i % w;
    const y = (i - x) / w;
    seed(x - 1, y);
    seed(x + 1, y);
    seed(x, y - 1);
    seed(x, y + 1);
  }
  let n = 0;
  for (let i = 0; i < reach.length; i++) if (!reach[i]) n++;
  return n;
}
