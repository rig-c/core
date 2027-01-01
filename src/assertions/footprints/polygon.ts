/** A point in page texels, x right and y down from the page's top-left. */
export type PagePoint = readonly [number, number];

export const cross = (o: PagePoint, a: PagePoint, b: PagePoint): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

export function signedArea(loop: readonly PagePoint[]): number {
  let sum = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

/**
 * A closed loop cut into triangles by ear clipping. A loop with no area gives
 * no piece (it draws nothing a neighbour could sit in). A vertex on a straight
 * run, or the tip of a zero-area spike, is dropped, since it bounds no area.
 * On a loop that is not simple the clipping still ends, and every triangle it
 * gives has three of the loop's own vertices — so it never reaches outside the
 * loop's convex hull, which is inside the region's rectangle.
 */
export function earClip(loop: readonly PagePoint[]): PagePoint[][] {
  const points: PagePoint[] = [];
  for (const p of loop) {
    const last = points[points.length - 1];
    if (last === undefined || last[0] !== p[0] || last[1] !== p[1]) points.push(p);
  }
  while (points.length > 1 && points[0][0] === points[points.length - 1][0] && points[0][1] === points[points.length - 1][1]) points.pop();
  if (points.length < 3) return [];
  const area = signedArea(points);
  if (area === 0) return [];
  const ring = area > 0 ? points : points.slice().reverse();
  const idx = ring.map((_, i) => i);
  const out: PagePoint[][] = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 4 * ring.length * ring.length) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const prev = ring[idx[(k + idx.length - 1) % idx.length]];
      const cur = ring[idx[k]];
      const next = ring[idx[(k + 1) % idx.length]];
      const turn = cross(prev, cur, next);
      if (turn === 0) {
        idx.splice(k, 1);
        clipped = true;
        break;
      }
      if (turn < 0) continue;
      let blocked = false;
      for (const j of idx) {
        const p = ring[j];
        if (p === prev || p === cur || p === next) continue;
        if (cross(prev, cur, p) >= 0 && cross(cur, next, p) >= 0 && cross(next, prev, p) >= 0) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      out.push([prev, cur, next]);
      idx.splice(k, 1);
      clipped = true;
      break;
    }
    // No ear on a loop that is not simple: take the first convex corner anyway,
    // which keeps every triangle on the loop's own vertices (header).
    if (!clipped) {
      const k = idx.findIndex((_, n) => cross(ring[idx[(n + idx.length - 1) % idx.length]], ring[idx[n]], ring[idx[(n + 1) % idx.length]]) > 0);
      const at = k < 0 ? 0 : k;
      out.push([ring[idx[(at + idx.length - 1) % idx.length]], ring[idx[at]], ring[idx[(at + 1) % idx.length]]]);
      idx.splice(at, 1);
    }
  }
  if (idx.length === 3) {
    const tri: PagePoint[] = [ring[idx[0]], ring[idx[1]], ring[idx[2]]];
    if (cross(tri[0], tri[1], tri[2]) !== 0) out.push(tri);
  }
  return out;
}
