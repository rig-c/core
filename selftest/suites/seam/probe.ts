import { PASS_PLATE } from '../../../fixtures/public.ts';
import { type SeamPair, type SeamPairReading } from '../../../src/seam.ts';

/**
 * How far the seam probe turns the skirt, in degrees: the issue's figure, past
 * the 30° the probe's own `swing` reaches. Chosen, not measured.
 */
export const SEAM_TURN = 40;

/** Both skirt interfaces and the two leg copies: the front copy hides the rear ghost and supplies the visible positive control. */
export const SEAM_PROBE_PAIRS: readonly SeamPair[] = [
  { a: 'skirt', b: 'leg' },
  { a: 'leg_front', b: 'leg' },
  { a: 'skirt', b: 'leg_front' },
];

/** A world box `[minX, minY, maxX, maxY]`. */
export type SeamProbeBox = [number, number, number, number];

/**
 * The probe's drawn rectangles, from `PASS_PLATE` alone: every plate is drawn one
 * texel to a world unit inside its transparent margin, so the cell the reading
 * grids by is one unit and a drawn rectangle is its plate's, inset by the margin.
 * The band is the rectangle both draw at the setup pose.
 */
export function seamProbeRects(): { skirt: SeamProbeBox; leg: SeamProbeBox; band: SeamProbeBox } {
  const { skirt, leg, margin, hipY, thighX } = PASS_PLATE;
  const s: SeamProbeBox = [-skirt.width / 2 + margin, hipY - skirt.height + margin, skirt.width / 2 - margin, hipY - margin];
  const l: SeamProbeBox = [thighX - leg.width / 2 + margin, hipY - leg.height + margin, thighX + leg.width / 2 - margin, hipY - margin];
  return { skirt: s, leg: l, band: [Math.max(s[0], l[0]), Math.max(s[1], l[1]), Math.min(s[2], l[2]), Math.min(s[3], l[3])] };
}

/** The leg's shift on `shift`: its own drawn width to the left, which carries its band out past the skirt's side and nowhere else. */
export const seamProbeShift = (): number => -(PASS_PLATE.leg.width - 2 * PASS_PLATE.margin);

/**
 * The mutant motion: the probe's own animations, and four more — `turn` holds the
 * hip at `SEAM_TURN`; `apart` holds the leg pulled down by its plate's height,
 * out of the skirt; `shift` holds the leg moved by `seamProbeShift`; `rigid`
 * turns the root, which carries every slot, by `SEAM_TURN` and back over the
 * swing's duration.
 */
export function seamProbeMotion(motionText: string): string {
  const motion = JSON.parse(motionText) as { animations: Record<string, unknown> };
  const hold = (bone: string, property: string, v: number[]) => ({ duration: 1, loop: false, tracks: [{ bone, property, keys: [{ t: 0, v }, { t: 1, v }] }] });
  motion.animations.turn = hold('hip', 'rotate', [SEAM_TURN]);
  motion.animations.apart = hold('thigh', 'translate', [0, -PASS_PLATE.leg.height]);
  motion.animations.shift = hold('thigh', 'translate', [seamProbeShift(), 0]);
  const d = PASS_PLATE.duration;
  motion.animations.rigid = { duration: d, loop: false, tracks: [{ bone: 'root', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: d / 2, v: [SEAM_TURN] }, { t: d, v: [0] }] }] };
  return `${JSON.stringify(motion, null, 2)}\n`;
}

/** The SKIP rig: the probe with its thigh moved right by half the skirt and half the leg, so the two drawings share no cell. */
export function seamProbeApartRig(rigText: string): string {
  const rig = JSON.parse(rigText) as { bones: Array<{ name: string; x?: number }> };
  const thigh = rig.bones.find((b) => b.name === 'thigh');
  if (thigh !== undefined) thigh.x = PASS_PLATE.skirt.width / 2 + PASS_PLATE.leg.width / 2;
  return `${JSON.stringify(rig, null, 2)}\n`;
}

/** Each set's frame count at `fps`. */
export const seamProbeFrames = (set: string, fps: number): number => Math.round((set === 'rigid' || set === 'swing' || set === 'swing_behind' ? PASS_PLATE.duration : 1) * fps) + 1;

export type SeamReadings = ReadonlyMap<string, readonly SeamPairReading[]>;

export const seamPairOf = (readings: SeamReadings, set: string, a: string, b: string): SeamPairReading | undefined => readings.get(set)?.find((p) => p.a === a && p.b === b);

/** Whether `inner` lies inside `outer`, up to the rounding of a posed corner. */
export const seamBoxInside = (inner: SeamProbeBox, outer: SeamProbeBox): boolean =>
  inner[0] >= outer[0] - 1e-6 && inner[1] >= outer[1] - 1e-6 && inner[2] <= outer[2] + 1e-6 && inner[3] <= outer[3] + 1e-6;
