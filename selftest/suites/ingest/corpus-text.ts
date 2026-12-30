import { INGEST_CORPUS_ROOT } from '../../support/corpus-root.ts';
import { keyOrderReading, parserDefaultRowsHeld } from '../../support/key-order-probes.ts';
import { type OmissionBuild, omissionBuilds } from '../../support/omission-builds.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { probeDetail } from '../../support/report.ts';
import {
  PARSER_DEFAULTS,
  EDITOR_KEY_ORDER,
  forEachKindedObject,
  type KeyOrderTable,
  type ParserDefaultTable,
} from '../../../src/keyorder.ts';
import { RIG_KEYS } from '../../../src/rig.ts';
import { type Say } from './round-trip.ts';
import type { CorpusRebuilds } from './corpus-rebuilds.ts';

export function runCorpusText(say: Say, { corpus, corpusRebuilds }: CorpusRebuilds): void {
  // --- IG73-IG75: the corpus rebuild read as TEXT (issue #716) --------------
  //
  // IG16 reads the rebuild through `diff`, which compares values within a
  // tolerance; this reads the two files as text, in canonical form —
  // `JSON.stringify(JSON.parse(text), null, 2)` of each, which keeps every number
  // as parsed, every key in its order and every omitted key omitted, and drops
  // only whitespace and exponent spelling. Whitespace is an export setting (the
  // examples are tab-indented; a command-line export of the same editor is one
  // line), so it is not a property of the rig and not compared.
  //
  //   IG73  every number        the rebuild spells each one as its source does
  //   IG74  every key time      #99's side of the same rule, counted apart
  //   IG75  everything else     what still differs is one of the kinds #716's
  //                             later tranches own, counted by kind
  if (corpus.length === 0) {
    console.log(`  SKIP  IG73–IG75 did not run: no editor export under ${INGEST_CORPUS_ROOT}.`);
  } else {
    /** Every number of `source`, each against what `rebuild` holds at the same path. */
    const numberPairs = (source: unknown, rebuild: unknown, path: string, out: Array<{ path: string; a: number; b: unknown }>): void => {
      if (typeof source === 'number') {
        out.push({ path, a: source, b: rebuild });
        return;
      }
      if (Array.isArray(source)) {
        source.forEach((v, i) => numberPairs(v, Array.isArray(rebuild) ? rebuild[i] : undefined, `${path}[${i}]`, out));
        return;
      }
      if (source !== null && typeof source === 'object') {
        const other = rebuild !== null && typeof rebuild === 'object' && !Array.isArray(rebuild) ? (rebuild as Record<string, unknown>) : {};
        for (const [k, v] of Object.entries(source as Record<string, unknown>)) numberPairs(v, other[k], `${path}.${k}`, out);
      }
    };
    const spelled = (n: unknown): string => (typeof n === 'number' ? JSON.stringify(n) : `(${n === undefined ? 'absent' : typeof n})`);
    const rows = corpusRebuilds.map((r) => {
      const source = JSON.parse(r.sourceText) as unknown;
      const rebuild = JSON.parse(r.skeletonText) as unknown;
      const pairs: Array<{ path: string; a: number; b: unknown }> = [];
      numberPairs(source, rebuild, '', pairs);
      const times = pairs.filter((p) => p.path.startsWith('.animations.') && p.path.endsWith('.time'));
      return {
        label: r.label,
        source,
        rebuild,
        pairs,
        differing: pairs.filter((p) => spelled(p.a) !== spelled(p.b)),
        times,
        timesMoved: times.filter((p) => spelled(p.a) !== spelled(p.b)),
      };
    });
    const numbersTotal = rows.reduce((n, r) => n + r.pairs.length, 0);
    const numbersMoved = rows.flatMap((r) => r.differing.map((p) => `${r.label}${p.path}: ${spelled(p.a)} vs ${spelled(p.b)}`));
    const numberProbes = [
      ...(rows.length === corpus.length ? [] : [`${corpus.length - rows.length} export(s) did not rebuild, so their numbers were never read`]),
      ...(numbersTotal > 0 ? [] : ['the corpus carried no number at all, so this measured nothing']),
      ...numbersMoved.slice(0, 12),
      ...(numbersMoved.length > 12 ? [`…and ${numbersMoved.length - 12} more`] : []),
    ];
    const numbersHeld = numberProbes.length === 0;
    say(
      'IG73_EVERY_NUMBER_AN_EDITOR_EXPORT_CARRIES_IS_SPELLED_BY_ITS_REBUILD_AS_THE_EXPORT_SPELLS_IT',
      numbersHeld,
      probeDetail(
        numbersHeld,
        numberProbes,
        `${numbersTotal} number(s) over ${rows.length} export(s), each paired with the rebuild's number at the same ` +
          `path and each spelled alike in canonical form: ` +
          rows.map((r) => `${r.label.slice(r.label.indexOf('/') + 1)} ${r.pairs.length}`).join(' · '),
        () => `${numbersMoved.length} of ${numbersTotal} number(s) the rebuild spells differently from the export (canonical form):`,
      ),
      'issue #716: the editor writes each number as the shortest decimal naming its float32, and a rebuild that wrote ' +
        'six fixed decimals rewrote every number with more digits — a loss of up to 7e-7 per value with no LOSS line, ' +
        'so `ingest -> build -> ingest` did not have to be a fixed point, and A18, whose two compiles round alike, ' +
        'could not say so. A number the rebuild does not carry at the same path is counted here too: a pairing that ' +
        'skipped it would call a dropped value agreement',
    );

    const timesTotal = rows.reduce((n, r) => n + r.times.length, 0);
    const timesMoved = rows.flatMap((r) => r.timesMoved.map((p) => `${r.label}${p.path}: ${spelled(p.a)} vs ${spelled(p.b)}`));
    const timeProbes = [
      ...(timesTotal > 0 ? [] : ['the corpus carried no key time, so this measured nothing']),
      ...timesMoved.slice(0, 12),
      ...(timesMoved.length > 12 ? [`…and ${timesMoved.length - 12} more`] : []),
    ];
    const timesHeld = timeProbes.length === 0;
    say(
      'IG74_EVERY_KEY_TIME_AN_EDITOR_EXPORT_CARRIES_IS_EMITTED_UNCHANGED',
      timesHeld,
      probeDetail(
        timesHeld,
        timeProbes,
        `${timesTotal} key time(s) over ${rows.length} export(s), every one written back as the export wrote it`,
        () => `${timesMoved.length} of ${timesTotal} key time(s) the rebuild moved:`,
      ),
      'counted apart from IG73 because key times have a quantiser of their own (#99): a time is never stored later ' +
        'than the author meant, and a time the editor wrote already names a float, so that rule and byte identity ' +
        'agree on every carried time — this is the measurement of that, and K07 the probe',
    );

    // IG75 — what still differs, by kind. Each kind is taken off both sides —
    // the header's declared exceptions, keys the rebuild writes and the export
    // omits, and key order — and what is left must be the same text. So a
    // difference of any other kind is red by name, and the counts are the
    // measured line #716's tranches drove to zero.
    //
    // ⭐ The exceptions are derived, not listed: the header keys the editor
    // writes (`EDITOR_KEY_ORDER.header`, read off the twelve exports) that the
    // rig spec has no field for (`RIG_KEYS.RigSkeletonHeader`) — `hash`, the
    // editor's project hash, and `spine`, the runtime's version by design.
    // `audio` left this list when the rig spec gained the field (tranche 3).
    const headerExceptions = EDITOR_KEY_ORDER.header.filter((k) => !(RIG_KEYS.RigSkeletonHeader as readonly string[]).includes(k));
    const kinds = new Map<string, number>();
    const tally = (kind: string): void => {
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    };
    const strip = (source: unknown, rebuild: unknown, path: string): [unknown, unknown] => {
      if (Array.isArray(source) && Array.isArray(rebuild)) {
        const pairs = source.map((v, i) => strip(v, rebuild[i], `${path}[${i}]`));
        return [pairs.map((p) => p[0]), [...pairs.map((p) => p[1]), ...rebuild.slice(source.length)]];
      }
      const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
      if (!isRecord(source) || !isRecord(rebuild)) return [source, rebuild];
      const shared = Object.keys(source).filter((k) => k in rebuild);
      if (shared.join('\u0000') !== Object.keys(rebuild).filter((k) => k in source).join('\u0000')) tally('key order');
      const outA: Record<string, unknown> = {};
      const outB: Record<string, unknown> = {};
      for (const k of Object.keys(source).sort()) {
        if (path === '.skeleton' && headerExceptions.includes(k)) {
          tally(`header \`${k}\` — by design`);
          continue;
        }
        if (!(k in rebuild)) {
          outA[k] = source[k];
          continue;
        }
        [outA[k], outB[k]] = strip(source[k], rebuild[k], `${path}.${k}`);
      }
      for (const k of Object.keys(rebuild).sort()) {
        if (k in source || (path === '.skeleton' && headerExceptions.includes(k))) continue;
        tally(rebuild[k] === null ? `\`${k}: null\` written` : 'a key the export omits, written');
      }
      return [outA, outB];
    };
    const residue: string[] = [];
    for (const r of rows) {
      const [a, b] = strip(r.source, r.rebuild, '');
      const left = JSON.stringify(a, null, 2);
      const right = JSON.stringify(b, null, 2);
      if (left === right) continue;
      const at = [...left].findIndex((ch, i) => ch !== right[i]);
      residue.push(`${r.label}: the remainder differs at character ${at}: ${JSON.stringify(left.slice(Math.max(0, at - 40), at + 40))}`);
    }
    const kindsSaid = [...kinds].sort((x, y) => x[0].localeCompare(y[0])).map(([k, n]) => `${k} ${n}`).join(' · ');
    const kindProbes = [...(rows.length > 0 ? [] : ['no export rebuilt, so there was nothing to read']), ...residue];
    const kindsHeld = kindProbes.length === 0;
    say(
      'IG75_WHAT_STILL_DIFFERS_BETWEEN_AN_EXPORT_AND_ITS_REBUILD_IS_ONE_OF_THE_KINDS_ISSUE_716_NAMES',
      kindsHeld,
      probeDetail(
        kindsHeld,
        kindProbes,
        `over ${rows.length} export(s), with the header's declared exceptions, the keys only the rebuild writes and ` +
          `key order taken off both sides, every export and its rebuild are the same text — by kind: ${kindsSaid || 'none'}`,
        (n) => `${n} export(s) with a difference of no kind #716 names:`,
      ),
      'the rest of #716 is key order, restated defaults, `"name": null` and the header, and those are later ' +
        'tranches: this is their measured starting point, and the guarantee that no number hides among them. A ' +
        'difference of any other kind reaches the remainder and is red with the place it starts',
    );

    // --- IG76-IG78: key order, read against the exports (#716 tranche 2) ----
    //
    //   IG76  the rebuild       every object carries its shared keys in the
    //                           export's order — IG75's `key order` at zero
    //   IG77  the table         every export object is in its row's order and
    //                           every key it writes is in the row, so the
    //                           table is these files' own order
    //   IG78  the text          with only tranche 3's kinds taken off, each
    //                           rebuild is its export's canonical text, key
    //                           order INCLUDED (IG75 sorts it away)
    const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
    const misordered: string[] = [];
    let pairedObjects = 0;
    for (const r of rows) {
      const kindAt = new Map<string, string>();
      forEachKindedObject(r.source, (kind, _object, path) => kindAt.set(path, kind));
      const walk = (a: unknown, b: unknown, path: string): void => {
        if (Array.isArray(a) && Array.isArray(b)) {
          a.forEach((v, i) => walk(v, b[i], `${path}[${i}]`));
          return;
        }
        if (!isRecord(a) || !isRecord(b)) return;
        pairedObjects++;
        const inA = Object.keys(a).filter((k) => k in b);
        const inB = Object.keys(b).filter((k) => k in a);
        if (inA.join('\u0000') !== inB.join('\u0000')) {
          misordered.push(`${r.label}${path} (${kindAt.get(path) ?? 'keyed by name'}): the export writes ${inA.join(', ')}, the rebuild ${inB.join(', ')}`);
        }
        for (const k of inA) walk(a[k], b[k], `${path}.${k}`);
      };
      walk(r.source, r.rebuild, '');
    }
    const orderProbes = [
      ...(rows.length > 0 && pairedObjects > 0 ? [] : ['no export rebuilt, so no object was paired']),
      ...misordered.slice(0, 12),
      ...(misordered.length > 12 ? [`…and ${misordered.length - 12} more`] : []),
    ];
    const orderHeld = orderProbes.length === 0;
    say(
      'IG76_EVERY_OBJECT_OF_AN_EXPORTS_REBUILD_CARRIES_ITS_KEYS_IN_THE_EXPORTS_ORDER',
      orderHeld,
      probeDetail(
        orderHeld,
        orderProbes,
        `${pairedObjects} object(s) over ${rows.length} export(s), paired by key name as IG75 pairs them, each with ` +
          'its shared keys in the order the export writes them',
        () => `${misordered.length} object(s) of a rebuild whose keys come in another order than the export's:`,
      ),
      'issue #716 tranche 2: the editor writes a fixed field order per kind of object and rigc wrote its own, so ' +
        '280 objects of the twelve rebuilds — bones, slots, regions, the three constraint types, the top level and ' +
        'the slot keys of 11 skins — were the export\'s values in another text. This is the count IG75 tallied as ' +
        '`key order`, driven to zero and named per object if it comes back',
    );

    const exportReadings = rows.map((r) => ({ label: r.label, reading: keyOrderReading(r.source, EDITOR_KEY_ORDER) }));
    const exportObjects = exportReadings.reduce((n, r) => n + [...r.reading.named.values()].reduce((s, v) => s + v, 0), 0);
    const contradicting = exportReadings.flatMap((r) => r.reading.faults.map((fault) => `${r.label}${fault}`));
    const unlisted = new Map<string, Set<string>>();
    const rowless = new Map<string, { objects: number; widest: number }>();
    for (const r of rows) {
      forEachKindedObject(r.source, (kind, object) => {
        const row = EDITOR_KEY_ORDER[kind];
        const keys = Object.keys(object);
        if (row === undefined) {
          const seen = rowless.get(kind) ?? { objects: 0, widest: 0 };
          seen.objects++;
          seen.widest = Math.max(seen.widest, keys.length);
          rowless.set(kind, seen);
          return;
        }
        for (const key of keys) {
          if (row.includes(key)) continue;
          const set = unlisted.get(kind) ?? new Set<string>();
          set.add(key);
          unlisted.set(kind, set);
        }
      });
    }
    // The plant: the first row the exports order two keys of, reversed. The
    // reading of the SAME files must name that kind on every object it orders.
    const plantKind = Object.keys(EDITOR_KEY_ORDER).find((kind) => exportReadings.some((r) => (r.reading.orderedByKind.get(kind) ?? 0) > 0));
    let plantSaid = '';
    const tableProbes = [
      ...(exportObjects > 0 ? [] : ['the exports carry no object of any kind the table has a row for']),
      ...contradicting.slice(0, 12),
      ...(contradicting.length > 12 ? [`…and ${contradicting.length - 12} more`] : []),
      ...[...unlisted].map(([kind, keys]) => `the exports write "${kind}" keys its row does not list: ${[...keys].join(', ')}`),
      ...[...rowless]
        .filter(([, seen]) => seen.widest > 1)
        .map(([kind, seen]) => `the exports write "${kind}" with up to ${seen.widest} keys and the table has no row for it`),
    ];
    if (plantKind === undefined) tableProbes.push('no row orders two keys of any export object, so nothing was planted');
    else {
      const planted: KeyOrderTable = { ...EDITOR_KEY_ORDER, [plantKind]: [...EDITOR_KEY_ORDER[plantKind]].reverse() };
      const after = rows.flatMap((r) => keyOrderReading(r.source, planted).faults.map((fault) => `${r.label}${fault}`));
      const raised = raisedBy(after, { was: contradicting });
      const want = exportReadings.reduce((n, r) => n + (r.reading.orderedByKind.get(plantKind) ?? 0), 0);
      if (raised.length !== want || raised.some((fault) => !fault.includes(`: ${plantKind} keys `))) {
        tableProbes.push(`the "${plantKind}" row reversed raised ${raised.length} fault(s) over the ${want} export object(s) it orders`);
      } else plantSaid = `the "${plantKind}" row reversed is named on all ${want} export object(s) it orders`;
    }
    const tableHeld = tableProbes.length === 0;
    say(
      'IG77_THE_KEY_ORDER_TABLE_IS_THE_ORDER_EVERY_EDITOR_EXPORT_WRITES_ITS_OBJECTS_IN',
      tableHeld,
      probeDetail(
        tableHeld,
        tableProbes,
        `${exportObjects} object(s) of ${new Set(exportReadings.flatMap((r) => [...r.reading.named.keys()])).size} row ` +
          `kind(s) over ${rows.length} export(s), each in its row's order and every key they write in its row; ` +
          `kinds the exports write with no row, none with two keys: ` +
          `${[...rowless].map(([kind, seen]) => `${kind} ${seen.objects}`).join(' · ') || 'none'} — and ${plantSaid}`,
        () =>
          `the table is not these exports' order — ${contradicting.length} export object(s) out of their row's order, ` +
          `${unlisted.size} kind(s) with keys their row does not list:`,
      ),
      'the table is read off these files, not off memory of the editor, so this is the table\'s own oracle: an ' +
        'export that wrote a kind in another order, or a key its row does not list, would make the row a guess. ' +
        'S98 cannot see that — it holds the build to the table, and a wrong row is emitted consistently',
    );

    // IG78 — the text. IG75 compares its remainder with every object's keys
    // SORTED, so key order is invisible to it; this takes off only what the
    // third tranche owns and compares what is left as it stands.
    const withoutLaterTranches = (source: unknown, rebuild: unknown, path: string): [unknown, unknown] => {
      if (Array.isArray(source) && Array.isArray(rebuild)) {
        const pairs = source.map((v, i) => withoutLaterTranches(v, rebuild[i], `${path}[${i}]`));
        return [pairs.map((p) => p[0]), [...pairs.map((p) => p[1]), ...rebuild.slice(source.length)]];
      }
      if (!isRecord(source) || !isRecord(rebuild)) return [source, rebuild];
      const header = path === '.skeleton';
      const outA: Record<string, unknown> = {};
      const outB: Record<string, unknown> = {};
      for (const k of Object.keys(source)) {
        if (header && headerExceptions.includes(k)) continue;
        if (k in rebuild) [outA[k]] = withoutLaterTranches(source[k], rebuild[k], `${path}.${k}`);
        else outA[k] = source[k];
      }
      for (const k of Object.keys(rebuild)) {
        if (!(k in source) || (header && headerExceptions.includes(k))) continue;
        [, outB[k]] = withoutLaterTranches(source[k], rebuild[k], `${path}.${k}`);
      }
      return [outA, outB];
    };
    const textResidue: string[] = [];
    for (const r of rows) {
      const [a, b] = withoutLaterTranches(r.source, r.rebuild, '');
      const left = JSON.stringify(a, null, 2);
      const right = JSON.stringify(b, null, 2);
      if (left === right) continue;
      const at = [...left].findIndex((ch, i) => ch !== right[i]);
      textResidue.push(`${r.label}: differs at character ${at}: ${JSON.stringify(left.slice(Math.max(0, at - 40), at + 40))}`);
    }
    const textProbes = [...(rows.length > 0 ? [] : ['no export rebuilt, so there was no text to read']), ...textResidue];
    const textHeld = textProbes.length === 0;
    say(
      'IG78_WITH_ONLY_THE_THIRD_TRANCHES_KINDS_TAKEN_OFF_EVERY_REBUILD_IS_ITS_EXPORTS_CANONICAL_TEXT_KEY_ORDER_INCLUDED',
      textHeld,
      probeDetail(
        textHeld,
        textProbes,
        `${rows.length} export(s): with the header's declared exceptions and the keys only the rebuild writes taken off both ` +
          'sides and nothing re-sorted, each rebuild is the same canonical text as its export',
        (count) => `${count} export(s) whose rebuild is another text once the third tranche's kinds are gone:`,
      ),
      'the pass line #716 is working toward is the rebuild and the export identical in canonical form. After ' +
        'numbers (IG73) and key order (IG76), what stands between them is the restated defaults, `"name": null` and ' +
        'the header — tranche 3 — and this is where anything else would surface first, in the text rather than in ' +
        'a count',
    );

    // --- IG81-IG83: the restated defaults, read against the exports (#716 tranche 3)
    //
    //   IG81  the counts     IG75's restated keys and `"name": null` at zero,
    //                        its header kinds exactly the declared exceptions,
    //                        and ingest restating nothing on any export
    //   IG82  the table      every row of `PARSER_DEFAULTS` held by the parser
    //                        on an export object that reads it, or on an
    //                        in-tree one (S103) — a row held by neither is one
    //                        nothing has checked
    //   IG83  the text       each rebuild is its export's canonical text with
    //                        nothing taken off but the declared exceptions
    const restatedWritten = kinds.get('a key the export omits, written') ?? 0;
    const nullWritten = [...kinds].filter(([k]) => k.endsWith(': null` written')).reduce((n, [, c]) => n + c, 0);
    const headerKinds = [...kinds.keys()].filter((k) => k.startsWith('header ')).sort();
    const headerWanted = headerExceptions.map((k) => `header \`${k}\` — by design`).sort();
    const restatingFindings = rows.flatMap((r) =>
      (corpusRebuilds.find((c) => c.label === r.label)?.findings ?? [])
        .filter((code) => code === 'TIMELINE_KEY_RESTATED' || code === 'CONSTRAINT_KEY_RESTATED')
        .map((code) => `${r.label}: ingest reports ${code}`),
    );
    const countProbes = [
      ...(rows.length > 0 ? [] : ['no export rebuilt, so there was nothing to count']),
      ...(restatedWritten === 0 ? [] : [`${restatedWritten} key(s) the export omits are written by the rebuild`]),
      ...(nullWritten === 0 ? [] : [`${nullWritten} \`"name": null\` written by the rebuild`]),
      ...(headerKinds.join(',') === headerWanted.join(',')
        ? []
        : [`the header differs in ${headerKinds.join(', ') || 'nothing'}, where the declared exceptions are ${headerWanted.join(', ')}`]),
      ...restatingFindings.slice(0, 12),
    ];
    const countsHeld = countProbes.length === 0;
    say(
      'IG81_NO_REBUILD_WRITES_A_KEY_ITS_EXPORT_LEAVES_TO_THE_PARSER',
      countsHeld,
      probeDetail(
        countsHeld,
        countProbes,
        `over ${rows.length} export(s): 0 key(s) the export omits written, 0 \`"name": null\`, the header differing in ` +
          `${headerExceptions.map((k) => `\`${k}\``).join(' and ')} alone — the declared exceptions, by design — and no export ingested with a ` +
          'TIMELINE_KEY_RESTATED or CONSTRAINT_KEY_RESTATED line',
        (count) => `${count} thing(s) a rebuild still restates:`,
      ),
      'issue #716 tranche 3: the twelve rebuilds wrote 2,338 keys at the value the parser reads without them, and ' +
        '87 `"name": null`, and `ingest` said so on 341 value tracks and 20 constraint tracks. These are IG75\'s own ' +
        'counts at zero, and the ingest lines are the same fact said by the reader',
    );

    const exportBuilds: OmissionBuild[] = rows.flatMap((r) => {
      const held = corpusRebuilds.find((c) => c.label === r.label);
      return held === undefined ? [] : [{ label: r.label, skeletonText: held.sourceText, atlasText: held.packText }];
    });
    // Smallest first: the first object that reads a row decides it, and a small
    // export reaches it for the fewest loads.
    exportBuilds.sort((a, b) => a.skeletonText.length - b.skeletonText.length || a.label.localeCompare(b.label));
    const overExports = parserDefaultRowsHeld(exportBuilds, PARSER_DEFAULTS);
    const inTree = parserDefaultRowsHeld(omissionBuilds(), PARSER_DEFAULTS);
    const heldByNeither = (exports: typeof overExports, tree: typeof inTree): string[] =>
      exports.unreached.filter((name) => tree.unreached.includes(name)).map((name) => `${name}: no export and no in-tree object reads it`);
    const neither = heldByNeither(overExports, inTree);
    // The plant: a field the parser never reads, given a row. Loaded through the
    // parser it is unreached everywhere, and it must be named as held by neither.
    const PLANTED_FIELD = 'unreadField';
    const plantedTable: ParserDefaultTable = { ...PARSER_DEFAULTS, bone: { ...PARSER_DEFAULTS.bone, [PLANTED_FIELD]: 0 } };
    const plantName = `bone\u0000${PLANTED_FIELD}`;
    const plantedNeither = heldByNeither(parserDefaultRowsHeld(exportBuilds, plantedTable, [plantName]), parserDefaultRowsHeld(omissionBuilds(), plantedTable, [plantName]));
    const rowTableProbes = [
      ...(exportBuilds.length > 0 ? [] : ['no export rebuilt, so the parser was asked about nothing']),
      ...overExports.contradicted,
      ...neither,
      ...(plantedNeither.length === 1 && plantedNeither[0].startsWith(`bone.${PLANTED_FIELD}:`)
        ? []
        : [`a row for a field the parser never reads raised ${plantedNeither.length} held-by-neither line(s), not that one`]),
    ];
    const rowTableHeld = rowTableProbes.length === 0;
    say(
      'IG82_EVERY_ROW_OF_THE_DEFAULTS_TABLE_IS_WHAT_THE_PARSER_LOADS_ON_AN_EXPORT_OR_AN_IN_TREE_BUILD',
      rowTableHeld,
      probeDetail(
        rowTableHeld,
        rowTableProbes,
        `${overExports.verified.size} of ${overExports.total} row field(s) held on an export object that reads them, ` +
          `${inTree.verified.size} on an in-tree build (S103), ${overExports.total - neither.length} by one or the ` +
          `other and none by neither; a row given to \`bone.${PLANTED_FIELD}\` is named as held by neither`,
        (count) => `${count} row field(s) the parser contradicts, or that nothing loads:`,
      ),
      'the rows are the emitter\'s knowledge of the parser, and the exports are the one population here nobody in ' +
        'this repository wrote: a transform constraint and its keys, the physics keys and the draw-order and event ' +
        'keys reach no in-tree build at all, so this is the only place their rows are held',
    );

    // IG83 — the headline: nothing taken off but the declared exceptions.
    const firstDifference = (a: unknown, b: unknown, path: string): string | null => {
      if (Array.isArray(a) && Array.isArray(b)) {
        if (a.length !== b.length) return `${path}: ${a.length} entries vs ${b.length}`;
        for (let i = 0; i < a.length; i++) {
          const inner = firstDifference(a[i], b[i], `${path}[${i}]`);
          if (inner !== null) return inner;
        }
        return null;
      }
      if (isRecord(a) && isRecord(b)) {
        const ka = Object.keys(a);
        const kb = Object.keys(b);
        if (ka.join('\u0000') !== kb.join('\u0000')) return `${path}: keys ${ka.join(', ')} vs ${kb.join(', ')}`;
        for (const k of ka) {
          const inner = firstDifference(a[k], b[k], `${path}.${k}`);
          if (inner !== null) return inner;
        }
        return null;
      }
      return JSON.stringify(a) === JSON.stringify(b) ? null : `${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
    };
    const withoutExceptions = (text: string): Record<string, unknown> => {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (isRecord(parsed.skeleton)) for (const k of headerExceptions) delete parsed.skeleton[k];
      return parsed;
    };
    const canonicalDifferences = (pairs: ReadonlyArray<{ label: string; source: string; rebuild: Record<string, unknown> }>): string[] =>
      pairs.flatMap(({ label, source, rebuild }) => {
        const a = withoutExceptions(source);
        if (JSON.stringify(a, null, 2) === JSON.stringify(rebuild, null, 2)) return [];
        return [`${label}: first differs at ${firstDifference(a, rebuild, '') ?? '(no path: the texts differ in spacing alone)'}`];
      });
    const pairs = rows.flatMap((r) => {
      const held = corpusRebuilds.find((c) => c.label === r.label);
      return held === undefined ? [] : [{ label: r.label, source: held.sourceText, rebuild: withoutExceptions(held.skeletonText) }];
    });
    const canonicalStanding = canonicalDifferences(pairs);
    // The plant: one default written back into the first rebuild — the first
    // object lacking a field its row gives a constant for, at that constant.
    let canonicalPlantSaid = '';
    const canonicalPlantProbes: string[] = [];
    const firstPair = pairs[0];
    if (firstPair !== undefined) {
      const rebuild = JSON.parse(JSON.stringify(firstPair.rebuild)) as Record<string, unknown>;
      let planted: string | null = null;
      forEachKindedObject(rebuild, (kind, object, path) => {
        if (planted !== null) return;
        for (const [field, rule] of Object.entries(PARSER_DEFAULTS[kind] ?? {})) {
          if (field in object || (rule !== null && typeof rule === 'object')) continue;
          object[field] = rule;
          planted = `${path}: keys`;
          return;
        }
      });
      const raised =
        planted === null
          ? []
          : raisedBy(canonicalDifferences([{ ...firstPair, rebuild }, ...pairs.slice(1)]), { was: canonicalStanding });
      if (planted === null) canonicalPlantProbes.push(`${firstPair.label}'s rebuild has no object to write a default back onto`);
      else if (raised.length !== 1 || !raised[0].startsWith(`${firstPair.label}: first differs at ${planted as string}`)) {
        canonicalPlantProbes.push(`one default written back into ${firstPair.label} raised ${raised.length} line(s), not that one`);
      } else canonicalPlantSaid = `one default written back is named: "${raised[0]}"`;
    }
    const canonicalProbes = [
      ...(pairs.length > 0 ? [] : ['no export rebuilt, so there was no text to read']),
      ...canonicalStanding,
      ...canonicalPlantProbes,
    ];
    const canonicalHeld = canonicalProbes.length === 0;
    say(
      'IG83_EACH_REBUILD_IS_ITS_EXPORTS_CANONICAL_TEXT_APART_FROM_THE_DECLARED_EXCEPTIONS',
      canonicalHeld,
      probeDetail(
        canonicalHeld,
        canonicalProbes,
        `${pairs.length - canonicalStanding.length} of ${pairs.length} export(s): with the header's ` +
          `${headerExceptions.map((k) => `\`${k}\``).join(' and ')} taken off both sides and nothing else, each ` +
          `rebuild is the same canonical text as its export — and ${canonicalPlantSaid}`,
        () => `${canonicalStanding.length} of ${pairs.length} export(s) whose rebuild is another text:`,
      ),
      'the pass line #716 was opened for: an editor export ingested and rebuilt is the export, in canonical form ' +
        '(`JSON.stringify(JSON.parse(text), null, 2)`), apart from the editor\'s project hash and the runtime ' +
        'version rigc stamps. Nothing is sorted, stripped or tallied away here, so a difference of any kind is ' +
        'named with the first path it starts at',
    );
  }
}
