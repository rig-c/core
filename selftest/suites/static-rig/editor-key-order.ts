import { floorProbes } from '../../support/floor-probes.ts';
import { keyOrderReading } from '../../support/key-order-probes.ts';
import { ARTICULATED, optsForFixture, OVERLAY, CONTAINED } from '../../support/legacy-fixtures.ts';
import { gridMesh } from '../../support/mesh-geometry-probes.ts';
import { compileProbe } from '../../support/mesh-probe.ts';
import { buildRootIn } from '../../support/omission-builds.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { probeDetail, firstFew } from '../../support/report.ts';
import { compile, editorNamesInOrder } from '../../../src/compile.ts';
import { EDITOR_KEY_ORDER, forEachKindedObject, inEditorKeyOrder, type KeyOrderTable } from '../../../src/keyorder.ts';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { StaticRigCaseReporter } from './static-pose.ts';

function runEditorObjectKeyOrderCases(say: StaticRigCaseReporter): void {
  // --- S98-S100: every emitted object's keys in the editor's order (issue #716)
  //
  // `src/keyorder.ts` holds one row per kind of object, read off the twelve
  // editor exports, and the compiler applies it once to the finished skeleton.
  // These read the generated fixtures' builds against that table; `IG76`-`IG78`
  // read the corpus against the exports themselves, which is where the table's
  // own correctness is decided.
  const builds = [OVERLAY, ARTICULATED, CONTAINED].map((fixture) => {
    const outDir = join(buildRootIn(fixture.dir, 'rigc-keyorder-'), fixture.rig);
    mkdirSync(outDir, { recursive: true });
    return { label: fixture.rig, skeleton: JSON.parse(compile({ ...optsForFixture(fixture), outDir }).skeletonText) as Record<string, unknown> };
  });
  const tally = (counts: ReadonlyMap<string, number>): string =>
    [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([kind, n]) => `${kind} ${n}`).join(' · ');
  const summed = (maps: ReadonlyArray<ReadonlyMap<string, number>>): Map<string, number> => {
    const out = new Map<string, number>();
    for (const m of maps) for (const [kind, n] of m) out.set(kind, (out.get(kind) ?? 0) + n);
    return out;
  };

  // S98 — the built fixtures, walked against the table.
  const readings = builds.map((b) => ({ label: b.label, reading: keyOrderReading(b.skeleton, EDITOR_KEY_ORDER) }));
  const named = summed(readings.map((r) => r.reading.named));
  const ordered = readings.reduce((n, r) => n + r.reading.ordered, 0);
  const outOfOrder = readings.flatMap((r) => r.reading.faults.map((fault) => `${r.label}${fault}`));
  const orderProbes = [
    ...floorProbes(
      [
        [named.size, 1, `the fixtures carry ${named.size} kind(s) the table has a row for`],
        [ordered, 1, `${ordered} object(s) carry two or more keys their row orders`],
      ],
      'so the order check would compare nothing',
    ),
    ...outOfOrder.slice(0, 12),
    ...(outOfOrder.length > 12 ? [`…and ${outOfOrder.length - 12} more`] : []),
  ];
  const orderHeld = orderProbes.length === 0;
  say(
    'S98_EVERY_OBJECT_A_BUILD_EMITS_HAS_ITS_KEYS_IN_THE_EDITORS_ORDER_FOR_ITS_KIND',
    orderHeld,
    probeDetail(
      orderHeld,
      orderProbes,
      `${[...named.values()].reduce((n, v) => n + v, 0)} object(s) over ${builds.length} fixture build(s), ${ordered} ` +
        `of them carrying two or more keys their row orders, each in its row's order — ${named.size} of ` +
        `${Object.keys(EDITOR_KEY_ORDER).length} row(s) exercised: ${tally(named)}`,
      () => `${outOfOrder.length} object(s) whose keys are not in their row's order:`,
    ),
    'issue #716: rigc wrote a bone `length, x, y, rotation`, a region `width, height` first and a constraint ' +
      '`name, type` where the editor writes `length, rotation, x, y`, `width, height` last and `type, name`, so a ' +
      'rebuild of an editor export was a different text in 269 objects. spine-core reads every one by name, so ' +
      'no parse and no gate could say so',
  );

  // S99 — what the table does not name is left alone: a kind with no row keeps
  // its order whole, and a key a row does not list keeps its index. The input
  // is built from each build so that the pass's OWN output cannot be the
  // expectation — a check that reads the build as "what the constructor
  // wrote" agrees with any pass that built it, which is how the first cut of
  // this control stayed green under a pass that sent unlisted keys to the end:
  // every no-row object with two keys or more is REVERSED, and every object of
  // a row's kind gets one key its row does not list, planted at index 1. The
  // table is then applied, and both must come out exactly as they went in.
  const PLANTED = 'unlistedKey';
  const unnamed = new Map<string, number>();
  let heldInPlace = 0;
  let reversedRowless = 0;
  const leftAloneProbes: string[] = [];
  for (const b of builds) {
    const probe = JSON.parse(JSON.stringify(b.skeleton)) as Record<string, unknown>;
    const before = new Map<string, string[]>();
    forEachKindedObject(probe, (kind, object, path) => {
      const entries = Object.entries(object);
      if (EDITOR_KEY_ORDER[kind] === undefined) {
        unnamed.set(kind, (unnamed.get(kind) ?? 0) + 1);
        if (entries.length < 2) return;
        reversedRowless++;
        entries.reverse();
      } else {
        if (entries.length < 2) return;
        entries.splice(1, 0, [PLANTED, true]);
        heldInPlace++;
      }
      for (const key of Object.keys(object)) delete object[key];
      for (const [key, value] of entries) object[key] = value;
      before.set(path, entries.map(([key]) => key));
    });
    inEditorKeyOrder(probe);
    forEachKindedObject(probe, (kind, object, path) => {
      const was = before.get(path);
      if (was === undefined) return;
      const now = Object.keys(object);
      if (EDITOR_KEY_ORDER[kind] === undefined) {
        if (now.join('\u0000') !== was.join('\u0000')) {
          leftAloneProbes.push(`${b.label}${path}: ${kind} has no row and was reordered ${was.join(', ')} → ${now.join(', ')}`);
        }
      } else if (now[1] !== PLANTED) {
        leftAloneProbes.push(`${b.label}${path}: ${kind}'s unlisted "${PLANTED}" moved from index 1 to ${now.indexOf(PLANTED)}`);
      }
    });
  }
  const aloneProbes = [
    ...floorProbes(
      [
        [reversedRowless, 1, `the fixtures carry ${reversedRowless} object(s) of a kind with no row and two keys or more`],
        [heldInPlace, 1, `${heldInPlace} object(s) of a row's kind took the planted key`],
      ],
      'so this would say nothing about what the pass leaves alone',
    ),
    ...leftAloneProbes.slice(0, 12),
    ...(leftAloneProbes.length > 12 ? [`…and ${leftAloneProbes.length - 12} more`] : []),
  ];
  const aloneHeld = aloneProbes.length === 0;
  say(
    'S99_A_KIND_THE_TABLE_DOES_NOT_NAME_AND_A_KEY_A_ROW_DOES_NOT_LIST_KEEP_THE_ORDER_RIGC_BUILT',
    aloneHeld,
    probeDetail(
      aloneHeld,
      aloneProbes,
      `a key no row lists, planted at index 1 of ${heldInPlace} object(s), is still at index 1 after the table; ` +
        `${reversedRowless} object(s) of the kinds with no row, reversed, are still reversed — kinds with no row: ` +
        `${tally(unnamed)}`,
      () => `${leftAloneProbes.length} thing(s) the pass moved that it has no row for, or a floor that did not hold:`,
    ),
    'a row is read off the twelve exports, and a kind none of them writes with two keys has no measured order, ' +
      'so it keeps the one its constructor states — and a key no export writes for a kind (a bone\'s `shearX`, a ' +
      'region\'s `name`) stays where its constructor put it rather than being sent to the end, which would move ' +
      'a physics `strength` key\'s `time` behind its `value`',
  );

  // S100 — the negative control: each row the fixtures exercise, reversed ONE
  // AT A TIME, re-orders the builds, and S98's reading must name that row's
  // kind and nothing else.
  const standing = readings.flatMap((r) => r.reading.faults.map((fault) => `${r.label}${fault}`));
  const exercisedRows = Object.keys(EDITOR_KEY_ORDER).filter((kind) => readings.some((r) => (r.reading.orderedByKind.get(kind) ?? 0) > 0));
  const plantProbes: string[] = [];
  const caught: string[] = [];
  for (const kind of exercisedRows) {
    const planted: KeyOrderTable = { ...EDITOR_KEY_ORDER, [kind]: [...EDITOR_KEY_ORDER[kind]].reverse() };
    const after = builds.flatMap((b) =>
      keyOrderReading(inEditorKeyOrder(JSON.parse(JSON.stringify(b.skeleton)) as Record<string, unknown>, planted), EDITOR_KEY_ORDER).faults.map(
        (fault) => `${b.label}${fault}`,
      ),
    );
    const raised = raisedBy(after, { was: standing });
    const want = readings.reduce((n, r) => n + (r.reading.orderedByKind.get(kind) ?? 0), 0);
    const elsewhere = raised.filter((fault) => !fault.includes(`: ${kind} keys `));
    if (raised.length !== want) plantProbes.push(`the "${kind}" row reversed raised ${raised.length} fault(s) over ${want} object(s) it orders`);
    if (elsewhere.length > 0) plantProbes.push(`the "${kind}" row reversed raised a fault on another kind: ${elsewhere[0]}`);
    if (raised.length === want && elsewhere.length === 0) caught.push(`${kind} ${want}`);
  }
  if (exercisedRows.length === 0) plantProbes.push('no row is exercised by an object with two keys it orders, so nothing was planted');
  const plantHeld = plantProbes.length === 0;
  say(
    'S100_ONE_ROW_OF_THE_TABLE_REVERSED_IS_NAMED_ON_EVERY_OBJECT_IT_ORDERS_AND_NOWHERE_ELSE',
    plantHeld,
    probeDetail(
      plantHeld,
      plantProbes,
      `${exercisedRows.length} row(s) reversed one at a time, each named on exactly the objects it orders: ` +
        `${caught.join(' · ')}`,
      (count) => `${count} reversed row(s) S98's reading did not name exactly:`,
    ),
    'a gate nobody has seen fail is not a gate: S98 is green on a correct build, and a reading that compared ' +
      'nothing, or compared the build against itself, would be green too. This hands the emitter a wrong row ' +
      'and requires the reading to name every object that row moved, by kind',
  );
}

function runEditorMeshAndSkinKeyOrderCases(say: StaticRigCaseReporter): void {
  // --- S104-S106: the key order the public exports could not teach (#791) ---
  //
  // Two measurements taken on a production set, held here on generated rigs
  // because no export under `examples/` carries either shape (`IG84` and
  // `IG85` count them there):
  //
  //   S104  mesh routes   a mesh with a `path`, and one with a `color`, writes
  //                       it right after `type` on every mesh constructor route
  //   S105  the fold      a skin map whose slot names carry U+3000 and
  //                       full-width digits is keyed in the folded order
  //   S106  still open    a pair the fold does not close keeps the map whole
  // S104 — one slot per route and key: `renamed` draws `block.png`, so its
  // `path` differs from its name; `block` does not, so it carries `color` alone.
  const TINT = '336699cc';
  const routes: ReadonlyArray<readonly [string, Record<string, unknown>]> = [
    ['authored', gridMesh(3, 3, 'outline-first')],
    ['ring or ribbon', { type: 'mesh', image: 'block.png', generator: { kind: 'ribbon', size: [12, 8], rows: 3, chain: ['block', 'tip'] } }],
    ['grid', { type: 'mesh', image: 'block.png', generator: { kind: 'grid', cols: 2, rows: 2 } }],
    ['contour', { type: 'mesh', image: 'block.png', generator: { kind: 'contour', tolerance: 1 } }],
  ];
  const carried = [
    { key: 'path', placeholder: 'renamed', extra: {} },
    { key: 'color', placeholder: 'block', extra: { color: TINT } },
  ] as const;
  const meshSlots = routes.flatMap(([route, mesh], r) =>
    carried.map((c) => ({ slot: `mesh_route_${r}_${c.key}`, route, key: c.key, placeholder: c.placeholder, mesh: { ...mesh, ...c.extra } })),
  );
  const meshDirs = writeProbeRig({
    invariants: { meshSlots: meshSlots.length, meshTriangles: 200 },
    bones: [{ name: 'root' }, { name: 'block', parent: 'root', x: 0, y: 0, length: 12 }, { name: 'tip', parent: 'block', x: 6 }],
    slots: meshSlots.map((m) => ({ name: m.slot, bone: 'block', attachment: m.placeholder })),
    skins: { default: Object.fromEntries(meshSlots.map((m) => [m.slot, { [m.placeholder]: m.mesh }])) },
  });
  let meshBuilt: Record<string, Record<string, Record<string, unknown>>> = {};
  let meshRefused = '';
  try {
    const skeleton = JSON.parse(compileProbe(meshDirs).skeletonText) as { skins: Array<{ attachments: typeof meshBuilt }> };
    meshBuilt = skeleton.skins[0]?.attachments ?? {};
  } catch (err) {
    meshRefused = (err as Error).message.split('\n')[0];
  }
  const textureKeyFaults = (built: typeof meshBuilt): string[] =>
    meshSlots.flatMap((m) => {
      const att = built[m.slot]?.[m.placeholder];
      if (att === undefined) return [`${m.slot}/${m.placeholder} (${m.route}): not emitted`];
      const keys = Object.keys(att);
      const carriedKeys = ['path', 'color'].filter((k) => k in att);
      const faults: string[] = [];
      if (!(m.key in att)) faults.push(`${m.slot}/${m.placeholder} (${m.route}): emitted without the \`${m.key}\` it was built to carry`);
      if (keys[0] !== 'type' || keys.slice(1, 1 + carriedKeys.length).join(',') !== carriedKeys.join(',')) {
        faults.push(`${m.slot}/${m.placeholder} (${m.route}): keys ${keys.join(', ')} — \`${carriedKeys.join('`, `')}\` ${carriedKeys.length === 1 ? 'belongs' : 'belong'} right after \`type\``);
      }
      return faults;
    });
  const meshStanding = textureKeyFaults(meshBuilt);
  // The plant: the first slot's `path` moved to the end, where the branch
  // point wrote it. The same reading must name that slot and nothing else.
  let meshPlantSaid = '';
  const meshPlantProbes: string[] = [];
  const firstMesh = meshSlots[0];
  const firstAtt = meshBuilt[firstMesh.slot]?.[firstMesh.placeholder];
  if (firstAtt === undefined || !(firstMesh.key in firstAtt)) meshPlantProbes.push(`${firstMesh.slot} carries no \`${firstMesh.key}\` to move, so nothing was planted`);
  else {
    const { [firstMesh.key]: moved, ...rest } = firstAtt;
    const planted = { ...meshBuilt, [firstMesh.slot]: { ...meshBuilt[firstMesh.slot], [firstMesh.placeholder]: { ...rest, [firstMesh.key]: moved } } };
    const raised = raisedBy(textureKeyFaults(planted), { was: meshStanding });
    if (raised.length !== 1 || !raised[0].startsWith(`${firstMesh.slot}/`)) meshPlantProbes.push(`\`${firstMesh.key}\` moved last on ${firstMesh.slot} raised ${raised.length} fault(s), not that one`);
    else meshPlantSaid = `\`${firstMesh.key}\` moved last is named: "${raised[0]}"`;
  }
  const meshProbes = [
    ...(meshRefused === '' ? [] : [`the probe was refused: ${meshRefused}`]),
    ...firstFew(meshStanding, 'mesh(es)'),
    ...meshPlantProbes,
  ];
  const meshHeld = meshProbes.length === 0;
  say(
    'S104_A_MESH_WRITES_ITS_PATH_AND_ITS_COLOR_RIGHT_AFTER_TYPE_ON_EVERY_CONSTRUCTOR_ROUTE',
    meshHeld,
    probeDetail(
      meshHeld,
      meshProbes,
      `${meshSlots.length} mesh(es) over ${routes.length} route(s) (${routes.map(([route]) => route).join(', ')}), one ` +
        `carrying a \`path\` and one a \`color\` on each, each written \`type\` and then the key it carries — and ${meshPlantSaid}`,
      (count) => `${count} mesh(es) whose \`path\` or \`color\` is not right after \`type\`:`,
    ),
    'issue #791: 18 meshes whose `path` differs from their name and 1 with a `color`, in a production set, were ' +
      'written `type, path, uvs, …` / `type, color, uvs, …` by the editor and last by rigc. The table\'s row cannot ' +
      'place them — no export under `examples/` carries either key on a mesh — so the constructors do',
  );

  // S105 — slot names built from code points, never pasted: the expected
  // order is the rule stated here — U+3000 read as U+0020, U+FF10–U+FF19 as
  // 0–9 — applied to each name, then the probe-certified comparator on the
  // ASCII that leaves.
  const ideographicSpace = String.fromCodePoint(0x3000);
  const wideDigit = (d: number): string => String.fromCodePoint(0xff10 + d);
  const foldedByRule = (name: string): string =>
    [...name]
      .map((ch) => {
        const code = ch.codePointAt(0) ?? 0;
        if (code === 0x3000) return ' ';
        if (code >= 0xff10 && code <= 0xff19) return String.fromCodePoint(0x30 + code - 0xff10);
        return ch;
      })
      .join('');
  /** A name list with every character outside printable ASCII spelled as its code point, so a detail shows it. */
  const spelled = (names: readonly string[] | undefined): string =>
    JSON.stringify((names ?? []).map((name) => name.replace(/[^\x20-\x7e]/gu, (ch) => `<U+${(ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}>`)));
  const byRule = (names: readonly string[]): string[] => {
    const back = new Map(names.map((name) => [foldedByRule(name), name]));
    return editorNamesInOrder([...back.keys()], 'animations').map((folded) => back.get(folded) as string);
  };
  const spaced = `lid${ideographicSpace}a`;
  const wideTen = `lid${wideDigit(1)}${wideDigit(0)}`;
  const wideFour = `lid${wideDigit(4)}`;
  const drawn = [spaced, wideTen, 'lid2', 'lidb', wideFour];
  const digitsOnly = [wideTen, 'lid2', 'lidb', wideFour];
  const foldBuilt = slotKeyOrderProbe(drawn, { default: drawn, digits: digitsOnly });
  const foldProbes: string[] = [];
  if (typeof foldBuilt === 'string') foldProbes.push(`the probe was refused: ${foldBuilt}`);
  else {
    for (const [skin, names] of [['default', drawn], ['digits', digitsOnly]] as const) {
      const want = byRule(names);
      const got = foldBuilt[skin] ?? [];
      if (got.join('\u0000') !== want.join('\u0000')) {
        foldProbes.push(`skin "${skin}": keyed ${spelled(got)} — the folded order is ${spelled(want)}`);
      }
      // The fixture has to tell the fold from the two things it replaces: the
      // map kept whole, and the names sorted at their own code points.
      if (want.join('\u0000') === names.join('\u0000')) foldProbes.push(`skin "${skin}": the folded order is its draw order, so a map kept whole would pass`);
    }
    if (byRule(digitsOnly).join('\u0000') === [...digitsOnly].sort().join('\u0000')) {
      foldProbes.push('skin "digits": the folded order is the codepoint order, so an unfolded sort would pass');
    }
  }
  const foldHeld = foldProbes.length === 0;
  say(
    'S105_A_SKINS_SLOT_KEYS_CARRYING_AN_IDEOGRAPHIC_SPACE_OR_A_FULL_WIDTH_DIGIT_ARE_KEYED_IN_THE_FOLDED_ORDER',
    foldHeld,
    probeDetail(
      foldHeld,
      foldProbes,
      `skin "default" keyed ${spelled(typeof foldBuilt === 'string' ? [] : foldBuilt.default)} and skin ` +
        `"digits" ${spelled(typeof foldBuilt === 'string' ? [] : foldBuilt.digits)} — each the order U+3000 read ` +
        'as a space and U+FF10–U+FF19 as 0–9 give, and neither its draw order nor, for "digits", the codepoint order',
      (count) => `${count} map(s) not keyed in the folded order:`,
    ),
    'issue #791: one production map of 95 slot keys, 7 carrying U+3000 or a full-width digit, came back in an order ' +
      'this fold reproduces 95 of 95 and nothing unfolded does. Without it an ideographic space left a pair open, ' +
      'so rigc kept the map in draw order, and a full-width digit sorted at its code point',
  );

  // S106 — a pair the fold does not close. A no-break space is whitespace
  // that is not a space, and the fold leaves it alone, so the pair it decides
  // is still `separator` and the map keeps rigc's order whole — an
  // ideographic-space name beside it included.
  const noBreak = `lid${String.fromCodePoint(0xa0)}a`;
  const openDrawn = ['lidb', noBreak, 'lid2', `lid${ideographicSpace}c`];
  const openBuilt = slotKeyOrderProbe(openDrawn, { default: openDrawn });
  const openProbes: string[] = [];
  if (typeof openBuilt === 'string') openProbes.push(`the probe was refused: ${openBuilt}`);
  else {
    if ((openBuilt.default ?? []).join('\u0000') !== openDrawn.join('\u0000')) {
      openProbes.push(`keyed ${spelled(openBuilt.default)} — a map with an open pair keeps its draw order ${spelled(openDrawn)}`);
    }
    if (byRule(openDrawn.filter((name) => name !== noBreak)).join('\u0000') === openDrawn.filter((name) => name !== noBreak).join('\u0000')) {
      openProbes.push('the names beside the no-break space are already in their folded order, so a sorted map would pass');
    }
  }
  const openHeld = openProbes.length === 0;
  say(
    'S106_A_PAIR_THE_FOLD_DOES_NOT_CLOSE_STILL_KEEPS_THE_SKINS_SLOT_KEYS_WHOLE',
    openHeld,
    probeDetail(
      openHeld,
      openProbes,
      `${openDrawn.length} slot key(s), one carrying U+00A0 and one U+3000, keyed ${spelled(typeof openBuilt === 'string' ? [] : openBuilt.default)} — the ` +
        'draw order, whole, because the fold closes the ideographic space and not the no-break one',
      (count) => `${count} thing(s) the open pair did not keep:`,
    ),
    'the fold is two measured classes and not NFKC, which would read U+00A0 as a space too: a pair the production ' +
      'set did not measure stays a pair the comparator leaves open, and a slot key is no ordinal, so the map is ' +
      'kept whole rather than refused',
  );
}

/**
 * A rig whose slots are `slotNames`, in that draw order, all on one bone, and
 * whose skins hold a region for the slots each lists — built to read back how
 * each skin's `attachments` map is keyed. The default skin's region is the
 * slot's setup attachment; every other skin's is its own placeholder, so no
 * placeholder is shared with the default skin. Returns each skin's slot keys in
 * emitted order, or the refusal's first line.
 */
function slotKeyOrderProbe(slotNames: readonly string[], skins: Record<string, readonly string[]>): Record<string, string[]> | string {
  const dirs = writeProbeRig({
    slots: slotNames.map((name) => ({ name, bone: 'block', attachment: 'marker' })),
    skins: Object.fromEntries(
      Object.entries(skins).map(([skin, names]) => [
        skin,
        Object.fromEntries(names.map((name) => [name, { [skin === 'default' ? 'marker' : 'alternate']: { image: 'marker.png' } }])),
      ]),
    ),
  });
  try {
    const skeleton = JSON.parse(compileProbe(dirs).skeletonText) as { skins: Array<{ name: string; attachments?: Record<string, unknown> }> };
    return Object.fromEntries(skeleton.skins.map((skin) => [skin.name, Object.keys(skin.attachments ?? {})]));
  } catch (err) {
    return (err as Error).message.split('\n')[0];
  }
}

export { runEditorObjectKeyOrderCases, runEditorMeshAndSkinKeyOrderCases };
