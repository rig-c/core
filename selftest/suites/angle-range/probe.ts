import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runCli } from '../../support/run-cli.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';

/**
 * The angle probe's chosen numbers. `base` swings in the world, `link` hangs off
 * its tip and is keyed against it, `tail` hangs off the same tip and is moved by
 * a physics constraint alone, and `vane`, off the root, answers the wind (for the
 * geometry file's `environment` key). Every key falls on the protocol grid, so
 * the keyed range is reached on a frame.
 */
export const ANGLE_PROBE = {
  base: { length: 40, turn: [[0, 0], [0.5, 40], [1, -25], [2, 0]] },
  link: { x: 40, length: 30, turn: [[0, 0], [0.5, 35], [1, -20], [1.5, 10], [2, 0]], spin: 200 },
  turnDuration: 2,
  spinDuration: 1,
  inertia: { low: 0.2, high: 0.8 },
} as const;

/** The probe rig and motion with the tail's `inertia`, built; the build directory, or why it is not there. */
export function buildAngleProbe(inertia: number): { outDir: string; work: string; built: string[] } {
  const { base, link } = ANGLE_PROBE;
  const dirs = writeProbeRig({
    bones: [
      { name: 'root' },
      { name: 'base', parent: 'root', x: 0, y: 0, length: base.length },
      { name: 'link', parent: 'base', x: link.x, y: 0, length: link.length },
      { name: 'tail', parent: 'base', x: link.x, y: 0, length: link.length },
      { name: 'vane', parent: 'root', x: -40, y: 0, length: 20 },
    ],
    slots: [
      { name: 'base', bone: 'base', attachment: 'block' },
      { name: 'link', bone: 'link', attachment: 'block' },
      { name: 'tail', bone: 'tail', attachment: 'marker' },
      { name: 'vane', bone: 'vane', attachment: 'marker' },
    ],
    skins: {
      default: {
        base: { block: { image: 'block.png' } },
        link: { block: { image: 'block.png' } },
        tail: { marker: { image: 'marker.png' } },
        vane: { marker: { image: 'marker.png' } },
      },
    },
  });
  const keys = (pairs: ReadonlyArray<readonly [number, number]>): Array<{ t: number; v: number[] }> => pairs.map(([t, v]) => ({ t, v: [v] }));
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(
    motionPath,
    `${JSON.stringify(
      {
        spec: 'rigc-motion/1',
        archetype: 'static_probe',
        cut: 'static_probe',
        easings: {},
        physics: {
          tail_swing: { bone: 'tail', rotate: 1, inertia, strength: 60, damping: 0.85, mass: 1, mix: 1 },
          vane_swing: { bone: 'vane', rotate: 1, inertia: 0.5, strength: 60, damping: 0.85, mass: 1, mix: 1, wind: 1 },
        },
        animations: {
          turn: {
            duration: ANGLE_PROBE.turnDuration,
            loop: false,
            tracks: [
              { bone: 'base', property: 'rotate', keys: keys(base.turn) },
              { bone: 'link', property: 'rotate', keys: keys(link.turn) },
            ],
          },
          spin: { duration: ANGLE_PROBE.spinDuration, loop: false, tracks: [{ bone: 'link', property: 'rotate', keys: keys([[0, 0], [ANGLE_PROBE.spinDuration, link.spin]]) }] },
        },
      },
      null,
      2,
    )}\n`,
  );
  const built: string[] = [];
  const build = runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', dirs.outDir]);
  if (build.status !== 0) built.push(`the angle probe (inertia ${inertia}) did not build (exit ${String(build.status)}): ${(build.stdout + build.stderr).trim().slice(-400)}`);
  return { outDir: dirs.outDir, work: dirs.dir, built };
}
