import { type ProbeDirs, refusal } from '../../support/probe-refusal.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { type reportCase } from '../../support/report.ts';
import { join } from 'node:path';

export function motionProbes(say: (...args: Parameters<typeof reportCase>) => void) {
  const dirs = writeProbeRig();
  /** A rig whose `ghost` slot has no attachment in any skin — see MP01/MP02. */
  const ghostDirs = writeProbeRig({
    slots: [
      { name: 'block', bone: 'block', attachment: 'block' },
      { name: 'marker', bone: 'block', attachment: 'marker' },
      { name: 'ghost', bone: 'block' },
    ],
  });
  /** A rig that leaves both slots' setup poses to the motion spec — see MP08..MP11. */
  const setupDirs = writeProbeRig({
    slots: [
      { name: 'block', bone: 'block' },
      { name: 'marker', bone: 'block' },
    ],
  });

  const base: Record<string, unknown> = {
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: {},
    animations: {},
  };
  /** The base spec with one field replaced — the shape most cases below need. */
  const withField = (field: string, value: unknown): Record<string, unknown> => ({ ...base, [field]: value });
  /** One animation, one bone `rotate` track, whatever keys and track fields are given. */
  const rotate = (keys: unknown[], track: Record<string, unknown> = {}): Record<string, unknown> => ({
    ...base,
    easings: { soft: [0.42, 0, 0.58, 1] },
    animations: { move: { duration: 1, loop: false, tracks: [{ bone: 'block', property: 'rotate', keys, ...track }] } },
  });
  /** One animation whose `tracks` are empty and whose extra families are given. */
  const beside = (extra: Record<string, unknown>): Record<string, unknown> => ({
    ...base,
    animations: { move: { duration: 1, loop: false, tracks: [], ...extra } },
  });

  /** Refused by a `CompileError` whose message names this file and this substring. */
  const named = (
    name: string,
    probe: ProbeDirs,
    motion: Record<string, unknown>,
    fragment: string,
    why: string,
  ): void => {
    const message = refusal(probe, motion);
    say(
      name,
      message !== null && message.includes(join(probe.dir, 'probe.motion.json')) && message.includes(fragment),
      message === null ? 'the compile went through' : `refused with: ${message}`,
      why,
    );
  };

  return { dirs, ghostDirs, setupDirs, base, withField, rotate, beside, named, say };
}

export type MotionProbes = ReturnType<typeof motionProbes>;
