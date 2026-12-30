import { PASS_PLATE } from '../../../fixtures/public.ts';
import { PASS_THROUGH_RUN, type PairReading, type PassPair } from '../../../src/passthrough.ts';
import { PASS_PROBE_DURATIONS, PASS_PROBE_SETS } from '../../support/pass-probe-poses.ts';

/** The pairs the probe is read with: the planted one, the leg drawn over, the declaration swapped, and the skirt with itself. */
export const PASS_PROBE_PAIRS: readonly PassPair[] = [
  { cloth: 'skirt', leg: 'leg' },
  { cloth: 'skirt', leg: 'leg_front' },
  { cloth: 'leg', leg: 'skirt' },
  { cloth: 'skirt', leg: 'skirt' },
];

/**
 * How far either boundary of the leg may move before the derivation below calls
 * a frame's run fragile: a hundredth of a unit, far above the rounding of a
 * region's corners and far below a step.
 */
export const PASS_PROBE_EPSILON = 0.01;

/**
 * The longest run on one frame of the probe, derived from `PASS_PLATE` alone —
 * never read off a run. Every plate is drawn one texel to a unit inside its
 * transparent margin, so the skirt's outermost drawn cells have their centres
 * half a unit inside its drawn edges, on every row from its drawn bottom to its
 * drawn top (a rectangle: every row ties, so the corner is the bottom row and
 * every row is read). The hip turns the skirt by θ about its own origin, after
 * scaling its x by `sx` and before shifting it by `tx`; the leg is the drawn
 * rectangle of its plate, which the hip does not move. Each row steps outward
 * from that centre, one unit at a time along the posed outward direction —
 * normalised (world steps) or as the pose carries one setup cell (`cells`) — and
 * counts the steps inside the leg. `grow` moves every edge of the leg outward by
 * that much, which is how the ε design check asks whether a frame's run is
 * fragile.
 */
function passProbeRun(pose: { theta: number; sx: number; tx: number }, cells: boolean, grow = 0): number {
  const { skirt, leg, margin, hipY, thighX } = PASS_PLATE;
  const legBox = [thighX - leg.width / 2 + margin - grow, hipY - leg.height + margin - grow, thighX + leg.width / 2 - margin + grow, hipY - margin + grow];
  const inLeg = (x: number, y: number): boolean => x > legBox[0] && x < legBox[2] && y > legBox[1] && y < legBox[3];
  const c = Math.cos((pose.theta * Math.PI) / 180);
  const s = Math.sin((pose.theta * Math.PI) / 180);
  const turn = (x: number, y: number): [number, number] => [c * x - s * y, s * x + c * y];
  let most = 0;
  for (let row = hipY - skirt.height + margin + 0.5; row < hipY - margin; row++) {
    for (const side of [-1, 1]) {
      const [rx, ry] = turn(pose.sx * side * (skirt.width / 2 - margin - 0.5), row - hipY);
      const origin = [pose.tx + rx, hipY + ry];
      const [dx, dy] = turn(side * pose.sx, 0);
      const length = cells ? 1 : Math.hypot(dx, dy);
      let k = 0;
      while (inLeg(origin[0] + ((k + 1) * dx) / length, origin[1] + ((k + 1) * dy) / length)) k++;
      most = Math.max(most, k);
    }
  }
  return most;
}

/** One set's derived runs, frame by frame, and whether every one survives the leg's edges moving by ε either way. */
export function passProbeRuns(set: keyof typeof PASS_PROBE_SETS, fps: number, cells = false): { runs: number[]; fragile: number[] } {
  const runs: number[] = [];
  const fragile: number[] = [];
  for (let i = 0; i <= Math.round(PASS_PROBE_DURATIONS[set] * fps); i++) {
    const pose = PASS_PROBE_SETS[set](i / fps);
    const run = passProbeRun(pose, cells);
    runs.push(run);
    if (passProbeRun(pose, cells, PASS_PROBE_EPSILON) !== run || passProbeRun(pose, cells, -PASS_PROBE_EPSILON) !== run) fragile.push(i);
  }
  return { runs, fragile };
}

/** The frames a derived run list passes on. */
export const passingFrames = (runs: readonly number[]): number[] => runs.flatMap((run, i) => (run >= PASS_THROUGH_RUN ? [i] : []));

/** The frames of `swing_behind` the draw-order key puts the leg over the skirt on: from `behind[0]` up to, not including, `behind[1]`. */
export function passProbeBehind(fps: number): number[] {
  const out: number[] = [];
  for (let i = 0; i <= Math.round(PASS_PLATE.duration * fps); i++) if (i / fps >= PASS_PLATE.behind[0] && i / fps < PASS_PLATE.behind[1]) out.push(i);
  return out;
}

export type PassReadings = ReadonlyMap<string, readonly PairReading[]>;

const pairOf = (readings: PassReadings, set: string, cloth: string, leg: string): PairReading | undefined =>
  readings.get(set)?.find((p) => p.cloth === cloth && p.leg === leg);

/** PX01's reading: `skirt` over `leg` on `swing` passes on exactly the derived frames, each with its derived run. */
export function passBar1Faults(readings: PassReadings, fps: number): string[] {
  const { runs } = passProbeRuns('swing', fps);
  const want = passingFrames(runs);
  const pair = pairOf(readings, 'swing', 'skirt', 'leg');
  if (pair === undefined) return ['no reading of "skirt:leg" on "swing"'];
  const faults: string[] = [];
  const got = pair.frames.map((f) => f.index);
  if (JSON.stringify(got) !== JSON.stringify(want)) faults.push(`"skirt:leg" on "swing" passes on [${got.join(', ')}], the probe's numbers put the hem through the leg on [${want.join(', ')}]`);
  for (const f of pair.frames) if (f.cells !== runs[f.index]) faults.push(`"swing" frame ${f.index} reads a run of ${f.cells}, the probe's numbers give ${runs[f.index]}`);
  if (pair.over !== runs.length) faults.push(`"skirt:leg" on "swing" read ${pair.over} frame(s), required all ${runs.length}`);
  return faults;
}

/** PX02's reading: the leg drawn over, the declaration swapped and the draw-order key each read nothing — the declared order, never both. */
export function passBar2Faults(readings: PassReadings, fps: number): string[] {
  const faults: string[] = [];
  for (const set of Object.keys(PASS_PROBE_SETS)) {
    const front = pairOf(readings, set, 'skirt', 'leg_front');
    if (front === undefined || front.over !== 0 || front.frames.length !== 0) faults.push(`"skirt:leg_front" on "${set}" reads ${JSON.stringify(front && { over: front.over, frames: front.frames.map((f) => f.index) })} — "leg_front" draws over the skirt, so no frame is read`);
  }
  const swapped = pairOf(readings, 'swing', 'leg', 'skirt');
  if (swapped === undefined || swapped.over !== 0 || swapped.frames.length !== 0) faults.push(`"leg:skirt" on "swing" reads ${JSON.stringify(swapped && { over: swapped.over, frames: swapped.frames.map((f) => f.index) })} — declared "leg" over "skirt", which it never is there`);
  const behind = passProbeBehind(fps);
  const want = passingFrames(passProbeRuns('swing_behind', fps).runs).filter((i) => !behind.includes(i));
  const pair = pairOf(readings, 'swing_behind', 'skirt', 'leg');
  if (pair === undefined) faults.push('no reading of "skirt:leg" on "swing_behind"');
  else {
    const got = pair.frames.map((f) => f.index);
    if (JSON.stringify(got) !== JSON.stringify(want)) faults.push(`"skirt:leg" on "swing_behind" passes on [${got.join(', ')}], required [${want.join(', ')}] — "swing"'s frames less [${behind.join(', ')}], where the leg is drawn over the skirt`);
    const total = Math.round(PASS_PLATE.duration * fps) + 1;
    if (pair.over !== total - behind.length) faults.push(`"skirt:leg" on "swing_behind" read ${pair.over} frame(s), required ${total - behind.length}`);
  }
  return faults;
}

/** PX03's reading: nothing moves on `rest` and it reads 0, the setup pose's clearance, and a slot paired with itself is never read. */
export function passBar3Faults(readings: PassReadings, fps: number): string[] {
  const faults: string[] = [];
  const want = passProbeRuns('rest', fps).runs[0];
  const rest = pairOf(readings, 'rest', 'skirt', 'leg');
  if (rest === undefined || rest.frames.length !== 0 || rest.deepest?.cells !== want) faults.push(`"skirt:leg" on "rest" reads ${JSON.stringify(rest && { frames: rest.frames.map((f) => f.index), deepest: rest.deepest?.cells })}, required no frame and a deepest run of ${want}`);
  for (const set of Object.keys(PASS_PROBE_SETS)) {
    const self = pairOf(readings, set, 'skirt', 'skirt');
    if (self === undefined || self.over !== 0 || self.frames.length !== 0) faults.push(`"skirt:skirt" on "${set}" reads ${JSON.stringify(self && { over: self.over, frames: self.frames.length })} — a slot does not draw over itself`);
  }
  return faults;
}

/** PX04's reading: the squashed skirt reads the run its world steps hold, which is below the line, on every frame. */
export function passSquashFaults(readings: PassReadings, fps: number): string[] {
  const { runs } = passProbeRuns('squash', fps);
  const pair = pairOf(readings, 'squash', 'skirt', 'leg');
  if (pair === undefined) return ['no reading of "skirt:leg" on "squash"'];
  const faults: string[] = [];
  const got = pair.frames.map((f) => f.index);
  const want = passingFrames(runs);
  if (JSON.stringify(got) !== JSON.stringify(want)) faults.push(`"skirt:leg" on "squash" passes on [${got.join(', ')}], the probe's numbers in world steps give [${want.join(', ')}]`);
  if (pair.deepest?.cells !== Math.max(...runs)) faults.push(`"skirt:leg" on "squash" reads a deepest run of ${String(pair.deepest?.cells)}, the probe's numbers in world steps give ${Math.max(...runs)}`);
  return faults;
}
