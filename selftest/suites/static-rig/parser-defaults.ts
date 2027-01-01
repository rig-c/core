import { floorProbes } from '../../support/floor-probes.ts';
import {
  parserDefaultRowsHeld,
  loadedSkeletonForm,
  offByOneStep,
  readingSiteAt,
} from '../../support/key-order-probes.ts';
import { omissionBuilds, type OmissionBuild } from '../../support/omission-builds.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { probeDetail } from '../../support/report.ts';
import {
  forEachKindedObject,
  PARSER_DEFAULTS,
  type ParserDefaultTable,
  type ParserDefault,
  withoutParserDefaults,
  parserReading,
} from '../../../src/keyorder.ts';
import type { StaticRigCaseReporter } from './static-pose.ts';

function runParserDefaultCases(say: StaticRigCaseReporter): void {
  // --- S101-S103: a key at its parser default is left out (#716 tranche 3) --
  //
  // `src/keyorder.ts`'s `PARSER_DEFAULTS` is what the emitter leaves out by,
  // and it is a transcription of the parser — so the parser is what these
  // read it against, never the table itself:
  //
  //   S101  the builds     every key of every in-tree build deleted in turn
  //                        and loaded: none reads back the same, so no key is
  //                        written at its parser default — table-free
  //   S102  the pass       each row at its value is left out; one float32
  //                        step off it, the other boolean, another string, is
  //                        written — on synthetic objects, so every row counts
  //   S103  the rows       each row's value is what the parser loads for an
  //                        absent key, on an object of its kind that reads it,
  //                        and every build loads the same with every row's
  //                        value written back
  const builds = omissionBuilds();
  const keysOf = (b: OmissionBuild): number => {
    let n = 0;
    forEachKindedObject(JSON.parse(b.skeletonText), (_kind, object) => {
      for (const value of Object.values(object)) if (value === null || typeof value !== 'object') n++;
    });
    return n;
  };
  const probed = builds.reduce((n, b) => n + keysOf(b), 0);
  const standing = builds.flatMap((b) => restatedDefaults(b).map((line) => `${b.label}${line}`));
  // The plant: one default written back — the first object of the first build
  // that lacks a field its row gives a constant for, at that constant. The
  // same reading of the planted file must name that key and nothing else.
  let plantSaid = '';
  const plantProbes: string[] = [];
  const first = builds[0];
  if (first !== undefined) {
    const skeleton = JSON.parse(first.skeletonText) as Record<string, unknown>;
    let planted: string | null = null;
    forEachKindedObject(skeleton, (kind, object, path) => {
      if (planted !== null) return;
      const row = PARSER_DEFAULTS[kind];
      if (row === undefined) return;
      for (const [field, rule] of Object.entries(row)) {
        if (field in object || (rule !== null && typeof rule === 'object')) continue;
        object[field] = rule;
        planted = `${path}.${field} = ${JSON.stringify(rule)}`;
        return;
      }
    });
    if (planted === null) plantProbes.push(`${first.label} has no object lacking a field its row states a constant for, so nothing was planted`);
    else {
      const raised = raisedBy(
        restatedDefaults({ ...first, skeletonText: JSON.stringify(skeleton) }).map((line) => `${first.label}${line}`),
        { was: standing },
      );
      if (raised.length !== 1 || !raised[0].startsWith(`${first.label}${(planted as string).split(' = ')[0]} `)) {
        plantProbes.push(`${first.label}${planted as string} written back raised ${raised.length} fault(s) and this control requires that one`);
      } else plantSaid = `${first.label}${planted as string} written back is named: "${raised[0]}"`;
    }
  }
  const restatedProbes = [
    ...floorProbes(
      [
        [builds.length, 1, `${builds.length} in-tree build(s)`],
        [probed, 1, `${probed} scalar key(s) in them`],
      ],
      'so the deletion probe loaded nothing',
    ),
    ...standing.slice(0, 12),
    ...(standing.length > 12 ? [`…and ${standing.length - 12} more`] : []),
    ...plantProbes,
  ];
  const restatedHeld = restatedProbes.length === 0;
  say(
    'S101_NO_KEY_A_BUILD_EMITS_IS_ONE_THE_PARSER_READS_THE_SAME_WITHOUT',
    restatedHeld,
    probeDetail(
      restatedHeld,
      restatedProbes,
      `${probed} scalar key(s) of ${builds.length} build(s) (${builds.map((b) => b.label).join(', ')}) each deleted in ` +
        `turn and loaded through spine-core: every one changes what SkeletonData holds — and ${plantSaid}`,
      () => `${standing.length} emitted key(s) the parser reads back the same without — a default written out:`,
    ),
    'issue #716: the editor leaves out every key at the value the parser reads in its absence, and rigc wrote ' +
      'them — 2,338 over the twelve rebuilds, and 87 `"name": null`. This reading takes the defaults from the ' +
      'parser rather than from `PARSER_DEFAULTS`, so it is also what finds a row the table is missing',
  );

  // S102 — the pass, row by row, on objects built for it.
  const passCases = parserDefaultPassCases(PARSER_DEFAULTS);
  const passProbes = [
    ...floorProbes([[passCases.cases, 1, `${passCases.cases} case(s)`]], 'so the pass decided nothing'),
    ...passCases.faults.slice(0, 12),
    ...(passCases.faults.length > 12 ? [`…and ${passCases.faults.length - 12} more`] : []),
  ];
  const passHeld = passProbes.length === 0;
  say(
    'S102_A_KEY_AT_ITS_ROWS_VALUE_IS_LEFT_OUT_AND_ONE_STEP_OFF_IT_IS_WRITTEN',
    passHeld,
    probeDetail(
      passHeld,
      passProbes,
      `${passCases.cases} case(s) over ${passCases.rows} field(s) of ${Object.keys(PARSER_DEFAULTS).length} kind(s): ` +
        `each at its row's value left out, and one float32 step off it (the other boolean, another string, a ` +
        `name for a null) written; ${passCases.only} \`only\` case(s) written where the parser's fallback agrees ` +
        `and the editor writes it, ${passCases.previous} \`previous\` case(s) read off the key before`,
      () => `${passCases.faults.length} decision(s) the pass got wrong:`,
    ),
    'the pass decides on exact equality with the float the file holds, so a key one step off a default is a ' +
      'value the author stated and the parser keeps; a pass that compared within a tolerance would leave it out ' +
      'and move a loaded value by a step, with every other control here green',
  );

  // S103 — the rows against the parser, and every build restated whole.
  const verdict = parserDefaultRowsHeld(builds, PARSER_DEFAULTS);
  const restatedWhole = builds.flatMap((b) => {
    const skeleton = JSON.parse(b.skeletonText) as Record<string, unknown>;
    const written = withParserDefaultsWrittenBack(skeleton, PARSER_DEFAULTS);
    const same = loadedSkeletonForm(JSON.stringify(skeleton), b.atlasText) === loadedSkeletonForm(b.skeletonText, b.atlasText);
    return same ? [] : [`${b.label}: with its ${written} left-out key(s) written back it loads another SkeletonData`];
  });
  const writtenBack = builds.reduce((n, b) => n + withParserDefaultsWrittenBack(JSON.parse(b.skeletonText) as object, PARSER_DEFAULTS), 0);
  // The plant: the first row held here, one step off — the table is the data
  // this control reads, so a wrong value in it has to be named as that row.
  const heldFirst = [...verdict.verified.keys()][0];
  let rowPlantSaid = '';
  const rowPlantProbes: string[] = [];
  if (heldFirst === undefined) rowPlantProbes.push('no row was held on these builds, so nothing was planted');
  else {
    const [kind, field] = heldFirst.split('\u0000');
    const rule = PARSER_DEFAULTS[kind][field];
    if (rule !== null && typeof rule === 'object') rowPlantProbes.push(`the first held row, ${kind}.${field}, is not a constant to plant into`);
    else {
      const planted: ParserDefaultTable = { ...PARSER_DEFAULTS, [kind]: { ...PARSER_DEFAULTS[kind], [field]: offByOneStep(rule) as ParserDefault } };
      const after = parserDefaultRowsHeld(builds, planted, [heldFirst]);
      if (after.contradicted.length !== 1 || !after.contradicted[0].startsWith(`${kind}.${field}:`)) {
        rowPlantProbes.push(`${kind}.${field} planted at ${JSON.stringify(offByOneStep(rule))} raised ${after.contradicted.length} contradiction(s), not that one`);
      } else rowPlantSaid = `${kind}.${field} planted one step off is named: "${after.contradicted[0]}"`;
    }
  }
  const rowProbes = [
    ...floorProbes(
      [
        [verdict.verified.size, 1, `${verdict.verified.size} row field(s) held`],
        [writtenBack, 1, `${writtenBack} key(s) written back`],
      ],
      'so the parser was asked about nothing',
    ),
    ...verdict.contradicted,
    ...restatedWhole,
    ...rowPlantProbes,
  ];
  const rowsHeld = rowProbes.length === 0;
  say(
    'S103_EACH_ROW_IS_WHAT_THE_PARSER_LOADS_FOR_AN_ABSENT_KEY_AND_A_BUILD_RESTATED_WHOLE_LOADS_THE_SAME',
    rowsHeld,
    probeDetail(
      rowsHeld,
      rowProbes,
      `${verdict.verified.size} of ${verdict.total} row field(s) held on an object of their kind that reads them, ` +
        `loading the same at the row's value as without the key where another value loads differently; ${builds.length} ` +
        `build(s) with ${writtenBack} left-out key(s) written back load the SkeletonData they load as emitted; ` +
        `${verdict.unreached.length} row field(s) no in-tree object reads, held over the corpus by IG82 — and ` +
        rowPlantSaid,
      (count) => `${count} thing(s) the parser does not read the way the table says:`,
    ),
    'the table is the emitter\'s only knowledge of the parser, and a wrong row changes a loaded value in silence ' +
      '— a transform constraint\'s `mixY` falling back to its `mixX` is such a row, measured on the corpus: on a ' +
      'constraint that drives `y` alone the parser never reads `mixX`, so the fallback is 0, and `A48` refused ' +
      'the rebuild the row produced',
  );

  const sequenceProbes = ['plain', 'line\nbreak', 'line\u2028separator'].flatMap((name) => {
    const sequence = [{ time: 0, delay: 0.25 }, { time: 1 }, { time: 2, delay: 0 }, { time: 3, delay: 0 }];
    const skeleton = { animations: { [name]: { attachments: { default: { slot: { frames: { sequence } } } } } } };
    withoutParserDefaults(skeleton);
    const path = `.animations.${name}.attachments.default.slot.frames.sequence[1]`;
    const carried = parserReading(PARSER_DEFAULTS['attachment sequence key'], readingSiteAt(skeleton, path, sequence[1]), 'delay');
    if (carried !== 0.25) return [`${JSON.stringify(name)} reads the first omitted delay as ${carried}`];
    const written = sequence.map((key) => key.delay ?? 'absent');
    return JSON.stringify(written) === JSON.stringify([0.25, 'absent', 0, 'absent'])
      ? []
      : [`${JSON.stringify(name)} writes delays ${JSON.stringify(written)}`];
  });
  say(
    'S116_A_SEQUENCE_KEEPS_ITS_DELAY_RESET_WHEN_AN_ANIMATION_NAME_CONTAINS_A_LINE_BREAK',
    sequenceProbes.length === 0,
    probeDetail(sequenceProbes.length === 0, sequenceProbes, 'plain, newline and U+2028 names all write the reset to 0 and omit the repeated 0'),
    'The delay carries from the previous key. A name containing a line break is part of the path to that key.',
  );

  const ownFieldProbes = ['constructor', '__proto__'].flatMap((field) => {
    const row = { [field]: null };
    const absent = { object: {}, previous: () => null };
    const atDefault = { [field]: null };
    const stated = { [field]: 'written' };
    withoutParserDefaults({ bones: [atDefault, stated] }, { bone: row });
    return [
      ...(parserReading({}, absent, field) === undefined ? [] : [`${field}: read a value absent from both the object and the row`]),
      ...(parserReading(row, absent, field) === null ? [] : [`${field}: missed the row's fallback`]),
      ...(!Object.hasOwn(atDefault, field) ? [] : [`${field}: kept the stated default`]),
      ...(Object.hasOwn(stated, field) && stated[field] === 'written' ? [] : [`${field}: lost the stated nondefault`]),
    ];
  });
  say(
    'S117_PARSER_DEFAULTS_USE_OWN_FIELDS_FOR_CONSTRUCTOR_AND_PROTO',
    ownFieldProbes.length === 0,
    probeDetail(ownFieldProbes.length === 0, ownFieldProbes, 'both names read an own fallback, omit an own default, and keep an own nondefault'),
    'A field inherited by a JavaScript object is absent from its JSON. Omission compares the written field and its own fallback row.',
  );
}

/**
 * Every scalar key of a build the parser reads back the same without: each is
 * deleted in turn and the file loaded, and a load equal to the build's own is a
 * key written at its parser default. The defaults come from the parser, never
 * from `PARSER_DEFAULTS`, so this is also what finds a row the table lacks.
 */
function restatedDefaults(build: OmissionBuild): string[] {
  const baseline = loadedSkeletonForm(build.skeletonText, build.atlasText);
  const skeleton = JSON.parse(build.skeletonText) as Record<string, unknown>;
  const sites: Array<{ kind: string; object: Record<string, unknown>; path: string; key: string }> = [];
  forEachKindedObject(skeleton, (kind, object, path) => {
    for (const [key, value] of Object.entries(object)) if (value === null || typeof value !== 'object') sites.push({ kind, object, path, key });
  });
  const out: string[] = [];
  for (const { kind, object, path, key } of sites) {
    const value = object[key];
    const keys = Object.keys(object);
    delete object[key];
    if (loadedSkeletonForm(JSON.stringify(skeleton), build.atlasText) === baseline) {
      out.push(`${path}.${key} = ${JSON.stringify(value)} (${kind})`);
    }
    // Put back where it was, so the next deletion reads the build and not a reordering of it.
    const entries = keys.map((k) => [k, k === key ? value : object[k]] as const);
    for (const k of Object.keys(object)) delete object[k];
    for (const [k, v] of entries) object[k] = v;
  }
  return out;
}

/**
 * A skeleton holding `objects` where `forEachKindedObject` names them `kind` —
 * the objects themselves, not copies, so the pass's decision is read off them —
 * or null for a kind this cannot place.
 */
function kindHost(kind: string, objects: Array<Record<string, unknown>>): Record<string, unknown> | null {
  const [first] = objects;
  if (kind === 'header') return { skeleton: first };
  if (kind === 'bone') return { bones: objects };
  if (kind === 'slot') return { slots: objects };
  if (kind === 'event') return { events: { e: first } };
  if (kind === 'sequence') return { skins: [{ name: 'default', attachments: { s: { p: { sequence: first } } } }] };
  const constraint = /^(\w+) constraint$/.exec(kind);
  if (constraint !== null) {
    for (const object of objects) object.type = constraint[1];
    return { constraints: objects };
  }
  const attachment = /^(\w+) attachment$/.exec(kind);
  if (attachment !== null) {
    if (attachment[1] !== 'region') first.type = attachment[1];
    return { skins: [{ name: 'default', attachments: { s: { p: first } } }] };
  }
  const keyed = /^(bone|slot|path|physics|slider|attachment) (\w+) key$/.exec(kind);
  if (keyed !== null) {
    const timelines = { [keyed[2]]: objects };
    if (keyed[1] === 'attachment') return { animations: { a: { attachments: { default: { s: { p: timelines } } } } } };
    return { animations: { a: { [`${keyed[1] === 'bone' || keyed[1] === 'slot' ? `${keyed[1]}s` : keyed[1]}`]: { t: timelines } } } };
  }
  if (kind === 'ik key' || kind === 'transform key') return { animations: { a: { [kind.split(' ')[0]]: { c: objects } } } };
  if (kind === 'drawOrder key') return { animations: { a: { drawOrder: objects } } };
  if (kind === 'event key') return { animations: { a: { events: objects } } };
  return null;
}

/**
 * The pass, asked about every row of `table` on objects built for it: at the
 * row's value the key is left out, one step off it the key stays, and the two
 * reference shapes decide as the parser reads them.
 */
function parserDefaultPassCases(table: ParserDefaultTable): { cases: number; rows: number; only: number; previous: number; faults: string[] } {
  const faults: string[] = [];
  let cases = 0;
  let rows = 0;
  let only = 0;
  let previous = 0;
  /** Run the pass over `objects` of `kind`; which of them kept `field`. */
  const kept = (kind: string, objects: Array<Record<string, unknown>>, field: string): boolean[] | null => {
    const host = kindHost(kind, objects);
    if (host === null) return null;
    const named: Array<Record<string, unknown>> = [];
    forEachKindedObject(host, (k, object) => {
      if (k === kind) named.push(object);
    });
    if (named.length !== objects.length || named.some((object, i) => object !== objects[i])) return null;
    withoutParserDefaults(host, table);
    return objects.map((object) => field in object);
  };
  const expect = (kind: string, field: string, objects: Array<Record<string, unknown>>, want: boolean[], what: string): void => {
    cases++;
    const said = JSON.stringify(objects);
    const got = kept(kind, objects, field);
    if (got === null) faults.push(`${kind}.${field}: no skeleton places an object of this kind, so the pass was not asked`);
    else if (got.join() !== want.join()) {
      faults.push(`${kind}.${field}, ${what}: ${said} kept ${got.map(String).join('/')} where it had to keep ${want.map(String).join('/')}`);
    }
  };
  for (const [kind, row] of Object.entries(table)) {
    for (const [field, rule] of Object.entries(row)) {
      rows++;
      if (rule === null || typeof rule !== 'object') {
        expect(kind, field, [{ [field]: rule }], [false], 'at its value');
        expect(kind, field, [{ [field]: offByOneStep(rule) }], [true], 'one step off');
      } else if ('field' in rule) {
        const fallback = parserReading(row, { object: {}, previous: () => null }, rule.field);
        expect(kind, field, [{ [field]: fallback }], [false], `at the reading of an absent "${rule.field}"`);
        expect(kind, field, [{ [field]: offByOneStep(fallback) }], [true], 'one step off');
        if (rule.only !== undefined) {
          // The parser would read it the same — its fallback agrees — and the
          // editor writes it anyway, which is what `only` is for.
          const other = offByOneStep(rule.only);
          expect(kind, field, [{ [rule.field]: other, [field]: other }], [true], `equal to "${rule.field}" away from ${rule.only}`);
          only++;
        }
      } else {
        const stated = 0.25;
        expect(kind, field, [{ [field]: rule.first }], [false], 'at `first` on key 0');
        expect(kind, field, [{ [field]: stated }, { [field]: stated }], [true, false], 'equal to the key before');
        expect(kind, field, [{ [field]: stated }, { [field]: offByOneStep(stated) }], [true, true], 'one step off the key before');
        previous += 2;
      }
    }
  }
  return { cases, rows, only, previous, faults };
}

/** Every row value of `table` written onto each object of `skeleton` that lacks it — in place; how many were written. */
function withParserDefaultsWrittenBack(skeleton: object, table: ParserDefaultTable): number {
  const found: Array<{ object: Record<string, unknown>; field: string; value: unknown }> = [];
  forEachKindedObject(skeleton, (kind, object, path) => {
    const row = table[kind];
    if (row === undefined) return;
    const site = readingSiteAt(skeleton, path, object);
    for (const field of Object.keys(row)) {
      if (field in object) continue;
      const value = parserReading(row, site, field);
      if (value !== undefined) found.push({ object, field, value });
    }
  });
  for (const { object, field, value } of found) object[field] = value;
  return found.length;
}

export { runParserDefaultCases };
