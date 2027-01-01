import { FOOTPRINT_SLACK } from '../../atlas.ts';
import { hypot2 } from '../../numeric.ts';
import { cross, signedArea, type PagePoint } from './polygon.ts';
import type { PageRect, RegionFootprint } from './regions.ts';

/** Whether two convex pieces' interiors overlap by more than `FOOTPRINT_SLACK` along every edge normal of either. */
export function piecesOverlap(a: readonly PagePoint[], b: readonly PagePoint[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const nx = q[1] - p[1];
      const ny = p[0] - q[0];
      const len = hypot2(nx, ny);
      if (len === 0) continue;
      let minA = Infinity;
      let maxA = -Infinity;
      let minB = Infinity;
      let maxB = -Infinity;
      for (const v of a) {
        const d = (v[0] * nx + v[1] * ny) / len;
        minA = Math.min(minA, d);
        maxA = Math.max(maxA, d);
      }
      for (const v of b) {
        const d = (v[0] * nx + v[1] * ny) / len;
        minB = Math.min(minB, d);
        maxB = Math.max(maxB, d);
      }
      if (maxA <= minB + FOOTPRINT_SLACK || maxB <= minA + FOOTPRINT_SLACK) return false;
    }
  }
  return true;
}

/** The convex polygon two convex pieces share (Sutherland–Hodgman), for the sentence that names the overlap. */
function sharedPolygon(subject: readonly PagePoint[], clip: readonly PagePoint[]): PagePoint[] {
  const sign = signedArea(clip) >= 0 ? 1 : -1;
  let out: PagePoint[] = subject.slice();
  for (let i = 0; i < clip.length && out.length > 0; i++) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    const input = out;
    out = [];
    const inside = (p: PagePoint): boolean => sign * cross(a, b, p) >= 0;
    for (let k = 0; k < input.length; k++) {
      const p = input[k];
      const q = input[(k + 1) % input.length];
      const pin = inside(p);
      const qin = inside(q);
      if (pin) out.push(p);
      if (pin !== qin) {
        const dp = cross(a, b, p);
        const dq = cross(a, b, q);
        const t = dp / (dp - dq);
        out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    }
  }
  return out;
}

/** What two footprints share: the largest area any two pieces share and the box around every shared part — `null` when they do not overlap. */
export interface FootprintOverlap {
  readonly area: number;
  readonly box: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number };
}

const overlaps = (a: PageRect, b: PageRect): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

function boxOf(piece: readonly PagePoint[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of piece) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return { x0, y0, x1, y1 };
}

/** Whether the rectangles' interiors overlap — A06's own test, strict, so two rectangles that share an edge do not. */
export function rectanglesOverlap(a: RegionFootprint, b: RegionFootprint): boolean {
  return overlaps(a.rect, b.rect);
}

/** What two footprints' interiors share, or `null` when they do not overlap. Asked only of a pair whose rectangles overlap. */
export function footprintOverlap(a: RegionFootprint, b: RegionFootprint): FootprintOverlap | null {
  let area = 0;
  let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  const boxesA = a.pieces.map(boxOf);
  const boxesB = b.pieces.map(boxOf);
  for (let i = 0; i < a.pieces.length; i++) {
    for (let j = 0; j < b.pieces.length; j++) {
      const ba = boxesA[i];
      const bb = boxesB[j];
      if (ba.x1 <= bb.x0 || bb.x1 <= ba.x0 || ba.y1 <= bb.y0 || bb.y1 <= ba.y0) continue;
      if (!piecesOverlap(a.pieces[i], b.pieces[j])) continue;
      // The verdict is the separating-axis test's; the clipped polygon only
      // measures it for the sentence, and where rounding leaves it degenerate
      // the two pieces' boxes stand in for where they meet.
      const shared = sharedPolygon(a.pieces[i], b.pieces[j]);
      if (shared.length >= 3) area = Math.max(area, Math.abs(signedArea(shared)));
      const sb = shared.length >= 3 ? boxOf(shared) : { x0: Math.max(ba.x0, bb.x0), y0: Math.max(ba.y0, bb.y0), x1: Math.min(ba.x1, bb.x1), y1: Math.min(ba.y1, bb.y1) };
      box = box === null ? sb : { x0: Math.min(box.x0, sb.x0), y0: Math.min(box.y0, sb.y0), x1: Math.max(box.x1, sb.x1), y1: Math.max(box.y1, sb.y1) };
    }
  }
  return box === null ? null : { area, box };
}
