import { PASS_PLATE } from '../../fixtures/public.ts';

/** The probe's sets: their frame count at `fps`, and the hip's pose at a time — angle (degrees, CCW), x scale, x shift. */
const PASS_PROBE_SETS = {
  swing: (t: number) => ({ theta: PASS_PLATE.swing * (t <= PASS_PLATE.duration / 2 ? t : PASS_PLATE.duration - t) / (PASS_PLATE.duration / 2), sx: 1, tx: 0 }),
  swing_behind: (t: number) => ({ theta: PASS_PLATE.swing * (t <= PASS_PLATE.duration / 2 ? t : PASS_PLATE.duration - t) / (PASS_PLATE.duration / 2), sx: 1, tx: 0 }),
  rest: (_t: number) => ({ theta: 0, sx: 1, tx: 0 }),
  squash: (_t: number) => ({ theta: 0, sx: PASS_PLATE.squash.scale, tx: PASS_PLATE.squash.shift }),
} as const;
const PASS_PROBE_DURATIONS: Record<keyof typeof PASS_PROBE_SETS, number> = { swing: PASS_PLATE.duration, swing_behind: PASS_PLATE.duration, rest: 1, squash: 1 };

export { PASS_PROBE_SETS, PASS_PROBE_DURATIONS };
