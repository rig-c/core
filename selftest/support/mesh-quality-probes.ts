import { join } from 'node:path';
import { type AlphaMask, type SourceFrame, type SourceMesh, r6 } from '../../src/mesh.ts';
import { cropToSpineY } from '../../src/transform.ts';
import { type RGBA, Plate, readPlate } from '../../tools/plate.ts';

type MqPt = [number, number];

const MQ_PAPER: RGBA = [206, 212, 226, 255];
const MQ_INK: RGBA = [24, 28, 36, 255];
const MQ_ACCENT: RGBA = [198, 96, 72, 255];

/**
 * A checkerboard plate with PLACEHOLDER burned in and the given alpha, written
 * to `dir` and read back: the mask a measurement takes is the one on disk.
 */
function mqMask(dir: string, name: string, width: number, height: number, alphaAt: (x: number, y: number) => number): AlphaMask {
  const plate = new Plate(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) plate.set(x, y, (Math.floor(x / 8) + Math.floor(y / 8)) % 2 === 0 ? MQ_PAPER : MQ_INK);
  }
  plate.frame(0, 0, width, height, 1, MQ_ACCENT);
  if (height >= 34) plate.textCentred('PLACEHOLDER', width / 2, Math.max(12, height / 2 + 2), 1, MQ_ACCENT);
  plate.maskAlpha(alphaAt);
  const path = join(dir, `${name}.png`);
  plate.writePng(path);
  const read = readPlate(path);
  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = read.data[i * 4 + 3];
  return { width, height, alpha };
}

const mqFrame = (width: number, height: number, pageScale = 1): SourceFrame => ({
  space: 'part-local-drawing-px-y-down',
  width,
  height,
  pageScale,
  conversion: 'texels = px * pageScale',
});

/*
 * The #1266 reproducer: a weighted attachment the static reduction strips of
 * every interior vertex while every static bound holds, which the motion row
 * then refuses — and a less-reduced candidate of the same source that passes.
 * docs/MESH_REDUCTION.md §7 carries the measurements made on it.
 *
 * A lens-shaped strip (the silhouette bulges by MV_BULGE at its middle, so
 * removing a hull vertex cuts into the art and the boundary is kept) on a grid
 * every MV_STEP px, hull first in walk order, interior after, the diagonals
 * alternating so no direction is privileged. Two bones: `a` at the strip's left
 * end, `b` at its middle; bone `b`'s share rises linearly from 0 at the left end
 * to 1 at the right end across the whole strip — a smooth ramp, no rigid zone,
 * so every source edge that crosses columns joins weight vectors one ramp step
 * apart. One animation, `idle`: `b` alone turns 0 → +MV_BEND° → −MV_BEND° → 0
 * over two seconds (the isolated bend of the card). The art is exactly the
 * pixels whose centre the source hull holds, so the source covers it with
 * coverage 1, overshoot 0 and undercut 0 by construction.
 */
const MV_W = 160;
const MV_H = 48;
const MV_STEP = 8;
const MV_BULGE = 8;
const MV_BEND = 5;

/** The source mesh; `rigid` puts every vertex wholly on `b`, the one bone the bend turns. */
function mvSource(rigid: boolean): SourceMesh {
  const cols: number[] = [];
  for (let x = 0; x <= MV_W; x += MV_STEP) cols.push(x);
  const rows = Math.round(MV_H / MV_STEP);
  const yAt = (x: number, r: number): number => {
    const top = r6(MV_BULGE * ((2 * x) / MV_W - 1) ** 2);
    return r6(top + ((MV_H - 2 * top) * r) / rows);
  };
  const id = new Map<string, number>();
  const points: Array<[number, number]> = [];
  const add = (c: number, r: number): void => {
    id.set(`${c},${r}`, points.length);
    points.push([cols[c], yAt(cols[c], r)]);
  };
  const n = cols.length;
  for (let c = 0; c < n; c++) add(c, 0);
  for (let r = 1; r < rows; r++) add(n - 1, r);
  for (let c = n - 1; c >= 0; c--) add(c, rows);
  for (let r = rows - 1; r >= 1; r--) add(0, r);
  const hull = points.length;
  for (let c = 1; c < n - 1; c++) for (let r = 1; r < rows; r++) add(c, r);
  const g = (c: number, r: number): number => id.get(`${c},${r}`)!;
  const triangles: number[] = [];
  for (let c = 0; c < n - 1; c++) {
    for (let r = 0; r < rows; r++) {
      if ((c + r) % 2 === 0) triangles.push(g(c, r), g(c, r + 1), g(c + 1, r), g(c + 1, r), g(c, r + 1), g(c + 1, r + 1));
      else triangles.push(g(c, r), g(c + 1, r + 1), g(c + 1, r), g(c, r), g(c, r + 1), g(c + 1, r + 1));
    }
  }
  // Counter-clockwise in Spine world, read through cropToSpineY — the one place the conversion lives.
  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [points[triangles[t]], points[triangles[t + 1]], points[triangles[t + 2]]];
    const ay = cropToSpineY(a[1], MV_H);
    const twice = (b[0] - a[0]) * (cropToSpineY(c[1], MV_H) - ay) - (c[0] - a[0]) * (cropToSpineY(b[1], MV_H) - ay);
    if (twice < 0) [triangles[t + 1], triangles[t + 2]] = [triangles[t + 2], triangles[t + 1]];
  }
  const weights = points.map(([x]) => {
    const wb = rigid ? 1 : r6(x / MV_W);
    const out: Array<{ bone: string; weight: number }> = [];
    if (wb < 1) out.push({ bone: 'a', weight: r6(1 - wb) });
    if (wb > 0) out.push({ bone: 'b', weight: wb });
    return out;
  });
  return { points, uvs: points.flatMap(([x, y]) => [r6(x / MV_W), r6(y / MV_H)]), triangles, hull, weights };
}

export { mqMask, mqFrame, MV_W, MV_H, MV_STEP, MV_BEND, mvSource };
export type { MqPt };
