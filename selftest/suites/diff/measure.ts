import {
  diffSkeletons,
  diffSkeletonValues,
  movedAgnosticMeasures,
  movedMeasures,
  movedReportedMeasures,
  movedValueMeasures,
} from '../../../src/diff.ts';
import { skeletonValues } from '../../../src/validate.ts';
import { type DiffFixture } from './mutants.ts';
import { structureCases } from './structure.ts';
import { animationCases } from './animation.ts';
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
  return bad;
}
