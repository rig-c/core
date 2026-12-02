import { writeProbeRig } from './probe-rig.ts';
import { runCli } from './run-cli.ts';
import { SLIDE_MOTION } from './slide-probe-motion.ts';
import { type Posable, loadPosable } from '../../src/render.ts';
import { writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

/** The clip fixture's polygon, in the bone's own space: smaller than both parts, so each has pixels to lose. */
const CLIP_PROBE_POLYGON = [-2, -2, 2, -2, 2, 2, -2, 2];

/**
 * Which clip fixture: `clipped` masks `block` (clip → block → marker, ending at
 * block); `bare` is the same skeleton with the clip slot left empty; `ended`
 * masks `marker` and ends there, with `block` drawn after it.
 */
type ClipVariant = 'clipped' | 'bare' | 'ended';

interface ClipProbe {
  variant: ClipVariant;
  dir: string;
  outDir: string;
  posable: Posable | null;
  buildError: string;
}

/** The static probe rig with a clipping slot added, built through the CLI. */
function writeClipProbe(variant: ClipVariant): ClipProbe {
  const end = variant === 'ended' ? 'marker' : 'block';
  const mask = { name: 'mask', bone: 'block', ...(variant === 'bare' ? {} : { attachment: 'mask' }) };
  const parts =
    variant === 'ended'
      ? [{ name: 'marker', bone: 'block', attachment: 'marker' }, { name: 'block', bone: 'block', attachment: 'block' }]
      : [{ name: 'block', bone: 'block', attachment: 'block' }, { name: 'marker', bone: 'block', attachment: 'marker' }];
  const dirs = writeProbeRig({
    slots: [mask, ...parts],
    skins: {
      default: {
        block: { block: { image: 'block.png' } },
        marker: { marker: { image: 'marker.png' } },
        mask: {
          mask: { type: 'clipping', vertexCount: CLIP_PROBE_POLYGON.length / 2, vertices: CLIP_PROBE_POLYGON, end },
        },
      },
    },
  });
  // The empty clip slot states its emptiness: the compiler guesses no setup pose.
  const motion = variant === 'bare' ? { ...SLIDE_MOTION, setup: { mask: { attachment: null } } } : SLIDE_MOTION;
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
  const build = runCli([
    'build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', dirs.outDir, '--copy-images',
  ]);
  const skeletonPath = join(dirs.outDir, 'skeleton.json');
  const posable =
    build.status === 0 && existsSync(skeletonPath)
      ? loadPosable(skeletonPath, join(dirs.outDir, 'skeleton.atlas'), dirs.outDir)
      : null;
  return {
    variant,
    dir: dirs.dir,
    outDir: dirs.outDir,
    posable,
    buildError: `exit=${String(build.status)} ${build.stderr.split('\n')[0]}`,
  };
}

export { CLIP_PROBE_POLYGON, writeClipProbe };
export type { ClipProbe };
