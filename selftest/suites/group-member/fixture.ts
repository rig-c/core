import { emittedBoneKeys } from '../../support/emitted-bone-keys.ts';
import { type CompileResult } from '../../../src/types.ts';

/**
 * The face-shaped probe: six sibling bones under one parent, plus one part
 * hanging off the grandparent and one bone under a different parent.
 *
 * ⭐ Every coordinate here is chosen so that **this file can derive every
 * expected value from docs/FACE.md's own closed forms**, which is the only
 * honest control on a generator: a fixture with the compiler's numbers baked in
 * would prove that the compiler agrees with itself. `far`/`near` are the eye
 * pair (∓62, the worked example's own), `axis_a`/`axis_b` sit ON the axis so
 * their values must come out equal from the arithmetic rather than from a group
 * entry, and `stray` is under `root` so the different-parent refusal has
 * something to fire on.
 */
export const MEMBER_R = 170;

export const MEMBER_BONES: Array<{ name: string; x: number; y: number; depth: number }> = [
  { name: 'far', x: -62, y: -15, depth: 150 },
  { name: 'near', x: 62, y: -15, depth: 150 },
  { name: 'high', x: -62, y: 36, depth: 158 },
  { name: 'axis_a', x: 0, y: -64, depth: 192 },
  { name: 'axis_b', x: 0, y: -106, depth: 166 },
];

export const MEMBER_GROUP = MEMBER_BONES.map((b) => b.name);

export const MEMBER_RIG = {
  bones: [
    { name: 'root' },
    { name: 'head', parent: 'root', x: 0, y: 140 },
    { name: 'shift', parent: 'head', x: 0, y: 0 },
    ...MEMBER_BONES.map((b) => ({ name: b.name, parent: 'shift', x: b.x, y: b.y })),
    // Under `root` rather than `shift`: a member whose coordinate is measured
    // from a different origin, which is the case a model may not average over.
    { name: 'stray', parent: 'root', x: 40, y: 0 },
  ],
  slots: [{ name: 'block', bone: 'head', attachment: 'block' }],
  skins: { default: { block: { block: { image: 'block.png' } } } },
};

/** docs/FACE.md §3: the displacement, with whatever depth the parent carries. */
export function memberShift(x: number, depth: number, degrees: number, carried: number): number {
  const t = (degrees * Math.PI) / 180;
  return x * (Math.cos(t) - 1) - (depth - carried) * Math.sin(t);
}

/** docs/FACE.md §5: the foreshortening of a rigid part on a turning surface. */
export function memberForeshorten(x: number, depth: number, degrees: number): number {
  const t = (degrees * Math.PI) / 180;
  const alpha = Math.atan2(x, depth);
  return Math.cos(alpha - t) / Math.cos(alpha);
}

/** A motion spec over `MEMBER_RIG`, with whatever tracks are handed in. */
export function memberMotion(
  tracks: Array<Record<string, unknown>>,
  groups?: Record<string, string[]>,
  duration = 1,
): Record<string, unknown> {
  return {
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: { swell: [0.42, 0, 0.58, 1] },
    groups: groups ?? { features: MEMBER_GROUP },
    animations: { turn: { duration, loop: false, tracks } },
  };
}

/** Every member's emitted value at one key index, in member order. */
export function emittedMemberValues(result: CompileResult, timeline: string, key: number, members: string[] = MEMBER_GROUP): number[] {
  return members.map((name) => Number(emittedBoneKeys(result, 'turn', name, timeline)[key]?.value));
}
