import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runCli } from '../../support/run-cli.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';

/**
 * The fold probe's chosen numbers, world units. Every bone sits at the origin,
 * so a vertex's bone-local position is its world position, and every expected
 * frame below is derived from these by the area formula — never read off a run.
 *
 * - `sheet` — a quadrilateral split on its diagonal into triangles 0 (v0 v1 v2),
 *   half of a 20 × 20 square, and 1 (v0 v2 v3), with v3 at (−side, side) so the
 *   mesh reaches past triangle 0's box (issue #1386: a box of the whole mesh is
 *   then wider than the folded triangle's). v3's UV is the square's corner (0, 0),
 *   so both triangles keep the mesh's sense. v1 alone is weighted to `lift`, which
 *   `bend` translates by `lift` at s = 1, so triangle 0 turns over once its doubled
 *   area `side² − side·(lift.y − lift.x)·s`, written out in `foldProbeFolds`, goes
 *   below zero; triangle 1 holds no moving vertex. Setup-pose areas: triangle 0
 *   side²/2, triangle 1 side² (`foldProbeSheetAreas`).
 * - `still` — one triangle on the root, which nothing moves.
 * - `odd` — a square at y −40 with two triangles that are wrong at the setup
 *   pose: triangle 2 (v2 v3 v4), whose UVs are mirrored against the rest of the
 *   mesh, and triangle 3 (v0 v2 v1), with v1 on the line v0–v2 in the world and
 *   in the UVs. v1 and v3 are weighted to `nudge`, which `bend` moves so that
 *   triangle 2's world sign flips and triangle 3 gains an area — both would be
 *   counted by a reading that did not set them aside.
 *
 * `bend` keys s linearly 0 → 1 → 0 over one second at its middle; `rest` keys
 * nothing that moves, so a second set shows every mesh again.
 */
export const FOLD_PROBE = {
  side: 20,
  lift: { x: -15, y: 30 },
  nudge: { x: -25, y: -5 },
  oddY: -40,
  duration: 1,
} as const;

/** `bend`'s s at time t: up linearly to 1 at the middle, and back. */
export function foldProbeS(t: number): number {
  const half = FOLD_PROBE.duration / 2;
  return t <= half ? t / half : (FOLD_PROBE.duration - t) / half;
}

/**
 * The frames of `bend` at `fps` on which `sheet`'s triangle 0 is turned over,
 * from the probe's numbers: v0 (0, 0), v1 (side + lift.x·s, lift.y·s), v2 (side, side),
 * and twice its area (v1 − v0) × (v2 − v0) = (side + lift.x·s)·side − side·lift.y·s.
 */
export function foldProbeFolds(fps: number): number[] {
  const { side, lift, duration } = FOLD_PROBE;
  const out: number[] = [];
  for (let i = 0; i <= Math.round(duration * fps); i++) {
    const s = foldProbeS(i / fps);
    if ((side + lift.x * s) * side - side * lift.y * s < 0) out.push(i);
  }
  return out;
}

/** `sheet`'s triangle 0's vertices as `bend` poses them at time t, from the probe's numbers: v0, v1 and v2. */
export function foldProbeTriangle0(t: number): Array<[number, number]> {
  const { side, lift } = FOLD_PROBE;
  const s = foldProbeS(t);
  return [[0, 0], [side + lift.x * s, lift.y * s], [side, side]];
}

/** `sheet`'s setup-pose areas: triangle 0 (half the square) and triangle 1 (v0, v2 and v3 at (−side, side)), and the mesh's — summed in index order, as the reading sums. */
export function foldProbeSheetAreas(): { folded: number; mesh: number } {
  const { side } = FOLD_PROBE;
  const folded = (side * side) / 2;
  return { folded, mesh: 0 + folded + side * side };
}

/** The fold probe: three meshes, two animations — built with a model document, so the core poses it. */
export function writeFoldProbe(): { outDir: string; work: string; built: string[] } {
  const { side, lift, nudge, oddY, duration } = FOLD_PROBE;
  const square: Array<[number, number]> = [[0, 0], [side, 0], [side, side], [0, side]];
  const sheet: Array<[number, number]> = [[0, 0], [side, 0], [side, side], [-side, side]];
  const uvOf = ([x, y]: [number, number]): [number, number] => [x / side, 1 - y / side];
  const weighted = (points: Array<[number, number]>, moving: ReadonlySet<number>, bone: string): unknown[] =>
    points.map(([x, y], i) => [{ bone: moving.has(i) ? bone : 'root', x, y, weight: 1 }]);
  // odd, numbered along its outline as the format requires: v0 the square's corner, v1 halfway along to v2 (on the
  // line, so triangle 3 has no area), v2 the next corner, v3 to the right of edge v2–v4, v4 and v5 the top corners.
  const oddLocal: Array<[number, number]> = [[0, 0], [side / 2, 0], [side, 0], [side * 1.5, side / 2], [side, side], [0, side]];
  const odd: Array<[number, number]> = oddLocal.map(([x, y]) => [x, y + oddY]);
  // v3's UV sits inside the square, left of v2–v4: triangle 2 is drawn mirrored. v1's is on v0–v2, as its world point is.
  const oddUvs = oddLocal.map((p, i) => (i === 3 ? ([0.5, 0.5] as [number, number]) : uvOf(p)));
  const dirs = writeProbeRig({
    bones: [{ name: 'root' }, { name: 'lift', parent: 'root' }, { name: 'nudge', parent: 'root' }],
    slots: [
      { name: 'sheet', bone: 'root', attachment: 'sheet' },
      { name: 'still', bone: 'root', attachment: 'still' },
      { name: 'odd', bone: 'root', attachment: 'odd' },
    ],
    skins: {
      default: {
        sheet: { sheet: { type: 'mesh', image: 'block.png', uvs: square.flatMap(uvOf), triangles: [0, 1, 2, 0, 2, 3], hull: 4, weights: weighted(sheet, new Set([1]), 'lift') } },
        still: { still: { type: 'mesh', image: 'block.png', uvs: [0, 1, 1, 1, 0, 0], triangles: [0, 1, 2], hull: 3, vertices: [2 * side, 0, 3 * side, 0, 2 * side, side] } },
        odd: { odd: { type: 'mesh', image: 'block.png', uvs: oddUvs.flat(), triangles: [0, 2, 4, 0, 4, 5, 2, 3, 4, 0, 2, 1], hull: odd.length, weights: weighted(odd, new Set([1, 3]), 'nudge') } },
      },
    },
  });
  const motionPath = join(dirs.dir, 'probe.motion.json');
  const there = (v: { x: number; y: number }): unknown[] => [{ t: 0, v: [0, 0] }, { t: duration / 2, v: [v.x, v.y] }, { t: duration, v: [0, 0] }];
  writeFileSync(
    motionPath,
    `${JSON.stringify({
      spec: 'rigc-motion/1',
      archetype: 'static_probe',
      cut: 'static_probe',
      easings: {},
      animations: {
        bend: { duration, loop: false, tracks: [{ bone: 'lift', property: 'translate', keys: there(lift) }, { bone: 'nudge', property: 'translate', keys: there(nudge) }] },
        rest: { duration, loop: false, tracks: [{ bone: 'root', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: duration, v: [0] }] }] },
      },
    }, null, 2)}\n`,
  );
  const built: string[] = [];
  const build = runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', dirs.outDir]);
  if (build.status !== 0) built.push(`the fold probe did not build (exit ${String(build.status)}): ${(build.stdout + build.stderr).trim().slice(-400)}`);
  return { outDir: dirs.outDir, work: dirs.dir, built };
}
