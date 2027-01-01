import { UsageError } from '../../../src/cli/args.ts';
import { diffSkeletons } from '../../../src/diff.ts';
import { reportCase } from '../../support/report.ts';

export function runDiffAnimationBoundaryControls(): number {
  const shot = (body: unknown) => ({ animations: { run: body } });
  const at = 'candidate.animations.run';
  const folder = { slots: ['s'], keys: [{}] };
  const check = (name: string, cases: ReadonlyArray<readonly [unknown, string]>, why: string): number => {
    const faults: string[] = [];
    for (const [body, detail] of cases) {
      const expected = `DIFF_ENTRY: ${at}${detail}`;
      try {
        diffSkeletons(shot(body), shot({}));
        faults.push(`accepted input that should say ${expected}`);
      } catch (error) {
        if (!(error instanceof UsageError && error.message === expected)) {
          faults.push(`expected ${expected}, got ${String(error)}`);
        }
      }
    }
    return reportCase(name, faults.length === 0,
      faults.length === 0 ? `${cases.length} named refusal(s)` : faults.join('\n          '), why);
  };
  return check('D99_stated_key_time_must_be_measurable_as_a_number', [
    [{ events: [{ name: 'hit', time: '1' }] }, '.events[0].time is "1", expected a numeric key time'],
    [{ events: [{ name: 'hit', time: true }] }, '.events[0].time is true, expected a numeric key time'],
    [{ events: [{ name: 'hit', time: {} }] }, '.events[0].time is an object, expected a numeric key time'],
  ], 'Omitted and null times default to zero. A nonnumeric value can coerce to another time or NaN.')
    + check('D100_a_malformed_animation_is_not_an_empty_shot', [
      [null, ' is null, expected an animation object'],
    ], 'An animation roster entry needs a body before it can count as a shot.')
    + check('D101_malformed_folders_cannot_disappear_and_renumber_wiring', [
      [{ drawOrderFolder: [null, folder] }, '.drawOrderFolder[0] is null, expected a folder object'],
      [{ drawOrderFolder: [, folder] }, '.drawOrderFolder[0] is missing, expected a folder object'],
      [{ drawOrderFolder: folder }, '.drawOrderFolder is an object, expected a folder array'],
    ], 'Folder wiring uses the original folder index; dropping a row lets the following folder claim that index.')
    + check('D102_draw_order_folders_need_measurable_slots_and_keys', [
      [{ drawOrderFolder: [{ ...folder, slots: Array(1) }] }, '.drawOrderFolder[0].slots[0] is missing, expected a slot name'],
      [{ drawOrderFolder: [{ ...folder, slots: [null] }] }, '.drawOrderFolder[0].slots[0] is null, expected a slot name'],
      [{ drawOrderFolder: [{ ...folder, slots: 's' }] }, '.drawOrderFolder[0].slots is "s", expected a slot name array'],
      [{ drawOrderFolder: [{ ...folder, keys: {} }] }, '.drawOrderFolder[0].keys is an object, expected a key array'],
    ], 'A stated folder roster or key list must be readable as such for its wiring and timeline to be measured.')
    + check('D103_draw_order_offsets_cannot_disappear_from_wiring', [
      [{ drawOrder: [{ offsets: Array(1) }] }, '.drawOrder[0].offsets[0] is missing, expected an offset object'],
      [{ drawOrder: [{ offsets: [null] }] }, '.drawOrder[0].offsets[0] is null, expected an offset object'],
      [{ drawOrder: [{ offsets: {} }] }, '.drawOrder[0].offsets is an object, expected an offset array'],
      [{ drawOrderFolder: [{ ...folder, keys: [{ offsets: [{}] }] }] },
        '.drawOrderFolder[0].keys[0].offsets[0].slot is undefined, expected a slot name'],
    ], 'Absent or empty offsets express setup draw order. A bad row or slot name must keep its own location.');
}
