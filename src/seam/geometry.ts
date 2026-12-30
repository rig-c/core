import { centreX, centreY } from './grid.ts';
import { SeamError, type SeamGrid } from './types.ts';
import { checkCoordinates, checkTriangles } from './evidence.ts';

/** Twice the signed area of (a, b, c), each a point index into `xy`. */
function cross(xy: ArrayLike<number>, a: number, b: number, c: number): number {
  return (xy[2 * b] - xy[2 * a]) * (xy[2 * c + 1] - xy[2 * a + 1]) - (xy[2 * c] - xy[2 * a]) * (xy[2 * b + 1] - xy[2 * a + 1]);
}

/** Twice the signed area of (a, b, q), a and b point indices into `xy`, q a point. */
function crossAt(xy: ArrayLike<number>, a: number, b: number, qx: number, qy: number): number {
  return (xy[2 * b] - xy[2 * a]) * (qy - xy[2 * a + 1]) - (qx - xy[2 * a]) * (xy[2 * b + 1] - xy[2 * a + 1]);
}

/**
 * For every cell of `grid`, the lowest-index triangle of `triangles` over `xy`
 * holding the cell's centre (on an edge counts), or -1. A triangle with no area
 * holds nothing.
 */
export function triangleIds(triangles: readonly number[], xy: ArrayLike<number>, grid: SeamGrid): Int32Array {
  const { width, height, minX, maxY } = grid.viewport;
  const ids = new Int32Array(width * height).fill(-1);
  for (let t = 0; 3 * t + 2 < triangles.length; t++) {
    const [a, b, c] = [triangles[3 * t], triangles[3 * t + 1], triangles[3 * t + 2]];
    const area = cross(xy, a, b, c);
    if (area === 0) continue;
    const xs = [xy[2 * a], xy[2 * b], xy[2 * c]];
    const ys = [xy[2 * a + 1], xy[2 * b + 1], xy[2 * c + 1]];
    const px0 = Math.max(0, Math.floor((Math.min(...xs) - minX) / grid.cell));
    const px1 = Math.min(width - 1, Math.floor((Math.max(...xs) - minX) / grid.cell));
    const py0 = Math.max(0, Math.floor((maxY - Math.max(...ys)) / grid.cell));
    const py1 = Math.min(height - 1, Math.floor((maxY - Math.min(...ys)) / grid.cell));
    for (let py = py0; py <= py1; py++) {
      for (let px = px0; px <= px1; px++) {
        const k = py * width + px;
        if (ids[k] >= 0) continue;
        const qx = centreX(grid, px);
        const qy = centreY(grid, py);
        const s = [crossAt(xy, a, b, qx, qy), crossAt(xy, b, c, qx, qy), crossAt(xy, c, a, qx, qy)];
        if (area > 0 ? s.every((v) => v >= 0) : s.every((v) => v <= 0)) ids[k] = t;
      }
    }
  }
  return ids;
}

/** The barycentric weights of (qx, qy) in triangle `t` over `xy`, or `null` when it has no area. */
function weightsIn(triangles: readonly number[], xy: ArrayLike<number>, t: number, qx: number, qy: number): [number, number, number] | null {
  const [a, b, c] = [triangles[3 * t], triangles[3 * t + 1], triangles[3 * t + 2]];
  const area = cross(xy, a, b, c);
  if (area === 0) return null;
  return [crossAt(xy, b, c, qx, qy) / area, crossAt(xy, c, a, qx, qy) / area, crossAt(xy, a, b, qx, qy) / area];
}

/**
 * Carry the point (qx, qy) from `from` to `to` — the same vertices in two poses —
 * by the affine map of the `from` triangle `id` names, or, when `id` is -1, of
 * the triangle the point is least outside of (the largest smallest weight, the
 * lowest index on a tie). `null` when every triangle has collapsed in `from`.
 */
export function carry(triangles: readonly number[], from: ArrayLike<number>, to: ArrayLike<number>, id: number, qx: number, qy: number): [number, number] | null {
  checkCoordinates('carry from', from);
  checkCoordinates('carry to', to, from.length);
  checkTriangles('carry triangles', triangles, from.length / 2);
  if (!Number.isInteger(id) || id < -1 || id >= triangles.length / 3) throw new SeamError(`carry id ${id}: expected -1 or a triangle index below ${triangles.length / 3}`);
  if (!Number.isFinite(qx) || !Number.isFinite(qy)) throw new SeamError(`carry query (${qx}, ${qy}): expected finite coordinates`);
  return carryPoint(triangles, from, to, id, qx, qy);
}

/** The frame reader has checked the entire attachment once, before traversing its cells. */
export function carryPoint(triangles: readonly number[], from: ArrayLike<number>, to: ArrayLike<number>, id: number, qx: number, qy: number): [number, number] | null {
  let best = id;
  let w = id >= 0 ? weightsIn(triangles, from, id, qx, qy) : null;
  if (w === null) {
    best = -1;
    let most = -Infinity;
    for (let t = 0; 3 * t + 2 < triangles.length; t++) {
      const k = weightsIn(triangles, from, t, qx, qy);
      if (k === null) continue;
      const least = Math.min(k[0], k[1], k[2]);
      if (least > most) {
        most = least;
        best = t;
        w = k;
      }
    }
  }
  if (w === null || best < 0) return null;
  const [a, b, c] = [triangles[3 * best], triangles[3 * best + 1], triangles[3 * best + 2]];
  // #1568: stationary and translated pieces must carry without barycentric round-trip drift.
  const dxa = to[2 * a] - from[2 * a], dya = to[2 * a + 1] - from[2 * a + 1];
  const dxb = to[2 * b] - from[2 * b], dyb = to[2 * b + 1] - from[2 * b + 1];
  const dxc = to[2 * c] - from[2 * c], dyc = to[2 * c + 1] - from[2 * c + 1];
  const x = qx + dxc + w[0] * (dxa - dxc) + w[1] * (dxb - dxc);
  const y = qy + dyc + w[0] * (dya - dyc) + w[1] * (dyb - dyc);
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new SeamError(`carry triangle ${best} mapped (${qx}, ${qy}) to (${x}, ${y}): expected finite coordinates`);
  return [x, y];
}

/** The convex hull of `points`, counter-clockwise, collinear points dropped (Andrew's monotone chain). */
export function hullOf(points: Array<[number, number]>): Array<[number, number]> {
  const sorted = [...points].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const turn = (o: [number, number], a: [number, number], b: [number, number]): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Array<[number, number]>): Array<[number, number]> => {
    const out: Array<[number, number]> = [];
    for (const p of list) {
      while (out.length >= 2 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    return out;
  };
  if (sorted.length <= 1) return sorted;
  const lower = half(sorted);
  const upper = half([...sorted].reverse());
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Whether (qx, qy) is inside or on the counter-clockwise hull `h`; a hull of one point or two holds the point or the segment. */
export function inHull(h: ReadonlyArray<[number, number]>, qx: number, qy: number): boolean {
  if (h.length === 0) return false;
  if (h.length === 1) return h[0][0] === qx && h[0][1] === qy;
  if (h.length === 2) {
    const [[x0, y0], [x1, y1]] = h;
    if ((x1 - x0) * (qy - y0) - (qx - x0) * (y1 - y0) !== 0) return false;
    return qx >= Math.min(x0, x1) && qx <= Math.max(x0, x1) && qy >= Math.min(y0, y1) && qy <= Math.max(y0, y1);
  }
  for (let i = 0; i < h.length; i++) {
    const [x0, y0] = h[i];
    const [x1, y1] = h[(i + 1) % h.length];
    if ((x1 - x0) * (qy - y0) - (qx - x0) * (y1 - y0) < 0) return false;
  }
  return true;
}

/** Rasterise a convex swept cell by scanline; never fill between unrelated band cells. */
export function markHull(hull: ReadonlyArray<[number, number]>, grid: SeamGrid, cells: Uint8Array): void {
  if (hull.length === 0) return;
  const { minX, maxY, width, height } = grid.viewport;
  const lo = Math.max(0, Math.ceil((maxY - Math.max(...hull.map((p) => p[1]))) / grid.cell - 0.5));
  const hi = Math.min(height - 1, Math.floor((maxY - Math.min(...hull.map((p) => p[1]))) / grid.cell - 0.5));
  for (let py = lo; py <= hi; py++) {
    const y = centreY(grid, py);
    let left = Infinity, right = -Infinity;
    for (let i = 0; i < hull.length; i++) {
      const [x0, y0] = hull[i], [x1, y1] = hull[(i + 1) % hull.length];
      if (y < Math.min(y0, y1) || y > Math.max(y0, y1)) continue;
      if (y0 === y1) { left = Math.min(left, x0, x1); right = Math.max(right, x0, x1); }
      else { const x = x0 + (y - y0) * (x1 - x0) / (y1 - y0); left = Math.min(left, x); right = Math.max(right, x); }
    }
    const x0 = Math.max(0, Math.ceil((left - minX) / grid.cell - 0.5));
    const x1 = Math.min(width - 1, Math.floor((right - minX) / grid.cell - 0.5));
    for (let px = x0; px <= x1; px++) cells[py * width + px] = 1;
  }
}
