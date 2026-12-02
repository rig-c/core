import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The static probe's motion spec (`STATIC_MOTION`) written beside a probe's rig, and its path — what `gateProbe` writes. */
function staticMotionIn(dir: string): string {
  const motionPath = join(dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
  return motionPath;
}

const STATIC_MOTION = {
  spec: 'rigc-motion/1',
  archetype: 'static_probe',
  cut: 'static_probe',
  easings: {},
  animations: {},
};

export { STATIC_MOTION, staticMotionIn };
