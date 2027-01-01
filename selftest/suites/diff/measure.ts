import {
  diffSkeletons,
  diffSkeletonValues,
  movedAgnosticMeasures,
  movedMeasures,
  movedReportedMeasures,
  movedValueMeasures,
  valueTolerance,
} from '../../../src/diff.ts';
import { skeletonValues } from '../../../src/validate.ts';
import { reportCase } from '../../support/report.ts';
import { type DiffFixture } from './mutants.ts';
import { structureCases } from './structure.ts';
import { animationCases } from './animation.ts';
import { runDiffAnimationBoundaryControls } from './animation-boundary.ts';
import { valueCases } from './values.ts';

const DIFF_CASES = [...structureCases, ...animationCases, ...valueCases];

/** The mutant cases, over whichever fixture each one names. Returns the failure count. */
export function runDiffMeasureControls(texts: Record<DiffFixture, string>, atlases: Record<DiffFixture, string>): number {
  let bad = 0;
  for (const c of DIFF_CASES) {
    const text = texts[c.fixture ?? 'default'];
    const reference: Record<string, unknown> = JSON.parse(text);
    const candidate: Record<string, unknown> = JSON.parse(text);
    c.mutate(candidate);
    if (c.mutateReference !== undefined) c.mutateReference(reference);
    const report = diffSkeletons(candidate, reference);
    const moved = movedMeasures(report);
    const movedAgnostic = movedAgnosticMeasures(report);
    const movedReported = movedReportedMeasures(report);
    const want = [...c.expect].sort().join(', ');
    const got = [...moved].sort().join(', ');
    const wantAgnostic = [...c.expectAgnostic].sort().join(', ');
    const gotAgnostic = [...movedAgnostic].sort().join(', ');
    const wantReported = [...c.expectReported].sort().join(', ');
    const gotReported = [...movedReported].sort().join(', ');
    // The note, for a case that states one: found by id over every block, and
    // held to carry each phrase the case derived from the two skeletons.
    const noteWanted = c.expectNote?.(candidate, reference);
    const noteMeasure =
      noteWanted === undefined
        ? undefined
        : [
            ...report.sections.flatMap((s) => [...s.measures, ...(s.nameAgnostic?.measures ?? []), ...(s.reported?.measures ?? [])]),
            ...report.header.measures,
          ].find((m) => m.id === noteWanted.id);
    const noteMissing = noteWanted === undefined ? [] : noteWanted.parts.filter((p) => !(noteMeasure?.note ?? '').includes(p));
    // The value level, for a case that states it: both sides through the
    // parser, against the fixture's own pack (issue #1084).
    const atlas = atlases[c.fixture ?? 'default'];
    const values =
      c.expectValues === undefined
        ? []
        : diffSkeletonValues(skeletonValues(JSON.stringify(candidate), atlas), skeletonValues(JSON.stringify(reference), atlas));
    const movedValues = movedValueMeasures(values);
    const wantValues = [...(c.expectValues ?? [])].sort().join(', ');
    const gotValues = [...movedValues].sort().join(', ');
    const valueNoteWanted = c.expectValueNote?.(candidate, reference);
    const valueNoteMeasure = valueNoteWanted === undefined ? undefined : values.find((m) => m.id === valueNoteWanted.id);
    const valueNoteMissing =
      valueNoteWanted === undefined ? [] : valueNoteWanted.parts.filter((p) => !(valueNoteMeasure?.note ?? '').includes(p));
    if (
      want === got &&
      wantAgnostic === gotAgnostic &&
      wantReported === gotReported &&
      noteMissing.length === 0 &&
      wantValues === gotValues &&
      valueNoteMissing.length === 0
    ) {
      console.log(
        `  PASS  ${c.name}  (moved exactly ${moved.length} name-matched, ${movedAgnostic.length} name-agnostic, ` +
          `${movedReported.length} reported measure(s)` +
          (c.expectValues === undefined ? '' : `, ${movedValues.length} value measure(s)`) +
          ')',
      );
      if (noteMeasure !== undefined) {
        console.log(`          ${noteMeasure.id} ${noteMeasure.matched}/${noteMeasure.total} — ${noteMeasure.note ?? 'no note'}`);
      }
      if (valueNoteMeasure !== undefined) {
        console.log(
          `          ${valueNoteMeasure.id} ${valueNoteMeasure.matched}/${valueNoteMeasure.total} — ${valueNoteMeasure.note ?? 'no note'}`,
        );
      }
      console.log(`          ${c.why}`);
    } else {
      bad++;
      console.log(`  FAIL  ${c.name}`);
      if (want !== got) {
        console.log(`          name-matched expected to move: [${want}]`);
        console.log(`          name-matched actually moved:   [${got}]`);
      }
      if (wantAgnostic !== gotAgnostic) {
        console.log(`          name-agnostic expected to move: [${wantAgnostic}]`);
        console.log(`          name-agnostic actually moved:   [${gotAgnostic}]`);
      }
      if (wantReported !== gotReported) {
        console.log(`          reported expected to move: [${wantReported}]`);
        console.log(`          reported actually moved:   [${gotReported}]`);
      }
      if (noteMissing.length > 0) {
        console.log(
          `          ${noteWanted?.id} note ${noteMeasure === undefined ? '(no such measure)' : JSON.stringify(noteMeasure.note ?? '')} ` +
            `does not say: ${noteMissing.map((p) => JSON.stringify(p)).join(', ')}`,
        );
      }
      if (wantValues !== gotValues) {
        console.log(`          values expected to move: [${wantValues}]`);
        console.log(`          values actually moved:   [${gotValues}]`);
        for (const m of values.filter((v) => v.ratio < 1)) console.log(`            ${m.id} ${m.matched}/${m.total} — ${m.note ?? 'no note'}`);
      }
      if (valueNoteMissing.length > 0) {
        console.log(
          `          ${valueNoteWanted?.id} note ${valueNoteMeasure === undefined ? '(no such measure)' : JSON.stringify(valueNoteMeasure.note ?? '')} ` +
            `does not say: ${valueNoteMissing.map((p) => JSON.stringify(p)).join(', ')}`,
        );
      }
    }
  }
  return bad + runDiffBoundaryControls() + runDiffAnimationBoundaryControls();
}

/** These exercise the comparison boundary directly. JSON would turn NaN and holes into null. */
function runDiffBoundaryControls(): number {
  let bad = 0;
  const check = (name: string, read: () => unknown, expected: unknown, why: string): void => {
    let actual: unknown;
    try {
      actual = read();
    } catch (error) {
      actual = { error: error instanceof Error ? error.message : String(error) };
    }
    const got = JSON.stringify(actual);
    const want = JSON.stringify(expected);
    bad += reportCase(name, got === want, got === want ? got : `expected ${want}, got ${got}`, why);
  };
  const refuse = (name: string, run: () => unknown, error: string): void =>
    check(name, () => {
      run();
      return 'accepted';
    }, { error }, 'An ambiguous or unmeasurable input must be named before it can score as agreement.');
  const shot = (time: number, name = 'run') => ({ animations: { [name]: { events: [{ time, name: 'hit' }] } } });
  const row = (value: number) => ({ path: 'bones/root/setup/x', value });

  refuse('D73_a_nonfinite_header_origin_is_not_the_omitted_zero',
    () => diffSkeletons({ skeleton: { x: NaN, width: 1, height: 1 } }, { skeleton: { width: 1, height: 1 } }),
    'DIFF_NUMBER: candidate.skeleton.x is NaN, expected a finite number');
  refuse('D74_a_nonfinite_event_payload_is_not_the_default',
    () => diffSkeletons({ events: { hit: {} } }, { events: { hit: { float: Infinity } } }),
    'DIFF_NUMBER: reference.events["hit"].float is Infinity, expected a finite number');
  refuse('D75_an_overflowing_frame_time_is_not_a_duration',
    () => diffSkeletons(shot(1e39), shot(1)),
    'DIFF_NUMBER: candidate.animations.run.events[0].time is 1e+39, expected a finite float32 key time');
  refuse('D76_an_overflowing_rate_is_not_an_identity',
    () => diffSkeletons(shot(Number.MIN_VALUE), shot(Number.MIN_VALUE)),
    'DIFF_NUMBER: candidate animations.key_density is Infinity keys/s, expected a finite rate at 3 decimal places');
  refuse('D77_a_hole_is_not_an_empty_bone_roster',
    () => diffSkeletons({ bones: Array(1) }, { bones: [] }),
    'DIFF_ENTRY: candidate.bones[0] is missing, expected an object');
  refuse('D78_a_hole_is_not_a_timeline_key',
    () => diffSkeletons(shot(1), { animations: { run: { events: Array(1) } } }),
    'DIFF_ENTRY: reference.animations.run.events[0] is missing, expected a key object');
  for (const [id, group] of [['D79', 'bones'], ['D80', 'slots'], ['D81', 'skins']]) {
    const two = { [group]: [{ name: 'same' }, { name: 'same' }] };
    refuse(`${id}_duplicate_${group}_cannot_share_one_measurement`, () => diffSkeletons(two, two),
      `DIFF_DUPLICATE: candidate.${group}[1] repeats "same", expected one declaration per name`);
  }
  const ik = { name: 'same', type: 'ik' };
  const two = { constraints: [ik, ik] };
  refuse('D82_duplicate_constraints_cannot_score_two_over_one', () => diffSkeletons(two, two),
    'DIFF_DUPLICATE: candidate.constraints[1] repeats ik constraint "same", expected one declaration per constraint kind and name');
  refuse('D83_repeating_a_pair_cannot_drop_one_of_its_labels',
    () => diffSkeletons(shot(1), shot(1), { animationPairs: Array(2).fill({ candidate: 'run', reference: 'run' }) }),
    'DIFF_DUPLICATE: animationPairs[1] repeats candidate "run", expected one pair per animation');
  refuse('D84_the_last_reference_value_cannot_hide_the_first',
    () => diffSkeletonValues([row(1)], [row(2), row(1)]),
    'DIFF_DUPLICATE: reference values[1] repeats "bones/root/setup/x", expected one value per path');
  refuse('D85_two_nan_values_do_not_prove_identity',
    () => diffSkeletonValues([row(NaN)], [row(NaN)]),
    'DIFF_NUMBER: candidate value at "bones/root/setup/x" is NaN, expected a finite number or string');
  refuse('D86_equal_float32_overflows_do_not_prove_identity',
    () => diffSkeletonValues([row(Math.fround(1e39))], [row(Math.fround(1e39))]),
    'DIFF_NUMBER: candidate value at "bones/root/setup/x" is Infinity, expected a finite number or string');
  refuse('D87_a_hole_in_the_value_walk_names_its_index',
    () => diffSkeletonValues(Array(1), []),
    'DIFF_ENTRY: candidate values[0] has no path, expected a path/value entry');
  refuse('D88_an_infinite_magnitude_cannot_disable_the_tolerance',
    () => valueTolerance(Infinity), 'DIFF_NUMBER: valueTolerance magnitude is Infinity, expected a finite number');
  refuse('D89_null_is_not_an_empty_skeleton',
    () => diffSkeletons(null, {}), 'DIFF_SKELETON: candidate is null, expected a skeleton object');
  refuse('D90_a_hole_in_a_pairing_cannot_disappear',
    () => diffSkeletons(shot(1), shot(1), { animationPairs: Array(1) }),
    'DIFF_ENTRY: animationPairs[0] is missing, expected an animation pair');
  refuse('D91_a_nonfinite_mesh_hull_is_not_an_omission',
    () => diffSkeletons({ skins: [{ attachments: { s: { m: { type: 'mesh', hull: -Infinity } } } }] }, {}),
    'DIFF_NUMBER: candidate attachment ["default","s","m"].hull is -Infinity, expected a finite number');

  check('D92_empty_walks_and_finite_readings_keep_their_distinct_totals', () => {
    const empty = diffSkeletonValues([], []);
    const rows = [row(0), { path: 'skeleton/x', value: '(none)' }, { path: 'bones/root/setup/y', value: 1e39 }];
    const matched = diffSkeletonValues(rows, rows);
    return [empty.length, empty.every(m => m.total === 0 && m.ratio === 1), matched.reduce((n, m) => n + m.matched, 0)];
  }, [9, true, 3], 'The value walk carries strings for missing fields and finite doubles for setup data.');
  check('D93_own_names_and_repeated_targets_survive_a_zero_duration_shot', () => {
    const obj = {
      bones: [{ name: '__proto__' }], slots: [{ name: 'constructor', bone: '__proto__' }],
      constraints: [ik, { ...ik, type: 'transform' }],
      skins: [{ name: '__proto__', attachments: { constructor: { ['__proto__']: {} } } }],
      animations: { ['__proto__']: { bones: { ['__proto__']: { rotate: [{}], scale: [{}] } } }, constructor: {} },
    };
    const report = diffSkeletons(obj, obj);
    const measures = report.sections.flatMap(s => s.measures);
    return [report.candidate, measures.find(m => m.id === 'animations.targets')?.total,
      movedMeasures(report), movedAgnosticMeasures(report), movedReportedMeasures(report)];
  }, [{ bones: 1, slots: 1, skins: 1, attachments: 1, constraints: 2, animations: 2, events: 0 }, 2, [], [], []],
  'A name may occur across namespaces and timeline targets. A zero-duration shot still has keys.');
  check('D94_punctuation_in_a_shot_name_keeps_its_keys_and_duration', () => {
    const report = diffSkeletons(shot(1, 'a.b|c'), shot(2, 'x.y|z'));
    const paired = report.sections.find(s => s.name === 'animations')?.nameAgnostic;
    return [movedAgnosticMeasures(report), paired?.measures.map(m => m.total)];
  }, [['animations.agnostic.duration'], [1, 1, 1, 1, 1, 1]], 'A display delimiter cannot truncate a name or drop a paired histogram.');
  check('D95_slashes_in_slot_and_attachment_names_keep_both_entries', () => {
    const make = (type: string) => ({
      slots: [{ name: 's/t', attachment: 'u' }, { name: 's', attachment: 't/u' }],
      skins: [{ attachments: { 's/t': { u: {} }, s: { 't/u': { type } } } }],
    });
    const report = diffSkeletons(make('mesh'), make('region'));
    return [report.candidate.attachments, movedAgnosticMeasures(report)];
  }, [2, ['slots.agnostic.attachment_types_by_position', 'slots.agnostic.order_shape']],
  'The two tuples spell the same slash-delimited path but show different setup types.');
  check('D96_wiring_preserves_token_boundaries', () => {
    const make = (members: string[], targets: string[]) => ({ skins: [{ bones: members }], constraints: [{ ...ik, bones: targets }] });
    return movedMeasures(diffSkeletons(make(['a bones:b'], ['a bone:b']), make(['a', 'b'], ['a', 'b'])));
  }, ['attachments.skin_members', 'constraints.refs'], 'A name can contain spaces and the next field label.');
  check('D97_a_literal_attachment_name_is_distinct_from_a_clearing_key', () => {
    const make = (key: object) => ({ animations: { run: { slots: { s: { attachment: [key] } } } } });
    const report = diffSkeletons(make({}), make({ name: '(none)' }));
    const note = report.sections.flatMap(s => s.measures).find(m => m.id === 'animations.keyed_names')?.note;
    return [movedMeasures(report), note?.includes('"s",null]'), note?.includes('"s","(none)"]')];
  }, [['animations.keyed_names'], true, true], 'The display spelling for an absent attachment can itself be an attachment name.');
  check('D98_a_dropped_pair_cannot_claim_a_usable_label', () => {
    const animationPairs = [{ candidate: 'run', reference: 'missing' }, { candidate: 'run', reference: 'run' }];
    const report = diffSkeletons(shot(1), shot(1), { animationPairs });
    return report.sections.find(s => s.name === 'animations')?.nameAgnostic?.pairedBy;
  }, 'paired by --as: run=run; run=missing named an animation a side does not have and was dropped',
  'Only usable pairs compete for labels. Missing animations still appear in the pairing note.');
  return bad;
}
