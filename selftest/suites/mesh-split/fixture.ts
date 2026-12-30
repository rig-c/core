import { writePlate } from '../../../fixtures/public.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runCli } from '../../support/run-cli.ts';
import { type SplitRecord } from '../../../src/meshsplit.ts';
import { parseMotionSpec } from '../../../src/motion.ts';
import { type RigSpec, parseRigSpec } from '../../../src/rig.ts';
import { type MotionSpec } from '../../../src/types.ts';

/**
 * The split probe (issue #1414): two legs on one 96x64 plate, each a 3x3 grid of
 * vertices (2x2 cells), and the gap between them bridged by one more column of
 * cells — the transparent bridge a polisher deleted.
 *
 * - **bridged** is the mesh before the deletion: one outline, so it builds, and
 *   its vertex list is that outline walked from the top-left (14 vertices), then
 *   the 4 interior ones — the order the hull rule needs. It is the ORIGINAL a
 *   split is posed against: deleting triangles moves no vertex, so its posed
 *   vertices are the ones the two-island mesh would pose if it could build.
 * - **islands** is the same list with the bridge's 4 triangles deleted: two
 *   pieces of 9 vertices and 8 triangles, which compile refuses.
 *
 * The numbering is the bridged outline's, so the right leg's vertices are already
 * its own outline in ascending order and the left leg's are not — its vertex 15
 * was interior to the bridged mesh and is on its own outline — so one piece is
 * kept and one renumbered. The triangle list carries the right leg first, so
 * piece 1, the one kept in slot "legs", is the leg that does not hold vertex 0.
 *
 * Weighted, the top row binds `hip` and its leg half and half and every other
 * vertex its leg alone, so a deform run counts influences that differ by vertex;
 * unweighted, the vertices are in `hip`'s space. `walk` turns both legs, moves
 * the slot's colour and keys four deform runs — one across both pieces, one by
 * `fromVertex` over single-bone vertices, one starting on an odd index with an
 * odd count, and the setup pose at each end — and `blink` hides the attachment
 * for a quarter second.
 */
export const SPLIT_PLATE = { width: 96, height: 64 } as const;
const SPLIT_COLS = [8, 24, 40, 56, 72, 88] as const;
const SPLIT_ROWS = [8, 32, 56] as const;
const SPLIT_GRID: ReadonlyArray<readonly number[]> = [
  [0, 1, 2, 3, 4, 5],
  [13, 14, 15, 16, 17, 6],
  [12, 11, 10, 9, 8, 7],
];
const SPLIT_BONES: Readonly<Record<string, readonly [number, number]>> = { hip: [48, 40], leg_l: [24, 40], leg_r: [72, 40] };

/** The probe's two specs as plain JSON, before any file is written. */
export function splitProbeSpecs(opts: { bridged: boolean; weighted: boolean }): { rig: unknown; motion: unknown } {
  const pos: Array<[number, number]> = [];
  SPLIT_GRID.forEach((row, r) => row.forEach((v, c) => (pos[v] = [SPLIT_COLS[c], SPLIT_ROWS[r]])));
  const cell = (c: number, r: number): number[] => [
    SPLIT_GRID[r][c], SPLIT_GRID[r][c + 1], SPLIT_GRID[r + 1][c + 1],
    SPLIT_GRID[r][c], SPLIT_GRID[r + 1][c + 1], SPLIT_GRID[r + 1][c],
  ];
  const cells = (columns: number[]): number[] => columns.flatMap((c) => [0, 1].flatMap((r) => cell(c, r)));
  const triangles = [...cells([3, 4]), ...(opts.bridged ? cells([2]) : []), ...cells([0, 1])];
  const uvs = pos.flatMap(([x, y]) => [x / SPLIT_PLATE.width, y / SPLIT_PLATE.height]);
  const world = (v: number): [number, number] => [pos[v][0], SPLIT_PLATE.height - pos[v][1]];
  const bind = (v: number, bone: string, weight: number): { bone: string; x: number; y: number; weight: number } => ({ bone, x: world(v)[0] - SPLIT_BONES[bone][0], y: world(v)[1] - SPLIT_BONES[bone][1], weight });
  const leg = (v: number): string => (pos[v][0] < SPLIT_BONES.hip[0] ? 'leg_l' : 'leg_r');
  const geometry = opts.weighted
    ? { weights: pos.map((p, v) => (p[1] === SPLIT_ROWS[0] ? [bind(v, 'hip', 0.5), bind(v, leg(v), 0.5)] : [bind(v, leg(v), 1)])) }
    : { vertices: pos.flatMap((_p, v) => [world(v)[0] - SPLIT_BONES.hip[0], world(v)[1] - SPLIT_BONES.hip[1]]) };
  // The deform array: 6 two-bone vertices and 12 one-bone ones weighted (48), one pair per vertex unweighted (36).
  const length = opts.weighted ? 48 : 36;
  const run = (n: number, seed: number): number[] => Array.from({ length: n }, (_v, k) => ((k * 7 + seed) % 11) - 5);
  const rig = {
    spec: 'rigc-rig/1',
    name: 'split_probe',
    skeleton: { width: SPLIT_PLATE.width, height: SPLIT_PLATE.height },
    bones: [
      { name: 'root' },
      { name: 'hip', parent: 'root', x: SPLIT_BONES.hip[0], y: SPLIT_BONES.hip[1] },
      { name: 'leg_l', parent: 'hip', x: SPLIT_BONES.leg_l[0] - SPLIT_BONES.hip[0], y: 0, length: 30 },
      { name: 'leg_r', parent: 'hip', x: SPLIT_BONES.leg_r[0] - SPLIT_BONES.hip[0], y: 0, length: 30 },
    ],
    slots: [
      { name: 'body', bone: 'hip' },
      { name: 'legs', bone: 'hip' },
    ],
    skins: { default: { body: { body: { image: 'body.png' } }, legs: { legs: { type: 'mesh', image: 'legs.png', uvs, triangles, ...geometry } } } },
  };
  const motion = {
    spec: 'rigc-motion/1',
    archetype: 'split_probe',
    cut: 'split_probe',
    easings: { soft: [0.25, 0, 0.75, 1] },
    setup: { body: { attachment: 'body' }, legs: { attachment: 'legs' } },
    animations: {
      walk: {
        duration: 2,
        tracks: [
          { bone: 'leg_l', property: 'rotate', keys: [{ t: 0, v: [0], ease: 'soft' }, { t: 1, v: [20], ease: 'soft' }, { t: 2, v: [0] }] },
          { bone: 'leg_r', property: 'rotate', keys: [{ t: 0, v: [0], ease: 'soft' }, { t: 1, v: [-15], ease: 'soft' }, { t: 2, v: [0] }] },
          { slot: 'legs', property: 'rgba', keys: [{ t: 0, v: [1, 1, 1, 1] }, { t: 1, v: [1, 0.5, 0.5, 0.8] }, { t: 2, v: [1, 1, 1, 1] }] },
        ],
        deform: [
          {
            slot: 'legs',
            attachment: 'legs',
            keys: [
              { t: 0 },
              { t: 0.5, offset: 4, vertices: run(length - 8, 1), ease: 'soft' },
              { t: 1, fromVertex: 6, vertices: run(6, 3) },
              { t: 1.5, offset: opts.weighted ? 25 : 13, vertices: run(opts.weighted ? 9 : 7, 5), ease: 'soft' },
              { t: 2 },
            ],
          },
        ],
      },
      blink: {
        duration: 1,
        tracks: [{ slot: 'legs', property: 'attachment', keys: [{ t: 0, v: 'legs' }, { t: 0.5, v: null }, { t: 0.75, v: 'legs' }, { t: 1, v: 'legs' }] }],
      },
    },
  };
  return { rig, motion };
}

/** The probe's two specs written into `dir` beside its two plates. */
export function writeSplitProbe(dir: string, opts: { bridged: boolean; weighted: boolean }, edit?: (specs: { rig: unknown; motion: unknown }) => void): { rig: string; motion: string } {
  mkdirSync(dir, { recursive: true });
  writePlate(join(dir, 'legs.png'), SPLIT_PLATE.width, SPLIT_PLATE.height, 'legs');
  writePlate(join(dir, 'body.png'), 32, 32, 'body');
  const specs = splitProbeSpecs(opts);
  edit?.(specs);
  const rig = join(dir, 'rig.json');
  const motion = join(dir, 'motion.json');
  writeFileSync(rig, `${JSON.stringify(specs.rig, null, 2)}\n`);
  writeFileSync(motion, `${JSON.stringify(specs.motion, null, 2)}\n`);
  return { rig, motion };
}

/** The probe's two specs parsed — what `splitMesh` takes. */
export function parsedSplitProbe(opts: { bridged: boolean; weighted: boolean }): { rig: RigSpec; motion: MotionSpec } {
  const specs = splitProbeSpecs(opts);
  return { rig: parseRigSpec(specs.rig, 'the split probe rig'), motion: parseMotionSpec(specs.motion, 'the split probe motion') };
}

/** A proposal `splitMesh` handed back, written into `dir` the way `rigc split` writes it — what a plant is built from. */
export function writeSplitProposal(dir: string, rig: RigSpec, motion: MotionSpec, record: SplitRecord): { rig: string; motion: string } {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'rig.json'), `${JSON.stringify(rig, null, 2)}\n`);
  writeFileSync(join(dir, 'motion.json'), `${JSON.stringify(motion, null, 2)}\n`);
  writeFileSync(join(dir, 'split.json'), `${JSON.stringify(record, null, 2)}\n`);
  return { rig: join(dir, 'rig.json'), motion: join(dir, 'motion.json') };
}

/** Per encoding: the original's build, the two-island specs, and the CLI's proposal of them. */
export type Subject = { label: string; weighted: boolean; originalOut: string; islands: { rig: string; motion: string }; proposalDir: string; split: ReturnType<typeof runCli>; pre: string[] };
