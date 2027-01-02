import { join } from 'node:path';
import { Plate } from '../../tools/plate.ts';
import { INK, makeDir, PAPER, type SpecOnlyFixture, writeJson } from './common.ts';

/** The segments probe's plate: its size, and the two islands' columns (x0 inclusive, x1 exclusive). */
export const SEGMENTS_PLATE = { width: 96, height: 64, rows: [8, 56], islands: [[8, 40], [56, 88]] } as const;

/**
 * One plate of TWO islands, meshed by the `segments` generator over two bone
 * chains — the fourth shape, and the first with no manifest behind it.
 *
 * ⭐ Two islands because that is the case the generator exists to handle: a
 * layer the alpha splits in two is still one attachment, and the lattice has to
 * join the islands into one closed outline or the mesh is refused. The gap
 * between them is wider than one cell, so the join path actually runs and adds
 * cells that hold no art — a gap narrower than a cell would be closed by the
 * lattice itself and the path would never be exercised.
 *
 * Each island hangs under its own two-link chain, so the weights have a real
 * choice to make: a vertex near the left island binds the left chain, one near
 * the right binds the right, and the cells the join added sit between them.
 * The last link of each chain states a `length`, which is what gives it a
 * segment — without one it would have an origin and nothing to measure a
 * distance to.
 */
export function segmentsFixture(): SpecOnlyFixture {
  const dir = makeDir('segments_probe');
  const imagesDir = join(dir, 'parts');
  const { width, height, rows, islands } = SEGMENTS_PLATE;
  const plate = new Plate(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const on = (Math.floor(x / 8) + Math.floor(y / 8)) % 2 === 0;
      plate.set(x, y, on ? PAPER : INK);
    }
  }
  plate.maskAlpha((x, y) => (y >= rows[0] && y < rows[1] && islands.some(([x0, x1]) => x >= x0 && x < x1) ? 255 : 0));
  plate.writePng(join(imagesDir, 'cloth.png'));

  const rigPath = join(dir, 'segments_probe.rig.json');
  writeJson(rigPath, {
    spec: 'rigc-rig/1',
    name: 'segments_probe',
    images: 'parts',
    skeleton: { width: 256, height: 256 },
    invariants: { meshSlots: 1, meshTriangles: 200 },
    bones: [
      { name: 'root' },
      { name: 'body', parent: 'root', x: 0, y: 100 },
      { name: 'left_0', parent: 'body', x: -24, y: 24 },
      { name: 'left_1', parent: 'left_0', x: 0, y: -24, rotation: -90, length: 24 },
      { name: 'right_0', parent: 'body', x: 24, y: 24 },
      { name: 'right_1', parent: 'right_0', x: 0, y: -24, rotation: -90, length: 24 },
    ],
    slots: [{ name: 'cloth', bone: 'body', attachment: 'cloth' }],
    skins: {
      default: {
        cloth: {
          cloth: {
            type: 'mesh',
            image: 'cloth.png',
            generator: {
              kind: 'segments',
              cell: 8,
              bones: [
                ['left_0', 'left_1'],
                ['right_0', 'right_1'],
              ],
              falloff: { radius: 4, maxBones: 3, minWeight: 0.03 },
            },
          },
        },
      },
    },
  });

  const motionPath = join(dir, 'segments_probe.motion.json');
  writeJson(motionPath, {
    spec: 'rigc-motion/1',
    archetype: 'segments_probe',
    cut: 'segments_probe',
    easings: {},
    animations: {
      sway: {
        duration: 1,
        loop: true,
        tracks: [
          {
            bone: 'left_1',
            property: 'rotate',
            keys: [
              { t: 0, v: [0] },
              { t: 0.5, v: [20] },
              { t: 1, v: [0] },
            ],
          },
          {
            bone: 'right_1',
            property: 'rotate',
            keys: [
              { t: 0, v: [0] },
              { t: 0.5, v: [-20] },
              { t: 1, v: [0] },
            ],
          },
        ],
      },
    },
  });

  return { rig: 'segments_probe', dir, rigPath, motionPath, imagesDir, outDir: join(dir, 'spine') };
}

