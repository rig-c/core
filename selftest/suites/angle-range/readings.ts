import { type AngleRangeReading } from '../../../src/anglerange.ts';
import { SPINE_PI_RELATIVE } from '../../support/spine-pi-tolerance.ts';
import { ANGLE_PROBE } from './probe.ts';

/** A keyed track's lowest and highest value and the frame each is first reached on at `fps` — from the keys alone (linear between them). */
export function keyedExtremes(pairs: ReadonlyArray<readonly [number, number]>, fps: number): { low: [number, number]; high: [number, number] } {
  let low: [number, number] = [pairs[0][1], Math.round(pairs[0][0] * fps)];
  let high: [number, number] = [...low];
  for (const [t, v] of pairs) {
    if (v < low[0]) low = [v, Math.round(t * fps)];
    if (v > high[0]) high = [v, Math.round(t * fps)];
  }
  return { low, high };
}

/** The line `render --angle-range` must print for a keyed pair, written out here from the keys — the format and the numbers both. */
export function keyedAngleLine(set: string, bone: string, against: string, pairs: ReadonlyArray<readonly [number, number]>, duration: number, fps: number): string {
  const { low, high } = keyedExtremes(pairs, fps);
  return (
    `"${set}": bone "${bone}" against "${against}" ranges ${low[0].toFixed(4)}° to ${high[0].toFixed(4)}° (a span of ${(high[0] - low[0]).toFixed(4)}°) ` +
    `over ${Math.round(duration * fps) + 1} frame(s) at ${fps} fps; lowest at frame ${low[1]} (t=${(low[1] / fps).toFixed(4)}s), highest at frame ${high[1]} (t=${(high[1] / fps).toFixed(4)}s)`
  );
}

/** AR01's reading: `link` against `base` on `turn`, and on `spin` past half a turn, is the keyed range — numbers within spine-core's π (`SPINE_PI_RELATIVE`) and frames exactly. */
export function angleKeyedFaults(readings: ReadonlyMap<string, readonly AngleRangeReading[]>, fps: number): string[] {
  const faults: string[] = [];
  const { link, turnDuration, spinDuration } = ANGLE_PROBE;
  for (const [set, pairs, duration] of [['turn', link.turn, turnDuration], ['spin', [[0, 0], [spinDuration, link.spin]], spinDuration]] as const) {
    const r = readings.get(set)?.find((p) => p.bone === 'link' && p.relativeTo === 'base');
    if (r === undefined) {
      faults.push(`no reading of "link:base" on "${set}"`);
      continue;
    }
    const { low, high } = keyedExtremes(pairs, fps);
    if (Math.abs(r.low.degrees - low[0]) > SPINE_PI_RELATIVE * Math.max(1, Math.abs(low[0])) || r.low.index !== low[1]) faults.push(`"${set}" "link:base" reads its lowest ${r.low.degrees}° at frame ${r.low.index}, the keys give ${low[0]}° at frame ${low[1]}`);
    if (Math.abs(r.high.degrees - high[0]) > SPINE_PI_RELATIVE * Math.max(1, Math.abs(high[0])) || r.high.index !== high[1]) faults.push(`"${set}" "link:base" reads its highest ${r.high.degrees}° at frame ${r.high.index}, the keys give ${high[0]}° at frame ${high[1]}`);
    if (r.frames !== Math.round(duration * fps) + 1) faults.push(`"${set}" "link:base" read ${r.frames} frame(s), required ${Math.round(duration * fps) + 1}`);
  }
  return faults;
}

/** AR02's reading: the physics link reads a range on both builds, the inertia moves it, and the keyed link does not move with it. */
export function angleInertiaFaults(low: ReadonlyMap<string, readonly AngleRangeReading[]>, high: ReadonlyMap<string, readonly AngleRangeReading[]>): string[] {
  const faults: string[] = [];
  const span = (r: AngleRangeReading | undefined): number | null => (r === undefined ? null : r.high.degrees - r.low.degrees);
  const pick = (m: ReadonlyMap<string, readonly AngleRangeReading[]>, bone: string): AngleRangeReading | undefined => m.get('turn')?.find((p) => p.bone === bone && p.relativeTo === 'base');
  const [lowTail, highTail] = [span(pick(low, 'tail')), span(pick(high, 'tail'))];
  if (lowTail === null || highTail === null) return ['no reading of "tail:base" on "turn" on one of the two builds'];
  // At the printed precision: a range the line cannot show is not a range, and a move it cannot show is not a move.
  if (lowTail.toFixed(4) === '0.0000' || highTail.toFixed(4) === '0.0000') faults.push(`"tail:base" spans ${lowTail.toFixed(4)}° at inertia ${ANGLE_PROBE.inertia.low} and ${highTail.toFixed(4)}° at ${ANGLE_PROBE.inertia.high} — a physics link the base swings reads no range`);
  if (lowTail.toFixed(4) === highTail.toFixed(4)) faults.push(`"tail:base" spans ${lowTail.toFixed(4)}° at both inertias — the reading does not move with the value it is read to scale`);
  if (JSON.stringify(pick(low, 'link')) !== JSON.stringify(pick(high, 'link'))) faults.push('"link:base", keyed and on no physics constraint, reads differently on the two builds');
  return faults;
}
