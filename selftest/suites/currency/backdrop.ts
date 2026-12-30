import { type Options } from '../../support/legacy-fixtures.ts';
import { gateLooseAndPacked } from '../../support/loose-packed-probes.ts';
import { writeProbePng, writeProbeRig } from '../../support/probe-rig.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The static probe with no stage and one opaque RGBA backdrop as big as the
 * probe's old stage — a rig spec's build, which has no way to name a base
 * plate — gated loose and packed under `rig-play`.
 */
export function gateStagelessSpecBackdrop(): ReturnType<typeof gateLooseAndPacked> & { part: string } {
  const dirs = writeProbeRig({ skeleton: { width: null, height: null } });
  writeProbePng(join(dirs.dir, 'block.png'), 64, 64, [40, 60, 90, 255]);
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
  const opts: Options = { rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir };
  return { ...gateLooseAndPacked(opts, 'rig-play'), part: 'block' };
}
