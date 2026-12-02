import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from '../../src/compile.ts';
import type { ProbeDirs } from './probe-refusal.ts';
import { writeProbeRig } from './probe-rig.ts';
import { STATIC_MOTION } from './static-motion.ts';

/** The probe rig with its `block` slot carrying the given authored mesh. */
function meshProbe(mesh: Record<string, unknown>): ProbeDirs {
  return writeProbeRig({ skins: { default: { block: { block: mesh }, marker: { marker: { image: 'marker.png' } } } } });
}

/** Compile the probe against the static motion, for the artifact rather than the gate. */
function compileProbe(dirs: ProbeDirs): ReturnType<typeof compile> {
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
  return compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
}

export { meshProbe, compileProbe };
