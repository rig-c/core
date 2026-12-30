import { reportCase } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  Physics,
  Skeleton,
  Slider,
  FromRotate,
  FromScaleX,
  FromScaleY,
  FromShearY,
  FromX,
  FromY,
} from '@esotericsoftware/spine-core';
import { readerProperties, readerFixture, readerSlider } from './slider-reader/fixture.ts';
import { readerTableRows, type ReaderRow } from './slider-reader/table.ts';
import { checkSweep } from './slider-reader/sweep.ts';
import { checkBoundaries } from './slider-reader/boundaries.ts';
import { checkLocalReaders } from './slider-reader/local.ts';

// ---------------------------------------------------------------------------
// what each of the twelve slider readers can produce (issue #420, stage 1)
// ---------------------------------------------------------------------------
//
// 🔒 `docs/AUTHORING.md` §3.5.2.1 states a table: for each of the six
// `FromProperty` readers, under each `local` flag, the floor and ceiling of what
// the reader can return. A documented table nobody derives is exactly the defect
// the CUR gates were built for — four of five cards in #380's checklist were the
// same shape, *the repository makes a claim about itself and nothing derives it*
// — so this suite re-measures every cell through spine-core and compares.
//
// ⭐ It is TWO-SIDED, and that is the whole design. A containment check alone
// passes a table that has been loosened to `[-1e9, 1e9]`, and a tightness check
// alone passes one that has been narrowed until the readings fall outside it. So
// RD04 says nothing left the stated bound and RD05 says each stated end is
// actually reached. RD06 is the third side — the eighteen ends the table calls
// `none` have to genuinely run away, because a table that quietly bounded them is
// a table that would licence refusing every non-`rotate` slider.
//
// ⚠️ The derivation is asserted BEFORE any of it (RD01). A scanner that stops
// matching goes silent, not red: if the table were renamed, reformatted or
// deleted, an unchecked scan would find zero rows and report twelve agreements
// out of zero comparisons.
//
// The imports are their own statement rather than additions to the block at the
// top of the file, so this suite lands as one contiguous hunk.

function runSliderReaderSuite(): number {
  console.log('\n── what each of the twelve slider readers can produce, against the table (issue #420) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const authoring = readFileSync(join(ROOT, 'docs', 'AUTHORING.md'), 'utf8');
  const { rows, faults } = readerTableRows(authoring);
  const wanted: string[] = [];
  for (const property of readerProperties()) for (const local of [false, true]) wanted.push(`${property}/${local}`);
  const seen = rows.map((r) => `${r.property}/${r.local}`);
  const missing = wanted.filter((k) => !seen.includes(k));
  const duplicated = seen.filter((k, i) => seen.indexOf(k) !== i);

  // --- RD01: the derivation floor -------------------------------------------
  say(
    'RD01_the_readers_table_in_the_shipped_guide_is_FOUND_and_every_cell_parses',
    rows.length === 12 && faults.length === 0 && missing.length === 0 && duplicated.length === 0,
    `parsed ${rows.length} row(s) out of docs/AUTHORING.md` +
      (missing.length ? `; missing ${missing.join(', ')}` : '') +
      (duplicated.length ? `; duplicated ${duplicated.join(', ')}` : '') +
      (faults.length ? `; ${faults.length} unparseable cell(s): ${faults.join(' | ')}` : ''),
    'every case below compares a measurement against these rows, so a table that was renamed, reformatted or ' +
      'deleted would leave them all agreeing with nothing. A scanner that stops matching goes silent, not red — ' +
      'this is the clause that makes it red',
  );

  const { data, sliders } = readerFixture(false);
  const keyOf = (row: ReaderRow): string => `${row.property}-${row.local ? 'local' : 'world'}`;

  // --- RD02: the readers are the ones rigc's own `property` produced ---------
  const classes: Record<string, (p: unknown) => boolean> = {
    FromRotate: (p) => p instanceof FromRotate,
    FromX: (p) => p instanceof FromX,
    FromY: (p) => p instanceof FromY,
    FromScaleX: (p) => p instanceof FromScaleX,
    FromScaleY: (p) => p instanceof FromScaleY,
    FromShearY: (p) => p instanceof FromShearY,
  };
  const readerMismatch = rows
    .filter((row) => {
      if (!sliders.has(keyOf(row))) return true;
      const slider = readerSlider(sliders, keyOf(row));
      const test = classes[row.reader];
      return test === undefined || !test(slider.property) || slider.local !== row.local;
    })
    .map(
      (row) =>
        `${row.property}/${row.local} wants ${row.reader}, got ` +
        `${sliders.has(keyOf(row)) ? readerSlider(sliders, keyOf(row)).property.constructor.name : 'no slider'}`,
    );
  // ⚠️ Every detail below names the ROW COUNT as well as the disagreement.
  // Without it a run whose table lost eleven rows prints "all 1 rows agree" next
  // to a FAIL, which is a detail reciting the wanted answer — the thing PS37's
  // comment says not to write.
  const over = `over ${rows.length} of 12 row(s)`;
  say(
    'RD02_every_row_names_the_reader_CLASS_the_parser_actually_built_from_that_property',
    rows.length === 12 && readerMismatch.length === 0,
    readerMismatch.length === 0
      ? `${over}: every one agrees by \`instanceof\`, on a skeleton rigc compiled from the six \`property\` strings`
      : `${over}: ${readerMismatch.join('; ')}`,
    'the table is about spine-core classes and a rig spec names them with strings. If `SkeletonJson` ever mapped ' +
      '`scaleX` to a different class, every bound below would be measured off the wrong reader and still agree ' +
      'with itself',
  );

  // --- RD03: the basis — a slider cannot pass anything but zeros -------------
  const liveSkeleton = new Skeleton(data);
  liveSkeleton.setupPose();
  liveSkeleton.update(0);
  liveSkeleton.updateWorldTransform(Physics.reset);
  const liveSliders = liveSkeleton.constraints.filter((c) => c instanceof Slider);
  const sliderOffsets = (Slider as unknown as { offsets: number[] }).offsets;
  say(
    'RD03_the_offsets_array_a_slider_hands_its_reader_is_all_zeros',
    liveSliders.length === 12 && sliderOffsets.length === 6 && sliderOffsets.every((v) => v === 0),
    `${liveSliders.length} live Slider(s); \`Slider.offsets\` = [${sliderOffsets.join(', ')}]`,
    'every world row of the table is stated FOR ZERO OFFSETS — with a non-zero array the two scale floors move to ' +
      'the offset and the `rotate` circle moves bodily once the offset leaves [-360, 360]. `Slider.offsets` is a ' +
      'private static, so a slider cannot reach that, and this is the clause that says so rather than a comment',
  );

  const negativeScaleWorld = checkSweep(say, data, sliders, rows, keyOf, over);
  checkBoundaries(say, data, sliders, authoring, negativeScaleWorld);
  checkLocalReaders(say, data, sliders);
  return bad;
}

export { runSliderReaderSuite };
