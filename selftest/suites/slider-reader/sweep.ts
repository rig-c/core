import { type SkeletonData, type SliderData } from '@esotericsoftware/spine-core';
import { type ReaderFields, readerSlider, readerValue, type Say } from './fixture.ts';
import { type ReaderRow } from './table.ts';

/**
 * The seam and extreme poses the table's six bounded ends come off, plus the two
 * that drive every field to ±1e9 so the eighteen `none` ends have somewhere to
 * run to. Each is measured in `bench/studies/2026-09-06-readers`.
 */
function readerSeamPoses(): ReaderFields[] {
  return [
    { rotation: -1e-14 },
    { rotation: 0 },
    { scaleX: 0, scaleY: 0 },
    { rotation: -1e-14, shearX: 0, shearY: -89.99999999999999, scaleX: -1, scaleY: -1 },
    { rotation: -179.999999999, shearX: 179.999999999, shearY: 89.999999999, scaleX: -1, scaleY: -1 },
    { rotation: 1e9, x: 1e9, y: 1e9, scaleX: 1e9, scaleY: 1e9, shearX: 0, shearY: 1e9 },
    { rotation: -1e9, x: -1e9, y: -1e9, scaleX: -1e9, scaleY: -1e9, shearX: 0, shearY: -1e9 },
  ];
}

/**
 * The pose lattice, fixed rather than seeded — this is a control, not the study.
 * The axes straddle every branch the six readers have: the `atan2` seams at 0°
 * and ±180°, both signs of every scale, and a zero scale.
 */
function readerSweepPoses(): ReaderFields[] {
  const angles = [-540, -270, -180.0001, -180, -179.9999, -90, -0.0001, 0, 0.0001, 90, 179.9999, 180, 180.0001, 360, 1000];
  const scales = [-3, -1, 0, 1e-9, 1, 3];
  const shifts = [-1000, 0, 1000];
  const out: ReaderFields[] = [];
  for (const rotation of angles) {
    for (const shearY of angles) {
      for (const scaleX of scales) {
        out.push({
          rotation,
          shearY,
          shearX: rotation,
          scaleX,
          scaleY: -scaleX,
          x: shifts[out.length % 3],
          y: shifts[(out.length + 1) % 3],
        });
      }
    }
  }
  return out;
}

/** An extreme by cell key, or a throw — every row is fed before any is read. */
function readerExtreme(extremes: Map<string, number>, key: string): number {
  const found = extremes.get(key);
  if (found === undefined) throw new Error(`reader suite: no extreme recorded for ${key}`);
  return found;
}

export function checkSweep(
  say: Say,
  data: SkeletonData,
  sliders: Map<string, SliderData>,
  rows: ReaderRow[],
  keyOf: (row: ReaderRow) => string,
  over: string,
): number {
  // --- the measurement every remaining case reads ---------------------------
  const poses = [...readerSweepPoses(), ...readerSeamPoses()];
  const low = new Map<string, number>();
  const high = new Map<string, number>();
  let negativeScaleWorld = 0;
  for (const row of rows) {
    if (!sliders.has(keyOf(row))) continue;
    const slider = readerSlider(sliders, keyOf(row));
    const key = `${row.property}/${row.local}`;
    for (const pose of poses) {
      const value = readerValue(data, slider, pose);
      if (!Number.isFinite(value)) continue;
      if (!low.has(key) || value < readerExtreme(low, key)) low.set(key, value);
      if (!high.has(key) || value > readerExtreme(high, key)) high.set(key, value);
      if (!row.local && (row.property === 'scaleX' || row.property === 'scaleY') && value < 0) negativeScaleWorld++;
    }
  }
  const READER_TOLERANCE = 1e-6;
  const READER_AWAY = 1e6;

  // --- RD04: nothing left the stated bound ----------------------------------
  const escaped: string[] = [];
  for (const row of rows) {
    const key = `${row.property}/${row.local}`;
    if (row.floor !== null && readerExtreme(low, key) < row.floor - READER_TOLERANCE) {
      escaped.push(`${key} read ${readerExtreme(low, key)}, below the stated floor ${row.floor}`);
    }
    if (row.ceiling !== null && readerExtreme(high, key) > row.ceiling + READER_TOLERANCE) {
      escaped.push(`${key} read ${readerExtreme(high, key)}, above the stated ceiling ${row.ceiling}`);
    }
  }
  say(
    'RD04_no_reading_over_the_sweep_left_the_bound_its_row_states',
    rows.length === 12 && escaped.length === 0,
    `${over}, ${poses.length} pose(s) each = ${poses.length * rows.length} readings: ` +
      (escaped.length === 0 ? 'none outside' : escaped.join('; ')),
    'the containment half. On its own it would pass a table loosened to [-1e9, 1e9], which is what RD05 is for',
  );

  // --- RD05: and every stated end is actually REACHED -----------------------
  const slack: string[] = [];
  let ends = 0;
  for (const row of rows) {
    const key = `${row.property}/${row.local}`;
    if (row.floor !== null) {
      ends++;
      if (Math.abs(readerExtreme(low, key) - row.floor) > READER_TOLERANCE) {
        slack.push(`${key} floor states ${row.floor}, lowest measured ${readerExtreme(low, key)}`);
      }
    }
    if (row.ceiling !== null) {
      ends++;
      if (Math.abs(readerExtreme(high, key) - row.ceiling) > READER_TOLERANCE) {
        slack.push(`${key} ceiling states ${row.ceiling}, highest measured ${readerExtreme(high, key)}`);
      }
    }
  }
  say(
    'RD05_every_stated_end_is_REACHED_by_a_measured_pose_and_not_merely_respected',
    ends === 6 && slack.length === 0,
    `${over}, ${ends} of 6 bounded end(s): ` +
      (slack.length === 0
        ? `each within ${READER_TOLERANCE} of a measured extreme — ` +
          rows
            .filter((r) => r.floor !== null || r.ceiling !== null)
            .map(
              (r) =>
                `${r.property}/${r.local} [${readerExtreme(low, `${r.property}/${r.local}`)}, ` +
                `${readerExtreme(high, `${r.property}/${r.local}`)}]`,
            )
            .join(', ')
        : slack.join('; ')),
    'the tightness half, and the one that catches the opposite drift: a bound nobody reaches is a bound nobody ' +
      'measured. The count is asserted too, because a table that lost a bounded row would leave the survivors ' +
      'agreeing among themselves',
  );

  // --- RD06: the `none` ends genuinely run away — the negative control ------
  const notFar: string[] = [];
  let nones = 0;
  for (const row of rows) {
    const key = `${row.property}/${row.local}`;
    if (row.floor === null) {
      nones++;
      if (!(readerExtreme(low, key) < -READER_AWAY)) notFar.push(`${key} floor says none, lowest measured ${readerExtreme(low, key)}`);
    }
    if (row.ceiling === null) {
      nones++;
      if (!(readerExtreme(high, key) > READER_AWAY)) notFar.push(`${key} ceiling says none, highest measured ${readerExtreme(high, key)}`);
    }
  }
  say(
    'RD06_every_none_end_runs_past_1e6_including_all_six_local_rows',
    nones === 18 && notFar.length === 0,
    `${over}, ${nones} of 18 unbounded end(s): ` +
      (notFar.length === 0
        ? `all past ±${READER_AWAY} — the six \`local\` rows read ` +
          rows
            .filter((r) => r.local)
            .map(
              (r) =>
                `${r.property} [${readerExtreme(low, `${r.property}/true`)}, ` +
                `${readerExtreme(high, `${r.property}/true`)}]`,
            )
            .join(', ')
        : notFar.join('; ')),
    '⛔ the load-bearing negative control. `local: true` takes a different branch entirely, and if it were bounded ' +
      'too then a compiler that refused every non-`rotate` slider would look correct against a suite that only ' +
      'tested refusals. This exact shape caught a real mutant in #410',
  );
  return negativeScaleWorld;
}
