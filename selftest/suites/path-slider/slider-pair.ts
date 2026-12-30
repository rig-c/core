import { type ProbeDirs } from '../../support/probe-refusal.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';

// ---------------------------------------------------------------------------
// two sliders meeting on one target (issue #402)
// ---------------------------------------------------------------------------
//
// ⭐ The shape a parameter-driven face has — one slider per axis, all of them on
// the same bones — and the one A37 had no opinion about. Two dials drive two
// animations that key the SAME bone, so "did they compose or did one erase the
// other" is a number this rig can be asked for rather than a claim.
//
// The arithmetic is chosen to be exact at the sample the controls read. At
// sample 2 of 4 the played animation has each dial at 22.5°, `scale` 0.011111
// (≈ 1/90) makes that time 0.25, and the two animations reach 30° and 75° at
// their own t=1 — so yaw contributes 7.50°, pitch 18.75°, and the three
// outcomes are 7.50 (yaw alone), 18.75 (pitch alone) and 26.25 (the sum). No
// tolerance can hide which of those a build landed on.
export const SLIDER_PAIR_BONES = [
  { name: 'root' },
  // The base probe's own slots hang off `block`, so it stays.
  { name: 'block', parent: 'root', x: 0, y: 0, length: 12 },
  { name: 'yaw-dial', parent: 'root', x: 0, y: 40 },
  { name: 'pitch-dial', parent: 'root', x: 20, y: 40 },
  { name: 'flag', parent: 'root', x: 40, y: 0, length: 20 },
  { name: 'tilt', parent: 'root', x: 60, y: 0, length: 20 },
];

/** `writeProbeRig`'s own default skin, restated so a control can add skins beside it. */
export const PROBE_DEFAULT_SKIN = {
  block: { block: { image: 'block.png' } },
  marker: { marker: { image: 'marker.png' } },
};

/** One slider on one dial, with whatever flags the case is about. */
export function pairSlider(name: string, animation: string, bone: string, patch: Record<string, unknown> = {}): Record<string, unknown> {
  return { name, type: 'slider', animation, bone, property: 'rotate', scale: 0.011111, ...patch };
}

export function sliderPairDirs(constraints: Array<Record<string, unknown>>, skins?: Record<string, unknown>): ProbeDirs {
  return writeProbeRig({ bones: SLIDER_PAIR_BONES, constraints, ...(skins ? { skins } : {}) });
}

/** The animations the sliders apply, plus `turn`, which is what a player is running. */
export function sliderPairMotion(extra: Record<string, unknown> = {}): Record<string, unknown> {
  const ramp = (bone: string, at: number): Record<string, unknown> => ({
    duration: 1,
    loop: false,
    tracks: [{ bone, property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [at] }] }],
  });
  return {
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: {},
    animations: {
      'yaw-pose': ramp('flag', 30),
      'pitch-pose': ramp('flag', 75),
      'tilt-pose': ramp('tilt', 75),
      turn: {
        duration: 1,
        loop: false,
        tracks: [
          { bone: 'yaw-dial', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [45] }] },
          { bone: 'pitch-dial', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [45] }] },
        ],
      },
      ...extra,
    },
  };
}
